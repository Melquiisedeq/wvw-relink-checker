import test from 'node:test';
import assert from 'node:assert/strict';
import { loadPage } from './harness.mjs';

test('storage seeds localStorage before the scripts load', () => {
  const { run } = loadPage(0, { storage: { kept: 7 } });
  assert.equal(run("localStorage.getItem('kept')"), '7');
  assert.equal(run("localStorage.getItem('other')"), null);
});

test('performance.now() follows the harness clock from zero', () => {
  const { run, clock } = loadPage(5000);
  assert.equal(run('performance.now()'), 0);
  clock.now += 1500;
  assert.equal(run('performance.now()'), 1500);
});
