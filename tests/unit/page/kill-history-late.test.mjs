// The kill history copy counts from when it was asked for, not from when the answer is processed (js/maps-early.js, getKillSheet):
// an answer held by a frozen tab or a sleeping computer arrives old and must not pass for new.
import test from 'node:test';
import assert from 'node:assert/strict';
import { MIN, fresh, OPEN_ID, stepOf } from './harness.mjs';

const HOUR = 60 * MIN;

// One ask goes out at T0 and is answered `delay` later with rows dated at the ask; returns how many asks went out
// when `getKillSheet(maxAge)` is read `after` past the answer.
async function readAfterLateAnswer(delay, after, maxAge) {
  const p = fresh();
  const T0 = p.clock.now;
  let asks = 0;
  let release;
  p.ctx.__hold = () => { asks++; return asks > 1 ? Promise.resolve(Date.now()) : new Promise((r) => { release = r; }); };
  p.run(`readOwnKills = () => __hold().then((at) => new Map([['${OPEN_ID}', [{ at, n: { Center: 0, RedHome: 0, BlueHome: 0, GreenHome: 0 } }]]]))`);
  p.run('killSheet = null; killSheetAt = 0; killSheetAskedAt = 0');
  const first = p.run('getKillSheet()');
  p.clock.now = T0 + delay;
  release(T0);
  await first;
  const answeredAt = p.run('killSheetAt');
  const askedAt = p.run('killSheetAskedAt');
  p.clock.now += after;
  await p.run(maxAge === undefined ? 'getKillSheet()' : `getKillSheet(${maxAge})`);
  return { asks, answeredAt, askedAt, T0 };
}

for (const [name, delay, asked] of [
  ['21 h late', 21 * HOUR, 2],
  ['6 min late', 6 * MIN, 2],
  ['exactly the TTL late', 5 * MIN, 2],
  ['a second short of the TTL', 5 * MIN - 1000, 1],
]) {
  test(`getKillSheet: an answer ${name} is not served as new to the next read (js/maps-early.js)`, async () => {
    const { asks } = await readAfterLateAnswer(delay, 0);
    assert.equal(asks, asked);
  });
}

test('getKillSheet: the copy of an answer 1 min late is still served for the rest of its TTL, counted from the ask (js/maps-early.js)', async () => {
  const { asks } = await readAfterLateAnswer(MIN, 2 * MIN);
  assert.equal(asks, 1, 'control: an answer in time is not asked again');
  const late = await readAfterLateAnswer(MIN, 4 * MIN);
  assert.equal(late.asks, 2, 'its TTL ran from the ask, not from the answer');
});

test('getKillSheet: a copy asked again at the open map\'s pace (maxAge) counts from the ask too (js/maps-early.js)', async () => {
  const { asks } = await readAfterLateAnswer(2 * MIN, 0, 60 * 1000);
  assert.equal(asks, 2, 'an answer 2 min late is older than 1 min');
});

test('getKillSheet: killSheetAt is the time of the ask, however late the answer comes (js/maps-early.js)', async () => {
  const { answeredAt, askedAt, T0 } = await readAfterLateAnswer(21 * HOUR, 0);
  assert.equal(answeredAt, T0);
  assert.equal(askedAt, T0, 'the ask is still recorded for the next one');
});

// A body kept at its first sight, then the copy that was asked at T0 reaches the page 21 h later with one line at T0
// (the body's own kills, or `extra` more on Center).
async function keptAfterLateCopy(extra) {
  const p = fresh();
  const T0 = p.clock.now;
  p.call('keepNewestMatch', stepOf(1));
  p.run(`newestMatches.get('${OPEN_ID}').rose = false; newestMatches.get('${OPEN_ID}').at = ${T0 + 30 * MIN}`);
  const first = p.run(`newestMatches.get('${OPEN_ID}').at`);
  p.ctx.__week = Date.parse(stepOf(1).start_time);
  p.ctx.__extra = extra;
  let release;
  p.ctx.__hold = () => new Promise((r) => { release = r; });
  p.run(`readOwnKills = () => __hold().then((at) => { const n = { ...fightTotals(newestMatches.get('${OPEN_ID}').match) };
    n.Center += __extra; return new Map([['${OPEN_ID}', [{ at: Math.max(at, __week), n }]]]); })`);
  p.run('killSheet = null; killSheetAt = 0; killSheetAskedAt = 0');
  const asked = p.run('getKillSheet()');
  p.clock.now = T0 + 21 * HOUR;
  release(T0);
  await asked;
  return { first, at: p.run(`newestMatches.get('${OPEN_ID}').at`), line: Math.max(T0, p.run('__week')) };
}

test('ageFromHistory: a body is not backdated by a copy that arrives 21 h late and holds its own kills (js/maps-early.js)', async () => {
  const { first, at } = await keptAfterLateCopy(0);
  assert.equal(at, first, 'the history is not alive: a first sight stays what this page saw');
});

test('ageFromHistory: a late copy with more kills than the body dates it at its own line, never newer (js/maps-early.js)', async () => {
  const { first, at, line } = await keptAfterLateCopy(5);
  assert.equal(at, line);
  assert.ok(at < first);
});
