// The page's rules in js/standings.js, fed bodies from the e2e recording.
import test from 'node:test';
import assert from 'node:assert/strict';
import { MIN, fresh, naTiers, teamsOf, bodyAt, clone, matches, timers } from './harness.mjs';

test('deduceLineup: a tier that ended in the week of the others is the late one, and its line-up is deduced (js/standings.js)', () => {
  const p = fresh();
  const list = naTiers();
  const all = new Set(list.flatMap((m) => teamsOf(p, m)));
  list[1].end_time = new Date(p.clock.now - MIN).toISOString();   // same start, already over
  const line = p.call('deduceLineup', list, all, 4);
  assert.equal(line && line.id, '1-2');
  assert.deepEqual(teamsOf(p, line).sort(), teamsOf(p, naTiers()[1]).sort());
});

test('deduceLineup: more than three teams left over is no line-up, and nothing is guessed (js/standings.js)', () => {
  const p = fresh();
  const list = naTiers();
  const all = new Set(list.flatMap((m) => teamsOf(p, m)));
  list[1] = bodyAt(list[1], Date.parse(list[1].start_time) - 7 * 24 * 60 * MIN);
  assert.ok(p.call('deduceLineup', list, all, 4), 'control: three left over closes');
  // A live tier names a team the table has not got: its own team is left over too, 4 in all.
  list[2].all_worlds.red = [99999];
  assert.equal(p.call('deduceLineup', list, all, 4), null);
});

test('runPeek: a show during the peek leaves one pending timer, not two (js/standings.js)', async () => {
  const page = fresh();
  const pending = new Set();
  let nextId = 1;
  page.ctx.setTimeout = () => { const id = nextId++; pending.add(id); return id; };
  page.ctx.clearTimeout = (id) => { pending.delete(id); };
  page.ctx.document = { visibilityState: 'visible' };
  let release;
  const gate = new Promise((r) => { release = r; });
  page.ctx.__gate = gate;
  page.run('peekLatest = () => __gate');
  const running = page.run('runPeek()');
  page.run('peekSoon()');   // what the visibilitychange to visible does
  release();
  await running;
  assert.equal(pending.size, 1);
});

test('runPeek: the next peek lands PEEK_AFTER_MS after a 20 s mark on the server\'s clock, whatever this device\'s (js/standings.js)', async () => {
  const page = fresh();
  const MIN = 60000, anchor = 1000 * MIN + 3000, lead = 20000;
  const device = anchor + 5 * MIN + 40000 + lead;   // the server's clock reads 40 s past the mark: this device's, 20 s more
  const delays = [];
  page.ctx.setTimeout = (fn, ms) => { delays.push(ms); return delays.length; };
  page.ctx.clearTimeout = () => {};
  page.ctx.document = { visibilityState: 'visible' };
  page.ctx.Date = { now: () => device };
  page.run(`peekLatest = async () => {}; peekAnchor = ${anchor}; ownClockLead = ${lead}`);
  await page.run('runPeek()');
  assert.equal(delays.length, 1);
  assert.equal((device - lead + delays[0] - anchor - page.run('PEEK_AFTER_MS')) % page.run('PEEK_EVERY_MS'), 0, 'on the server\'s mark, not this device\'s');
});

test('runPeek: a read of 6 s is followed by the next mark, counted from where it began (js/standings.js)', async () => {
  const page = fresh();
  const MIN = 60000, anchor = 1000 * MIN + 3000, mark = anchor + 11000 + 9 * MIN;
  let clock = mark - 5000;   // begun 5 s before a mark; the one after it, 25 s from the start, clears the floor
  const delays = [];
  page.ctx.setTimeout = (fn, ms) => { delays.push(ms); return delays.length; };
  page.ctx.clearTimeout = () => {};
  page.ctx.document = { visibilityState: 'visible' };
  page.ctx.Date = { now: () => clock };
  page.ctx.__slow = async () => { clock += 6000; };
  page.run('peekLatest = __slow; peekAnchor = ' + anchor + '; ownClockLead = 0; peekDelay = 30000');
  await page.run('runPeek()');
  assert.deepEqual(delays, [19000]);
});

test('the aligned peek: lands PEEK_AFTER_MS after a 20 s mark of the summary, never under the floor (js/standings.js)', () => {
  const page = fresh();
  const nav = { connection: { saveData: false } };
  page.ctx.navigator = nav;
  const MIN = 60000, HALF = 20000, mark = 1000 * MIN + 3000, aligned = (k) => mark + 11000 + k * MIN;
  const wait = (anchor, delay, now) => { page.ctx.__a = anchor; return page.run(`peekAnchor = __a; peekWait(${delay}, ${now})`); };
  assert.equal(page.run('PEEK_BEHIND_MS'), 30000);
  assert.equal(page.run('PEEK_AFTER_MS'), 11000);
  assert.equal(page.run('PEEK_EVERY_MS'), HALF);
  assert.equal(wait(0, 30000, 5), 30000, 'no summary read yet: the delay as it was');
  assert.equal(wait(mark, 30000, mark + 11000), 40000, 'asked at its own peek: the second mark on, 40 s (the first is under the floor)');
  assert.equal(wait(mark, 30000, mark), 31000, 'asked on the mark: the mark at +11 s is under the floor less its slack, so the next, +31 s');
  for (const delay of [30000, 120000]) {
    for (const from of [0, 4000, 12000, 59000, 61000, 90000]) {
      const now = 1000 * MIN + 9 * MIN + from;
      const at = now + wait(mark, delay, now);
      assert.equal((at - aligned(0)) % HALF, 0, `delay ${delay} from ${from}: on the mark`);
      assert.ok(at - now >= 25000 && at - now <= Math.max(delay, 30000) + HALF, 'about the delay');
    }
  }
  // Whenever it is asked, never sooner than the floor less the slack (a skipped peek must not spin).
  for (let from = 0; from < 3 * MIN; from += 1000) assert.ok(wait(mark, 30000, aligned(0) + from) >= 25000);
  // Save-Data (floor 60 s): the peek that ran on the mark is followed by the next minute, not two on.
  nav.connection.saveData = true;
  for (const late of [0, 300, 4000]) {
    const now = aligned(8) + late + 700;
    assert.equal(wait(mark, 60000, now), aligned(9) - now, `Save-Data, ${late} ms late: 60 s on`);
  }
  for (let from = 0; from < 3 * MIN; from += 1000) assert.ok(wait(mark, 60000, aligned(0) + from) >= 55000);
  nav.connection.saveData = false;
  // A mark that moved 10 s later is followed.
  const moved = mark + 10000, now = 1000 * MIN + 5 * MIN + 25000;
  assert.equal((now + wait(moved, 30000, now) - moved - 11000) % HALF, 0);
});

test('the aligned peek: a summary that did not move gets one more ask, and reads stay at four a minute (js/standings.js)', () => {
  const page = fresh();
  const nav = { connection: { saveData: false } };
  page.ctx.navigator = nav;
  const learn = (sum) => { page.ctx.__s = sum; return page.run('peekStill = false; peekLearn(__s); [peekAnchor, peekStill]'); };
  page.run('peekAnchor = 0');
  assert.deepEqual([...learn({ a: { at: 100 }, b: { at: 160 } })], [160000, false], 'first summary: learned, not still');
  assert.deepEqual([...learn({ a: { at: 100 }, b: { at: 160 } })], [160000, true], 'same newest at: still');
  assert.deepEqual([...learn({ a: { at: 220 } })], [220000, false], 'a newer at: moved');
  assert.deepEqual([...learn({ a: { at: 'x' } })], [220000, false], 'no number: kept');
  const next = (still, aligned) => page.run(`peekStill = ${still}; peekAligned = ${aligned}; [peekNext(30000, 1e6), peekAligned]`);
  assert.deepEqual([...next(true, true)].slice(0, 2), [10000, false], 'aligned and still: ask again in 10 s');
  assert.equal(next(true, false)[0] > 10000, true, 'that ask, or a show or an input, is not followed by another');
  assert.equal(next(false, true)[0] > 10000, true, 'moved: the rhythm');
  // The retry sits 10 s short of the next mark: the peek after it takes the last mark within its delay.
  page.run('peekAnchor = 1000 * 60000 + 3000; peekAligned = true; peekStill = true');
  const mark = 1000 * 60000 + 3000 + 11000 + 9 * 60000;
  assert.equal(page.run(`peekNext(30000, ${mark})`), 10000);
  assert.equal(page.run(`peekStill = false; peekNext(30000, ${mark + 10500})`), 29500, 'after the retry: the last mark within its 30 s, 40 s past the aligned one');
  // A read that took 6 s (the aligned one, or the retry) is followed by the next mark, counted from where it began.
  page.run('peekAnchor = 1000 * 60000 + 3000; peekAligned = false; peekStill = false; peekRetried = false');
  assert.equal(page.run(`peekNext(30000, ${mark + 6000}, ${mark})`), 34000, 'aligned read of 6 s: the last mark within the delay, counted from where it began');
  assert.equal(page.run(`peekNext(30000, ${mark + 1000}, ${mark - 5000})`), 19000, 'a read of 6 s begun 5 s before a mark: the next mark, 25 s from its start, not the one after');
  page.run('peekRetried = true');
  assert.equal(page.run(`peekNext(30000, ${mark + 16000}, ${mark + 10000})`), 24000, 'retry of 6 s: the last mark within the delay');
  assert.equal(page.run(`peekNext(30000, ${mark + 50000}, ${mark})`), 30000, 'a read longer than the floor: the last mark within the delay still ahead');
  // The same 6 s on an aligned read that did not move: the retry still lands 10 s after its start, then the next mark.
  page.run('peekAligned = true; peekStill = true; peekRetried = false');
  assert.equal(page.run(`peekNext(30000, ${mark + 6000}, ${mark})`), 4000, 'still aligned read of 6 s: retry 10 s after it began');
  assert.equal(page.run(`peekStill = false; peekNext(30000, ${mark + 16000}, ${mark + 10000})`), 24000, 'retry of 6 s: the mark 40 s after the aligned one');
  nav.connection.saveData = true;
  assert.equal(next(true, true)[0] > 10000, true, 'Save-Data never asks under its floor');
  nav.connection.saveData = false;
  page.run('peekAligned = true; peekSoon()');
  assert.equal(page.run('peekStill = true; peekNext(30000, 1e6)') > 10000, true, 'a show is not followed by the ask 10 s on');
  // Ten minutes of a summary that never moves: an aligned read and its retry at every second mark.
  page.run('peekAnchor = 1000 * 60000 + 3000; peekAligned = true');
  const start = 1000 * 60000 + 9 * 60000, times = [];
  for (let now = start; now < start + 10 * 60000; now += page.run(`peekStill = true; peekNext(30000, ${now})`)) times.push(now);
  assert.equal(times.length, 31, 'three a minute, the first one counted');
  assert.ok(times.every((t) => times.filter((u) => u >= t && u < t + 60000).length <= 4), 'more than four reads in a minute');
});

test('summaryAt: the newest `at` of a summary, in ms, ignoring what is not a number (js/standings.js)', () => {
  const page = fresh();
  const at = (o) => { page.ctx.__s = o; return page.run('summaryAt(__s)'); };
  assert.equal(at({ '1-1': { at: 100 }, '1-2': { at: 160 }, '1-3': { at: 130 } }), 160000);
  assert.equal(at({ '1-1': { at: 'x' }, '1-2': {}, '1-3': null, '1-4': { at: NaN }, '1-5': { at: 90 } }), 90000);
  assert.equal(at({ '1-1': {}, '1-2': 'x' }), 0);
  assert.equal(at({}), 0);
});

test('sideFigures: a figure of another week or another skirmish never floats a rise (js/standings.js)', () => {
  const p = fresh();
  const body = (start, vp, skirmishId, sk) => ({
    id: '1-1', start_time: start, end_time: '2026-11-21T02:00:00Z',
    victory_points: { red: vp, blue: 1, green: 1 }, kills: {}, deaths: {},
    skirmishes: Array.from({ length: skirmishId }, (_, i) => ({
      id: i + 1, scores: { red: i + 1 === skirmishId ? sk : 7, blue: 1, green: 1 } })),
    all_worlds: { red: [11001], blue: [11002], green: [11003] },
  });
  const deltas = (m) => {
    p.ctx.__m = m;
    return JSON.parse(p.run(`JSON.stringify((() => { const f = sideFigures(__m, 'red', 1); const el = {}; const n = pendingFlashes.length;
      queueSideFlashes(f, el, el); return pendingFlashes.slice(n).map((x) => x[1]); })())`));
  };
  const wk = '2026-11-14T02:00:00Z';
  deltas(body('2026-11-07T02:00:00Z', 152, 5, 310));
  assert.deepEqual(deltas(body(wk, 9, 1, 40)), [], 'last week\'s closing figures are not compared');
  assert.deepEqual(deltas(body(wk, 9, 1, 55)), [15], 'inside one skirmish the rise shows');
  assert.deepEqual(deltas(body(wk, 12, 2, 3)), [3], 'a new skirmish zeroes: the week total rises, the skirmish figure does not');
});

// ---- The copy that draws the list when the game's reads fail (js/standings.js) --
test('copyBoard: a body of the copy is drawn up to 6 min after its `at` by the servers\' clock, and not 1 s more (js/standings.js)', async () => {
  const p = fresh();
  const lead = 7 * MIN;
  const at = p.clock.now;
  p.ctx.__body = { id: '1-1' };
  p.run(`matchDataCache.set('1-1', __body); latestBodyAt.set(__body, ${at}); readCopyBodies = async () => [__body]`);
  p.run(`ownClockLead = ${lead}`);
  const tryAt = async (ms) => {
    p.clock.now = at + lead + ms;
    try { await p.run("copyBoard(new Error('refused'))"); return 'drawn'; } catch (e) { return e.message; }
  };
  assert.equal(await tryAt(6 * MIN - 1000), 'drawn');
  assert.equal(await tryAt(6 * MIN), 'drawn', 'at 6 min');
  assert.equal(await tryAt(6 * MIN + 1000), 'refused', 'at 6 min and 1 s');
  p.run('ownClockLead = 0');
  p.clock.now = at + 7 * MIN;
  await assert.rejects(p.run("copyBoard(new Error('refused'))"), /refused/, 'the device\'s clock is not the servers\'');
  p.run(`ownClockLead = ${lead}`);
  p.clock.now = at + lead + MIN;
  await p.run("copyBoard(new Error('refused'))");
});

test('copyBoard: one body of the copy within 6 min draws the list, the others older (js/standings.js)', async () => {
  const p = fresh();
  const at = p.clock.now;
  p.ctx.__bodies = [{ id: '1-1' }, { id: '1-2' }];
  p.run(`matchDataCache.set('1-1', __bodies[0]); latestBodyAt.set(__bodies[0], ${at - 20 * MIN}); latestBodyAt.set(__bodies[1], ${at - MIN}); readCopyBodies = async () => __bodies; ownClockLead = 0`);
  await p.run("copyBoard(new Error('refused'))");
  p.run(`latestBodyAt.set(__bodies[1], ${at - 7 * MIN})`);
  await assert.rejects(p.run("copyBoard(new Error('refused'))"), /refused/, 'every body older');
});

test('copyBoard: the servers\' clock is read from the whole-second Date of an answer, so 6 min and 999 ms still draws (js/api.js, js/standings.js)', async () => {
  const p = fresh();
  p.ctx.AbortController = AbortController;
  const S = Math.floor(p.clock.now / 1000) * 1000, lead = 7 * MIN;
  p.ctx.__body = { id: '1-1' };
  p.run(`matchDataCache.set('1-1', __body); latestBodyAt.set(__body, ${S}); readCopyBodies = async () => [__body]`);
  // An answer sent 6 min and 999 ms after the body's `at` on the servers' clock; its Date says the whole second.
  p.clock.now = S + 6 * MIN + 999 + lead;
  p.set('fetch', async () => ({ ok: true, headers: { get: (h) => (h === 'Date' ? new Date(S + 6 * MIN).toUTCString() : null) }, json: async () => ({}) }));
  await p.call('fetchOwnApi', 'https://wvwrelink.com/api/latest/summary', 'no-store');
  assert.equal(p.run('ownClockLead'), lead + 999);
  await p.run("copyBoard(new Error('refused'))");
  p.clock.now += 1000;
  await assert.rejects(p.run("copyBoard(new Error('refused'))"), /refused/, 'the second after');
});

test('peekLatest: with this device 7 min ahead, the peek reads the summary and keeps its newest `at` on the servers\' clock (js/standings.js)', async () => {
  const p = fresh();
  p.ctx.AbortController = AbortController;
  const S = Math.floor(p.clock.now / 1000) * 1000, lead = 7 * MIN;
  p.clock.now = S + lead;
  const sum = { '1-1': { start: 1, score: 7, at: S / 1000 - 40 }, '1-2': { start: 1, score: 9, at: S / 1000 - 20 } };
  const asked = [];
  p.set('fetch', async (url) => { asked.push(String(url)); return { ok: true, headers: { get: (h) => (h === 'Date' ? new Date(S).toUTCString() : null) }, json: async () => sum }; });
  await p.call('peekLatest');
  assert.deepEqual(asked, ['/api/latest/summary']);
  assert.equal(p.run('ownClockLead'), lead, 'the state: this device 7 min ahead of the servers');
  assert.equal(p.run('peekAnchor'), S - 20 * 1000, 'the newest `at`, on the servers\' clock');
});

// ---- The board in hand (js/standings.js, latestBoard) -------------------------
test('latestBoard: a body further along in hand is the board though the copy gives nothing; with nothing in hand, null (js/standings.js)', async () => {
  const p = fresh();
  const list = naTiers();
  for (const m of list) p.run(`matchDataCache.set('${m.id}', ${JSON.stringify(m)})`);
  let copies = 0;
  p.set('latestRead', async () => { copies++; return []; });
  assert.equal(await p.call('latestBoard', true), null, 'the copy down, nothing in hand');
  assert.equal(copies, 1);
  assert.equal(await p.call('latestBoard', false), null, 'not asked, nothing in hand');
  assert.equal(copies, 1, 'not asked: not read');
  const ahead = clone(list[1]);
  ahead.scores.red += 500; ahead.kills.red += 50;
  p.call('keepNewestMatch', ahead);
  const board = await p.call('latestBoard', true);
  assert.deepEqual([...board.map((m) => m.id)], ['1-1', '1-2', '1-3', '1-4']);
  assert.equal(board[1].scores.red, ahead.scores.red, 'the body in hand, the copy down');
  assert.equal((await p.call('latestBoard', false))[1].scores.red, ahead.scores.red, 'the body in hand, the copy not asked');
});

// ---- The five-minute cycle (js/standings.js, loadStandings) ---------------------
// A page that has drawn every tier of the recording once; the game, our copy and the summary are
// counted, the board drawn per region kept. `ages`: each match's `at` in the summary (ms, 10 s by default);
// `ahead`: ids the summary holds further along than the body on show.
function cycling({ ages = {}, ahead = [], resetting = false } = {}) {
  const p = fresh();
  const all = matches.filter((m) => Date.parse(m.end_time) > p.clock.now);
  if (resetting) {
    p.clock.now = p.call('lastResetOf', 'NA', p.clock.now) + 7 * 24 * 60 * MIN + 3 * MIN;
    p.set('resetNA', null);
  }
  const seen = { game: [], copy: 0, drawn: {} };
  p.set('fetchAllMatches', async () => { seen.game.push('all'); return clone(all); });
  p.set('fetchMatches', async (url) => { seen.game.push(url); return []; });
  p.set('latestRead', async () => { seen.copy++; return []; });
  p.set('fetchOwnApi', async () => { throw new Error('the summary is in hand'); });
  p.set('showRegion', (grid, status, list, region) => { if (list) seen.drawn[region] = clone(list); });
  for (const m of all) p.run(`matchDataCache.set('${m.id}', ${JSON.stringify(m)})`);
  p.set('standingsEverLoaded', true);
  const server = p.clock.now;
  p.call('latestSummaryLearn', Object.fromEntries(all.map((m) => [m.id, { start: Date.parse(m.start_time),
    score: ['red', 'blue', 'green'].reduce((n, c) => n + m.scores[c], 0) + (ahead.includes(m.id) ? 500 : 0),
    at: (server - (ages[m.id] ?? 10e3)) / 1000 }])));
  return { p, seen, all, load: (origin = 'cycle') => p.call('loadStandings', origin) };
}

test('loadStandings: a fresh copy holding every week draws the cycle; the game is asked only for the stalled matches, in one read (js/standings.js)', async () => {
  const { seen, all, load } = cycling({ ages: { '1-1': 5 * MIN, '2-2': 5 * MIN } });
  await load();
  assert.deepEqual(seen.game, [`https://api.guildwars2.com/v2/wvw/matches?ids=1-1,2-2`]);
  const fresh2 = cycling();
  await fresh2.load();
  assert.deepEqual(fresh2.seen.game, [], 'nothing stalled: no read of the game');
  assert.equal(all.length, 9);
});

test('loadStandings: one cycle reads the copy once, though the stalled read asked it and the summary is ahead (js/standings.js)', async () => {
  // The read of the stalled match asks the copy by itself (a body behind the kept one, js/api.js).
  const asking = cycling({ ages: { '1-1': 5 * MIN }, ahead: ['1-2'] });
  asking.p.set('fetchMatches', async (url) => { asking.seen.game.push(url); await asking.p.run('startLatest()'); return []; });
  await asking.load();
  assert.equal(asking.seen.copy, 1, 'reads of the copy');
  // Control: the stalled read leaves the copy alone, and the summary ahead asks it once.
  const quiet = cycling({ ages: { '1-1': 5 * MIN }, ahead: ['1-2'] });
  await quiet.load();
  assert.equal(quiet.seen.copy, 1, 'reads of the copy, the summary ahead');
  const none = cycling({ ages: { '1-1': 5 * MIN } });
  await none.load();
  assert.equal(none.seen.copy, 0, 'reads of the copy, nothing ahead');
});

test('loadStandings: the summary ahead and the copy not answering, the cycle reads the game; nothing ahead, it leaves the board (js/standings.js)', async () => {
  const ahead = cycling({ ahead: ['1-2'] });
  await ahead.load();
  assert.deepEqual(ahead.seen.game, ['all'], 'the game\'s list');
  assert.deepEqual(Object.keys(ahead.seen.drawn).sort(), ['EU', 'NA']);
  const still = cycling();
  await still.load();
  assert.deepEqual(still.seen.game, [], 'nothing ahead: no read');
  assert.deepEqual(still.seen.drawn, {}, 'nothing ahead: nothing drawn');
});

test('loadStandings: a region inside its reset window is the game\'s, however fresh the summary (js/standings.js)', async () => {
  const { p, seen, load } = cycling({ resetting: true });
  assert.equal(p.call('regionResetting', 'NA', p.run('steadyNow()')), true, 'control: NA resetting');
  await load();
  assert.deepEqual(seen.game, ['all']);
  assert.equal(seen.copy, 0);
});

test('loadStandings: a peek with nothing newer in hand and the copy down leaves the board; with a body in hand, draws it (js/standings.js)', async () => {
  const nothing = cycling({ ahead: ['1-2'] });
  nothing.p.set('peekCopy', true);
  await nothing.load('peek');
  assert.equal(nothing.seen.copy, 1, 'the copy asked');
  assert.deepEqual(nothing.seen.game, [], 'no read of the game');
  assert.deepEqual(nothing.seen.drawn, {}, 'no region redrawn');
  const hand = cycling({ ahead: ['1-2'] });
  hand.p.set('peekCopy', true);
  const body = clone(hand.all.find((m) => m.id === '1-2'));
  body.scores.red += 500; body.kills.red += 50;
  hand.p.call('keepNewestMatch', body);
  await hand.load('peek');
  assert.equal(hand.seen.copy, 1, 'the copy asked');
  assert.deepEqual(hand.seen.game, [], 'no read of the game');
  assert.equal(hand.seen.drawn.NA.find((m) => m.id === '1-2').scores.red, body.scores.red, 'the body in hand drawn');
});

// ---- A line-up deduced on a relink night (js/standings.js, deduceLineup) ---------------
test('deduceLineup: one late tier whose count closes gives its line-up, alphabetical by name; nothing else does (js/standings.js)', () => {
  const p = fresh();
  const WEEK = 7 * 24 * 60 * MIN;
  const tiers = (r) => matches.filter((m) => m.id[0] === r && Date.parse(m.end_time) > p.clock.now).sort((a, b) => a.id.localeCompare(b.id)).map(clone);
  const na = tiers('1'), eu = tiers('2');
  assert.equal(na.length, 4); assert.equal(eu.length, 5);
  // Last week's body of a late tier: its own teams, or one team taken from a live tier (a tier that is new).
  const lateOf = (list, late) => list.map((m) => {
    if (!late.includes(m.id)) return m;
    const shared = m.id === late[0] ? teamsOf(p, list.find((x) => !late.includes(x.id)))[0] : null;
    const o = bodyAt(m, Date.parse(m.start_time) - WEEK);
    if (shared) o.all_worlds.red = o.all_worlds.red.map((n) => (n >= 10000 ? Number(shared) : n));
    return o;
  });
  const teamSet = (list) => new Set(list.flatMap((m) => teamsOf(p, m)));
  const cases = [
    ['NA, 1-2 late', lateOf(na, ['1-2']), teamSet(na), 4, '1-2'],
    ['NA, 1-2 live but on last week', lateOf(na, ['1-2']).map((m) => (m.id === '1-2' ? { ...m, end_time: new Date(p.clock.now + WEEK).toISOString() } : m)), teamSet(na), 4, '1-2'],
    ['NA, 1-2 and 1-4 late', lateOf(na, ['1-2', '1-4']), teamSet(na), 4, null],
    ['NA, three late', lateOf(na, ['1-2', '1-3', '1-4']), teamSet(na), 4, null],
    ['NA, all on this week', na, teamSet(na), 4, null],
    ['NA, a team too many', lateOf(na, ['1-2']), new Set([...teamSet(na), '11999']), 4, null],
    ['NA, a team too few', lateOf(na, ['1-2']), new Set([...teamSet(na)].filter((t) => t !== teamsOf(p, na[1])[2])), 4, null],
    // Short of a live tier's team: the three left over close, the count of the table does not.
    ['NA, a live team missing from the table', lateOf(na, ['1-2']), new Set([...teamSet(na)].filter((t) => t !== teamsOf(p, na[3])[1])), 4, null],
    ['EU, 2-3 late', lateOf(eu, ['2-3']), teamSet(eu), 5, '2-3'],
  ];
  for (const [what, list, all, count, want] of cases) {
    const line = p.call('deduceLineup', list, all, count);
    if (!want) { assert.equal(line, null, what); continue; }
    assert.equal(line.id, want, what);
    assert.equal(line.lineupOnly, true, what);
    const real = (want[0] === '1' ? na : eu).find((m) => m.id === want);
    assert.deepEqual(teamsOf(p, line).sort(), teamsOf(p, real).sort(), `${what}: the teams left over`);
    const names = teamsOf(p, line).map((t) => p.call('getTeamName', t));
    assert.deepEqual(names, [...names].sort((a, b) => a.localeCompare(b)), `${what}: red, blue, green by name`);
  }
});

// ---- The copy at the week's turn (js/standings.js, copyTurnsTier and relinkReset) -------
// A page holding NA on the week that ended, a minute past the reset; the copy's NA bodies on the new week,
// teams moved between tiers within the region, each written `age` ago. The assignment timer names a reset
// a week off unless a case says otherwise; no /api/relink window. turns(bodies, ages): the ids the copy may turn.
function atTurn({ age = 30e3 } = {}) {
  const p = fresh();
  const turn = p.call('lastResetOf', 'NA', p.clock.now) + p.run('RELINK_WEEK_MS');
  p.clock.now = turn + MIN;
  p.set('assignNA', turn - p.run('RELINK_WEEK_MS'));
  p.set('resetNA', turn - p.run('RELINK_WEEK_MS'));
  p.set('relinkState', null);
  const held = naTiers();
  for (const m of held) p.call('keepNewestMatch', m);
  const order = [1, 2, 0, 3];   // 1-1 takes 1-2's teams, 1-2 takes 1-3's, 1-3 takes 1-1's
  const copy = held.map((m, i) => ({ ...bodyAt(m, turn), all_worlds: clone(held[order[i]].all_worlds) }));
  const turns = (bodies = copy, ages = {}) => {
    p.ctx.__b = bodies;
    p.run('__b.forEach((b) => latestBodyAt.delete(b))');
    bodies.forEach((b, i) => { p.run(`latestBodyAt.set(__b[${i}], ${p.clock.now - (ages[b.id] ?? age)})`); });
    return bodies.filter((b) => !p.call('copyWeekHeldBack', b, bodies)).map((b) => b.id).join(' ');
  };
  return { p, turn, copy, turns };
}

test('copyWeekHeldBack: in the window each tier the copy has on the reset\'s week turns alone, the readers going on the servers\' clock (js/standings.js)', () => {
  const { p, turn, copy, turns } = atTurn();
  const FRESH = p.run('LATEST_SUMMARY_FRESH_MS');
  assert.equal(turns(), '1-1 1-2 1-3 1-4');
  assert.equal(turns([copy[1]]), '1-2', 'one tier of the four');
  assert.equal(turns([bodyAt(copy[0], turn - MIN), copy[1], bodyAt(copy[2], turn + MIN)]), '1-2', 'a later week, but not this reset\'s');
  const all = (ms) => Object.fromEntries(copy.map((b) => [b.id, ms]));
  assert.equal(turns(copy, { ...all(3 * MIN), '1-3': FRESH }), '1-1 1-2 1-3 1-4', 'the newest on it');
  assert.equal(turns(copy, { ...all(3 * MIN), '1-3': FRESH + 1 }), '', 'the newest past it');
  p.set('ownClockLead', 3 * MIN);   // the device 3 min ahead: the copy 1 min old by the servers' clock
  assert.equal(turns(copy, all(4 * MIN)), '1-1 1-2 1-3 1-4', 'the device ahead');
});

test('relinkReset and copyTurnsTier: a relink, named by the game\'s timer or by /api/relink, or a timer unread, is the game\'s to tell (js/standings.js)', () => {
  const { p, turn, turns } = atTurn();
  const RESET_ARRIVAL_MS = p.run('RESET_ARRIVAL_MS');
  assert.equal(p.call('relinkReset', 'NA', turn), false, 'control: the timer a week off');
  p.set('assignNA', turn + 2 * MIN);
  assert.equal(p.call('relinkReset', 'NA', turn), true, 'the timer on the reset');
  assert.equal(turns(), '');
  p.set('assignNA', turn + RESET_ARRIVAL_MS);
  assert.equal(p.call('relinkReset', 'NA', turn), false, 'the timer RESET_ARRIVAL_MS off');
  p.set('assignNA', turn - p.run('RELINK_WEEK_MS'));
  p.set('relinkState', { window: (turn - MIN) / 1000, published: 0 });
  assert.equal(p.call('relinkReset', 'NA', turn), true, '/api/relink names it');
  assert.equal(turns(), '');
  p.set('relinkState', null);
  p.set('assignNA', null);
  assert.equal(p.call('relinkReset', 'NA', turn), true, 'the timer unread');
  assert.equal(turns(), '');
  p.set('resetNA', turn);   // one tier turned by the game ends the reset window, not the relink's
  assert.equal(turns(), '', 'the others, one turned');
  p.set('assignNA', turn + 7 * 24 * 60 * MIN);
  assert.equal(turns(), '1-1 1-2 1-3 1-4', 'the others, one turned, the timer a week off');
});

test('relinkReset: once the game\'s clocks name the next relink, NA\'s date of the night tells it for both regions (js/standings.js)', () => {
  const WEEK = 7 * 24 * 60 * MIN;
  const { p, turn: na } = atTurn();
  const eu = p.call('lastResetOf', 'EU', na);
  const is = () => [p.call('relinkReset', 'EU', eu), p.call('relinkReset', 'NA', na)];
  p.set('assignNA', na + 4 * WEEK);
  p.set('assignEU', eu + 4 * WEEK);
  assert.deepEqual(is(), [false, false], 'a plain reset, the next relink four weeks off');
  p.set('assignNA', na);
  assert.deepEqual(is(), [true, true], 'NA still to come, EU\'s clock moved on');
  p.set('assignNA', na + 4 * WEEK);
  p.set('assignPastNA', na);
  assert.deepEqual(is(), [true, true], 'the date read before the move');
  p.set('assignPastNA', na - WEEK);
  assert.deepEqual(is(), [false, false], 'the week after it');
  p.set('relinkState', { window: na / 1000, published: 0 });
  assert.deepEqual(is(), [true, true], 'the window of /api/relink');
  p.set('relinkState', { window: na / 1000 - 7 * 24 * 3600, published: 0 });
  assert.deepEqual(is(), [false, false], 'last week\'s window');
  p.set('assignNA', null);
  p.set('assignEU', eu);
  assert.equal(is()[0], true, 'EU\'s own clock, NA\'s unread');
});

// ---- A region the game's list leaves out after a reset (js/standings.js, fillAfterReset) -------
// atTurn's NA `after` ms past the reset. `zero`: a page opened then, holding nothing. The copy answers with `bodies`, each
// written 30 s ago or `ages[id]`. fill(list): what the board takes, as "id" (new week) or "id-" (the week that ended).
function leftOut({ after = 20 * MIN, zero = false } = {}) {
  const { p, turn, copy } = atTurn();
  p.clock.now = turn + after;
  if (zero) p.run('newestMatches.clear()');
  const old = naTiers();
  let bodies = [], ages = {}, reads = 0;
  p.set('latestFetch', async () => {
    reads++;
    return { text: '', data: { at: (p.clock.now - 30e3) / 1000 } };
  });
  p.set('latestBodies', async (answer, ended = []) => {
    await answer;
    p.ctx.__b = clone(bodies);
    p.ctx.__at = p.ctx.__b.map((b) => p.clock.now - p.run('ownClockLead') - (ages[b.id] ?? 30e3));
    p.run('__b.forEach((b, i) => latestBodyAt.set(b, __at[i]))');
    ended.push(...p.ctx.__b.filter((b) => !p.call('matchIsLive', b)));
    return p.ctx.__b.filter((b) => p.call('matchIsLive', b));
  });
  const show = (list) => list && list.map((m) => m.id + (Date.parse(m.start_time) === turn ? '' : '-')).join(' ');
  const fill = async (list, copyBodies = bodies, copyAges = {}) => {
    bodies = copyBodies;
    ages = copyAges;
    p.clock.now += MIN;
    for (const m of list || []) p.call('keepNewestMatch', m);   // as the read of the list does
    return show(await p.call('fillAfterReset', 'NA', list));
  };
  return { p, turn, copy, old, fill, reads: () => reads };
}

test('fillAfterReset: a region left out keeps every tier, and each one the copy turned is on the new week for good (js/standings.js)', async () => {
  for (const zero of [false, true]) {
    for (const after of [6 * MIN, 20 * MIN]) {
      const { copy, old, fill } = leftOut({ after, zero });
      const what = `${zero ? 'opened from zero' : 'open since before'}, ${after / MIN} min`;
      assert.equal(await fill([], [old[0], copy[1], old[2], old[3]]), '1-1- 1-2 1-3- 1-4-', what);
      assert.equal(await fill([], copy), '1-1 1-2 1-3 1-4', `${what}: the copy whole`);
      assert.equal(await fill([], old), '1-1 1-2 1-3 1-4', `${what}: the copy back on the old week`);
      assert.equal(await fill([old[1]], old), '1-1 1-2 1-3 1-4', `${what}: the game back on the old week`);
    }
  }
});

test('peekLatest: a region left out with no tier turned yet does not stop the peek, and the try of the game that is waiting stays (js/standings.js)', async () => {
  const { p, turn, old, fill } = leftOut({ after: 6 * MIN });
  assert.equal(await fill([], old), '1-1- 1-2- 1-3- 1-4-', 'control: nothing turned');
  for (const m of old) p.run(`matchDataCache.set('${m.id}', newestMatches.get('${m.id}').match)`);
  p.set('fetchOwnApi', async () => Object.fromEntries(old.map((m) => [m.id, {
    start: m.id === '1-2' ? turn : Date.parse(m.start_time), score: 0, at: (p.clock.now - p.run('ownClockLead') - 20e3) / 1000 }])));
  p.run('__load = loadStandings; __loads = []; loadStandings = async (origin) => { __loads.push(origin); }');
  const peek = async (failed) => {
    p.run(`__loads.length = 0; peekLoadedAt = 0; standingsFailed = ${JSON.stringify(failed.map((region) => ({ region })))}`);
    await p.call('peekLatest');
    return clone(p.run('__loads'));
  };
  assert.deepEqual(await peek(['NA']), ['peek'], 'the region left out');
  assert.deepEqual(await peek(['NA', 'EU']), [], 'the other one failed for good');
  // The try waiting: one timer, whose `__fire` finds a load under way first, and the words painted once.
  p.run(`__tries = 0; __painted = 0; setTimeout = (f) => { __fire = f; return ++__tries; }; setInterval = clearInterval = clearTimeout = queueMicrotask = () => {};
    paintRetryStatus = () => { __painted++; }; peekCopy = false; __loads.length = 0; standingsExtraUsed = 0;
    standingsFailed = [{ region: 'NA' }]; planStandingsRetry(); __first = standingsRetry`);
  const state = () => clone(p.run('[standingsRetry === __first, __tries, __painted]'));
  assert.deepEqual(state(), [true, 1, 1], 'control');
  await p.run("__load('peek')");
  assert.deepEqual(state(), [true, 1, 1], 'nothing further along: the load gives up');
  p.run("latestBoard = async () => [...matchDataCache.values()]; showRegion = (grid, el, list, region, at, failed) => { if (region === 'NA') failed.push({ region }); }");
  await p.run("__load('peek')");
  assert.deepEqual(state(), [true, 1, 1], 'drawn, the region still with no tier turned');
  p.run('standingsInFlight = true; __fire()');
  assert.deepEqual([state(), clone(p.run('__loads'))], [[true, 2, 1], []], 'due during a load: armed again');
  p.run('standingsInFlight = false; __fire()');
  assert.deepEqual(clone(p.run('__loads')), ['retry']);
});

test('fillAfterReset: a copy the readers stopped writing shows the week that ended, never a live one, on the servers\' clock (js/standings.js)', async () => {
  for (const zero of [false, true]) {
    const { p, copy, old, fill } = leftOut({ zero });
    const age = (ms) => Object.fromEntries(copy.map((b) => [b.id, ms]));
    const FRESH = p.run('LATEST_SUMMARY_FRESH_MS');
    const half = [old[0], copy[1], old[2], old[3]];
    const want = zero ? '1-1- 1-3- 1-4-' : '1-1- 1-2- 1-3- 1-4-';
    assert.equal(await fill([], half, age(FRESH + 1)), want, 'one past the limit');
    assert.equal(await fill([], half, { ...age(FRESH + 1), '1-4': FRESH }), '1-1- 1-2 1-3- 1-4-', 'one body on it: the readers are going');
  }
  const ahead = leftOut();
  ahead.p.set('ownClockLead', 10 * MIN);
  assert.equal(await ahead.fill([], ahead.copy), '1-1 1-2 1-3 1-4', 'the device ahead');
});

test('fillAfterReset: a live tier of the copy is of the week of the reset just past, by its start, never by when the copy was written (js/standings.js)', async () => {
  for (const zero of [false, true]) {
    const { p, turn, copy, old, fill } = leftOut({ zero });
    const of = (b, start, end) => Object.assign(clone(b), { start_time: new Date(start).toISOString(), end_time: new Date(end).toISOString() });
    const WEEK = p.run('RELINK_WEEK_MS');
    const others = [old[0], old[2], old[3]];
    const rest = zero ? '1-1- 1-3- 1-4-' : '1-1- 1-2- 1-3- 1-4-';
    assert.equal(await fill([], [...others, of(copy[1], turn - 60 * MIN, turn + WEEK)]), rest, 'an hour before it, its end ahead, written now');
    assert.equal(await fill([], [...others, of(copy[1], turn + MIN, turn + WEEK)]), rest, 'a minute after it');
    assert.equal(await fill([], [...others, copy[1]]), '1-1- 1-2 1-3- 1-4-', 'of it');
    assert.equal(await fill([], old), '1-1- 1-2 1-3- 1-4-', 'the week that ended again, written now');
  }
});

test('fillAfterReset: a relink\'s first minutes are the game\'s to tell, and a tier it leaves out of a list is not last week\'s (js/standings.js)', async () => {
  const relink = (o) => { const x = leftOut(o); x.p.set('assignNA', x.turn); return x; };
  const inside = relink({ after: 5 * MIN });
  assert.equal(await inside.fill([], inside.copy), '1-1- 1-2- 1-3- 1-4-', 'inside the window');
  const past = relink();
  assert.equal(await past.fill([], past.copy), '1-1 1-2 1-3 1-4', 'past it');
  const fewer = relink();
  assert.equal(await fewer.fill(fewer.copy.slice(0, 3), fewer.old), '1-1 1-2 1-3', 'one tier fewer');
  const plain = leftOut();
  assert.equal(await plain.fill(plain.copy.slice(0, 3), plain.old), '1-1 1-2 1-3 1-4-', 'control: a plain reset');
  const unread = leftOut();
  unread.p.set('assignNA', null);
  assert.equal(await unread.fill(unread.copy.slice(0, 3), unread.old), '1-1 1-2 1-3 1-4-', 'the timer unread: kept, and the game asked again');
  assert.equal(unread.p.call('regionShort', 'NA'), true);
});

test('fillAfterReset: a tier the page itself put back in the list is not the game\'s word on a relink (js/api.js, js/standings.js)', async () => {
  const { p, turn, copy, old, fill } = leftOut();
  p.set('assignNA', turn);
  const turned = [old[0], copy[1], old[2], old[3]];
  assert.equal(await fill([], turned), '1-1- 1-2 1-3- 1-4-');
  p.run('weekStoreRead().clear()');
  p.call('weekStoreRead').set('1-2', { s: turn });
  let game = [];
  p.set('fetchJson', async () => clone(game));
  const list = () => p.call('fetchMatches', 'https://api.guildwars2.com/v2/wvw/matches?ids=all', 1000, ['1', '2']);
  const put = await list();
  assert.equal(put.map((m) => m.id).join(), '1-2', 'put back by the page');
  assert.equal(await fill(put), '1-1- 1-2 1-3- 1-4-');
  for (const { id } of old) p.call('weekStoreRead').set(id, { s: turn });
  assert.equal(await fill(await list()), '1-1- 1-2 1-3- 1-4-');
  assert.equal(p.call('regionShort', 'NA'), true, 'all four put back by the page: still short');
  p.run('weekStoreRead().clear()');
  game = [copy[1]];
  assert.equal(await fill(await list()), '1-1- 1-2', 'the game\'s own again: the hole above it stays, a tier below it is not last week\'s');
});

test('loadStandings: a short region\'s tiers are not the count the game gave, so the next cycle asks the game again though the copy is fresh (js/standings.js)', async () => {
  const { p, turn, copy, fill } = leftOut({ zero: true });
  await fill([], [copy[1]]);
  p.run('newestMatches.clear()');
  p.ctx.queueMicrotask = () => {};
  const eu = clone(matches.filter((m) => m.id[0] === '2'))
    .map((m) => ({ ...m, start_time: new Date(turn - 20 * MIN).toISOString(), end_time: new Date(turn + 6 * 24 * 60 * MIN).toISOString() }));
  let asked = 0;
  p.set('fetchJson', async (url) => { if (url.endsWith('?ids=all')) asked++; return clone(eu); });
  const drawn = [];
  p.set('showRegion', (grid, status, list, region) => { if (region === 'NA') drawn.push((list || []).map((m) => m.id).join(' ')); });
  await p.call('loadStandings', 'first');
  assert.equal(drawn.at(-1), '1-2', 'the one tier the copy has');
  p.call('latestSummaryLearn', Object.fromEntries([copy[1], ...eu].map((m) => [m.id, { start: Date.parse(m.start_time),
    score: ['red', 'blue', 'green'].reduce((n, c) => n + m.scores[c], 0), at: (p.clock.now - 10e3) / 1000 }])));
  p.set('fetchOwnApi', async () => { throw new Error('the summary is in hand'); });
  asked = 0;
  await p.call('loadStandings', 'cycle');
  assert.equal(asked, 1, 'the game, asked again');
});

test('fillAfterReset: a failed read, a whole list and a region empty far from a reset stay as the game gave them, the copy unread (js/standings.js)', async () => {
  const { p, turn, copy, old, fill, reads } = leftOut();
  assert.equal(await fill(null, copy), null, 'a failed read');
  assert.equal(await fill(old, copy), '1-1- 1-2- 1-3- 1-4-', 'a whole list on the week that ended');
  assert.equal(reads(), 0);
  p.clock.now = turn + p.run('RESET_FILL_MS') - 2 * MIN;
  assert.equal(await fill([], old), '1-1- 1-2- 1-3- 1-4-', 'the last minute');
  p.clock.now = turn + p.run('RESET_FILL_MS');
  const before = reads();
  assert.equal(await fill([], old), '', 'past it');
  assert.equal(p.call('regionShort', 'NA'), false, 'past it, not known left out: the copy draws the cycles again');
  assert.equal(reads(), before);
});

test('fillAfterReset: a copy that does not answer holds the board LATEST_WAIT_MS, and the countdown reads the tiers it fills (js/standings.js)', async () => {
  const { p, old } = leftOut();
  p.set('latestFetch', () => new Promise(() => {}));
  const clock = timers(p);
  const filling = p.call('fillAfterReset', 'NA', []);
  clock.run(p.run('LATEST_WAIT_MS'));
  const list = await filling;
  assert.equal(list.map((m) => m.id).join(' '), '1-1 1-2 1-3 1-4');
  p.call('updateRelinkFromMatches', list, []);
  assert.equal(p.run('relinkNA'), Math.max(...old.map((m) => Date.parse(m.end_time))), 'the end of the tiers on show');
});

// A relink that ends EU's last tier, the game's timer already naming the next one: the game gives the four tiers left, the
// copy still holds the fifth on the week that ended.
test('fillAfterReset: a tier missing from a list the game gave in part is last week\'s only for TIER_FILL_MS, and a last tier the relink ended gets no deduced line-up (js/standings.js)', async () => {
  for (const zero of [false, true]) {
    for (const [after, want] of [[20 * MIN, '2-1 2-2 2-3 2-4 2-5-'], [3 * 60 * MIN, '2-1 2-2 2-3 2-4'], [23 * 60 * MIN, '2-1 2-2 2-3 2-4']]) {
      const p = fresh();
      const WEEK = p.run('RELINK_WEEK_MS');
      const turn = p.call('lastResetOf', 'EU', p.clock.now) + WEEK;
      p.clock.now = turn + after;
      p.set('assignEU', turn + 4 * WEEK);
      const eu = clone(matches.filter((m) => m.id[0] === '2'));
      assert.equal(eu.length, 5);
      const old = eu.map((m) => bodyAt(m, turn - WEEK)), now = eu.slice(0, 4).map((m) => bodyAt(m, turn));
      if (!zero) for (const m of old) p.call('keepNewestMatch', m);
      for (const m of now) p.call('keepNewestMatch', m);
      p.ctx.__copy = [...clone(now), old[4]];
      p.run('__copy.forEach((b) => latestBodyAt.set(b, Date.now() - 30000))');
      p.set('latestFetch', async () => ({ text: '', data: {} }));
      p.set('latestBodies', async (answer, ended) => { ended.push(old[4]); return p.ctx.__copy.slice(0, 4); });
      await p.call('startLatest');
      const what = `${zero ? 'opened from zero' : 'open since before'}, ${after / MIN} min`;
      const list = await p.call('fillAfterReset', 'EU', clone(now));
      assert.equal(list.map((m) => m.id + (Date.parse(m.start_time) === turn ? '' : '-')).join(' '), want, what);
      for (const m of list) p.run(`matchDataCache.set('${m.id}', ${JSON.stringify(m)})`);
      p.run("standingsRegions.add('2')");
      assert.deepEqual([...p.call('standingsBoard', list)].filter((m) => m.lineupOnly || m.waitingId), [], `${what}: no line-up made up for it`);
    }
  }
});

test('deduceLineup: a tier left out keeps its line-up; the last only as a plain reset moves teams, one up and two staying, or on the game giving it (js/standings.js)', async () => {
  const p0 = fresh();
  const eu = clone(matches.filter((m) => m.id[0] === '2'));
  // Team `a` of the ended week and team `b` trade places in the new one.
  const trade = (list, [a, b]) => JSON.parse(JSON.stringify(list).replaceAll(a, 'x').replaceAll(b, a).replaceAll('x', b));
  const page = (late, trades = []) => {
    const p = fresh();
    const WEEK = p.run('RELINK_WEEK_MS');
    const turn = p.call('lastResetOf', 'EU', p.clock.now) + WEEK;
    p.clock.now = turn + 20 * MIN;
    p.set('assignEU', turn + 4 * WEEK);
    p.set('latestFetch', async () => ({ text: '', data: {} }));
    const old = eu.map((m) => bodyAt(m, turn - WEEK));
    const now = trades.reduce(trade, eu.map((m) => bodyAt(m, turn))).filter((m) => m.id !== late);
    for (const m of [...old, ...now]) p.call('keepNewestMatch', m);
    const teams = new Set(eu.flatMap((m) => ['red', 'blue', 'green'].map((c) => p.call('matchTeamId', m, c))));
    return async (given) => {
      const list = await p.call('fillAfterReset', 'EU', clone([...now, ...old.filter((m) => given.includes(m.id))]));
      assert.equal(list.length, 5);
      return p.call('deduceLineup', list, teams, 5)?.id;
    };
  };
  assert.equal(await page('2-3')([]), '2-3', 'left out, the tier after it given: the tiers are still five');
  const team = (id, color) => p0.call('matchTeamId', eu.find((m) => m.id === id), color);
  const plain = [[team('2-4', 'green'), team('2-5', 'red')]];
  assert.equal(await page('2-5', plain)([]), '2-5', 'the last left out, one of its teams a tier up');
  assert.equal(await page('2-5', [[team('2-3', 'green'), team('2-5', 'red')]])([]), undefined, 'one of its teams two tiers up: a relink');
  assert.equal(await page('2-5', [...plain, [team('2-4', 'blue'), team('2-5', 'blue')]])([]), undefined, 'two of its teams up: a relink');
  const last = page('2-5');
  assert.equal(await last([]), undefined, 'none of its teams anywhere else: a relink that ended it');
  assert.equal(await last(['2-5']), '2-5', 'the last given again, on the week that ended');
});

test('copyBoard: a region with nothing on show is drawn from the copy, on the rules of a region left out (js/standings.js)', async () => {
  const DAY = 24 * 60 * MIN;
  const board = async (x, copyBodies, ages) => {
    await x.fill(null, copyBodies, ages);
    const list = await x.p.call('copyBoard', new Error('refused')).catch((e) => e.message);
    return typeof list === 'string' ? list : list.map((m) => m.id + (Date.parse(m.start_time) === x.turn ? '' : '-')).join(' ');
  };
  const half = ({ old, copy }) => [old[0], copy[1], old[2], old[3]];
  const zero = (o) => leftOut({ zero: true, ...o });
  const night = zero();
  assert.equal(await board(night, half(night)), '1-1- 1-2 1-3- 1-4-', '20 min past the reset');
  const relink = zero({ after: 5 * MIN });
  relink.p.set('assignNA', relink.turn);
  assert.equal(await board(relink, half(relink)), '1-1- 1-3- 1-4-', 'a relink\'s first minutes: no teams told');
  const mid = zero({ after: 3 * DAY });
  assert.equal(await board(mid, mid.copy), '1-1 1-2 1-3 1-4', 'three days in');
  const late = zero({ after: 3 * DAY });
  assert.equal(await board(late, half(late)), '1-2', 'three days in, a tier still on the week that ended');
  const FRESH = mid.p.run('LATEST_SUMMARY_FRESH_MS');
  const all = (ms) => Object.fromEntries(mid.copy.map((m) => [m.id, ms]));
  const stopped = zero({ after: 3 * DAY });
  assert.equal(await board(stopped, stopped.copy, all(FRESH + 1)), 'refused', 'the readers stopped');
  // A region on show stays as it is, whatever the copy has of its other tiers.
  const shown = zero({ after: 3 * DAY });
  shown.p.run(`matchDataCache.set('1-2', ${JSON.stringify(shown.copy[1])})`);
  assert.equal(await board(shown, shown.copy), '1-2', 'the region on show');
});

test('fetchMatches: of a region known left out, the ids it lacks are asked for once a load, not twice (js/api.js)', async () => {
  const { p, turn, copy, old, fill } = leftOut();
  for (const { id } of old) p.call('weekStoreRead').set(id, { s: turn });
  let game = [], byId = 0;
  p.set('fetchJson', async (url) => { if (url.includes('ids=1-')) { byId++; return []; } return clone(game); });
  const asked = async () => { byId = 0; await p.call('fetchMatches', 'https://api.guildwars2.com/v2/wvw/matches?ids=all', 1000, ['1', '2']); return byId; };
  const twice = p.run('MATCH_REREADS');
  assert.equal(await asked(), twice, 'not known left out');
  await fill([], old);
  assert.equal(await asked(), 1);
  game = [copy[0]];
  assert.equal(await asked(), twice, 'a tier of it given: the others may be an answer away');
});

// ---- The board at the end of the week it shows (js/standings.js, watchWeekEnd) -------
// NA drawn before its reset, a tier of it on the week before, on the page's own timers. `drew`: the draws since, as the live tiers in each.
function weekEnding() {
  const p = fresh();
  const list = naTiers();
  const end = Date.parse(list[0].end_time);
  assert.ok(list.every((m) => Date.parse(m.end_time) === end));
  list[3] = bodyAt(list[3], Date.parse(list[3].start_time) - p.run('RELINK_WEEK_MS'));
  p.clock.now = end - 10 * MIN - 7000;
  const heard = {};
  p.ctx.document = { visibilityState: 'visible', addEventListener: (type, fn) => { heard[type] = fn; } };
  const drew = [], after = [];
  p.set('renderStandingsRegion', (grid, l) => { drew.push(l.filter((m) => p.call('matchIsLive', m)).length); });
  for (const f of ['paintGuildFound', 'markAfterRepaint', 'setStandingsStatus']) p.set(f, () => {});
  for (const f of ['paintMapBadges', 'showArrow', 'updateRelinkBanner']) p.set(f, () => { after.push(f); });
  p.set('fetchJson', () => { throw new Error('a read'); });
  p.set('fetchOwnApi', () => { throw new Error('a read'); });
  for (const m of list) p.run(`matchDataCache.set('${m.id}', ${JSON.stringify(m)})`);
  const clock = timers(p);
  const armed = [];
  const set = p.ctx.setTimeout;
  p.ctx.setTimeout = (fn, ms) => { armed.push(ms); return set(fn, ms); };
  p.run('bannerMayDraw = true');
  p.ctx.__list = list;
  p.run("showRegion({}, {}, __list, 'NA', 0, [])");
  return { p, end, clock, drew, after, armed, heard };
}

test('watchWeekEnd: the instant the week on show ends, the board is drawn again as ended, once and reading nothing (js/standings.js)', () => {
  const { p, end, clock, drew, after } = weekEnding();
  assert.deepEqual(drew, [3], 'control: drawn live');
  clock.run(end - 1 - p.clock.now);
  assert.deepEqual(drew, [3], 'a moment before the end');
  clock.run(1);
  assert.deepEqual(drew, [3, 0]);
  assert.deepEqual(after.sort(), ['paintMapBadges', 'showArrow', 'updateRelinkBanner'], 'what else shows the week');
  clock.run(30 * MIN);
  assert.deepEqual(drew, [3, 0], 'nothing left to end');
});

test('watchWeekEnd: a computer or a tab asleep over the end finds the board out within WEEK_END_LOOK_MS, or on showing the tab (js/standings.js)', () => {
  const { p, end, drew, armed, heard } = weekEnding();
  assert.equal(armed.at(-1), p.run('WEEK_END_LOOK_MS'), 'a timer counts only the time awake');
  p.set('peekSoon', () => {});
  p.call('startPeeking');
  p.clock.now = end + MIN;
  heard.visibilitychange();
  assert.deepEqual(drew, [3, 0]);
});

test('keepingPopover: the open popover moves to the button of its name on the new board, and closes with none (js/standings.js)', () => {
  const p = fresh();
  let closed = 0;
  p.set('closePopover', () => { closed++; });
  const button = (name) => ({ getAttribute: () => name, replaceWith(b) { board[board.indexOf(this)] = b; } });
  let board = [];
  const grid = { contains: (b) => board.includes(b), querySelectorAll: () => board };
  const redraw = (name) => {
    const held = button('NA Tier 1 maps \u2014 on now');
    board = [held];
    p.ctx.__held = held;
    p.run('activeTrigger = __held');
    p.call('keepingPopover', grid, () => { board = [button(null), button(name)]; });
    return board[1] === held;
  };
  assert.equal(redraw('NA Tier 1 maps \u2014 ended'), true);
  assert.equal(closed, 0);
  assert.equal(redraw('NA Tier 2 maps'), false);
  assert.equal(closed, 1);
});

test('keepingPopover: a popover of figures closes when the new board is of another week, and the new button stays, with the focus (js/standings.js)', () => {
  const p = fresh();
  p.set('peekSoon', () => {});
  const button = () => ({
    focused: 0,
    attrs: { 'aria-label': 'Show K/D by map for A', 'aria-expanded': 'false' },
    classList: { remove() {} },
    getAttribute(k) { return this.attrs[k]; },
    setAttribute(k, v) { this.attrs[k] = v; },
    focus() { this.focused++; },
    replaceWith(b) { board[board.indexOf(this)] = b; },
  });
  let board = [];
  const grid = { contains: (b) => board.includes(b), querySelectorAll: () => board };
  const redrawn = (week) => {
    const [held, twin] = [button(), button()];
    const popover = { contains: () => true, remove() {}, removeAttribute() {}, classList: { contains: () => true } };
    Object.assign(p.ctx, { __held: held, __twin: twin, __week: week, __popover: popover });
    p.run("activeTrigger = __held; activePopover = __popover; popoverMatches.set(__held, { start_time: 'last' }); popoverMatches.set(__twin, { start_time: __week })");
    board = [held];
    p.call('keepingPopover', grid, () => { board = [twin]; });
    return { kept: board[0] === held, open: p.run('!!activePopover'), focused: [held.focused, twin.focused], expanded: twin.attrs['aria-expanded'] };
  };
  assert.deepEqual(redrawn('last'), { kept: true, open: true, focused: [0, 0], expanded: 'false' }, 'another body of the same week');
  assert.deepEqual(redrawn('new'), { kept: false, open: false, focused: [0, 1], expanded: 'false' }, 'a body of the next week');
});

test('summaryTurned: one tier later in the summary asks for the copy, the readers going, whatever the minute, or on a relink only while the region is left out (js/standings.js)', async () => {
  const { p, turn, old, fill } = leftOut();
  for (const m of old) p.run(`matchDataCache.set('${m.id}', ${JSON.stringify(m)})`);
  const summary = (turned, age = 30e3) => old.forEach((m) => p.run(`latestSummary.set('${m.id}',
    { start: ${turned.includes(m.id) ? turn : Date.parse(m.start_time)}, score: 0, at: ${p.clock.now - age} })`));
  const plain = p.run('assignNA');
  summary(['1-2']);
  assert.equal(p.call('summaryTurned', 'NA'), true, 'the first tier only after the window');
  for (const at of [turn, null]) {
    p.set('assignNA', at);
    assert.equal(p.call('summaryTurned', 'NA'), false, `after the window, ${at ? 'a relink' : 'the timer unread'}`);
  }
  p.set('assignNA', plain);
  p.clock.now = turn + p.run('RESET_FILL_MS');
  summary(['1-2']);
  assert.equal(p.call('summaryTurned', 'NA'), false, 'a day after the reset');
  p.clock.now = turn + p.run('RESET_ARRIVAL_MS') - 1;
  summary(['1-2']);
  for (const [drawn, what] of [[turn - p.run('RELINK_WEEK_MS'), 'none drawn'], [turn, 'one drawn']]) {
    p.set('resetNA', drawn);
    assert.equal(p.call('summaryTurned', 'NA'), true, `in the window, ${what}`);
  }
  p.run(`matchDataCache.set('2-1', { id: '2-1', start_time: new Date(${turn} - RELINK_WEEK_MS).toISOString() })`);
  p.run(`latestSummary.set('2-1', { start: ${turn}, score: 0, at: ${p.clock.now} })`);
  summary([]);
  assert.equal(p.call('summaryTurned', 'NA'), false, 'only the other region later');
  p.run("matchDataCache.delete('2-1')");
  summary(['1-2']);
  p.set('assignNA', turn);
  assert.equal(p.call('summaryTurned', 'NA'), false, 'a relink');
  p.clock.now = turn + 20 * MIN;
  await fill([], old);
  summary(['1-2']);
  for (const at of [plain, turn]) {
    p.set('assignNA', at);
    assert.equal(p.call('summaryTurned', 'NA'), true, `left out, ${at === turn ? 'a relink past its first minutes' : 'a plain reset'}`);
  }
  summary([]);
  assert.equal(p.call('summaryTurned', 'NA'), false, 'nothing later');
  summary(['1-2'], p.run('LATEST_SUMMARY_FRESH_MS') + 1);
  assert.equal(p.call('summaryTurned', 'NA'), false, 'an old summary');
});

test('offerLatest: at EU\'s reset, NA\'s week still running, the copy turns each EU tier it has, NA untouched (js/api.js, js/standings.js)', () => {
  const p = fresh();
  const turn = p.call('lastResetOf', 'EU', p.clock.now) + p.run('RELINK_WEEK_MS');
  p.clock.now = turn + MIN;
  p.set('assignEU', turn - p.run('RELINK_WEEK_MS'));
  const held = matches.filter((m) => m.id[0] === '2');
  for (const m of [...naTiers(), ...held]) p.call('keepNewestMatch', m);
  // The starts drawn, as the board leaves them: EU's says whether EU has turned.
  p.set('resetNA', turn - p.run('RELINK_WEEK_MS') + 8 * 60 * MIN);
  p.set('resetEU', turn - p.run('RELINK_WEEK_MS'));
  assert.equal(p.call('regionResetting', 'EU', p.clock.now), true);
  const offer = (bodies) => {
    p.ctx.__b = bodies;
    p.run('__b.forEach((b) => latestBodyAt.set(b, Date.now() - 30000)); offerLatest(__b)');
    return held.map((m) => Date.parse(p.run(`newestMatches.get('${m.id}').match.start_time`)) === turn);
  };
  const copy = held.map((m) => bodyAt(m, turn));
  assert.deepEqual(offer(copy.slice(1)), held.map((m, i) => i > 0), 'a tier missing: the others turn');
  assert.equal(p.run("newestMatches.get('1-1').match.start_time"), naTiers()[0].start_time, 'NA on its own week');
  assert.deepEqual(offer(copy), held.map(() => true), 'every tier');
  p.set('resetEU', turn);
  assert.equal(p.call('regionResetting', 'EU', p.clock.now), false, 'EU drawn on its new week: its reset is over');
});

test('peekLatest: at the turn an open map takes the new week from our copy, asked until every tier turns, then no more (js/standings.js)', async () => {
  const { p, turn, copy } = atTurn();
  const held = naTiers();
  for (const m of held) p.run(`matchDataCache.set('${m.id}', ${JSON.stringify(m)})`);
  p.set('resetNA', turn - p.run('RELINK_WEEK_MS'));
  // The other region, in hand on the week it still plays: it does not hold this one back.
  const other = bodyAt(matches.find((m) => m.id === '2-1'), turn - 24 * 60 * MIN);
  p.call('keepNewestMatch', other);
  const row = (start) => ({ start, score: 0, at: (p.clock.now - p.run('ownClockLead') - 20e3) / 1000 });
  const summary = (start) => ({ ...Object.fromEntries(held.map((m) => [m.id, row(start)])), '2-1': row(Date.parse(other.start_time)) });
  let sum = summary(turn), bodies = copy.slice(1), reads = 0, loads = 0, mapTold = [];
  p.set('fetchOwnApi', async () => sum);
  p.set('latestRead', async () => {
    reads++;
    p.ctx.__b = clone(bodies);
    p.run('__b.forEach((b) => latestBodyAt.set(b, Date.now() - 30000))');
    return p.ctx.__b;
  });
  p.set('loadStandings', async () => { loads++; });
  const weeks = () => held.map((m) => Date.parse(p.run(`newestMatches.get('${m.id}').match.start_time`)) === turn);
  const peek = async () => { reads = 0; mapTold = []; await p.call('peekLatest'); return reads; };
  const openMap = () => { p.set('activeTrigger', {}); p.set('mapAhead', (ids) => mapTold.push(...ids)); };

  openMap();
  sum = summary(turn - p.run('RELINK_WEEK_MS'));
  assert.equal(await peek(), 0, 'the summary still on the week that ended');
  sum = summary(turn);
  p.set('assignNA', turn);
  assert.equal(await peek(), 0, 'a relink: the game\'s to tell');
  p.set('assignNA', turn - p.run('RELINK_WEEK_MS'));
  p.set('mapAhead', null);
  assert.equal(await peek(), 0, 'no map open: the load reads the copy, the peek does not on its own');

  openMap();
  assert.equal(await peek(), 1, 'the copy short of a tier');
  assert.deepEqual([weeks(), mapTold.sort()], [held.map((m, i) => i > 0), held.slice(1).map((m) => m.id)], 'the tiers it has turn');
  bodies = copy;
  assert.equal(await peek(), 1, 'asked again at the next peek');
  assert.deepEqual(weeks(), held.map(() => true));
  assert.deepEqual(mapTold, [held[0].id], 'the open map is told to read');
  assert.equal(await peek(), 0, 'in hand: not asked again, though the board under the map is still on the old week');
  assert.equal(loads, 0, 'no load under an open map');
});

test('regionsInHand: a region answered with five tiers is in hand only with all five; a lone search match is not (js/standings.js)', () => {
  const p = fresh();
  const hold = (ids) => p.run(`matchDataCache.clear(); for (const id of ${JSON.stringify(ids)}) matchDataCache.set(id, {})`);
  p.run("standingsRegions = new Set(['1', '2'])");
  p.run("standingsTiers = new Map([['1', 5], ['2', 5]])");
  hold(['1-1', '1-2', '1-3', '1-4', '1-5', '2-1', '2-2', '2-3', '2-4', '2-5']);
  assert.equal(p.run('regionsInHand()'), true, 'control: all ten in hand keeps the cheap cycle');
  hold(['1-1', '1-2', '1-3', '1-4', '1-5', '2-5']);
  assert.equal(p.run('regionsInHand()'), false, 'EU has only 2-5 in hand');
  hold(['1-1', '1-2', '1-3', '1-4', '1-5']);
  assert.equal(p.run('regionsInHand()'), false, 'EU has none in hand');
  p.run("standingsTiers = new Map([['1', 5]])");
  hold(['1-1', '1-2', '1-3', '1-4', '1-5', '2-5']);
  assert.equal(p.run('regionsInHand()'), false, 'EU has answered but its tiers were never listed: one match in hand is not all');
});

test('loadStandings: a board drawn from the copy alone does not shrink the tiers a region has (js/standings.js)', async () => {
  const p = fresh();
  p.run("standingsRegions = new Set(['2']); standingsTiers = new Map([['2', 5]])");
  p.ctx.__lone = { id: '2-5', all_worlds: { red: [], blue: [], green: [] } };
  p.run(`fetchAllMatches = async () => null; loadStandingsByRegion = async () => { throw new Error('down'); };
    copyBoard = async () => [__lone]; showRegion = () => {}; updateRelinkFromMatches = () => {}; recordFightSamples = () => {};
    keepMapBadges = () => {}; primeMapBadges = () => {}`);
  await p.run("loadStandings('cycle')");
  assert.equal(p.run("standingsTiers.get('2')"), 5);
});
