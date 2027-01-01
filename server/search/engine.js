import { createHash } from 'node:crypto';
import { readCache, writeCache } from '../cache.js';
import { config } from '../config.js';
import { query as sql } from '../db.js';
import { HttpError } from '../http.js';
import { chargeSearch, reserveUpstreamCalls } from '../limits.js';
import { planFor } from '../plans.js';
import { MARKETS } from '../../public/js/shared/markets.js';
import { analysePart } from '../../public/js/shared/parts.js';
import { buyerCurrency, rankOffers } from '../../public/js/shared/rank.js';
import { sampleSearch } from '../../public/js/shared/samples.js';
import { runRequests } from './providers.js';
import { exchangeRates } from './rates.js';

const CACHE_VERSION = 4;
const HOUR = 3600;

/** The upstream requests one search needs. Each Google one costs API credit. */
function planRequests(text, part, buyerCountry) {
  const requests = [];
  if (config.googleReady) {
    for (const market of MARKETS) requests.push({ provider: 'google', text, market, alternative: false });
    if (part.partNumber) {
      // Also ask for replacements, in the buyer's own market and the largest one.
      const alternativeText = `${part.brand ?? ''} ${part.partNumber} aftermarket replacement`.trim();
      const countries = new Set([buyerCountry, 'US']);
      for (const market of MARKETS.filter(({ country }) => countries.has(country))) {
        requests.push({ provider: 'google', text: alternativeText, market, alternative: true });
      }
    }
  }
  if (config.ebayReady) requests.push({ provider: 'ebay', text, buyerCountry });
  return requests;
}

function summariseMarkets(outcomes) {
  const markets = {};
  for (const { request, offers, failed } of outcomes) {
    const code = request.provider === 'ebay' ? 'EBAY' : request.market.country;
    markets[code] ??= { offers: 0, failed: true };
    markets[code].offers += offers.length;
    markets[code].failed &&= failed;
  }
  return markets;
}

export function removeDuplicates(offers) {
  const seen = new Set();
  return offers.filter((offer) => {
    // Some eBay sellers list one thing many times. Their names are not kept, so the delivery price stands in.
    const from = offer.source === 'ebay' ? `${offer.shipsFrom}|${offer.shipping?.amount}|${offer.condition}` : offer.seller;
    const listing = `${from}|${offer.title}|${offer.price?.amount}|${offer.price?.currency}`.toLowerCase();
    if (seen.has(offer.link) || seen.has(listing)) return false;
    seen.add(offer.link).add(listing);
    return true;
  });
}

const KEPT = { likely: 60, unlikely: 12 };

/**
 * The offers worth passing on: the best ones for a single piece, the best ones for a
 * large order, where packs and fixed costs weigh differently, and a few unlikely ones.
 */
export function shortlist(offers, { text, part, country, rates }) {
  const kept = new Set();
  for (const quantity of [1, 100]) {
    const ranked = rankOffers(offers, { text, part, country, quantity, rates }).offers;
    const likely = ranked.filter(({ match }) => match !== 'other').slice(0, KEPT.likely);
    const unlikely = ranked.filter(({ match }) => match === 'other').slice(0, KEPT.unlikely);
    for (const { link } of [...likely, ...unlikely]) kept.add(link);
  }
  return offers.filter(({ link }) => kept.has(link));
}

async function liveSearch(text, part, buyerCountry, { paying }) {
  const requests = planRequests(text, part, buyerCountry);
  const upstreamCalls = requests.filter(({ provider }) => provider === 'google').length;
  if (upstreamCalls) await reserveUpstreamCalls(upstreamCalls, { paying });

  const outcomes = await runRequests(requests);
  if (outcomes.every(({ failed }) => failed)) {
    throw new HttpError(502, 'search_down', 'Our search sources are not responding. Please try again in a minute.');
  }
  const { rates } = await exchangeRates();
  const offers = removeDuplicates(outcomes.flatMap((outcome) => outcome.offers));
  return {
    offers: shortlist(offers, { text, part, country: buyerCountry, rates }),
    markets: summariseMarkets(outcomes),
    upstreamCalls,
  };
}

/** Runs an uncached search. The search is handed back if it fails. */
async function fetchOffers(text, part, buyerCountry, who) {
  const undoCharge = who ? await chargeSearch(who) : null;
  try {
    if (config.demoMode) return { ...sampleSearch(text, part), upstreamCalls: 0 };
    const paying = !who || planFor(who.user).id !== 'free';
    return await liveSearch(text, part, buyerCountry, { paying });
  } catch (error) {
    await undoCharge?.();
    throw error;
  }
}

/**
 * Searches every market and returns offers ranked for one buyer. Costs are for
 * the whole quantity, because fixed costs can make another seller the cheapest.
 *
 * `who` ({ user, ip }) is charged one search unless the result was cached.
 * Leave it out for background work such as price watches.
 */
export async function searchOffers({ text, buyerCountry, quantity = 1, who = null }) {
  if (!config.searchReady) {
    throw new HttpError(503, 'search_not_configured', 'Search is not switched on yet. Please check back soon.', {
      log: 'Set EBAY_CLIENT_ID + EBAY_CLIENT_SECRET, or SERPER_API_KEY + DAILY_API_CALL_LIMIT',
    });
  }

  const part = analysePart(text);
  const cacheKey = `offers:${createHash('sha256')
    .update(JSON.stringify([CACHE_VERSION, text.toLowerCase(), buyerCountry, config.demoMode, config.ebayReady, config.googleReady]))
    .digest('hex')}`;

  let found = await readCache(cacheKey);
  const cached = Boolean(found);
  if (!found) {
    const { offers, markets, upstreamCalls } = await fetchOffers(text, part, buyerCountry, who);
    found = { offers, markets, upstreamCalls, fetchedAt: new Date().toISOString() };
    // Keep partial results only briefly, so a failed market is retried soon.
    const complete = Object.values(markets).every(({ failed }) => !failed);
    await writeCache(cacheKey, found, complete && offers.length ? 6 * HOUR : HOUR / 6);
  }

  const exchange = await exchangeRates();
  const ranking = rankOffers(found.offers, { text, part, country: buyerCountry, quantity, rates: exchange.rates });

  if (who) await logSearch({ user: who.user, text, part, buyerCountry, offers: ranking.offers, found, cached });

  return {
    query: text,
    part,
    country: buyerCountry,
    quantity,
    currency: buyerCurrency(buyerCountry, exchange),
    ...ranking,
    markets: found.markets,
    fetchedAt: found.fetchedAt,
    cached,
    demo: config.demoMode,
  };
}

async function logSearch({ user, text, part, buyerCountry, offers, found, cached }) {
  await sql(
    `insert into search_log (user_id, query, part_number, country, offers, upstream_calls, markets)
     values ($1, $2, $3, $4, $5, $6, $7::jsonb)`,
    [
      user?.id ?? null,
      text,
      part.partNumber,
      buyerCountry,
      offers.length,
      cached ? 0 : found.upstreamCalls,
      JSON.stringify(found.markets),
    ],
  );
}
