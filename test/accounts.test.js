import assert from 'node:assert/strict';
import { beforeEach, test } from 'node:test';
import { one, query } from '../server/db.js';
import { clearData, mockNetwork, signedIn, visitor, withEnv } from './helpers.js';

beforeEach(clearData);

const EMAIL_ENV = { RESEND_API_KEY: 'key', EMAIL_FROM: 'PartMatch <hello@partmatch.test>', APP_URL: 'https://partmatch.test' };
const PASSWORD = 'correct horse battery';

/** Captures outgoing email. */
function mailbox() {
  const messages = [];
  mockNetwork([
    [
      'https://api.resend.com/emails',
      ({ body }) => {
        messages.push(JSON.parse(body));
        return { id: 'x' };
      },
    ],
  ]);
  const token = (index = -1) => /token=([\w-]+)/.exec(messages.at(index).text)[1];
  return { messages, token };
}

test('signs up, stays signed in, logs out and logs back in', async () => {
  const browser = visitor();
  const created = await browser.post('/signup', { name: 'Asha', email: 'Asha@Example.test', password: PASSWORD });
  assert.equal(created.status, 201);
  assert.equal(created.body.user.email, 'asha@example.test');
  assert.equal(created.body.user.plan, 'free');
  const cookie = created.headers.get('set-cookie');
  assert.match(cookie, /HttpOnly/);
  assert.match(cookie, /Secure/);
  assert.match(cookie, /SameSite=Lax/);

  assert.equal((await browser.get('/me')).body.user.name, 'Asha');
  const oldCookie = browser.cookie;
  await browser.post('/logout');
  assert.equal((await browser.get('/me')).body.user, null);
  browser.cookie = oldCookie; // a copied cookie must stop working too
  assert.equal((await browser.get('/me')).body.user, null);

  assert.equal((await browser.post('/login', { email: 'asha@example.test', password: 'wrong password' })).status, 401);
  assert.equal((await browser.post('/login', { email: 'nobody@example.test', password: PASSWORD })).status, 401);
  assert.equal((await browser.post('/login', { email: ' ASHA@example.test ', password: PASSWORD })).status, 200);
});

test('never stores passwords or session tokens in readable form', async () => {
  const browser = await signedIn();
  const user = await one('select * from users');
  assert.match(user.password_hash, /^scrypt\$/);
  assert.ok(!user.password_hash.includes(PASSWORD));
  const { token_hash } = await one('select token_hash from sessions');
  assert.ok(!browser.cookie.includes(token_hash));
  const me = JSON.stringify((await browser.get('/me')).body);
  assert.ok(!me.includes('scrypt') && !me.includes('password'));
});

test('refuses weak passwords, bad addresses and duplicate accounts', async () => {
  const browser = visitor();
  const attempt = (changes) => browser.post('/signup', { name: 'A', email: 'a@example.test', password: PASSWORD, ...changes });
  assert.equal((await attempt({ password: 'short' })).body.error.field, 'password');
  assert.equal((await attempt({ email: 'not-an-address' })).body.error.field, 'email');
  assert.equal((await attempt({ name: '' })).body.error.field, 'name');
  assert.equal((await attempt({})).status, 201);
  assert.equal((await visitor().post('/signup', { name: 'B', email: 'A@example.test', password: PASSWORD })).status, 409);
});

test('slows down password guessing', async () => {
  const { email } = await signedIn();
  const attacker = visitor({ ip: '192.0.2.1' });
  const statuses = [];
  for (let i = 0; i < 10; i++) statuses.push((await attacker.post('/login', { email, password: `guess number ${i}` })).status);
  assert.deepEqual(statuses, [...Array(8).fill(401), 429, 429]);
  // The real owner, elsewhere, is not locked out.
  assert.equal((await visitor({ ip: '192.0.2.2' }).post('/login', { email, password: PASSWORD })).status, 200);
});

test('resets a forgotten password once, and signs everyone else out', async () => {
  withEnv(EMAIL_ENV);
  const mail = mailbox();
  const old = await signedIn({ email: 'ravi@example.test' });
  const browser = visitor({ ip: '192.0.2.10' });
  assert.equal((await browser.post('/password/forgot', { email: 'ravi@example.test' })).status, 200);
  assert.deepEqual(mail.messages.at(-1).to, ['ravi@example.test']);
  const token = mail.token();

  const reset = await browser.post('/password/reset', { token, password: 'a brand new password' });
  assert.equal(reset.status, 200);
  assert.equal(reset.body.user.emailVerified, true);
  assert.equal((await old.get('/me')).body.user, null);
  assert.equal((await browser.post('/password/reset', { token, password: 'try it again please' })).status, 400);
  assert.equal((await visitor().post('/login', { email: 'ravi@example.test', password: PASSWORD })).status, 401);
});

test('a reset request does not reveal whether an account exists', async () => {
  withEnv(EMAIL_ENV);
  const mail = mailbox();
  const { status, body } = await visitor().post('/password/forgot', { email: 'stranger@example.test' });
  assert.deepEqual([status, body], [200, { ok: true }]);
  assert.equal(mail.messages.length, 0);
});

test('an expired link does not work', async () => {
  withEnv(EMAIL_ENV);
  const mail = mailbox();
  await signedIn({ email: 'late@example.test' });
  const browser = visitor();
  await browser.post('/password/forgot', { email: 'late@example.test' });
  await query("update email_tokens set expires_at = now() - interval '1 minute'");
  assert.equal((await browser.post('/password/reset', { token: mail.token(), password: 'a brand new password' })).status, 400);
});

test('only the account itself can confirm its email address', async () => {
  withEnv({ ...EMAIL_ENV, ADMIN_EMAILS: 'owner@example.test' });
  const mail = mailbox();
  // Someone signs up with the owner's address, hoping to become admin.
  const impostor = await signedIn({ email: 'owner@example.test' });
  const token = mail.token();
  assert.equal((await impostor.get('/me')).body.user.admin, false);
  assert.equal((await impostor.get('/admin/overview')).status, 404);

  // The real owner clicks the link without being signed in to that account.
  assert.equal((await visitor().post('/verify', { token })).status, 401);
  const other = await signedIn();
  assert.equal((await other.post('/verify', { token })).status, 400);
  assert.equal((await one("select email_verified_at from users where email = 'owner@example.test'")).email_verified_at, null);
});

test('confirming the owner address turns on admin access', async () => {
  withEnv({ ...EMAIL_ENV, ADMIN_EMAILS: 'Owner@Example.test' });
  const mail = mailbox();
  const owner = await signedIn({ email: 'owner@example.test' });
  assert.equal((await owner.post('/verify', { token: mail.token() })).status, 200);
  assert.equal((await owner.get('/me')).body.user.admin, true);
  assert.equal((await owner.get('/admin/overview')).status, 200);
});

test("with Resend's test sender, only the owner is emailed", async () => {
  withEnv({ ...EMAIL_ENV, EMAIL_FROM: 'PartMatch <onboarding@resend.dev>', ADMIN_EMAILS: 'owner@example.test' });
  const mail = mailbox();
  const awaits = async (browser) => (await browser.get('/me')).body.user.awaitsConfirmation;
  const customer = await signedIn();
  assert.equal(await awaits(customer), false);
  assert.equal((await customer.get('/config')).body.features.email, false);
  assert.equal((await visitor().post('/password/forgot', { email: customer.email })).status, 503);
  assert.equal(mail.messages.length, 0);

  const owner = await signedIn({ email: 'owner@example.test' });
  assert.equal(await awaits(owner), true);
  assert.equal((await owner.post('/verify', { token: mail.token() })).status, 200);
  assert.equal(await awaits(owner), false);
  const { checks } = (await owner.get('/admin/setup')).body;
  assert.match(checks.find(({ name }) => name === 'Email').note, /^Only reaches you/);

  withEnv(EMAIL_ENV); // their own domain is verified now
  assert.equal(await awaits(customer), true);
  assert.equal((await visitor().post('/password/forgot', { email: customer.email })).status, 200);
  assert.deepEqual(mail.messages.at(-1).to, [customer.email]);
});

test('changes the password only with the current one', async () => {
  const browser = await signedIn();
  const elsewhere = visitor();
  await elsewhere.post('/login', { email: browser.email, password: PASSWORD });
  assert.equal((await browser.post('/password', { currentPassword: 'nope nope nope', password: 'a brand new password' })).status, 403);
  assert.equal((await browser.post('/password', { currentPassword: PASSWORD, password: 'a brand new password' })).status, 200);
  assert.ok((await browser.get('/me')).body.user);
  assert.equal((await elsewhere.get('/me')).body.user, null);
});

test('exports and deletes an account', async () => {
  const browser = await signedIn();
  withEnv({ DEMO_MODE: '1' }); // opens quote requests
  await browser.post('/leads', { name: 'A', email: 'a@example.test', part: 'seal', urgency: 'standard' });
  const data = await browser.get('/account/export');
  assert.equal(data.body.account.email, browser.email);
  assert.equal(data.body.quote_requests.length, 1);
  assert.ok(!JSON.stringify(data.body).includes('scrypt'));

  assert.equal((await browser.post('/account/delete', { currentPassword: 'wrong wrong' })).status, 403);
  assert.equal((await browser.post('/account/delete', { currentPassword: PASSWORD })).status, 200);
  assert.equal(await one('select 1 from users'), null);
  assert.equal(await one('select 1 from sessions'), null);
});

test('refuses requests made by other websites', async () => {
  const browser = await signedIn();
  const foreign = { origin: 'https://evil.example' };
  assert.equal((await browser.patch('/me', { name: 'Hacked' }, foreign)).status, 403);
  assert.equal((await browser.post('/logout', {}, { origin: 'null' })).status, 403);
  assert.equal((await browser.patch('/me', { name: 'Fine' }, { origin: 'https://partmatch.test' })).status, 200);
  // A plain HTML form cannot send JSON.
  assert.equal((await browser.post('/login', 'name=x', { 'content-type': 'text/plain' })).status, 415);
});

test('unknown paths, wrong methods and oversized bodies get clean errors', async () => {
  const browser = visitor();
  assert.equal((await browser.get('/nothing')).status, 404);
  assert.equal((await browser.get('/search')).status, 405);
  assert.equal((await browser.get('/lists/%ZZ')).status, 401);
  assert.equal((await browser.post('/login', { email: 'x'.repeat(20_000) })).status, 413);
});
