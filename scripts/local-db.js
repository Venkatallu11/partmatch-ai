import { mkdirSync } from 'node:fs';
import { PGlite } from '@electric-sql/pglite';

/** An embedded Postgres, so development and tests need no database server. */
export function localDatabase(location) {
  return async () => {
    if (!location.startsWith('memory://')) mkdirSync(location, { recursive: true });
    const db = await PGlite.create(location);
    const wrap = (client) => ({
      query: async (text, params) => (await client.query(text, params)).rows,
      exec: async (sql) => void (await client.exec(sql)),
    });
    return {
      ...wrap(db),
      close: () => db.close(),
      transaction: (fn) => db.transaction((tx) => fn(wrap(tx))),
    };
  };
}
