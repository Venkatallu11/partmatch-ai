import Stripe from 'stripe';
import { readCache, writeCache } from './cache.js';
import { config } from './config.js';
import { one, query } from './db.js';
import { HttpError, readBody } from './http.js';
import { PLANS } from '../public/js/shared/plans.js';
import { choiceField } from './validate.js';

const PAID_PLANS = ['pro', 'business'];
// Past due keeps access while Stripe retries the card.
const ACTIVE_STATUSES = new Set(['active', 'trialing', 'past_due']);

let client = null;

/** Lets tests point the Stripe library at a local stand-in. */
export function useStripeClient(replacement) {
  client = replacement;
}

function stripe() {
  if (!config.billingReady) {
    throw new HttpError(503, 'billing_not_configured', 'Paid plans are not on sale yet. Contact us and we will set you up.');
  }
  client ??= new Stripe(config.stripeKey, { maxNetworkRetries: 2, timeout: 15_000 });
  return client;
}

/** Plans for the pricing page. Amounts come from Stripe, so they match the charge. */
export async function listPlans() {
  const amounts = config.billingReady ? await stripeAmounts() : null;
  return {
    onSale: config.billingReady,
    plans: Object.values(PLANS).map((plan) => ({
      ...plan,
      price: plan.priceUsd === 0 ? { amount: 0, currency: 'USD' } : (amounts?.[plan.id] ?? { amount: plan.priceUsd, currency: 'USD' }),
    })),
  };
}

async function stripeAmounts() {
  const cached = await readCache('stripe-prices');
  if (cached) return cached;
  try {
    const entries = await Promise.all(
      PAID_PLANS.map(async (plan) => {
        const price = await stripe().prices.retrieve(config.stripePrices[plan]);
        return [plan, { amount: price.unit_amount / 100, currency: price.currency.toUpperCase() }];
      }),
    );
    const amounts = Object.fromEntries(entries);
    await writeCache('stripe-prices', amounts, 3600);
    return amounts;
  } catch (error) {
    console.error('[billing] could not read prices:', error.message);
    return null;
  }
}

const isMissing = (error) =>
  error instanceof Stripe.errors.StripeInvalidRequestError && error.code === 'resource_missing';

/** The user's Stripe customer, created on first use. */
async function customerFor(user, { replacing = '' } = {}) {
  if (user.stripe_customer_id && user.stripe_customer_id !== replacing) return user.stripe_customer_id;
  const { id } = await stripe().customers.create(
    { email: user.email, metadata: { user_id: user.id } },
    // A double click must not create two customers.
    { idempotencyKey: `customer-${user.id}-${replacing}` },
  );
  await query('update users set stripe_customer_id = $2 where id = $1', [user.id, id]);
  return id;
}

export async function startCheckout(ctx) {
  const plan = choiceField(await ctx.json(), 'plan', PAID_PLANS, { label: 'Plan' });
  const { user } = ctx;
  if (user.stripe_subscription_id && ACTIVE_STATUSES.has(user.subscription_status)) {
    // Already subscribed: changing plan happens in the portal, never as a second subscription.
    return openPortal(ctx);
  }

  const open = (customer) =>
    stripe().checkout.sessions.create({
      mode: 'subscription',
      customer,
      client_reference_id: user.id,
      line_items: [{ price: config.stripePrices[plan], quantity: 1 }],
      subscription_data: { metadata: { user_id: user.id, plan } },
      allow_promotion_codes: true,
      success_url: `${ctx.baseUrl}/account?checkout={CHECKOUT_SESSION_ID}`,
      cancel_url: `${ctx.baseUrl}/pricing`,
    });

  let session;
  try {
    session = await open(await customerFor(user));
  } catch (error) {
    if (!isMissing(error) || error.param !== 'customer') throw error;
    // Deleted in Stripe, or created in test mode before going live.
    session = await open(await customerFor(user, { replacing: user.stripe_customer_id }));
  }
  return { url: session.url };
}

export async function openPortal(ctx) {
  if (!ctx.user.stripe_customer_id) throw new HttpError(400, 'no_billing', 'You do not have a paid plan yet.');
  const session = await stripe().billingPortal.sessions.create({
    customer: ctx.user.stripe_customer_id,
    return_url: `${ctx.baseUrl}/account`,
  });
  return { url: session.url };
}

function planOf(subscription) {
  const price = subscription.items.data[0]?.price;
  return (
    PAID_PLANS.find((plan) => config.stripePrices[plan] === price?.id) ??
    // Subscribers on a retired price keep the plan they bought.
    PAID_PLANS.find((plan) => plan === subscription.metadata?.plan) ??
    null
  );
}

/**
 * Copies a subscription's current state from Stripe to its user. Always reads
 * it fresh, so events that arrive late, twice or out of order do no harm.
 */
async function syncSubscription(subscriptionId) {
  const subscription = await stripe().subscriptions.retrieve(subscriptionId);
  const customer = String(subscription.customer);
  const user =
    (await one('select * from users where stripe_customer_id = $1', [customer])) ??
    (await one('select * from users where id::text = $1', [subscription.metadata?.user_id ?? '']));
  if (!user) {
    console.error(`[billing] no user for the customer of ${subscriptionId}`);
    return;
  }

  const active = ACTIVE_STATUSES.has(subscription.status);
  const replaced = user.stripe_subscription_id && user.stripe_subscription_id !== subscription.id;
  // An old subscription ending must not cancel the one that replaced it.
  if (!active && replaced) return;

  const plan = active ? planOf(subscription) : 'free';
  if (!plan) {
    console.error(`[billing] ${subscriptionId} has a price that matches no plan`);
    return;
  }
  const periodEnd = subscription.items.data[0]?.current_period_end;
  await query(
    `update users set plan = $2, stripe_subscription_id = $3, subscription_status = $4,
       current_period_end = to_timestamp($5::double precision), cancel_at_period_end = $6,
       stripe_customer_id = $7
     where id = $1`,
    [
      user.id,
      plan,
      active ? subscription.id : null,
      subscription.status,
      periodEnd ?? null,
      Boolean(subscription.cancel_at_period_end || subscription.cancel_at),
      customer,
    ],
  );
}

/** Run on return from checkout, so the plan is active without waiting for the webhook. */
export async function confirmCheckout(ctx) {
  const { sessionId } = await ctx.json();
  if (typeof sessionId !== 'string' || !/^cs_\w+$/.test(sessionId)) {
    throw new HttpError(400, 'invalid', 'That checkout link is not valid.');
  }
  const session = await stripe().checkout.sessions.retrieve(sessionId);
  if (session.client_reference_id !== ctx.user.id) throw new HttpError(404, 'not_found', 'Checkout not found.');
  if (session.subscription) await syncSubscription(String(session.subscription));
  return { ok: true };
}

export async function stripeWebhook(ctx) {
  const payload = await readBody(ctx.request, 1_000_000);
  let event;
  try {
    event = stripe().webhooks.constructEvent(
      payload,
      ctx.request.headers.get('stripe-signature') ?? '',
      config.stripeWebhookSecret,
    );
  } catch (error) {
    if (error instanceof HttpError) throw error;
    throw new HttpError(400, 'bad_signature', 'Invalid signature.', { log: error.message });
  }

  if (event.type === 'checkout.session.completed' && event.data.object.subscription) {
    await syncSubscription(String(event.data.object.subscription));
  } else if (/^customer\.subscription\.(created|updated|deleted)$/.test(event.type)) {
    await syncSubscription(event.data.object.id);
  }
  return { received: true };
}

/** Ends billing at once. Used when an account is deleted. */
export async function cancelSubscription(user) {
  if (!user.stripe_subscription_id) return;
  try {
    await stripe().subscriptions.cancel(user.stripe_subscription_id);
  } catch (error) {
    if (!isMissing(error)) throw error;
  }
}
