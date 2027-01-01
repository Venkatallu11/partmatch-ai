import { hasDatabase, one, query } from './db.js';

// Without a database, this server's own memory has to do. It is empty after a restart.
const memory = new Map();
const MEMORY_ENTRIES = 300;

export async function readCache(key) {
  if (!hasDatabase()) {
    const entry = memory.get(key);
    return entry?.expiresAt > Date.now() ? entry.value : null;
  }
  const row = await one('select value from cache where key = $1 and expires_at > now()', [key]);
  return row?.value ?? null;
}

export async function writeCache(key, value, seconds) {
  if (!hasDatabase()) {
    memory.delete(key); // so that the oldest entry is always the first one
    memory.set(key, { value, expiresAt: Date.now() + seconds * 1000 });
    if (memory.size > MEMORY_ENTRIES) memory.delete(memory.keys().next().value);
    return;
  }
  await query(
    `insert into cache (key, value, expires_at)
     values ($1, $2::jsonb, now() + make_interval(secs => $3::double precision))
     on conflict (key) do update set value = excluded.value, expires_at = excluded.expires_at`,
    [key, JSON.stringify(value), seconds],
  );
}
