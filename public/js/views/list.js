import { api } from '../api.js';
import { countryName, date, local, number, percent, plural } from '../format.js';
import { html, paint } from '../html.js';
import { matchTag, picture, searchPath, visitLink } from '../offers.js';
import { go, setTitle, showError } from '../router.js';
import { refreshMe, state } from '../state.js';
import { confirmAction, whileBusy } from '../ui.js';

export async function show({ root, params: [id] }) {
  const list = await api(`/lists/${id}`);
  setTitle(list.name);
  let pricing = false;

  paint(
    root,
    html`<p class="small"><a href="/lists">Parts lists</a></p>
      <div class="results-head"><div><h1>${list.name}</h1>
        <p>${plural(list.lines.length, 'line')}, delivery to ${countryName(list.country)}. Created ${date(list.createdAt)}.</p></div>
        <div class="row" data-actions></div></div>
      <div class="space-top" data-problem></div>
      <div class="space-top" data-summary role="status"></div>
      <div class="panel space-top"><table class="lines table-stack">
        <thead><tr><th scope="col">Part</th><th scope="col" class="right">Quantity</th><th scope="col">Best match, delivered</th><th scope="col">Alternative, delivered</th></tr></thead>
        <tbody></tbody></table></div>
      <div class="fineprint"><p>Amounts are estimates for the full quantity, with duty and tax. Shipping and customs clearance are counted once per line, so ordering several lines from one seller can cost less.</p></div>`,
  );
  const part = (name) => root.querySelector(name);

  const draw = () => {
    paint(part('[data-actions]'), actions(list, pricing));
    paint(part('[data-summary]'), summary(list, pricing));
    paint(part('tbody'), html`${list.lines.map((line) => lineRow(line, list.country, pricing))}`);
  };

  /** Asks for a few lines at a time until all are priced, stopped, or the page is left. */
  async function price() {
    pricing = true;
    part('[data-problem]').replaceChildren();
    draw();
    try {
      let remaining = Infinity;
      while (pricing && remaining > 0 && root.isConnected) {
        const step = await api(`/lists/${id}/price`, { method: 'POST' });
        for (const line of step.lines) Object.assign(list.lines.find((item) => item.id === line.id), line);
        remaining = step.remaining;
        draw();
      }
    } catch (error) {
      showError(part('[data-problem]'), error, { retry: price });
    }
    pricing = false;
    if (!root.isConnected) return;
    draw();
    refreshMe();
  }

  part('[data-actions]').addEventListener('click', async ({ target }) => {
    if (target.matches('[data-price]')) price();
    if (target.matches('[data-stop]')) pricing = false;
    if (target.matches('[data-again]')) {
      whileBusy(target, async () => {
        await api(`/lists/${id}/reset`, { method: 'POST' });
        for (const line of list.lines) line.result = null;
        price();
      });
    }
    if (target.matches('[data-delete]')) {
      const sure = await confirmAction({ title: 'Delete this list?', text: 'The list and its prices will be gone for good.', action: 'Delete list' });
      if (!sure) return;
      whileBusy(target, async () => {
        await api(`/lists/${id}`, { method: 'DELETE' });
        go('/lists');
      });
    }
  });
  draw();
}

function actions(list, pricing) {
  if (pricing) return html`<button type="button" class="btn btn-quiet" data-stop>Stop</button>`;
  const open = list.lines.filter((line) => !line.result).length;
  const { csvExport } = state.user.limits;
  return html`
    ${open > 0 && html`<button type="button" class="btn" data-price>Price ${plural(open, 'line')}</button>`}
    ${open < list.lines.length &&
    html`<a class="btn btn-quiet" ${csvExport ? html`href="/api/lists/${list.id}/export" download` : html`href="/pricing"`}>Export CSV${!csvExport && ' (Pro)'}</a>`}
    <a class="btn btn-quiet" href="/quotes?list=${list.id}">Request a quote</a>
    ${open === 0 && html`<button type="button" class="btn btn-quiet" data-again>Price again</button>`}
    <button type="button" class="btn btn-danger" data-delete>Delete</button>`;
}

function summary({ lines }, pricing) {
  const priced = lines.filter((line) => line.result);
  const progress =
    pricing &&
    html`<div class="notice stack"><p>Pricing: ${number(priced.length)} of ${plural(lines.length, 'line')} done.</p>
      <progress class="progress" max="${lines.length}" value="${priced.length}"></progress></div>`;
  if (!priced.length) {
    const { used, limit } = state.searches;
    return progress || html`<p class="soft">Pricing uses one search per line. You have ${number(limit - used)} left this month.</p>`;
  }

  const offers = priced.map(({ result }) => [result.best, result.alternative].filter(Boolean)).filter((found) => found.length);
  if (!offers.length) return progress;
  const { currency } = priced.at(-1).result;
  const sum = (choose) => offers.reduce((total, found) => total + choose(found), 0);
  // Both totals cover the same lines, so the difference is a real choice between offers.
  const bestMatches = sum(([first]) => first.landed.total);
  const cheapest = sum((found) => Math.min(...found.map(({ landed }) => landed.total)));
  const missing = priced.length - offers.length;
  return html`${progress}
    <div class="totals ${pricing && 'space-top'}">
      <div><p class="figure-label">Best match on every line</p><p class="figure">${local(bestMatches, currency)}</p></div>
      <div><p class="figure-label">Cheapest offer on every line</p><p class="figure">${local(cheapest, currency)}</p></div>
      ${bestMatches - cheapest > 0.005 &&
      html`<div class="is-saving"><p class="figure-label">Difference</p><p class="figure">${local(bestMatches - cheapest, currency)} <small>${percent(1 - cheapest / bestMatches)} less</small></p></div>`}
    </div>
    ${missing > 0 && html`<p class="soft small">${plural(missing, 'line')} without an offer ${missing === 1 ? 'is' : 'are'} not in these totals.</p>`}`;
}

function lineRow({ part, description, query, quantity, result }, country, pricing) {
  const empty = result ? html`<span class="soft">None found</span>` : html`<span class="soft">${pricing ? 'Waiting' : 'Not priced yet'}</span>`;
  const cheapest = Math.min(...[result?.best, result?.alternative].filter(Boolean).map(({ landed }) => landed.total));
  const cell = (label, offer) => html`<td data-label="${label}" class="offer-cell ${offer?.landed.total === cheapest && 'is-cheapest'}">${
    offer
      ? html`<strong>${local(offer.landed.total, result.currency)}</strong>
          <span class="small">${offer.seller}, ${countryName(offer.shipsFrom)}</span>
          ${offer.match === 'check' && html`<div>${matchTag('check')}</div>`}
          <div class="space-top-s">${visitLink(offer, { quiet: true, small: true })}</div>`
      : empty
  }</td>`;
  return html`<tr><td class="part"><div>${picture(result?.best?.image ?? result?.alternative?.image, 'picture-small')}
      <span><a href="${searchPath({ query, quantity, country })}">${part}</a>${description && html`<br><span class="soft small">${description}</span>`}</span></div></td>
    <td class="right num" data-label="Qty">${number(quantity)}</td>${cell('Best match', result?.best)}${cell('Alternative', result?.alternative)}</tr>`;
}
