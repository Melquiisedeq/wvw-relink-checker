// The open map's K/D this skirmish, over the board: what the copy's `since` and `start` give (js/api.js
// latestSkirmishOf, latestSkirmishFor) and the words it makes (js/maps.js paintSkirmish). When it takes its room, and
// that it follows the map's tabs, is the browser's (map-skirmish.spec.mjs).
import test from 'node:test';
import assert from 'node:assert/strict';
import { MIN, clone, fresh, openMatch, stubDom, stubEl } from './harness.mjs';

const ID = openMatch.id;
const WEEK = Date.parse(openMatch.start_time);
const SKIRMISH = 120 * MIN;
const TYPES = ['Center', 'RedHome', 'BlueHome', 'GreenHome'];
const countsOf = (m) => TYPES.flatMap((t) => { const x = m.maps.find((y) => y.type === t); return [x.kills, x.deaths].flatMap((n) => [n.red, n.blue, n.green]); });
const COUNTS = countsOf(openMatch);
// EBG: 30, 5 and 0 kills of Red, Blue and Green, 20, 0 and 15 deaths; nothing on the other maps.
const SINCE_START = [30, 5, 0, 20, 0, 15, ...Array(18).fill(0)];
const START = COUNTS.map((n, i) => n - SINCE_START[i]);

// A page `min` minutes into skirmish `n`, its copy's count begun `late` seconds after the turn and its body `ahead`
// skirmishes past it; `change` rewrites what the copy brought.
function kept({ n = 3, min = 30, late = 5, ahead = 0, change = () => {} } = {}) {
  const p = fresh();
  const turn = WEEK + (n - 1) * SKIRMISH;
  p.clock.now = turn + min * MIN;
  const m = clone(openMatch);
  m.skirmishes = [{ id: n + ahead, scores: {} }];
  const at = Math.floor(p.clock.now / 1000);
  const e = { id: ID, start: WEEK, at, taken: null, fights: { reads: [[at - 60, COUNTS], [at, COUNTS]], since: turn / 1000 + late, start: [...START] } };
  change(e.fights, e);
  p.call('latestTakenKeep', e);
  return { p, m, turn, of: (body = m) => JSON.parse(JSON.stringify(p.call('latestSkirmishFor', body))), lines: () => p.call('latestFightsFor', m) };
}

test('each team\'s kills and deaths since the skirmish began, and since when', () => {
  const c = kept();
  assert.deepEqual(c.of(), { since: c.turn + 5000, whole: true, counts: SINCE_START });
});

test('a body further along than the copy counts at once, in the same skirmish', () => {
  const c = kept();
  c.m.maps.find((x) => x.type === 'Center').kills.red += 7;
  assert.equal(c.of().counts[0], 37);
});

test('a count from the game\'s return, or of a skirmish already over, is not the whole skirmish\'s', () => {
  assert.equal(kept({ late: 60 - 1 }).of().whole, true, '59 s after the turn');
  assert.equal(kept({ late: 25 * 60 }).of().whole, false, 'back 25 min later');
  const over = kept({ min: 125 }).of();
  assert.deepEqual([over.whole, over.counts], [false, SINCE_START], 'the game still since before the turn: the last skirmish\'s, kept');
});

test('a broken start of the skirmish leaves no K/D, and the corner its lines', () => {
  const broken = {
    'no since': (f) => { delete f.since; },
    'since as text': (f) => { f.since = String(f.since); },
    'since before the week': (f) => { f.since = WEEK / 1000 - 1; },
    'since after the week': (f) => { f.since = WEEK / 1000 + 7 * 24 * 3600; },
    'since ahead of the clock': (f) => { f.since += 36 * 60; },
    'no start': (f) => { delete f.start; },
    'start as text': (f) => { f.start = '0'.repeat(24); },
    'start of three maps': (f) => { f.start = f.start.slice(0, 18); },
    'a start that is no number': (f) => { f.start[0] = null; },
    'a start below zero': (f) => { f.start[0] = -1; },
    'a start above the last reading': (f) => { f.start[23] = COUNTS[23] + 1; },
  };
  for (const [what, change] of Object.entries(broken)) {
    const c = kept({ change, ...{ 'since before the week': { n: 1, min: 1 }, 'since after the week': { n: 85 } }[what] });
    assert.equal(c.of(), null, what);
    assert.notEqual(c.lines(), null, `${what}: the corner`);
  }
  assert.equal(kept({ change: (f) => { f.reads = null; } }).of(), null, 'no readings');
});

test('a body already in the next skirmish adds nothing to the last one\'s, and takes it off after 5 min', () => {
  const c = kept({ min: 121, ahead: 1 });
  const body = clone(c.m);
  body.maps.find((x) => x.type === 'Center').kills.red += 7;
  assert.deepEqual(c.of(body).counts, SINCE_START);
  c.p.clock.now = c.turn + 125 * MIN;
  assert.notEqual(c.of(body), null, '5 min');
  c.p.clock.now += 1000;
  assert.equal(c.of(body), null, 'past them');
  // The game back from a stop over the turn: the 5 min count from when the body moved on, not from the turn.
  const back = kept({ min: 150 });
  assert.notEqual(back.of(), null);
  back.m.skirmishes[0].id++;
  back.p.clock.now += 4 * MIN;
  assert.notEqual(back.of(), null, '4 min after the return');
  back.p.clock.now += 2 * MIN;
  assert.equal(back.of(), null, '6 min after it');
});

test('a body still in the last skirmish adds nothing to the new one\'s', () => {
  const c = kept({ min: 1, ahead: -1 });
  const body = clone(c.m);
  body.maps.find((x) => x.type === 'Center').kills.red += 7;
  assert.deepEqual(c.of(body).counts, SINCE_START);
});

test('another week\'s body, or another match\'s, has none', () => {
  const c = kept();
  assert.equal(c.of({ ...c.m, start_time: new Date(WEEK + 7 * 24 * 60 * MIN).toISOString() }), null);
  assert.equal(c.of({ ...c.m, id: '2-5' }), null);
});

// ---- the words -----------------------------------------------------------------------------------

const SIDES = [['green', 'Mosswood'], ['red', '<b>Seven Pines</b>'], ['blue', 'Dragon\'s Claw']];
function painted(type, counts, whole = true) {
  const p = fresh();
  stubDom(p);
  const box = stubEl('div');
  const since = Date.UTC(2026, 11, 31, 14, 25);
  p.call('paintSkirmish', box, type, { since, whole, counts }, SIDES);
  const hour = p.call('hourText', since);
  const [head, body] = box.kids;
  return { p, box, hour, since, head: head.kids.map((k) => k.kids.map((x) => x.textContent).join('')), body, cards: body.kids.filter((k) => k.attrs.role === 'img') };
}

test('the cards follow the board\'s order, each read as one thing, a name as text', () => {
  const counts = Array(24).fill(0);
  counts.splice(12, 6, 1310, 5, 12, 1250, 0, 24);
  const b = painted('BlueHome', counts);
  assert.deepEqual(b.head, ['Blue BL only', `Skirmish K/D since ${b.hour}`]);
  assert.equal(b.box.attrs['aria-label'], `Blue BL only, skirmish K/D since ${b.hour}`);
  assert.deepEqual(b.cards.map((c) => c.attrs['aria-label']), [
    'Mosswood: K/D 0.50, 12 kills, 24 deaths',
    '<b>Seven Pines</b>: K/D 1.05, 1,310 kills, 1,250 deaths',
    'Dragon\'s Claw: K/D –, 5 kills, 0 deaths',
  ]);
  assert.equal(b.cards[1].kids[0].textContent, '<b>Seven Pines</b>');
  assert.equal(b.body.kids.length, 3, 'no words over them');
});

test('with no kill nor death on the map it says so, and since when the count is', () => {
  const words = (b) => b.body.kids.at(-1).textContent;
  const quiet = painted('BlueHome', SINCE_START);
  assert.equal(words(quiet), 'No kills on Blue BL yet this skirmish.');
  assert.equal(quiet.cards.length, 3, 'the cards keep their room');
  assert.ok(quiet.body.classList.contains('is-none'));
  const back = painted('Center', Array(24).fill(0), false);
  assert.equal(words(back), `No kills on EBG since ${back.hour}.`);
});

test('what says the same is not written again', () => {
  const b = painted('Center', SINCE_START);
  const was = b.body;
  b.p.call('paintSkirmish', b.box, 'Center', { since: b.since, whole: true, counts: [...SINCE_START] }, SIDES);
  assert.equal(b.box.kids[1], was);
  b.p.call('paintSkirmish', b.box, 'RedHome', { since: b.since, whole: true, counts: [...SINCE_START] }, SIDES);
  assert.notEqual(b.box.kids[1], was);
});
