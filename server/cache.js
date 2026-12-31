import { one, query } from './db.js';

export async function readCache(key) {
  const row = await one('select value from cache where key = $1 and expires_at > now()', [key]);
  return row?.value ?? null;
}

export async function writeCache(key, value, seconds) {
  await query(
    `insert into cache (key, value, expires_at)
     values ($1, $2::jsonb, now() + make_interval(secs => $3::double precision))
     on conflict (key) do update set value = excluded.value, expires_at = excluded.expires_at`,
    [key, JSON.stringify(value), seconds],
  );
}
