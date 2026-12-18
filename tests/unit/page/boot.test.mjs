// The page's rules in js/boot.js, run in Node without a browser: the scripts load into a node:vm and the rules are fed
// bodies from the e2e recording, mutated by a fixed-seed PRNG where a test says so (page/harness.mjs).
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import { matches } from './harness.mjs';

test('emberField: stop then start in the same frame leaves one frame chain (js/boot.js)', () => {
  const src = fs.readFileSync(new URL('../../../site/js/boot.js', import.meta.url), 'utf8');
  const a = src.indexOf('const emberField = (function () {');
  const b = src.indexOf('\n})();', a);
  assert.ok(a >= 0 && b > a);
  const dummy = () => {
    const f = function () { return p; };
    const p = new Proxy(f, {
      get: (t, k) => (k === Symbol.toPrimitive ? () => '' : k === 'length' ? 0 : p),
      apply: () => p, construct: () => p, set: () => true,
    });
    return p;
  };
  const queue = new Map();
  let nextId = 1;
  const g = {
    console, Math, Date, performance: { now: () => 0 }, document: dummy(), window: dummy(),
    requestAnimationFrame: (cb) => { const id = nextId++; queue.set(id, cb); return id; },
    cancelAnimationFrame: (id) => { queue.delete(id); },
    matchMedia: () => ({ matches: false, addEventListener() {} }),
    ResizeObserver: class { observe() {} },
  };
  const ctx = vm.createContext(g);
  vm.runInContext(`${src.slice(a, b + 5)}\nglobalThis.__field = emberField;`, ctx);
  const field = ctx.__field;
  queue.clear();
  field.start();
  field.stop();
  field.start();
  const due = [...queue.values()];
  queue.clear();
  for (const cb of due) cb(1000);   // one frame: each live chain asks for the next
  assert.equal(queue.size, 1);
});

// The start block of js/boot.js, run with a fake navigation entry; fetchTimers calls are held by the test.
function startBlock(entries) {
  const src = fs.readFileSync(new URL('../../../site/js/boot.js', import.meta.url), 'utf8');
  const a = src.indexOf('if (pageWhole) {');
  const b = src.indexOf('\n}\n', a);
  assert.ok(a >= 0 && b > a);
  const calls = [];
  const dummy = () => {
    const f = function () { return p; };
    const p = new Proxy(f, { get: (t, k) => (k === 'then' ? undefined : p), apply: () => p, construct: () => p, set: () => true });
    return p;
  };
  const g = {
    console, pageWhole: true,
    fetchTimers: () => new Promise((resolve) => calls.push(resolve)),
    refreshStandings: () => Promise.resolve(), schedulePeriodicRefresh: () => 1,
    document: dummy(), setInterval: () => 1, RAILS_WIDE: dummy(), placeRails: () => {}, loadPanels: () => {},
    showStandingsSkeleton: () => {}, startPeeking: () => {}, updateRelinkBanner: () => {},
    standingsGridNA: 1, standingsGridEU: 1, STANDINGS_REFRESH_MS: 1, TIMERS_REFRESH_MS: 1,
  };
  if (entries) g.performance = { getEntriesByType: () => entries };   // undefined: no performance object at all
  vm.runInContext(`${src.slice(a, b + 2)}`, vm.createContext(g));
  return calls;
}
const tick = () => new Promise((r) => setImmediate(r));

test('start: a restored tab (back_forward) reads the clocks again once the first read is done (js/boot.js)', async () => {
  const calls = startBlock([{ type: 'back_forward' }]);
  await tick();
  assert.equal(calls.length, 1);   // the second waits for the first
  calls[0]();
  await tick();
  assert.equal(calls.length, 2);
});

test('start: a normal load, or no navigation entry, reads the clocks once (js/boot.js)', async () => {
  for (const entries of [[{ type: 'navigate' }], [], undefined]) {
    const calls = startBlock(entries);
    await tick();
    calls[0]();
    await tick();
    assert.equal(calls.length, 1);
  }
});
