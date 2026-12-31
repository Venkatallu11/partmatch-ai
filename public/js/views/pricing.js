import { api, inShowcase } from '../api.js';
import { money, number } from '../format.js';
import { html, paint } from '../html.js';
import { go, setTitle } from '../router.js';
import { state } from '../state.js';
import { whileBusy } from '../ui.js';

export async function show({ root }) {
  setTitle('Pricing');
  const { onSale, plans } = await api('/plans');
  paint(
    root,
    html`<div class="stack"><h1>Plans and pricing</h1>
      <p class="lede">Start free. Upgrade when you price whole lists, want price alerts, or search every day.</p>
      ${inShowcase() && html`<p class="notice">In the showcase you can switch plans freely. No payment is taken.</p>`}
      ${!onSale && html`<p class="notice notice-amber">Paid plans are not on sale yet.${state.config.contactEmail && html` To hear when they are, write to <a href="mailto:${state.config.contactEmail}">${state.config.contactEmail}</a>.`}</p>`}
      </div>
      <div class="plans">${plans.map((plan) => planCard(plan, onSale))}</div>
      <section class="narrow faq space-top"><h2>Good to know</h2>
        <details><summary>What counts as a search?</summary><p>One part, checked across all shops at once. Repeating a search is free while its results are still fresh, for up to six hours. A parts list uses one search per line.</p></details>
        <details><summary>What happens when I reach a limit?</summary><p>Searching pauses until the first day of the next month, or until you upgrade. Nothing you saved is lost, and there are no extra charges.</p></details>
        <details><summary>Can I cancel?</summary><p>Yes, at any time from your account page. Your plan stays active until the end of the month you paid for, and then your account moves to the Free plan.</p></details>
      </section>`,
  );

  root.addEventListener('click', ({ target }) => {
    if (!target.matches('[data-buy], [data-portal]')) return;
    whileBusy(target, async () => {
      const { url } = target.dataset.buy
        ? await api('/billing/checkout', { method: 'POST', body: { plan: target.dataset.buy } })
        : await api('/billing/portal', { method: 'POST' });
      // The payment page is on another site. In the showcase it is skipped.
      if (url.startsWith('/')) await go(url);
      else location.assign(url);
    });
  });
}

function planCard(plan, onSale) {
  const { price } = plan;
  const current = state.user?.plan === plan.id;
  const line = (label, value) => html`<div><dt>${label}</dt><dd>${value}</dd></div>`;
  const none = html`<span class="soft">Not included</span>`;
  const amount = (value) => (value ? number(value) : none);
  return html`<section class="plan ${current && 'is-current'}">
    <h2>${plan.name}</h2>
    <p class="plan-price"><strong>${money(price.amount, price.currency).replace(/[.,]00(?=\D*$)/, '')}</strong> ${price.amount > 0 && 'a month'}</p>
    <dl>
      ${line('Searches a month', amount(plan.searchesPerMonth))}
      ${state.config.features.identify && line('Photo identifications a month', amount(plan.photosPerMonth))}
      ${line('Parts lists', amount(plan.lists))}
      ${line('Lines per list', amount(plan.linesPerList))}
      ${line('Saved parts', amount(plan.savedParts))}
      ${line('Weekly price watches', amount(plan.priceWatches))}
      ${line('CSV export', plan.csvExport ? 'Included' : none)}
    </dl>
    ${planButton(plan, current, onSale)}
  </section>`;
}

function planButton({ id, name }, current, onSale) {
  const paid = id !== 'free';
  const { user } = state;
  const showcase = inShowcase(); // has no billing page to send people to
  if (current && user.subscription && !showcase) return html`<button type="button" class="btn btn-quiet" data-portal>Manage plan</button>`;
  if (current) return html`<span class="btn" aria-disabled="true">Your plan</span>`;
  if (!user) return html`<a class="btn ${!paid && 'btn-quiet'}" href="/signup${paid && '?next=/pricing'}">${paid ? `Choose ${name}` : 'Create a free account'}</a>`;
  if (!paid && !showcase) return user.subscription ? html`<button type="button" class="btn btn-quiet" data-portal>Cancel in billing</button>` : '';
  if (!onSale) return html`<span class="btn" aria-disabled="true">Not on sale yet</span>`;
  return html`<button type="button" class="btn ${!paid && 'btn-quiet'}" data-buy="${id}">${user.subscription ? `Switch to ${name}` : `Choose ${name}`}</button>`;
}
