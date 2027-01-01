import { exportAccount, deleteAccount } from './account.js';
import * as admin from './admin.js';
import * as auth from './auth.js';
import * as billing from './billing.js';
import { config } from './config.js';
import { chosenCountry, detectCountry } from './countries.js';
import { hasDatabase, query } from './db.js';
import { ebayChallenge, ebayDeletionNotice } from './ebay-notify.js';
import { clientIp, createRouter, HttpError, json, readJson } from './http.js';
import { identifyPart } from './identify.js';
import { createLead, listOwnLeads } from './leads.js';
import { sweepExpired, throttle, visitorId } from './limits.js';
import * as lists from './lists.js';
import { isAdmin } from './plans.js';
import * as saved from './saved.js';
import { searchOffers } from './search/engine.js';
import { publicOffers } from './search/public.js';
import { BUYER_COUNTRIES } from '../public/js/shared/markets.js';
import { URGENCIES } from '../public/js/shared/quotes.js';
import { quantityField, textField } from './validate.js';

async function siteConfig() {
  return {
    countries: Object.entries(BUYER_COUNTRIES)
      .map(([code, [name, currency]]) => ({ code, name, currency }))
      .sort((a, b) => a.name.localeCompare(b.name)),
    urgencies: URGENCIES,
    features: {
      identify: config.identifyReady,
      billing: config.billingReady,
      email: config.emailReady,
      quotes: config.quotesReady,
      demo: config.demoMode,
      affiliate: Boolean(config.ebayCampaignId),
    },
    contactEmail: config.contactEmail,
  };
}

async function search(ctx) {
  const body = await ctx.json();
  const text = textField(body, 'query', { label: 'Search', min: 2, max: 200 });
  const buyerCountry = chosenCountry(body.country, ctx.country);
  const quantity = quantityField(body);
  await throttle('search', ctx.user?.id ?? ctx.visitor, 120, 3600);
  return searchOffers({ text, buyerCountry, quantity, who: ctx });
}

async function health() {
  await query('select 1');
  return { ok: true };
}

const SIGNED_IN = { access: 'user' };
const ADMIN = { access: 'admin' };
// Called by other services, which send no Origin and prove themselves another way.
const EXTERNAL = { external: true };
// Works without an account, and so without a database.
const PUBLIC = { anonymous: true };

const route = createRouter([
  ['GET /health', health],
  ['GET /config', siteConfig],
  ['GET /plans', billing.listPlans],
  ['POST /search', search],
  ['GET /offers', publicOffers, PUBLIC],
  ['POST /identify', identifyPart, SIGNED_IN],
  ['POST /leads', createLead],
  ['GET /leads', listOwnLeads, SIGNED_IN],

  ['GET /me', auth.me],
  ['PATCH /me', auth.updateProfile, SIGNED_IN],
  ['POST /signup', auth.signUp],
  ['POST /login', auth.logIn],
  ['POST /logout', auth.logOut],
  ['POST /password', auth.changePassword, SIGNED_IN],
  ['POST /password/forgot', auth.requestReset],
  ['POST /password/reset', auth.resetPassword],
  ['POST /verify', auth.verifyEmail, SIGNED_IN],
  ['POST /verify/resend', auth.resendVerification, SIGNED_IN],
  ['GET /account/export', exportAccount, SIGNED_IN],
  ['POST /account/delete', deleteAccount, SIGNED_IN],

  ['GET /lists', lists.listLists, SIGNED_IN],
  ['POST /lists', lists.createList, SIGNED_IN],
  ['GET /lists/:id', lists.getList, SIGNED_IN],
  ['DELETE /lists/:id', lists.deleteList, SIGNED_IN],
  ['POST /lists/:id/price', lists.priceNextLines, SIGNED_IN],
  ['POST /lists/:id/reset', lists.resetPrices, SIGNED_IN],
  ['GET /lists/:id/export', lists.exportList, SIGNED_IN],

  ['GET /saved', saved.listSaved, SIGNED_IN],
  ['POST /saved', saved.savePart, SIGNED_IN],
  ['PATCH /saved/:id', saved.setWatch, SIGNED_IN],
  ['POST /saved/:id/recheck', saved.recheckSaved, SIGNED_IN],
  ['DELETE /saved/:id', saved.deleteSaved, SIGNED_IN],

  ['POST /billing/checkout', billing.startCheckout, SIGNED_IN],
  ['POST /billing/confirm', billing.confirmCheckout, SIGNED_IN],
  ['POST /billing/portal', billing.openPortal, SIGNED_IN],

  ['GET /admin/overview', admin.overview, ADMIN],
  ['GET /admin/setup', admin.setupStatus, ADMIN],
  ['GET /admin/leads', admin.adminLeads, ADMIN],
  ['PATCH /admin/leads/:id', admin.updateLead, ADMIN],
  ['GET /admin/leads/export', admin.exportLeads, ADMIN],
  ['GET /admin/users', admin.adminUsers, ADMIN],

  ['POST /stripe-webhook', billing.stripeWebhook, EXTERNAL],
  ['GET /cron/price-watch', saved.runPriceWatch, EXTERNAL],
  ['GET /ebay-notify', ebayChallenge, EXTERNAL],
  ['POST /ebay-notify', ebayDeletionNotice, EXTERNAL],
]);

/** The API path without its /api prefix. */
function apiPath(url) {
  const path = url.pathname.replace(/^\/api(?=\/|$)/, '').replace(/\/+$/, '');
  // vercel.json also passes the path along, in case a rewrite replaced it.
  return path === '' || path === '/index' ? `/${url.searchParams.get('__path') ?? ''}` : path;
}

/** Blocks other websites from acting with a visitor's session. */
function checkOrigin(request, url) {
  const origin = request.headers.get('origin');
  if (!origin || request.method === 'GET') return;
  const host = request.headers.get('x-forwarded-host') ?? request.headers.get('host') ?? url.host;
  if (URL.canParse(origin) && new URL(origin).host === host) return;
  throw new HttpError(403, 'wrong_origin', 'This request came from another site.');
}

export async function handleRequest(request) {
  const url = new URL(request.url);
  const path = apiPath(url);
  try {
    const { handler, options, params } = route(request.method, path);
    if (!options.external) checkOrigin(request, url);
    const user = options.external || options.anonymous ? null : await auth.userFromRequest(request);
    if (options.access && !user) throw new HttpError(401, 'sign_in', 'Please log in to continue.');
    if (options.access === 'admin' && !isAdmin(user)) throw new HttpError(404, 'not_found', 'Not found.');

    const ip = clientIp(request);
    const result = await handler({
      request,
      url,
      params,
      user,
      ip,
      visitor: visitorId(ip),
      country: detectCountry(request),
      baseUrl: config.appUrl || url.origin,
      json: (limit = 10_000) => readJson(request, limit),
      respond: json,
    });

    if (hasDatabase() && Math.random() < 0.005) await sweepExpired().catch((error) => console.error('[sweep]', error.message));
    return result instanceof Response ? result : json(result);
  } catch (error) {
    if (error instanceof HttpError) {
      if (error.log) console.error(`[api] ${request.method} ${path}: ${error.log}`);
      return json({ error: { code: error.code, message: error.message, ...error.details } }, { status: error.status });
    }
    console.error(`[api] ${request.method} ${path} failed:`, error);
    return json({ error: { code: 'server_error', message: 'Something went wrong on our side. Please try again.' } }, { status: 500 });
  }
}
