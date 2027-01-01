// The search of the public site, for which nobody needs an account. It asks eBay only,
// which is free, so no visitor can spend the owner's money. The browser ranks the offers
// and works out the costs, so the answer is the same for everyone who buys in a country,
// and Vercel's cache hands it out again without asking eBay.

import { chosenCountry } from '../countries.js';
import { config } from '../config.js';
import { HttpError, json } from '../http.js';
import { analysePart } from '../../public/js/shared/parts.js';
import { textField } from '../validate.js';
import { removeDuplicates, shortlist } from './engine.js';
import { runRequests } from './providers.js';
import { exchangeRates } from './rates.js';

const HOUR = 3600;
const FEW = 8;

// eBay allows 5,000 calls a day. Counted in this server's memory, which is enough to
// stop one visitor, or one runaway script, from using them all up.
const LIMITS = { perVisitor: 150, perHour: 600 };
let counted = { hour: 0, total: 0, visitors: new Map() };

function countSearch(visitor) {
  const hour = Math.floor(Date.now() / (HOUR * 1000));
  if (counted.hour !== hour) counted = { hour, total: 0, visitors: new Map() };
  const own = counted.visitors.get(visitor) ?? 0;
  if (own >= LIMITS.perVisitor || counted.total >= LIMITS.perHour) {
    const minutes = 60 - new Date().getUTCMinutes();
    throw new HttpError(429, 'slow_down', `Too many searches right now. Try again in ${minutes} ${minutes === 1 ? 'minute' : 'minutes'}.`);
  }
  counted.total++;
  counted.visitors.set(visitor, own + 1);
}

async function askEbay(text, part, buyerCountry) {
  const ask = async (words) => {
    const [{ offers, failed }] = await runRequests([{ provider: 'ebay', text: words, buyerCountry }]);
    if (failed) throw new HttpError(502, 'search_down', 'eBay is not answering right now. Please try again in a minute.');
    return offers;
  };
  const offers = await ask(text);
  // Some sellers give the number without the maker.
  const numberAlone = part.partNumber && part.brandTyped && offers.length < FEW;
  return removeDuplicates(numberAlone ? [...offers, ...(await ask(part.partNumber))] : offers);
}

/** GET /api/offers?q=SKF+6205&to=IN */
export async function publicOffers({ url, visitor }) {
  const params = Object.fromEntries(url.searchParams);
  const text = textField(params, 'q', { label: 'Search', min: 2, max: 200 });
  const country = chosenCountry(params.to, null);
  if (!country) throw new HttpError(400, 'invalid', 'Choose a delivery country from the list.', { field: 'country' });
  if (!config.ebayReady) {
    throw new HttpError(503, 'search_not_configured', 'Live search is not switched on yet.', { log: 'Set EBAY_CLIENT_ID and EBAY_CLIENT_SECRET' });
  }

  countSearch(visitor);
  const part = analysePart(text);
  const [found, { rates, asOf }] = await Promise.all([askEbay(text, part, country), exchangeRates()]);
  const offers = shortlist(found, { text, part, country, rates });

  // eBay wants listings to be no more than a few hours old.
  const fresh = offers.length ? 3 * HOUR : HOUR / 6;
  return json(
    { offers, found: found.length, markets: { EBAY: { offers: found.length, failed: false } }, rates, asOf, fetchedAt: new Date().toISOString() },
    { headers: { 'cache-control': `public, max-age=600, s-maxage=${fresh}, stale-while-revalidate=${fresh}` } },
  );
}
