// The Supabase reader (supabase/): its rules, then what it builds against the
// Worker's own entrance, and the function's gate with Deno and fetch stubbed.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { fakeD1 } from '../../worker-fakes/fake-d1.mjs';
import { postSigned, signHeaders } from '../../worker-fakes/signed.mjs';
import { fakeLive } from '../worker/harness.mjs';
import {
  REGIONS, regionFor, checkMatch, checkRead, checkSummaryBody, pickNewer, buildMessages, sign, sameSecret, handle, boardOf,
  splitMatch, MAX_MESSAGE
} from '../../../supabase/reader.mjs';
import worker from '../../../worker/index.mjs';
import { prng } from '../prng.mjs';

// The first message: the live parts, when there are any.
const buildBody = async (ms, summary) => (await buildMessages(ms, summary))[0] ?? null;

// 2026-10-03 is a Saturday: the NA week began 02:00Z, 10 hours before this clock.
const NOW = Date.parse('2026-10-03T12:00:00Z');
const NA_START = '2026-10-03T02:00:00Z';
const EU_START = '2026-10-02T18:00:00Z';
const SECRET = { 'us-east-1': 'a'.repeat(128), 'eu-central-1': 'b'.repeat(128) };

// A match shaped like the game API's, with room for overrides.
function apiMatch(id = '1-1', o = {}) {
  const eu = id[0] === '2';
  const w = eu ? [2001, 2002, 2003] : [1001, 1002, 1003];
  const trio = (a, b, c) => ({ red: a, blue: b, green: c });
  const map = (type, k) => ({
    id: 38, type, scores: trio(1, 2, 3), bonuses: [{ type: 'Bloodlust', owner: 'Red' }],
    objectives: [{ id: '38-6', owner: 'Green', last_flipped: '2026-10-03T11:00:00Z', claimed_by: 'ABCD-12-ef' }],
    deaths: trio(1, 1, 1), kills: trio(k, k, k)
  });
  return {
    id, start_time: eu ? EU_START : NA_START, end_time: '2026-10-10T01:58:00Z',
    scores: trio(...(o.scores || [1000, 2000, 3000])), worlds: trio(...w),
    all_worlds: { red: [w[0], w[0] + 10000], blue: [w[1]], green: [w[2]] },
    deaths: trio(5, 6, 7), kills: trio(8, 9, 10), victory_points: trio(1, 2, 3),
    skirmishes: [{ id: 1, scores: trio(1, 2, 3), map_scores: [{ type: 'Center', scores: trio(1, 2, 3) }] }],
    maps: [map('Center', 10), map('RedHome', 20), map('BlueHome', 30), map('GreenHome', 40)],
    ...o.over
  };
}

test('a match of the game API passes, with the sums the Worker wants', () => {
  const m = checkMatch(apiMatch('1-1'), NOW);
  assert.equal(m.score, 6000);
  assert.deepEqual(m.kills, [30, 60, 90, 120]);
  assert.equal(m.start, Date.parse(NA_START));
  assert.ok(checkMatch(apiMatch('2-3'), NOW));
});

test('a damaged or strange match is left out, the others go on', () => {
  const bad = {
    'not an object': 'x',
    'null': null,
    'id out of range': apiMatch('1-1', { over: { id: '1-10' } }),
    'start not a reset': apiMatch('1-1', { over: { start_time: '2026-10-03T03:00:00Z' } }),
    'EU week on an NA match': apiMatch('1-1', { over: { start_time: EU_START } }),
    'start in the future': apiMatch('1-1', { scores: [0, 0, 0], over: { start_time: '2026-10-10T02:00:00Z' } }),
    'start two weeks old': apiMatch('1-1', { scores: [0, 0, 0], over: { start_time: '2026-09-19T02:00:00Z' } }),
    'team id of the other side': apiMatch('1-1', { over: { worlds: { red: 2001, blue: 1002, green: 1003 } } }),
    'NA team ids on an EU match': apiMatch('2-1', { over: { worlds: { red: 1001, blue: 1002, green: 1003 } } }),
    'NA linked ids on an EU match': apiMatch('2-1', { over: { all_worlds: { red: [2001, 11001], blue: [2002], green: [2003] } } }),
    'worlds null': apiMatch('1-1', { over: { worlds: null } }),
    'kills missing': apiMatch('1-1', { over: { kills: undefined } }),
    'kills null': apiMatch('1-1', { over: { kills: null } }),
    'negative score': apiMatch('1-1', { scores: [-1, 2, 3] }),
    'fractional kills': apiMatch('1-1', { over: { kills: { red: 1.5, blue: 1, green: 1 } } }),
    'score a week cannot hold': apiMatch('1-1', { scores: [9e6, 0, 0] }),
    'free text in a string': apiMatch('1-1', { over: { extra: '<img src=x onerror=1>' } }),
    'text in a key': apiMatch('1-1', { over: { 'a b': 1 } }),
    'a map missing': apiMatch('1-1', { over: { maps: apiMatch('1-1').maps.slice(1) } }),
    'a fifth map': apiMatch('1-1', { over: { maps: [...apiMatch('1-1').maps, apiMatch('1-1').maps[0]] } }),
    'maps missing': apiMatch('1-1', { over: { maps: undefined } })
  };
  for (const [what, m] of Object.entries(bad)) assert.equal(checkMatch(m, NOW), null, what);
  const r = checkRead([apiMatch('1-1'), bad['negative score'], null, bad['worlds null'], apiMatch('1-1'), apiMatch('2-1')], NOW);
  assert.deepEqual(r.matches.map((m) => m.id), ['1-1', '2-1']);
  assert.equal(r.dropped, 4);
  for (const what of [null, {}, [], 'x', new Array(19).fill(apiMatch())]) assert.equal(checkRead(what, NOW), 'shape');
});

test('only what is newer than the Worker holds is sent', () => {
  const ms = ['1-1', '1-2', '1-3', '1-4'].map((id, i) => checkMatch(apiMatch(id, { scores: [1000 + i, 0, 0] }), NOW));
  const week = Date.parse(NA_START);
  const summary = checkSummaryBody({
    '1-1': { start: week, score: 1000, extra: 1 },  // same week, same score: nothing new
    '1-2': { start: week, score: 5000 },            // Worker ahead
    '1-3': { start: week + 7 * 86400e3, score: 1 }, // Worker on a later week: never goes back
    '1-4': { start: week - 7 * 86400e3, score: 9e6 } // a new week beats any old score
  });
  assert.deepEqual(pickNewer(ms, summary).map((m) => m.id), ['1-4']);
  assert.deepEqual(pickNewer(ms, {}).map((m) => m.id), ['1-1', '1-2', '1-3', '1-4']);
  assert.equal(pickNewer([checkMatch(apiMatch('1-1', { scores: [1001, 0, 0] }), NOW)], { '1-1': { start: week, score: 1000 } }).length, 1);
  for (const bad of [null, [], { 'x': { start: 1, score: 1 } }, { '1-1': { start: 'a', score: 1 } }, { '1-1': null }]) {
    assert.equal(checkSummaryBody(bad), null);
  }
});

// The Worker's door with the reader's secrets, clock held at NOW.
function door(now = NOW) {
  const { sql, DB } = fakeD1();
  const env = { DB, INGEST_LATEST_SUPA_US: SECRET['us-east-1'], INGEST_LATEST_SUPA_EU: SECRET['eu-central-1'] };
  env.LIVE = fakeLive(undefined, { env }).ns;
  return {
    sql,
    async push(region, body, t = Math.floor(now / 1000)) {
      const { source } = REGIONS[region];
      const path = '/api/ingest/' + source;
      const sig = await sign(SECRET[region], String(t), path, body);
      const r = await postSigned(env, now, path, body, { 'x-wvw-time': String(t), 'x-wvw-sig': sig });
      return { status: r.status, text: await r.text() };
    },
    async get(path) {
      const real = Date.now;
      Date.now = () => now;
      try {
        const r = await worker.fetch(new Request('https://wvwrelink.com' + path), env, {});
        return { status: r.status, text: await r.text() };
      } finally {
        Date.now = real;
      }
    }
  };
}

test('what the reader builds is accepted by the Worker, each region at its own door', async () => {
  const w = door();
  const read = checkRead([apiMatch('1-1'), apiMatch('1-2'), apiMatch('2-1')], NOW);
  const built = await buildBody(read.matches);
  assert.equal(built.count, 3);
  const r = await w.push('us-east-1', built.body);
  assert.equal(r.status, 200, r.text);
  assert.deepEqual(JSON.parse(r.text).applied, ['1-1', '1-2', '2-1']);
  const row = w.sql.prepare("SELECT reader, score, raw FROM latest WHERE id = '1-1'").get();
  assert.equal(row.reader, 'latest-supa-us');
  assert.equal(row.score, 6000);
  assert.equal(row.raw, new TextEncoder().encode(read.matches[0].live).length);
  // Same read again: its own score is no longer newer, so nothing is built.
  const again = pickNewer(read.matches, { '1-1': { start: read.matches[0].start, score: 6000 } });
  assert.deepEqual(again.map((m) => m.id), ['1-2', '2-1']);
  const eu = await buildBody(again.filter((m) => m.id === '2-1'));
  const r2 = await w.push('eu-central-1', eu.body, Math.floor(NOW / 1000) + 1);
  assert.equal(r2.status, 200, r2.text);
  assert.equal(await buildBody([]), null);
});

test('the reader\'s limits are the Worker\'s: at the edge both take it, one step past both refuse', async (t) => {
  const send = async (matches, at = NOW, part = 0) => {
    const msg = (await buildMessages(matches))[part];
    return door(at).push('us-east-1', msg.body);
  };
  const takes = async (matches, at, part) => {
    const r = await send(matches, at, part);
    assert.equal(r.status, 200, r.text);
  };
  // The Worker's answer says nothing; why it refused is in its log line.
  const log = t.mock.method(console, 'log', () => {});
  const refuses = async (why, matches, at, part) => {
    const r = await send(matches, at, part);
    assert.deepEqual([r.status, JSON.parse(log.mock.calls.at(-1).arguments[0]).why], [422, why]);
  };

  // A week that starts just ahead of the clock.
  const early = Date.parse(NA_START) - 300e3;
  const fresh = apiMatch('1-1', { scores: [0, 0, 0] });
  await takes([checkMatch(fresh, early)], early);
  assert.equal(checkMatch(fresh, early - 1), null);
  await refuses('start', [checkMatch(fresh, early)], early - 1);

  // A count.
  const counted = (n) => {
    const m = apiMatch('1-1');
    m.maps[0].kills = { red: n, blue: 0, green: 0 };
    return m;
  };
  const most = checkMatch(counted(1e7), NOW);
  await takes([most]);
  assert.equal(checkMatch(counted(1e7 + 1), NOW), null);
  await refuses('counts', [{ ...most, kills: [1e7 + 1, ...most.kills.slice(1)] }]);

  // The history's bytes: the finished skirmish padded to the size asked.
  const sized = (bytes) => {
    const s = { id: 1, scores: { red: 1, blue: 2, green: 3 }, pad: [] };
    const short = () => bytes - JSON.stringify([s]).length;
    while (short() > 140) s.pad.push('a'.repeat(64));
    s.pad.push('a'.repeat(32));
    s.pad.push('a'.repeat(short() - 3));
    return apiMatch('1-1', { over: { skirmishes: [s, { id: 2, scores: s.scores }] } });
  };
  const full = checkMatch(sized(64 * 1024), NOW);
  assert.equal(full.hist?.length, 64 * 1024);
  await takes([full], NOW, 1);
  assert.equal(checkMatch(sized(64 * 1024 + 1), NOW).hist, null);
  await refuses('hist', [{ ...full, hist: full.hist.replace('"a', '"aa') }], NOW, 1);
});

test('a signature made with the other region\'s secret is refused', async () => {
  const built = await buildBody(checkRead([apiMatch('1-1')], NOW).matches);
  const t = Math.floor(NOW / 1000);
  const path = '/api/ingest/' + REGIONS['us-east-1'].source;
  assert.equal(await sign(SECRET['us-east-1'], String(t), path, built.body),
    signHeaders(SECRET['us-east-1'], t, path, built.body)['x-wvw-sig']);
  const sig = await sign(SECRET['eu-central-1'], String(t), path, built.body);
  const { DB } = fakeD1();
  const r = await postSigned({ DB, INGEST_LATEST_SUPA_US: SECRET['us-east-1'] }, NOW, path, built.body,
    { 'x-wvw-time': String(t), 'x-wvw-sig': sig });
  assert.equal(r.status, 401);
});

test('the secret and the door come from where the function runs, and the call must agree', () => {
  assert.equal(regionFor('us-east-1', 'us-east-1'), REGIONS['us-east-1']);
  assert.equal(regionFor('eu-central-1', 'eu-central-1'), REGIONS['eu-central-1']);
  for (const [sb, x] of [['us-east-1', 'eu-central-1'], ['eu-central-1', null], [undefined, 'us-east-1'],
    ['ap-southeast-1', 'ap-southeast-1'], ['constructor', 'constructor'], ['', '']]) assert.equal(regionFor(sb, x), null);
});

test('the secret comparison tells equal from different, whatever the lengths', async () => {
  assert.equal(await sameSecret('abc', 'abc'), true);
  for (const [a, b] of [['abc', 'abd'], ['', 'abc'], ['abc', ''], ['a'.repeat(500), 'a'.repeat(128)]]) {
    assert.equal(await sameSecret(a, b), false);
  }
});

// The function, called directly with an environment of its own.
function loadHandler(env) {
  env = { SB_REGION: 'eu-central-1', ...env };
  return (req) => handle(req, (k) => env[k]);
}

test('the function answers 404, empty, before it reads anything, unless the call is right', async () => {
  const LOCK = 'k'.repeat(128);
  const handler = loadHandler({ READER_KEY: LOCK, INGEST_LATEST_SUPA_US: SECRET['us-east-1'], INGEST_LATEST_SUPA_EU: SECRET['eu-central-1'] });
  const realFetch = globalThis.fetch;
  const realNow = Date.now;
  const urls = [];
  let pushed = null;
  Date.now = () => NOW;
  globalThis.fetch = async (url, init = {}) => {
    urls.push(String(url));
    if (String(url).startsWith('https://api.guildwars2.com/')) return new Response(JSON.stringify([apiMatch('1-1'), apiMatch('2-1')]));
    if (String(url) === 'https://wvwrelink.com/api/latest/summary') {
      return new Response(JSON.stringify({ '1-1': { start: Date.parse(NA_START), score: 6000, at: 1, by: 'x' } }));
    }
    pushed = { url: String(url), headers: init.headers, body: init.body };
    return new Response('{"applied":["2-1"]}');
  };
  const call = (headers, method = 'POST') => handler(new Request('https://x.supabase.co/functions/v1/reader', { method, headers }));
  try {
    for (const [what, headers, method] of [
      ['no key', { 'x-region': 'eu-central-1' }],
      ['wrong key', { 'x-wvw-key': 'z'.repeat(128), 'x-region': 'eu-central-1' }],
      ['key in the wrong place', { 'x-region': 'eu-central-1', authorization: 'Bearer ' + LOCK }],
      ['GET', { 'x-wvw-key': LOCK, 'x-region': 'eu-central-1' }, 'GET'],
      ['unknown region', { 'x-wvw-key': LOCK, 'x-region': 'ap-southeast-1' }],
      ['no region', { 'x-wvw-key': LOCK }],
      ['called for the US, ran in the EU', { 'x-wvw-key': LOCK, 'x-region': 'us-east-1' }],
      ['inherited name as region', { 'x-wvw-key': LOCK, 'x-region': 'constructor' }]
    ]) {
      const r = await call(headers, method);
      assert.equal(r.status, 404, what);
      assert.equal(await r.text(), '', what);
    }
    // No lock set, or a short one: a call without a key, or with the short one, finds nothing either.
    for (const READER_KEY of [undefined, '', 'k'.repeat(63)]) {
      const open = loadHandler({ READER_KEY, INGEST_LATEST_SUPA_EU: SECRET['eu-central-1'] });
      const headers = { 'x-region': 'eu-central-1', ...(READER_KEY && { 'x-wvw-key': READER_KEY }) };
      assert.equal((await open(new Request('https://x.supabase.co/', { method: 'POST', headers }))).status, 404, 'lock: ' + READER_KEY);
    }
    assert.deepEqual(urls, []);

    const r = await call({ 'x-wvw-key': LOCK, 'x-region': 'eu-central-1' });
    assert.equal(r.status, 200);
    assert.deepEqual(urls, ['https://api.guildwars2.com/v2/wvw/matches?ids=all', 'https://wvwrelink.com/api/latest/summary',
      'https://wvwrelink.com/api/ingest/latest-supa-eu']);
    // Only 2-1 is newer than the Worker's copy, and the Worker takes it.
    const w = door();
    const t = Number(pushed.headers['x-wvw-time']);
    const check = await w.push('eu-central-1', pushed.body, t);
    assert.equal(check.status, 200);
    assert.deepEqual(JSON.parse(check.text).applied, ['2-1']);
  } finally {
    globalThis.fetch = realFetch;
    Date.now = realNow;
  }
});

test('the function fails with a generic answer when the game API is wrong', async () => {
  const LOCK = 'k'.repeat(128);
  const handler = loadHandler({ SB_REGION: 'us-east-1', READER_KEY: LOCK, INGEST_LATEST_SUPA_US: SECRET['us-east-1'] });
  const realFetch = globalThis.fetch;
  const seen = [];
  globalThis.fetch = async (url) => { seen.push(String(url)); return new Response('<html>nope</html>'); };
  const log = console.log;
  const lines = [];
  console.log = (s) => lines.push(String(s));
  try {
    const r = await handler(new Request('https://x.supabase.co/', { method: 'POST', headers: { 'x-wvw-key': LOCK, 'x-region': 'us-east-1' } }));
    assert.equal(r.status, 500);
    assert.equal(await r.text(), '{"ok":false}\n');
    assert.deepEqual(seen, ['https://api.guildwars2.com/v2/wvw/matches?ids=all']);
    assert.deepEqual(lines, ['{"region":"us-east-1","failed":true}'], 'the failure is logged, and nothing of its text');
  } finally {
    globalThis.fetch = realFetch;
    console.log = log;
  }
});

// ---- What the function does with each thing the outside can get wrong.
const MAP_TYPES = ['Center', 'RedHome', 'BlueHome', 'GreenHome'];
const LOCK = 'k'.repeat(128);
const GAME = 'https://api.guildwars2.com/v2/wvw/matches?ids=all';

// Runs one call of the function in the US region with the network stubbed:
// `answers` maps a URL start to a Response (or a function giving one, or an Error to throw).
async function callReader(answers, env = {}, now = NOW) {
  const handler = loadHandler({ SB_REGION: 'us-east-1', READER_KEY: LOCK, INGEST_LATEST_SUPA_US: SECRET['us-east-1'], ...env });
  const realFetch = globalThis.fetch;
  const realNow = Date.now;
  const log = console.log;
  const asked = [];
  const lines = [];
  Date.now = () => now;
  console.log = (s) => lines.push(String(s));
  globalThis.fetch = async (url, init = {}) => {
    asked.push({ url: String(url), init });
    const key = Object.keys(answers).find((k) => String(url).startsWith(k));
    let a = key === undefined ? new Response('unexpected', { status: 500 }) : answers[key];
    if (typeof a === 'function') a = a(init);
    if (a instanceof Error) throw a;
    return a;
  };
  try {
    const r = await handler(new Request('https://x.supabase.co/', { method: 'POST', headers: { 'x-wvw-key': LOCK, 'x-region': 'us-east-1' } }));
    return { status: r.status, text: await r.text(), asked, lines };
  } finally {
    globalThis.fetch = realFetch;
    Date.now = realNow;
    console.log = log;
  }
}
const SUMMARY = 'https://wvwrelink.com/api/latest/summary';
const INGEST = 'https://wvwrelink.com/api/ingest/latest-supa-us';
const json = (x, init) => new Response(JSON.stringify(x), init);
const empty = () => json({});

test('the function: a game API that fails, lies or is too big gives a generic 502 and sends nothing', async () => {
  const ok = [apiMatch('1-1')];
  // A valid list padded with spaces to an exact size; a Response from a string carries no content-length.
  const padded = (bytes) => { const s = JSON.stringify(ok); return s + ' '.repeat(bytes - s.length); };
  const chunked = (bytes) => new Response(new ReadableStream({
    start(c) { const enc = new TextEncoder().encode(padded(bytes)); for (let i = 0; i < enc.length; i += 65536) c.enqueue(enc.subarray(i, i + 65536)); c.close(); }
  }));
  const cases = {
    'HTTP 503': [new Response('x', { status: 503 }), 502],
    'declared length past the cap': [new Response(JSON.stringify(ok), { headers: { 'content-length': String(4 * 1024 * 1024 + 1) } }), 502],
    'a stream one byte past the cap, no length': [chunked(4 * 1024 * 1024 + 1), 502],
    'a stream exactly at the cap is read': [chunked(4 * 1024 * 1024), 200],
    'JSON that is not a list': [json({ id: '1-1' }), 502],
    'an empty list': [json([]), 502],
    'nineteen entries': [json(new Array(19).fill(apiMatch('1-1'))), 502],
    'nothing the checks accept': [json([apiMatch('1-1', { scores: [-1, 0, 0] })]), 200]
  };
  for (const [what, [answer, want]] of Object.entries(cases)) {
    const r = await callReader({ [GAME]: answer, [SUMMARY]: empty, [INGEST]: () => json({ applied: [] }) });
    assert.equal(r.status, want, what);
    assert.equal(r.text, '{"ok":false}\n', what);
    if (want !== 200) assert.ok(!r.asked.some((a) => a.url === INGEST), what + ': nothing pushed');
  }
  const net = await callReader({ [GAME]: new Error('boom') });
  assert.equal(net.status, 500);
  assert.ok(net.lines.every((l) => !l.includes('boom')), 'the error text is not logged');
});

test('the function: ten matches with all 84 skirmishes, a body past 1 MiB, are read and sent, each history apart', async () => {
  const trio = (a, b, c) => ({ red: a, blue: b, green: c });
  const SEED = 6319;
  const rand = prng(SEED);
  const r9 = () => rand.int(9000);
  const skirmishes = Array.from({ length: 84 }, (_, i) => ({
    id: i + 1, scores: trio(r9(), r9(), r9()),
    map_scores: MAP_TYPES.map((type) => ({ type, scores: trio(r9(), r9(), r9()) }))
  }));
  const objectives = Array.from({ length: 40 }, (_, j) => ({
    id: '38-' + j, type: 'Camp', owner: 'Green', last_flipped: '2026-10-03T11:00:00Z', claimed_by: 'ABCDEF01-1234-5678-9ABC-DEF012345678',
    claimed_at: '2026-10-03T11:00:00Z', points_tick: 5, points_capture: 10, yaks_delivered: j
  }));
  const maps = MAP_TYPES.map((type, k) => ({
    id: 38, type, scores: trio(r9(), r9(), r9()), bonuses: [{ type: 'Bloodlust', owner: 'Red' }], objectives,
    deaths: trio(1, 1, 1), kills: trio(k + 1, k + 1, k + 1)
  }));
  const ids = ['1-1', '1-2', '1-3', '1-4', '1-5', '2-1', '2-2', '2-3', '2-4', '2-5'];
  const list = ids.map((id) => apiMatch(id, { over: { skirmishes, maps } }));
  const big = JSON.stringify(list, null, 2);
  assert.ok(big.length > 1024 * 1024, 'the body is past the old cap: ' + big.length + ' (seed ' + SEED + ')');
  // The NA week's last hour: skirmish 84 runs, 83 have finished.
  const late = Date.parse('2026-10-10T01:00:00Z');
  const r = await callReader({ [GAME]: new Response(big), [SUMMARY]: empty, [INGEST]: () => json({ applied: [] }) }, {}, late);
  assert.equal(r.status, 200, 'seed ' + SEED);
  const pushes = r.asked.filter((a) => a.url === INGEST);
  const entries = pushes.flatMap((p) => JSON.parse(new TextDecoder().decode(p.init.body).split('\n')[0]).matches);
  assert.ok(pushes.every((p) => p.init.body.length <= MAX_MESSAGE), 'each send is within the Worker\'s cap (seed ' + SEED + ')');
  const live = entries.filter((e) => e.live);
  const hist = entries.filter((e) => e.hist);
  assert.equal(live.length, 10);
  assert.equal(hist.length, 10);
  assert.ok(live.every((e) => e.live.bytes <= 64 * 1024) && hist.every((e) => e.hist.n === 83 && e.hist.bytes <= 64 * 1024),
    'each part is within the Worker\'s limits (seed ' + SEED + ')');
  assert.deepEqual(JSON.parse(r.lines.at(-1)), { region: 'us-east-1', sent: 10, hist: 10, messages: pushes.length, dropped: 0, status: 200 });
});

test('the function: the Worker\'s summary that fails, is too big or is the wrong shape gives 502 before any push', async () => {
  const game = json([apiMatch('1-1')]);
  const body = JSON.stringify({ '1-1': { start: 1, score: 1 } });
  const big = body + ' '.repeat(64 * 1024 + 1 - body.length);
  const cases = {
    'HTTP 500': new Response('x', { status: 500 }),
    'a summary over 64 KiB': new Response(big),
    'a summary that is a list': json([]),
    'an id that is no match': json({ 'x-1': { start: 1, score: 1 } }),
    'a score that is no integer': json({ '1-1': { start: 1, score: 'a' } }),
    'JSON null': new Response('null')
  };
  // Exactly 64 KiB of a valid summary is still read.
  const exact = await callReader({ [GAME]: () => game.clone(), [SUMMARY]: new Response(big.slice(0, -1)), [INGEST]: () => json({}) });
  assert.equal(exact.status, 200);
  for (const [what, answer] of Object.entries(cases)) {
    const r = await callReader({ [GAME]: () => game.clone(), [SUMMARY]: answer });
    assert.equal(r.status, 502, what);
    assert.ok(!r.asked.some((a) => a.url === INGEST), what);
  }
});

test('the function: nothing new is the normal quiet answer, 200 and no push, with the counts logged', async () => {
  const have = { '1-1': { start: Date.parse(NA_START), score: 6000 } };
  const r = await callReader({ [GAME]: json([apiMatch('1-1'), apiMatch('1-2', { scores: [-1, 0, 0] })]), [SUMMARY]: json(have) });
  assert.equal(r.status, 200);
  assert.ok(!r.asked.some((a) => a.url === INGEST));
  assert.deepEqual(JSON.parse(r.lines[0]), { region: 'us-east-1', sent: 0, dropped: 1 });
});

test('the function: the Worker refusing the push is a 502, accepting it a 200, and the push is signed for the reader\'s own door', async () => {
  const send = async (status) => {
    let pushed;
    const r = await callReader({
      [GAME]: json([apiMatch('1-1'), apiMatch('1-2')]), [SUMMARY]: empty,
      [INGEST]: (init) => { pushed = init; return new Response('{}', { status }); }
    });
    return { r, pushed };
  };
  for (const status of [400, 401, 409, 413, 422, 500]) assert.equal((await send(status)).r.status, 502, 'worker said ' + status);
  const good = await send(200);
  assert.equal(good.r.status, 200);
  assert.deepEqual(JSON.parse(good.r.lines.at(-1)), { region: 'us-east-1', sent: 2, hist: 0, messages: 1, dropped: 0, status: 200 });
  const t = good.pushed.headers['x-wvw-time'];
  assert.equal(good.pushed.headers['x-wvw-sig'], await sign(SECRET['us-east-1'], t, '/api/ingest/latest-supa-us', good.pushed.body));
  assert.ok(good.r.lines.every((l) => !l.includes(SECRET['us-east-1']) && !l.includes(LOCK)));
});

test('the function: a signing secret that is missing or short is a 500 before the game API is asked', async () => {
  for (const [what, secret] of [['missing', undefined], ['empty', ''], ['63 characters', 'a'.repeat(63)]]) {
    const r = await callReader({ [GAME]: json([apiMatch('1-1')]) }, { INGEST_LATEST_SUPA_US: secret });
    assert.equal(r.status, 500, what);
    assert.equal(r.text, '{"ok":false}\n', what);
    assert.deepEqual(r.asked, [], what);
  }
  // 64 is enough; the lock itself must be 64 too, or the function does not exist.
  assert.equal((await callReader({ [GAME]: json([]) }, { INGEST_LATEST_SUPA_US: 'a'.repeat(64) })).status, 502);
  const short = await callReader({ [GAME]: json([]) }, { READER_KEY: 'k'.repeat(63) });
  assert.equal(short.status, 404);
  assert.deepEqual(short.asked, []);
});

test('a match out of shape or too big is left out alone, the rest of the read goes on', async () => {
  const a = apiMatch('1-1');
  const edit = (f) => { const m = apiMatch('1-1'); f(m); return m; };
  // Values counted as the reader counts them: the match, every key's value, every array item.
  const count = (x) => (x !== null && typeof x === 'object' ? 1 + Object.values(x).reduce((n, v) => n + count(v), 0) : 1);
  const valuesTo20000 = 20000 - count({ ...a, pad: [] });
  const bad = {
    'world id as a string': edit((m) => { m.worlds.red = '1001'; }),
    'null where a count goes': edit((m) => { m.kills.red = null; }),
    'boolean where a count goes': edit((m) => { m.deaths.blue = true; }),
    'start_time with milliseconds': edit((m) => { m.start_time = '2026-10-03T02:00:00.000Z'; }),
    'start_time with minutes': edit((m) => { m.start_time = '2026-10-03T02:30:00Z'; }),
    'all_worlds missing': edit((m) => { delete m.all_worlds; }),
    'all_worlds with an empty side': edit((m) => { m.all_worlds.green = []; }),
    'all_worlds with five ids': edit((m) => { m.all_worlds.red = [1001, 1002, 1003, 1004, 1005]; }),
    'a map without kills': edit((m) => { delete m.maps[2].kills; }),
    'two maps of one type': edit((m) => { m.maps[1] = { ...m.maps[0] }; }),
    'nested 9 levels': edit((m) => { let o = m; for (let i = 0; i < 9; i++) o = o.n = {}; }),
    'one value past 20000': edit((m) => { m.pad = new Array(valuesTo20000 + 1).fill(1); }),
    'live part past 64 KiB': edit((m) => { m.pad = Array.from({ length: 1100 }, (_, i) => 'a'.repeat(60) + i); })
  };
  for (const [what, m] of Object.entries(bad)) assert.equal(checkMatch(m, NOW), null, what);
  // The edges the other way: these still pass.
  const fine = {
    'nested 8 levels': edit((m) => { let o = m; for (let i = 0; i < 8; i++) o = o.n = {}; }),
    'four ids on a side': edit((m) => { m.all_worlds.red = [1001, 1002, 1003, 11001]; }),
    'exactly 20000 values': edit((m) => { m.pad = new Array(valuesTo20000).fill(1); })
  };
  for (const [what, m] of Object.entries(fine)) assert.ok(checkMatch(m, NOW), what);
  const r = checkRead([a, ...Object.values(bad).slice(0, 3), apiMatch('1-2')], NOW);
  assert.deepEqual(r.matches.map((m) => m.id), ['1-1', '1-2']);
  assert.equal(r.dropped, 3);
});

test('a match is split: the live part keeps only the running skirmish, the history the finished ones', () => {
  const sk = (n) => Array.from({ length: n }, (_, i) => ({ id: i + 1, scores: { red: i, blue: 0, green: 0 }, map_scores: [] }));
  const m = checkMatch(apiMatch('1-1', { over: { skirmishes: sk(6) } }), NOW);
  assert.equal(m.n, 5);
  assert.deepEqual(JSON.parse(m.hist), sk(5));
  const live = JSON.parse(m.live);
  assert.deepEqual(live.skirmishes, [sk(6)[5]]);
  assert.deepEqual({ ...live, skirmishes: sk(6) }, apiMatch('1-1', { over: { skirmishes: sk(6) } }), 'nothing else is touched');
  // Skirmish 1 running: nothing finished, no history.
  assert.deepEqual([checkMatch(apiMatch('1-2'), NOW).n, checkMatch(apiMatch('1-2'), NOW).hist], [0, null]);
  // A list the Worker would refuse is not split: whole in the live part, no history.
  const start = Date.parse(NA_START);
  for (const [what, list] of [['a gap', [sk(3)[0], sk(3)[2]]], ['one not begun', sk(7)], ['not a list', null], ['an empty list', []]]) {
    const parts = splitMatch({ id: '1-1', skirmishes: list }, start, NOW);
    assert.deepEqual([parts.hist, parts.n, JSON.parse(parts.live).skirmishes], [null, 0, list], what);
  }
  // A live part past 64 KiB leaves the match out; a history past it only the history.
  const big = Array.from({ length: 6 }, (_, i) => ({ id: i + 1, pad: new Array(i < 5 ? 1750 : 1).fill(1234567) }));
  const h = checkMatch(apiMatch('1-1', { over: { skirmishes: big } }), NOW);
  assert.deepEqual([h.hist, h.n], [null, 0]);
  assert.ok(JSON.parse(h.live).skirmishes.length === 1);
});

test('the history goes only when the Worker holds fewer finished skirmishes, and the Worker\'s summary says how many', async () => {
  const sk = (n) => Array.from({ length: n }, (_, i) => ({ id: i + 1, scores: { red: i, blue: 0, green: 0 }, map_scores: [] }));
  const read = (n, score = 6000) => checkRead([
    apiMatch('1-1', { scores: [score - 5000, 2000, 3000], over: { skirmishes: sk(n + 1) } }),
    apiMatch('1-2', { over: { skirmishes: sk(n + 1) } })
  ], NOW).matches;
  const w = door();
  const summary = async () => checkSummaryBody(JSON.parse((await w.get('/api/latest/summary')).text));
  // [kind, [id, n of its history or null]] of each message.
  const plan = async (ms, have) => (await buildMessages(ms, have)).map((m) => [m.kind, head(m).matches.map((e) => [e.id, e.hist ? e.hist.n : null])]);
  const send = async (ms, have, t) => {
    for (const [i, m] of (await buildMessages(ms, have)).entries()) assert.equal((await w.push('us-east-1', m.body, t + i)).status, 200);
  };
  const t = Math.floor(NOW / 1000);
  // Nothing held: the live parts, then the histories apart.
  assert.deepEqual(await plan(pickNewer(read(4), await summary()), await summary()),
    [['live', [['1-1', null], ['1-2', null]]], ['history', [['1-1', 4], ['1-2', 4]]]]);
  await send(pickNewer(read(4), await summary()), await summary(), t);
  assert.deepEqual(await summary(), {
    '1-1': { start: Date.parse(NA_START), score: 6000, hist: 4 }, '1-2': { start: Date.parse(NA_START), score: 6000, hist: 4 }
  });
  // The score rose, the skirmish did not turn: the live part alone.
  assert.deepEqual(await plan(pickNewer(read(4, 6100), await summary()), await summary()), [['live', [['1-1', null]]]]);
  await send(pickNewer(read(4, 6100), await summary()), await summary(), t + 2);
  // The skirmish turned and the score of 1-2 stood still: its history goes, its live part does not.
  assert.deepEqual(await plan(pickNewer(read(5, 6100), await summary()), await summary()), [['history', [['1-1', 5], ['1-2', 5]]]]);
  await send(pickNewer(read(5, 6100), await summary()), await summary(), t + 3);
  assert.deepEqual(Object.values(await summary()).map((e) => e.hist), [5, 5]);
  assert.deepEqual(await buildMessages(pickNewer(read(5, 6100), await summary()), await summary()), [], 'nothing new at all');
  // A summary with a hist that is no count is taken as none: the history goes again.
  assert.deepEqual(checkSummaryBody({ '1-1': { start: 1, score: 1, hist: '5' } }), { '1-1': { start: 1, score: 1 } });
  // A summary with no hist at all is none too, from the first finished skirmish on.
  assert.deepEqual(await plan(read(1), { '1-1': { start: Date.parse(NA_START), score: 6000 }, '1-2': { start: Date.parse(NA_START), score: 6000 } }),
    [['history', [['1-1', 1], ['1-2', 1]]]]);
  // A Worker on a later week never gets this week's history.
  const later = { '1-1': { start: Date.parse(NA_START) + 7 * 86400e3, score: 1, hist: 0 } };
  assert.equal(pickNewer(read(5).slice(0, 1), later).length, 0);
});

test('every message stays under the Worker\'s cap: the live parts first, in as many as they need, then the histories', async () => {
  const fake = (id, live, hist) => ({
    id, start: 1, scores: [1, 2, 3], kills: [1, 2, 3, 4], live: JSON.stringify({ id, pad: 'x'.repeat(live) }),
    hist: hist ? '[' + 'x'.repeat(hist) + ']' : null, n: hist ? 5 : 0
  });
  const ms = [];
  for (let i = 1; i <= 9; i++) ms.push(fake('1-' + i, 60000, 40000));
  for (let i = 1; i <= 9; i++) ms.push(fake('2-' + i, 60000, 0));
  const out = await buildMessages(ms);
  assert.ok(out.every((m) => m.body.length <= MAX_MESSAGE), out.map((m) => m.body.length).join(' '));
  const kinds = out.map((m) => m.kind);
  assert.deepEqual(kinds, [...kinds.filter((k) => k === 'live'), ...kinds.filter((k) => k === 'history')], 'the live ones first');
  const ids = (kind) => out.filter((m) => m.kind === kind).flatMap((m) => head(m).matches.map((e) => e.id));
  assert.deepEqual(ids('live'), ms.map((m) => m.id));
  assert.deepEqual(ids('history'), ms.slice(0, 9).map((m) => m.id));
  // Four live parts of 60 KB fill one message; six histories of 40 KB another.
  assert.deepEqual(out.map((m) => m.count), [4, 4, 4, 4, 2, 6, 3]);
});

// ---- board: the last finished skirmish, the running one and the VP, for the Worker's table.
const trio = (a, b, c) => ({ red: a, blue: b, green: c });
// NOW is 10 hours into the NA week: skirmish 6 runs.
const skirmishes = (n) => Array.from({ length: n }, (_, i) => ({ id: i + 1, scores: trio(10 * i, 20 * i, 30 * i), map_scores: [] }));
const head = (built) => JSON.parse(new TextDecoder().decode(built.body.subarray(0, built.body.indexOf(10))));

test('the reader sends the last finished skirmish, the running one and the VP, and the Worker keeps the finished one', async () => {
  const m = apiMatch('1-1', { over: { skirmishes: skirmishes(6), victory_points: trio(130, 110, 90) } });
  const built = await buildBody(checkRead([m, apiMatch('1-2')], NOW).matches);
  const [one, two] = head(built).matches;
  assert.deepEqual(one.vp, [130, 110, 90]);
  assert.deepEqual(one.skirmishes, [[5, 40, 80, 120], [6, 50, 100, 150]]);
  assert.deepEqual(two.skirmishes, [[1, 1, 2, 3]], 'skirmish 1 running: nothing finished yet');
  const w = door();
  const r = await w.push('us-east-1', built.body);
  assert.equal(r.status, 200, r.text);
  assert.deepEqual({ ...w.sql.prepare('SELECT match, skirmish, red, blue, green, vp_red, vp_blue, vp_green FROM board').get() },
    { match: '1-1', skirmish: 5, red: 40, blue: 80, green: 120, vp_red: 130, vp_blue: 110, vp_green: 90 });
  assert.equal(w.sql.prepare('SELECT count(*) n FROM board').get().n, 1);
});

test('skirmishes the Worker would refuse leave the match without them, and the match still goes', async () => {
  const edit = (f) => { const m = apiMatch('1-1', { over: { skirmishes: skirmishes(6) } }); f(m); return m; };
  const bad = {
    'no skirmishes': edit((m) => { delete m.skirmishes; }),
    'an empty list': edit((m) => { m.skirmishes = []; }),
    'a gap in the ids': edit((m) => { m.skirmishes.splice(4, 1); }),
    'an early skirmish missing': edit((m) => { m.skirmishes.splice(1, 1); }),
    'the last two out of order': edit((m) => { m.skirmishes.push(m.skirmishes.splice(4, 1)[0]); }),
    'the finished one with another id': edit((m) => { m.skirmishes[4].id = 4; }),
    'a skirmish that has not begun': edit((m) => { m.skirmishes = skirmishes(7); }),
    'a skirmish without scores': edit((m) => { delete m.skirmishes[5].scores; }),
    'a score as text': edit((m) => { m.skirmishes[4].scores.red = '1'; }),
    'a skirmish past 1000 a minute': edit((m) => { m.skirmishes[4].scores = trio(122001, 0, 0); }),
    'a null skirmish': edit((m) => { m.skirmishes[5] = null; }),
    'a vp past 60 a skirmish': edit((m) => { m.victory_points = trio(361, 0, 0); })
  };
  for (const [what, m] of Object.entries(bad)) {
    const ok = checkMatch(m, NOW);
    assert.ok(ok, what);
    assert.equal(ok.board, null, what);
  }
  const built = await buildBody(checkRead(Object.values(bad).map((m, i) => ({ ...m, id: '1-' + (i + 1) })), NOW).matches);
  assert.ok(head(built).matches.every((e) => !('vp' in e) && !('skirmishes' in e)));
  const w = door();
  assert.equal((await w.push('us-east-1', built.body)).status, 200);
  assert.equal(w.sql.prepare('SELECT count(*) n FROM board').get().n, 0);
  // The edges the other way: the largest skirmish score, and skirmish 7 five minutes before it begins.
  const big = edit((m) => { m.skirmishes[4].scores = trio(122000, 0, 0); });
  assert.deepEqual(checkMatch(big, NOW).board.skirmishes[0], [5, 122000, 0, 0]);
  assert.deepEqual(checkMatch(edit((m) => { m.victory_points = trio(360, 0, 0); }), NOW).board.vp, [360, 0, 0]);
  const start = Date.parse(NA_START);
  assert.equal(boardOf({ skirmishes: skirmishes(7), victory_points: trio(0, 0, 0) }, start, start + 12 * 3600e3 - 300e3 - 1), null);
  assert.ok(boardOf({ skirmishes: skirmishes(7), victory_points: trio(0, 0, 0) }, start, start + 12 * 3600e3 - 300e3));
});

// The recorded game answer of the tests' page (tests/e2e/data), near the end of both weeks.
function recorded() {
  const rec = JSON.parse(gunzipSync(readFileSync(new URL('../../e2e/data/recordings.json.gz', import.meta.url))));
  return { now: rec.recordedAt, body: rec.entries['https://api.guildwars2.com/v2/wvw/matches?ids=all'][2] };
}

test('the function: the live parts go alone and first, the histories in messages of their own, each within 256 KiB, and the Worker takes them all', async () => {
  const { now, body } = recorded();
  const pushes = [];
  const r = await callReader({
    [GAME]: new Response(body), [SUMMARY]: empty,
    [INGEST]: (init) => { pushes.push(init); return json({ applied: [] }); }
  }, {}, now);
  assert.equal(r.status, 200);
  const heads = pushes.map((p) => JSON.parse(new TextDecoder().decode(p.body).split('\n')[0]));
  assert.ok(pushes.length >= 2, String(pushes.length));
  for (const p of pushes) assert.ok(p.body.length <= 256 * 1024, 'a message within 256 KiB: ' + p.body.length);
  assert.deepEqual(heads[0].matches.map((e) => [e.id, !!e.live, !!e.hist]), JSON.parse(body).map((m) => [m.id, true, false]));
  const hists = heads.slice(1).flatMap((h) => h.matches);
  assert.ok(hists.every((e) => !e.live && e.hist), 'history messages carry no live part');
  assert.deepEqual(hists.map((e) => [e.id, e.hist.n]), JSON.parse(body).map((m) => [m.id, m.skirmishes.length - 1]));
  // Signed one second apart, so the replay guard takes each.
  const times = pushes.map((p) => Number(p.headers['x-wvw-time']));
  assert.deepEqual(times, times.map((_, i) => times[0] + i));
  // The real Worker takes a live message of the week's end and a history message near its cap.
  assert.ok(pushes[0].body.length > 150 * 1024, 'live message ' + pushes[0].body.length);
  assert.ok(Math.max(...pushes.slice(1).map((p) => p.body.length)) > 200 * 1024, 'history message');
  const w = door(now);
  for (const [i, p] of pushes.entries()) assert.equal((await w.push('us-east-1', p.body, times[i])).status, 200, 'message ' + i);
  assert.equal(w.sql.prepare('SELECT count(*) n FROM latest').get().n, 9);
  assert.deepEqual(w.sql.prepare('SELECT match, n FROM history ORDER BY match').all().map((x) => [x.match, x.n]),
    JSON.parse(body).map((m) => [m.id, m.skirmishes.length - 1]).sort());
  assert.deepEqual(JSON.parse(r.lines.at(-1)), { region: 'us-east-1', sent: 9, hist: 9, messages: pushes.length, dropped: 0, status: 200 });
});
