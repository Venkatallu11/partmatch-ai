// Turns offers from many shops into one ranking for one buyer. The server ranks
// live offers with it, and the showcase ranks its sample offers with it.

import { landedCost } from './landed.js';
import { BUYER_COUNTRIES, typicalDelivery, wrongMains } from './markets.js';
import { classifyMatch, missingSizes, packSize } from './matching.js';
import { roundingIn, toUsd } from './money.js';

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

/** What a buyer should look at twice. Anything listed here moves an offer down. */
function doubtsAbout(offer, { text, part, country }) {
  const missing = part.partNumber ? [] : missingSizes(text, offer.title);
  const mains = MAINS_POWERED.has(part.category) ? wrongMains(offer.title, country) : null;
  return {
    ...(offer.versions ? { versions: true } : {}), // the price is for one of several sizes or types
    ...(missing.length ? { missing } : {}), // sizes of the request that the title does not give
    ...(mains ? { mains } : {}), // made for another mains voltage
  };
}
const MAINS_POWERED = new Set(['tools', 'instruments', 'construction', 'general']);
const DOUBT_WEIGHTS = { versions: 1, missing: 2, mains: 2, cheap: 4 };
const doubt = ({ doubts }) => Object.keys(doubts).reduce((sum, kind) => sum + DOUBT_WEIGHTS[kind], 0);

/**
 * Prices an offer for the whole quantity, in packs of the size its title gives. Shipping stated
 * for the buyer's own country counts as it is, once per pack when the shop states it per item.
 */
function priceOffer(offer, { text, part, country, quantity, rates, round }) {
  const pack = packSize(offer.title);
  const packs = Math.ceil(quantity / pack);
  const priceUsd = offer.price ? toUsd(offer.price, rates) : null;
  const shippingUsd = offer.shipping?.to === country ? toUsd(offer.shipping, rates) : null;
  const times = offer.shipping?.each ? packs : 1;
  return {
    id: offerId(offer.link),
    title: offer.title,
    seller: offer.seller,
    link: offer.link,
    image: offer.image,
    market: offer.market,
    shipsFrom: offer.shipsFrom,
    price: offer.price,
    pack,
    packs,
    condition: offer.condition,
    stars: offer.stars,
    reviews: offer.reviews,
    match: classifyMatch({ part, query: text, title: offer.title, kind: offer.kind, priceUsd, fromAlternativeSearch: offer.alternative }),
    doubts: doubtsAbout(offer, { text, part, country }),
    days: offer.days ?? typicalDelivery(offer.shipsFrom, country),
    daysStated: Boolean(offer.days),
    landed: priceUsd
      ? {
          ...landedCost({
            goodsUsd: priceUsd * packs,
            from: offer.shipsFrom,
            to: country,
            category: part.category,
            shippingUsd: shippingUsd === null ? null : shippingUsd * times,
            round,
          }),
          shippingTimes: shippingUsd ? times : 1,
        }
      : null,
  };
}

const median = (values) => values.toSorted((a, b) => a - b)[values.length >> 1];

/** Marks offers far below the rest, by listing and by piece: often an accessory, or one part of the thing. */
function markFarTooCheap(offers) {
  for (const match of ['exact', 'check']) {
    const group = offers
      .filter((offer) => offer.match === match && offer.landed)
      .map((offer) => ({ offer, listing: offer.landed.goods / offer.packs, piece: offer.landed.goods / offer.packs / offer.pack }));
    if (group.length < 5) continue;
    const limits = { listing: median(group.map(({ listing }) => listing)) / 5, piece: median(group.map(({ piece }) => piece)) / 5 };
    for (const { offer, listing, piece } of group) if (listing < limits.listing && piece < limits.piece) offer.doubts.cheap = true;
  }
}

const MATCH_ORDER = { exact: 0, alternative: 1, check: 2, other: 3 };

/** Best matches first, then those without doubts, then the lowest cost to the buyer's door. */
const compareOffers = (a, b) =>
  MATCH_ORDER[a.match] - MATCH_ORDER[b.match] || doubt(a) - doubt(b) || (a.landed?.total ?? Infinity) - (b.landed?.total ?? Infinity);

export const isNew = ({ condition }) => !condition || condition === 'New';

/** Picks from offers already sorted by compareOffers. Used items are only a headline when nothing new is on offer. */
function pickHighlights(offers, part, round) {
  const candidates = (match) => offers.filter((offer) => offer.match === match && offer.landed);
  const first = (found) => found.find(isNew) ?? found[0] ?? null;
  const sameKind = candidates(part.partNumber ? 'exact' : 'check');
  const best = first(sameKind);
  const alternative = part.partNumber ? first(candidates('alternative')) : null;

  // Only ever compares two new, real offers from this search.
  const comparable = best && alternative && isNew(best) && isNew(alternative);
  const saving =
    comparable && alternative.landed.total < best.landed.total
      ? {
          usd: round(best.landed.total - alternative.landed.total),
          percent: Math.round((1 - alternative.landed.total / best.landed.total) * 100),
        }
      : null;

  // The offer that looks cheapest in the shop, when it is not the cheapest delivered.
  const rivals = sameKind.filter((offer) => isNew(offer) && doubt(offer) === 0);
  const tempting = rivals.reduce((low, offer) => (offer.landed.goods < low.landed.goods ? offer : low), best);
  const priceTag =
    best && tempting.landed.goods < best.landed.goods && tempting.landed.total > best.landed.total
      ? { offer: tempting, extraUsd: round(tempting.landed.total - best.landed.total) }
      : null;
  return { best, alternative, saving, priceTag };
}

/** Costs are for the whole quantity, because fixed costs can make another seller the cheapest. */
export function rankOffers(offers, { text, part, country, quantity = 1, rates }) {
  const round = roundingIn(buyerCurrency(country, { rates }));
  const ranked = offers.map((offer) => priceOffer(offer, { text, part, country, quantity, rates, round }));
  markFarTooCheap(ranked);
  ranked.sort(compareOffers);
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
      condition: offer.condition,
      doubts: offer.doubts,
      pack: offer.pack,
      packs: offer.packs,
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
