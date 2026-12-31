import { createHash, createHmac } from 'node:crypto';
import { config } from './config.js';
import { one, query } from './db.js';
import { HttpError } from './http.js';
import { VISITOR_SEARCHES_PER_DAY } from '../public/js/shared/plans.js';
import { planFor } from './plans.js';

export const currentMonth = (now = new Date()) => now.toISOString().slice(0, 7);
export const currentDay = (now = new Date()) => now.toISOString().slice(0, 10);

/** Visitors are counted by a keyed hash, so raw IP addresses are never stored. */
export function visitorId(ip) {
  const key = createHash('sha256').update(`partmatch:${config.databaseUrl}`).digest();
  return createHmac('sha256', key).update(ip).digest('hex').slice(0, 32);
}

/**
 * Adds `amount` to a counter unless that would pass `limit`. One statement, so
 * parallel requests cannot slip past the limit. Returns whether it was allowed.
 */
export async function consume(key, period, limit, amount = 1) {
  const row = await one(
    `insert into usage_counters as c (key, period, count)
     select $1::text, $2::text, $4::int where $4::int <= $3::int
     on conflict (key, period) do update
       set count = c.count + $4::int, updated_at = now()
       where c.count + $4::int <= $3::int
     returning count`,
    [key, period, limit, amount],
  );
  return row !== null;
}

export async function giveBack(key, period, amount = 1) {
  await query('update usage_counters set count = greatest(0, count - $3::int) where key = $1 and period = $2', [
    key,
    period,
    amount,
  ]);
}

export async function used(key, period) {
  const row = await one('select count from usage_counters where key = $1 and period = $2', [key, period]);
  return row?.count ?? 0;
}

/** Fixed-window throttle against abuse, separate from plan allowances. */
export async function throttle(name, id, limit, windowSeconds) {
  const now = Date.now() / 1000;
  const window = Math.floor(now / windowSeconds);
  if (await consume(`throttle:${name}:${id}`, `${windowSeconds}:${window}`, limit)) return;
  const minutes = Math.ceil(((window + 1) * windowSeconds - now) / 60);
  throw new HttpError(429, 'slow_down', `Too many attempts. Try again in ${minutes} ${minutes === 1 ? 'minute' : 'minutes'}.`);
}

/** The counter a search is charged to: monthly per account, daily per visitor. */
export function searchAllowance({ user, ip }) {
  return user
    ? { key: `search:user:${user.id}`, period: currentMonth(), limit: planFor(user).searchesPerMonth }
    : { key: `search:visitor:${visitorId(ip)}`, period: currentDay(), limit: VISITOR_SEARCHES_PER_DAY };
}

export async function chargeSearch(who) {
  const { key, period, limit } = searchAllowance(who);
  if (await consume(key, period, limit)) return () => giveBack(key, period);
  throw new HttpError(
    402,
    'search_limit',
    who.user
      ? `You have used all ${limit} searches in your plan this month.`
      : `You have used today's ${limit} free searches. Create a free account to keep going.`,
    { signedIn: Boolean(who.user) },
  );
}

export async function searchUsage(who) {
  const { key, period, limit } = searchAllowance(who);
  return { used: Math.min(await used(key, period), limit), limit, per: who.user ? 'month' : 'day' };
}

/**
 * Daily ceiling on paid upstream calls, so a traffic spike or a bot cannot run
 * up the bill. Paying customers keep a reserve after free usage has stopped.
 */
export async function reserveUpstreamCalls(count, { paying }) {
  const limit = config.dailyCallLimit * (paying ? 3 : 1);
  if (await consume('upstream', currentDay(), limit, count)) return;
  console.error(`[limits] daily upstream limit of ${limit} calls reached`);
  throw new HttpError(503, 'busy', 'Search is very busy right now. Please try again later today.');
}

/** Occasionally clears out rows that have expired. */
export async function sweepExpired() {
  await query('delete from sessions where expires_at < now()');
  await query('delete from email_tokens where expires_at < now()');
  await query('delete from cache where expires_at < now()');
  await query("delete from usage_counters where key like 'throttle:%' and updated_at < now() - interval '2 days'");
  await query("delete from usage_counters where key like 'search:visitor:%' and updated_at < now() - interval '2 days'");
  await query("delete from search_log where created_at < now() - interval '12 months'");
}
