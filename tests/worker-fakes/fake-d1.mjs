// The D1 binding the Worker uses - prepare, bind, run, all, first - over an
// in-memory node:sqlite database built from worker/*.sql in order. D1 is SQLite,
// so the SQL itself is what these tests exercise, with D1's refusal of a value
// missing or past 100; its other limits and its network are not. node:sqlite needs Node 22.13 or later with no flag.
import { DatabaseSync } from 'node:sqlite';
import { readFileSync, readdirSync } from 'node:fs';

const WORKER = new URL('../../worker/', import.meta.url);

export function fakeD1({ skip = [] } = {}) {
  const sql = new DatabaseSync(':memory:');
  // schema.sql, then schema-002-*.sql and on: the order they were run in the
  // D1 console. Named, not just sorted: '-' sorts before '.'.
  const files = ['schema.sql',
    ...readdirSync(WORKER).filter((f) => /^schema-\d+-.*\.sql$/.test(f)).sort()];
  for (const f of files) if (!skip.includes(f)) sql.exec(readFileSync(new URL(f, WORKER), 'utf8'));

  // Every statement the Worker ran, with its arguments, so a test can ask
  // SQLite how it was executed.
  const ran = [];
  class Statement {
    constructor(q) { this.q = q; this.args = []; }
    bind(...args) {
      // D1 refuses a value missing, one too many, or more than 100; node:sqlite binds NULL to a missing one.
      const n = Math.max(0, ...[...this.q.matchAll(/\?(\d+)/g)].map((m) => Number(m[1])));
      if (args.length !== n || n > 100) throw new Error('Wrong number of parameter bindings for SQL query.');
      this.args = args;
      ran.push(this);
      return this;
    }
    async run() {
      const r = sql.prepare(this.q).run(...this.args);
      return { meta: { changes: Number(r.changes) } };
    }
    async all() {
      const results = sql.prepare(this.q).all(...this.args);
      return { results, meta: { changes: Number(sql.prepare('SELECT changes() n').get().n) } };
    }
    async first() { return sql.prepare(this.q).get(...this.args) ?? null; }
  }
  return { sql, ran, DB: { prepare: (q) => new Statement(q) } };
}
