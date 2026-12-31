// Answers the site's requests inside the browser, in place of the server. Searches,
// matches and costs are worked out by the same code the server uses, from sample
// offers. What a visitor adds or changes is kept in this browser and sent nowhere.

import { ApiError } from '../api.js';
import { csvName, leadRows, listRows, toCsv } from '../shared/csv.js';
import { BUYER_COUNTRIES, isBuyerCountry } from '../shared/markets.js';
import { APPROXIMATE_RATES } from '../shared/money.js';
import { lineSearch } from '../shared/parts.js';
import { LIMIT_REACHED, PLANS } from '../shared/plans.js';
import { LEAD_STATUSES, newRef, URGENCIES } from '../shared/quotes.js';
import { buyerCurrency, cheapestOffer, lineResult, offerSnapshot } from '../shared/rank.js';
import { sampleResult } from '../shared/samples.js';
import { forget, recall, remember } from '../state.js';
import {
  countryOfTimeZone, CUSTOMERS, DEMO_USER, LISTS, MARKET_YIELD, PHOTOS, REQUESTS, SAVED, SEARCHES_WITHOUT_OFFERS, TOP_SEARCHES, USED,
} from './data.js';

const KEY = 'pm-showcase';
const VERSION = 1;
const HOUR = 3_600_000;
const DAY = 24 * HOUR;
const LINES_PER_REQUEST = 2;
const EXCHANGE = { rates: APPROXIMATE_RATES, asOf: null };

const iso = (time) => new Date(time).toISOString();
const ago = (hours) => iso(Date.now() - hours * HOUR);
const pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const newest = (a, b) => b.createdAt.localeCompare(a.createdAt);
const tidy = (value, max) => String(value ?? '').replace(/\s+/g, ' ').trim().slice(0, max);

const priceLine = (line, country) => lineResult(sampleResult({ text: lineSearch(line), country, quantity: line.quantity }));

// ── The visitor's copy of the sample account ────────────────────────────────

function newAccount() {
  const country = countryOfTimeZone(Intl.DateTimeFormat().resolvedOptions().timeZone);
  return {
    version: VERSION,
    datedAt: Date.now(),
    country,
    user: DEMO_USER,
    used: { ...USED[DEMO_USER.plan], today: 0 },
    lists: LISTS.map(({ hoursAgo, priced, lines, ...list }) => ({
      ...list,
      sample: true,
      country,
      createdAt: ago(hoursAgo),
      lines: lines.map(([part, description, quantity], index) => {
        const line = { id: `${list.id}-${index}`, part, description, quantity };
        return { ...line, result: priced ? priceLine(line, country) : null };
      }),
    })),
    saved: SAVED.map(({ query, watch, weeks }, index) => {
      const offer = offerSnapshot(cheapestOffer(sampleResult({ text: query, country })));
      const history = weeks.map((share, week) => ({
        at: ago((weeks.length - 1 - week) * 7 * 24 + 30 + index * 9),
        usd: offer.landed.total * share,
      }));
      return { id: `saved-${index}`, sample: true, query, country, watch, offer, history };
    }),
    requests: REQUESTS.map(({ hoursAgo, listId, ...request }) => ({
      phone: null,
      internalNote: null,
      ...request,
      ...(request.own ? { name: DEMO_USER.name, company: DEMO_USER.company, email: DEMO_USER.email, country } : {}),
      list: listId ? describeList(LISTS.find(({ id }) => id === listId)) : null,
      id: request.ref,
      sample: true,
      createdAt: ago(hoursAgo),
    })),
  };
}

const describeList = ({ name, lines }) => ({
  name,
  lines: lines.map((line) => (Array.isArray(line) ? { part: line[0], description: line[1], quantity: line[2] } : { part: line.part, description: line.description, quantity: line.quantity })),
});

/** Moves the sample entries along with the calendar, so they never look abandoned. */
function keepRecent(account) {
  const days = Math.floor((Date.now() - account.datedAt) / DAY);
  if (days < 1) return;
  const move = (at) => iso(Date.parse(at) + days * DAY);
  account.datedAt += days * DAY;
  account.used.today = 0;
  for (const entry of [...account.lists, ...account.saved, ...account.requests].filter(({ sample }) => sample)) {
    if (entry.createdAt) entry.createdAt = move(entry.createdAt);
    for (const point of entry.history ?? []) point.at = move(point.at);
  }
}

let account = null;

function open() {
  if (account) return account;
  try {
    account = JSON.parse(recall(KEY));
  } catch {}
  if (account?.version !== VERSION) account = structuredClone(newAccount());
  keepRecent(account);
  return account;
}

function find(entries, id, message) {
  const entry = entries.find((item) => item.id === id);
  if (!entry) throw new ApiError(404, { code: 'not_found', message });
  return entry;
}
const findList = (id) => find(open().lists, id, 'This parts list does not exist.');
const findSaved = (id) => find(open().saved, id, 'This saved part does not exist.');

const ownPlan = () => PLANS[open().user.plan];
const planLimit = (limit, count) => new ApiError(402, { code: 'plan_limit', message: LIMIT_REACHED[limit](ownPlan(), count), signedIn: true });

const chosenCountry = (code) => (isBuyerCountry(code) ? code : open().country);

function countSearch() {
  const { used } = open();
  used.searches++;
  used.today++;
}

const file = (name, type, text) => ({ file: { name, type, text } });
const csvFile = (name, rows) => file(csvName(name), 'text/csv;charset=utf-8', toCsv(rows));

// ── The owner's view ────────────────────────────────────────────────────────

const WEEKDAY_SEARCHES = [9, 43, 52, 56, 54, 41, 12]; // Sunday first

function dailySearches() {
  const today = open().used.today;
  return Array.from({ length: 30 }, (_, index) => {
    const date = new Date(Date.now() - (29 - index) * DAY);
    const wobble = ((date.getDate() * 7919) % 17) / 100;
    const searches = Math.round(WEEKDAY_SEARCHES[date.getDay()] * (0.72 + index * 0.011 + wobble));
    const day = [date.getFullYear(), date.getMonth() + 1, date.getDate()].map((n) => String(n).padStart(2, '0')).join('-');
    return { day, searches: index === 29 ? Math.round(searches / 2) + today : searches };
  });
}

function customers() {
  const { user, used } = open();
  const others = CUSTOMERS.map(([name, company, plan, searches, days]) => ({
    name,
    email: `${name.toLowerCase()}@example.com`,
    company,
    plan,
    admin: false,
    verified: days > 1,
    searches,
    subscription: plan === 'free' ? null : 'active',
    createdAt: ago(days * 24),
  }));
  const own = {
    name: user.name, email: user.email, company: user.company, plan: user.plan, admin: true, verified: true,
    searches: used.searches, subscription: user.plan === 'free' ? null : 'active', createdAt: ago(130 * 24),
  };
  return [...others, own];
}

function overview() {
  const days = dailySearches();
  const searches = days.reduce((sum, day) => sum + day.searches, 0);
  const users = customers();
  const { requests } = open();
  const recent = Date.now() - 30 * DAY;
  const isRecent = ({ createdAt }) => Date.parse(createdAt) > recent;
  const plans = Object.keys(PLANS).map((plan) => ({ plan, count: users.filter((user) => user.plan === plan).length }));
  const count = ([query, times]) => ({ query, count: times });
  return {
    totals: {
      users: users.length,
      new_users: users.filter(isRecent).length,
      subscribers: users.filter(({ subscription }) => subscription).length,
      new_leads: requests.filter(isRecent).length,
      searches,
      calls: Math.round(searches * 7.6),
      open_leads: requests.filter(({ status }) => status === 'new').length,
    },
    plans,
    days,
    topSearches: TOP_SEARCHES.map(count),
    noResults: SEARCHES_WITHOUT_OFFERS.map(count),
    markets: Object.entries(MARKET_YIELD).map(([market, offers], index) => ({
      market, searches, offers: Math.round(searches * offers), failures: [2, 0, 1, 0, 3, 5, 0, 1, 2][index],
    })),
    spending: { callsToday: Math.round(days.at(-1).searches * 7.6), dailyLimit: 1000 },
  };
}

const describeRequest = ({ own, sample, ...request }) => ({ ...request, urgencyLabel: URGENCIES[request.urgency] });

// ── Requests the site makes ─────────────────────────────────────────────────

const ANSWERS = {
  'GET /config': () => ({
    countries: Object.entries(BUYER_COUNTRIES)
      .map(([code, [name, currency]]) => ({ code, name, currency }))
      .sort((a, b) => a.name.localeCompare(b.name)),
    urgencies: URGENCIES,
    features: { identify: true, billing: true, email: true, quotes: true, demo: true, affiliate: false },
    contactEmail: '',
  }),

  'GET /me': () => {
    const { user, used, country } = open();
    const limits = ownPlan();
    return {
      user: {
        ...user,
        emailVerified: true,
        awaitsConfirmation: false,
        admin: true,
        limits,
        subscription: user.plan === 'free' ? null : { status: 'active', renewsAt: iso(Date.now() + 19 * DAY), cancelsAtPeriodEnd: false },
        photos: { used: Math.min(used.photos, limits.photosPerMonth), limit: limits.photosPerMonth },
      },
      searches: { used: Math.min(used.searches, limits.searchesPerMonth), limit: limits.searchesPerMonth, per: 'month' },
      country,
    };
  },
  'PATCH /me': ({ name, company }) => {
    const { user } = open();
    Object.assign(user, { name: tidy(name, 100) || user.name, company: tidy(company, 120) });
    return { ok: true };
  },
  'POST /showcase/reset': () => {
    account = null;
    forget(KEY);
    return { ok: true };
  },

  'POST /search': async ({ query, quantity, country }) => {
    const text = tidy(query, 200);
    if (text.length < 2) throw new ApiError(400, { code: 'invalid', message: 'Search needs at least 2 characters.', field: 'query' });
    await pause(450);
    countSearch();
    return sampleResult({ text, country: chosenCountry(country), quantity: Math.max(1, Math.trunc(quantity) || 1) });
  },

  'POST /identify': async ({ photo }) => {
    await pause(1400);
    open().used.photos++;
    return find(PHOTOS, photo, 'Choose one of the photos.').answer;
  },

  'GET /lists': () => ({
    lists: open()
      .lists.map(({ id, name, country, createdAt, lines }) => ({
        id, name, country, lines: lines.length, priced: lines.filter(({ result }) => result).length, createdAt,
      }))
      .sort(newest),
  }),
  'POST /lists': ({ name, country, lines }) => {
    if (!lines?.length) throw new ApiError(400, { code: 'invalid', message: 'Add at least one part to the list.', field: 'parts' });
    if (lines.length > ownPlan().linesPerList) throw planLimit('linesPerList', lines.length);
    if (open().lists.length >= ownPlan().lists) throw planLimit('lists');
    const id = crypto.randomUUID();
    open().lists.push({
      id,
      name: tidy(name, 120) || 'Untitled list',
      country: chosenCountry(country),
      createdAt: iso(Date.now()),
      lines: lines.map(({ part, description, quantity }, index) => ({
        id: `${id}-${index}`, part: tidy(part, 200), description: tidy(description, 300) || null, quantity, result: null,
      })),
    });
    return { id };
  },
  'GET /lists/:id': (_, id) => {
    const { name, country, createdAt, lines } = findList(id);
    return { id, name, country, createdAt, lines: lines.map((line) => ({ ...line, query: lineSearch(line) })) };
  },
  'POST /lists/:id/price': async (_, id) => {
    const { country, lines } = findList(id);
    const next = lines.filter(({ result }) => !result).slice(0, LINES_PER_REQUEST);
    await pause(550);
    for (const line of next) {
      line.result = priceLine(line, country);
      countSearch();
    }
    return { lines: next.map((line) => ({ ...line, query: lineSearch(line) })), remaining: lines.filter(({ result }) => !result).length };
  },
  'POST /lists/:id/reset': (_, id) => {
    for (const line of findList(id).lines) line.result = null;
    return { ok: true };
  },
  'DELETE /lists/:id': (_, id) => {
    findList(id);
    account.lists = account.lists.filter((list) => list.id !== id);
    return { ok: true };
  },
  'GET /lists/:id/export': (_, id) => {
    const { name, lines } = findList(id);
    return csvFile(name, listRows(lines));
  },

  'GET /saved': () => ({
    parts: open().saved.map(({ id, query, country, watch, offer, history }) => ({
      id, query, country, currency: buyerCurrency(country, EXCHANGE), watch, lastCheckedAt: history.at(-1)?.at ?? iso(Date.now()), offer, history,
    })),
    alertsByEmail: true,
  }),
  'POST /saved': async (body) => {
    const query = tidy(body.query, 200);
    const country = chosenCountry(body.country);
    const { saved } = open();
    const existing = saved.find((part) => part.query === query && part.country === country);
    if (existing) return { id: existing.id };
    if (saved.length >= ownPlan().savedParts) throw planLimit('savedParts');
    const offer = offerSnapshot(cheapestOffer(sampleResult({ text: query, country })));
    const history = offer ? [{ at: iso(Date.now()), usd: offer.landed.total }] : [];
    const id = crypto.randomUUID();
    saved.unshift({ id, query, country, watch: false, offer, history });
    return { id };
  },
  'PATCH /saved/:id': ({ watch }, id) => {
    const part = findSaved(id);
    const watched = open().saved.filter((other) => other.watch).length;
    if (watch && !part.watch && watched >= ownPlan().priceWatches) throw planLimit('priceWatches');
    part.watch = watch === true;
    return { ok: true };
  },
  'POST /saved/:id/recheck': async (_, id) => {
    const part = findSaved(id);
    await pause(450);
    countSearch();
    const offer = offerSnapshot(cheapestOffer(sampleResult({ text: part.query, country: part.country })));
    if (offer) {
      part.offer = offer;
      part.history.push({ at: iso(Date.now()), usd: offer.landed.total });
    }
    return { ok: true };
  },
  'DELETE /saved/:id': (_, id) => {
    findSaved(id);
    account.saved = account.saved.filter((part) => part.id !== id);
    return { ok: true };
  },

  'GET /leads': () => ({
    requests: open()
      .requests.filter(({ own }) => own)
      .sort(newest)
      .map(({ ref, part, quantity, urgency, status, createdAt }) => ({ ref, part, quantity, urgency, status, createdAt })),
  }),
  'POST /leads': async (body) => {
    await pause(300);
    const ref = newRef();
    const list = body.listId ? describeList(findList(body.listId)) : null;
    open().requests.push({
      id: ref,
      ref,
      own: true,
      status: 'new',
      name: tidy(body.name, 100),
      email: tidy(body.email, 254),
      company: tidy(body.company, 120) || null,
      phone: tidy(body.phone, 40) || null,
      part: tidy(body.part, 300),
      quantity: tidy(body.quantity, 60) || null,
      urgency: Object.hasOwn(URGENCIES, body.urgency) ? body.urgency : 'standard',
      notes: String(body.notes ?? '').trim().slice(0, 3000) || null,
      internalNote: null,
      country: chosenCountry(body.country),
      createdAt: iso(Date.now()),
      list,
    });
    return { ref };
  },

  'GET /plans': () => ({
    onSale: true,
    plans: Object.values(PLANS).map((plan) => ({ ...plan, price: { amount: plan.priceUsd, currency: 'USD' } })),
  }),
  'POST /billing/checkout': ({ plan }) => {
    if (!Object.hasOwn(PLANS, plan)) throw new ApiError(400, { code: 'invalid', message: 'Choose a plan.' });
    const { user, used } = open();
    user.plan = plan;
    Object.assign(used, USED[plan]);
    return { url: '/account?checkout=showcase' };
  },
  'POST /billing/confirm': () => ({ ok: true }),
  'POST /billing/portal': () => {
    throw new ApiError(409, { code: 'showcase', message: 'In the live product this opens the billing page, with invoices, card details and cancellation.' });
  },
  'GET /account/export': () => {
    const { user, lists, saved, requests } = open();
    const own = requests.filter((request) => request.own).map(describeRequest);
    return file('partmatch-account.json', 'application/json', JSON.stringify({ account: user, parts_lists: lists, saved_parts: saved, quote_requests: own }, null, 2));
  },

  'GET /admin/leads': () => ({ statuses: LEAD_STATUSES, leads: open().requests.map(describeRequest).sort(newest) }),
  'PATCH /admin/leads/:id': ({ status, internalNote }, id) => {
    const request = find(open().requests, id, 'This request does not exist.');
    if (LEAD_STATUSES.includes(status)) request.status = status;
    request.internalNote = String(internalNote ?? '').trim().slice(0, 5000) || null;
    return { ok: true };
  },
  'GET /admin/leads/export': () => csvFile('quote-requests', leadRows(open().requests.map(describeRequest).sort(newest))),
  'GET /admin/overview': overview,
  'GET /admin/users': () => ({ users: customers() }),
};

/** Same promise as a request to the server: resolves to its answer, or rejects with an ApiError. */
export async function answer(path, { method = 'GET', body = {} } = {}) {
  const pattern = path.replace(/^\/(lists|saved|admin\/leads)\/(?!export$)[\w-]+/, '/$1/:id');
  const id = path.split('/')[pattern.split('/').indexOf(':id')];
  const handler = ANSWERS[`${method} ${pattern}`];
  if (!handler) throw new ApiError(404, { code: 'not_found', message: 'This page is not part of the showcase.' });
  // A copy, so a page can change what it shows without changing what is kept.
  const result = structuredClone(await handler(body, id));
  if (account) remember(KEY, JSON.stringify(account));
  return result;
}
