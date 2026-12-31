// How offers are described, wherever they appear.
import { countryName, local, money, number, percent } from './format.js';
import { html } from './html.js';
import { state } from './state.js';

export const MATCHES = {
  exact: { label: 'Exact match', plural: 'Exact matches', about: 'These listings show the part number you searched for.' },
  alternative: {
    label: 'Alternative',
    plural: 'Alternatives',
    about: 'Sold as a replacement for your part number, usually by another brand. Confirm the fit with the seller.',
  },
  check: { label: 'Check fit', plural: 'Check fit', about: 'Close, but not confirmed. Compare sizes and ratings before you order.' },
  other: { label: 'Unlikely match', plural: 'Unlikely matches', about: 'These share some of your words but are probably something else.' },
};

const CATEGORIES = {
  hydraulic: 'hydraulic parts',
  bearings: 'bearings',
  fasteners: 'fasteners',
  filters: 'filters',
  electrical: 'electrical parts',
  cables: 'cables',
  seals: 'seals and gaskets',
  mining_drilling: 'mining and drilling parts',
  construction: 'construction machine parts',
  engines: 'engine parts',
  pneumatic: 'pneumatic parts',
  compressors: 'compressor parts',
  general: 'general machine parts',
};
export const categoryName = (category) => CATEGORIES[category] ?? CATEGORIES.general;

export const matchTag = (match) => html`<span class="tag tag-${match}">${MATCHES[match].label}</span>`;

/** The address of a search. One unit is the default, so it stays out of the link. */
export const searchPath = ({ query, quantity = 1, country }) =>
  `/search?${new URLSearchParams({ q: query, ...(quantity > 1 ? { qty: quantity } : {}), to: country })}`;

// Sample offers point at example.com, where there is nothing to visit.
const isSample = ({ link }) => link.startsWith('https://example.com/');

export function visitLink(offer, { quiet = false, small = false } = {}) {
  const size = small && 'btn-small';
  if (isSample(offer)) return html`<span class="btn ${size}" aria-disabled="true">Sample offer</span>`;
  const relation = state.config.features.affiliate ? 'noopener nofollow sponsored' : 'noopener nofollow';
  return html`<a class="btn ${quiet && 'btn-quiet'} ${size}" href="${offer.link}" target="_blank" rel="${relation}" data-offer="${offer.id}">View offer</a>`;
}

/** Shows how a landed cost is made up, and which parts of it are estimates. */
export function costTable({ price, landed, shipsFrom }, { currency, country, category, quantity }) {
  const line = (label, usd, note) => html`<tr>
    <th scope="row">${label}${note && html`<small>${note}</small>`}</th><td class="right num">${usd}</td></tr>`;
  const amount = (usd) => local(usd, currency);
  const estimate = (text) => html`<span class="estimate">${text}</span>`;

  const dutyNote = [
    `${percent(landed.dutyRate)} for ${categoryName(category)} from ${countryName(shipsFrom)}`,
    landed.additionalDutyRate > 0 && `includes ${percent(landed.additionalDutyRate)} in additional tariffs`,
    landed.dutyAssumed && `typical rate, as we have no table for ${countryName(country)}`,
  ].filter(Boolean);

  const listed = money(price.amount, price.currency);
  const goodsNote = quantity > 1 ? `${number(quantity)} at ${listed} each` : price.currency !== currency.code && listed;

  return html`<table>
    <tbody>
      ${line('Listed price', amount(landed.goods), goodsNote)}
      ${line('Shipping', amount(landed.shipping), landed.shippingQuoted ? 'Stated in the listing' : estimate(quantity > 1 ? 'Estimate for one small parcel. A heavy order costs more' : 'Estimate for a small parcel'))}
      ${landed.crossBorder &&
      html`${line('Import duty', amount(landed.duty), estimate(`Estimate: ${dutyNote.join(', ')}`))}
        ${line('Customs clearance', amount(landed.clearance), estimate('Estimate: typical courier or broker fee'))}`}
      ${landed.taxName &&
      line(landed.taxName, landed.taxIncluded ? 'Included' : amount(landed.tax), !landed.taxIncluded && percent(landed.taxRate))}
      <tr class="total"><th scope="row">Landed cost</th><td class="right num">${amount(landed.total)}</td></tr>
    </tbody>
  </table>`;
}
