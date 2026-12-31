import { api } from '../api.js';
import { priceLine } from '../chart.js';
import { countryName, date, local, number, percent, plural } from '../format.js';
import { html, paint } from '../html.js';
import { matchTag, picture, searchPath } from '../offers.js';
import { setTitle } from '../router.js';
import { refreshMe, state } from '../state.js';
import { toast, whileBusy } from '../ui.js';

export async function show({ root }) {
  setTitle('Saved parts');
  if (!state.user) {
    paint(
      root,
      html`<div class="narrow stack"><h1>Keep an eye on the parts you buy again</h1>
        <p class="lede">Save a part to follow what it costs delivered. On a paid plan we check it every week and email you when the price drops.</p>
        <div class="row"><a class="btn" href="/signup?next=/saved">Create a free account</a><a class="btn btn-quiet" href="/login?next=/saved">Log in</a></div></div>`,
    );
    return;
  }

  let saved;
  const draw = async () => {
    saved = await api('/saved');
    paint(root, page(saved));
  };
  await draw();

  root.addEventListener('click', ({ target }) => {
    const id = target.closest('[data-id]')?.dataset.id;
    if (target.matches('[data-check]')) {
      whileBusy(target, async () => {
        await api(`/saved/${id}/recheck`, { method: 'POST' });
        await draw();
        refreshMe();
      });
    }
    if (target.matches('[data-remove]')) {
      whileBusy(target, async () => {
        await api(`/saved/${id}`, { method: 'DELETE' });
        await draw();
      });
    }
  });
  root.addEventListener('change', ({ target }) => {
    if (target.name !== 'watch') return;
    const { id } = target.closest('[data-id]').dataset;
    whileBusy(target, async () => {
      try {
        await api(`/saved/${id}`, { method: 'PATCH', body: { watch: target.checked } });
        saved.parts.find((part) => part.id === id).watch = target.checked;
        paint(root.querySelector('[data-used]'), used(saved));
        toast(target.checked ? 'We will check this part every week.' : 'Price watch is off for this part.');
      } catch (error) {
        target.checked = !target.checked;
        throw error;
      }
    });
  });
}

function used({ parts }) {
  const { savedParts, priceWatches } = state.user.limits;
  const watched = parts.filter((part) => part.watch).length;
  return html`${number(parts.length)} of ${plural(savedParts, 'saved part')} used.
    ${priceWatches > 0 ? `${number(watched)} of ${plural(priceWatches, 'price watch', 'price watches')} used.` : html`<a href="/pricing">Price watch is part of the Pro plan.</a>`}`;
}

function page({ parts, alertsByEmail }) {
  return html`<div class="stack"><h1>Saved parts</h1>
    ${
      parts.length
        ? html`<p class="lede" data-used>${used({ parts })}</p>
          ${state.user.limits.priceWatches > 0 && !alertsByEmail && html`<p class="notice notice-amber">Watched parts are checked every week, but email alerts are not switched on yet. New prices will show here.</p>`}
          <ul class="offers card-list">${parts.map(savedPart)}</ul>`
        : html`<div class="empty"><h2>Nothing saved yet</h2><p class="soft">Search for a part, then choose Save part to follow its price here.</p><a class="btn" href="/search">Search parts</a></div>`
    }</div>`;
}

function savedPart({ id, query, country, currency, watch, lastCheckedAt, offer, history }) {
  const prices = history.map(({ usd }) => usd);
  const [first, latest] = [prices[0], prices.at(-1)];
  const change = history.length > 1 ? latest / first - 1 : 0;
  const trend = Math.abs(change) < 0.005 ? 'No change' : html`<strong class="${change < 0 && 'is-down'}">${change < 0 ? 'Down' : 'Up'} ${percent(Math.abs(change))}</strong>`;
  return html`<li class="saved" data-id="${id}">
    ${picture(offer?.image)}
    <div>
      <div class="row"><h3><a href="${searchPath({ query, country })}">${query}</a></h3>${offer && matchTag(offer.match)}</div>
      <p class="soft small">${offer ? `${offer.seller}, ships from ${countryName(offer.shipsFrom)}` : 'No offers found yet'}</p>
      <p class="soft small">One unit, delivery to ${countryName(country)}. Checked ${date(lastCheckedAt)}.</p>
    </div>
    <div>${latest !== undefined && html`<p class="figure">${local(latest, currency)}</p>${history.length > 1 && html`<p class="soft small">${trend} since ${date(history[0].at)}</p>`}`}</div>
    <div class="saved-line">${history.length > 1 && priceLine(history, currency)}</div>
    <div class="stack">
      <label class="switch"><input type="checkbox" role="switch" name="watch" ${watch && html`checked`}><span>Price watch</span></label>
      <div class="row"><button type="button" class="btn btn-quiet btn-small" data-check>Check now</button><button type="button" class="link small" data-remove>Remove</button></div>
    </div>
    ${history.length > 1 &&
    html`<details class="cost"><summary>Price history</summary><table><thead><tr><th scope="col">Checked</th><th scope="col" class="right">Landed cost</th></tr></thead>
      <tbody>${history.toReversed().map(({ at, usd }) => html`<tr><td>${date(at)}</td><td class="right num">${local(usd, currency)}</td></tr>`)}</tbody></table></details>`}
  </li>`;
}
