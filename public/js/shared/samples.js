// Sample offers for the showcase, and for development without API keys.
// The shops do not exist: each is named after the word for "sample" in its
// market. Answers built from these offers are always labelled as samples.

import { MARKETS } from './markets.js';
import { APPROXIMATE_RATES } from './money.js';
import { analysePart } from './parts.js';
import { buyerCurrency, rankOffers } from './rank.js';

/** What each sample shop sells, its price against the US price, and its delivery charge at home. */
const SHOPS = {
  US: [
    { name: 'Sample City Supply', sells: 'exact', level: 1 },
    { name: 'Demo Industrial Parts', sells: 'alternative', level: 0.66, delivery: 0 },
    { name: 'Example Surplus', sells: 'used', level: 0.45, delivery: 9.5 },
    { name: 'Specimen Print Shop', sells: 'paper', level: 0 },
  ],
  IN: [
    { name: 'Namuna Engineering Stores', sells: 'exact', level: 0.74, delivery: 0 },
    { name: 'Udaharan Industrial Spares', sells: 'alternative', level: 0.4, delivery: 120 },
  ],
  CN: [
    { name: 'Yangpin Precision Parts', sells: 'exact', level: 0.52 },
    { name: 'Shili Industrial', sells: 'alternative', level: 0.27 },
  ],
  GB: [
    { name: 'Specimen & Sons', sells: 'exact', level: 1.02, delivery: 4.95 },
    { name: 'Example Engineering Supplies', sells: 'similar', level: 0.93 },
  ],
  DE: [
    { name: 'Muster Industriebedarf', sells: 'exact', level: 1.06, delivery: 5.9 },
    { name: 'Beispiel Technik', sells: 'alternative', level: 0.7 },
  ],
  AE: [{ name: 'Namudhaj Industrial', sells: 'exact', level: 0.95 }],
  AU: [
    { name: 'Sample Creek Spares', sells: 'exact', level: 1.24, delivery: 0 },
    { name: 'Example Mine Supply', sells: 'similar', level: 1.1 },
  ],
  JP: [{ name: 'Mihon Kikai', sells: 'exact', level: 0.98 }],
};

/** Parts the showcase knows by number. `usd` is a typical US price, not a quote. `notAt` are shops without it. */
const KNOWN_PARTS = [
  { number: '6205-2RS', brand: 'SKF', name: 'deep groove ball bearing', detail: '25 x 52 x 15 mm, sealed', usd: 14.2, picture: 'bearing', similar: '6205-2RSH' },
  { number: 'P553000', brand: 'Donaldson', name: 'lube filter', detail: 'spin-on, full flow', usd: 42.5, picture: 'filter', notAt: ['Mihon Kikai', 'Beispiel Technik'] },
  { number: '332/Y8994', brand: 'JCB', name: 'bucket cylinder seal kit', detail: 'for 3DX backhoe loader', usd: 26.8, picture: 'seals', notAt: ['Mihon Kikai', 'Yangpin Precision Parts'] },
  { number: 'D1VW020BNJW', brand: 'Parker', name: 'directional control valve', detail: 'single solenoid, 24 V DC, NG6', usd: 318, picture: 'valve', similar: 'D1VW020BNJW91', notAt: ['Namuna Engineering Stores', 'Udaharan Industrial Spares', 'Sample Creek Spares'] },
  { number: '3RT2026-1BB40', brand: 'Siemens', name: 'contactor', detail: '25 A, 11 kW, 24 V DC coil', usd: 88, picture: 'contactor' },
  { number: 'DSBC-50-100-PPVA-N3', brand: 'Festo', name: 'pneumatic cylinder', detail: 'bore 50 mm, stroke 100 mm', usd: 164, picture: 'cylinder', similar: 'DSBC-50-100-PPVA-N3T1', notAt: ['Udaharan Industrial Spares', 'Sample City Supply', 'Namudhaj Industrial'] },
  { number: '30205', brand: 'Timken', name: 'tapered roller bearing', detail: '25 x 52 x 16.25 mm', usd: 18.6, picture: 'bearing-tapered', similar: '30205A', notAt: ['Specimen & Sons'] },
  { number: '1R-0750', brand: 'Caterpillar', name: 'fuel filter', detail: 'high efficiency, spin-on', usd: 36, picture: 'filter-fuel', notAt: ['Muster Industriebedarf', 'Shili Industrial'] },
];

/** Words that tell what a part looks like and roughly costs. The first match counts. */
const KINDS = [
  { words: /\btaper(ed)?\b.*\bbearings?\b/i, usd: [14, 60], picture: 'bearing-tapered' },
  { words: /\b(2rs|2rs1|2rsh|2rsr|llu|ddu|sealed)\b|\d(-|\s)?(2rs|llu|ddu)/i, usd: [7, 38], picture: 'bearing' },
  { words: /\bball bearings?\b/i, usd: [7, 38], picture: 'bearing-open' },
  { words: /\bbearings?\b/i, usd: [9, 85] },
  { words: /\b(o-?rings?|seals?|packings?|wipers?)\b/i, usd: [4, 65], picture: 'seals' },
  { words: /\bgaskets?\b/i, usd: [5, 48] },
  { words: /\bfuel\b.*\bfilters?\b/i, usd: [14, 52], picture: 'filter-fuel' },
  { words: /\b(oil|lube|spin-?on)\b.*\bfilters?\b/i, usd: [11, 48], picture: 'filter' },
  { words: /\bfilters?\b/i, usd: [14, 95] },
  { words: /\b(bolts?|screws?|nuts?|washers?|studs?)\b/i, usd: [0.4, 3.2], picture: 'bolts' },
  { words: /\b(cables?|wires?|cords?)\b/i, usd: [2.4, 9], picture: 'cable' },
  { words: /\bcontactors?\b/i, usd: [38, 160], picture: 'contactor' },
  { words: /\b(proximity|inductive)\b/i, usd: [24, 96], picture: 'sensor' },
  { words: /\b(solenoid|directional|control)\b.*\bvalves?\b/i, usd: [120, 420], picture: 'valve' },
  { words: /\bvalves?\b/i, usd: [45, 380] },
  { words: /\bpneumatic\b.*\bcylinders?\b|\bcylinders?\b.*\bpneumatic\b/i, usd: [60, 260], picture: 'cylinder' },
  { words: /\bcylinders?\b/i, usd: [180, 900] },
  { words: /\bgear\s*pumps?\b|\bhydraulic\s*pumps?\b/i, usd: [140, 680], picture: 'pump' },
  { words: /\bpumps?\b/i, usd: [120, 720] },
  { words: /\bhydraulic\s*motors?\b/i, usd: [180, 780] },
  { words: /\b(motors?|kw|pole)\b/i, usd: [150, 460], picture: 'motor' },
  { words: /\bpistons?\b/i, usd: [45, 210], picture: 'piston' },
  { words: /\b(v-?belts?|belts?)\b/i, usd: [8, 46], picture: 'belt' },
  { words: /\b(gears?|sprockets?|pinions?)\b/i, usd: [28, 190], picture: 'gear' },
  { words: /\b(button\s*bits?|drill\s*bits?|bits?)\b/i, usd: [45, 210], picture: 'button-bit' },
  { words: /\b(bush(es|ing|ings)?|pins?)\b/i, usd: [12, 85], picture: 'bush' },
  { words: /\b(sensors?|switch(es)?|relays?|breakers?|plc)\b/i, usd: [18, 240] },
  { words: /\b(hoses?|couplings?|fittings?|rollers?|chains?|shafts?|springs?|injectors?|turbos?|compressors?|nozzles?|rods?|teeth|tooth|blades?|gauges?|fans?|heaters?|wheels?|clutch(es)?|brakes?|pads?|engines?|pulleys?|joints?|actuators?)\b/i, usd: [15, 260] },
];

/** Price ranges for part numbers the showcase does not know. */
const CATEGORY_PRICES = {
  bearings: [9, 85], seals: [6, 65], filters: [14, 95], fasteners: [0.4, 3.2], electrical: [30, 240], cables: [2.4, 9],
  hydraulic: [70, 560], pneumatic: [30, 260], engines: [45, 420], compressors: [35, 380], construction: [28, 340],
  mining_drilling: [55, 460], general: [18, 240],
};

const CATEGORY_NOUNS = {
  bearings: 'bearing', seals: 'seal', filters: 'filter', hydraulic: 'hydraulic part', pneumatic: 'pneumatic part',
  electrical: 'electrical part', engines: 'engine part', compressors: 'compressor part', cables: 'cable',
};

// Pictures of the same part by another maker.
const OTHER_MAKERS = new Set(['filter', 'seals', 'valve', 'cylinder', 'contactor']);
const pictureFile = (picture, otherMaker) =>
  picture ? `/img/parts/${picture}${otherMaker && OTHER_MAKERS.has(picture) ? '-alt' : ''}.webp` : null;

/** Random numbers that are the same every time for the same text, so results never jump around. */
function seededRandom(text) {
  let state = 2166136261;
  for (const char of text) state = Math.imul(state ^ char.codePointAt(0), 16777619);
  return () => {
    state = Math.imul(state ^ (state >>> 15), 2246822507);
    state = Math.imul(state ^ (state >>> 13), 3266489909);
    return ((state ^= state >>> 16) >>> 0) / 4294967296;
  };
}

const compact = (text) => text.toLowerCase().replace(/[^a-z0-9]/g, '');
const capital = (text) => text.charAt(0).toUpperCase() + text.slice(1);
const tidy = (text) => text.replace(/\s+/g, ' ').replace(/^[\s,;:-]+|[\s,;:-]+$/g, '');

/** Works out what the sample shops would list for this text, or null when it is not a machine part. */
function describe(query, part, random) {
  const known = part.partNumber && KNOWN_PARTS.find(({ number }) => compact(number) === compact(part.partNumber));
  if (known) return known;

  const kind = KINDS.find(({ words }) => words.test(query));
  if (!kind && !part.partNumber && !part.brand && !/\d/.test(query)) return null;
  const [low, high] = kind?.usd ?? CATEGORY_PRICES[part.category] ?? CATEGORY_PRICES.general;
  const usd = low * (high / low) ** random();
  if (!part.partNumber) return { text: tidy(query), usd, picture: kind?.picture };

  // Keep the visitor's own words for what it is, without the number and the maker.
  const words = query
    .split(/\s+/)
    .filter((word) => compact(word) !== compact(part.partNumber) && !(part.brand && compact(part.brand).includes(compact(word))))
    .join(' ');
  return {
    number: part.partNumber,
    brand: part.brand,
    name: tidy(words) || CATEGORY_NOUNS[part.category] || 'spare part',
    usd,
    picture: kind?.picture,
    similar: `${part.partNumber}A`,
  };
}

const TITLES = {
  exact: [
    ({ brand, number, name, detail }) => [[brand, number, name].filter(Boolean).join(' '), detail],
    ({ brand, number, name, detail }) => [`${number} ${name}`, brand, detail],
    ({ brand, number, name }) => [`${capital(name)} ${number}`, brand],
    ({ brand, number, name }) => [[brand, name, number].filter(Boolean).join(' '), 'new'],
  ],
  alternative: [
    ({ brand, number, name, detail }) => [`Replacement for ${[brand, number].filter(Boolean).join(' ')}`, name, detail],
    ({ brand, number, name }) => [`Aftermarket ${name}`, `fits ${[brand, number].filter(Boolean).join(' ')}`],
    ({ number, name, detail }) => [`${capital(name)} compatible with ${number}`, detail],
  ],
  used: [({ brand, number, name }) => [`${[brand, number, name].filter(Boolean).join(' ')}`, 'used, tested']],
  similar: [({ brand, similar, name, detail }) => [[brand, similar, name].filter(Boolean).join(' '), detail]],
  paper: [({ brand, name }) => [`${brand ?? capital(name)} product catalogue`, 'printed']],
  words: [({ text }) => [text], ({ text }) => [text, 'new'], ({ text }) => [text, 'ex stock'], ({ text }) => [text, 'industrial quality'], ({ text }) => [text, 'boxed']],
};

const wholeAmounts = new Set(['JPY', 'INR']);
function inCurrency(usd, currency) {
  const amount = usd * APPROXIMATE_RATES[currency];
  return wholeAmounts.has(currency) ? Math.max(1, Math.round(amount)) : Math.round(amount * 100) / 100;
}

/** Offers in the same form as live ones, for ranking by the same code. */
function sampleOffers(query, part) {
  const random = seededRandom(compact(query));
  const item = describe(query, part, random);
  if (!item) return [];
  const known = KNOWN_PARTS.includes(item);

  const used = {};
  const offers = [];
  for (const { country, gl, currency } of MARKETS) {
    for (const [index, shop] of SHOPS[country].entries()) {
      const spread = 0.93 + random() * 0.14;
      const inStock = item.notAt ? !item.notAt.includes(shop.name) : known || random() > 0.12;
      if (!inStock) continue;
      if (shop.sells === 'similar' && item.number && !item.similar) continue;
      if (shop.sells === 'paper' && !item.brand) continue;

      const style = item.number ? shop.sells : 'words';
      const turn = (used[style] = (used[style] ?? -1) + 1);
      const title = TITLES[style][turn % TITLES[style].length](item).filter(Boolean).join(', ');
      const paper = shop.sells === 'paper';
      const otherMaker = shop.sells === 'alternative';
      offers.push({
        source: 'google',
        market: country,
        shipsFrom: country,
        title: capital(title),
        seller: shop.name,
        link: `https://example.com/sample-offer/${gl}/${index}?q=${encodeURIComponent(query)}`,
        image: paper ? null : pictureFile(item.picture, otherMaker),
        price: { amount: inCurrency(paper ? 6.5 : item.usd * shop.level * spread, currency), currency },
        localShipping: shop.delivery === undefined ? null : { amount: shop.delivery, currency },
        delivery: null,
        stars: null,
        reviews: null,
        condition: shop.sells === 'used' ? 'Used' : null,
        alternative: otherMaker,
      });
    }
  }
  return offers;
}

/** The sample version of asking every market. */
export function sampleSearch(query, part) {
  const offers = sampleOffers(query, part);
  const found = (country) => offers.filter((offer) => offer.market === country).length;
  return { offers, markets: Object.fromEntries(MARKETS.map(({ country }) => [country, { offers: found(country), failed: false }])) };
}

/** The answer to a search among the sample offers, in the form the server gives. */
export function sampleResult({ text, country, quantity = 1 }) {
  const part = analysePart(text);
  const { offers, markets } = sampleSearch(text, part);
  const rates = APPROXIMATE_RATES;
  return {
    query: text,
    part,
    country,
    quantity,
    currency: buyerCurrency(country, { rates, asOf: null }),
    ...rankOffers(offers, { text, part, country, quantity, rates }),
    markets,
    fetchedAt: new Date().toISOString(),
    cached: false,
    demo: true,
  };
}
