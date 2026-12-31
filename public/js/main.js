import { api, inShowcase } from './api.js';
import { html, paint } from './html.js';
import { go, showError, startRouter } from './router.js';
import { forget, forgetHistory, loadState, refreshMe, state } from './state.js';
import { countryOptions, tell, toast, whileBusy } from './ui.js';

const account = document.getElementById('account');
const nav = document.getElementById('nav');
const menuButton = document.getElementById('menu-button');
const banners = document.getElementById('banners');

function drawAccount() {
  const { user } = state;
  paint(
    account,
    user
      ? html`<details class="menu">
          <summary class="btn btn-on-navy">${user.name}</summary>
          <div class="menu-panel">
            <p class="small soft">${user.email}</p>
            <a href="/account">Account and plan</a>
            <a href="/quotes">Quote requests</a>
            ${user.admin && html`<a href="/admin">${inShowcase() ? "Owner's view" : 'Admin'}</a>`}
            ${inShowcase() ? html`<button type="button" data-start-over>Start over</button>` : html`<button type="button" data-log-out>Log out</button>`}
          </div>
        </details>`
      : html`<a class="btn btn-on-navy" href="/login">Log in</a><a class="btn btn-mint" href="/signup">Create account</a>`,
  );
}

const demoBanner = () =>
  inShowcase()
    ? html`<div class="banner banner-showcase"><div class="wrap"><span><strong>Showcase</strong> with sample offers. The calculation is real.</span>
        <button type="button" class="link" data-tour>Take the tour</button></div></div>`
    : html`<div class="banner"><p class="wrap">Sample data: the offers on this site are made up, to show how it works.</p></div>`;

function drawBanners() {
  const { config, user } = state;
  paint(
    banners,
    html`${config?.features.demo && demoBanner()}
    ${user?.awaitsConfirmation &&
    html`<div class="banner"><div class="wrap"><span>Confirm your email address with the link we sent to ${user.email}.</span>
      <button type="button" class="link" data-resend>Send it again</button></div></div>`}`,
  );
}

function closeMenus() {
  nav.classList.remove('is-open');
  menuButton.setAttribute('aria-expanded', 'false');
  account.querySelector('details')?.removeAttribute('open');
}

document.addEventListener('me-changed', () => {
  drawAccount();
  drawBanners();
});
document.addEventListener('page-changed', () => {
  closeMenus();
  for (const link of nav.querySelectorAll('.top-links a')) {
    if (location.pathname.startsWith(link.pathname)) link.setAttribute('aria-current', 'page');
    else link.removeAttribute('aria-current');
  }
});
menuButton.addEventListener('click', () => {
  menuButton.setAttribute('aria-expanded', String(nav.classList.toggle('is-open')));
});
document.addEventListener('click', ({ target }) => {
  if (!account.contains(target)) account.querySelector('details')?.removeAttribute('open');
  if (target.matches('[data-log-out]')) {
    whileBusy(target, async () => {
      await api('/logout', { method: 'POST' });
      forgetHistory(); // workshop computers are often shared
      await refreshMe();
      go('/');
    });
  }
  if (target.matches('[data-resend]')) {
    whileBusy(target, async () => {
      await api('/verify/resend', { method: 'POST' });
      toast('Sent. Check your inbox and spam folder.');
    });
  }
  if (target.matches('[data-sample-offer]')) {
    tell({ title: 'This is a sample offer', text: "The shop does not exist. In the live product this button opens the offer on the seller's own site." });
  }
});
document.addEventListener('keydown', ({ key }) => {
  if (key === 'Escape') closeMenus();
});
// Shops take pictures down. The empty frame then draws a plain nut.
document.addEventListener('error', ({ target }) => target.closest?.('.picture') && target.remove(), true);

if (inShowcase()) {
  document.addEventListener('click', async (event) => {
    const { target } = event;
    if (target.matches('[data-tour]')) (await import('./showcase/tour.js')).startTour();
    if (target.matches('[data-start-over]')) {
      whileBusy(target, async () => {
        await api('/showcase/reset', { method: 'POST' });
        forgetHistory();
        await refreshMe();
        await go('/');
        toast('Everything is back to how it was at the start.');
      });
    }
    // Files the server would send are made here instead.
    const download = target.closest('a[download][href^="/api/"]');
    if (!download) return;
    event.preventDefault();
    const { file } = await api(download.getAttribute('href').slice(4));
    const link = document.createElement('a');
    link.href = URL.createObjectURL(new Blob([file.text], { type: file.type }));
    link.download = file.name;
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 10_000);
  });
}

// The first version of the site kept accounts, passwords included, in this browser.
['partmatch_users', 'partmatch_user', 'ebay_token'].forEach(forget);

async function start() {
  await loadState();
  drawBanners();
  for (const element of document.querySelectorAll('[data-feature]')) {
    element.classList.toggle('is-on', state.config.features[element.dataset.feature]);
  }
  paint(document.querySelector('#home select[name=to]'), html`${countryOptions()}`);
  const contact = document.getElementById('contact');
  if (state.config.contactEmail) {
    contact.href = `mailto:${state.config.contactEmail}`;
    contact.hidden = false;
  }
  await startRouter();
  import('./home.js').then(({ startHome }) => startHome());
}

start().catch((error) => {
  const view = document.getElementById('view');
  if (location.pathname !== '/') showError(view, error, { retry: () => location.reload() });
  else toast(error.message);
});
