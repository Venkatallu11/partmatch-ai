import { api, inShowcase } from '../api.js';
import { date, plural } from '../format.js';
import { html, paint } from '../html.js';
import { setTitle } from '../router.js';
import { isKnownCountry, state } from '../state.js';
import { countryOptions, field, formEnd, onSubmit } from '../ui.js';

const STATUS = { new: 'Received', contacted: 'In progress', quoted: 'Quoted', won: 'Ordered', lost: 'Closed' };

export async function show({ root, query }) {
  setTitle('Request a quote');
  const listId = query.get('list');
  const [list, own] = await Promise.all([
    listId && state.user ? api(`/lists/${encodeURIComponent(listId)}`) : null,
    state.user ? api('/leads') : { requests: [] },
  ]);
  const country = isKnownCountry(query.get('to')) ? query.get('to') : (list?.country ?? state.country);
  const open = state.config.features.quotes;

  paint(
    root,
    html`<div class="narrow stack-lg">
      <div class="stack"><h1>Request a quote</h1>${open ? html`<p class="lede">Can't find the right part, or need it sourced for you? Send the details and we will reply by email.</p>` : closed()}</div>
      ${open && html`<section class="panel" data-form>${form({ list, country, part: query.get('part') ?? '', quantity: query.get('qty') ?? '' })}</section>`}
      ${own.requests.length > 0 && ownRequests(own.requests)}
    </div>`,
  );
  if (!open) return;

  onSubmit(root.querySelector('form'), async (values) => {
    const { ref } = await api('/leads', { method: 'POST', body: { ...values, ...(list ? { listId: list.id } : {}) } });
    const box = root.querySelector('[data-form]');
    paint(box, sent(ref, values.email));
    box.querySelector('h2').focus();
  });
}

const closed = () => {
  const { contactEmail } = state.config;
  return html`<p class="lede">Quote requests are not open yet. ${contactEmail ? html`Write to <a href="mailto:${contactEmail}">${contactEmail}</a> and we will help.` : 'Please check back later.'}</p>
    <p><a class="btn" href="/search">Search parts</a></p>`;
};

const form = ({ list, country, part, quantity }) => html`<form>
  ${field({ label: 'Part', name: 'part', value: list ? `Parts list: ${list.name} (${plural(list.lines.length, 'line')})` : part, maxlength: 300, hint: list ? 'Every line of the list is sent with your request.' : 'Part number, or what it is and where it is used.' })}
  <div class="${!list && 'fields-2'} field">
    ${!list && field({ label: 'Quantity', name: 'quantity', value: quantity, maxlength: 60, optional: true })}
    <label class="field"><span>How soon?</span><select class="input" name="urgency">${Object.entries(state.config.urgencies).map(([value, label]) => html`<option value="${value}">${label}</option>`)}</select></label>
  </div>
  <label class="field"><span>Deliver to</span><select class="input" name="country">${countryOptions(country)}</select></label>
  <label class="field"><span>Details <span class="optional">optional</span></span><textarea class="input" name="notes" maxlength="3000"></textarea>
    <span class="hint">Sizes, brand, machine model, or a price to beat.</span></label>
  <div class="fields-2">
    ${field({ label: 'Name', name: 'name', value: state.user?.name, maxlength: 100, autocomplete: 'name' })}
    ${field({ label: 'Email', name: 'email', type: 'email', value: state.user?.email, maxlength: 254, autocomplete: 'email' })}
  </div>
  <div class="fields-2">
    ${field({ label: 'Company', name: 'company', value: state.user?.company, maxlength: 120, autocomplete: 'organization', optional: true })}
    ${field({ label: 'Phone', name: 'phone', type: 'tel', maxlength: 40, autocomplete: 'tel', optional: true })}
  </div>
  <label class="trap" aria-hidden="true">Website <input name="website" tabindex="-1" autocomplete="off"></label>
  ${formEnd('Send request')}
</form>`;

const sent = (ref, email) =>
  inShowcase()
    ? html`<div class="stack"><h2 tabindex="-1">Request received</h2>
  <p>The reference is <strong class="pn">${ref}</strong>. Nothing left your browser: in the live product the owner gets an email now, and replies to ${email}.</p>
  <div class="row"><a class="btn" href="/admin?tab=requests">See it in the owner's view</a><a class="btn btn-quiet" href="/quotes">Back to your requests</a></div></div>`
    : html`<div class="stack"><h2 tabindex="-1">Request sent</h2>
  <p>Your reference is <strong class="pn">${ref}</strong>. We will reply to ${email}.</p>
  <div class="row"><a class="btn" href="/search">Search parts</a>${state.user && html`<a class="btn btn-quiet" href="/quotes">See your requests</a>`}</div></div>`;

const ownRequests = (requests) => html`<section class="panel"><h2>Your requests</h2><table class="table-stack requests">
  <thead><tr><th scope="col">Reference</th><th scope="col">Part</th><th scope="col">Sent</th><th scope="col">Status</th></tr></thead>
  <tbody>${requests.map(({ ref, part, status, createdAt }) => html`<tr><td class="pn">${ref}</td><td>${part}</td><td class="nowrap">${date(createdAt)}</td><td><span class="tag tag-${status}">${STATUS[status]}</span></td></tr>`)}</tbody>
</table></section>`;
