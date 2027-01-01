// What a stall of the game's API hides (worker/captures.mjs), from the two readings around it.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { hiddenCaptures, tierOf } from '../../../worker/captures.mjs';
import { prng } from '../prng.mjs';

const FROM = 1790769600;
const at = (min) => FROM + min * 60;
const [RED, BLUE, GREEN] = [0, 1, 2];
const [CAMP, TOWER, KEEP, CASTLE] = [0, 1, 2, 3];

// rows: [id, type, team, points, taken (min from the start of the stall), then the same three after it].
function hidden(rows, min) {
  const before = new Map(rows.map(([id, , team, points, taken]) => [id, { team, points, flipped: taken === null ? null : at(taken) }]));
  const after = rows.map(([id, type, , , , team, points, taken]) => ({ id, map: id.split('-')[0], type, team, points, flipped: at(taken) }));
  return hiddenCaptures(before, after, FROM, at(min));
}

// The expected numbers are those of the reference in Python that the method was chosen and measured with.
test('the estimate is the one that was measured, in every type and for a retake', () => {
  const r = hidden([
    ['38-1', CAMP, RED, 10, -40, BLUE, 2, 28], ['38-2', CAMP, GREEN, 25, -200, GREEN, 2, 31],
    ['38-3', TOWER, BLUE, 125, -90, RED, 25, 12], ['38-4', CAMP, RED, 5, -3, RED, 5, -3],
    ['95-1', KEEP, GREEN, 300, -300, GREEN, 300, -300], ['95-2', TOWER, RED, 25, -6, GREEN, 25, 33],
    ['38-5', CAMP, -1, 5, -400, GREEN, 2, 18], ['95-3', CAMP, RED, 12, -120, BLUE, 2, 30],
    ['1099-1', CASTLE, BLUE, 200, -20, RED, 200, 9], ['1099-2', CAMP, BLUE, 2, -10, BLUE, 2, -10]
  ], 35);
  const near = (list, want, by) => want.forEach((x, i) => assert.ok(Math.abs(list[i] - x) < by, `${i}: ${list[i]}, not ${x}`));
  near(r.flips, [1.3535, 1.1763, 1.4723, 0.2094, 0.1438, 0.2166, 0, 0, 0, 0, 0, 0.0032], 0.0002);
  near(r.points, [36.837, 20.969, 17.746], 0.002);
});

test('taken back by the team that had it: another team took it at least once, even with no room for it in the stall', () => {
  for (const [taken, min] of [[20, 25], [4, 6]]) {
    const { flips, points } = hidden([['38-1', CAMP, RED, 25, -100, RED, 2, taken]], min);
    assert.ok(flips[RED] >= 1, 'the take back is one of its own');
    assert.ok(flips[BLUE] + flips[GREEN] >= 1 - 1e-9, String(taken));
    assert.ok(points[BLUE] + points[GREEN] >= 25 - 1e-9, 'the first take paid the full value');
  }
});

test('the first take in a stall is at the tier of the reading before it, the ones after it at T0', () => {
  // A T2 tower of Red's: to Blue, and taken back. The four numbers of a team are T0 to T3.
  const tower = (r, team) => Array.from(r.tiers.slice((TOWER * 3 + team) * 4, (TOWER * 3 + team) * 4 + 4));
  const near = (got, want, what) => got.forEach((x, i) => assert.ok(Math.abs(x - want[i]) < 1e-9, what + ': ' + got));
  const once = hidden([['38-1', TOWER, RED, 200, -100, BLUE, 25, 3]], 6);
  const others = once.flips[TOWER * 3 + GREEN];
  near(tower(once, GREEN), [0, 0, others, 0], 'hidden before Blue');
  near(tower(once, BLUE), [once.flips[TOWER * 3 + BLUE] + others, 0, -others, 0], 'Blue, whose take was then the second');
  const back = hidden([['38-1', TOWER, RED, 200, -100, RED, 25, 20]], 25);
  assert.ok(Math.abs(tower(back, BLUE)[2] + tower(back, GREEN)[2] - 1) < 1e-9, 'one first take, at T2');
  near(tower(back, RED).slice(1), [0, 0, 0], 'the take back');
  assert.ok(tower(back, RED)[0] >= 1);
});

test('nothing taken in the stall, or a row that kept no dates, adds nothing', () => {
  const none = { flips: new Float64Array(12), points: new Float64Array(3), tiers: new Float64Array(48) };
  assert.deepEqual(hidden([['38-1', CAMP, RED, 5, -30, RED, 10, -30], ['38-2', TOWER, BLUE, 40, -3, BLUE, 40, -3]], 40), none);
  assert.deepEqual(hidden([['38-1', CAMP, RED, 5, null, BLUE, 2, 20]], 40), none);
  assert.deepEqual(hidden([['38-1', CAMP, RED, 5, -30, -1, 2, 20]], 40), none, 'lost to no team');
  assert.deepEqual(hidden([], 40), none);
});

test('a take dated ahead of the clock is one of the end of the stall', () => {
  const taken = (min) => hidden([['38-1', CAMP, RED, 5, -30, BLUE, 2, min]], 40);
  assert.deepEqual(taken(400), taken(40));
});

// Any two readings, a date ahead of the clock and an objective of no team among them.
test('never less than the plain count, never more takes than fit in the time, no team below zero', () => {
  const rnd = prng(222);
  for (let i = 0; i < 300; i++) {
    const min = 6 + rnd.int(175);
    const rows = Array.from({ length: 1 + rnd.int(30) }, (_, k) => {
      const had = [rnd.int(4), rnd.int(4) - 1, rnd() < 0.5 ? rnd.int(501) : [10, 200, 400, 250][rnd.int(4)], -rnd.int(600)];
      return ['38-' + k, ...had, ...(rnd() < 0.5 ? [had[1], had[2], had[3]] : [rnd.int(4) - 1, 2, rnd.int(min + 20)])];
    });
    const { flips, points, tiers } = hidden(rows, min);
    const plain = [0, 0, 0];
    const seen = Array(48).fill(0);
    let turned = 0;
    for (const [, type, team, value, was, owner, , taken] of rows) {
      if (owner < 0 || taken <= was) continue;
      turned++;
      if (owner === team) continue;
      plain[owner] += value;
      seen[(type * 3 + owner) * 4 + tierOf(type, value)]++;
    }
    assert.ok(flips.every((n) => n >= 0 && Number.isFinite(n)), 'round ' + i);
    assert.ok(flips.reduce((a, b) => a + b) <= turned * (min / 5 + 2), 'round ' + i);
    assert.ok(tiers.every((n, k) => seen[k] + n >= -1e-9), 'no tier below zero, round ' + i);
    flips.forEach((n, k) => assert.ok(Math.abs(tiers.slice(k * 4, k * 4 + 4).reduce((a, b) => a + b) - n) < 1e-9, 'the tiers add up, round ' + i));
    assert.ok(points.every((p, c) => plain[c] + p >= -1e-6), 'round ' + i);
    assert.ok(points.reduce((a, b) => a + b) >= -1e-6, 'round ' + i);
  }
});
