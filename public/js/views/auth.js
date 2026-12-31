import { api } from '../api.js';
import { html, paint } from '../html.js';
import { go, safeNext, setTitle, signInPath } from '../router.js';
import { refreshMe, state } from '../state.js';
import { field, formEnd, onSubmit } from '../ui.js';

const email = (value = '') => field({ label: 'Email', name: 'email', type: 'email', value, autocomplete: 'email', maxlength: 254 });
const newPassword = (label = 'Password') =>
  field({ label, name: 'password', type: 'password', autocomplete: 'new-password', minlength: 10, maxlength: 200, hint: 'At least 10 characters.' });

const box = (title, lede, content) => html`<div class="auth stack"><h1>${title}</h1>${lede && html`<p class="lede">${lede}</p>`}${content}</div>`;

export async function show({ root, params: [page], query }) {
  const next = safeNext(query.get('next'), '/search');
  if (state.user && (page === 'login' || page === 'signup')) return go(next, { replace: true });
  return PAGES[page]({ root, query, next });
}

/** Sends a form that ends with the person signed in. */
function signInWith(root, path, next, extra = {}) {
  onSubmit(root.querySelector('form'), async (values) => {
    await api(path, { method: 'POST', body: { ...values, ...extra } });
    await refreshMe();
    go(next, { replace: true });
  });
}

const keepNext = (page, query) => (query.get('next') ? `/${page}?next=${encodeURIComponent(query.get('next'))}` : `/${page}`);

const PAGES = {
  login({ root, query, next }) {
    setTitle('Log in');
    paint(
      root,
      box(
        'Log in',
        null,
        html`<form class="panel">${email()}
          ${field({ label: 'Password', name: 'password', type: 'password', autocomplete: 'current-password', maxlength: 200 })}${formEnd('Log in')}</form>
          <p><a href="/forgot">Forgot your password?</a></p><p>New here? <a href="${keepNext('signup', query)}">Create a free account</a></p>`,
      ),
    );
    signInWith(root, '/login', next);
  },

  signup({ root, query, next }) {
    setTitle('Create an account');
    paint(
      root,
      box(
        'Create a free account',
        'Search every month for free, save parts, and price a short list.',
        html`<form class="panel">
          ${field({ label: 'Name', name: 'name', autocomplete: 'name', maxlength: 100 })}${email()}
          ${field({ label: 'Company', name: 'company', autocomplete: 'organization', maxlength: 120, optional: true })}
          ${newPassword()}${formEnd('Create account')}
          <p class="soft small space-top">By creating an account you accept the <a href="/terms" target="_blank">terms</a> and the <a href="/privacy" target="_blank">privacy policy</a>.</p></form>
          <p>Already have an account? <a href="${keepNext('login', query)}">Log in</a></p>`,
      ),
    );
    signInWith(root, '/signup', next);
  },

  forgot({ root }) {
    setTitle('Reset your password');
    if (!state.config.features.email) {
      const { contactEmail } = state.config;
      paint(
        root,
        box(
          'Reset your password',
          null,
          html`<p class="panel">Password reset by email is not set up yet. ${contactEmail ? html`Write to <a href="mailto:${contactEmail}">${contactEmail}</a> and we will help.` : 'Please check back later.'}</p>`,
        ),
      );
      return;
    }
    paint(root, box('Reset your password', 'We will email you a link to choose a new one.', html`<form class="panel">${email(state.user?.email)}${formEnd('Send link')}</form>`));
    onSubmit(root.querySelector('form'), async (values) => {
      await api('/password/forgot', { method: 'POST', body: values });
      paint(root, box('Check your email', null, html`<p class="panel">If ${values.email} has an account, a link is on its way. It works for one hour. Look in your spam folder too.</p>`));
    });
  },

  reset({ root, query }) {
    setTitle('Choose a new password');
    paint(root, box('Choose a new password', 'This signs you out everywhere else.', html`<form class="panel">${newPassword('New password')}${formEnd('Save password')}</form><p><a href="/forgot">Send me a new link</a></p>`));
    signInWith(root, '/password/reset', '/search', { token: query.get('token') });
  },

  async verify({ root, query }) {
    setTitle('Confirm your email');
    if (!state.user) {
      paint(root, box('Confirm your email', 'Log in to finish. That way only you can confirm your address.', html`<p><a class="btn" href="${signInPath()}">Log in</a></p>`));
      return;
    }
    if (!state.user.emailVerified) await api('/verify', { method: 'POST', body: { token: query.get('token') } });
    await refreshMe();
    paint(root, box('Email confirmed', 'Thank you. Your account is ready.', html`<p><a class="btn" href="/search">Search parts</a></p>`));
  },
};
