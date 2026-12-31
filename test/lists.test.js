import assert from 'node:assert/strict';
import { beforeEach, test } from 'node:test';
import { one, query } from '../server/db.js';
import { csvCell } from '../public/js/shared/csv.js';
import { clearData, mockNetwork, RATES, signedIn, visitor, withEnv } from './helpers.js';

beforeEach(clearData);

const lines = (count) => Array.from({ length: count }, (_, i) => ({ part: `SKF 62${10 + i} bearing`, quantity: i + 1 }));

async function priceAll(browser, id) {
  for (let round = 0; round < 20; round++) {
    const { status, body } = await browser.post(`/lists/${id}/price`);
    if (status !== 200 || body.remaining === 0) return { status, body };
  }
  throw new Error('pricing never finished');
}

test('prices a parts list line by line and exports it', async () => {
  withEnv({ DEMO_MODE: '1' });
  mockNetwork([RATES]);
  const browser = await signedIn({ plan: 'pro', country: 'GB' });
  const created = await browser.post('/lists', { name: 'Conveyor 3', lines: lines(7) });
  assert.equal(created.status, 201);
  const { id } = created.body;
  assert.equal((await priceAll(browser, id)).body.remaining, 0);

  const list = (await browser.get(`/lists/${id}`)).body;
  assert.equal(list.country, 'GB');
  assert.deepEqual(list.lines.map((line) => line.quantity), [1, 2, 3, 4, 5, 6, 7]);
  for (const line of list.lines) {
    assert.equal(line.result.best.match, 'exact');
    assert.equal(line.result.alternative.match, 'alternative');
  }
  assert.equal((await browser.get('/me')).body.searches.used, 7);
  assert.deepEqual((await browser.get('/lists')).body.lists.map(({ name, lines, priced }) => ({ name, lines, priced })), [
    { name: 'Conveyor 3', lines: 7, priced: 7 },
  ]);

  const csv = await browser.get(`/lists/${id}/export`);
  assert.match(csv.headers.get('content-disposition'), /Conveyor-3\.csv/);
  assert.equal(csv.body.trim().split('\r\n').length, 8);
});

test('keeps descriptions, and uses the maker they name to search', async () => {
  withEnv({ DEMO_MODE: '1' });
  mockNetwork([RATES]);
  const browser = await signedIn({ plan: 'pro' });
  const { id } = (
    await browser.post('/lists', {
      lines: [
        { part: '6205-2RS', description: 'SKF bearing' },
        { part: '6205-2RS', description: 'Bearing for CAT 320 loader' },
        { part: 'NTN 6205LLU', description: 'was SKF 6205' },
        { part: 'P553000' },
      ],
    })
  ).body;
  await priceAll(browser, id);
  const { lines } = (await browser.get(`/lists/${id}`)).body;
  assert.deepEqual(lines.map(({ query }) => query), ['SKF 6205-2RS', '6205-2RS', 'NTN 6205LLU', 'P553000']);
  assert.deepEqual(lines.map(({ description }) => description), ['SKF bearing', 'Bearing for CAT 320 loader', 'was SKF 6205', null]);
  assert.match((await browser.get(`/lists/${id}/export`)).body, /\r\n1,6205-2RS,SKF bearing,1,/);
});

test('stops when searches run out, and keeps what was priced', async () => {
  withEnv({ DEMO_MODE: '1' });
  mockNetwork([RATES]);
  const browser = await signedIn();
  await browser.post('/lists', { lines: lines(5) });
  const { id } = await one('select id from parts_lists');
  await query("update usage_counters set count = 29 where key like 'search:user:%'");
  await query(
    `insert into usage_counters (key, period, count)
     select 'search:user:' || id, to_char(now() at time zone 'utc', 'YYYY-MM'), 28 from users`,
  );
  const { status, body } = await priceAll(browser, id);
  assert.equal(status, 402);
  assert.equal(body.error.code, 'search_limit');
  assert.equal((await browser.get(`/lists/${id}`)).body.lines.filter((line) => line.result).length, 2);
});

test('enforces plan limits on the server', async () => {
  withEnv({ DEMO_MODE: '1' });
  const free = await signedIn();
  const tooLong = await free.post('/lists', { lines: lines(6) });
  assert.equal(tooLong.status, 402);
  assert.equal(tooLong.body.error.code, 'plan_limit');
  assert.equal((await free.post('/lists', { lines: lines(5) })).status, 201);
  assert.equal((await free.post('/lists', { lines: lines(1) })).status, 402);
  const { id } = await one('select id from parts_lists');
  assert.equal((await free.get(`/lists/${id}/export`)).status, 402);
});

test("nobody can see or change someone else's list", async () => {
  const owner = await signedIn();
  const { id } = (await owner.post('/lists', { lines: lines(1) })).body;
  const other = await signedIn();
  assert.equal((await other.get(`/lists/${id}`)).status, 404);
  assert.equal((await other.delete(`/lists/${id}`)).status, 404);
  assert.equal((await other.post(`/lists/${id}/price`)).status, 404);
  withEnv({ DEMO_MODE: '1' }); // opens quote requests
  assert.equal((await other.post('/leads', { name: 'A', email: 'a@example.test', part: 'x1', urgency: 'standard', listId: id })).status, 404);
  assert.equal((await visitor().get(`/lists/${id}`)).status, 401);
  assert.equal((await owner.get('/lists/not-an-id')).status, 404);
  assert.equal((await owner.delete(`/lists/${id}`)).status, 200);
});

test('checks every line', async () => {
  const browser = await signedIn({ plan: 'pro' });
  for (const bad of [[], 'x', [null], [{ part: '' }], [{ part: 'seal', quantity: 0 }], [{ part: 'seal', quantity: 1.5 }], [{ part: 'seal', quantity: 'many' }]]) {
    assert.equal((await browser.post('/lists', { lines: bad })).status, 400, JSON.stringify(bad));
  }
});

test('CSV cells cannot run as spreadsheet formulas', () => {
  assert.equal(csvCell('=HYPERLINK("http://x")'), `"'=HYPERLINK(""http://x"")"`);
  assert.equal(csvCell('+44 20 7946 0000'), "'+44 20 7946 0000");
  assert.equal(csvCell('@SUM(A1)'), "'@SUM(A1)");
  assert.equal(csvCell(-5.5), '-5.5');
  assert.equal(csvCell('a,b'), '"a,b"');
  assert.equal(csvCell(null), '');
});
