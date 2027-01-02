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
  assert.deepEqual(c.of(), { since: c.turn + 5000, whole: true, late: false, counts: SINCE_START });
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

test('a count begun over 5 min into the skirmish says so, before and after the skirmish ends', () => {
  assert.equal(kept({ late: 5 * 60 }).of().late, false);
  assert.equal(kept({ late: 5 * 60 + 1 }).of().late, true);
  assert.equal(kept({ late: 9 * 60, min: 122 }).of().late, true);
  assert.equal(kept({ min: 122 }).of().late, false, 'whole, and the game not back from the turn');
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

test('once the body moves on, the last count seen stands, not an older copy\'s', () => {
  const c = kept({ min: 119 });
  const ebg = c.m.maps.find((x) => x.type === 'Center').kills;
  ebg.red += 280;
  assert.equal(c.of().counts[0], 310);
  c.p.clock.now += 2 * MIN;
  const next = clone(c.m);
  next.skirmishes[0].id++;
  next.maps.find((x) => x.type === 'Center').kills.red += 4;
  assert.equal(c.of(next).counts[0], 310, 'over the turn');
  // A newer copy of the same skirmish, still short of what was seen on one map and past it on another.
  const more = [...COUNTS];
  more[0] += 100;
  more[1] += 2;
  c.p.call('latestTakenKeep', { id: ID, start: WEEK, at: c.turn / 1000 + 119 * 60 + 30, taken: null,
    fights: { reads: [[c.turn / 1000 + 119 * 60, more]], since: c.turn / 1000 + 5, start: [...START] } });
  assert.deepEqual(c.of(next).counts.slice(0, 2), [310, 7]);
});

// The copy of `min` minutes into the week's third skirmish, EBG's six counts `ebg`; `since` and `start` as they come.
const onEbg = (ebg, others = COUNTS) => [...ebg, ...others.slice(6)];
const copy = (c, min, ebg, since, start) => {
  const last = onEbg(ebg);
  const at = c.turn / 1000 + min * 60;
  c.p.call('latestTakenKeep', { id: ID, start: WEEK, at, taken: null, fights: { reads: [[at, last]], since, start: start || last } });
};
const body = (m, ebg, id) => {
  const b = clone(m);
  const map = b.maps.find((x) => x.type === 'Center');
  for (const [i, what] of ['kills', 'deaths'].entries()) map[what] = { red: ebg[i * 3], blue: ebg[i * 3 + 1], green: ebg[i * 3 + 2] };
  if (id) b.skirmishes[0].id = id;
  return b;
};
const EBG = COUNTS.slice(0, 6);
const more = (n, ebg = EBG) => [ebg[0] + n, ...ebg.slice(1)];
const few = (n) => [n, 0, 0, 0, 0, 0];

test('a map the game zeroes starts over with the copy and the body of after, and so does the next skirmish', () => {
  const c = kept({ min: 30 });
  assert.equal(c.of(body(c.m, more(9))).counts[0], 39);
  assert.equal(c.of(body(c.m, few(0))).counts[0], 30, 'zeroed, the copy not there yet: the copy\'s');
  const zeroed = c.turn / 1000 + 31 * 60;
  c.p.clock.now += 2 * MIN;
  copy(c, 31, few(2), zeroed);
  assert.equal(c.of(body(c.m, few(2))).counts[0], 0, 'the copy there, and the body of after');
  copy(c, 32, few(8), zeroed, onEbg(few(2)));
  assert.equal(c.of(body(c.m, few(8))).counts[0], 6, 'a copy later');
  c.p.clock.now = c.turn + 121 * MIN;
  assert.equal(c.of(body(c.m, few(12), 4)).counts[0], 6, 'over the next turn');
  copy(c, 121, few(11), c.turn / 1000 + 7200, onEbg(few(9)));
  assert.equal(c.of(body(c.m, few(14), 4)).counts[0], 5, 'the next skirmish');
});

test('a count begun late, its copy standing still, only rises with the body', () => {
  const ebg = few(40);
  const c = kept({ min: 40, late: 25 * 60, change: (f) => { f.reads = [[f.reads[0][0], onEbg(ebg)]]; f.start = onEbg(ebg); } });
  const seen = [33, 99, 165, 400, 695].map((n) => c.of(body(c.m, more(n, ebg))).counts[0]);
  assert.deepEqual(seen, [33, 99, 165, 400, 695]);
});

test('what was seen before the count started over is not held past the turn', () => {
  const from = START.slice(0, 6);
  for (const [what, since, ebg] of [['from another hour', 31 * 60, from], ['from other counts', 5, few(1)]]) {
    const c = kept({ min: 30 });
    assert.equal(c.of(body(c.m, more(9))).counts[0], 39);
    c.p.clock.now = c.turn + 121 * MIN;
    copy(c, 31, more(3, ebg), c.turn / 1000 + since, [...ebg, ...START.slice(6)]);
    assert.equal(c.of(body(c.m, few(12), 4)).counts[0], 3, what);
  }
});

// The page with a fresh summary no score ahead, `at` seconds old; whether the copy is asked for.
function wanted(c, { at = 0, score = 0, start = WEEK } = {}) {
  c.p.run(`newestMatches.set('${ID}', { match: null, at: Date.now() })`);
  c.p.ctx.__m = c.m;
  c.p.run(`newestMatches.get('${ID}').match = __m`);
  c.p.call('latestSummaryLearn', { [ID]: { start, score, at: Math.floor(c.p.clock.now / 1000) - at } });
  return c.p.call('latestWanted', [ID]);
}

test('a body past the copy\'s skirmish asks for the copy, once there is a newer one', () => {
  const c = kept({ min: 119 });
  c.p.clock.now += 2 * MIN;
  assert.equal(wanted(c), false, 'the same skirmish');
  c.m.skirmishes[0].id++;
  assert.equal(wanted(c), true);
  assert.equal(wanted(c, { at: 120 }), false, 'the copy read already');
  assert.equal(wanted(c, { start: WEEK - 7 * 24 * 60 * MIN }), false, 'another week\'s summary');
  c.p.call('latestTakenKeep', { id: ID, start: WEEK, at: c.p.clock.now / 1000 - 1, taken: null, fights: null });
  assert.equal(wanted(c), false, 'a copy with no count');
});

test('a map opened long after the turn, its game just back, asks at once', () => {
  const c = kept({ min: 150, ahead: 1 });
  c.p.clock.now += MIN;
  c.p.run('latestAskedAt = Date.now() - 60000');
  assert.equal(wanted(c), true);
  c.p.clock.now += 6 * MIN;
  c.p.run('latestAskedAt = Date.now() - 60000');
  assert.equal(wanted(c), false, '5 min on, every 5 min');
  c.m.skirmishes[0].id = 5;
  copy(c, 200, EBG, c.turn / 1000 + 7200);
  c.p.clock.now = c.turn + 241 * MIN;
  c.p.run('latestAskedAt = Date.now() - 60000');
  assert.equal(wanted(c), true, 'the next turn, as the first');
});

test('a copy that goes on without ever turning is asked every 30 s for 5 min, then every 5 min', () => {
  const c = kept({ min: 120, ahead: 1 });
  const asks = [];
  for (let s = 0; s < 120 * 60; s += 30) {
    c.p.clock.now = c.turn + 120 * MIN + s * 1000;
    if (!wanted(c)) continue;
    asks.push(s / 60);
    c.p.run('latestAskedAt = Date.now()');
    copy(c, 120 + (s - 1) / 60, EBG, c.turn / 1000 + 5, START);
  }
  assert.equal(asks.filter((m) => m <= 5).length, 10);
  assert.equal(asks.filter((m) => m < 60).length, 20, 'the first hour');
  assert.equal(asks.filter((m) => m >= 60).length, 12, 'the second');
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
function painted(type, counts, whole = true, late = false) {
  const p = fresh();
  stubDom(p);
  const box = stubEl('div');
  const since = Date.UTC(2026, 11, 31, 14, 25);
  p.call('paintSkirmish', box, type, { since, whole, late, counts }, SIDES);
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

test('a count begun late is marked, seen and read, its numbers as they are', () => {
  const counts = Array(24).fill(0);
  counts.splice(18, 6, 1, 43, 5, 1, 5, 44);
  const [b, whole] = [painted('GreenHome', counts, false, true), painted('GreenHome', counts)];
  assert.equal(b.head[1], `Skirmish K/D ⚠ since ${b.hour}`);
  const since = (x) => x.box.kids[0].kids[1].kids.at(-1);
  assert.deepEqual([since(b), since(whole)].map((e) => [e.className.includes('is-late'), !!e.title]), [[true, true], [false, false]]);
  assert.equal(b.box.attrs['aria-label'], `Green BL only, skirmish K/D since ${b.hour}, kills before that not counted`);
  assert.deepEqual(b.cards.map((c) => c.attrs['aria-label']), whole.cards.map((c) => c.attrs['aria-label']));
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
  b.p.call('paintSkirmish', b.box, 'Center', { since: b.since, whole: true, late: false, counts: [...SINCE_START] }, SIDES);
  assert.equal(b.box.kids[1], was);
  b.p.call('paintSkirmish', b.box, 'RedHome', { since: b.since, whole: true, late: false, counts: [...SINCE_START] }, SIDES);
  assert.notEqual(b.box.kids[1], was);
});

// The K/D window's This skirmish tab (js/stat-popovers.js).
function kdWindow(opts) {
  const c = kept(opts);
  stubDom(c.p);
  c.p.set('positionPopover', () => {});
  const pop = stubEl('div');
  const draw = c.p.call('renderMapKdPopoverContent', pop, 'Server', c.m, 'red', stubEl('button'));
  return { ...c, pop, draw, pick: (name) => pop.querySelectorAll('.pop-tab').find((t) => t.textContent === name).on.click({ stopPropagation() {} }),
    said: () => ['.hint', '.trend-count'].map((at) => pop.querySelector(at)?.textContent.replace(/\u00a0/g, ' ').replace(/since .+?(?=\.?$)/, 'since HH:MM') ?? ''),
    rows: () => pop.querySelectorAll('.pop-kd-row').length };
}

test('the K/D window adds the four maps of the count the open map shows, side by side with the week', () => {
  const counts = COUNTS.map((_, i) => i + 1);
  const c = kept({ change: (f) => { f.start = COUNTS.map((n, i) => n - counts[i]); } });
  for (const [side, color] of ['red', 'blue', 'green'].entries()) {
    const { maps, whole } = JSON.parse(JSON.stringify(c.p.call('skirmishKd', c.m, color)));
    assert.equal(whole, true);
    assert.deepEqual(maps, TYPES.map((type, i) => ({ type, kills: { [color]: counts[i * 6 + side] }, deaths: { [color]: counts[i * 6 + 3 + side] } })), color);
  }
});

test('without the count the K/D window is the week\'s, with no tabs', () => {
  const without = kdWindow({ change: (f) => { delete f.start; } });
  assert.equal(without.pop.querySelectorAll('.pop-tab').length, 0);
  assert.equal(without.pop.querySelectorAll('.pop-kd-row').length, 4);
  assert.equal(kdWindow().pop.querySelectorAll('.pop-tab').length, 2);
});

test('the skirmish tab says since when it counts only off the turn, and a line of text instead of zeros', () => {
  const none = (f) => { f.start = [...COUNTS]; };
  const said = (opts, { later = 0, ahead = 0 } = {}) => {
    const c = kdWindow(opts);
    c.pick('This skirmish');
    if (later) { c.p.clock.now += later * MIN; c.m.skirmishes[0].id += ahead; c.draw(c.m); }
    return [...c.said(), c.rows()];
  };
  assert.deepEqual(said(), ['', '', 4], 'from the turn');
  assert.deepEqual(said({ late: 4 * 60 }), ['', 'since HH:MM', 4], 'from the game\'s return');
  assert.deepEqual(said({ late: 25 * 60 }), ['', '⚠ since HH:MM', 4], 'from its late return');
  assert.deepEqual(said({ change: none }), ['No kills or deaths yet this skirmish.', '', 0]);
  assert.deepEqual(said({ late: 25 * 60, change: none }), ['No kills or deaths since HH:MM.', '', 0]);
  assert.deepEqual(said({ min: 119 }, { later: 10, ahead: 1 }), ['No numbers for this skirmish yet.', '', 0], 'the count gone');
});

test('the open window is due again when the same body reads another way, on the skirmish tab alone', () => {
  const c = kdWindow({ min: 119 });
  c.p.clock.now += 5 * MIN;
  assert.equal(c.draw.due(), false, 'the week does not move with the clock');
  c.pick('This skirmish');
  assert.equal(c.draw.due(), false, 'just drawn');
  const turning = kdWindow({ min: 119 });
  turning.pick('This skirmish');
  turning.p.clock.now += 5 * MIN;
  assert.equal(turning.draw.due(), true, 'the skirmish ended');
});
