import { api } from './api.js';
import { html, paint } from './html.js';
import { go, showError, startRouter } from './router.js';
import { forget, HISTORY, loadState, refreshMe, state } from './state.js';
import { countryOptions, toast, whileBusy } from './ui.js';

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
            ${user.admin && html`<a href="/admin">Admin</a>`}
            <button type="button" data-log-out>Log out</button>
          </div>
        </details>`
      : html`<a class="btn btn-on-navy" href="/login">Log in</a><a class="btn btn-mint" href="/signup">Create account</a>`,
  );
}

function drawBanners() {
  const { config, user } = state;
  paint(
    banners,
    html`${config?.features.demo &&
    html`<div class="banner"><p class="wrap">Sample data: the offers on this site are made up, to show how it works.</p></div>`}
    ${config?.features.email &&
    user &&
    !user.emailVerified &&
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
      Object.values(HISTORY).forEach(forget); // workshop computers are often shared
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
});
document.addEventListener('keydown', ({ key }) => {
  if (key === 'Escape') closeMenus();
});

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
}

start().catch((error) => {
  const view = document.getElementById('view');
  if (location.pathname !== '/') showError(view, error, { retry: () => location.reload() });
  else toast(error.message);
});
