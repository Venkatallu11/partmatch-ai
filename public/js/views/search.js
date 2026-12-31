import { api, inShowcase } from '../api.js';
import { countryName, date, days, local, money, number, percent, plural } from '../format.js';
import { html, paint } from '../html.js';
import { categoryName, costBar, costLegend, costScale, costTable, MATCHES, matchTag, picture, searchPath, visitLink } from '../offers.js';
import { go, setTitle, showError, signInPath } from '../router.js';
import { HISTORY, isKnownCountry, recallList, refreshMe, rememberInList, setCountry, state } from '../state.js';
import { searchForm, toast, whileBusy } from '../ui.js';

const PAGE_SIZE = 25;
// Searches to try, and which picture goes with them.
const EXAMPLES = [
  ['SKF 6205-2RS', 'Ball bearing', 'bearing'],
  ['Donaldson P553000', 'Lube filter', 'filter'],
  ['JCB 332/Y8994', 'Cylinder seal kit', 'seals'],
  ['Siemens 3RT2026-1BB40', 'Contactor', 'contactor'],
  ['Parker D1VW020BNJW', 'Directional valve', 'valve'],
  ['Festo DSBC-50-100-PPVA-N3', 'Pneumatic cylinder', 'cylinder'],
  ['V-belt SPB 2360', 'Described by type and size', 'belt'],
  ['Inductive proximity sensor M18 PNP', 'Described in words', 'sensor'],
];

export async function show({ root, query }) {
  const q = (query.get('q') ?? '').trim();
  const quantity = Math.max(1, Math.trunc(query.get('qty')) || 1);
  if (isKnownCountry(query.get('to'))) setCountry(query.get('to'));
  setTitle(q || 'Search parts');

  paint(root, html`${searchForm({ q, quantity })}<div class="results"></div>`);
  const area = root.querySelector('.results');
  if (!q) {
    paint(area, start());
    root.querySelector('input').focus();
    return;
  }

  paint(area, searching(q));
  try {
    const result = await api('/search', { method: 'POST', body: { query: q, quantity, country: state.country } });
    rememberInList(HISTORY.searches, q);
    drawResults(area, result);
    refreshMe();
  } catch (error) {
    showError(area, error);
  }
}

// ── Before and during a search ──────────────────────────────────────────────

const searchLink = (q) => html`<li><a href="/search?${new URLSearchParams({ q })}">${q}</a></li>`;

const exampleTile = ([q, about, image]) => html`<li><a class="example" href="/search?${new URLSearchParams({ q })}">
  ${picture(`/img/parts/${image}.webp`, 'picture-large')}<strong>${q}</strong><span class="soft small">${about}</span></a></li>`;

function start() {
  const recent = recallList(HISTORY.searches);
  const opened = recallList(HISTORY.offers);
  const { used, limit, per } = state.searches;
  return html`<h1 class="visually-hidden">Search parts</h1>
    ${recent.length > 0 && html`<h2>Your recent searches</h2><ul class="recent">${recent.map(searchLink)}</ul>`}
    ${opened.length > 0 && html`<h2>Offers you opened</h2><ul class="recent">${opened.map(openedOffer)}</ul>`}
    <h2>Try one of these</h2><ul class="examples">${EXAMPLES.map(exampleTile)}</ul>
    <p class="fineprint">${number(limit - used)} of ${plural(limit, 'search', 'searches')} left ${per === 'day' ? 'today' : 'this month'}.</p>`;
}

const openedOffer = ({ title, seller, link }) =>
  html`<li><a href="${link}" target="_blank" rel="noopener nofollow">${title}</a> <span class="soft small">${seller}</span></li>`;

const searching = (q) => html`<h1>${q}</h1>
  <p class="soft" role="status">Checking shops around the world. This can take a few seconds.</p>
  <ol class="offers" aria-hidden="true">${[1, 2, 3, 4].map(
    () => html`<li class="offer"><span class="picture"></span><span class="offer-main"><span class="bone"></span><span class="bone bone-short"></span></span>
      <span class="offer-price"><span class="bone"></span></span></li>`,
  )}</ol>`;

// ── Results ─────────────────────────────────────────────────────────────────

function drawResults(area, result) {
  if (!result.offers.length) {
    paint(area, nothingFound(result));
    return;
  }
  const view = { match: 'likely', from: '', sort: 'best', limit: PAGE_SIZE };
  if (!result.offers.some(({ match }) => match !== 'other')) view.match = 'other';

  paint(
    area,
    html`${heading(result)}${answer(result)}
      <div class="filters">${filters(result, view)}</div>
      <div class="offers-about"><p data-about></p>${costLegend()}</div>
      <ol class="offers"></ol>
      <p class="space-top" data-more hidden><button type="button" class="btn btn-quiet">Show more offers</button></p>
      ${sourcing(result)}${fineprint(result)}`,
  );

  const list = area.querySelector('.offers');
  const more = area.querySelector('[data-more]');
  const drawList = () => {
    const visible = selectOffers(result.offers, view);
    const scale = costScale(visible);
    paint(list, visible.length ? html`${visible.slice(0, view.limit).map((offer) => offerRow(offer, result, scale))}` : html`<li class="offer">No offers fit these filters.</li>`);
    more.hidden = visible.length <= view.limit;
    area.querySelector('[data-about]').textContent = aboutMatches(result, view);
    for (const chip of area.querySelectorAll('.chip')) chip.setAttribute('aria-pressed', String(chip.value === view.match));
  };
  drawList();

  // A middle click opens a tab too, but only sends auxclick.
  for (const kind of ['click', 'auxclick']) {
    area.addEventListener(kind, ({ target }) => {
      const opened = target.dataset.offer && result.offers.find(({ id }) => id === target.dataset.offer);
      if (!opened) return;
      const { title, seller, link } = opened;
      rememberInList(HISTORY.offers, { title, seller, link }, (other) => other.link === link);
    });
  }
  area.addEventListener('click', (event) => {
    const button = event.target.closest('button');
    if (!button) return;
    if (button.matches('.chip')) {
      Object.assign(view, { match: button.value, limit: PAGE_SIZE });
      drawList();
    } else if (button.parentElement === more) {
      view.limit = Infinity;
      drawList();
    } else if (button.matches('[data-save]')) save(button, result);
    else if (button.matches('[data-share]')) share(result);
  });
  area.addEventListener('change', ({ target }) => {
    if (target.name !== 'from' && target.name !== 'sort') return;
    Object.assign(view, { [target.name]: target.value, limit: PAGE_SIZE });
    drawList();
  });
}

function heading({ query, quantity, offers, country, markets }) {
  const failed = Object.entries(markets).filter(([, market]) => market.failed).map(([code]) => (code === 'EBAY' ? 'eBay' : countryName(code)));
  const origins = new Set(offers.map(({ shipsFrom }) => shipsFrom)).size;
  return html`<div class="results-head">
      <div>
        <h1>${query}</h1>
        <p role="status">${plural(offers.length, 'offer')} from ${plural(origins, 'country', 'countries')}. ${quantity > 1 && `Prices are for ${number(quantity)} units. `}Delivery to: ${countryName(country)}.</p>
      </div>
      <div class="row">
        <button type="button" class="btn btn-quiet" data-save>Save part</button>
        <button type="button" class="btn btn-quiet" data-share>Share</button>
      </div>
    </div>
    ${failed.length > 0 && html`<p class="notice notice-amber space-top">No answer from ${failed.join(', ')}, so offers from there are missing. Search again in ten minutes to include them.</p>`}`;
}

/** The short version: what the part costs, and what the alternative saves. */
function answer(result) {
  const { best, alternative, saving, priceTag, part, currency, quantity } = result;
  if (!best && !alternative) return '';
  const column = (title, offer, quiet) => html`<div class="answer-col">
      <div>
        <h2>${title}</h2>
        <p class="answer-price">${local(offer.landed.total, currency)}</p>
        ${quantity > 1 && html`<p class="soft">For ${number(quantity)}, about ${local(offer.landed.total / quantity, currency)} each</p>`}
        <p>${offer.seller}</p>
        <p class="soft">Ships from ${countryName(offer.shipsFrom)}, ${days(offer.days)}</p>
        ${visitLink(offer, { quiet })}
      </div>
      ${offer.image && picture(offer.image, 'picture-large')}
    </div>`;
  return html`<div class="answer">
    <div class="answer-cols">
      ${best && column(part.partNumber ? 'Cheapest exact match, delivered' : 'Lowest landed cost', best)}
      ${alternative && column('Cheapest alternative, delivered', alternative, Boolean(best))}
    </div>
    ${saving && html`<p class="answer-note is-saving">The alternative costs <strong>${local(saving.usd, currency)} less</strong> (${percent(saving.percent / 100)}). Confirm the fit with the seller first.</p>`}
    ${priceTag && html`<p class="answer-note">${temptingOffer(priceTag, result)}</p>`}
  </div>`;
}

/** Why the offer with the lowest price tag is not the first one. */
function temptingOffer({ offer, extraUsd }, { currency, quantity }) {
  const { goods, total, crossBorder } = offer.landed;
  return html`The lowest price tag is ${local(goods / quantity, currency)}${quantity > 1 && ' each'}, from ${countryName(offer.shipsFrom)}.
    ${crossBorder ? 'Shipping, duty and tax bring it' : 'Shipping brings it'} to ${local(total, currency)}, <strong>${local(extraUsd, currency)} more</strong> than the best offer.`;
}

function filters({ offers }, view) {
  const amount = (test) => offers.filter(test).length;
  const groups = Object.keys(MATCHES).filter((match) => amount((offer) => offer.match === match));
  const chip = (value, label, total) => html`<button type="button" class="chip" value="${value}" aria-pressed="${view.match === value}">${label} ${number(total)}</button>`;
  const origins = [...new Set(offers.map(({ shipsFrom }) => shipsFrom))].sort((a, b) => countryName(a).localeCompare(countryName(b)));
  const likely = amount(({ match }) => match !== 'other');
  return html`
    <div class="chips" role="group" aria-label="Kind of match">
      ${likely > 0 && chip('likely', 'All likely', likely)}
      ${groups.length > 1 && groups.map((match) => chip(match, MATCHES[match].plural, amount((offer) => offer.match === match)))}
    </div>
    <div class="row">
      <label>Ships from <select class="input" name="from"><option value="">Anywhere</option>
        ${origins.map((code) => html`<option value="${code}">${countryName(code)} (${amount(({ shipsFrom }) => shipsFrom === code)})</option>`)}</select></label>
      <label>Sort by <select class="input" name="sort"><option value="best">Best match</option><option value="cost">Landed cost</option><option value="speed">Delivery time</option></select></label>
    </div>`;
}

const SORTS = {
  cost: (a, b) => (a.landed?.total ?? Infinity) - (b.landed?.total ?? Infinity),
  speed: (a, b) => a.days.max - b.days.max || SORTS.cost(a, b),
};

function selectOffers(offers, { match, from, sort }) {
  const kept = offers.filter(
    (offer) => (match === 'likely' ? offer.match !== 'other' : offer.match === match) && (!from || offer.shipsFrom === from),
  );
  return SORTS[sort] ? kept.sort(SORTS[sort]) : kept;
}

function aboutMatches({ part }, { match }) {
  if (match !== 'likely') return MATCHES[match].about;
  return part.partNumber
    ? `Looking for part number ${part.partNumber}${part.brand ? `, ${part.brand}` : ''}.`
    : 'Your search has no part number, so compare sizes and ratings in each listing.';
}

function offerRow(offer, { currency, country, part, quantity }, scale) {
  const { landed, price } = offer;
  const used = offer.condition && !/^new\b/i.test(offer.condition);
  return html`<li class="offer">
    ${picture(offer.image)}
    <div class="offer-main">
      <h3>${offer.title}</h3>
      <div class="offer-facts">
        ${part.partNumber && matchTag(offer.match)}
        ${used && html`<span class="tag">${offer.condition}</span>`}
        <span>${offer.seller}</span>
        <span>Ships from ${countryName(offer.shipsFrom)}, ${days(offer.days)}</span>
        ${offer.stars && offer.reviews > 0 && html`<span>Rated ${offer.stars} of 5 (${number(offer.reviews)})</span>`}
      </div>
    </div>
    <p class="offer-price">${
      landed
        ? html`<strong>${local(landed.total, currency)}</strong><small>${quantity > 1 ? `for ${number(quantity)}, delivered` : 'delivered'}</small><small>Listed at ${money(price.amount, price.currency)}${quantity > 1 && ' each'}</small>`
        : html`<strong>No price</strong><small>Ask the seller</small>`
    }</p>
    ${visitLink(offer, { quiet: true })}
    ${landed &&
    html`<details class="cost"><summary><span class="cost-scale">${costBar(landed, scale, currency)}</span><span class="cost-more">Cost breakdown</span></summary>
      ${costTable(offer, { currency, country, category: part.category, quantity })}</details>`}
  </li>`;
}

const quoteLink = ({ query, quantity, country }) =>
  `/quotes?${new URLSearchParams({ part: query, ...(quantity > 1 ? { qty: quantity } : {}), to: country })}`;

const sourcing = (result) => html`<div class="notice space-top row spread">
  <p><strong>Not the right offer?</strong> Tell us what you need and we will look for it.</p>
  <a class="btn btn-quiet" href="${quoteLink(result)}">Request a quote</a></div>`;

const nothingFound = (result) => html`<div class="empty">
  <h1>No offers found for ${result.query}</h1>
  <p class="soft">${
    inShowcase()
      ? 'The showcase has sample offers for machine parts only. Try a part number, or words such as bearing, seal, valve or motor.'
      : 'Check the part number, or search with fewer words. You can also ask us to find it for you.'
  }</p>
  <div class="row"><a class="btn" href="${quoteLink(result)}">Request a quote</a>
    ${state.config.features.identify && html`<a class="btn btn-quiet" href="/identify">Identify it from a photo</a>`}</div></div>`;

function fineprint({ part, currency, fetchedAt, quantity, demo }) {
  const converted = currency.code === 'USD' ? '' : ` 1 USD = ${number(Math.round(currency.perUsd * 1e4) / 1e4)} ${currency.code}`;
  return html`<div class="fineprint">
    <p>Landed cost is an estimate for ${quantity > 1 ? `${number(quantity)} units` : 'one unit'}, not a quote. It uses duty rates for ${categoryName(part.category)} and assumes goods are made in the country they ship from. Check price, fit and delivery with the seller. PartMatch AI does not sell these parts.</p>
    <p>${demo ? 'These offers are samples, made up to show how it works.' : `Offers found ${date(fetchedAt)}.`} ${
      currency.asOf
        ? html`<a href="https://www.exchangerate-api.com" target="_blank" rel="noopener">Rates by Exchange Rate API</a>, ${date(currency.asOf)}.${converted}`
        : html`Exchange rates are approximate${!demo && ', because live rates are not available right now'}.${converted}`
    }</p>
    ${state.config.features.affiliate && html`<p>We may earn a commission when you buy through some of these links. It does not affect the order of the offers.</p>`}
  </div>`;
}

// ── Actions ─────────────────────────────────────────────────────────────────

function save(button, { query, country }) {
  if (!state.user) return go(signInPath('signup'));
  return whileBusy(button, async () => {
    await api('/saved', { method: 'POST', body: { query, country } });
    toast('Saved. You can find it under Saved parts.');
  });
}

async function share(result) {
  const { query } = result;
  const url = location.origin + searchPath(result);
  try {
    if (navigator.share) await navigator.share({ title: query, url });
    else {
      await navigator.clipboard.writeText(url);
      toast('Link copied.');
    }
  } catch (error) {
    if (error.name !== 'AbortError') toast(url);
  }
}
