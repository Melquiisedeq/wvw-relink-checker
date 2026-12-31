// The weekly reset exists in five places (page script, the times written in the page, Worker, Supabase reader, the week map-corners.test.mjs stamps on its rows). If they
// disagree, each counts the week from a different instant.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (path) => readFileSync(new URL(`../../../${path}`, import.meta.url), 'utf8');

const page = (text) => {
  const m = /const RESET_SCHEDULE = \{\s*NA: \[(\d+), (\d+)\],\s*EU: \[(\d+), (\d+)\],?\s*\}/.exec(text);
  return m && { NA: [+m[1], +m[2]], EU: [+m[3], +m[4]] };
};
const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const written = (text) => {
  const row = (r) => new RegExp(`id="resetRow${r}"><b>${r}</b> <span>(\\w+) (\\d\\d):00 UTC</span>`).exec(text);
  const [na, eu] = [row('NA'), row('EU')];
  return na && eu && { NA: [DAYS.indexOf(na[1]), +na[2]], EU: [DAYS.indexOf(eu[1]), +eu[2]] };
};
const byId = (text) => {
  const m = /const RESET = \{\s*1: \{ day: (\d+), hour: (\d+) \},\s*2: \{ day: (\d+), hour: (\d+) \},?\s*\}/.exec(text);
  return m && { NA: [+m[1], +m[2]], EU: [+m[3], +m[4]] };
};
const specTernary = (text) => {
  const m = /const \[day, hour\] = ID\[0\] === '1' \? \[(\d+), (\d+)\] : \[(\d+), (\d+)\];/.exec(text);
  return m && { NA: [+m[1], +m[2]], EU: [+m[3], +m[4]] };
};

const COPIES = [
  ['site/js/relink.js', 'const RESET_SCHEDULE = { NA: [day, hour], EU: [day, hour] }', page],
  ['site/index.html', '<p id="resetRowNA"><b>NA</b> <span>Day HH:00 UTC</span>, and EU alike', written],
  ['worker/index.mjs', 'const RESET = { 1: { day, hour }, 2: { day, hour } }', byId],
  ['supabase/reader.mjs', 'const RESET = { 1: { day, hour }, 2: { day, hour } }', byId],
  ['tests/unit/page/map-corners.test.mjs', "const [day, hour] = ID[0] === '1' ? [day, hour] : [day, hour];", specTernary]
];

test('page script, page text, Worker, reader and map-corners.test.mjs agree on each region\'s reset', () => {
  const [first, ...rest] = COPIES.map(([file, shape, parse]) => {
    const table = parse(read(file));
    assert.ok(table, `${file}: could not find "${shape}"`);
    return [file, table];
  });
  for (const [file, table] of rest) {
    assert.deepEqual(table, first[1], `${file} differs from ${first[0]}`);
  }
});
