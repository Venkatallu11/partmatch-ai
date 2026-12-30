import assert from 'node:assert/strict';
import { beforeEach, test } from 'node:test';
import Stripe from 'stripe';
import { useStripeClient } from '../server/billing.js';
import { one, query } from '../server/db.js';
import { clearData, signedIn, visitor, withEnv } from './helpers.js';

const WEBHOOK_SECRET = 'whsec_test';
let fake;

/** Stands in for Stripe's servers. The real Stripe library runs on top of it. */
function fakeStripe() {
  const state = { customers: new Map(), subscriptions: new Map(), sessions: new Map(), requests: [], idempotent: new Map() };
  const missing = (param) => ({
    status: 400,
    body: { error: { type: 'invalid_request_error', code: 'resource_missing', param, message: 'No such object' } },
  });
  const answer = (method, path, form, idempotencyKey) => {
    const [, collection, id] = /^\/v1\/(customers|checkout\/sessions|subscriptions|prices|billing_portal\/sessions)(?:\/(\w+))?$/.exec(path);
    if (collection === 'prices') return { body: { id, object: 'price', currency: 'usd', unit_amount: id === 'price_pro' ? 3500 : 12000 } };
    if (collection === 'customers') {
      if (!state.idempotent.has(idempotencyKey)) {
        const customer = { id: `cus_${state.customers.size + 1}`, object: 'customer', email: form.get('email') };
        state.customers.set(customer.id, customer);
        state.idempotent.set(idempotencyKey, customer);
      }
      return { body: state.idempotent.get(idempotencyKey) };
    }
    if (collection === 'billing_portal/sessions') return { body: { id: 'bps_1', url: `https://billing.stripe.test/${form.get('customer')}` } };
    if (collection === 'checkout/sessions' && method === 'POST') {
      if (!state.customers.has(form.get('customer'))) return missing('customer');
      const session = {
        id: `cs_test_${state.sessions.size + 1}`,
        object: 'checkout.session',
        url: 'https://checkout.stripe.test/pay',
        customer: form.get('customer'),
        client_reference_id: form.get('client_reference_id'),
        subscription: null,
        price: form.get('line_items[0][price]'),
        metadata: { user_id: form.get('subscription_data[metadata][user_id]'), plan: form.get('subscription_data[metadata][plan]') },
      };
      state.sessions.set(session.id, session);
      return { body: session };
    }
    if (collection === 'checkout/sessions') return state.sessions.has(id) ? { body: state.sessions.get(id) } : missing('id');
    const subscription = state.subscriptions.get(id);
    if (!subscription) return missing('id');
    if (method === 'DELETE') subscription.status = 'canceled';
    return { body: subscription };
  };
  const fetch = async (input, init) => {
    const { pathname } = new URL(input);
    const form = new URLSearchParams(String(init.body ?? ''));
    state.requests.push(`${init.method} ${pathname}`);
    const { status = 200, body } = answer(init.method, pathname, form, new Headers(init.headers).get('idempotency-key'));
    return Response.json(body, { status });
  };

  const client = new Stripe('sk_test_x', { httpClient: Stripe.createFetchHttpClient(fetch), maxNetworkRetries: 0 });
  useStripeClient(client);

  /** The customer pays: their checkout turns into a subscription. */
  state.pay = (changes = {}) => {
    const session = [...state.sessions.values()].at(-1);
    const id = `sub_${state.subscriptions.size + 1}`;
    session.subscription = id;
    state.subscriptions.set(id, {
      id,
      object: 'subscription',
      customer: session.customer,
      status: 'active',
      cancel_at_period_end: false,
      cancel_at: null,
      metadata: session.metadata,
      items: { data: [{ price: { id: session.price }, current_period_end: 1_900_000_000 }] },
      ...changes,
    });
    return { sessionId: session.id, subscriptionId: id };
  };

  /** Stripe calls our webhook. */
  state.webhook = (type, object, { secret = WEBHOOK_SECRET } = {}) => {
    const payload = JSON.stringify({ id: 'evt_1', object: 'event', type, data: { object } });
    return visitor().post('/stripe-webhook', payload, {
      'stripe-signature': client.webhooks.generateTestHeaderString({ payload, secret }),
    });
  };
  return state;
}

beforeEach(async () => {
  await clearData();
  withEnv({
    STRIPE_SECRET_KEY: 'sk_test_x',
    STRIPE_WEBHOOK_SECRET: WEBHOOK_SECRET,
    STRIPE_PRICE_PRO: 'price_pro',
    STRIPE_PRICE_BUSINESS: 'price_business',
  });
  fake = fakeStripe();
});

const planOf = async (browser) => (await browser.get('/me')).body.user.plan;

test('paying unlocks the plan at once on return from checkout', async () => {
  const browser = await signedIn();
  const checkout = await browser.post('/billing/checkout', { plan: 'pro' });
  assert.equal(checkout.body.url, 'https://checkout.stripe.test/pay');
  assert.equal(await planOf(browser), 'free');

  const { sessionId } = fake.pay();
  assert.equal((await browser.post('/billing/confirm', { sessionId })).status, 200);
  const { user, searches } = (await browser.get('/me')).body;
  assert.equal(user.plan, 'pro');
  assert.deepEqual(user.subscription, { status: 'active', renewsAt: '2030-03-17T17:46:40.000Z', cancelsAtPeriodEnd: false });
  assert.equal(searches.limit, 500);
});

test('returning from checkout without paying unlocks nothing', async () => {
  const browser = await signedIn();
  await browser.post('/billing/checkout', { plan: 'business' });
  assert.equal((await browser.post('/billing/confirm', { sessionId: 'cs_test_1' })).status, 200);
  assert.equal(await planOf(browser), 'free');
});

test("nobody can claim someone else's payment", async () => {
  const payer = await signedIn();
  await payer.post('/billing/checkout', { plan: 'pro' });
  const { sessionId } = fake.pay();
  const thief = await signedIn();
  assert.equal((await thief.post('/billing/confirm', { sessionId })).status, 404);
  assert.equal(await planOf(thief), 'free');
  assert.equal((await thief.post('/billing/confirm', { sessionId: '../customers' })).status, 400);
});

test('webhooks alone keep plans up to date', async () => {
  const browser = await signedIn();
  await browser.post('/billing/checkout', { plan: 'pro' });
  const { subscriptionId } = fake.pay();
  const subscription = fake.subscriptions.get(subscriptionId);
  assert.equal((await fake.webhook('checkout.session.completed', { subscription: subscriptionId })).status, 200);
  assert.equal(await planOf(browser), 'pro');

  // Upgrade, made in Stripe's customer portal. The metadata still says pro.
  subscription.items.data[0].price.id = 'price_business';
  await fake.webhook('customer.subscription.updated', { id: subscriptionId });
  assert.equal(await planOf(browser), 'business');

  // A failed card keeps working while Stripe retries it.
  subscription.status = 'past_due';
  await fake.webhook('customer.subscription.updated', { id: subscriptionId });
  assert.equal(await planOf(browser), 'business');

  subscription.status = 'canceled';
  await fake.webhook('customer.subscription.deleted', { id: subscriptionId });
  assert.equal(await planOf(browser), 'free');

  // A late, out-of-order event must not bring the plan back.
  await fake.webhook('customer.subscription.updated', { id: subscriptionId, status: 'active' });
  assert.equal(await planOf(browser), 'free');
});

test('an old subscription ending does not cancel the new one', async () => {
  const browser = await signedIn();
  await browser.post('/billing/checkout', { plan: 'pro' });
  const first = fake.pay();
  await fake.webhook('customer.subscription.created', { id: first.subscriptionId });
  const second = fake.pay();
  await fake.webhook('customer.subscription.created', { id: second.subscriptionId });
  fake.subscriptions.get(first.subscriptionId).status = 'canceled';
  await fake.webhook('customer.subscription.deleted', { id: first.subscriptionId });
  assert.equal(await planOf(browser), 'pro');
});

test('refuses webhooks that Stripe did not sign', async () => {
  const browser = await signedIn();
  await browser.post('/billing/checkout', { plan: 'business' });
  const { subscriptionId } = fake.pay();
  const forged = await fake.webhook('customer.subscription.created', { id: subscriptionId }, { secret: 'whsec_wrong' });
  assert.equal(forged.status, 400);
  assert.equal((await visitor().post('/stripe-webhook', '{}')).status, 400);
  assert.equal(await planOf(browser), 'free');
});

test('a payment is matched to its account even if the customer link was lost', async () => {
  const browser = await signedIn();
  await browser.post('/billing/checkout', { plan: 'pro' });
  const { subscriptionId } = fake.pay();
  await query('update users set stripe_customer_id = null');
  await fake.webhook('customer.subscription.created', { id: subscriptionId });
  assert.equal(await planOf(browser), 'pro');
  assert.equal((await one('select stripe_customer_id from users')).stripe_customer_id, 'cus_1');
});

test('subscribers are sent to the portal instead of paying twice', async () => {
  const browser = await signedIn();
  assert.equal((await browser.post('/billing/portal')).status, 400);
  await browser.post('/billing/checkout', { plan: 'pro' });
  await browser.post('/billing/confirm', { sessionId: fake.pay().sessionId });
  const again = await browser.post('/billing/checkout', { plan: 'business' });
  assert.equal(again.body.url, 'https://billing.stripe.test/cus_1');
  assert.equal(fake.sessions.size, 1);
});

test('a double click creates one customer', async () => {
  const browser = await signedIn();
  await Promise.all([browser.post('/billing/checkout', { plan: 'pro' }), browser.post('/billing/checkout', { plan: 'pro' })]);
  assert.equal(fake.customers.size, 1);
});

test('checkout still works after switching from test mode to live mode', async () => {
  const browser = await signedIn();
  await query("update users set stripe_customer_id = 'cus_from_test_mode'");
  const { status, body } = await browser.post('/billing/checkout', { plan: 'pro' });
  assert.equal(status, 200);
  assert.equal(body.url, 'https://checkout.stripe.test/pay');
  assert.equal((await one('select stripe_customer_id from users')).stripe_customer_id, 'cus_1');
});

test('deleting an account stops the subscription', async () => {
  const browser = await signedIn();
  await browser.post('/billing/checkout', { plan: 'pro' });
  const { sessionId, subscriptionId } = fake.pay();
  await browser.post('/billing/confirm', { sessionId });
  assert.equal((await browser.post('/account/delete', { currentPassword: 'correct horse battery' })).status, 200);
  assert.equal(fake.subscriptions.get(subscriptionId).status, 'canceled');
});

test('the pricing page shows what Stripe will charge', async () => {
  const { body } = await visitor().get('/plans');
  assert.equal(body.onSale, true);
  assert.deepEqual(body.plans.map(({ price }) => price.amount), [0, 35, 120]);
});

test('without Stripe, plans are shown but not sold', async () => {
  delete process.env.STRIPE_SECRET_KEY;
  const { body } = await visitor().get('/plans');
  assert.equal(body.onSale, false);
  assert.deepEqual(body.plans.map(({ price }) => price.amount), [0, 29, 99]);
  const browser = await signedIn();
  assert.equal((await browser.post('/billing/checkout', { plan: 'pro' })).status, 503);
});
