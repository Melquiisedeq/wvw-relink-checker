// The embers' loop of js/boot.js, cut out of the file (loadPage leaves boot.js out), and js/region.js on a
// device of a given time zone.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import { dummy } from './harness.mjs';

test('emberField: stop then start in the same frame leaves one frame chain (js/boot.js)', () => {
  const src = fs.readFileSync(new URL('../../../site/js/boot.js', import.meta.url), 'utf8');
  const a = src.indexOf('const emberField = (function () {');
  const b = src.indexOf('\n})();', a);
  assert.ok(a >= 0 && b > a);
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

test('region.js: a European time zone puts EU first, any other NA (js/region.js)', () => {
  const src = fs.readFileSync(new URL('../../../site/js/region.js', import.meta.url), 'utf8');
  const first = (timeZone) => {
    const dataset = {};
    vm.runInContext(src, vm.createContext({
      Intl: { DateTimeFormat: () => ({ resolvedOptions: () => ({ timeZone }) }) },
      localStorage: { getItem: () => null }, document: { documentElement: { dataset } }, window: { addEventListener() {} },
    }));
    return dataset.railFirst;
  };
  assert.deepEqual(['Europe/Lisbon', 'Atlantic/Azores', 'America/Sao_Paulo'].map(first), ['eu', 'eu', 'na']);
});
