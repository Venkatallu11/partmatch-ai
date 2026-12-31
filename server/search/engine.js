import { createHash } from 'node:crypto';
import { readCache, writeCache } from '../cache.js';
import { config } from '../config.js';
import { query as sql } from '../db.js';
import { HttpError } from '../http.js';
import { chargeSearch, reserveUpstreamCalls } from '../limits.js';
import { planFor } from '../plans.js';
import { demoOffers } from './demo.js';
import { landedCost } from './landed.js';
import { BUYER_COUNTRIES, MARKETS, typicalDelivery } from './markets.js';
import { toUsd } from './money.js';
import { analysePart, classifyMatch } from './parts.js';
import { runRequests } from './providers.js';
import { exchangeRates } from './rates.js';

const CACHE_VERSION = 1;
const HOUR = 3600;

/** The upstream requests one search needs. Each Google one costs API credit. */
function planRequests(text, part, buyerCountry) {
  const requests = [];
  if (config.serperKey) {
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

function removeDuplicates(offers) {
  const seen = new Set();
  return offers.filter((offer) => {
    const listing = `${offer.seller}|${offer.title}|${offer.price?.amount}|${offer.price?.currency}`.toLowerCase();
    if (seen.has(offer.link) || seen.has(listing)) return false;
    seen.add(offer.link).add(listing);
    return true;
  });
}

function sampleSearch(text, part) {
  const offers = demoOffers(text, part);
  const markets = Object.fromEntries(
    MARKETS.map(({ country }) => [
      country,
      { offers: offers.filter((offer) => offer.market === country).length, failed: false },
    ]),
  );
  return { offers, markets, upstreamCalls: 0 };
}

async function liveSearch(text, part, buyerCountry, { paying }) {
  const requests = planRequests(text, part, buyerCountry);
  const upstreamCalls = requests.filter(({ provider }) => provider === 'google').length;
  if (upstreamCalls) await reserveUpstreamCalls(upstreamCalls, { paying });

  const outcomes = await runRequests(requests);
  if (outcomes.every(({ failed }) => failed)) {
    throw new HttpError(502, 'search_down', 'Our search sources are not responding. Please try again in a minute.');
  }
  return {
    offers: removeDuplicates(outcomes.flatMap(({ offers }) => offers)),
    markets: summariseMarkets(outcomes),
    upstreamCalls,
  };
}

/** Runs an uncached search. The search is handed back if it fails. */
async function fetchOffers(text, part, buyerCountry, who) {
  const undoCharge = who ? await chargeSearch(who) : null;
  try {
    if (config.demoMode) return sampleSearch(text, part);
    const paying = !who || planFor(who.user).id !== 'free';
    return await liveSearch(text, part, buyerCountry, { paying });
  } catch (error) {
    await undoCharge?.();
    throw error;
  }
}

function priceOffer(offer, { text, part, buyerCountry, quantity, rates }) {
  const unitUsd = offer.price ? toUsd(offer.price, rates) : null;
  const shippingUsd =
    offer.localShipping && offer.shipsFrom === buyerCountry ? toUsd(offer.localShipping, rates) : null;
  return {
    id: createHash('sha256').update(offer.link).digest('hex').slice(0, 12),
    title: offer.title,
    seller: offer.seller,
    link: offer.link,
    image: offer.image,
    market: offer.market,
    shipsFrom: offer.shipsFrom,
    price: offer.price,
    condition: offer.condition,
    delivery: offer.delivery,
    stars: offer.stars,
    reviews: offer.reviews,
    match: classifyMatch({ part, query: text, title: offer.title, fromAlternativeSearch: offer.alternative }),
    days: typicalDelivery(offer.shipsFrom, buyerCountry),
    landed: unitUsd
      ? landedCost({
          goodsUsd: unitUsd * quantity,
          from: offer.shipsFrom,
          to: buyerCountry,
          category: part.category,
          shippingUsd,
        })
      : null,
  };
}

const MATCH_ORDER = { exact: 0, alternative: 1, check: 2, other: 3 };

/** Best matches first, then the lowest cost to the buyer's door. */
function compareOffers(a, b) {
  return (
    MATCH_ORDER[a.match] - MATCH_ORDER[b.match] || (a.landed?.total ?? Infinity) - (b.landed?.total ?? Infinity)
  );
}

const isNew = (offer) => !offer.condition || /^new\b/i.test(offer.condition);

/** Picks from offers already sorted by compareOffers. Used items are never the headline price. */
function pickHighlights(offers, part) {
  const cheapest = (match) => offers.find((offer) => offer.match === match && offer.landed && isNew(offer)) ?? null;
  if (!part.partNumber) return { best: cheapest('check'), alternative: null, saving: null };

  const best = cheapest('exact');
  const alternative = cheapest('alternative');
  // Only ever compares two real offers from this search.
  const saving =
    best && alternative && alternative.landed.total < best.landed.total
      ? {
          usd: Math.round((best.landed.total - alternative.landed.total) * 100) / 100,
          percent: Math.round((1 - alternative.landed.total / best.landed.total) * 100),
        }
      : null;
  return { best, alternative, saving };
}

/** The currency totals are shown in for a buyer country, and its rate. */
export function buyerCurrency(country, { rates, asOf }) {
  const [, code] = BUYER_COUNTRIES[country];
  return { code, perUsd: rates[code], asOf };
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
      log: 'Set SERPER_API_KEY and/or EBAY_CLIENT_ID + EBAY_CLIENT_SECRET',
    });
  }

  const part = analysePart(text);
  const cacheKey = `offers:${createHash('sha256')
    .update(JSON.stringify([CACHE_VERSION, text.toLowerCase(), buyerCountry, config.demoMode, config.ebayReady]))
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
  const offers = found.offers
    .map((offer) => priceOffer(offer, { text, part, buyerCountry, quantity, rates: exchange.rates }))
    .sort(compareOffers);

  if (who) await logSearch({ user: who.user, text, part, buyerCountry, offers, found, cached });

  return {
    query: text,
    part,
    country: buyerCountry,
    quantity,
    currency: buyerCurrency(buyerCountry, exchange),
    offers,
    markets: found.markets,
    ...pickHighlights(offers, part),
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
