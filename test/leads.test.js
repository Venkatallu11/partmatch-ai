import assert from 'node:assert/strict';
import { beforeEach, test } from 'node:test';
import { one } from '../server/db.js';
import { clearData, mockNetwork, signedIn, visitor, withEnv } from './helpers.js';

const OWNER = { ADMIN_EMAILS: 'owner@example.test', RESEND_API_KEY: 'r', EMAIL_FROM: 'hello@partmatch.test' };

beforeEach(async () => {
  await clearData();
  withEnv(OWNER);
  mockNetwork([['https://api.resend.com', () => ({})]]);
});

const REQUEST = {
  name: 'Maria <b>Silva</b>',
  email: 'maria@example.test',
  company: 'Mina Norte',
  part: 'JCB 332/C4803 seal kit',
  quantity: '4',
  urgency: 'emergency',
  notes: 'Line one\nLine two',
  country: 'BR',
};
const admin = () => signedIn({ email: 'owner@example.test', verified: true });

test('stores a quote request, emails the owner and shows it in admin', async () => {
  const calls = mockNetwork([['https://api.resend.com', () => ({})]]);
  const { status, body } = await visitor().post('/leads', REQUEST);
  assert.equal(status, 201);
  assert.match(body.ref, /^PM-[2-9A-Z]{8}$/);

  const mail = JSON.parse(calls.at(-1).body);
  assert.deepEqual(mail.to, ['owner@example.test']);
  assert.equal(mail.reply_to, 'maria@example.test');
  assert.match(mail.subject, /MACHINE DOWN/);
  assert.ok(!mail.html.includes('<b>Silva'), 'customer text must be escaped');

  const { leads } = (await (await admin()).get('/admin/leads')).body;
  assert.equal(leads.length, 1);
  assert.equal(leads[0].ref, body.ref);
  assert.equal(leads[0].notes, 'Line one\nLine two');
  assert.equal(leads[0].status, 'new');
});

test('takes no requests while nobody would see them', async () => {
  const isOpen = async () => (await visitor().get('/config')).body.features.quotes;
  assert.equal(await isOpen(), true);
  for (const missing of ['RESEND_API_KEY', 'EMAIL_FROM', 'ADMIN_EMAILS']) {
    withEnv({ ...OWNER, [missing]: '' });
    assert.equal(await isOpen(), false);
    assert.equal((await visitor().post('/leads', REQUEST)).status, 503);
  }
  assert.equal(await one('select 1 from leads'), null);
  withEnv({ DEMO_MODE: '1' });
  assert.equal(await isOpen(), true);
});

test('keeps the request when the email cannot be sent', async () => {
  mockNetwork([['https://api.resend.com', () => new Response('no', { status: 500 })]]);
  assert.equal((await visitor().post('/leads', REQUEST)).status, 201);
  assert.ok(await one('select 1 from leads'));
});

test('drops bot submissions without saying so', async () => {
  const { status, body } = await visitor().post('/leads', { ...REQUEST, website: 'http://spam.example' });
  assert.equal(status, 201);
  assert.match(body.ref, /^PM-/);
  assert.equal(await one('select 1 from leads'), null);
});

test('limits how many requests one visitor can send', async () => {
  const browser = visitor();
  const statuses = [];
  for (let i = 0; i < 20; i++) statuses.push((await browser.post('/leads', REQUEST)).status);
  assert.deepEqual(statuses, Array(20).fill(201));
  const { status, body } = await browser.post('/leads', REQUEST);
  assert.equal(status, 429);
  assert.match(body.error.message, /Try again in \d+ minutes?\./);
});

test('requires the fields needed to reply', async () => {
  for (const [field, value] of [['name', ''], ['email', 'nope'], ['part', ''], ['urgency', 'whenever']]) {
    const { status, body } = await visitor().post('/leads', { ...REQUEST, [field]: value });
    assert.equal(status, 400);
    assert.equal(body.error.field, field);
  }
});

test('the owner works a request through the pipeline, and the customer sees its status', async () => {
  const customer = await signedIn();
  await customer.post('/leads', REQUEST);
  const owner = await admin();
  const [{ id }] = (await owner.get('/admin/leads')).body.leads;
  assert.equal((await owner.patch(`/admin/leads/${id}`, { status: 'quoted', internalNote: 'Margin 20%' })).status, 200);
  assert.equal((await owner.patch(`/admin/leads/${id}`, { status: 'nonsense' })).status, 400);

  const own = (await customer.get('/leads')).body;
  assert.equal(own.requests[0].status, 'quoted');
  assert.ok(!JSON.stringify(own).includes('Margin'), 'internal notes stay internal');
  assert.match((await owner.get('/admin/leads/export')).body, /Margin 20%/);
});

test('a whole parts list can be sent for a quote', async () => {
  const customer = await signedIn();
  const { id } = (await customer.post('/lists', { name: 'Shutdown', lines: [{ part: '6205', description: 'SKF bearing', quantity: 3 }] })).body;
  assert.equal((await customer.post('/leads', { ...REQUEST, listId: id })).status, 201);
  const [lead] = (await (await admin()).get('/admin/leads')).body.leads;
  assert.deepEqual(lead.list, { name: 'Shutdown', lines: [{ part: '6205', description: 'SKF bearing', quantity: 3 }] });
});

test('admin pages are closed to everyone else', async () => {
  const user = await signedIn({ plan: 'business', verified: true });
  for (const path of ['/admin/overview', '/admin/setup', '/admin/leads', '/admin/leads/export', '/admin/users']) {
    assert.equal((await visitor().get(path)).status, 401);
    assert.equal((await user.get(path)).status, 404);
  }
});

test('admin overview, users and setup report real data without leaking secrets', async () => {
  withEnv({ SERPER_API_KEY: 'super-secret-value', DAILY_API_CALL_LIMIT: '1000' });
  const owner = await admin();
  await signedIn({ plan: 'pro' });
  await visitor().post('/leads', REQUEST);
  const { body } = await owner.get('/admin/overview');
  assert.equal(body.totals.users, 2);
  assert.equal(body.totals.open_leads, 1);
  assert.equal(body.days.length, 30);
  const { users } = (await owner.get('/admin/users')).body;
  assert.deepEqual(users.map(({ plan, admin }) => [plan, admin]).sort(), [['business', true], ['pro', false]]);

  const google = async () => {
    const { body: setup } = await owner.get('/admin/setup');
    assert.ok(!JSON.stringify(setup).includes('super-secret-value'));
    return setup.checks.find(({ name }) => name === 'Google Shopping search');
  };
  assert.equal((await google()).ready, true);
  withEnv({ DAILY_API_CALL_LIMIT: '0' });
  assert.equal((await google()).ready, false); // a key alone must not spend credit
});

test('answers the eBay ownership check', async () => {
  withEnv({ EBAY_VERIFICATION_TOKEN: 'token', EBAY_NOTIFY_ENDPOINT: 'https://partmatch.test/api/ebay-notify' });
  const { createHash } = await import('node:crypto');
  const { body } = await visitor().get('/ebay-notify?challenge_code=abc');
  assert.equal(
    body.challengeResponse,
    createHash('sha256').update('abctokenhttps://partmatch.test/api/ebay-notify').digest('hex'),
  );
  assert.equal((await visitor().post('/ebay-notify', { notification: {} })).status, 200);
});
