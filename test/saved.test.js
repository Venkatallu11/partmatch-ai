import assert from 'node:assert/strict';
import { beforeEach, test } from 'node:test';
import { one, query } from '../server/db.js';
import { clearData, mockNetwork, RATES, signedIn, visitor, withEnv } from './helpers.js';

beforeEach(clearData);

const LIVE = {
  SERPER_API_KEY: 'k',
  DAILY_API_CALL_LIMIT: '1000',
  CRON_SECRET: 'cron-secret',
  RESEND_API_KEY: 'r',
  EMAIL_FROM: 'hello@partmatch.test',
};
const CRON = { authorization: 'Bearer cron-secret' };

/** A shop whose price can change, plus captured email. */
function shop(price) {
  const state = { price, mail: [] };
  mockNetwork([
    RATES,
    [
      'https://google.serper.dev',
      ({ body }) => ({
        shopping:
          JSON.parse(body).gl === 'us'
            ? [{ title: 'Donaldson P553000 filter', price: state.price, source: 'Shop', link: 'https://shop.example/1' }]
            : [],
      }),
    ],
    [
      'https://api.resend.com',
      ({ body }) => {
        state.mail.push(JSON.parse(body));
        return {};
      },
    ],
  ]);
  return state;
}

const makeDue = async () => {
  await query("update saved_parts set last_checked_at = now() - interval '8 days'");
  await query('delete from cache');
};

test('saves a part with its price and shows the history', async () => {
  withEnv(LIVE);
  shop('$50.00');
  const browser = await signedIn({ plan: 'pro' });
  assert.equal((await browser.post('/saved', { query: 'Donaldson P553000' })).status, 201);
  assert.equal((await browser.post('/saved', { query: 'Donaldson P553000' })).status, 200); // already saved
  const { parts } = (await browser.get('/saved')).body;
  assert.equal(parts.length, 1);
  assert.equal(parts[0].offer.title, 'Donaldson P553000 filter');
  assert.equal(parts[0].history.length, 1);
});

test('emails watchers when the price drops, and only then', async () => {
  withEnv(LIVE);
  const state = shop('$50.00');
  const browser = await signedIn({ plan: 'pro' });
  await browser.post('/saved', { query: 'Donaldson P553000' });
  const { id } = await one('select id from saved_parts');
  assert.equal((await browser.patch(`/saved/${id}`, { watch: true })).status, 200);
  state.mail.length = 0;

  const run = async () => (await visitor().get('/cron/price-watch', CRON)).body;
  assert.deepEqual(await run(), { due: 0, checked: 0, alerts: 0, failed: 0 }); // checked moments ago

  await makeDue();
  state.price = '$49.50'; // too small to bother anyone with
  assert.deepEqual(await run(), { due: 1, checked: 1, alerts: 0, failed: 0 });

  await makeDue();
  state.price = '$30.00';
  assert.deepEqual(await run(), { due: 1, checked: 1, alerts: 1, failed: 0 });
  assert.equal(state.mail.length, 1);
  assert.deepEqual(state.mail[0].to, [browser.email]);
  assert.match(state.mail[0].subject, /P553000/);
  assert.equal((await browser.get('/saved')).body.parts[0].history.length, 3);
});

test('price watch needs a paid plan, and pauses after a downgrade', async () => {
  withEnv(LIVE);
  shop('$50.00');
  const browser = await signedIn();
  await browser.post('/saved', { query: 'Donaldson P553000' });
  const { id } = await one('select id from saved_parts');
  assert.equal((await browser.patch(`/saved/${id}`, { watch: true })).status, 402);

  await query("update users set plan = 'pro'");
  assert.equal((await browser.patch(`/saved/${id}`, { watch: true })).status, 200);
  await query("update users set plan = 'free'");
  await makeDue();
  assert.equal((await visitor().get('/cron/price-watch', CRON)).body.due, 0);
});

test('the daily job cannot be started by strangers', async () => {
  assert.equal((await visitor().get('/cron/price-watch')).status, 401);
  assert.equal((await visitor().get('/cron/price-watch', { authorization: 'Bearer ' })).status, 401);
  withEnv(LIVE);
  assert.equal((await visitor().get('/cron/price-watch', { authorization: 'Bearer wrong' })).status, 401);
});

test("nobody can touch someone else's saved parts", async () => {
  withEnv({ DEMO_MODE: '1' });
  mockNetwork([RATES]);
  const owner = await signedIn();
  await owner.post('/saved', { query: 'SKF 6205' });
  const { id } = await one('select id from saved_parts');
  const other = await signedIn();
  assert.equal((await other.delete(`/saved/${id}`)).status, 404);
  assert.equal((await other.patch(`/saved/${id}`, { watch: false })).status, 404);
  assert.equal((await other.get('/saved')).body.parts.length, 0);
});
