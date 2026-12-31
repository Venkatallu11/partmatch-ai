import assert from 'node:assert/strict';
import { beforeEach, test } from 'node:test';
import { query } from '../server/db.js';
import { clearData, mockNetwork, RATES, signedIn, visitor, withEnv } from './helpers.js';

beforeEach(clearData);

const shoppingResult = (title, price, extra = {}) => ({
  title,
  price,
  source: 'Shop',
  link: `https://shop.example/${encodeURIComponent(title + price)}`,
  ...extra,
});

/** Answers Google Shopping requests from a table keyed by market. */
const google = (byMarket) => [
  'https://google.serper.dev/shopping',
  ({ body }) => {
    const { gl, q } = JSON.parse(body);
    return { shopping: byMarket[gl]?.(q) ?? [] };
  },
];

test('ranks by cost to the buyer across currencies, not by the number on the price tag', async () => {
  withEnv({ SERPER_API_KEY: 'test-key' });
  mockNetwork([
    RATES,
    google({
      // 1,600 rupees is $20. It must beat $30, although 1600 is the bigger number.
      in: () => [shoppingResult('SKF 6205-2RS bearing', '₹1,600.00')],
      us: () => [shoppingResult('SKF 6205-2RS bearing', '$30.00')],
    }),
  ]);
  const { status, body } = await visitor({ country: 'IN' }).post('/search', { query: 'SKF 6205-2RS bearing' });
  assert.equal(status, 200);
  assert.equal(body.country, 'IN');
  assert.equal(body.best.shipsFrom, 'IN');
  assert.equal(body.best.landed.goods, 20);
  assert.equal(body.currency.code, 'INR');
  assert.equal(body.currency.perUsd, 80);
});

test('picks the cheapest seller for the quantity, not for one unit', async () => {
  withEnv({ SERPER_API_KEY: 'test-key' });
  mockNetwork([
    RATES,
    google({
      gb: () => [shoppingResult('SKF 6205-2RS bearing', '£20.00')], // $40 each, sent from home
      in: () => [shoppingResult('SKF 6205-2RS bearing', '₹1,600.00')], // $20 each, plus freight and customs
    }),
  ]);
  const buyer = visitor({ country: 'GB' });
  const one = (await buyer.post('/search', { query: 'SKF 6205-2RS bearing' })).body;
  assert.equal(one.quantity, 1);
  assert.equal(one.best.shipsFrom, 'GB');

  const fifty = (await buyer.post('/search', { query: 'SKF 6205-2RS bearing', quantity: 50 })).body;
  assert.equal(fifty.cached, true); // the offers are the same, only the sums change
  assert.equal(fifty.best.shipsFrom, 'IN');
  assert.equal(fifty.best.landed.goods, 1000);
  assert.equal(fifty.best.landed.shipping, one.offers.find(({ shipsFrom }) => shipsFrom === 'IN').landed.shipping);

  for (const quantity of [0, -1, 1.5, 'ten', 1e9]) {
    assert.equal((await buyer.post('/search', { query: 'seal', quantity })).status, 400);
  }
});

test('explains a low price tag that costs more at the door', async () => {
  withEnv({ SERPER_API_KEY: 'test-key' });
  const offers = (china, home) => [
    RATES,
    google({
      cn: () => [shoppingResult('SKF 6205-2RS bearing', china)],
      us: () => [shoppingResult('SKF 6205-2RS bearing', home)],
    }),
  ];
  mockNetwork(offers('¥140.00', '$30.00')); // 140 yuan is $20
  const { best, priceTag } = (await visitor().post('/search', { query: 'SKF 6205-2RS bearing' })).body;
  assert.equal(best.shipsFrom, 'US');
  assert.equal(priceTag.offer.shipsFrom, 'CN');
  assert.equal(priceTag.extraUsd, Math.round((priceTag.offer.landed.total - best.landed.total) * 100) / 100);
  assert.ok(priceTag.extraUsd > 0);

  // Nothing to explain when the lowest price tag also wins at the door.
  await clearData();
  mockNetwork(offers('¥350.00', '$30.00'));
  const plain = (await visitor().post('/search', { query: 'SKF 6205-2RS bearing' })).body;
  assert.equal(plain.best.shipsFrom, 'US');
  assert.equal(plain.priceTag, null);
});

test('reports a saving only between two real offers', async () => {
  withEnv({ SERPER_API_KEY: 'test-key' });
  const offers = [shoppingResult('Donaldson P553000 filter', '$50.00')];
  mockNetwork([RATES, google({ us: (q) => (q.includes('replacement') ? [] : offers) })]);
  const without = await visitor().post('/search', { query: 'Donaldson P553000' });
  assert.equal(without.body.saving, null);

  await clearData();
  mockNetwork([
    RATES,
    google({ us: (q) => (q.includes('replacement') ? [shoppingResult('Replaces Donaldson P553000', '$20.00')] : offers) }),
  ]);
  const withAlternative = await visitor().post('/search', { query: 'Donaldson P553000' });
  assert.equal(withAlternative.body.best.title, 'Donaldson P553000 filter');
  assert.equal(withAlternative.body.alternative.title, 'Replaces Donaldson P553000');
  // $30 cheaper before 8% sales tax
  assert.equal(withAlternative.body.saving.usd, 32.4);
});

test('answers a repeated search from the cache, free of charge', async () => {
  withEnv({ SERPER_API_KEY: 'test-key' });
  const calls = mockNetwork([RATES, google({ us: () => [shoppingResult('hydraulic seal kit', '$5.00')] })]);
  const browser = visitor();
  const first = await browser.post('/search', { query: 'hydraulic seal kit' });
  const upstream = calls.to('https://google.serper.dev').length;
  assert.equal(first.body.cached, false);
  assert.equal(upstream, 8);

  const second = await browser.post('/search', { query: 'Hydraulic  Seal Kit' });
  assert.equal(second.body.cached, true);
  assert.equal(calls.to('https://google.serper.dev').length, upstream);
  assert.equal((await browser.get('/me')).body.searches.used, 1);
});

test('limits visitors per day, then asks them to sign up', async () => {
  withEnv({ SERPER_API_KEY: 'test-key' });
  mockNetwork([RATES, google({ us: () => [shoppingResult('valve', '$5.00')] })]);
  const browser = visitor();
  for (let i = 0; i < 5; i++) assert.equal((await browser.post('/search', { query: `ball valve ${i}` })).status, 200);
  const blocked = await browser.post('/search', { query: 'one more valve' });
  assert.equal(blocked.status, 402);
  assert.equal(blocked.body.error.code, 'search_limit');
  assert.equal(blocked.body.error.signedIn, false);
  // Another visitor is not affected, and neither is someone who signs up.
  assert.equal((await visitor({ ip: '203.0.113.99' }).post('/search', { query: 'one more valve' })).status, 200);
});

test('parallel searches cannot slip past the limit', async () => {
  withEnv({ SERPER_API_KEY: 'test-key' });
  mockNetwork([RATES, google({ us: () => [shoppingResult('valve', '$5.00')] })]);
  const browser = visitor();
  const results = await Promise.all(Array.from({ length: 12 }, (_, i) => browser.post('/search', { query: `gate valve ${i}` })));
  assert.equal(results.filter(({ status }) => status === 200).length, 5);
});

test('an outage is reported as one, and does not use up a search', async () => {
  withEnv({ SERPER_API_KEY: 'test-key' });
  mockNetwork([RATES, ['https://google.serper.dev', () => new Response('Not enough credits', { status: 400 })]]);
  const browser = visitor();
  const { status, body } = await browser.post('/search', { query: 'gear pump' });
  assert.equal(status, 502);
  assert.equal(body.error.code, 'search_down');
  assert.equal((await browser.get('/me')).body.searches.used, 0);
});

test('one failing market does not sink the rest, and is named', async () => {
  withEnv({ SERPER_API_KEY: 'test-key' });
  mockNetwork([
    RATES,
    [
      'https://google.serper.dev',
      ({ body }) => {
        const { gl } = JSON.parse(body);
        if (gl === 'de') return new Response('error', { status: 500 });
        return { shopping: gl === 'us' ? [shoppingResult('gear pump', '$90.00')] : [] };
      },
    ],
  ]);
  const { status, body } = await visitor().post('/search', { query: 'gear pump' });
  assert.equal(status, 200);
  assert.equal(body.offers.length, 1);
  assert.deepEqual(body.markets.DE, { offers: 0, failed: true });
  assert.deepEqual(body.markets.US, { offers: 1, failed: false });
});

test('a daily ceiling protects the API bill, with a reserve for paying customers', async () => {
  withEnv({ SERPER_API_KEY: 'test-key', DAILY_API_CALL_LIMIT: '10' });
  const calls = mockNetwork([RATES, google({ us: () => [shoppingResult('coupling', '$5.00')] })]);
  const free = visitor();
  assert.equal((await free.post('/search', { query: 'shaft coupling a' })).status, 200);
  const blocked = await free.post('/search', { query: 'shaft coupling b' });
  assert.equal(blocked.status, 503);
  assert.equal(calls.to('https://google.serper.dev').length, 8);
  assert.equal((await free.get('/me')).body.searches.used, 1);

  const paying = await signedIn({ plan: 'pro' });
  assert.equal((await paying.post('/search', { query: 'shaft coupling b' })).status, 200);
});

test('drops links that are not web addresses', async () => {
  withEnv({ SERPER_API_KEY: 'test-key' });
  mockNetwork([
    RATES,
    google({
      us: () => [
        shoppingResult('relay', '$5.00', { link: 'javascript:alert(1)' }),
        shoppingResult('relay', '$6.00', { imageUrl: 'data:text/html,x' }),
      ],
    }),
  ]);
  const { body } = await visitor().post('/search', { query: 'relay' });
  assert.equal(body.offers.length, 1);
  assert.equal(body.offers[0].image, null);
});

test('reads eBay listings without keeping seller names', async () => {
  withEnv({ EBAY_CLIENT_ID: 'id', EBAY_CLIENT_SECRET: 'secret', EBAY_CAMPAIGN_ID: '5338000000' });
  const calls = mockNetwork([
    RATES,
    ['https://api.ebay.com/identity', () => ({ access_token: 'token', expires_in: 7200 })],
    [
      'https://api.ebay.com/buy/browse',
      () => ({
        itemSummaries: [
          {
            title: 'NSK 6205 bearing',
            price: { value: '8.00', currency: 'GBP' },
            itemWebUrl: 'https://www.ebay.co.uk/itm/1',
            itemAffiliateWebUrl: 'https://www.ebay.co.uk/itm/1?campid=5338000000',
            seller: { username: 'private_person_77', feedbackPercentage: '99.1', feedbackScore: 1200 },
            itemLocation: { country: 'GB' },
            shippingOptions: [{ shippingCost: { value: '2.00', currency: 'GBP' } }],
            condition: 'New',
          },
          {
            title: 'NSK 6205 bearing used',
            price: { value: '1.00', currency: 'GBP' },
            itemWebUrl: 'https://www.ebay.co.uk/itm/2',
            itemLocation: { country: 'GB' },
            condition: 'Used',
          },
        ],
      }),
    ],
  ]);
  const { body } = await visitor({ country: 'GB' }).post('/search', { query: 'NSK 6205 bearing' });
  const search = calls.to('https://api.ebay.com/buy')[0];
  assert.equal(search.headers.get('x-ebay-c-marketplace-id'), 'EBAY_GB');
  assert.match(decodeURIComponent(search.url), /deliveryCountry:GB/);

  // The used item is cheaper but must not be the headline price.
  assert.equal(body.best.condition, 'New');
  assert.equal(body.best.landed.total, 20); // (£8 + £2) at 0.5 to the dollar
  assert.equal(body.best.landed.shippingQuoted, true);
  assert.match(body.best.link, /campid/);
  assert.equal(body.best.seller, 'eBay seller, 99.1% positive');
  const stored = JSON.stringify(await query('select value from cache'));
  assert.ok(!stored.includes('private_person_77'));
});

test('says when exchange rates are approximate', async () => {
  withEnv({ SERPER_API_KEY: 'test-key' });
  mockNetwork([
    ['https://open.er-api.com', () => new Response('down', { status: 503 })],
    google({ us: () => [shoppingResult('gasket', '$5.00')] }),
  ]);
  const { status, body } = await visitor().post('/search', { query: 'gasket' });
  assert.equal(status, 200);
  assert.equal(body.currency.asOf, null);
});

test('does not pretend to search when no provider is set up', async () => {
  const { status, body } = await visitor().post('/search', { query: 'gasket' });
  assert.equal(status, 503);
  assert.equal(body.error.code, 'search_not_configured');
});

test('rejects bad input with a readable message', async () => {
  withEnv({ DEMO_MODE: '1' });
  const browser = visitor();
  for (const [body, status] of [
    [{ query: '' }, 400],
    [{ query: 'x'.repeat(201) }, 400],
    [{ query: ['a'] }, 400],
    [{ query: 'seal', country: 'ZZ' }, 400],
    [{ query: 'seal', country: '__proto__' }, 400],
    ['not json', 400],
    ['[1]', 400],
  ]) {
    const response = await browser.post('/search', body);
    assert.equal(response.status, status, JSON.stringify(body));
    assert.ok(response.body.error.message.length > 5);
  }
});
