// Turns offers from many shops into one ranking for one buyer. The server ranks
// live offers with it, and the showcase ranks its sample offers with it.

import { landedCost } from './landed.js';
import { BUYER_COUNTRIES, typicalDelivery } from './markets.js';
import { roundingIn, toUsd } from './money.js';
import { classifyMatch } from './parts.js';

/** A short, stable name for an offer, made from its link. */
function offerId(link) {
  let [a, b] = [0x811c9dc5, 0x1000193];
  for (let index = 0; index < link.length; index++) {
    const code = link.charCodeAt(index);
    a = Math.imul(a ^ code, 0x1000193);
    b = Math.imul(b + code, 0x85ebca6b) ^ (b >>> 13);
  }
  return [a, b].map((half) => (half >>> 0).toString(16).padStart(8, '0')).join('');
}

function priceOffer(offer, { text, part, country, quantity, rates, round }) {
  const unitUsd = offer.price ? toUsd(offer.price, rates) : null;
  const shippingUsd = offer.localShipping && offer.shipsFrom === country ? toUsd(offer.localShipping, rates) : null;
  return {
    id: offerId(offer.link),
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
    days: typicalDelivery(offer.shipsFrom, country),
    landed: unitUsd
      ? landedCost({ goodsUsd: unitUsd * quantity, from: offer.shipsFrom, to: country, category: part.category, shippingUsd, round })
      : null,
  };
}

const MATCH_ORDER = { exact: 0, alternative: 1, check: 2, other: 3 };

/** Best matches first, then the lowest cost to the buyer's door. */
const compareOffers = (a, b) =>
  MATCH_ORDER[a.match] - MATCH_ORDER[b.match] || (a.landed?.total ?? Infinity) - (b.landed?.total ?? Infinity);

const isNew = (offer) => !offer.condition || /^new\b/i.test(offer.condition);

/** Picks from offers already sorted by compareOffers. Used items are never the headline price. */
function pickHighlights(offers, part, round) {
  const candidates = (match) => offers.filter((offer) => offer.match === match && offer.landed && isNew(offer));
  const sameKind = candidates(part.partNumber ? 'exact' : 'check');
  const best = sameKind[0] ?? null;
  const alternative = part.partNumber ? (candidates('alternative')[0] ?? null) : null;

  // Only ever compares two real offers from this search.
  const saving =
    best && alternative && alternative.landed.total < best.landed.total
      ? {
          usd: round(best.landed.total - alternative.landed.total),
          percent: Math.round((1 - alternative.landed.total / best.landed.total) * 100),
        }
      : null;

  // The offer that looks cheapest in the shop, when it is not the cheapest delivered.
  const tempting = sameKind.reduce((low, offer) => (offer.landed.goods < low.landed.goods ? offer : low), best);
  const priceTag =
    best && tempting.landed.goods < best.landed.goods && tempting.landed.total > best.landed.total
      ? { offer: tempting, extraUsd: round(tempting.landed.total - best.landed.total) }
      : null;
  return { best, alternative, saving, priceTag };
}

/** Costs are for the whole quantity, because fixed costs can make another seller the cheapest. */
export function rankOffers(offers, { text, part, country, quantity = 1, rates }) {
  const round = roundingIn(buyerCurrency(country, { rates }));
  const ranked = offers.map((offer) => priceOffer(offer, { text, part, country, quantity, rates, round })).sort(compareOffers);
  return { offers: ranked, ...pickHighlights(ranked, part, round) };
}

/** The currency totals are shown in for a buyer country, and its rate. */
export function buyerCurrency(country, { rates, asOf }) {
  const [, code] = BUYER_COUNTRIES[country];
  return { code, perUsd: rates[code], asOf };
}

/** The parts of an offer worth keeping once the search result is gone. */
export function offerSnapshot(offer) {
  return (
    offer && {
      title: offer.title,
      seller: offer.seller,
      link: offer.link,
      image: offer.image,
      shipsFrom: offer.shipsFrom,
      match: offer.match,
      price: offer.price,
      days: offer.days,
      landed: offer.landed,
    }
  );
}

/** What a parts list keeps of the search for one of its lines. */
export const lineResult = ({ best, alternative, offers, currency, demo }) => ({
  best: offerSnapshot(best),
  alternative: offerSnapshot(alternative),
  offers: offers.length,
  currency,
  demo,
});

/** Both branches count, so the cheapest route to the same part is tracked. */
export function cheapestOffer({ best, alternative }) {
  return [best, alternative].filter(Boolean).sort((a, b) => a.landed.total - b.landed.total)[0] ?? null;
}
