import { html, paint } from './html.js';
import { state } from './state.js';

export const loading = () => html`
  <p class="visually-hidden" role="status">Loading</p>
  <div class="panel stack" aria-hidden="true"><span class="bone bone-short"></span><span class="bone"></span><span class="bone"></span></div>`;

export const countryOptions = (selected = state.country) =>
  state.config.countries.map(
    ({ code, name }) => html`<option value="${code}" ${code === selected && html`selected`}>${name}</option>`,
  );

export const searchForm = ({ q = '', quantity = 1, to = state.country } = {}) => html`
  <form class="search search-full" role="search" action="/search">
    <label><span>Part number or description</span>
      <input class="input" type="search" name="q" value="${q}" required minlength="2" maxlength="200" autocomplete="off" spellcheck="false">
    </label>
    <label><span>Quantity</span><input class="input" type="number" name="qty" value="${quantity > 1 && quantity}" placeholder="1" min="1" max="1000000" inputmode="numeric"></label>
    <label><span>Deliver to</span><select class="input" name="to">${countryOptions(to)}</select></label>
    <button class="btn">Search</button>
  </form>`;

/** One labelled input. `hint` and `optional` are shown to everyone, not only on focus. */
export const field = ({ label, name, type = 'text', value = '', hint, optional = false, ...rest }) => html`
  <label class="field"><span>${label}${optional && html` <span class="optional">optional</span>`}</span>
    <input class="input" type="${type}" name="${name}" value="${value}" ${!optional && html`required`} ${attributes(rest)}>
    ${hint && html`<span class="hint">${hint}</span>`}
  </label>`;

const attributes = (values) => Object.entries(values).map(([name, value]) => html` ${name}="${value}"`);

export const formEnd = (label) => html`
  <p class="form-error" role="alert" hidden></p>
  <div class="space-top"><button class="btn">${label}</button></div>`;

/**
 * Wires a form to the server: collects its values, blocks double clicks, and
 * shows a failure next to the button with the field it concerns marked.
 */
export function onSubmit(form, action) {
  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    const button = form.querySelector('button:not([type=button])');
    const problem = form.querySelector('.form-error');
    problem.hidden = true;
    form.querySelectorAll('[aria-invalid]').forEach((input) => input.removeAttribute('aria-invalid'));
    button.disabled = true;
    try {
      await action(Object.fromEntries(new FormData(form)));
    } catch (error) {
      if (!error.code) console.error(error);
      paint(problem, html`${error.code ? error.message : 'Something went wrong. Please try again.'}
        ${/_limit$/.test(error.code) && html`<a href="/pricing">See plans</a>`}`);
      problem.hidden = false;
      const input = error.field && form.elements[error.field];
      if (input) {
        input.setAttribute('aria-invalid', 'true');
        input.focus();
      }
    } finally {
      button.disabled = false;
    }
  });
}

/** What to do about an error, next to what went wrong. */
export function errorPanel(error) {
  const message = error.code ? error.message : 'Something went wrong. Please try again.';
  const next = encodeURIComponent(location.pathname + location.search);
  let actions;
  if (/_limit$/.test(error.code) && error.signedIn) {
    actions = html`<a class="btn" href="/pricing">See plans</a>`;
  } else if (error.code === 'search_limit' || error.code === 'sign_in') {
    actions = html`<a class="btn" href="/signup?next=${next}">Create a free account</a>
      <a class="btn btn-quiet" href="/login?next=${next}">Log in</a>`;
  } else if (error.code === 'verify_email') {
    actions = html`<a class="btn" href="/account">Confirm my email</a>`;
  } else if (error.code === 'not_found') {
    actions = html`<a class="btn" href="/search">Search parts</a>`;
  } else {
    actions = html`<button class="btn btn-quiet" data-retry>Try again</button>`;
  }
  return html`<div class="empty" role="alert"><h2>${message}</h2><div class="row">${actions}</div></div>`;
}

let toastTimer;
export function toast(message) {
  document.querySelector('.toast')?.remove();
  const element = document.createElement('p');
  element.className = 'toast';
  element.role = 'status';
  document.body.append(element);
  element.textContent = message;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => element.remove(), 5000);
}

/** Runs a button's action once at a time. A failure becomes a short message. */
export async function whileBusy(button, action) {
  button.disabled = true;
  try {
    await action();
  } catch (error) {
    if (!error.code) console.error(error);
    toast(error.code ? error.message : 'Something went wrong. Please try again.');
  } finally {
    button.disabled = false;
  }
}

/** Asks before something that cannot be undone. Resolves to true or false. */
export function confirmAction({ title, text, action }) {
  const dialog = document.createElement('dialog');
  paint(
    dialog,
    html`<form method="dialog" class="stack">
      <h2>${title}</h2><p class="soft">${text}</p>
      <div class="row"><button class="btn btn-danger" value="yes">${action}</button><button class="btn btn-quiet" value="no" autofocus>Cancel</button></div>
    </form>`,
  );
  document.body.append(dialog);
  dialog.showModal();
  return new Promise((resolve) => {
    dialog.addEventListener('close', () => {
      dialog.remove();
      resolve(dialog.returnValue === 'yes');
    });
  });
}

/** Explains something in a small window with one button. */
export function tell({ title, text }) {
  const dialog = document.createElement('dialog');
  paint(dialog, html`<form method="dialog" class="stack"><h2>${title}</h2><p class="soft">${text}</p><button class="btn">OK</button></form>`);
  document.body.append(dialog);
  dialog.addEventListener('close', () => dialog.remove());
  dialog.showModal();
}

/** A bar for something used against a limit. The numbers belong in text beside it. */
export function meter(used, limit) {
  const share = limit ? Math.min(used / limit, 1) : 1;
  const level = share >= 1 ? 'is-full' : share >= 0.8 ? 'is-high' : '';
  return html`<svg class="meter ${level}" aria-hidden="true"><rect width="100%" height="8" rx="4"/>
    ${share > 0 && html`<rect class="meter-fill" width="${Math.max(share * 100, 1.5)}%" height="8" rx="4"/>`}</svg>`;
}
