// Countries the product knows about: where it searches, and where buyers are.

export const EU = new Set([
  'AT', 'BE', 'BG', 'CY', 'CZ', 'DE', 'DK', 'EE', 'ES', 'FI', 'FR', 'GR', 'HR', 'HU',
  'IE', 'IT', 'LT', 'LU', 'LV', 'MT', 'NL', 'PL', 'PT', 'RO', 'SE', 'SI', 'SK',
]);

/** Google Shopping markets searched for every request. */
export const MARKETS = [
  { country: 'US', gl: 'us', hl: 'en', currency: 'USD' },
  { country: 'IN', gl: 'in', hl: 'en', currency: 'INR' },
  { country: 'CN', gl: 'cn', hl: 'zh-cn', currency: 'CNY' },
  { country: 'GB', gl: 'gb', hl: 'en', currency: 'GBP' },
  { country: 'DE', gl: 'de', hl: 'de', currency: 'EUR' },
  { country: 'AE', gl: 'ae', hl: 'en', currency: 'AED' },
  { country: 'AU', gl: 'au', hl: 'en', currency: 'AUD' },
  { country: 'JP', gl: 'jp', hl: 'ja', currency: 'JPY' },
];

/** Buyer countries on offer, with the currency totals are shown in. */
export const BUYER_COUNTRIES = {
  US: ['United States', 'USD'],
  IN: ['India', 'INR'],
  GB: ['United Kingdom', 'GBP'],
  DE: ['Germany', 'EUR'],
  AE: ['United Arab Emirates', 'AED'],
  AU: ['Australia', 'AUD'],
  AT: ['Austria', 'EUR'],
  BE: ['Belgium', 'EUR'],
  BR: ['Brazil', 'BRL'],
  CA: ['Canada', 'CAD'],
  CN: ['China', 'CNY'],
  DK: ['Denmark', 'DKK'],
  EG: ['Egypt', 'EGP'],
  FR: ['France', 'EUR'],
  ID: ['Indonesia', 'IDR'],
  IE: ['Ireland', 'EUR'],
  IT: ['Italy', 'EUR'],
  JP: ['Japan', 'JPY'],
  KE: ['Kenya', 'KES'],
  MY: ['Malaysia', 'MYR'],
  MX: ['Mexico', 'MXN'],
  NL: ['Netherlands', 'EUR'],
  NZ: ['New Zealand', 'NZD'],
  NG: ['Nigeria', 'NGN'],
  PH: ['Philippines', 'PHP'],
  PL: ['Poland', 'PLN'],
  PT: ['Portugal', 'EUR'],
  SA: ['Saudi Arabia', 'SAR'],
  SG: ['Singapore', 'SGD'],
  ZA: ['South Africa', 'ZAR'],
  ES: ['Spain', 'EUR'],
  SE: ['Sweden', 'SEK'],
  TH: ['Thailand', 'THB'],
};

export const DEFAULT_COUNTRY = 'US';

export const isBuyerCountry = (code) => Object.hasOwn(BUYER_COUNTRIES, code);

/** eBay sites that match a buyer's country. Everyone else searches ebay.com. */
const EBAY_SITES = new Set(['US', 'GB', 'DE', 'AU', 'AT', 'BE', 'CA', 'ES', 'FR', 'IE', 'IT', 'NL', 'PL', 'SG']);
export const ebaySite = (country) => (EBAY_SITES.has(country) ? country : 'US');

// Mains voltage is about 120 V here and 230 V nearly everywhere else. Brazil has both.
const LOW_VOLTAGE = new Set(['US', 'CA', 'MX', 'JP']);

/** The mains voltage an offer is made for, when it will not run on the buyer's supply. Otherwise null. */
export function wrongMains(title, country) {
  if (country === 'BR') return null;
  const volts = [...title.matchAll(/\b(\d{3})\s?(?:-\s?(\d{3})\s?)?v(?:ac|olts?)?\b/gi)].flatMap(([, low, high]) => [low, high].filter(Boolean).map(Number));
  const made = volts.filter((value) => (value >= 100 && value <= 130) || (value >= 200 && value <= 250));
  const suits = (value) => (value <= 130) === LOW_VOLTAGE.has(country);
  return made.length && !made.some(suits) ? made[0] : null;
}

const FAST_EXPORTERS = new Set(['US', 'GB', 'DE', 'FR', 'NL', 'CA', 'AU', 'JP', 'SG']);
const SLOW_EXPORTERS = new Set(['CN', 'PK', 'BD', 'NG', 'KE', 'EG', 'ID', 'PH']);

/** Typical delivery time in days. A rule of thumb, not a carrier quote. */
export function typicalDelivery(from, to) {
  if (from === to) return { min: 1, max: 5 };
  if (EU.has(from) && EU.has(to)) return { min: 3, max: 7 };
  if (FAST_EXPORTERS.has(from)) return { min: 3, max: 10 };
  if (SLOW_EXPORTERS.has(from)) return { min: 14, max: 35 };
  return { min: 7, max: 21 };
}
