import { api, inShowcase } from '../api.js';
import { columnChart, shareBar } from '../chart.js';
import { countryName, date, dateTime, dayAndMonth, number, plural } from '../format.js';
import { html, paint } from '../html.js';
import { setTitle } from '../router.js';
import { meter, onSubmit, toast } from '../ui.js';

// The showcase has nothing to set up, and opens on the figures.
const TABS = inShowcase()
  ? { overview: 'Overview', requests: 'Quote requests', customers: 'Customers' }
  : { requests: 'Quote requests', overview: 'Overview', customers: 'Customers', setup: 'Setup' };
const NAME = inShowcase() ? "Owner's view" : 'Admin';
const STATUS = { new: 'New', contacted: 'Contacted', quoted: 'Quoted', won: 'Won', lost: 'Lost' };

export async function show({ root, query }) {
  const tab = Object.hasOwn(TABS, query.get('tab')) ? query.get('tab') : Object.keys(TABS)[0];
  setTitle(`${NAME}: ${TABS[tab]}`);
  const draw = await PANELS[tab]();
  paint(
    root,
    html`<h1>${NAME}</h1>${inShowcase() && html`<p class="lede space-top-s">What the person running the site sees. People and figures are made up; requests you send yourself appear here too.</p>`}
    <nav class="tabs" aria-label="${NAME}">${Object.entries(TABS).map(
      ([id, label]) => html`<a href="/admin?tab=${id}" ${id === tab && html`aria-current="page"`}>${label}</a>`,
    )}</nav><div data-panel></div>`,
  );
  draw(root.querySelector('[data-panel]'));
}

const none = (text) => html`<p class="soft">${text}</p>`;
const table = (headings, rows, style) => html`<div class="table-scroll"><table class="${style}">
  <thead><tr>${headings.map(([label, right]) => html`<th scope="col" class="${right && 'right'}">${label}</th>`)}</tr></thead>
  <tbody>${rows.map((row) => html`<tr>${row.map((cell, index) => html`<td class="${headings[index][1] && 'right num'}" data-label="${headings[index][0]}">${cell}</td>`)}</tr>`)}</tbody></table></div>`;

const PANELS = {
  async requests() {
    const { leads, statuses } = await api('/admin/leads');
    return (panel) => {
      if (!leads.length) return paint(panel, html`<div class="empty"><h2>No quote requests yet</h2><p class="soft">They appear here as soon as a customer sends one.</p></div>`);
      const drawLeads = (status) => {
        const chosen = leads.filter((lead) => !status || lead.status === status);
        const chip = (value, label, count) => html`<button type="button" class="chip" value="${value}" aria-pressed="${value === status}">${label} ${number(count)}</button>`;
        paint(
          panel,
          html`<div class="row spread"><div class="chips" role="group" aria-label="Status">${chip('', 'All', leads.length)}
              ${statuses.map((id) => chip(id, STATUS[id], leads.filter((lead) => lead.status === id).length))}</div>
            <a class="btn btn-quiet btn-small" href="/api/admin/leads/export" download>Export CSV</a></div>
            <div class="offers">${chosen.length ? chosen.map((lead) => leadRow(lead, statuses)) : html`<p class="lead-body">No requests with this status.</p>`}</div>`,
        );
        for (const form of panel.querySelectorAll('form')) {
          const lead = leads.find(({ id }) => id === form.dataset.id);
          onSubmit(form, async (values) => {
            await api(`/admin/leads/${lead.id}`, { method: 'PATCH', body: values });
            Object.assign(lead, values);
            const tag = form.closest('.lead').querySelector('summary .tag-status');
            tag.textContent = STATUS[lead.status];
            tag.className = `tag tag-status tag-${lead.status}`;
            toast('Saved.');
          });
        }
      };
      panel.addEventListener('click', ({ target }) => target.matches('.chip') && drawLeads(target.value));
      drawLeads('');
    };
  },

  async overview() {
    const { totals, days, topSearches, noResults, markets, spending } = await api('/admin/overview');
    const tile = (label, value, note) => html`<div class="tile"><p class="figure-label">${label}</p><p class="figure">${number(value)}</p><p class="soft small">${note}</p></div>`;
    const searchTable = (rows, empty) =>
      rows.length ? table([['Search'], ['Times', true]], rows.map(({ query, count }) => [html`${query}${shareBar(count / rows[0].count)}`, number(count)])) : none(empty);
    const mostOffers = Math.max(...markets.map(({ offers }) => offers));
    return (panel) => {
      paint(
        panel,
        html`<div class="stack-lg"><p class="soft">Last 30 days, unless it says otherwise.</p>
          <div class="tiles">
            ${tile('Quote requests', totals.new_leads, `${number(totals.open_leads)} waiting for a reply`)}
            ${tile('Paying customers', totals.subscribers, 'Right now')}
            ${tile('New accounts', totals.new_users, `${number(totals.users)} in total`)}
            ${tile('Searches', totals.searches, `${number(totals.calls)} Google Shopping calls`)}
          </div>
          <section class="panel"><h2>Searches per day</h2><div class="chart" data-chart></div>
            <details class="space-top"><summary>Show as a table</summary>${table([['Day'], ['Searches', true]], days.toReversed().map(({ day, searches }) => [date(`${day}T12:00`), number(searches)]))}</details></section>
          <section class="panel usage"><h2>API calls today</h2><p class="num">${number(spending.callsToday)} of ${number(spending.dailyLimit)}</p>${meter(spending.callsToday, spending.dailyLimit)}
            <p class="soft small space-top-s">A search takes about ten, and a photo identification counts as 30. Free use pauses at the limit, and paying customers can go to three times as many.</p></section>
          <div class="columns-2">
            <section class="panel"><h2>Most searched</h2>${searchTable(topSearches, 'No searches yet.')}</section>
            <section class="panel"><h2>Searches without offers</h2><p class="soft small">People wanted these and found nothing.</p>${searchTable(noResults, 'None so far.')}</section>
          </div>
          <section class="panel"><h2>Where offers come from</h2>${
            markets.length
              ? table([['Source'], ['Searches', true], ['Offers', true], ['Failed', true]], markets.map(({ market, searches, offers, failures }) => [html`${market === 'EBAY' ? 'eBay' : countryName(market)}${shareBar(offers / mostOffers)}`, number(searches), number(offers), number(failures)]))
              : none('No live searches yet.')
          }</section></div>`,
      );
      const label = (day) => dayAndMonth(`${day}T12:00`);
      columnChart(
        panel.querySelector('[data-chart]'),
        days.map(({ day, searches }) => ({ label: label(day), value: searches, text: `${label(day)}: ${plural(searches, 'search', 'searches')}` })),
        { label: 'Searches per day over the last 30 days. Use the arrow keys to read each day.' },
      );
    };
  },

  async customers() {
    const { users } = await api('/admin/users');
    return (panel) =>
      paint(
        panel,
        html`<section class="panel">${table(
          [['Name'], ['Company'], ['Plan'], ['Searches this month', true], ['Joined']],
          users.map((user) => [
            html`${user.name}<br><a class="small" href="mailto:${user.email}">${user.email}</a>${!user.verified && html` <span class="soft small">not confirmed</span>`}`,
            user.company,
            html`<span class="tag ${user.plan !== 'free' && 'tag-won'}">${user.admin ? 'admin' : user.plan}</span>${user.subscription === 'past_due' && html` <span class="tag tag-new">payment due</span>`}`,
            number(user.searches),
            date(user.createdAt),
          ]),
          'table-stack customers',
        )}</section>`,
      );
  },

  async setup() {
    const { checks, demo, ratesAsOf } = await api('/admin/setup');
    return (panel) =>
      paint(
        panel,
        html`<div class="stack">${demo && html`<p class="notice notice-amber">Sample data is on. Remove DEMO_MODE before you go live.</p>`}
          <section class="panel">${table(
            [['Service'], ['Status'], ['Settings it needs']],
            checks.map(({ name, ready, needs, note, lastError }) => [
              name,
              html`<span class="tag ${ready ? 'tag-won' : 'tag-new'}">${ready ? 'Set' : note ? 'Partly set' : 'Missing'}</span>${note && html`<p class="small">${note}</p>`}${lastError && html`<p class="small">Last error, ${dateTime(lastError.at)}: ${lastError.message}</p>`}`,
              html`<span class="pn small">${needs.join(', ')}</span>`,
            ]),
          )}</section>
          <p class="soft small">${ratesAsOf ? `Exchange rates updated ${dateTime(ratesAsOf)}.` : 'Exchange rates have not been fetched yet.'} Settings are environment variables. Change them where the site is hosted, then redeploy.</p></div>`,
      );
  },
};

function leadRow(lead, statuses) {
  const fact = (label, value) => value && html`<dt>${label}</dt><dd>${value}</dd>`;
  const reply = `mailto:${lead.email}?${new URLSearchParams({ subject: `Your quote request ${lead.ref}` }).toString().replace(/\+/g, '%20')}`;
  return html`<details class="lead">
    <summary><span class="soft small">${date(lead.createdAt)}</span>
      <span><strong>${lead.part}</strong> <span class="soft">${lead.name}${lead.company && `, ${lead.company}`}</span></span>
      <span class="row">${lead.urgency === 'emergency' && html`<span class="tag tag-emergency">Machine down</span>`}<span class="tag tag-status tag-${lead.status}">${STATUS[lead.status]}</span></span></summary>
    <div class="lead-body">
      <div class="stack"><dl class="facts">${fact('Reference', html`<span class="pn">${lead.ref}</span>`)}${fact('Quantity', lead.quantity)}${fact('Urgency', lead.urgencyLabel)}
          ${fact('Deliver to', countryName(lead.country))}${fact('Email', html`<a href="${reply}">${lead.email}</a>`)}${fact('Phone', lead.phone)}</dl>
        ${lead.notes && html`<p class="pre notice">${lead.notes}</p>`}
        ${lead.list && html`<div><h3>${lead.list.name}</h3>${table([['Part'], ['Quantity', true]], lead.list.lines.map(({ part, description, quantity }) => [html`${part}${description && html`<br><span class="soft small">${description}</span>`}`, number(quantity)]))}</div>`}</div>
      <form data-id="${lead.id}">
        <label class="field"><span>Status</span><select class="input" name="status">${statuses.map((id) => html`<option value="${id}" ${id === lead.status && html`selected`}>${STATUS[id]}</option>`)}</select></label>
        <label class="field"><span>Private note</span><textarea class="input" name="internalNote" maxlength="5000">${lead.internalNote}</textarea></label>
        <p class="form-error" role="alert" hidden></p><div class="row space-top"><button class="btn">Save</button><a class="btn btn-quiet" href="${reply}">Reply by email</a></div></form>
    </div></details>`;
}
