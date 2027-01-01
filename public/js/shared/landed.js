import { BUYER_COUNTRIES, EU } from './markets.js';
import { TAX_RATES } from './tax-rates.js';

// Shops quote prices without sales tax here. Everywhere else the listed price
// already includes VAT or GST (Google's rule for merchants).
const PRICES_EXCLUDE_TAX = new Set(['US', 'CA']);

// Duty is charged on the goods alone here, and on goods plus freight elsewhere.
const DUTY_EXCLUDES_FREIGHT = new Set(['US', 'CA', 'AU', 'NZ', 'ZA']);

const zone = (country) => (EU.has(country) ? 'EU' : country);
const cents = (value) => Math.round(value * 100) / 100;

function dutyRate(from, to, category) {
  const table = TAX_RATES.import_duties[zone(to)];
  const normal = table ? (table[category] ?? table.general) : TAX_RATES.unknown_duty;
  const extra = TAX_RATES.additional_duties[zone(to)]?.[zone(from)];
  const total = extra ? (extra.add ? normal + extra.add : Math.max(normal, extra.floor)) : normal;
  return { total, additional: total - normal, assumed: !table };
}

function shippingEstimate(from, to) {
  if (from === to) return TAX_RATES.shipping_domestic_usd;
  const table = TAX_RATES.shipping_air_usd[from] ?? TAX_RATES.shipping_air_usd.default;
  return table[to] ?? table.default;
}

function clearanceFee(goodsUsd) {
  const { small, formal, formal_from: formalFrom } = TAX_RATES.clearance_fee_usd;
  return goodsUsd < formalFrom ? small : formal;
}

/**
 * Estimated cost of getting goods to the buyer, in US dollars. `goodsUsd` is
 * the price of the whole order; shipping and clearance are one small parcel's.
 * Assumes the goods were made in the country they ship from. `round` makes every
 * line an amount the buyer's currency can show.
 */
export function landedCost({ goodsUsd, from, to, category = 'general', shippingUsd = null, round = cents }) {
  const sameTaxArea = from === to || (EU.has(from) && EU.has(to));
  const shipping = shippingUsd ?? shippingEstimate(from, to);
  const tax = TAX_RATES.local_tax[to];
  const taxIncluded = sameTaxArea && !PRICES_EXCLUDE_TAX.has(to);

  const duty = sameTaxArea ? { total: 0, additional: 0, assumed: false } : dutyRate(from, to, category);
  const dutyUsd = duty.total * (goodsUsd + (DUTY_EXCLUDES_FREIGHT.has(to) ? 0 : shipping));
  const taxUsd = taxIncluded || !tax ? 0 : tax.rate * (goodsUsd + shipping + dutyUsd);

  const lines = {
    goods: round(goodsUsd),
    shipping: round(shipping),
    duty: round(dutyUsd),
    clearance: sameTaxArea ? 0 : round(clearanceFee(goodsUsd)),
    tax: round(taxUsd),
  };
  return {
    ...lines,
    shippingQuoted: shippingUsd !== null,
    dutyRate: duty.total,
    additionalDutyRate: duty.additional,
    dutyAssumed: duty.assumed,
    taxRate: tax?.rate ?? 0,
    taxName: tax?.name ?? null,
    taxIncluded,
    crossBorder: !sameTaxArea,
    // The rounded lines, so the breakdown a buyer sees always adds up.
    total: round(Object.values(lines).reduce((sum, value) => sum + value, 0)),
  };
}

for (const country of Object.keys(BUYER_COUNTRIES)) {
  if (!TAX_RATES.local_tax[country]) throw new Error(`tax-rates.js has no local_tax entry for ${country}`);
}
