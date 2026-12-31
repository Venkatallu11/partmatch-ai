import { after, afterEach } from 'node:test';
import { handleRequest } from '../server/app.js';
import { closeDatabase, query, useDriver } from '../server/db.js';
import { localDatabase } from '../scripts/local-db.js';

// Start from a clean environment, so a developer's own keys are never used.
for (const name of Object.keys(process.env)) {
  if (/^(SERPER|EBAY|EXCHANGE|ANTHROPIC|RESEND|EMAIL|ADMIN|LEADS|CONTACT|STRIPE|CRON|DAILY|DEMO|APP_URL|VERCEL)/.test(name)) {
    delete process.env[name];
  }
}
delete process.env.DATABASE_URL;
delete process.env.POSTGRES_URL;

// TEST_DATABASE_URL runs the same tests through the production Postgres driver.
if (process.env.TEST_DATABASE_URL) process.env.DATABASE_URL = process.env.TEST_DATABASE_URL;
else useDriver(localDatabase('memory://'));

after(closeDatabase);

const TABLES = 'users, sessions, email_tokens, usage_counters, cache, search_log, saved_parts, price_points, parts_lists, parts_list_lines, leads';
export const clearData = () => query(`truncate ${TABLES} cascade`);

const baseEnv = { ...process.env };
const realFetch = globalThis.fetch;

/** Sets environment variables until the end of the current test. */
export function withEnv(values) {
  Object.assign(process.env, values);
}

afterEach(() => {
  for (const name of Object.keys(process.env)) if (!(name in baseEnv)) delete process.env[name];
  Object.assign(process.env, baseEnv);
  globalThis.fetch = realFetch;
});

/** Replaces the network. Handlers are [url prefix, (request) => data | Response]. */
export function mockNetwork(handlers) {
  const calls = [];
  globalThis.fetch = async (input, init = {}) => {
    const url = String(input?.url ?? input);
    const call = { url, method: init.method ?? 'GET', headers: new Headers(init.headers), body: init.body };
    calls.push(call);
    for (const [prefix, respond] of handlers) {
      if (!url.startsWith(prefix)) continue;
      const result = await respond(call);
      return result instanceof Response ? result : Response.json(result);
    }
    throw new Error(`Unexpected network call to ${url}`);
  };
  calls.to = (prefix) => calls.filter(({ url }) => url.startsWith(prefix));
  return calls;
}

export const RATES = ['https://open.er-api.com', () => ({ result: 'success', rates: { USD: 1, INR: 80, EUR: 0.8, GBP: 0.5, CNY: 7, JPY: 150, AED: 3.6, AUD: 1.5 } })];

/** A browser stand-in: keeps cookies and talks to the API. */
export function visitor({ ip = '203.0.113.7', country = 'US' } = {}) {
  let cookie = '';
  const send = async (method, path, body, headers = {}) => {
    const response = await handleRequest(
      new Request(`https://partmatch.test/api${path}`, {
        method,
        headers: {
          host: 'partmatch.test',
          'x-real-ip': ip,
          'x-vercel-ip-country': country,
          ...(cookie ? { cookie } : {}),
          ...(body === undefined ? {} : { 'content-type': 'application/json' }),
          ...headers,
        },
        ...(body === undefined ? {} : { body: typeof body === 'string' ? body : JSON.stringify(body) }),
      }),
    );
    const setCookie = response.headers.get('set-cookie');
    if (setCookie) cookie = setCookie.split(';')[0];
    const text = await response.text();
    const isJson = response.headers.get('content-type')?.startsWith('application/json');
    return { status: response.status, headers: response.headers, body: isJson ? JSON.parse(text) : text };
  };
  return {
    get: (path, headers) => send('GET', path, undefined, headers),
    post: (path, body = {}, headers) => send('POST', path, body, headers),
    patch: (path, body, headers) => send('PATCH', path, body, headers),
    delete: (path) => send('DELETE', path),
    get cookie() {
      return cookie;
    },
    set cookie(value) {
      cookie = value;
    },
  };
}

let accounts = 0;

/** Signs up a new user. Each gets its own address, so sign-up limits do not interfere. */
export async function signedIn({ plan = 'free', verified = false, email, country } = {}) {
  const number = ++accounts;
  const browser = visitor({ ip: `198.51.100.${number % 250}`, country });
  const address = email ?? `user${number}@example.test`;
  const { status, body } = await browser.post('/signup', {
    name: `User ${number}`,
    email: address,
    password: 'correct horse battery',
  });
  if (status !== 201) throw new Error(`sign-up failed: ${JSON.stringify(body)}`);
  await query('update users set plan = $2, email_verified_at = case when $3::boolean then now() end where email = $1', [
    address,
    plan,
    verified,
  ]);
  return Object.assign(browser, { email: address });
}
