// The latest entrance and its reads (worker/index.mjs) against a real SQLite:
// what the readers may push, which body is kept, and what GET /api/latest gives.
// Run: node --test "tests/unit/**/*.test.mjs"
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { gzipSync } from 'node:zlib';
import { workerHarness, pinned, quiet } from './harness.mjs';
import { signHeaders, defineSignatureTests } from '../../worker-fakes/signed.mjs';

const SOURCES = {
  'latest-supa-us': 'INGEST_LATEST_SUPA_US', 'latest-supa-eu': 'INGEST_LATEST_SUPA_EU'
};
const KEYS = { kills: 'k'.repeat(128), 'latest-supa-us': 'a'.repeat(128), 'latest-supa-eu': 'b'.repeat(128) };
const US = 'latest-supa-us';
const EU = 'latest-supa-eu';
const MIN = 60e3;
// 2026-10-03 is a Saturday: the NA week began 02:00Z, 10 hours before this clock.
const NOW = Date.parse('2026-10-03T12:00:00Z');
const NA_START = Date.parse('2026-10-03T02:00:00Z');
const NA_PREV = Date.parse('2026-09-26T02:00:00Z');
const EU_START = Date.parse('2026-10-02T18:00:00Z');

// A summary entry and the live part it describes.
function match(id = '1-1', o = {}) {
  const [a, b, c] = o.scores || [1000, 2000, 3000];
  const start = o.entry && o.entry.start || (id[0] === '2' ? EU_START : NA_START);
  const gz = o.gz || Buffer.from(JSON.stringify({
    id, start_time: new Date(start).toISOString().replace('.000Z', 'Z'),
    scores: { red: a, blue: b, green: c }, maps: [], pad: o.pad ?? 'x'.repeat(200)
  }));
  return {
    entry: {
      id, start, scores: [a, b, c], kills: [1, 2, 3, 4],
      live: { bytes: gz.length, sha256: createHash('sha256').update(gz).digest('hex') }, ...o.entry
    },
    gz
  };
}
function body(ms, summaryOver = {}) {
  const sum = Buffer.from(JSON.stringify({ v: 2, matches: ms.map((m) => m.entry), ...summaryOver }) + '\n');
  return Buffer.concat([sum, ...ms.map((m) => m.gz)]);
}

function setup(opts = {}) {
  const h = workerHarness({
    start: NOW,
    secrets: { INGEST_KILLS: KEYS.kills, ...Object.fromEntries(Object.entries(SOURCES).map(([s, e]) => [e, KEYS[s]])) },
    env: opts.env,
    ctx: opts.ctx
  });
  const { call } = h;
  let last = 0;
  const w = Object.assign(h, {
    async post(source, buf, o = {}) {
      if (!Buffer.isBuffer(buf)) buf = Buffer.from(JSON.stringify(buf));
      const path = '/api/ingest/' + source;
      let t = o.t;
      if (t === undefined) t = last = Math.max(Math.floor(h.now / 1000), last + 1);
      const headers = o.headers || { ...signHeaders(o.key || KEYS[source] || 'z'.repeat(128), t, o.sigPath || path, buf), ...o.extra };
      const r = await call(new Request('https://wvwrelink.com' + path, { method: 'POST', body: buf, headers }));
      w.last = r;
      return r.status;
    },
    async get(path, method = 'GET', ctx) {
      const r = await call(new Request('https://wvwrelink.com' + path, { method }), ctx);
      return { status: r.status, body: await r.text(), headers: r.headers };
    },
    count: (t) => w.sql.prepare('SELECT count(*) n FROM ' + t).get().n,
    row: (id) => w.sql.prepare('SELECT * FROM latest WHERE id = ?').get(id)
  });
  return w;
}

// Pushes one match at the given score and returns the status and what applied.
async function push(w, source, id, scores, o = {}) {
  const status = await w.post(source, body([match(id, { scores, ...o })]));
  const applied = status === 200 ? JSON.parse(await w.last.text()).applied : null;
  return { status, applied };
}

test('each reader has its own door and its own replay clock', async () => {
  const w = setup();
  const t = Math.floor(w.now / 1000);
  for (const s of Object.keys(SOURCES)) {
    assert.equal(await w.post(s, body([match('1-1')]), { t: t - 1 }), 200, s);
  }
  assert.equal(w.count('source'), 5);
  assert.deepEqual([US, EU].map(w.live.guard), [t - 1, t - 1]);
});

test('a source dropped from the Worker stays refused even with its secret in the environment', async () => {
  const w = setup({ env: { INGEST_LATEST_VERCEL_EU: 'c'.repeat(128) } });
  assert.equal(await w.post('latest-vercel-eu', body([match('1-1')]), { key: 'c'.repeat(128) }), 404);
});

defineSignatureTests(test, [{
  name: 'latest', source: US, envName: 'INGEST_LATEST_SUPA_US', make: (env) => setup({ env }),
  body: () => body([match('1-1')]), otherKey: KEYS[EU], otherPath: '/api/ingest/' + EU,
  untouched: (w) => {
    assert.equal(w.count('latest'), 0);
    assert.equal(w.live.guard(US), 0, 'no claim either');
    assert.equal(w.live.relayed.length, 0, 'nor a request to the object');
  }
}]);

test('the entrance refuses what is not a small message to a reader that exists', async (t) => {
  const w = setup();
  const good = body([match('1-1')]);
  const t0 = Math.floor(w.now / 1000);
  const cases = [
    ['over 256 KB, declared', () => w.post(US, good, { extra: { 'content-length': String(257 * 1024) } }), 413],
    ['over 256 KB, streamed with no length', async () => {
      const big = new ReadableStream({
        start(c) { for (let i = 0; i < 5; i++) c.enqueue(new Uint8Array(65536)); c.close(); }
      });
      const req = new Request('https://wvwrelink.com/api/ingest/' + US, {
        method: 'POST', body: big, duplex: 'half',
        headers: { 'x-wvw-time': String(t0), 'x-wvw-sig': 'a'.repeat(64) }
      });
      return (await w.call(req)).status;
    }, 413],
    ['a reader that does not exist', () => w.post('latest-nope', good), 404],
    ['GET on the entrance', async () => (await w.get('/api/ingest/' + US)).status, 405]
  ];
  for (const [name, send, want] of cases) {
    await t.test(name, async () => assert.equal(await send(), want));
  }
  assert.equal(w.count('latest'), 0);
  assert.equal(w.live.guard(US), 0, 'no claim either');
});

test('replay: one reader does not block another', async () => {
  const w = setup();
  const t = Math.floor(w.now / 1000);
  assert.equal(await w.post(US, body([match('1-1')]), { t }), 200);
  assert.equal(await w.post(EU, body([match('1-1')]), { t: t - 1 }), 200);
});

// The D1 statements with `text` in them wait for `before`, which may throw, until the function given back is called.
function onQuery(w, text, before) {
  const real = w.env.DB;
  w.env.DB = {
    prepare: (q) => {
      const st = real.prepare(q);
      if (!q.includes(text)) return st;
      const over = (s) => ({
        bind: (...a) => over(s.bind(...a)),
        ...Object.fromEntries(['run', 'all', 'first'].map((k) => [k, async () => { await before(); return s[k](); }]))
      });
      return over(st);
    }
  };
  return () => { w.env.DB = real; };
}
const copyOf = (w, reader) => ({ ...w.sql.prepare('SELECT t, received FROM source WHERE name = ?').get(reader) });
const D1_DOWN = async () => { throw new Error('D1 is down'); };

test('replay: of the same message twice at once, one passes, with the guard kept or still to be read from D1', async () => {
  const w = setup();
  const twice = (t) => pinned(w, async () => (await Promise.all([1, 2].map(() => w.post(US, body([match('1-1')]), { t })))).sort());
  const t = Math.floor(w.now / 1000);
  // Neither read answers before both were asked.
  let asked = 0;
  let both;
  const met = new Promise((r) => { both = r; });
  const off = onQuery(w, 'FROM source', () => { if (++asked === 2) both(); return met; });
  assert.deepEqual(await twice(t), [200, 409]);
  assert.equal(asked, 2);
  off();
  assert.deepEqual(await twice(t + 1), [200, 409]);
});

test('replay: the guard outlives the object\'s memory; with its storage lost it starts from D1, and D1 not answering is a 503', async () => {
  const w = setup();
  const t = Math.floor(w.now / 1000);
  const send = (at, rise = 0) => w.post(US, body([match('1-1', { scores: [1000 + rise, 2000, 3000] })]), { t: at });
  assert.equal(await send(t), 200);
  assert.equal(await send(t + 1, 1), 200);
  w.live.wake();
  assert.equal(await send(t + 1, 2), 409, 'past what D1 holds, so only the object\'s own row refuses it');
  w.live.wake({ lost: true });
  const off = onQuery(w, 'FROM source', D1_DOWN);
  assert.equal(await send(t, 2), 503);
  assert.equal(await send(t + 2, 2), 503, 'a new message too');
  assert.equal(w.live.guard(US), 0);
  assert.equal(w.row('1-1').score, 6001);
  off();
  assert.equal(await send(t, 2), 409);
  assert.equal(await send(t + 2, 2), 200);
});

test('replay: with no row in the object nor in D1 nothing goes in', async () => {
  const w = setup();
  w.sql.prepare('DELETE FROM source WHERE name = ?').run(US);
  assert.equal(await w.post(US, body([match('1-1')])), 409);
  assert.equal(w.row('1-1'), undefined);
});

test('replay: a message whose body came so late that its time is past the clock is refused, though newer than the guard', async () => {
  for (const [late, status] of [[300, 200], [301, 409]]) {
    const w = setup();
    const { get } = w.env.LIVE;
    w.env.LIVE.get = (id) => ({ fetch: (...a) => { w.advance(late * 1000); return get(id).fetch(...a); } });
    assert.equal(await w.post(US, body([match('1-1')])), status, `${late} s`);
  }
});

test('replay: what a Worker that guards in D1 took meanwhile is refused, though the object holds an older time', async () => {
  const w = setup();
  assert.equal(await w.post(US, body([match('1-1')])), 200);
  w.advance(20 * MIN);
  const t = Math.floor(w.now / 1000);
  w.sql.prepare('UPDATE source SET t = ?, received = ? WHERE name = ?').run(t, t, US);
  assert.equal(await w.post(US, body([match('1-1')]), { t }), 409);
  assert.equal(await w.post(US, body([match('1-1')]), { t: t + 1 }), 200);
});

test('the claim is copied to D1 with the first message and again only 10 minutes on, never by one refused', async () => {
  const w = setup();
  const start = Math.floor(w.now / 1000);
  const send = async (at, t) => {
    w.advance((start + at) * 1000 - w.now);
    const status = await w.post(US, body([match('1-1')]), t === undefined ? {} : { t: start + t });
    const row = copyOf(w, US);
    return [status, row.t - start, row.received - start];
  };
  assert.deepEqual(await send(0), [200, 0, 0]);
  assert.deepEqual(await send(20), [200, 0, 0]);
  assert.deepEqual(await send(599, 610), [200, 0, 0]);
  assert.deepEqual(await send(600, 610), [409, 0, 0]);
  const asked = w.live.got;
  assert.equal(JSON.parse((await w.get('/api/health')).body)[US], start);
  assert.equal(w.live.got, asked, 'the object is not needed for it');
  assert.deepEqual(await send(600, 611), [200, 611, 600]);
  assert.deepEqual(await send(1199), [200, 611, 600]);
});

test('the copy to D1 holds no answer, and failing it only logs', async () => {
  const waits = [];
  const w = setup({ ctx: { waitUntil: (p) => waits.push(p) } });
  let fail;
  const held = new Promise((_, no) => { fail = no; });
  onQuery(w, 'UPDATE source', () => held);
  const { r, lines } = await quiet(async () => {
    const status = await w.post(US, body([match('1-1')]));
    let over = false;
    const all = Promise.all(waits).then(() => { over = true; });
    await new Promise((r) => setImmediate(r));
    assert.equal(over, false, 'waitUntil keeps the object for the copy');
    fail(new Error('D1 is down'));
    await all;
    return status;
  });
  assert.equal(r, 200);
  assert.deepEqual(lines.filter((l) => l.claimCopy), [{ source: US, claimCopy: 'failed', why: 'Error: D1 is down' }]);
  assert.equal(copyOf(w, US).t, 0);
});

test('a message whose rows D1 refuses is a 503 only once the copy of its claim is written', async () => {
  const w = setup();
  let release;
  const held = new Promise((r) => { release = r; });
  onQuery(w, 'UPDATE source', () => held);
  let threw;
  const thrown = new Promise((r) => { threw = r; });
  onQuery(w, 'INSERT INTO latest', () => { threw(); return D1_DOWN(); });
  const { r } = await quiet(async () => {
    let status = null;
    const answer = w.post(US, body([match('1-1')])).then((s) => { status = s; });
    await thrown;
    for (let i = 0; i < 20; i++) await new Promise((r) => setImmediate(r));
    assert.equal(status, null);
    release();
    await answer;
    return status;
  });
  assert.equal(r, 503);
  assert.equal(copyOf(w, US).t, w.live.guard(US));
});

test('a bad summary refuses the whole message, and not even the claim is written', async (t) => {
  const w = setup();
  const m = (id, o) => match(id, o);
  const bad = (entry) => body([m('1-1', { entry })]);
  const good = m('1-2');
  const cases = [
    ['not JSON', () => Buffer.concat([Buffer.from('{nope\n'), good.gz]), 400],
    ['no newline', () => Buffer.from('{"v":2}'), 400],
    ['the old format (v 1: a gzip per match) is refused', () => {
      const gz = gzipSync(good.gz);
      const entry = { id: '1-2', start: NA_START, scores: [1000, 2000, 3000], kills: [1, 2, 3, 4], bytes: gz.length, raw: good.gz.length, sha256: createHash('sha256').update(gz).digest('hex') };
      return Buffer.concat([Buffer.from(JSON.stringify({ v: 1, matches: [entry] }) + '\n'), gz]);
    }, 422],
    ['the version as a string', () => body([good], { v: '2' }), 422],
    ['no version', () => body([good], { v: undefined }), 422],
    ['no matches', () => body([], {}), 422],
    ['id 9-9', () => bad({ id: '9-9' }), 422],
    ['markup as an id', () => bad({ id: '<b>' }), 422],
    ['a repeated id', () => body([m('1-1'), m('1-1')]), 422],
    ['19 matches', () => body(Array.from({ length: 19 }, (_, i) => m('1-' + (i % 9 + 1)))), 422],
    ['start off the reset hour', () => bad({ start: NA_START + MIN }), 422],
    ['an EU start on an NA id', () => bad({ start: EU_START }), 422],
    ['start in the future past 5 minutes', () => bad({ start: NA_START + 7 * 86400e3 }), 422],
    ['start two weeks back (past 8 days)', () => bad({ start: NA_START - 14 * 86400e3 }), 422],
    ['a new week with too high a score', () => body([m('1-1', { scores: [5e6, 0, 0] })]), 422],
    ['negative scores', () => bad({ scores: [-1, 2, 3] }), 422],
    ['fractional scores', () => bad({ scores: [1.5, 2, 3] }), 422],
    ['a live part over 64 KB, its hash right', () => body([m('1-1', { pad: 'x'.repeat(64 * 1024) })]), 422],
    ['a null match', () => body([good], { matches: [null] }), 422],
    ['a start with a millisecond', () => bad({ start: NA_START + 1 }), 422],
    ['scores of two', () => bad({ scores: [1, 2] }), 422],
    ['a negative kill count', () => bad({ kills: [-1, 0, 0, 0] }), 422],
    ['a sha256 in capitals', () => bad({ live: { ...good.entry.live, sha256: good.entry.live.sha256.toUpperCase() } }), 422],
    ['a sha256 one character short', () => bad({ live: { ...good.entry.live, sha256: good.entry.live.sha256.slice(1) } }), 422],
    ['a live part below a JSON object, its hash right', () => body([m('1-1', { gz: Buffer.from('{') })]), 422],
    ['bytes that do not add up', () => bad({ live: { ...good.entry.live, bytes: good.entry.live.bytes + 1 } }), 422],
    ['a sha256 that does not match: body swapped, summary kept', () => {
      const old = m('1-1');
      const other = Buffer.from('{"another":"body entirely"}');
      return Buffer.concat([Buffer.from(JSON.stringify({ v: 2, matches: [{ ...old.entry, live: { ...old.entry.live, bytes: other.length } }] }) + '\n'), other]);
    }, 422]
  ];
  for (const [name, make, want = 422] of cases) {
    await t.test(name, async () => assert.equal(await w.post(US, make()), want));
  }
  assert.equal(w.count('latest'), 0);
  assert.equal(w.count('kills'), 0);
  assert.equal(w.live.guard(US), 0);
});

test('what is kept is the live part as sent, with its reader', async () => {
  const w = setup();
  const m = match('1-1');
  assert.equal(await w.post(US, body([m])), 200);
  const r = w.row('1-1');
  assert.equal(r.gz, m.gz.toString());
  assert.equal(r.reader, US);
  assert.equal(r.score, 6000);
  assert.equal(r.at, Math.floor(w.now / 1000));
  assert.equal(r.sha, m.entry.live.sha256);
});

test('an older week after a newer one changes nothing', async () => {
  const w = setup();
  assert.deepEqual(await push(w, US, '1-1', [1, 1, 1]), { status: 200, applied: ['1-1'] });
  w.advance(5 * MIN);
  const old = await push(w, US, '1-1', [1, 1, 1], { entry: { start: NA_PREV } });
  assert.deepEqual(old, { status: 200, applied: [] });
  assert.equal(w.row('1-1').start, NA_START);
});

test('the same week: a lower or equal score is not applied; a higher one is', async () => {
  const w = setup();
  await push(w, US, '1-1', [1000, 1000, 1000]);
  w.advance(MIN);
  assert.deepEqual((await push(w, US, '1-1', [900, 1000, 1000])).applied, []);
  assert.deepEqual((await push(w, US, '1-1', [1000, 1000, 1000])).applied, []);
  assert.deepEqual((await push(w, US, '1-1', [1100, 1000, 1000])).applied, ['1-1']);
  assert.equal(w.row('1-1').score, 3100);
});

test('a score above what can have been earned since is not applied, and is logged', async () => {
  const w = setup();
  await push(w, US, '1-1', [1000, 1000, 1000]);
  w.advance(5 * MIN);
  const logs = [];
  const real = console.log;
  console.log = (s) => logs.push(String(s));
  try {
    // 3000 stored + 1000 a minute for 5 minutes + 2000 slack = 10000.
    assert.deepEqual((await push(w, EU, '1-1', [3000, 3000, 4001])).applied, []);
    assert.deepEqual((await push(w, EU, '1-1', [3000, 3000, 4000])).applied, ['1-1']);
  } finally {
    console.log = real;
  }
  const jump = logs.map((l) => JSON.parse(l)).find((l) => l.jump);
  assert.ok(jump, 'a log line for the jump');
  assert.equal(jump.jump, '1-1');
  assert.equal(jump.score, 10001);
  assert.equal(logs.filter((l) => l.includes('"jump"')).length, 1, 'the accepted one is not a jump');
});

test('two readers: the higher score first, the lower after, keeps the higher', async () => {
  const w = setup();
  assert.deepEqual((await push(w, US, '1-1', [3000, 3000, 3000])).applied, ['1-1']);
  assert.deepEqual((await push(w, EU, '1-1', [2000, 3000, 3000])).applied, []);
  assert.equal(w.row('1-1').reader, US);
  assert.equal(w.row('1-1').score, 9000);
  w.advance(MIN);
  assert.deepEqual((await push(w, EU, '1-1', [4000, 3000, 3000])).applied, ['1-1']);
  assert.equal(w.row('1-1').reader, EU);
});

test('a new week after a high score of the old one is applied: the score starts over', async () => {
  const w = setup();
  w.advance(NA_PREV + 6 * 86400e3 - NOW);
  assert.deepEqual((await push(w, US, '1-1', [3e6, 1, 1], { entry: { start: NA_PREV } })).applied, ['1-1']);
  w.advance(NA_START + 10 * MIN - w.now);
  assert.deepEqual((await push(w, EU, '1-1', [10, 10, 10])).applied, ['1-1']);
  assert.equal(w.row('1-1').score, 30);
});

test('kills lines: enter when the score rose, not when the match did not win, not backwards', async (t) => {
  const w = setup();
  const lines = () => w.sql.prepare('SELECT at, center, red, blue, green, score FROM kills ORDER BY at').all().map((r) => ({ ...r }));
  await push(w, US, '1-1', [1000, 1000, 1000]);
  assert.equal(w.count('kills'), 1);
  w.advance(MIN);
  await push(w, EU, '1-1', [900, 1000, 1000]); // did not win
  assert.equal(w.count('kills'), 1, 'a match that did not win writes no line');
  await push(w, EU, '1-1', [1500, 1000, 1000]);
  assert.equal(w.count('kills'), 2);
  const newest = lines().at(-1);
  assert.equal(newest.score, 3500);
  assert.equal(newest.at, w.now, 'stamped by the Worker\'s clock');

  await t.test('a sheet line of 7 fields, with no score, is refused whole', async () => {
    const before = w.count('kills');
    assert.equal(await w.post('kills', { rows: [[w.now, '1-1', 9, 9, 9, 9, NA_START]] }), 422);
    assert.equal(w.count('kills'), before);
  });
  await t.test('a sheet line with a lower score is refused, a higher one enters', async () => {
    w.advance(MIN);
    await push(w, US, '1-1', [2000, 2000, 2000]);
    const before = w.count('kills');
    w.advance(MIN);
    assert.equal(await w.post('kills', { rows: [[w.now, '1-1', 9, 9, 9, 9, NA_START, 5999]] }), 200);
    assert.equal(w.count('kills'), before);
    w.advance(MIN);
    assert.equal(await w.post('kills', { rows: [[w.now, '1-1', 9, 9, 9, 9, NA_START, 6001]] }), 200);
    assert.equal(w.count('kills'), before + 1);
  });
  await t.test('the week before is refused whatever its score, the week after enters', async () => {
    const before = w.count('kills');
    w.advance(MIN);
    assert.equal(await w.post('kills', { rows: [[w.now, '1-1', 99, 99, 99, 99, NA_PREV, 9000]] }), 200);
    assert.equal(w.count('kills'), before);
    w.advance(7 * 86400e3);
    assert.equal(await w.post('kills', { rows: [[w.now, '1-1', 0, 0, 0, 0, NA_START + 7 * 86400e3, 0]] }), 200);
    assert.equal(w.count('kills'), before + 1);
  });
  await t.test('a score that is not an integer, or 9 fields, is refused', async () => {
    assert.equal(await w.post('kills', { rows: [[w.now, '1-1', 1, 1, 1, 1, NA_START, 1.5]] }), 422);
    assert.equal(await w.post('kills', { rows: [[w.now, '1-1', 1, 1, 1, 1, NA_START, 1, 1]] }), 422);
  });
});

test('kills lines of the readers: two readings 30 s apart with the kills still write one line; moved kills, or 55 s, write the next', async () => {
  const w = setup();
  const kills = (k) => ({ entry: { kills: k } });
  const send = (scores, k) => w.post(US, body([match('1-1', { scores, ...kills(k) })]));
  await send([1000, 1000, 1000], [1, 2, 3, 4]);
  assert.equal(w.count('kills'), 1);
  w.advance(30e3);
  await send([1010, 1000, 1000], [1, 2, 3, 4]);
  assert.equal(w.count('kills'), 1, 'the score rose, the kills did not, 30 s on: no line');
  assert.equal(w.row('1-1').score, 3010, 'the copy still takes the reading');
  w.advance(30e3);
  await send([1020, 1000, 1000], [1, 2, 3, 4]);
  assert.equal(w.count('kills'), 2, '60 s after the newest line: a line');
  w.advance(30e3);
  await send([1030, 1000, 1000], [2, 2, 3, 4]);
  assert.equal(w.count('kills'), 3, 'the kills moved: a line at 30 s');
  w.advance(54e3);
  await send([1040, 1000, 1000], [2, 2, 3, 4]);
  assert.equal(w.count('kills'), 3, '54 s: still none');
  w.advance(1e3);
  await send([1050, 1000, 1000], [2, 2, 3, 4]);
  assert.equal(w.count('kills'), 4, '55 s: a line');
  for (const [i, k] of [[0, [3, 2, 3, 4]], [1, [3, 3, 3, 4]], [2, [3, 3, 4, 4]], [3, [3, 3, 4, 5]]]) {
    w.advance(30e3);
    await send([1060 + i, 1000, 1000], k);
    assert.equal(w.count('kills'), 5 + i, `only kills ${['Center', 'Red', 'Blue', 'Green'][i]} moved, 30 s on: a line`);
  }
  // The sheet's lines are not thinned.
  w.advance(1e3);
  assert.equal(await w.post('kills', { rows: [[w.now, '1-1', 3, 3, 4, 5, NA_START, 3064]] }), 200);
  assert.equal(w.count('kills'), 9, 'a sheet line with the same kills, 1 s on: enters');
});

test('kills lines of the readers: a new week writes its first line at once, kills equal', async () => {
  const w = setup();
  await w.post(US, body([match('1-1', { entry: { start: NA_PREV } })]));
  w.advance(30e3);
  await w.post(US, body([match('1-1')]));
  assert.equal(w.count('kills'), 2);
});

test('two lines of one match in one batch, both above the newest, both enter', async () => {
  const w = setup();
  const s = NA_START;
  assert.equal(await w.post('kills', { rows: [[w.now - 10 * MIN, '1-1', 1, 1, 1, 1, s, 1]] }), 200);
  assert.equal(await w.post('kills', {
    rows: [[w.now - 5 * MIN, '1-1', 2, 2, 2, 2, s, 2], [w.now, '1-1', 3, 3, 3, 3, s, 3]]
  }), 200);
  assert.equal(w.count('kills'), 3);
});

test('a request with 18 matches stays far under 50 queries', async () => {
  const w = setup();
  const ms = [];
  for (const r of [1, 2]) for (let i = 1; i <= 9; i++) ms.push(match(r + '-' + i));
  const before = w.ran.length;
  assert.equal(await w.post(US, body(ms)), 200);
  assert.equal(JSON.parse(await w.last.text()).applied.length, 18);
  // ran holds bound statements only: claim, 18 upserts, kills, rebuild.
  assert.ok(w.ran.length - before < 50, String(w.ran.length - before));
  // The same again: every upsert loses, and the one extra read is for the log.
  assert.equal(await w.post(US, body(ms)), 200);
  assert.ok(w.ran.length - before < 50 + 21);
});

test('the newest line of a match is looked up by the table key', async () => {
  const w = setup();
  await push(w, US, '1-1', [1, 1, 1]);
  const q = w.ran.find((s) => /INSERT OR IGNORE INTO kills/.test(s.q));
  const plan = w.sql.prepare('EXPLAIN QUERY PLAN ' + q.q).all(...q.args).map((p) => p.detail).join('; ');
  assert.match(plan, /SEARCH \w+ USING PRIMARY KEY \(match=\?/);
  assert.doesNotMatch(plan, /SCAN (kills|o)\b/);
});

// Cloudflare's Cache API, as much as the Worker uses of it.
function fakeCaches() {
  const store = new Map();
  const puts = [];
  return {
    store, puts,
    default: {
      // A hit comes back with another max-age than the one stored.
      match: async (k) => {
        if (!store.has(k)) return undefined;
        const hit = store.get(k).clone();
        hit.headers.set('cache-control', 'public, max-age=14400');
        return hit;
      },
      put: async (k, r) => { puts.push(k); store.set(k, r); }
    }
  };
}

test('GET /api/latest: 503 with no rows, 503 past 10 minutes, 200 at 9, nothing older than 2 h', async () => {
  const w = setup();
  assert.equal((await w.get('/api/latest')).status, 503);
  await push(w, US, '1-1', [1, 1, 1]);
  w.advance(9 * MIN);
  const r = await w.get('/api/latest');
  assert.equal(r.status, 200);
  const j = JSON.parse(r.body);
  assert.equal(j.at, Math.floor((w.now - 9 * MIN) / 1000));
  assert.deepEqual(Object.keys(j.matches[0]), ['id', 'start', 'score', 'at', 'by', 'v', 'body']);
  assert.equal(j.matches[0].by, US);
  assert.equal(r.headers.get('cache-control'), 'public, max-age=5');
  assert.equal(r.headers.get('x-content-type-options'), 'nosniff');
  assert.equal(r.headers.get('content-type'), 'application/json');
  assert.ok(![...r.headers.keys()].some((k) => k.startsWith('access-control-')));
  w.advance(2 * MIN);
  assert.equal((await w.get('/api/latest')).status, 503, '11 minutes');

  // A match 3 hours old does not appear beside a fresh one.
  const w2 = setup();
  await push(w2, US, '1-1', [1, 1, 1]);
  w2.advance(3 * 3600e3);
  await push(w2, US, '1-2', [1, 1, 1]);
  const ids = JSON.parse((await w2.get('/api/latest')).body).matches.map((m) => m.id);
  assert.deepEqual(ids, ['1-2']);
});

test('GET /api/latest gives back the live part that was sent', async () => {
  const w = setup();
  const m = match('2-3');
  await w.post(EU, body([m]));
  const j = JSON.parse((await w.get('/api/latest')).body);
  assert.deepEqual(j.matches[0].body, JSON.parse(m.gz));
  assert.equal(j.matches[0].v, 2);
  assert.equal(j.matches[0].id, '2-3');
});

test('GET /api/latest is cached under one key whatever the query, and a 503 is not', async () => {
  const w = setup();
  const real = globalThis.caches;
  globalThis.caches = fakeCaches();
  try {
    const waited = [];
    const ctx = { waitUntil: (p) => waited.push(p) };
    assert.equal((await w.get('/api/latest', 'GET', ctx)).status, 503);
    await Promise.all(waited);
    assert.equal(globalThis.caches.puts.length, 0, 'a 503 is not kept');
    await push(w, US, '1-1', [1, 1, 1]);
    assert.equal((await w.get('/api/latest?x=' + Math.random(), 'GET', ctx)).status, 200);
    await Promise.all(waited);
    assert.deepEqual(globalThis.caches.puts, ['https://wvwrelink.com/api/latest']);
    // The copy answers: the table is emptied and the answer stands.
    w.sql.exec('DELETE FROM latest');
    const again = await w.get('/api/latest?x=1', 'GET', ctx);
    assert.equal(again.status, 200);
    assert.equal(again.headers.get('cache-control'), 'public, max-age=5', 'a hit keeps the route\'s max-age');
    assert.equal(globalThis.caches.puts.length, 1);
  } finally {
    globalThis.caches = real;
  }
});

test('GET /api/latest/summary: {} with no rows, then id: start, score, at, by', async () => {
  const w = setup();
  const r0 = await w.get('/api/latest/summary');
  assert.equal(r0.status, 200);
  assert.equal(r0.body, '{}');
  await push(w, US, '1-1', [1, 2, 3]);
  const r = await w.get('/api/latest/summary');
  assert.equal(r.headers.get('cache-control'), 'public, max-age=5');
  assert.deepEqual(JSON.parse(r.body), { '1-1': { start: NA_START, score: 6, at: Math.floor(w.now / 1000), by: US } });
  w.advance(11 * MIN);
  assert.equal((await w.get('/api/latest/summary')).status, 200, 'the summary never says 503');
  w.advance(3 * 3600e3);
  assert.equal((await w.get('/api/latest/summary')).body, '{}');

  const real = globalThis.caches;
  globalThis.caches = fakeCaches();
  try {
    const kept = await w.get('/api/latest/summary?x=1', 'GET', { waitUntil() {} });
    await new Promise((r) => setImmediate(r));
    assert.deepEqual(globalThis.caches.puts, ['https://wvwrelink.com/api/latest/summary']);
    const hit = await w.get('/api/latest/summary?x=2', 'GET', { waitUntil() {} });
    assert.equal(hit.headers.get('cache-control'), 'public, max-age=5', 'a hit keeps the route\'s max-age');
    assert.equal(hit.body, kept.body);
  } finally {
    globalThis.caches = real;
  }
});

test('the reads take GET only', async () => {
  const w = setup();
  assert.equal((await w.get('/api/latest', 'POST')).status, 405);
  assert.equal((await w.get('/api/latest/summary', 'POST')).status, 405);
});
