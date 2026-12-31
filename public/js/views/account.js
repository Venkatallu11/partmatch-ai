import { api, inShowcase } from '../api.js';
import { date, number, plural } from '../format.js';
import { html, paint } from '../html.js';
import { go, setTitle } from '../router.js';
import { refreshMe, state } from '../state.js';
import { confirmAction, field, formEnd, meter, onSubmit, toast, whileBusy } from '../ui.js';

export async function show({ root, query }) {
  setTitle('Account');
  let welcome = '';
  if (query.get('checkout')) {
    await api('/billing/confirm', { method: 'POST', body: { sessionId: query.get('checkout') } });
    await refreshMe();
    history.replaceState(null, '', '/account');
    welcome = state.user.subscription || inShowcase()
      ? html`<p class="notice notice-teal" role="status">${inShowcase() ? 'Done, without a payment.' : 'Thank you.'} You are on the ${state.user.limits.name} plan now.</p>`
      : html`<p class="notice notice-amber" role="status">Your payment is still being processed. Your plan starts as soon as it clears.</p>`;
  }

  const { user, searches, config } = state;
  const showcase = inShowcase();
  paint(
    root,
    html`<div class="narrow stack-lg"><h1>Account</h1>${welcome}
      ${user.awaitsConfirmation && html`<p class="notice notice-amber">Your email address is not confirmed yet. <button type="button" class="link" data-resend>Send the link again</button></p>`}
      <section class="panel"><h2>${user.limits.name} plan</h2>${plan(user)}
        ${usage('Searches this month', searches.used, searches.limit)}
        ${config.features.identify && usage('Photo identifications this month', user.photos.used, user.photos.limit)}</section>
      <section class="panel"><h2>Profile</h2><form data-profile>
        <p class="soft">${user.email}</p>
        <div class="fields-2 space-top">${field({ label: 'Name', name: 'name', value: user.name, autocomplete: 'name', maxlength: 100 })}
          ${field({ label: 'Company', name: 'company', value: user.company, autocomplete: 'organization', maxlength: 120, optional: true })}</div>${formEnd('Save profile')}</form></section>
      ${!showcase && html`<section class="panel"><h2>Password</h2><form data-password>
        ${field({ label: 'Current password', name: 'currentPassword', type: 'password', autocomplete: 'current-password', maxlength: 200 })}
        ${field({ label: 'New password', name: 'password', type: 'password', autocomplete: 'new-password', minlength: 10, maxlength: 200, hint: 'At least 10 characters. This signs you out everywhere else.' })}
        ${formEnd('Change password')}</form></section>`}
      <section class="panel"><h2>Your data</h2><div class="stack"><p class="soft">${showcase ? 'This sample account and everything you add are kept in this browser only.' : 'Download everything we store about you, or delete it.'}</p>
        <p class="row"><a class="btn btn-quiet" href="/api/account/export" download>Download my data</a>${showcase && html`<button type="button" class="btn btn-quiet" data-start-over>Start over</button>`}</p>
        ${!showcase && html`<details><summary>Delete my account</summary><form class="space-top" data-delete>
          ${field({ label: 'Current password', name: 'currentPassword', type: 'password', autocomplete: 'current-password', maxlength: 200 })}
          <p class="form-error" role="alert" hidden></p><div class="space-top"><button class="btn btn-danger">Delete account</button></div></form></details>`}</div></section>
    </div>`,
  );

  root.querySelector('[data-portal]')?.addEventListener('click', ({ target }) =>
    whileBusy(target, async () => location.assign((await api('/billing/portal', { method: 'POST' })).url)),
  );
  onSubmit(root.querySelector('[data-profile]'), async (values) => {
    await api('/me', { method: 'PATCH', body: values });
    await refreshMe();
    toast('Profile saved.');
  });
  if (showcase) return;
  onSubmit(root.querySelector('[data-password]'), async (values) => {
    await api('/password', { method: 'POST', body: values });
    root.querySelector('[data-password]').reset();
    toast('Password changed.');
  });
  onSubmit(root.querySelector('[data-delete]'), async (values) => {
    const sure = await confirmAction({
      title: 'Delete your account?',
      text: 'Your lists, saved parts and history are deleted, and any paid plan ends today. This cannot be undone.',
      action: 'Delete account',
    });
    if (!sure) return;
    await api('/account/delete', { method: 'POST', body: values });
    await refreshMe();
    await go('/');
    toast('Your account has been deleted.');
  });
}

function plan({ plan: id, subscription, admin }) {
  if (admin && !subscription && !inShowcase()) return html`<p class="soft">Administrators have Business limits at no charge.</p>`;
  if (!subscription) return html`<p><a class="btn ${id !== 'free' && 'btn-quiet'}" href="/pricing">See plans</a></p>`;
  const until = subscription.renewsAt && date(subscription.renewsAt);
  return html`${subscription.status === 'past_due' && html`<p class="notice notice-red">Your last payment did not go through. Update your card to keep your plan.</p>`}
    <p class="row spread space-top-s"><span class="soft">${until && (subscription.cancelsAtPeriodEnd ? `Ends on ${until}.` : `Renews on ${until}.`)}</span>
      <button type="button" class="btn btn-quiet" data-portal>Manage billing</button></p>`;
}

const usage = (label, used, limit) => html`<div class="usage space-top"><p><span>${label}</span><span class="num">${number(used)} of ${number(limit)}</span></p>${meter(used, limit)}</div>`;
