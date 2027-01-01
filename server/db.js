import { config } from './config.js';
import { MIGRATIONS } from './schema.js';
import { HttpError } from './http.js';

// A driver is { query(text, params) -> rows, exec(sql), transaction(fn), close() }.
// Production uses Postgres. Local development and tests plug in an embedded
// Postgres through useDriver(), so the app runs without any setup.

let openDriver = openPostgres;
let ready = null;

export function useDriver(factory) {
  openDriver = factory ?? openPostgres;
  ready = null;
}

/** Without one, accounts are closed, but the public search still works. */
export const hasDatabase = () => openDriver !== openPostgres || Boolean(config.databaseUrl);

function database() {
  ready ??= openDriver()
    .then(async (driver) => {
      await migrate(driver);
      return driver;
    })
    .catch((error) => {
      ready = null; // let the next request try again
      throw error;
    });
  return ready;
}

/** Runs one statement and returns its rows. */
export async function query(text, params = []) {
  return (await database()).query(text, params);
}

/** Runs one statement and returns its first row, or null. */
export async function one(text, params = []) {
  return (await query(text, params))[0] ?? null;
}

/** Runs fn(query) in a transaction. */
export async function transaction(fn) {
  return (await database()).transaction(({ query: run }) => fn(run));
}

/** Disconnects, for processes that need to exit by themselves, such as tests. */
export async function closeDatabase() {
  const driver = await ready;
  ready = null;
  await driver?.close();
}

async function openPostgres() {
  if (!config.databaseUrl) {
    throw new HttpError(
      503,
      'not_configured',
      'This site has no database yet. If it is yours, add DATABASE_URL in its settings. LAUNCH.md has the steps.',
      { log: 'DATABASE_URL is not set' },
    );
  }
  const [{ default: pg }, { attachDatabasePool }] = await Promise.all([
    import('pg'),
    import('@vercel/functions/db-connections'),
  ]);
  const pool = new pg.Pool({
    connectionString: config.databaseUrl,
    max: 5,
    idleTimeoutMillis: 5_000,
    connectionTimeoutMillis: 8_000,
  });
  pool.on('error', (error) => console.error('[db] idle connection failed:', error.message));
  // Vercel freezes a function between visits. A connection left open would be
  // dead by the next one and fail it, so this keeps the function awake until
  // idle connections are closed. It does nothing outside Vercel.
  attachDatabasePool(pool);

  const wrap = (client) => ({
    query: async (text, params) => (await client.query(text, params)).rows,
    exec: async (sql) => void (await client.query(sql)),
  });

  return {
    ...wrap(pool),
    close: () => pool.end(),
    async transaction(fn) {
      const client = await pool.connect();
      try {
        await client.query('begin');
        const result = await fn(wrap(client));
        await client.query('commit');
        client.release();
        return result;
      } catch (error) {
        // A connection that cannot roll back is broken: drop it from the pool.
        await client.query('rollback').then(
          () => client.release(),
          (rollbackError) => client.release(rollbackError),
        );
        throw error;
      }
    },
  };
}

async function migrate(driver) {
  const currentVersion = async (run) => {
    const [row] = await run('select coalesce(max(version), 0)::int as version from schema_version', []);
    return row.version;
  };

  try {
    if ((await currentVersion(driver.query)) >= MIGRATIONS.length) return;
  } catch (error) {
    if (error.code !== '42P01') throw error; // 42P01: table does not exist yet
  }

  await driver.transaction(async ({ query: run, exec }) => {
    // One instance migrates while any others starting up wait here.
    await run('select pg_advisory_xact_lock(727001)', []);
    await exec(
      'create table if not exists schema_version (version integer primary key, applied_at timestamptz not null default now())',
    );
    for (let version = await currentVersion(run); version < MIGRATIONS.length; version++) {
      await exec(MIGRATIONS[version]);
      await run('insert into schema_version (version) values ($1)', [version + 1]);
    }
  });
}
