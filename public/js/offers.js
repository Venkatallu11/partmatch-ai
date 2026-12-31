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
  other: { label: 'Unlikely match', plural: 'Unlikely', about: 'These share some of your words but are probably something else.' },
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

/** The part as the shop shows it. Left empty, it draws a plain nut instead. */
export const picture = (image, size = '') =>
  html`<span class="picture ${size}">${image && html`<img src="${image}" alt="" loading="lazy" referrerpolicy="no-referrer">`}</span>`;

// Sample offers point at example.com, where there is nothing to visit.
const isSample = ({ link }) => link.startsWith('https://example.com/');

export function visitLink(offer, { quiet = false, small = false } = {}) {
  const look = ['btn', quiet && 'btn-quiet', small && 'btn-small'].filter(Boolean).join(' ');
  if (isSample(offer)) return html`<button type="button" class="${look}" data-sample-offer>View offer</button>`;
  const relation = state.config.features.affiliate ? 'noopener nofollow sponsored' : 'noopener nofollow';
  return html`<a class="${look}" href="${offer.link}" target="_blank" rel="${relation}" data-offer="${offer.id}">View offer</a>`;
}

// The parts of a landed cost, in the order and colours every cost bar uses.
const COST_PARTS = [
  { id: 'goods', label: 'Goods', usd: ({ goods }) => goods },
  { id: 'shipping', label: 'Shipping', usd: ({ shipping }) => shipping },
  { id: 'duty', label: 'Duty and customs', usd: ({ duty, clearance }) => duty + clearance },
  { id: 'tax', label: 'Tax', usd: ({ tax }) => tax },
];

export const costLegend = () => html`<ul class="legend">${COST_PARTS.map(({ id, label }) => html`<li class="cost-${id}">${label}</li>`)}</ul>`;

/** The longest bar among some offers. Far dearer ones are cut off, or they would flatten the rest. */
export function costScale(offers) {
  const totals = offers.flatMap(({ landed }) => landed?.total ?? []).sort((a, b) => a - b);
  return Math.min(totals.at(-1), 2.5 * totals[totals.length >> 1]);
}

/** What a landed cost is made of, drawn to one scale so offers can be compared by eye. */
export function costBar(landed, scale, currency) {
  const parts = COST_PARTS.map((part) => ({ ...part, usd: part.usd(landed) })).filter(({ usd }) => usd > 0);
  const share = (usd) => (usd / landed.total) * 100;
  let start = 0;
  const blocks = parts.map(({ id, label, usd }) => {
    const block = html`<rect class="cost-${id}" x="${start}%" width="${share(usd)}%" height="100%"><title>${label}: ${local(usd, currency)}</title></rect>`;
    start += share(usd);
    return block;
  });
  const about = parts.map(({ label, usd }) => `${label} ${local(usd, currency)}`).join(', ');
  return html`<svg class="cost-bar ${landed.total > scale && 'is-cut'}" width="${Math.min(landed.total / scale, 1) * 100}%" height="14" role="img" aria-label="${about}">${blocks}</svg>`;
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
      ${line('Shipping', landed.shipping ? amount(landed.shipping) : 'Free', landed.shippingQuoted ? 'Stated in the listing' : estimate(quantity > 1 ? 'Estimate for one small parcel. A heavy order costs more' : 'Estimate for a small parcel'))}
      ${landed.crossBorder &&
      html`${line('Import duty', amount(landed.duty), estimate(`Estimate: ${dutyNote.join(', ')}`))}
        ${line('Customs clearance', amount(landed.clearance), estimate('Estimate: typical courier or broker fee'))}`}
      ${landed.taxName &&
      line(landed.taxName, landed.taxIncluded ? 'Included' : amount(landed.tax), !landed.taxIncluded && percent(landed.taxRate))}
      <tr class="total"><th scope="row">Landed cost</th><td class="right num">${amount(landed.total)}</td></tr>
    </tbody>
  </table>`;
}
