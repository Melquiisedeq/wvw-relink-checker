// The week memory (wvw-weeks-v1, js/api.js) as the board reads it: what a stored text gives back, and which
// line-up the board draws when the memory and the API's own late tier disagree (js/panels.js, standingsBoard).
import test from 'node:test';
import assert from 'node:assert/strict';
import { MIN, loadPage, recordedAt, naTiers, bodyAt } from './harness.mjs';

const KEY = 'wvw-weeks-v1';
const WEEK = 7 * 24 * 60 * MIN;
const COLORS = ['red', 'blue', 'green'];
const start = Math.floor((recordedAt - 10 * MIN) / MIN) * MIN;   // a week begun 10 min before the page's now
const entry = (t, s = start) => ({ s, e: s + WEEK, t, v: start });

// A page whose storage holds `text` under the memory's key; `call` runs a page function on structured-cloned args.
function pageWith(text) {
  const p = loadPage(recordedAt, { storage: text == null ? {} : { [KEY]: text } });
  const call = (name, ...args) => { p.ctx.__args = args; return p.run(`${name}(...__args)`); };
  return { ...p, call };
}
const teamsOf = (p, m) => COLORS.map((c) => Number(p.call('matchTeamId', m, c)));
const lineOf = (p, m) => Object.fromEntries(COLORS.map((c, i) => [c, teamsOf(p, m)[i]]));
const kept = (p) => JSON.parse(p.run('JSON.stringify(Object.fromEntries(weekStoreRead()))'));

test('weekStoreRead: a well-formed memory is read back as written (js/api.js)', () => {
  const probe = pageWith(null);
  const good = lineOf(probe, naTiers()[2]);
  const p = pageWith(JSON.stringify({ '1-2': entry(good) }));
  assert.deepEqual(kept(p), { '1-2': entry(good) });
});

test('weekStoreRead: a corrupt memory is ignored whole or entry by entry, and never reaches Object.prototype (js/api.js)', () => {
  const probe = pageWith(null);
  const good = lineOf(probe, naTiers()[2]);
  const corrupt = {
    'not JSON': '{"1-2": {"s": ',
    'team 99999 and __proto__': `{"__proto__": ${JSON.stringify(entry(good))}, "1-2": ${JSON.stringify(entry({ ...good, green: 99999 }))}}`,
    '10 KB': JSON.stringify({ '1-2': entry(good), pad: 'x'.repeat(10240) }),
    'a week 20 h ahead': JSON.stringify({ '1-2': entry(good, start + 20 * 60 * MIN) }),
    'a start past any date': JSON.stringify({ '1-2': entry(good, 8.7e15) }),
    'two teams the same': JSON.stringify({ '1-2': entry({ ...good, blue: good.red }) }),
    'an ended week': JSON.stringify({ '1-2': entry(good, start - WEEK - MIN) }),
  };
  for (const [what, text] of Object.entries(corrupt)) {
    const p = pageWith(text);
    assert.deepEqual(kept(p), {}, `a memory of ${what}`);
    assert.equal(p.run('Object.prototype.s !== undefined || ({}).t !== undefined || ({}).e !== undefined'), false, `${what} reached Object.prototype`);
    // Read through what the board asks: no line-up held for 1-2.
    assert.equal(p.call('weekLineup', '1-2'), null, `${what}: a line-up held`);
  }
  // One bad entry beside a good one: the good one stays.
  const p = pageWith(JSON.stringify({ '1-2': entry({ ...good, green: 99999 }), '1-3': entry(good) }));
  assert.deepEqual(Object.keys(kept(p)), ['1-3']);
});

test('standingsBoard: with one late tier the line-up deduced from the API wins over the memory (js/panels.js)', () => {
  const probe = pageWith(null);
  const [t1, t2, t3, t4] = naTiers();
  const mine = lineOf(probe, t3);   // the memory says 1-2 holds 1-3's teams
  const p = pageWith(JSON.stringify({ '1-2': entry(mine) }));
  const late = bodyAt(t2, Date.parse(t2.start_time) - WEEK);
  const board = p.call('standingsBoard', [t1, late, t3, t4]);
  const two = board.find((m) => m.id === '1-2');
  assert.equal(two.lineupOnly, true, 'a line-up, not a standing');
  assert.notEqual(two.fromMemory, true, 'not the memory\'s');
  assert.deepEqual(teamsOf(p, two).sort(), teamsOf(p, t2).sort(), 'the teams left over by the live tiers');
  // Control: two late tiers deduce nothing, and the memory's line-up stands for 1-2.
  const q = pageWith(JSON.stringify({ '1-2': entry(mine) }));
  const other = q.call('standingsBoard', [t1, late, t3, bodyAt(t4, Date.parse(t4.start_time) - WEEK)]).find((m) => m.id === '1-2');
  assert.equal(other.fromMemory, true);
  assert.deepEqual(teamsOf(q, other), COLORS.map((c) => mine[c]));
});
