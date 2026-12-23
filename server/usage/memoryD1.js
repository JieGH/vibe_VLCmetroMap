// A D1-shaped database (prepare/bind/run/all/first/batch) on node:sqlite in memory, with the migrations applied. Used by the tests and
// by `npm run usage` (#324), which loads the fetched events into it to run the same report code as the Worker.
import { DatabaseSync } from 'node:sqlite';
import { readdirSync, readFileSync } from 'node:fs';

const MIGRATIONS = new URL('../../migrations/', import.meta.url);

/** @param rows events as stored (all columns, `detail` as text), added with their ids */
export function memoryD1(rows = []) {
  const db = new DatabaseSync(':memory:');
  for (const file of readdirSync(MIGRATIONS).sort()) db.exec(readFileSync(new URL(file, MIGRATIONS), 'utf8'));

  const COLUMNS = ['id', 'at', 'day', 'session', 'type', 'name', 'platform', 'lang', 'country', 'city', 'version', 'detail'];
  const add = db.prepare(`INSERT INTO events (${COLUMNS}) VALUES (${COLUMNS.map(() => '?').join(',')})`);
  for (const row of rows) add.run(...COLUMNS.map((c) => row[c] ?? null));

  const statement = (sql, args = []) => ({
    bind: (...values) => statement(sql, values),
    run: async () => {
      const r = db.prepare(sql).run(...args);
      return { success: true, results: [], meta: { changes: Number(r.changes), last_row_id: Number(r.lastInsertRowid) } };
    },
    all: async () => ({ success: true, results: db.prepare(sql).all(...args).map((row) => ({ ...row })) }),
    // Like D1's batch: a statement that returns columns gives its rows, any other gives its meta.
    batchRun: async () => (db.prepare(sql).columns().length ? statement(sql, args).all() : statement(sql, args).run()),
    first: async (column) => {
      const row = db.prepare(sql).get(...args);
      return row ? (column ? row[column] : { ...row }) : null;
    },
  });

  return {
    prepare: (sql) => statement(sql),
    batch: async (statements) => {
      const out = [];
      for (const s of statements) out.push(await s.batchRun());
      return out;
    },
    /** Test helper, not part of D1: every row of the events table. */
    rows: () => db.prepare('SELECT * FROM events ORDER BY id').all().map((row) => ({ ...row })),
  };
}
