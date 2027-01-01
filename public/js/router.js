import { paint } from './html.js';
import { state } from './state.js';
import { errorPanel, loading } from './ui.js';

const HOME_TITLE = document.title;

const ROUTES = [
  { path: /^\/search$/, load: () => import('./views/search.js') },
  { path: /^\/identify$/, load: () => import('./views/identify.js') },
  { path: /^\/lists$/, load: () => import('./views/lists.js') },
  { path: /^\/lists\/([\w-]+)$/, load: () => import('./views/list.js'), signedIn: true },
  { path: /^\/saved$/, load: () => import('./views/saved.js') },
  { path: /^\/quotes$/, load: () => import('./views/quotes.js') },
  { path: /^\/pricing$/, load: () => import('./views/pricing.js') },
  { path: /^\/(login|signup|forgot|reset|verify)$/, load: () => import('./views/auth.js') },
  { path: /^\/account$/, load: () => import('./views/account.js'), signedIn: true },
  { path: /^\/admin$/, load: () => import('./views/admin.js'), signedIn: true, admin: true },
];

const view = document.getElementById('view');
let visit = 0;

export const here = () => location.pathname + location.search;

/** Where to send people who need an account first, with a way back. */
export const signInPath = (page = 'login') => `/${page}?next=${encodeURIComponent(here())}`;

/** Follows a ?next= address, but only within this site. */
export function safeNext(value, fallback) {
  if (!value || !URL.canParse(value, location.origin)) return fallback;
  const url = new URL(value, location.origin);
  return url.origin === location.origin ? url.pathname + url.search : fallback;
}

export function setTitle(title) {
  document.title = `${title} | PartMatch AI`;
}

export function go(path, { replace = false } = {}) {
  history[replace ? 'replaceState' : 'pushState'](null, '', path);
  return show({ moved: true });
}

/** Draws the page for the current address. */
export async function show({ moved = false } = {}) {
  const thisVisit = ++visit;
  const { pathname, searchParams } = new URL(location.href);
  document.documentElement.classList.toggle('in-app', pathname !== '/');
  document.dispatchEvent(new Event('page-changed'));
  if (moved) scrollTo(0, 0);
  if (pathname === '/') {
    document.title = HOME_TITLE;
    view.replaceChildren();
    return;
  }

  const route = ROUTES.find(({ path }) => path.test(pathname));
  if (route?.signedIn && !state.user) return go(signInPath(), { replace: true });

  // A new element per visit: anything still running for an old page draws into thin air.
  const root = document.createElement('div');
  root.className = 'wrap page';
  view.replaceChildren(root);
  paint(root, loading());
  try {
    if (!route || (route.admin && !state.user.admin)) throw Object.assign(new Error('This page does not exist.'), { code: 'not_found' });
    const page = await route.load();
    if (thisVisit !== visit) return;
    await page.show({ root, params: route.path.exec(pathname).slice(1), query: searchParams });
  } catch (error) {
    if (thisVisit === visit) showError(root, error);
  }
  // Move keyboard and screen reader users to the new page's heading.
  if (moved && thisVisit === visit && !root.contains(document.activeElement)) {
    const heading = root.querySelector('h1') ?? view;
    heading.tabIndex = -1;
    heading.focus({ preventScroll: true });
  }
}

/** Shows an error in place of some content. An ended session goes to the login page. */
export function showError(element, error, { retry = () => show() } = {}) {
  if (!element.isConnected) return;
  if (error.code === 'sign_in') return go(signInPath(), { replace: true });
  if (!error.code) console.error(error);
  paint(element, errorPanel(error));
  element.querySelector('[data-retry]')?.addEventListener('click', retry);
}

export const isPlainClick = (event) => event.button === 0 && !(event.metaKey || event.ctrlKey || event.shiftKey || event.altKey);
const isAppPath = (path) => path === '/' || ROUTES.some((route) => route.path.test(path));

export function startRouter() {
  document.addEventListener('click', (event) => {
    const link = event.target.closest('a[href]');
    if (!link || event.defaultPrevented || !isPlainClick(event) || link.target || link.hasAttribute('download')) return;
    if (link.origin !== location.origin || link.hash || !isAppPath(link.pathname)) return;
    event.preventDefault();
    go(link.pathname + link.search);
  });
  document.addEventListener('submit', (event) => {
    const form = event.target;
    if (event.defaultPrevented || form.method !== 'get' || !isAppPath(new URL(form.action).pathname)) return;
    event.preventDefault();
    const filled = [...new FormData(form)].filter(([, value]) => value !== '');
    go(`${new URL(form.action).pathname}?${new URLSearchParams(filled)}`);
  });
  addEventListener('popstate', () => show());
  return show();
}
