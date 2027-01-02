// The teams' lines in the map's left corner and its big fight (js/maps.js mapFight, over js/api.js latestFightsFor):
// who is named, what lights the frame, and when there is nothing to say. The browser keeps the lines on the open map
// (map-fights.spec.mjs) and their room beside the score bar (layout-overflow.spec.mjs).
import test from 'node:test';
import assert from 'node:assert/strict';
import { MIN, cornerPage, fresh, paintCorners, stubEl } from './harness.mjs';

const TYPES = ['Center', 'RedHome', 'BlueHome', 'GreenHome'];
const [RED, BLUE, GREEN] = [0, 1, 2];
const p = fresh();
const sum = (l) => l.reduce((n, x) => n + x, 0);
const totals = (counts) => Object.fromEntries(TYPES.map((t, i) => [t, sum(counts.slice(i * 6, i * 6 + 3))]));
// Readings from steps of [minutes after the one before, EBG's kills, EBG's deaths], each [red, blue, green]; `rest`:
// the same of Red BL, one kill of Red on Blue a minute by default.
function readings(steps, { rest = true } = {}) {
  const counts = Array(24).fill(100);
  let at = 1000000;
  const out = [[at, [...counts]]];
  for (const [min, kills, deaths] of steps) {
    [...kills, ...deaths].forEach((n, i) => { counts[i] += n; });
    if (rest) { counts[6 + RED]++; counts[9 + BLUE]++; }
    out.push([at += min * 60, [...counts]]);
  }
  return out;
}
// killView's window from the reading `from` to the last one.
const viewOf = (reads, { from = 0, ...over } = {}) =>
  ({ rates: {}, base: { n: totals(reads[from][1]) }, high: totals(reads.at(-1)[1]), long: false, ...over });
// The arrays come from the page's own realm.
const own = (x) => JSON.parse(JSON.stringify(x));
const fight = (reads, over, type = 'Center') => own(p.call('mapFight', viewOf(reads, over), reads, type));
const STILL = [1, [0, 0, 0], [0, 0, 0]];

test('a team with no kill is left out when the other two surely made 70 % of them; under it, all three are named', () => {
  // Green kills nobody, so its deaths are all the kills outside the fight of Red and Blue.
  assert.deepEqual(fight(readings([[1, [12, 8, 0], [6, 8, 6]]])).rest, [RED, BLUE], '14 of 20');
  assert.deepEqual(fight(readings([[1, [12, 8, 0], [6, 7, 7]]])).rest, [RED, BLUE, GREEN], '13 of 20');
});

test('ten kills name a fight, nine do not', () => {
  assert.deepEqual(fight(readings([[1, [6, 4, 0], [4, 6, 0]]])), { kills: [6, 4, 0], lit: [], rest: [RED, BLUE] });
  assert.equal(fight(readings([[1, [5, 4, 0], [4, 5, 0]]])), null);
});

test('a big fight is 25 sure kills of one team on another in one step, and lights the killer and the killed', () => {
  assert.deepEqual(fight(readings([[1, [0, 25, 0], [25, 0, 0]]])).lit, [BLUE, RED], '25');
  assert.deepEqual(fight(readings([[1, [0, 24, 0], [24, 0, 0]]])).lit, [], '24');
  assert.deepEqual(fight(readings([[1, [0, 24, 0], [24, 0, 0]], [1, [0, 24, 0], [24, 0, 0]]])).lit, [], '48 in two steps of 24');
  // Blue killed 40, of both: no more than 20 are surely of either.
  assert.deepEqual(fight(readings([[1, [0, 40, 0], [20, 0, 20]]])).lit, [], '20 and 20');
  assert.deepEqual(fight(readings([[1, [20, 20, 0], [20, 20, 0]]])).lit, [], '20 each way');
  assert.deepEqual(fight(readings([[1, [0, 30, 0], [30, 0, 0]], [1, [6, 6, 0], [6, 6, 0]]]), { from: 1 }).lit, [], 'before the window');
  assert.deepEqual(fight(readings([[1, [30, 0, 0], [0, 0, 30]], [1, [0, 40, 0], [40, 0, 0]]])).lit, [BLUE, RED, GREEN], 'two pairs, three teams');
});

test('a third team with any kill is named under the pair, so the lines add up to the corner\'s number', () => {
  assert.deepEqual(fight(readings([[1, [0, 30, 0], [30, 0, 0]], [1, [20, 0, 20], [0, 20, 20]]])), { kills: [20, 30, 20], lit: [BLUE, RED], rest: [GREEN] });
  assert.deepEqual(fight(readings([[1, [0, 30, 0], [30, 0, 0]], [1, [0, 0, 2], [0, 2, 0]]])), { kills: [0, 30, 2], lit: [BLUE, RED], rest: [GREEN] });
  assert.deepEqual(fight(readings([[1, [108, 10, 2], [12, 104, 4]]])), { kills: [108, 10, 2], lit: [RED, BLUE], rest: [GREEN] });
  assert.deepEqual(fight(readings([[1, [0, 30, 0], [30, 0, 0]]])).rest, [], 'Green, with no kill, is left out');
});

test('kills that came in one step of more than 7 min light nothing: the other maps moved, this one may have been still', () => {
  const quiet = (min) => readings([[1, [6, 6, 0], [6, 6, 0]], ...Array(min - 1).fill(STILL), [1, [0, 30, 0], [30, 0, 0]]]);
  assert.deepEqual(fight(quiet(7)).lit, [BLUE, RED], '7 min');
  assert.deepEqual(fight(quiet(8)).lit, [], '8 min');
  assert.deepEqual(fight(readings([[1, [0, 30, 0], [30, 0, 0]], ...Array(9).fill(STILL)]), { from: 0 }).lit, [BLUE, RED], 'and stays lit inside the window');
});

test('what came back from a stop never lights: no step sooner than 3 min after it, then or as the window slides', () => {
  // EBG of a match whose counts stood still 684 s and came back in two steps, 72 s apart; the third is the same 72 s on.
  const two = [[684 / 60, [287, 146, 224], [205, 294, 165]], [72 / 60, [13, 21, 50], [17, 40, 27]]];
  const three = [...two, [72 / 60, [0, 40, 0], [40, 0, 0]]];
  assert.deepEqual(fight(readings(two)), { kills: [300, 167, 274], lit: [], rest: [RED, GREEN, BLUE] });
  for (const later of [0, 1, 6]) {
    const reads = readings([...three, ...Array(later).fill([1, [1, 1, 0], [1, 1, 0]])]);
    for (const from of [0, 1, 2]) assert.deepEqual(fight(reads, { from }).lit, [], `${later} min later, window from reading ${from}`);
  }
  const flowing = readings([[1, ...two[0].slice(1)], two[1]]);
  assert.equal(fight(flowing).lit.length, 3, 'the same counts with no stop before them');
});

test('a fight made after the return lights at once, from 3 min on, with the stop still in the window', () => {
  const after = (min) => readings([[12, [50, 50, 0], [50, 50, 0]], [min, [0, 30, 0], [30, 0, 0]]]);
  assert.deepEqual(fight(after(179 / 60)).lit, [], '179 s');
  assert.deepEqual(fight(after(3)).lit, [BLUE, RED], '3 min');
  // A window back from a gap in our history reaches past the stop, and is held to the same rule.
  assert.deepEqual(fight(after(3), { long: true }).lit, [BLUE, RED], 'the long window of a gap');
  assert.deepEqual(fight(after(1), { long: true }).lit, [], 'the gap itself and 1 min after it');
});

test('no lines when the window\'s ends are not both among the readings, or there is no window', () => {
  const reads = readings([[1, [20, 20, 0], [20, 20, 0]], [1, [20, 20, 0], [20, 20, 0]]]);
  const view = viewOf(reads);
  const ask = (v, r = reads) => p.call('mapFight', v, r, 'Center');
  assert.notEqual(ask(view), null);
  assert.equal(ask({ ...view, base: { n: { ...view.base.n, Center: view.base.n.Center + 1 } } }), null, 'the start');
  assert.equal(ask({ ...view, high: { ...view.high, Center: view.high.Center + 1 } }), null, 'the end');
  assert.equal(ask({ ...view, high: { ...view.high, GreenHome: 1 } }), null, 'another map\'s total is another moment');
  assert.equal(ask({ ...view, base: null }), null, 'the match\'s first count');
  assert.equal(ask({ ...view, rates: null }), null, 'no window');
  assert.equal(ask(view, null), null, 'no readings');
});

// ---- from the copy's entry to the corner ---------------------------------------------------------

const ID = '1-1';
const countsOf = (m) => TYPES.flatMap((t) => { const x = m.maps.find((y) => y.type === t); return [x.kills, x.deaths].flatMap((n) => [n.red, n.blue, n.green]); });
// The body's own counts less `kills` of Blue on Red on EBG.
const less = (counts, kills) => counts.map((n, i) => n - (i === BLUE || i === 3 + RED ? kills : 0));
// A corner 40 kills up in 10 min, 30 of them in the last of our readings; `entry` rewrites what the copy brought.
function corner(entry = (e) => e, over = {}) {
  const c = cornerPage({ rows: [[10 * MIN, -40], [MIN, -30], [0, 0]], ...over });
  const at = Math.floor(c.now / 1000);
  const now = countsOf(c.m);
  const e = entry({ id: ID, start: Date.parse(c.m.start_time), at, taken: null,
    fights: { reads: [[at - 600, less(now, 40)], ...[9, 8, 7, 6, 5, 4, 3, 2].map((m, i) => [at - m * 60, less(now, 39 - i)]), [at - 60, less(now, 30)], [at, now]] } });
  if (e) c.p.call('latestTakenKeep', e);
  return c;
}
const reads = (c) => c.p.call('latestFightsFor', c.m);
const linesOf = (r) => r.btn.kids[2];
const textOf = (n) => (n.hidden ? '' : n.kids.length ? n.kids.map(textOf).join('') : n.textContent);
const shown = (c) => {
  const wrap = stubEl('div');
  const r = paintCorners(c, wrap, undefined, reads(c));
  return { big: r.read.big, teams: linesOf(r).hidden ? null : linesOf(r).kids.map(textOf), tip: r.tip };
};

test('the corner names the teams in words and their kills, and its balloon explains what is on show', () => {
  const lit = shown(corner());
  assert.deepEqual(lit, { big: '40', teams: ['Big fight', '40 Blue0 Red'], tip: lit.tip });
  assert.match(lit.tip, / Each line is a team in the fight and its own kills\. Big fight: one team killed 25 or more of another within a few minutes\.$/);
  const none = shown(corner(() => null));
  assert.equal(none.teams, null);
  assert.equal(none.big, '40');
  assert.doesNotMatch(none.tip, /team/);
});

test('readings of another week, or not as our server writes them, are no lines', () => {
  const broken = (change) => corner((e) => { change(e.fights.reads, e); return e; });
  assert.equal(reads(broken((r, e) => { e.start -= 7 * 24 * 60 * MIN; })), null, 'last week\'s');
  for (const [what, change] of Object.entries({
    'a count gone down': (r) => { r[3][1][0] -= 5000; },
    'a count that is text': (r) => { r[3][1][0] = String(r[3][1][0]); },
    'a count missing': (r) => { for (const x of r) x[1].pop(); },
    'a time gone back': (r) => { r[3][0] = 5; },
    'a time that is text': (r) => { r[0][0] = 'x'; },
    'a reading that is none': (r) => { r[3] = null; },
    'more than our server keeps': (r) => { while (r.length < 41) r.unshift(r[0]); },
  })) assert.equal(reads(broken(change)), null, what);
  for (const fights of [undefined, null, {}, { reads: [] }, { reads: 'x' }]) {
    assert.equal(reads(corner((e) => ({ ...e, fights }))), null, JSON.stringify(fights));
  }
});

test('a body further along than the copy keeps the lines, and its kills, of no known time, light nothing', () => {
  const c = corner((e) => { e.fights.reads.pop(); return e; });
  assert.deepEqual(shown(c).teams, ['40 Blue', '0 Red']);
});
