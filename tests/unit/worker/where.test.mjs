// The log line saying where the Worker and the Live object run (worker/index.mjs): once each,
// and no push depends on it.
// Run: node --test "tests/unit/**/*.test.mjs"
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Live } from '../../../worker/index.mjs';
import { setup, SUPA_ENV, v2Body, pushV2, quiet } from './harness.mjs';

const FIRST = 'https://1.1.1.1/cdn-cgi/trace';
const SECOND = 'https://www.cloudflare.com/cdn-cgi/trace';

globalThis.WebSocketRequestResponsePair ??= class {};

const tick = () => new Promise((res) => setImmediate(res));

// The trace addresses answered by `answer(url, init)`; `asked` holds the addresses asked.
async function withTrace(answer, fn) {
  const real = globalThis.fetch;
  const asked = [];
  globalThis.fetch = async (url, init) => { asked.push(url); return answer(url, init); };
  try {
    return await fn(asked);
  } finally {
    globalThis.fetch = real;
  }
}

// A Live over its own database, whose D1 names its region (or fails, on that query only).
function object({ waitUntil = true, region = async () => ({ meta: { served_by_region: 'ENAM' } }) } = {}) {
  const w = setup({ env: SUPA_ENV });
  const real = w.env.DB.prepare;
  w.env.DB = { prepare: (q) => (q === 'SELECT 1' ? { all: region } : real(q)) };
  const waits = [];
  const store = new Map();
  const live = new Live({
    storage: { get: async (k) => structuredClone(store.get(k)), put: async (k, v) => { store.set(k, structuredClone(v)); } },
    getWebSockets: () => [],
    setWebSocketAutoResponse() {},
    ...(waitUntil ? { waitUntil: (p) => waits.push(p) } : {})
  }, w.env);
  let t = Math.floor(w.now / 1000);
  // The harness's clock, which the week in the message is read against.
  const push = async () => {
    const real = Date.now;
    Date.now = () => w.now;
    try {
      return (await live.fetch(new Request('https://live/ingest', {
        method: 'POST',
        headers: { 'x-relay-source': 'latest-supa-us', 'x-relay-time': String(++t) },
        body: v2Body([{ id: '1-1', scores: [t % 1000, 2000, 3000] }])
      }))).status;
    } finally {
      Date.now = real;
    }
  };
  return { push, waits };
}

// The answer, or 'still waiting' when the push sits behind the report.
async function unwaited(push) {
  let timer;
  const late = new Promise((res) => { timer = setTimeout(res, 1000, 'still waiting'); });
  const got = await Promise.race([push, late]);
  clearTimeout(timer);
  return got;
}

const wheres = (lines) => lines.filter((l) => l.live === 'where');

// First in the file: the Worker reports once per isolate, and no test before it may write a push.
test('the Worker reports where it runs once, on the first signed push it writes itself', async () => {
  const waits = [];
  const w = setup({ env: SUPA_ENV, ctx: { waitUntil: (p) => waits.push(p) } });
  const before = await quiet(async () => {
    assert.equal(await w.post('relink', w.relink(), { key: 'x'.repeat(128) }), 401);
    assert.equal(await pushV2(w, 'latest-supa-us', [{ id: '1-1' }]), 200);
    await Promise.all(waits);
  });
  assert.equal(wheres(before.lines).length, 0, 'neither a refused push nor a relayed one');
  let release;
  const held = new Promise((r) => { release = r; });
  await withTrace(async () => { await held; return new Response('colo=GRU\n'); }, async () => {
    const { lines } = await quiet(async () => {
      assert.equal(await unwaited(w.post('relink', w.relink())), 200);
      assert.equal(await unwaited(w.post('relink', w.relink())), 200);
      release();
      await Promise.all(waits);
    });
    assert.deepEqual(wheres(lines), [{ live: 'where', at: 'worker', colo: 'GRU', d1: null }]);
  });
});

test('the object reports where it runs once per waking, however many pushes come while it finds out', async () => {
  let release;
  const held = new Promise((r) => { release = r; });
  await withTrace(async () => { await held; return new Response('fl=1\ncolo=GRU\nip=x\n'); }, async (asked) => {
    const o = object();
    const { lines } = await quiet(async () => {
      for (let i = 0; i < 3; i++) assert.equal(await o.push(), 200);
      release();
      await Promise.all(o.waits);
    });
    assert.deepEqual(wheres(lines), [{ live: 'where', at: 'object', colo: 'GRU', d1: 'ENAM' }]);
    assert.deepEqual(asked, [FIRST]);
  });
});

test('a trace that never answers is given 3 s each, and the push is answered without waiting for it', async () => {
  const realTimeout = AbortSignal.timeout;
  const limits = [];
  AbortSignal.timeout = (ms) => {
    const c = new AbortController();
    limits.push({ ms, c });
    return c.signal;
  };
  const silent = (url, init) => new Promise((res, rej) => init?.signal?.addEventListener('abort', () => rej(new Error('timeout'))));
  try {
    await withTrace(silent, async (asked) => {
      for (const waitUntil of [true, false]) {
        const o = object({ waitUntil });
        limits.length = asked.length = 0;
        const { lines } = await quiet(async () => {
          assert.equal(await unwaited(o.push()), 200, 'waitUntil ' + waitUntil);
          for (let i = 0; i < 2; i++) {
            limits[i]?.c.abort();
            await tick();
          }
          await Promise.all(o.waits);
          await tick();
        });
        assert.deepEqual(asked, [FIRST, SECOND]);
        assert.deepEqual(limits.map((l) => l.ms), [3000, 3000]);
        assert.deepEqual(wheres(lines), [{ live: 'where', at: 'object', colo: null, d1: 'ENAM' }]);
      }
    });
  } finally {
    AbortSignal.timeout = realTimeout;
  }
});

test('only three capitals from a 200 are a colo, the second address answers for the first, and a failure is null', async () => {
  const down = () => { throw new Error('down'); };
  const ok = (text, status = 200) => () => new Response(text, { status });
  const d1Down = async () => { throw new Error('d1 down'); };
  for (const [first, second, colo, region] of [
    [down, ok('colo=FRA\n'), 'FRA'],
    [ok('colo=AAA\n', 500), ok('colo=FRA\n'), 'FRA'],
    [ok('nothing here'), ok('colo=FRA\n'), 'FRA'],
    [ok('colo=fra\n'), ok('colo=FRAU\n'), null],
    [ok('xcolo=FRA\n'), ok('colo=<b>\n'), null],
    [down, down, null, d1Down]
  ]) {
    await withTrace((url) => (url === FIRST ? first() : second()), async () => {
      const o = object({ region });
      const { lines } = await quiet(async () => {
        assert.equal(await o.push(), 200);
        await Promise.all(o.waits);
      });
      assert.deepEqual(wheres(lines), [{ live: 'where', at: 'object', colo, d1: region ? null : 'ENAM' }]);
    });
  }
});
