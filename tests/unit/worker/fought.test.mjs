// What each team killed and lost in a skirmish that ended: the row fightsEnded makes of two texts (worker/fights.mjs),
// its table and GET /api/fought/<1|2>.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fightsEnded, fightsNext } from '../../../worker/fights.mjs';
import { NA_WEEK, EU_WEEK, setup, SUPA_ENV, pushV2, liveOf, quiet, withCache } from './harness.mjs';

const MIN = 60;
const WEEK_MS = 7 * 86400e3;
// The turn into skirmish 55 of the harness's week, two hours after its clock.
const NEXT = NA_WEEK / 1000 + 54 * 7200;
const TEAMS = [11002, 11003, 11012];
const all = (n) => Array(24).fill(n);

// A body whose 24 counts are `list`, or `list` on each, in skirmish `id`.
function fought(list, id) {
  const c = Array.isArray(list) ? list : all(list);
  const team = (i) => ({ red: c[i], blue: c[i + 1], green: c[i + 2] });
  const maps = ['Center', 'RedHome', 'BlueHome', 'GreenHome'].map((type, i) => ({ type, objectives: [], kills: team(i * 6), deaths: team(i * 6 + 3) }));
  return { maps, skirmishes: [{ id }], all_worlds: { red: [1017, 11002, 1002], blue: [11003], green: [1012, 11012] } };
}

// The rows after each [epoch s, counts, skirmish, week] in turn, every body taking the place of the one before.
function ended(...bodies) {
  let text = null;
  const rows = [];
  for (const [at, list, id, week = NA_WEEK] of bodies) {
    const next = fightsNext(text, fought(list, id), week, at);
    const row = fightsEnded(text, next, week);
    if (row) rows.push(row);
    text = next;
  }
  return rows;
}
// A row's skirmish, one of its sums a map (the same in the six), and its stretch from the turn that ended 54.
const brief = (r) => [r[1], r[5] / 4, r[11] - NEXT, r[12] - NEXT];

test('a skirmish is the counts the next one began with less its own, by team, and the next one goes on from there', () => {
  // Each map its own hundreds, each team and kind its own units.
  const step = (k) => Array.from({ length: 24 }, (_, i) => 1000 + k * (100 * Math.floor(i / 6) + (i % 6)));
  const rows = ended([NEXT - 7200 - 20, step(0), 53], [NEXT - 7200 + 60, step(1), 54], [NEXT - 30, step(2), 54],
    [NEXT + 10, step(3), 55], [NEXT + 7200 - 10, step(5), 55], [NEXT + 7200 + 40, step(6), 56]);
  const sums = (k) => [0, 1, 2, 3, 4, 5].map((i) => k * (600 + 4 * i));
  assert.deepEqual(rows, [
    [NA_WEEK, 53, ...TEAMS, ...sums(0), NEXT - 7220, NEXT - 7200],
    [NA_WEEK, 54, ...TEAMS, ...sums(3), NEXT - 7200, NEXT + 10],
    [NA_WEEK, 55, ...TEAMS, ...sums(2), NEXT + 10, NEXT + 7200]
  ]);
});

test('the game still at the turn, a skirmish skipped: the row says what it covers', () => {
  const from = [NEXT - 7200, 10, 54];
  const one = (...bodies) => ended(from, ...bodies).map(brief);
  assert.deepEqual(one([NEXT - 20 * MIN, 15, 54], [NEXT + 7 * MIN, 20, 55]), [[54, 10, -7200, 7 * MIN]], 'the first after it is of the turn');
  assert.deepEqual(one([NEXT - 20 * MIN, 15, 54], [NEXT + 7 * MIN + 1, 20, 55]), [[54, 5, -7200, -20 * MIN]], 'neither is: up to its own last body');
  assert.deepEqual(one([NEXT - 20 * MIN, 15, 54], [NEXT + 7200 + 10, 20, 56]), [[54, 5, -7200, -20 * MIN]], 'none for the one skipped');
  // A body still of 54 after the turn ends nothing again.
  assert.equal(one([NEXT - 30, 15, 54], [NEXT + 60, 16, 55], [NEXT + 90, 17, 54], [NEXT + 120, 18, 55]).length, 1);
});

test('a map zeroed, and its old counts back: no row for the skirmishes they fall in, the true ones for the rest', () => {
  // `n` is the six counts of Center and `red` those of RedHome, both 440 as 54 ends.
  const H = 120 * MIN;
  const rows = (...bodies) => ended(...[[-H - 20, 400, 53, 400], [-H + 30, 401, 54, 400], [-2 * MIN, 430, 54, 440], ...bodies, [3 * H + 30, 999, 58]]
    .map(([at, n, id, red = 440]) => [NEXT + at, [...Array(6).fill(n), ...Array(6).fill(red), ...Array(12).fill(500)], id]))
    .map((r) => [r[1], r[5]]).slice(1);
  const on = [[H - 20, 460, 55], [H + 30, 461, 56], [2 * H - 20, 480, 56], [2 * H + 30, 481, 57], [3 * H - 20, 500, 57]];
  const end = [-20, 440, 54];
  const [r54, r55, r56, r57] = [[54, 80], [55, 20], [56, 20], [57, 20]];
  assert.deepEqual(rows(end, [30, 441, 55], ...on), [r54, r55, r56, r57]);
  assert.deepEqual(rows(end, [30, 441, 55], [60, 0, 55], [6 * MIN, 442, 55], ...on), [r54, r56, r57], 'zeroed just after the turn');
  assert.deepEqual(rows(end, [30, 0, 55], [6 * MIN, 442, 55], ...on), [r56, r57], 'on the first body of 55');
  assert.deepEqual(rows([-20, 0, 54], [30, 441, 55], ...on), [r56, r57], 'on the last body of 54, back at the turn');
  const zero = [[30, 441, 55], [90 * MIN, 0, 55], [H - 20, 3, 55]];
  assert.deepEqual(rows(end, ...zero, [H + 30, 4, 56], [H + 22 * MIN, 461, 56], ...on.slice(2)), [r54, r57], 'back 52 minutes later, in 56');
  assert.deepEqual(rows(end, ...zero, [H + 30, 4, 56], [H + 22 * MIN, 435, 56], [2 * H - 20, 437, 56], [2 * H + 30, 438, 57], on.at(-1)), [r54],
    'back a little short in 56, past the old counts in 57');
  assert.deepEqual(rows(end, ...zero, [H + 30, 4, 56], [H + 60 * MIN, 150, 56], [2 * H - 20, 300, 56], [2 * H + 30, 301, 57], [2 * H + 90, 461, 57], on.at(-1)),
    [r54, [56, 297]], 'back after it grew past half of them');
  assert.deepEqual(rows(end, [30, 441, 55], [60, 0, 55, 0], [6 * MIN, 442, 55, 0], [H - 20, 460, 55, 0], [H + 30, 461, 56, 0], ...on.slice(2)),
    [r54, r57], 'one map back in 55, the other in 56');
  const never = [[H + 30, 4, 56], [2 * H - 20, 13, 56], [2 * H + 30, 14, 57], [3 * H - 20, 25, 57]];
  assert.deepEqual(rows(end, ...zero, ...never), [r54, [56, 10]], 'not back until 58: 56 is its own counts');
  assert.deepEqual(rows(end, [30, 441, 55], [60, 0, 55], [80, 3, 55], [90, 0, 55], [H - 20, 2, 55], ...never), [r54, [56, 11]], 'zeroed again 30 s later');
  const text = JSON.stringify({ ...JSON.parse(fightsNext(null, fought(9, 55), NA_WEEK, NEXT)), h: 5 });
  assert.equal(JSON.parse(fightsNext(text, fought(9, 55), NA_WEEK, NEXT + 30)).h, undefined, 'a text of another hand');
});

test('a rise no fight makes is a count coming back, whatever is known of the fall', () => {
  // One count of one map is `n`, 1000 as 54 ends; the others stand at 1000.
  const H = 120 * MIN;
  const rows = (...bodies) => ended(...[[-H + 30, 1000, 54], [-20, 1000, 54], ...bodies]
    .map(([at, n, id]) => [NEXT + at, all(1000).with(7, n), id])).map((r) => [r[1], r[6]]).slice(1);
  const to56 = (n) => [[H - 20, n, 55], [H + 30, n, 56]];
  assert.deepEqual(rows([60, 1000, 55], [120, 1610, 55], ...to56(1610)), [[55, 610]], 'the most in a minute');
  assert.deepEqual(rows([60, 1000, 55], [120, 1611, 55], ...to56(1611)), []);
  assert.deepEqual(rows([60, 1000, 55], [31 * MIN, 1900, 55], ...to56(1900)), [[55, 900]], 'the most in 30 minutes without a body');
  assert.deepEqual(rows([60, 1000, 55], [31 * MIN, 1901, 55], ...to56(1901)), []);
  assert.deepEqual(rows([60, 1000, 55], [31 * MIN, 1000, 55], [32 * MIN, 1611, 55], ...to56(1611)), [], 'bodies came all along');
  // Zeroed at 8000, grown again to 3000, zeroed again: its return is far below half of 8000.
  const grown = [0, 600, 1200, 1800, 2400, 3000].map((n, i) => [(i + 2) * MIN, n, 55]);
  assert.deepEqual(rows([30, 1000, 55], [60, 8000, 55], ...grown, [H - 20, 3000, 55], [H + 30, 3010, 56], [2 * H - 20, 3050, 56], [2 * H + 30, 3050, 57],
    [3 * H - 60, 0, 57], [3 * H - 20, 1, 57], [3 * H + 30, 2, 58], [3 * H + 60, 3051, 58], [4 * H - 20, 3060, 58],
    [4 * H + 30, 3060, 59], [5 * H - 20, 3080, 59], [5 * H + 30, 3081, 60]),
  [[56, 50], [59, 20]], 'zeroed twice');
});

test('the week\'s last skirmish ends with the next week\'s first body, whatever that holds, under its own week', () => {
  const week = NA_WEEK + WEEK_MS;
  const end = week / 1000;
  const old = fightsNext(fightsNext(null, fought(900, 84), NA_WEEK, end - 7200), fought(950, 84), NA_WEEK, end - 3 * MIN);
  const row = [NA_WEEK, 84, ...TEAMS, ...Array(6).fill(200), end - 7200, end - 3 * MIN];
  const after = (body) => fightsEnded(old, fightsNext(old, body, week, end + 5 * MIN), week);
  assert.deepEqual(after(fought(2, 1)), row);
  assert.deepEqual(after({ maps: [] }), row, 'a body with nothing to read');
  // The game can name an 85th before it turns: it ends nothing, and its counts are of no skirmish.
  const extra = fightsNext(old, fought(960, 85), NA_WEEK, end - MIN);
  assert.equal(fightsEnded(old, extra, NA_WEEK), null);
  assert.deepEqual(fightsEnded(extra, fightsNext(extra, fought(2, 1), week, end + 5 * MIN), week), row);
  const unnamed = fightsNext(old, { ...fought(950, 84), all_worlds: { red: [1017] } }, NA_WEEK, end - MIN);
  assert.deepEqual(fightsEnded(unnamed, fightsNext(unnamed, fought(2, 1), week, end), week).slice(2, 5), [null, null, null]);
  // A body of the week before, which the copy refuses, ends nothing.
  const first = fightsNext(old, fought(2, 1), week, end + 5 * MIN);
  assert.equal(fightsEnded(first, fightsNext(first, fought(950, 84), NA_WEEK, end + 6 * MIN), NA_WEEK), null);
});

const push = (w, rise, body, { id = '1-1', start = NA_WEEK, source = 'latest-supa-us' } = {}) => {
  const scores = [1000 + rise, 2000, 3000];
  return pushV2(w, source, [{ id, start, scores, live: { ...liveOf(id, start, scores), ...body } }]);
};
const read = async (w, region = 1) => JSON.parse((await w.get('/api/fought/' + region)).body);

test('two readers at the turn: the one that lost writes no row, the next message writes the whole one, and a row stands', async () => {
  const w = setup({ env: SUPA_ENV });
  await push(w, 0, fought(10, 54));
  w.advance(7200e3);
  // The US message, already of 55, reads the row; an EU one still of 54 goes in whole; then the US one writes.
  const real = w.env.DB;
  w.env.DB = {
    prepare(q) {
      const st = real.prepare(q);
      if (!q.startsWith('INSERT INTO latest')) return st;
      w.env.DB = real;
      const run = st.all.bind(st);
      st.all = async () => {
        assert.equal(await push(w, 10, fought(18, 54), { source: 'latest-supa-eu' }), 200);
        return run();
      };
      return st;
    }
  };
  await push(w, 20, fought(15, 55));
  assert.deepEqual((await read(w)).matches, []);
  w.advance(30e3);
  await push(w, 30, fought(20, 55));
  await push(w, 40, fought(21, 55), { source: 'latest-supa-eu' });
  assert.deepEqual((await read(w)).matches.map((m) => m.skirmishes), [[[54, NEXT - 7200, NEXT, ...Array(6).fill(32)]]]);
  // Two messages that both went in at the turn: the second's row changes nothing, and fails nothing.
  w.sql.prepare('INSERT INTO fought VALUES (?, ?, 55, 1, 2, 3, 1, 2, 3, 4, 5, 6, 100, 200, 300)').run('1-1', NA_WEEK);
  w.advance(7200e3);
  const { lines } = await quiet(() => push(w, 50, fought(30, 56)));
  assert.deepEqual(lines.filter((l) => l.fought), []);
  assert.deepEqual((await read(w)).matches[0].skirmishes[1], [55, 100, 200, 1, 2, 3, 4, 5, 6]);
});

test('GET /api/fought: the region\'s rows of this week and the last, by match and week, one read an hour', async () => {
  const w = setup({ env: SUPA_ENV });
  const put = w.sql.prepare('INSERT INTO fought VALUES (?, ?, ?, ?, ?, ?, 1, 2, 3, 4, 5, 6, 100, 200, 300)');
  for (const k of [10, 9]) put.run('1-2', NA_WEEK, k, ...(k === 9 ? [null, null, null] : TEAMS));
  put.run('1-2', NA_WEEK - WEEK_MS, 84, 11001, 11004, 11005);
  put.run('1-1', NA_WEEK, 9, null, null, null);
  put.run('1-1', NA_WEEK - 2 * WEEK_MS, 9, ...TEAMS);
  put.run('2-1', EU_WEEK, 9, ...TEAMS);
  const row = (k) => [k, 100, 200, 1, 2, 3, 4, 5, 6];
  await withCache(async () => {
    const r = await w.get('/api/fought/1');
    assert.deepEqual([r.status, r.headers.get('cache-control')], [200, 'public, max-age=3600']);
    assert.deepEqual(JSON.parse(r.body), { start: NA_WEEK, matches: [
      { id: '1-1', start: NA_WEEK, teams: null, skirmishes: [row(9)] },
      { id: '1-2', start: NA_WEEK - WEEK_MS, teams: [11001, 11004, 11005], skirmishes: [row(84)] },
      { id: '1-2', start: NA_WEEK, teams: TEAMS, skirmishes: [row(9), row(10)] }
    ] });
    await w.get('/api/fought/1?v=2');
    assert.equal(w.ran.filter((s) => /FROM fought/.test(s.q)).length, 1, 'a query string reads nothing more');
    assert.deepEqual((await read(w, 2)).matches.map((m) => m.id), ['2-1']);
    // Kept for an hour, never past the week's turn.
    w.advance(NA_WEEK + WEEK_MS - w.now - 60e3);
    assert.equal((await read(w)).start, NA_WEEK);
    w.advance(120e3);
    assert.deepEqual([(await read(w)).start, (await read(w)).matches.length], [NA_WEEK + WEEK_MS, 2]);
    w.advance(WEEK_MS);
    const none = await w.get('/api/fought/1');
    assert.deepEqual([none.headers.get('cache-control'), JSON.parse(none.body).matches], ['public, max-age=10', []]);
  });
  assert.equal((await w.get('/api/fought/3')).status, 404);
});

test('without the table the message goes in and the copy is served; the row goes to the log, and only its route is a 503', async () => {
  const w = setup({ env: SUPA_ENV, skip: ['schema-012-fought.sql'] });
  await push(w, 0, fought(10, 54));
  w.advance(7200e3 + 20e3);
  const { r, lines } = await quiet(() => push(w, 10, fought(12, 55)));
  assert.equal(r, 200);
  assert.ok(lines.some((l) => l.fought === 'failed' && l.why.includes('["1-1",' + NA_WEEK + ',54,' + TEAMS.join() + ',8,8,8,8,8,8,')), JSON.stringify(lines));
  const copy = await w.get('/api/latest');
  assert.deepEqual([copy.status, JSON.parse(copy.body).matches[0].fights.reads.length], [200, 2]);
  await quiet(async () => assert.equal((await w.get('/api/fought/1')).status, 503));
});
