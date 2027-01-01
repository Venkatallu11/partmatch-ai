import assert from 'node:assert/strict';
import { beforeEach, test } from 'node:test';
import { useDriver } from '../server/db.js';
import { analysePart } from '../public/js/shared/parts.js';
import { rankOffers } from '../public/js/shared/rank.js';
import { mockNetwork, RATES, visitor, withEnv } from './helpers.js';

// The public search, as it runs on a site without a database.
beforeEach(() => {
  useDriver(null);
  withEnv({ DATABASE_URL: '', POSTGRES_URL: '', EBAY_CLIENT_ID: 'id', EBAY_CLIENT_SECRET: 'secret', SERPER_API_KEY: 'not-to-be-used' });
});

const DAY = 86_400_000;
const inDays = (days) => new Date(Date.now() + days * DAY - 3_600_000).toISOString();

let listings = 0;
const listing = (title, usd, { shipping = 0, from = 'US', ...more } = {}) => ({
  title,
  price: { value: String(usd), currency: 'USD' },
  itemWebUrl: `https://www.ebay.com/itm/${++listings}`,
  itemLocation: { country: from },
  seller: { username: 'somebody', feedbackPercentage: '99.5' },
  conditionId: '1000',
  condition: 'New',
  shippingOptions: shipping === null ? undefined : [{ shippingCost: { value: String(shipping), currency: 'USD' }, minEstimatedDeliveryDate: inDays(8), maxEstimatedDeliveryDate: inDays(15) }],
  ...more,
});

/** Answers eBay searches with a function of the words and the filter. */
const ebay = (find) => [
  ['https://api.ebay.com/identity', () => ({ access_token: 'token', expires_in: 7200 })],
  [
    'https://api.ebay.com/buy/browse',
    ({ url }) => {
      const params = new URL(url).searchParams;
      const found = find(params.get('q'), params.get('filter'));
      return found instanceof Response ? found : { itemSummaries: found };
    },
  ],
];

const search = async (query, { to = 'IN', quantity = 1, ...who } = {}) => {
  const { status, headers, body } = await visitor(who).get(`/offers?${new URLSearchParams({ q: query, to })}`);
  if (status !== 200) return { status, headers, error: body.error };
  return { status, headers, body, ...rankOffers(body.offers, { text: query, part: analysePart(query), country: to, quantity, rates: body.rates }) };
};

test('searches eBay without an account or a database, and never a paid service', async () => {
  const calls = mockNetwork([RATES, ...ebay(() => [listing('SKF 6205-2RS bearing', 10)])]);
  const { status, headers, body, best } = await search('SKF 6205-2RS');
  assert.equal(status, 200);
  assert.equal(best.title, 'SKF 6205-2RS bearing');
  assert.equal(best.seller, 'eBay seller, 99.5% positive');
  assert.ok(!JSON.stringify(body).includes('somebody'));
  assert.ok(Date.parse(body.asOf) > 0);
  assert.equal(calls.to('https://google.serper.dev').length, 0);

  // Everyone in a country gets the same answer, so it may be kept and handed out again.
  assert.match(headers.get('cache-control'), /^public, max-age=600, s-maxage=10800/);
  assert.equal(headers.get('set-cookie'), null);
});

test('uses the delivery price and dates a seller states for the buyer\'s country', async () => {
  const calls = mockNetwork([RATES, ...ebay(() => [listing('Siemens 3RT2026-1BB40 contactor', 70, { shipping: 12, from: 'CN' })])]);
  const { best } = await search('Siemens 3RT2026-1BB40', { quantity: 3 });
  assert.match(calls.to('https://api.ebay.com/buy')[0].url, /deliveryCountry%3AIN/);
  assert.equal(best.landed.shippingQuoted, true);
  assert.equal(best.landed.shipping, 36); // stated per item
  assert.equal(best.landed.shippingTimes, 3);
  assert.deepEqual(best.days, { min: 8, max: 15 });
  assert.equal(best.daysStated, true);

  // Another buyer's delivery price says nothing about this one.
  const abroad = rankOffers((await search('Siemens 3RT2026-1BB40')).body.offers, {
    text: 'Siemens 3RT2026-1BB40', part: analysePart('Siemens 3RT2026-1BB40'), country: 'DE', rates: { EUR: 0.8 },
  });
  assert.equal(abroad.best.landed.shippingQuoted, false);
});

test('asks again without the delivery country where a site does not know it', async () => {
  mockNetwork([
    RATES,
    ...ebay((_, filter) => (filter.includes('deliveryCountry') ? new Response('bad filter', { status: 400 }) : [listing('SKF 6205-2RS', 10, { shipping: 4 })])),
  ]);
  const { best } = await search('SKF 6205-2RS');
  assert.equal(best.landed.shippingQuoted, false); // $4 is the price within the US
  assert.equal(best.daysStated, false);
});

test('leaves out sellers who do not deliver there, and broken goods', async () => {
  mockNetwork([
    RATES,
    ...ebay(() => [
      listing('Makita HR2630 rotary hammer', 90, { shipping: 999999 }),
      listing('Makita HR2630 rotary hammer', 40, { conditionId: '7000', condition: 'Für Ersatzteile' }),
      listing('Makita HR2630 rotary hammer', 150, { shipping: 30 }),
    ]),
  ]);
  const { offers } = await search('Makita HR2630');
  assert.deepEqual(offers.map(({ price }) => price.amount), [150]);
});

test('links to a listing by the same address whatever the search was', async () => {
  mockNetwork([
    RATES,
    ...ebay(() => [
      listing('SKF 6205-2RS', 5, { itemWebUrl: 'https://www.ebay.com/itm/388126363875?_skw=skf+6205&hash=item5a5e:g:T~E&amdata=enc%3AAQ' }),
      listing('SKF 6205-2RS C3', 6, { itemWebUrl: 'https://www.ebay.com/itm/388126363876?_skw=skf+6205&var=657' }),
    ]),
  ]);
  const { offers } = await search('SKF 6205-2RS');
  assert.deepEqual(offers.map(({ link }) => link), ['https://www.ebay.com/itm/388126363875', 'https://www.ebay.com/itm/388126363876?var=657']);
});

test('reads the condition by its number, because its name depends on the site', async () => {
  mockNetwork([
    RATES,
    ...ebay(() => [
      listing('SKF 6205-2RS', 3, { conditionId: '3000', condition: 'Gebraucht' }),
      listing('SKF 6205-2RS', 4, { conditionId: '1500', condition: 'Neu: Sonstige' }),
      listing('SKF 6205-2RS', 5, { conditionId: '2500', condition: 'Vom Verkäufer generalüberholt' }),
      listing('SKF 6205-2RS', 9, { conditionId: '1000', condition: 'Neu' }),
    ]),
  ]);
  const { offers, best } = await search('SKF 6205-2RS', { to: 'DE' });
  assert.deepEqual(offers.map(({ condition }) => condition), ['Used', 'New, open box', 'Refurbished', 'New']);
  assert.equal(best.condition, 'New'); // dearer, but the one to compare with
});

test('offers a used one as the headline only when nothing new is for sale', async () => {
  mockNetwork([RATES, ...ebay(() => [listing('Leica TCR303 Total Station', 600, { conditionId: '3000', shipping: 90 }), listing('Data cable for Leica total station', 12)])]);
  const { best, offers } = await search('Leica total station');
  assert.equal(best.condition, 'Used');
  assert.deepEqual(offers.map(({ match }) => match), ['check', 'other']);
});

test('compares packs by what the quantity needs', async () => {
  mockNetwork([
    RATES,
    ...ebay(() => [listing('Hilti wedge anchor M12x100 BOX OF 25', 50, { shipping: 20 }), listing('Wedge anchor M12x100 zinc', 4, { shipping: 3 })]),
  ]);
  const few = await search('wedge anchor M12x100', { quantity: 2 });
  assert.equal(few.best.pack, 1);
  assert.equal(few.best.landed.goods, 8);

  const many = await search('wedge anchor M12x100', { quantity: 30 });
  assert.equal(many.best.pack, 25);
  assert.equal(many.best.packs, 2);
  assert.equal(many.best.landed.goods, 100);
  assert.equal(many.best.landed.shipping, 40);
});

test('puts offers that leave something open after the clear ones', async () => {
  mockNetwork([
    RATES,
    ...ebay(() => [
      listing('Wedge anchor M6-M20 zinc', 2, { itemGroupType: 'SELLER_DEFINED_VARIATIONS' }),
      listing('Wedge anchor M12x85', 3),
      listing('Wedge anchor M12x100', 9),
    ]),
  ]);
  const { offers, best } = await search('wedge anchor M12x100');
  assert.equal(best.title, 'Wedge anchor M12x100');
  const found = Object.fromEntries(offers.map(({ title, doubts }) => [title, doubts]));
  assert.deepEqual(found['Wedge anchor M12x85'], { missing: ['100'] });
  assert.equal(found['Wedge anchor M6-M20 zinc'].versions, true);
});

test('does not let one absurdly cheap listing set the price', async () => {
  const prices = [90, 95, 100, 105, 110];
  mockNetwork([RATES, ...ebay(() => [listing('Siemens 3RT2026-1BB40 sticker', 2), ...prices.map((usd) => listing(`Siemens 3RT2026-1BB40 contactor ${usd}`, usd))])]);
  const { best, offers } = await search('Siemens 3RT2026-1BB40');
  assert.equal(best.price.amount, 90);
  assert.equal(offers.at(-1).doubts.cheap, true);
});

test('warns about tools for another mains voltage', async () => {
  mockNetwork([RATES, ...ebay(() => [listing('Angle grinder 750W 120V', 30), listing('Angle grinder 750W 230V', 40), listing('Angle grinder cordless 18V', 60)])]);
  const { best, offers } = await search('angle grinder 750W');
  assert.equal(best.title, 'Angle grinder 750W 230V');
  assert.equal(offers.find(({ title }) => title.includes('120V')).doubts.mains, 120);
  const home = await search('angle grinder 750W', { to: 'US' });
  assert.equal(home.best.title, 'Angle grinder 750W 120V');
});

test('looks for the number alone when few sellers also name the maker', async () => {
  const calls = mockNetwork([RATES, ...ebay((words) => (words.includes('JCB') ? [listing('332/Y8994 GENUINE JCB SEAL KIT', 30)] : [listing('Seal kit 332/Y8994', 20)]))]);
  const { offers } = await search('JCB 332/Y8994');
  assert.deepEqual(calls.to('https://api.ebay.com/buy').map(({ url }) => new URL(url).searchParams.get('q')), ['JCB 332/Y8994', '332/Y8994']);
  assert.equal(offers.length, 2);
});

test('sends eBay words, not commands, and no more than it takes', async () => {
  const calls = mockNetwork([RATES, ...ebay(() => [])]);
  await search('1/2" ball valve (brass, steel) * ' + 'flanged '.repeat(20));
  const sent = new URL(calls.to('https://api.ebay.com/buy')[0].url).searchParams.get('q');
  assert.ok(sent.startsWith('1/2 ball valve brass, steel flanged'));
  assert.ok(sent.length <= 100 && sent.endsWith('flanged'));
});

test('keeps what a browser needs out of hundreds of listings', async () => {
  const many = [
    ...Array.from({ length: 190 }, (_, index) => listing(`SKF 6205-2RS bearing no ${index}`, 10 + index)),
    listing('SKF 6205-2RS (Pack of 100)', 300),
    ...Array.from({ length: 30 }, (_, index) => listing(`Garden hose ${index}`, 5)),
  ];
  mockNetwork([RATES, ...ebay(() => many)]);
  const { body, best } = await search('SKF 6205-2RS', { quantity: 100 });
  assert.ok(body.offers.length < 100, `${body.offers.length} offers`);
  assert.equal(body.found, many.length);
  assert.equal(best.pack, 100); // useless for one, the best for a hundred
});

test('an outage is reported as one and not kept', async () => {
  mockNetwork([RATES, ...ebay(() => new Response('down', { status: 500 }))]);
  const { status, error, headers } = await search('SKF 6205-2RS');
  assert.equal(status, 502);
  assert.equal(error.code, 'search_down');
  assert.equal(headers.get('cache-control'), 'no-store');
});

test('keeps an empty answer only briefly', async () => {
  mockNetwork([RATES, ...ebay(() => [])]);
  assert.match((await search('zzqq 99881')).headers.get('cache-control'), /s-maxage=600\b/);
});

test('asks for a country, because the kept answer belongs to one', async () => {
  const calls = mockNetwork([RATES, ...ebay(() => [])]);
  const browser = visitor({ country: 'IN' });
  for (const path of ['/offers?q=SKF+6205', '/offers?q=SKF+6205&to=ZZ', '/offers?q=S&to=IN', '/offers?to=IN']) {
    const { status, body, headers } = await browser.get(path);
    assert.equal(status, 400, path);
    assert.ok(body.error.message.length > 5);
    assert.equal(headers.get('cache-control'), 'no-store');
  }
  assert.equal(calls.length, 0);
});

test('one visitor cannot use up the searches of everyone', async () => {
  mockNetwork([RATES, ...ebay(() => [])]);
  const statuses = [];
  for (let index = 0; index < 152; index++) statuses.push((await search(`relay ${index}`, { ip: '192.0.2.50' })).status);
  assert.deepEqual([statuses[149], statuses.at(-1)], [200, 429]);
  assert.equal((await search('relay', { ip: '192.0.2.51' })).status, 200);
});

test('says so when there are no eBay keys', async () => {
  withEnv({ EBAY_CLIENT_ID: '' });
  const { status, error } = await search('SKF 6205-2RS');
  assert.equal(status, 503);
  assert.equal(error.code, 'search_not_configured');
});
