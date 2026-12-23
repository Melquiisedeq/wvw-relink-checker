// js/api.js fetchJson with the game behind a stand-in fetch: which answers are tried again, how long
// it waits between tries, and what the error says when the tries run out.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fresh } from './harness.mjs';

// `script`: one answer per read, a status, [429, its Retry-After] or 'net' (the connection dropping); the last repeats.
function served(script) {
  const p = fresh();
  const s = { reads: 0, waits: [] };
  p.ctx.AbortController = AbortController;
  // The 10 s deadline never fires; a wait between tries returns at once and is noted.
  p.ctx.setTimeout = (fn, ms) => { if (ms >= 10000) return 0; s.waits.push(ms); fn(); return 0; };
  p.ctx.fetch = async () => {
    const a = script[Math.min(s.reads++, script.length - 1)];
    if (a === 'net') throw new (p.run('TypeError'))('Failed to fetch');
    const [status, after = null] = [a].flat();
    return { status, ok: status === 200, headers: { get: () => after }, json: async () => ({ answered: true }) };
  };
  s.get = () => p.run("fetchJson('/x').then((b) => ({ body: b }), (e) => ({ status: e.status, network: !!e.network, message: e.message }))")
    .then((r) => JSON.parse(JSON.stringify(r)));
  return s;
}

test('fetchJson: a 503 once, then 200: the body, after one wait of 500 ms (js/api.js)', async () => {
  const s = served([503, 200]);
  assert.deepEqual(await s.get(), { body: { answered: true } });
  assert.equal(s.reads, 2);
  assert.deepEqual(s.waits, [500]);
});

test('fetchJson: the connection dropping once, then 200: the body, after one wait of 500 ms (js/api.js)', async () => {
  const s = served(['net', 200]);
  assert.deepEqual(await s.get(), { body: { answered: true } });
  assert.equal(s.reads, 2);
  assert.deepEqual(s.waits, [500]);
});

test('fetchJson: every 5xx is tried twice more, then thrown with its status (js/api.js)', async () => {
  for (const status of [500, 502, 503, 504]) {
    const s = served([status]);
    const got = await s.get();
    assert.equal(got.status, status, `${status}: the error's status`);
    assert.equal(s.reads, 3, `${status}: reads`);
    assert.deepEqual(s.waits, [500, 1000], `${status}: waits`);
  }
});

test('fetchJson: a 404 is asked once and thrown with its status, so a caller can tell it from a 503 (js/api.js)', async () => {
  const s = served([404]);
  assert.deepEqual(await s.get(), { status: 404, network: false, message: 'API request failed (HTTP 404)' });
  assert.equal(s.reads, 1);
});

test('fetchJson: the connection down on every try: three reads, and the error says it was the network (js/api.js)', async () => {
  const s = served(['net']);
  const got = await s.get();
  assert.equal(got.network, true);
  assert.equal(s.reads, 3);
});

test('fetchJson: a retry that fails on the network is not retried again by the attempt before it (js/api.js)', async () => {
  for (const [first, waits] of [[503, [500, 1000]], [[429, '2'], [2000, 1000]]]) {
    const s = served([first, 'net']);
    assert.equal((await s.get()).network, true, `${first}: the last error is the network's`);
    assert.equal(s.reads, 3, `${first}: reads`);
    assert.deepEqual(s.waits, waits, `${first}: waits`);
  }
});
