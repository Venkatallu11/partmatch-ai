import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { beforeEach, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { LIMIT_REACHED, PLANS } from '../public/js/shared/plans.js';
import { sampleResult } from '../public/js/shared/samples.js';
import { answer } from '../public/js/showcase/api.js';
import { countryOfTimeZone, LISTS, PHOTOS, SAVED } from '../public/js/showcase/data.js';
import { mockNetwork, RATES, signedIn, withEnv } from './helpers.js';

const PUBLIC = fileURLToPath(new URL('../public', import.meta.url));

// What the stand-in needs of a browser: storage, and no waiting for show.
const storage = new Map();
globalThis.localStorage = {
  getItem: (key) => storage.get(key) ?? null,
  setItem: (key, value) => storage.set(key, String(value)),
  removeItem: (key) => storage.delete(key),
};
const later = globalThis.setTimeout;
globalThis.setTimeout = (run, _, ...values) => later(run, 0, ...values);

const get = (path) => answer(path);
const post = (path, body = {}) => answer(path, { method: 'POST', body });
const patch = (path, body) => answer(path, { method: 'PATCH', body });
const remove = (path) => answer(path, { method: 'DELETE' });

beforeEach(async () => {
  await post('/showcase/reset');
  storage.clear();
});

/** Where two answers differ in their fields, or in the kind of value a field holds. */
function differences(server, standIn, path = '') {
  // Nothing to compare with when a value is empty on one side.
  if (server === null || standIn === null) return [];
  if (typeof server !== typeof standIn || Array.isArray(server) !== Array.isArray(standIn)) {
    return [`${path || 'answer'} is ${typeof standIn}, not ${typeof server}`];
  }
  if (Array.isArray(server)) return server.length && standIn.length ? differences(server[0], standIn[0], `${path}[]`) : [];
  if (typeof server !== 'object') return [];
  return [...new Set([...Object.keys(server), ...Object.keys(standIn)])].flatMap((key) => {
    if (!(key in standIn)) return [`${path}.${key} is missing in the showcase`];
    if (!(key in server)) return [`${path}.${key} is only in the showcase`];
    return differences(server[key], standIn[key], `${path}.${key}`);
  });
}

const MODEL_ANSWER = {
  is_part: true, part_type: 'bearing', brand: 'SKF', part_number: '6205', specifications: [{ name: 'Bore', value: '25 mm' }],
  search_query: 'SKF 6205', confidence: 'high', advice: 'Measure it.',
};

test('answers in the same form as the server', async () => {
  withEnv({ DEMO_MODE: '1', ADMIN_EMAILS: 'owner@example.test', ANTHROPIC_API_KEY: 'k', ANTHROPIC_MODEL: 'm' });
  mockNetwork([
    RATES,
    ['https://api.anthropic.com', () => ({ id: 'm', type: 'message', role: 'assistant', model: 'm', content: [{ type: 'text', text: JSON.stringify(MODEL_ANSWER) }], stop_reason: 'end_turn', usage: { input_tokens: 1, output_tokens: 1 } })],
  ]);
  const owner = await signedIn({ email: 'owner@example.test', verified: true, plan: 'business' });
  const server = async (method, path, body) => {
    const { status, body: result } = await owner[method](path, body);
    assert.ok(status < 300, `${method} ${path}: ${status} ${JSON.stringify(result)}`);
    return result;
  };
  const standIn = (method, path, body) => answer(path, { method: method.toUpperCase(), body });

  const parts = [{ part: 'SKF 6205-2RS', description: 'Motor', quantity: 2 }, { part: 'Donaldson P553000', quantity: 4 }];
  const quote = { name: 'Ana', email: 'ana@example.test', company: 'Mine', phone: '1', part: 'Pump', quantity: '1', urgency: 'urgent', country: 'IN', notes: 'Soon' };
  const steps = [
    ['get', () => '/config'],
    ['get', () => '/plans'],
    ['post', () => '/search', { query: 'SKF 6205-2RS', quantity: 2, country: 'IN' }],
    ['post', () => '/identify', { photo: PHOTOS[0].id, description: 'A bearing' }],
    ['post', () => '/lists', { name: 'Test', country: 'IN', lines: parts }, 'list'],
    ['post', ({ list }) => `/lists/${list}/price`],
    ['get', () => '/lists'],
    ['get', ({ list }) => `/lists/${list}`],
    ['post', () => '/saved', { query: 'SKF 6205-2RS', country: 'IN' }, 'part'],
    ['patch', ({ part }) => `/saved/${part}`, { watch: true }],
    ['post', ({ part }) => `/saved/${part}/recheck`],
    ['get', () => '/saved'],
    ['post', ({ list }) => ({ path: '/leads', body: { ...quote, listId: list } })],
    ['get', () => '/leads'],
    ['get', () => '/admin/leads'],
    ['get', () => '/admin/overview'],
    ['get', () => '/admin/users'],
    ['get', () => '/me'],
    ['delete', ({ part }) => `/saved/${part}`],
    ['post', ({ list }) => `/lists/${list}/reset`],
    ['delete', ({ list }) => `/lists/${list}`],
  ];
  const run = async (send) => {
    const ids = {};
    const answers = [];
    for (const [method, address, body, keep] of steps) {
      const target = address(ids);
      const { path, body: sent } = typeof target === 'string' ? { path: target, body } : target;
      const result = await send(method, path, sent);
      if (keep) ids[keep] = result.id;
      answers.push([`${method} ${address({ list: ':list', part: ':part' }).path ?? address({ list: ':list', part: ':part' })}`, result]);
    }
    return answers;
  };
  const [real, shown] = [await run(server), await run(standIn)];
  const found = real.flatMap(([name, result], index) => differences(result, shown[index][1]).map((line) => `${name}: ${line}`));
  assert.deepEqual(found, []);
});

test('opens with something to see in every feature', async () => {
  const { lists } = await get('/lists');
  assert.deepEqual(lists.map(({ lines, priced }) => [lines, priced]), [[5, 0], [8, 8]]);
  const { lines } = await get('/lists/shutdown');
  assert.ok(lines.every(({ result }) => result.best), 'every line of the priced list has an offer');

  const { parts } = await get('/saved');
  assert.equal(parts.length, SAVED.length);
  assert.ok(parts.every(({ offer, history }) => offer && history.length > 5 && history.at(-1).usd === offer.landed.total));

  assert.equal((await get('/leads')).requests.length, 2);
  const { totals, days, topSearches, noResults } = await get('/admin/overview');
  assert.equal(days.length, 30);
  assert.equal(topSearches.length, noResults.length);
  assert.ok(totals.open_leads > 0 && totals.subscribers > 0 && totals.searches > 0);
});

test('prices a new list a few lines at a time', async () => {
  const { id } = await post('/lists', { name: ' New ', country: 'DE', lines: Array.from({ length: 5 }, (_, i) => ({ part: `SKF 62${10 + i}`, quantity: 1 })) });
  const remaining = [];
  do remaining.push((await post(`/lists/${id}/price`)).remaining);
  while (remaining.at(-1));
  assert.deepEqual(remaining, [3, 1, 0]);
  const list = await get(`/lists/${id}`);
  assert.equal(list.name, 'New');
  assert.ok(list.lines.every(({ result }) => result.currency.code === 'EUR' && result.best));

  const { file } = await get(`/lists/${id}/export`);
  assert.equal(file.text.trim().split('\r\n').length, 6);
  await remove(`/lists/${id}`);
  await assert.rejects(get(`/lists/${id}`), { status: 404, code: 'not_found' });
});

test("shows a quote request in the owner's view, with its list", async () => {
  const { ref } = await post('/leads', { name: 'Ana', email: 'ana@example.test', part: 'Pump', urgency: 'emergency', country: 'IN', listId: 'shutdown' });
  const [newest] = (await get('/admin/leads')).leads;
  assert.equal(newest.ref, ref);
  assert.equal(newest.urgencyLabel, 'Machine down');
  assert.equal(newest.list.lines.length, 8);
  assert.equal((await get('/leads')).requests[0].status, 'new');

  await patch(`/admin/leads/${newest.id}`, { status: 'quoted', internalNote: ' Done ' });
  const [changed] = (await get('/admin/leads')).leads;
  assert.deepEqual([changed.status, changed.internalNote], ['quoted', 'Done']);
  assert.equal((await get('/leads')).requests[0].status, 'quoted');
});

test('keeps to the limits of the chosen plan', async () => {
  await post('/billing/checkout', { plan: 'free' });
  const { user, searches } = await get('/me');
  assert.equal(user.plan, 'free');
  assert.equal(user.subscription, null);
  assert.ok(searches.used < searches.limit);

  const { free } = PLANS;
  const list = (count) => ({ lines: Array.from({ length: count }, () => ({ part: 'SKF 6205', quantity: 1 })) });
  await assert.rejects(post('/lists', list(6)), { code: 'plan_limit', message: LIMIT_REACHED.linesPerList(free, 6) });
  await assert.rejects(post('/lists', list(5)), { message: LIMIT_REACHED.lists(free) });
  const { parts } = await get('/saved');
  await patch(`/saved/${parts[0].id}`, { watch: false });
  await assert.rejects(patch(`/saved/${parts[0].id}`, { watch: true }), { message: LIMIT_REACHED.priceWatches(free) });
  for (let count = parts.length; count < free.savedParts; count++) await post('/saved', { query: `SKF 60${10 + count}`, country: 'IN' });
  await assert.rejects(post('/saved', { query: 'SKF 6300', country: 'IN' }), { message: LIMIT_REACHED.savedParts(free) });

  await post('/billing/checkout', { plan: 'pro' });
  assert.equal((await get('/me')).user.limits.name, 'Pro');
  await post('/lists', list(6));
});

test('keeps what a visitor adds, survives broken storage, and starts over', async () => {
  await post('/saved', { query: 'SKF 6300', country: 'IN' });
  const kept = JSON.parse(storage.get('pm-showcase'));
  assert.equal(kept.saved[0].query, 'SKF 6300');

  await post('/showcase/reset');
  assert.equal(storage.has('pm-showcase'), false);
  for (const broken of ['{', 'null', '{"version":0}']) {
    storage.set('pm-showcase', broken);
    assert.equal((await get('/saved')).parts.length, SAVED.length);
    await post('/showcase/reset');
  }
});

test('moves the sample dates along, but not those of the visitor', async (t) => {
  await post('/leads', { name: 'Ana', email: 'ana@example.test', part: 'Pump', country: 'IN' });
  const sample = async () => (await get('/lists/shutdown')).createdAt;
  const own = async () => (await get('/leads')).requests.find(({ part }) => part === 'Pump').createdAt;
  const before = [await sample(), await own()];

  // A visit ten days later starts from what the browser has kept.
  const kept = storage.get('pm-showcase');
  await post('/showcase/reset');
  storage.set('pm-showcase', kept);
  t.mock.timers.enable({ apis: ['Date'], now: Date.now() + 10 * 86_400_000 + 1000 });
  const days = (from, to) => Math.round((Date.parse(to) - Date.parse(from)) / 86_400_000);
  assert.equal(days(before[0], await sample()), 10);
  assert.equal(days(before[1], await own()), 0);
});

test('has sample offers and pictures for every example on the site', () => {
  const examples = [...readFileSync(`${PUBLIC}/js/views/search.js`, 'utf8').matchAll(/^ {2}\['([^']+)', '[^']+', '([\w-]+)'\],$/gm)];
  assert.equal(examples.length, 8);
  const searches = [...examples.map(([, query]) => query), ...LISTS.flatMap(({ lines }) => lines.map(([part]) => part)), ...PHOTOS.map(({ answer }) => answer.searchQuery)];
  for (const text of searches) {
    for (const country of ['IN', 'US', 'DE', 'JP']) {
      const { offers, best, alternative, part } = sampleResult({ text, country });
      assert.ok(offers.length >= 8 && best, text);
      if (part.partNumber) assert.ok(alternative, `${text} has an alternative`);
      assert.deepEqual(offers, sampleResult({ text, country }).offers, 'the same every time');
      for (const { link, image, stars, reviews } of offers) {
        assert.match(link, /^https:\/\/example\.com\//);
        assert.ok(image === null || existsSync(PUBLIC + image), image);
        assert.deepEqual([stars, reviews], [null, null], 'ratings are never made up');
      }
    }
  }
  for (const [, , picture] of examples) assert.ok(existsSync(`${PUBLIC}/img/parts/${picture}.webp`), picture);
  for (const { id } of PHOTOS) assert.ok(existsSync(`${PUBLIC}/img/photos/${id}.webp`), id);
  assert.equal(sampleResult({ text: 'hello there', country: 'IN' }).offers.length, 0);
});

test('opens in the currency of the visitor', () => {
  assert.equal(countryOfTimeZone('Asia/Calcutta'), 'IN');
  assert.equal(countryOfTimeZone('Europe/Berlin'), 'DE');
  assert.equal(countryOfTimeZone('Australia/Perth'), 'AU');
  assert.equal(countryOfTimeZone('Antarctica/Troll'), 'US');
  assert.equal(countryOfTimeZone(undefined), 'US');
});
