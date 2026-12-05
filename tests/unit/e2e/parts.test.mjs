// Every script index.html loads in order is in the lists fault-parts.spec.mjs takes away one by one.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { NEEDED, QUIET } from '../../e2e/support/parts.mjs';

test('every script index.html loads in order is in the lists of fault-parts.spec.mjs, once', () => {
  const html = fs.readFileSync(new URL('../../../site/index.html', import.meta.url), 'utf8');
  const loaded = [...html.matchAll(/<script([^>]*)>/g)].map((m) => m[1])
    .filter((attrs) => !/\sasync\b/.test(attrs))
    .map((attrs) => (attrs.match(/\ssrc="([^"]+)"/) || [])[1])
    .filter(Boolean);
  assert.deepEqual([...loaded].sort(), [...NEEDED, ...QUIET].map((f) => `js/${f}.js`).sort());
});
