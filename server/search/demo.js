// Sample offers for local development and demos without API keys. Only used
// when DEMO_MODE=1, and every response built from it is labelled as sample data.

import { MARKETS } from './markets.js';

const SELLERS = {
  US: ['Midwest Bearing Supply', 'Gulf Coast Hydraulics', 'Allied Industrial Parts'],
  IN: ['Pune Engineering Stores', 'Chennai Seals & Spares', 'Deccan Industrial'],
  CN: ['Ningbo Precision Parts', 'Wenzhou Fluid Power', 'Shandong Bearing Works'],
  GB: ['Sheffield Transmission', 'Humber Hydraulics'],
  DE: ['Ruhr Industriebedarf', 'Schwaben Dichtungstechnik'],
  AE: ['Jebel Ali Industrial', 'Sharjah Spares'],
  AU: ['Pilbara Mining Spares', 'Newcastle Bearings'],
  JP: ['Osaka Kikai Shokai', 'Nagoya Seimitsu'],
};
const PRICE_LEVEL = { US: 1, IN: 0.55, CN: 0.4, GB: 1.05, DE: 1.1, AE: 0.9, AU: 1.2, JP: 1 };
const PER_USD = { USD: 1, INR: 83.5, CNY: 7.25, GBP: 0.79, EUR: 0.92, AED: 3.67, AUD: 1.54, JPY: 150 };

function seededRandom(text) {
  let state = 2166136261;
  for (const char of text) state = Math.imul(state ^ char.codePointAt(0), 16777619);
  return () => {
    state = Math.imul(state ^ (state >>> 15), 2246822507);
    state = Math.imul(state ^ (state >>> 13), 3266489909);
    return ((state ^= state >>> 16) >>> 0) / 4294967296;
  };
}

export function demoOffers(query, part) {
  const random = seededRandom(query.toLowerCase());
  const base = 12 + random() * 160;
  const offers = [];

  for (const market of MARKETS) {
    for (const [index, seller] of SELLERS[market.country].entries()) {
      const alternative = Boolean(part.partNumber) && index > 0;
      const usd = base * PRICE_LEVEL[market.country] * (0.85 + random() * 0.5) * (alternative ? 0.6 : 1);
      const amount = Math.round(usd * PER_USD[market.currency] * 100) / 100;
      offers.push({
        source: 'google',
        market: market.country,
        shipsFrom: market.country,
        title: alternative ? `Replacement for ${query}, aftermarket` : query,
        seller,
        link: `https://example.com/sample-offer/${market.gl}/${index}?q=${encodeURIComponent(query)}`,
        image: null,
        price: { amount, currency: market.currency },
        localShipping: random() > 0.7 ? { amount: 0, currency: market.currency } : null,
        delivery: null,
        stars: Math.round((3.6 + random() * 1.4) * 10) / 10,
        reviews: Math.floor(random() * 240),
        condition: null,
        alternative,
      });
    }
  }
  return offers;
}
