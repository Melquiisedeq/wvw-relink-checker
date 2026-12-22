// The page's rules in js/maps-early.js, run in Node without a browser: the scripts load into a node:vm and the rules are fed
// bodies from the e2e recording, mutated by a fixed-seed PRNG where a test says so (page/harness.mjs).
import test from 'node:test';
import assert from 'node:assert/strict';
import { recordedAt, matches, prng, MIN, clone, fresh, timers, state, openMatch, OPEN_ID, stepOf, FLIP_TO, happened } from './harness.mjs';

// A live match whose four maps carry `perType` kills (all on the red side).
function liveWith(base, perType) {
  const m = clone(base);
  for (const map of m.maps) {
    map.kills = { red: perType[map.type] || 0, blue: 0, green: 0 };
  }
  return m;
}

const TYPES = ['Center', 'RedHome', 'BlueHome', 'GreenHome'];

function sheetOf(p, id, rows) {
  p.set('killSheet', new Map([[id, rows]]));
}

test('killView: a fight lights the swords; a stopped or silent body does not (js/maps-early.js)', () => {
  const p = fresh();
  const base = matches[0];
  const now = p.clock.now;
  const rows = [10, 5, 0].map((back) => ({
    at: now - back * MIN,
    n: { Center: 1000 - back * 12, RedHome: 10, BlueHome: 10, GreenHome: 10 },
  }));
  sheetOf(p, base.id, rows);
  const m = liveWith(base, { Center: 1000, RedHome: 10, BlueHome: 10, GreenHome: 10 });
  p.call('keepNewestMatch', m);
  const busy = p.call('killView', m, TYPES);
  assert.equal(busy.hot, 'Center');
  assert.equal(busy.frozen, false);
  assert.equal(busy.clock, now);
  // The same body, nothing offered for seven minutes: the score is frozen.
  p.clock.now += 7 * MIN;
  const frozen = p.call('killView', m, TYPES, p.clock.now);
  assert.equal(frozen.frozen, true);
  assert.equal(frozen.hot, null);
  // A match that is over is neutral, whatever the history says.
  const over = clone(m);
  over.end_time = new Date(now - MIN).toISOString();
  const none = p.call('killView', over, TYPES, p.clock.now);
  assert.equal(none.hot, null);
  assert.equal(none.rates, null);
  assert.equal(none.clock, 0);
});

test('killView: alive only when this page saw the score rise within 3 minutes (js/maps-early.js)', () => {
  const p = fresh();
  const base = matches[0];
  const body = { Center: 1000, RedHome: 10, BlueHome: 10, GreenHome: 10 };
  sheetOf(p, base.id, [{ at: p.clock.now, n: body }]);
  const m = liveWith(base, body);
  p.call('keepNewestMatch', m);
  assert.equal(p.call('killView', m, TYPES, p.clock.now).alive, false, 'a first sight, no rise watched');
  p.clock.now += MIN;
  const up = clone(m);
  up.scores.red = (Number(up.scores.red) || 0) + 1;
  p.call('keepNewestMatch', up);
  assert.equal(p.call('killView', up, TYPES, p.clock.now).alive, true, 'the score just rose');
  assert.equal(p.call('killView', up, TYPES, p.clock.now + 2 * MIN).alive, true, 'rose 2 min ago');
  assert.equal(p.call('killView', up, TYPES, p.clock.now + 4 * MIN).alive, false, 'rose 4 min ago');
});

test('killView: a catch-up step after a long stall lights nothing (js/maps-early.js)', () => {
  const p = fresh();
  const base = matches[1];
  const now = p.clock.now;
  sheetOf(p, base.id, [
    { at: now - 60 * MIN, n: { Center: 100, RedHome: 0, BlueHome: 0, GreenHome: 0 } },
    { at: now - 59 * MIN, n: { Center: 100, RedHome: 0, BlueHome: 0, GreenHome: 0 } },
    { at: now, n: { Center: 900, RedHome: 0, BlueHome: 0, GreenHome: 0 } },
  ]);
  const m = liveWith(base, { Center: 900 });
  p.call('keepNewestMatch', m);
  assert.equal(p.call('killView', m, TYPES).hot, null);
});

// Whoever looks, and when, the kills carry one time: that of the first body kept with their total.
function killBodies() {
  const p = fresh();
  const base = matches[0];
  const body = (center, score) => {
    const m = liveWith(base, { Center: center });
    m.scores.red += score;
    return m;
  };
  // Offered at `at`; `dated` is our copy's date for it, left out for the game's own body.
  const offer = (m, at, dated) => {
    p.clock.now = at;
    if (dated) { p.ctx.__m = m; p.run(`latestBodyAt.set(__m, ${dated})`); }
    p.call('keepNewestMatch', m);
    return m;
  };
  const look = (m, at) => { p.clock.now = at; return p.call('killView', m, TYPES); };
  const summary = (m, at) => p.call('latestSummaryLearn', { [m.id]: { start: Date.parse(m.start_time), score: p.call('colorSum', m.scores), at: at / 1000 } });
  return { p, base, body, offer, look, summary };
}

// `logged`: each body enters the fight log as the page's reads put it there. The one that brings the kills comes too soon
// after the last sample to be written, the next, with a higher score alone, is.
for (const logged of [false, true]) {
  test(`killView: the kills are dated by the body that brought them, not by the first look nor by a later score${logged ? ', nor by the sample of one' : ''} (js/maps-early.js)`, () => {
    const { p, base, body, offer, look } = killBodies();
    const S = 1000;
    const R = p.clock.now + 100 * S;
    sheetOf(p, base.id, [[R - 10 * MIN - S, 36579], [R - 9 * MIN + 19 * S, 36579], [R - 5 * MIN, 36665], [R - 50 * S, 36665]]
      .map(([at, Center]) => ({ at, n: { Center, RedHome: 0, BlueHome: 0, GreenHome: 0 } })));
    const read = (m, at, dated) => {
      offer(m, at, dated);
      if (logged) p.call('recordFightSamples', [m], at);
      return m;
    };
    const before = read(body(36665, 0), R - 30 * S, R - 40 * S);
    read(body(36738, 10), R + 8 * S, R);
    const kept = read(body(36738, 20), R + 28 * S, R + 20 * S);
    offer(clone(before), R + 30 * S);
    const samples = (p.call('readFightLog')[base.id] || []).map((s) => [s.at - R, s.n.Center]);
    assert.deepEqual(clone(samples), logged ? [[-40 * S, 36665], [20 * S, 36738]] : [], 'the state: what the log holds');
    const v = look(kept, R + 34 * S);
    assert.equal(v.clock - R, 0, 'nobody looked before the second body, and a group behind answered in between');
    assert.equal(v.rates.per.get('Center').toFixed(1), '158.7');
    // The summary of a gap looks at a body before it is kept.
    assert.equal(look(body(36800, 30), R + 40 * S).clock - R, 20 * S, 'other kills than the kept body\'s do not take their time');
  });
}

test('killView: with the kills still in every reading, the data goes up to the last one, not to a body kept later (js/maps-early.js)', () => {
  const { p, base, body, offer, look } = killBodies();
  const R = p.clock.now;
  sheetOf(p, base.id, [-60, -30, -5.5].map((min) => ({ at: R + min * MIN, n: { Center: 100, RedHome: 0, BlueHome: 0, GreenHome: 0 } })));
  const v = look(offer(body(100, 0), R), R);
  assert.equal(v.still, true, 'the state: the kills never moved in the readings');
  assert.equal((v.upTo - R) / MIN, -5.5);
});

// A first sight dated back after it was kept, then a higher score with the same kills.
test('killView: kills go back with the first sight that brought them, unless they are newer than its date (js/maps-early.js)', () => {
  const S = 1000;
  const line = (m, at, center, sum) => new Map([[m.id, [{ at, n: { Center: center, RedHome: 0, BlueHome: 0, GreenHome: 0 }, score: sum }]]]);
  const by = {
    copy: ({ offer }, m, at, R) => offer(clone(m), R + 3 * S, at),
    summary: ({ summary }, m, at) => summary(m, at),
    'history, as many kills': ({ p }, m, at) => p.call('ageFromHistory', line(m, at, 100)),
    'history, more kills': ({ p }, m, at) => p.call('ageFromHistory', line(m, at, 140)),
    'history, a gap': ({ p }, m, at) => p.call('ageBehindHistory', line(m, at, 100), p.run('fightTotals')),
    'fight log': ({ p }, m, at) => {
      p.ctx.localStorage.setItem(p.run('FIGHT_KEY'), JSON.stringify(Object.fromEntries(line(m, at, 140))));
      p.call('ageBehindLog', [m.id]);
      p.ctx.localStorage.setItem(p.run('FIGHT_KEY'), '{}');
    },
    'score sum': ({ p }, m, at) => p.call('ageByScoreSum', line(m, at, 100, p.call('colorSum', m.scores))),
    'score sum, fewer kills': ({ p }, m, at) => p.call('ageByScoreSum', line(m, at, 90, p.call('colorSum', m.scores))),
  };
  const got = {};
  const want = {};
  // `late`: a map's kills came after the first sight, the score still; `sec`: when the kills are to be dated, from R.
  const run = (name, sec, late = false) => {
    const t = killBodies();
    const R = t.p.clock.now;
    if (name === 'history, a gap') t.offer(t.body(90, -10), R - 15 * MIN);
    let m = t.offer(t.body(100, 0), R);
    if (late) m = t.offer(t.body(130, 0), R + 2 * S);
    by[name](t, m, R - 7 * MIN, R);
    assert.equal(t.p.call('matchScoreRoseAt', m.id) - R, -7 * MIN, `the state: ${name} dated the score back`);
    const next = t.offer(t.body(late ? 130 : 100, 10), R + 30 * S);
    const key = `${name}${late ? ', late kills' : ''}`;
    got[key] = (t.look(next, R + 40 * S).clock - R) / S;
    want[key] = sec;
  };
  for (const name of Object.keys(by)) run(name, name === 'score sum, fewer kills' ? 0 : -7 * 60);
  run('copy', 2, true);
  run('summary', 2, true);
  assert.deepEqual(got, want);
});

test('killView: kills that come with no rise in the score are as old as it, and keep their own time once it rises (js/maps-early.js)', () => {
  const { p, base, body, offer, look } = killBodies();
  const R = p.clock.now;
  offer(body(100, 0), R);
  const more = offer(body(130, 0), R + MIN);
  assert.equal(look(more, R + MIN).clock, R);
  sheetOf(p, base.id, [[R, 100], [R + 70 * 1000, 130]].map(([at, Center]) => ({ at, n: { Center, RedHome: 0, BlueHome: 0, GreenHome: 0 } })));
  assert.equal(look(more, R + 80 * 1000).clock, R + MIN, 'a reading has the old total at the score\'s time');
  sheetOf(p, base.id, []);
  const kept = offer(body(130, 10), R + 2 * MIN);
  assert.equal(look(kept, R + 3 * MIN).clock, R + MIN);
});

test('killView: a new week with the total of the last one does not take its time (js/maps-early.js)', () => {
  const { p, body, offer, look } = killBodies();
  const R = p.clock.now;
  offer(body(0, 0), R);
  const next = body(0, 0);
  next.start_time = new Date(R + 1000).toISOString();
  offer(next, R + MIN);
  assert.equal(look(next, R + 2 * MIN).clock, R + MIN);
});

test('killView: kills dated on the page\'s own clock move with it until it is measured, a copy\'s do not (js/maps-early.js)', () => {
  for (const [dated, want] of [['', -10 * MIN], ['copy', -11 * MIN], ['summary, later', -11 * MIN]]) {
    const { p, body, offer, look, summary } = killBodies();
    const R = p.clock.now;   // the device is 10 min ahead
    const first = offer(body(100, 0), R, dated === 'copy' && R - 11 * MIN);
    if (dated === 'summary, later') summary(first, R - 11 * MIN);
    const kept = offer(body(100, 10), R + 20 * 1000);
    p.run('moveClock(300000, false)');
    p.run('clockMeasured = true; moveClock(600000, true)');
    assert.equal(look(kept, R + MIN).clock - R, want);
    p.run('moveClock(540000, true)');
    assert.equal(look(kept, R + MIN).clock - R, want, 'after the first reading it is on the server\'s time');
    offer(body(130, 20), R + 2 * MIN);
    p.run('moveClock(600000, true)');
    const last = offer(body(130, 30), R + 4 * MIN);
    assert.equal(look(last, R + 5 * MIN).clock - R, -7 * MIN, 'kills that came after it are never moved');
  }
});

test('keepNewestMatch: a body with no maps, or an empty one among them, is kept all the same (js/api.js)', () => {
  for (const maps of [undefined, [null]]) {
    const { p, base, body, offer } = killBodies();
    const m = offer({ ...body(100, 0), maps }, p.clock.now);
    assert.ok(p.run(`newestMatches.get('${base.id}').match`) === m);
  }
});

// Two server groups apart, /api/kills taking rows from both as each rises in score. A reading behind an earlier one
// is a group behind, its counts older than its time: as the base it counts the gap as ten minutes. Thousands apart,
// and a few hundred, under the ceiling on a window: there only the reading behind gives the group away.
test('killView: a reading behind an earlier one is no base: two groups apart light nothing (js/maps-early.js)', () => {
  for (const apart of [4000, 300]) {
    const p = fresh();
    const base = matches[0];
    const now = p.clock.now;
    const ahead = (back) => ({ at: now - back * MIN - 30000, n: { Center: 25590, RedHome: 4095 + (14 - back), BlueHome: 8583, GreenHome: 7143 } });
    const behind = (back) => ({ at: now - back * MIN, n: { Center: 25590, RedHome: 4095 - apart + (14 - back), BlueHome: 8583 - apart, GreenHome: 7143 - apart } });
    const rows = [];
    for (let back = 14; back >= 1; back--) rows.push(ahead(back), behind(back));
    sheetOf(p, base.id, rows);
    // The body kept, a step on from the newest reading.
    const m = liveWith(base, { ...ahead(0).n, RedHome: 4110 });
    p.call('keepNewestMatch', m);
    const v = p.call('killView', m, TYPES);
    assert.deepEqual(clone(v.lit), [], `${apart} apart: no map wears swords`);
    assert.equal(v.hot, null);
    assert.ok(v.rates, `${apart} apart: the group ahead still counts`);
    for (const [type, n] of v.rates.per) assert.ok(n <= 20, `${apart} apart, ${type}: ${Math.round(n)} per 10 min from a group behind`);
  }
});

// A group hours behind that moves (its score rising, so its readings are written stamped now) and then catches up: the
// readings before the jump are as recent as the jump, so no stall precedes it (prevRun), and the window of ten minutes
// spans hours of kills.
test('killView: a catch-up after readings that moved hours behind lights nothing and counts nothing (js/maps-early.js)', () => {
  const p = fresh();
  const base = matches[0];
  const now = p.clock.now;
  const rows = [];
  for (let back = 20; back >= 1; back--) {
    rows.push({ at: now - back * MIN, n: { Center: 27000 + 3 * (20 - back), RedHome: 2800, BlueHome: 3016, GreenHome: 3700 + (20 - back) } });
  }
  sheetOf(p, base.id, rows);
  const m = liveWith(base, { Center: 29942, RedHome: 2983, BlueHome: 3201, GreenHome: 3910 });
  p.call('keepNewestMatch', m);
  const v = p.call('killView', m, TYPES);
  assert.deepEqual(clone(v.lit), [], 'no map wears swords');
  assert.equal(v.hot, null);
  for (const [type, n] of v.rates ? v.rates.per : []) assert.ok(n < 1000, `${type}: ${Math.round(n)} per 10 min`);
});

// Match 1-1's /api/kills at the end of the borderlands beta: the game zeroed the three borderlands (EBG went on), one
// row from a group behind came back with the old counts at 18:13:58, and then only the restarted counts. `lows` rows
// follow, one a minute, a fight of 6 a minute on Red Borderlands. `now` is `back` minutes after 18:13:58.
const BL = (c, r, b, g) => ({ Center: c, RedHome: r, BlueHome: b, GreenHome: g });
function zeroed(now, lows, back = 36) {
  const high = now - back * MIN;
  const rows = [
    { at: high - 3277000, n: BL(29040, 0, 0, 0) },
    { at: high - 15000, n: BL(29115, 7, 7, 5) },
    { at: high, n: BL(29115, 4833, 7113, 4419) },
    { at: high + 285000, n: BL(29129, 7, 7, 6) },
  ];
  for (let i = 1; i <= lows; i++) rows.push({ at: now - (lows - i) * MIN, n: BL(29129 + i, 7 + 6 * i, 7, 6) });
  return rows;
}

test('killView: a map the game zeroed mid-week counts again and lights once it stays below half for 30 min and 5 readings (js/maps-early.js)', () => {
  const at = (back, lows, body) => {
    const p = fresh();
    const base = matches[0];
    const rows = zeroed(p.clock.now, lows, back);
    sheetOf(p, base.id, rows);
    const m = liveWith(base, body || rows[rows.length - 1].n);
    p.call('keepNewestMatch', m);
    return { v: p.call('killView', m, TYPES), kept: p.call('fightSamples', m).length, now: p.clock.now };
  };
  const { v, now } = at(36, 31);
  assert.equal(v.clock, now, 'the clock is the newest reading');
  assert.ok(v.rates, 'counted');
  assert.equal(Math.round(v.rates.per.get('RedHome')), 60);
  assert.equal(v.hot, 'RedHome');
  // Not yet: 26 min since the old counts, or 4 readings below, or the body in hand at the old counts.
  for (const [what, r] of [['26 min', at(26, 21)], ['4 readings', at(36, 3)], ['a body at the old counts', at(36, 31, BL(29200, 4833, 7113, 4419))]]) {
    assert.equal(r.kept, 3, `${what}: nothing below the old counts is a reading`);
    if (what !== 'a body at the old counts') assert.equal(r.v.rates, null, `${what}: no count`);
  }
});

// A group behind by a few hundred stays above half: however long it lasts, its readings stay out (the guard above).
test('fightSamples: a group behind above half its high stays out for 40 min and 40 readings (js/maps-early.js)', () => {
  const p = fresh();
  const base = matches[0];
  const now = p.clock.now;
  const rows = [{ at: now - 41 * MIN, n: BL(29000, 4833, 7113, 4419) }];
  for (let i = 40; i >= 1; i--) rows.push({ at: now - i * MIN, n: BL(29000 + 41 - i, 4500, 7113, 4419) });
  sheetOf(p, base.id, rows);
  const m = liveWith(base, rows[rows.length - 1].n);
  p.call('keepNewestMatch', m);
  assert.equal(p.call('fightSamples', m).length, 1);
});

// Match 1-1's D1 rows over 69 min at the beta's start: the game's group at the old counts alternating with
// the borderlands zeroed by the beta's start. Nothing of the zeroed side counts while the old side keeps coming back.
const ALTERNATING = [[4149,26024,7114,6799,4520],[4089,26024,7114,6799,4520],[4009,26024,7114,6799,4520],[3826,26024,7114,6799,4520],[3749,26024,7114,6799,4520],[3689,26024,7114,6799,4520],[3627,26024,7114,6799,4520],[3568,26024,7114,6799,4520],[3508,26024,7114,6799,4520],[3448,26024,7114,6799,4520],[3428,26024,1,0,0],[3388,26024,7114,6799,4520],[3327,26024,1,1,0],[3318,26024,7114,6799,4520],[3268,26024,1,1,0],[3258,26024,7114,6799,4520],[3198,26024,7114,6799,4520],[3187,26024,1,1,0],[3178,26024,7114,6799,4520],[3168,26024,1,1,0],[3158,26024,7114,6799,4520],[3098,26024,7114,6799,4520],[3047,26024,1,1,1],[3038,26024,7114,6799,4520],[3007,26024,1,3,1],[2997,26024,7114,6799,4520],[2967,26024,1,3,1],[2921,26024,7114,6799,4520],[2886,26024,1,3,1],[2827,26024,1,3,1],[2767,26024,1,3,1],[2726,26024,3,3,1],[2703,26024,3,4,18],[2646,26024,7114,6799,4520],[2626,26024,3,4,18],[2606,26024,7114,6799,4520],[2587,26024,3,4,18],[2567,26024,7114,6799,4520],[2546,26024,3,4,18],[2523,26024,7114,6799,4520],[2486,26024,3,4,18],[2466,26024,7114,6799,4520],[2426,26024,3,4,18],[2406,26024,3,13,23],[2346,26024,7114,6799,4520],[2285,26024,7114,6799,4520],[2246,26024,3,13,23],[2226,26024,7114,6799,4520],[2205,26024,4,13,23],[2166,26024,7114,6799,4520],[2146,26024,4,13,23],[2105,26024,7114,6799,4520],[2044,26024,7114,6799,4520],[2005,26024,4,14,31],[1945,26024,4,14,31],[1924,26024,8,14,31],[1905,26024,7114,6799,4520],[1844,26024,8,14,31],[1805,26024,7114,6799,4520],[1784,26024,8,19,50],[1723,26024,7114,6799,4520],[1704,26026,8,19,50],[1644,26026,8,19,50],[1624,26026,11,19,50],[1564,26026,11,19,50],[1503,26026,7114,6799,4520],[1463,26026,11,24,54],[1404,26026,11,24,54],[1363,26026,7114,6799,4520],[1343,26026,11,24,54],[1283,26026,11,24,54],[1263,26026,7114,6799,4520],[1203,26026,7114,6799,4520],[1158,26026,17,28,63],[1083,26026,17,28,63],[1023,26026,7114,6799,4520],[1003,26027,17,28,63],[983,26027,7114,6799,4520],[922,26027,17,28,63],[902,26027,7114,6799,4520],[882,26027,64,29,67],[842,26027,7114,6799,4520],[822,26027,64,29,67],[759,26027,64,29,67],[742,26027,7114,6799,4520],[701,26027,64,29,67],[662,26028,7114,6799,4520],[602,26028,7114,6799,4520],[582,26028,78,29,74],[559,26028,7114,6799,4520],[540,26028,78,29,74],[521,26028,7114,6799,4520],[482,26028,78,29,74],[420,26028,78,29,74],[398,26028,7114,6799,4520],[381,26028,78,29,74],[361,26031,7114,6799,4520],[340,26031,78,29,74],[300,26031,7114,6799,4520],[280,26031,82,29,78],[260,26031,7114,6799,4520],[241,26031,82,29,78],[199,26031,7114,6799,4520],[181,26031,82,29,78],[140,26031,7114,6799,4520],[120,26031,82,30,78],[60,26051,7114,6799,4520],[0,26051,83,30,84]];

test('killView: two groups alternating, the old counts and a zero, count nothing of the zero (js/maps-early.js)', () => {
  const p = fresh();
  const base = matches[0];
  const now = p.clock.now;
  sheetOf(p, base.id, ALTERNATING.map(([back, c, r, b, g]) => ({ at: now - back * 1000, n: BL(c, r, b, g) })));
  const m = liveWith(base, BL(26051, 83, 30, 84));
  p.call('keepNewestMatch', m);
  const highs = ALTERNATING.filter((r) => r[2] > 7000).length;
  assert.equal(p.call('fightSamples', m).length, highs, 'only the old counts are readings');
  const v = p.call('killView', m, TYPES);
  assert.deepEqual(clone(v.lit), []);
  for (const [type, n] of v.rates ? v.rates.per : []) {
    if (type !== 'Center') assert.ok(n <= 20, `${type}: ${Math.round(n)} per 10 min`);
  }
});

// The ceiling on a window: exactly 1,000 kills in 10 min on one map is a fight, one more is a source catching up.
test('killView: 1,000 kills per 10 min on a map still counts, 1,001 does not (js/maps-early.js)', () => {
  const at = (kills) => {
    const p = fresh();
    const base = matches[0];
    sheetOf(p, base.id, [{ at: p.clock.now - 10 * MIN, n: { Center: 100, RedHome: 0, BlueHome: 0, GreenHome: 0 } }]);
    const m = liveWith(base, { Center: 100 + kills, RedHome: 0, BlueHome: 0, GreenHome: 0 });
    p.call('keepNewestMatch', m);
    return p.call('killView', m, TYPES);
  };
  const ok = at(1000);
  assert.ok(ok.rates, '1,000 in 10 min: counted');
  assert.equal(Math.round(ok.rates.per.get('Center')), 1000);
  assert.equal(at(1001).rates, null, '1,001 in 10 min: no count');
});

test('killView: a match whose end_time cannot be read is neutral, like one that is over (js/maps-early.js)', () => {
  const p = fresh();
  const base = matches[0];
  const now = p.clock.now;
  sheetOf(p, base.id, [10, 5, 0].map((back) => ({
    at: now - back * MIN, n: { Center: 1000 - back * 12, RedHome: 10, BlueHome: 10, GreenHome: 10 } })));
  for (const bad of ['garbage', null, undefined, '']) {
    const m = liveWith(base, { Center: 1000, RedHome: 10, BlueHome: 10, GreenHome: 10 });
    if (bad === undefined) delete m.end_time; else m.end_time = bad;
    p.call('keepNewestMatch', m);
    const v = p.call('killView', m, TYPES);
    assert.equal(v.hot, null, `end_time ${JSON.stringify(bad)} lit the swords`);
    assert.equal(v.rates, null);
    assert.equal(v.clock, 0);
  }
});

test('fightSamples: a reading older than three hours, or from before the match began, is no baseline (js/maps-early.js)', () => {
  const day = 24 * 60 * MIN;
  const row = (at) => ({ at, n: { Center: 100, RedHome: 0, BlueHome: 0, GreenHome: 0 } });
  const run = (rows, startBack = 6 * day) => {
    const p = fresh();
    const now = p.clock.now;
    const base = matches[2];
    const m = liveWith(base, { Center: 400 });
    m.start_time = new Date(now - startBack).toISOString();
    m.end_time = new Date(now + day).toISOString();
    sheetOf(p, base.id, rows.map((back) => row(now - back)));
    p.call('keepNewestMatch', m);
    return p.call('killView', m, TYPES);
  };
  // Only readings from three days back, and nothing recent: no window, no rates, no swords.
  const old = run([3 * day + 10 * MIN, 3 * day + 5 * MIN, 3 * day]);
  assert.equal(old.hot, null);
  assert.equal(old.rates, null, 'a rate was measured off readings three days old');
  assert.equal(old.noWindow, 'data');
  assert.equal(run([4 * 60 * MIN]).rates, null, 'a reading four hours old');
  assert.notEqual(run([3 * 60 * MIN - MIN]).rates, null, 'a reading just under three hours old is a baseline');
  assert.equal(run([3 * 60 * MIN + MIN]).rates, null, 'a reading just over three hours old is not');
  // Kills restart at the reset: a line from before this match began is last week's.
  assert.equal(run([2 * 60 * MIN], 60 * MIN).rates, null, 'a reading from before the match began');
  assert.notEqual(run([30 * MIN], 60 * MIN).rates, null, 'a reading after it began');
});

// A fight at `perMin` kills per minute on one map that stopped `stopped` ms ago, the score of the
// match still being offered every 30 s, so the body is not the frozen one.
function stoppedFight(perMin, stopped) {
  const p = fresh();
  const base = matches[1];
  const now = p.clock.now;
  const top = 1000;
  const rows = [];
  for (let back = stopped + 20 * MIN; back >= stopped; back -= 5 * MIN) {
    rows.push({ at: now - back, n: { Center: top - Math.round(perMin * (back - stopped) / MIN), RedHome: 0, BlueHome: 0, GreenHome: 0 } });
  }
  sheetOf(p, base.id, rows);
  const m = liveWith(base, { Center: top });
  const start = now - 30 * MIN;
  for (let t = start, i = 0; t <= now; t += 30000, i++) {
    p.clock.now = t;
    const step = clone(m);
    step.scores.red += i;
    p.call('keepNewestMatch', step);
  }
  p.clock.now = now;
  return p.call('killView', m, TYPES, now);
}

test('killView: a fight that stops puts the swords out past one kill step plus 15 kills at its pace, or at 10 minutes (7 under 75 per 10), whichever comes first, whatever the score does (js/maps-early.js)', () => {
  // The silence the kills may keep: KILLS_STEP_MS plus the time to make KILLS_LATE_KILLS at the
  // fight's own pace (view.strange), cut at HOT_WANT_MS, or HOT_SMALL_WANT_MS under HOT_BIG.
  // At 30 a minute the first comes first.
  const p = fresh();
  const step = p.run('KILLS_STEP_MS'), kills = p.run('KILLS_LATE_KILLS'), want = p.run('HOT_WANT_MS');
  const small = p.run('HOT_SMALL_WANT_MS'), big = p.run('HOT_BIG');
  assert.equal(small, 7 * MIN);
  assert.equal(big, 75);
  for (const pace of [5, 7, 7.5, 8, 12, 30]) {
    const limit = Math.min(step + (kills / pace) * MIN, pace * 10 < big ? small : want);
    if (pace === 30) assert.ok(limit < want, 'at 30 a minute the late-kills rule, not the window, puts them out');
    const early = stoppedFight(pace, Math.floor(limit - 30000));
    assert.equal(early.frozen, false, 'the score was still offered');
    assert.equal(early.hot, 'Center', `pace ${pace}: swords must stay ${Math.round((limit - 30000) / 1000)} s into the silence`);
    const late = stoppedFight(pace, Math.ceil(limit + 30000));
    assert.equal(late.frozen, false);
    assert.equal(late.hot, null, `pace ${pace}: swords must be out ${Math.round((limit + 30000) / 1000)} s into the silence`);
  }
  for (const stopped of [10 * MIN + 1000, 12 * MIN, 14 * MIN, 15 * MIN]) {
    const v = stoppedFight(5, stopped);
    assert.equal(v.hot, null, `${stopped / MIN} min of silence`);
    assert.equal(v.frozen, false);
  }
});

// Kills flat at 100 for `prevRun`, then the body jumps by `jump` all at once on the one map.
function catchUp(prevRun, jump) {
  const p = fresh();
  const base = matches[3];
  const now = p.clock.now;
  const flat = { Center: 100, RedHome: 0, BlueHome: 0, GreenHome: 0 };
  const rows = [{ at: now - prevRun, n: flat }];
  if (prevRun > 10 * MIN) rows.push({ at: now - 10 * MIN, n: flat });
  sheetOf(p, base.id, rows);
  const m = liveWith(base, { Center: 100 + jump });
  p.call('keepNewestMatch', m);
  return p.call('killView', m, TYPES);
}

test('killView: a jump after a stall of 10-20 minutes counts spread over the stall; under 10 whole, over 20 not at all (js/maps-early.js)', () => {
  // Up to 10 min of still kills is no stall: the jump counts whole.
  assert.equal(catchUp(9 * MIN, 55).hot, 'Center');
  assert.equal(catchUp(10 * MIN, 55).hot, 'Center', 'exactly 10 min is not a catch-up');
  assert.equal(catchUp(9 * MIN, 40).hot, null, 'below the floor whole');
  // 10-20 min: the kills are spread over the stall, so a small jump falls below the floor...
  assert.equal(catchUp(15 * MIN, 60).hot, null, '60 kills over 15 min are 40 per 10');
  assert.equal(catchUp(11 * MIN, 54).hot, null, '54 over 11 min are 49 per 10');
  // ...and a big one still lights it.
  assert.equal(catchUp(15 * MIN, 80).hot, 'Center', '80 over 15 min are 53 per 10');
  assert.equal(catchUp(11 * MIN, 56).hot, 'Center', '56 over 11 min are 51 per 10');
  assert.equal(catchUp(20 * MIN, 100).hot, 'Center', 'exactly 20 min still counts');
  assert.equal(catchUp(20 * MIN, 90).hot, null, '90 over 20 min are 45 per 10');
  // Past 20 min the step is the source catching up, however big.
  assert.equal(catchUp(20 * MIN + 1000, 5000).hot, null);
  assert.equal(catchUp(60 * MIN, 5000).hot, null);
});

// Readings a minute apart: 100 kills still from `stillFrom` min back to `jumpAt` min back, rising for `lead` readings
// before that, then `after` kills at `jumpAt` and `step` more on the newest reading (`ramp` more a minute between);
// the Hottest fight's window (10 min back from it) holds the jump or not.
function jumpThenStep({ stillFrom, jumpAt, after = 388, step = 36, first = 100, ramp = 0, lead = 5 }) {
  const p = fresh();
  const base = matches[3];
  const now = p.clock.now;
  const at = (n) => ({ Center: n, RedHome: 0, BlueHome: 0, GreenHome: 0 });
  const rows = [];
  for (let back = stillFrom + lead; back > stillFrom; back--) rows.push({ at: now - back * MIN, n: at(first - (back - stillFrom)) });
  for (let back = stillFrom; back > jumpAt; back--) rows.push({ at: now - back * MIN, n: at(first) });
  for (let back = jumpAt; back > 0; back--) rows.push({ at: now - back * MIN, n: at(after + ramp * (jumpAt - back)) });
  rows.push({ at: now, n: at(after + ramp * jumpAt + step) });
  sheetOf(p, base.id, rows);
  const m = liveWith(base, { Center: after + ramp * jumpAt + step });
  p.call('keepNewestMatch', m);
  return { v: p.call('killView', m, TYPES), now };
}

test('killView: a still run past 10 min that ends inside the window is a stop, whatever the last step was (js/maps-early.js)', () => {
  // The jump 3 min back after 22 min still, then a normal step: prevRun is 3 min, the window still holds the jump.
  const { v, now } = jumpThenStep({ stillFrom: 25, jumpAt: 3 });
  assert.equal(v.prevRun, 3 * MIN);
  assert.equal(v.stopFrom, now - 25 * MIN);
  // Exactly 10 min of still kills is no stop.
  assert.equal(jumpThenStep({ stillFrom: 13, jumpAt: 3 }).v.stopFrom, 0);
  // The jump on the window's first reading: the window holds none of the stop.
  assert.equal(jumpThenStep({ stillFrom: 25, jumpAt: 10 }).v.stopFrom, 0);
  // The jump already out of the window (before its start): the window holds only the steps.
  assert.equal(jumpThenStep({ stillFrom: 40, jumpAt: 13, ramp: 12 }).v.stopFrom, 0);
});

test('killView: while the window holds a jump after a longer stop, the rates are the stall\'s, step after step (js/maps-early.js)', () => {
  // The jump 3 min back after 22 min still, then a normal step: 324 kills over the 25 min since the stop began.
  const held = jumpThenStep({ stillFrom: 25, jumpAt: 3 });
  assert.equal(held.v.rates.span, 25 * MIN);
  assert.ok(Math.abs(held.v.rates.per.get('Center') - 129.6) < 0.01, `Center ${held.v.rates.per.get('Center')}`);
  assert.equal(held.v.stall, 22 * MIN);
  assert.equal(held.v.long, false);
  assert.equal(held.v.hot, null);
  assert.equal(held.v.jumpHeld, true);
  // A stop of 15 to 18 min lights on the jump's own reading and on the step after it: the swords do not blink.
  for (const jumpAt of [0, 3]) {
    const lit = jumpThenStep({ stillFrom: 18, jumpAt });
    assert.equal(lit.v.hot, 'Center', `jump ${jumpAt} min back`);
    assert.equal(lit.v.rates.span, 18 * MIN);
  }
  // A stop no longer than the window (readings 14 min back, the jump 2 back after 12 min still) is the window's own count.
  const p = fresh();
  const base = matches[3];
  const at = (n) => ({ Center: n, RedHome: 0, BlueHome: 0, GreenHome: 0 });
  sheetOf(p, base.id, [{ at: p.clock.now - 14 * MIN, n: at(100) }, { at: p.clock.now - 2 * MIN, n: at(424) }]);
  const m = liveWith(base, { Center: 460 });
  p.call('keepNewestMatch', m);
  const inside = p.call('killView', m, TYPES);
  assert.equal(inside.stall, 0);
  assert.equal(inside.rates.span, 14 * MIN);
  // The jump already out of the window: no stall.
  assert.equal(jumpThenStep({ stillFrom: 30, jumpAt: 14, ramp: 12 }).v.stall, 0);
});

// catchUp's jump, then `quiet` of still kills, the score of the match still offered every 30 s.
function quietCatchUp(prevRun, jump, quiet) {
  const p = fresh();
  const base = matches[3];
  const now = p.clock.now;
  const at = now - quiet;
  const flat = { Center: 100, RedHome: 0, BlueHome: 0, GreenHome: 0 };
  const rows = [{ at: at - prevRun, n: flat }];
  if (prevRun > 10 * MIN) rows.push({ at: at - 10 * MIN, n: flat });
  rows.push({ at, n: { ...flat, Center: 100 + jump } });
  sheetOf(p, base.id, rows);
  const m = liveWith(base, { Center: 100 + jump });
  for (let t = now - 30 * MIN, i = 0; t <= now; t += 30000, i++) {
    p.clock.now = t;
    const step = clone(m);
    step.scores.red += i;
    p.call('keepNewestMatch', step);
  }
  p.clock.now = now;
  return p.call('killView', m, TYPES, now);
}

test('killView: a jump spread under 75 per 10 keeps its swords 7 min of silence, and the stall is named only when it alone kept them off (js/maps-early.js)', () => {
  // 70 over a stall of 11 min are 64 per 10.
  assert.equal(quietCatchUp(11 * MIN, 70, 6 * MIN).hot, 'Center', '64 per 10 at 6 min of silence');
  const small = quietCatchUp(11 * MIN, 70, 8 * MIN);
  assert.equal(small.hot, null, '64 per 10 at 8 min of silence');
  assert.equal(small.frozen, false);
  assert.equal(small.jumpHeld, false, '70 whole would be out at 8 min too');
  // 80 over a stall of 15 min are 53 per 10; whole, 80 would hold them to 10 min.
  const held = quietCatchUp(15 * MIN, 80, 8 * MIN);
  assert.equal(held.hot, null, '53 per 10 at 8 min of silence');
  assert.equal(held.jumpHeld, true, '80 whole would still light them at 8 min');
});

test('killView: jumpHeld is set only when the stall, not the pace, kept the swords off (js/maps-early.js)', () => {
  const big = catchUp(25 * MIN, 155);
  assert.equal(big.long, false);
  assert.equal(big.hot, null);
  assert.equal(big.jumpHeld, true, 'a big jump after more than 20 min still');
  const on = catchUp(15 * MIN, 155);
  assert.equal(on.hot, 'Center');
  assert.equal(on.jumpHeld, false, 'the swords are on');
  assert.equal(catchUp(12 * MIN, 30).jumpHeld, false, '30 kills never light the swords');
  assert.equal(catchUp(9 * MIN, 155).jumpHeld, false, 'no stall');
  assert.equal(catchUp(15 * MIN, 60).jumpHeld, true, '60 whole, 40 per 10 spread over 15 min');
  assert.equal(catchUp(15 * MIN, 40).jumpHeld, false, '40 whole never reaches the floor');
  const p = fresh();
  const base = matches[3];
  sheetOf(p, base.id, [{ at: p.clock.now - 30 * MIN, n: { Center: 100, RedHome: 0, BlueHome: 0, GreenHome: 0 } }]);
  const m = liveWith(base, { Center: 1100 });
  p.call('keepNewestMatch', m);
  const wide = p.call('killView', m, TYPES);
  assert.equal(wide.long && !wide.longOk, true, 'a window past 20 min');
  assert.equal(wide.jumpHeld, false);
});

test('killView: invariants hold on mutated bodies and histories (js/maps-early.js)', () => {
  const rnd = prng(3);
  let hot = 0;
  let cold = 0;
  for (let i = 0; i < 120; i++) {
    const p = fresh();
    const base = matches[rnd.int(matches.length)];
    const now = recordedAt;
    // A history every five minutes, each map at its own pace, some stops.
    const per = Object.fromEntries(TYPES.map((t) => [t, rnd() < 0.3 ? 0 : rnd.int(40)]));
    const total = Object.fromEntries(TYPES.map((t) => [t, rnd.int(5000)]));
    const rows = [];
    const upto = rnd.int(4);
    for (let back = 60; back >= upto * 5; back -= 5) {
      rows.push({ at: now - back * MIN, n: { ...total } });
      for (const t of TYPES) total[t] += per[t] * 5 * (rnd() < 0.1 ? 0 : 1);
    }
    sheetOf(p, base.id, rows);
    const m = liveWith(base, total);
    // Mutations: a map with no kills, one with null, a start that is not a date.
    if (rnd() < 0.2) m.maps[rnd.int(m.maps.length)].kills = null;
    if (rnd() < 0.2) delete m.maps[rnd.int(m.maps.length)].kills;
    if (rnd() < 0.15) m.start_time = 'garbage';
    // The body was last offered a random time ago: fresh, or frozen.
    const offeredAgo = rnd.pick([0, 2, 5, 9, 30]) * MIN;
    p.clock.now = now - offeredAgo;
    p.call('keepNewestMatch', m);
    p.clock.now = now;
    const v = p.call('killView', m, undefined, now);
    assert.ok(v.silence >= 0 && Number.isFinite(v.silence));
    assert.ok(v.pace >= 0);
    assert.ok(v.clock <= now, 'the clock is never in the future');
    if (v.rates) assert.ok(v.rates.span >= 8 * MIN);
    if (v.hot !== null) {
      hot++;
      assert.ok(v.rates && !v.strange && !v.frozen && v.silence <= 10 * MIN);
      assert.ok(TYPES.includes(v.hot));
      assert.ok(v.rates.per.get(v.hot) >= 50, 'below the floor of a real fight');
    } else cold++;
    if (offeredAgo > 6 * MIN) assert.equal(v.frozen, true);
    if (v.frozen) assert.equal(v.hot, null);
  }
  assert.ok(hot > 5 && cold > 5, `the generator must reach both sides (hot ${hot}, cold ${cold})`);
});

// The match with `k` objectives flipped to another owner, and which ones.
function flipSome(base, rnd, k) {
  const after = clone(base);
  const all = after.maps.flatMap((map) => map.objectives.map((o) => ({ map, o })));
  const chosen = new Set();
  while (chosen.size < k) chosen.add(rnd.int(all.length));
  const flipped = [];
  for (const i of chosen) {
    const { map, o } = all[i];
    o.owner = rnd.pick(['Red', 'Blue', 'Green'].filter((c) => c !== o.owner));
    if (o.type !== 'Ruins' && o.type !== 'Spawn') flipped.push({ id: o.id, map: map.type, to: o.owner.toLowerCase() });
  }
  return { after, flipped };
}

test('missedOwnerChanges: lists exactly the objectives that changed hands (js/maps-early.js)', () => {
  const p = fresh();
  const rnd = prng(4);
  for (const base of matches) {
    assert.equal(p.call('missedOwnerChanges', base, clone(base)).length, 0);
    for (let i = 0; i < 6; i++) {
      const { after, flipped } = flipSome(base, rnd, 1 + rnd.int(12));
      const got = p.call('missedOwnerChanges', base, after);
      assert.deepEqual(Array.from(got, (c) => c.id).sort(), flipped.map((c) => c.id).sort());
      for (const c of got) {
        const want = flipped.find((f) => f.id === c.id);
        assert.equal(c.to, want.to);
        assert.equal(c.map, want.map);
        assert.notEqual(c.from, c.to);
      }
    }
  }
});

test('missedOwnerChanges: a lost field or a case change is no change, and nothing throws (js/maps-early.js)', () => {
  const p = fresh();
  const rnd = prng(5);
  const base = matches[0];
  const same = clone(base);
  for (const map of same.maps) for (const o of map.objectives) o.owner = String(o.owner).toUpperCase();
  assert.equal(p.call('missedOwnerChanges', base, same).length, 0);
  for (let i = 0; i < 40; i++) {
    const { after, flipped } = flipSome(base, rnd, 1 + rnd.int(8));
    const map = after.maps[rnd.int(after.maps.length)];
    switch (rnd.int(5)) {
      case 0: delete map.objectives; break;
      case 1: map.objectives = null; break;
      case 2: map.objectives[rnd.int(map.objectives.length)] = null; break;
      case 3: after.maps[rnd.int(after.maps.length)] = null; break;
      default: delete after.maps; break;
    }
    const got = p.call('missedOwnerChanges', base, after);
    const ids = new Set(flipped.map((f) => f.id));
    for (const c of got) assert.ok(ids.has(c.id), `${c.id} never flipped`);
  }
  assert.equal(p.call('missedOwnerChanges', null, undefined).length, 0);
});

test('missedPeriod: the period holds every listed flip (js/maps-early.js)', () => {
  const rnd = prng(6);
  let older = 0;
  for (let i = 0; i < 80; i++) {
    const p = fresh();
    const base = matches[rnd.int(matches.length)];
    const now = recordedAt;
    const since = now - (5 + rnd.int(40)) * MIN;
    const { after, flipped } = flipSome(base, rnd, 1 + rnd.int(6));
    // Times the game gave the flips: before the gap, inside it, after the body,
    // or not a date at all.
    const times = new Map();
    for (const map of after.maps) {
      for (const o of map.objectives) {
        if (!flipped.some((f) => f.id === o.id)) continue;
        const t = rnd.pick([-50, -20, -8, -3, 5]) * MIN;
        const text = rnd() < 0.1 ? 'garbage' : new Date(since + t).toISOString();
        o.last_flipped = text;
        times.set(o.id, Date.parse(text));
      }
    }
    // The kills of the body before are a history row of the shared sheet.
    const need = rnd.int(3000);
    const beforeBody = liveWith(base, { Center: need });
    const afterBody = liveWith(after, { Center: need + rnd.int(600) });
    afterBody.id = beforeBody.id;
    sheetOf(p, base.id, [-40, -30, -20, -10, 0].map((at, j) => ({
      at: since + at * MIN, n: { Center: need + j * 100, RedHome: 0, BlueHome: 0, GreenHome: 0 },
    })));
    const changes = p.call('missedOwnerChanges', base, after);
    const back = now;
    const period = p.call('missedPeriod', beforeBody, afterBody, since, back, changes);
    assert.ok(period.start <= since, 'never later than the page\'s own since');
    assert.ok(period.end <= back && period.start <= period.end);
    for (const c of changes) {
      if (!Number.isFinite(c.flipped) || c.flipped > back) continue;
      assert.ok(period.start <= c.flipped && c.flipped <= period.end,
        `flip ${c.id} at ${c.flipped} outside ${period.start}..${period.end}`);
      if (c.flipped < since - 10 * MIN) older++;
    }
  }
  assert.ok(older > 10, 'the generator must reach flips older than the gap');
});

test('recordFightSamples: only a score that rose (watched here, or dated by a copy) is written to the fight log (js/maps-early.js)', () => {
  const p = fresh();
  const asked = p.clock.now;
  const log = () => p.call('readFightLog')[OPEN_ID] || [];
  p.call('keepNewestMatch', stepOf(1));
  p.call('recordFightSamples', [stepOf(1)], asked);
  assert.equal(log().length, 0, 'a first sight may be the lagging group\'s: no line');
  p.call('keepNewestMatch', stepOf(2));
  p.call('recordFightSamples', [stepOf(2)], asked);
  assert.equal(log().length, 1, 'the rise watched is written');
});

test('recordFightSamples: a body our copy dated before the ask is written with its own time, once (js/maps-early.js)', () => {
  const p = fresh();
  const asked = p.clock.now;
  const log = () => p.call('readFightLog')[OPEN_ID] || [];
  const ats = () => JSON.parse(JSON.stringify(log().map((s) => s.at)));
  const copyAt = asked - 2 * MIN - p.run('steadyClockLead');
  const offer = (m, at) => { p.ctx.__m = m; p.run(`latestBodyAt.set(__m, ${at})`); p.call('keepNewestMatch', m); };
  offer(stepOf(1), copyAt);
  p.call('recordFightSamples', [stepOf(1)], asked);
  assert.deepEqual(ats(), [copyAt], 'stamped with the copy\'s date, not the ask\'s');
  p.call('recordFightSamples', [stepOf(1)], asked + MIN);
  assert.equal(log().length, 1, 'the same body read again is not a second sample');
  offer(stepOf(2), copyAt + 30 * 1000);
  p.call('recordFightSamples', [stepOf(2)], asked + 2 * MIN);
  assert.equal(log().length, 1, 'a body less than FIGHT_MIN_GAP_MS after the last sample is declined');
  offer(stepOf(3), copyAt + 90 * 1000);
  p.call('recordFightSamples', [stepOf(3)], asked + 3 * MIN);
  assert.deepEqual(ats(), [copyAt, copyAt + 90 * 1000]);
  p.call('recordFightSamples', [stepOf(1)], asked + 4 * MIN);
  assert.equal(log().length, 2, 'an older body never writes behind the last sample');
  // The log empty, so only its age bars the sample.
  const q = fresh();
  q.ctx.__m = stepOf(1);
  q.run('latestBodyAt.set(__m, Date.now() - steadyClockLead - 60000)');
  q.call('keepNewestMatch', q.ctx.__m);
  assert.ok(q.run(`newestMatches.get('${OPEN_ID}').rose`), 'the state: a body that rose');
  q.call('recordFightSamples', [stepOf(1)], q.clock.now - 60 * MIN);
  assert.equal((q.call('readFightLog')[OPEN_ID] || []).length, 0, 'a read asked longer ago than FIGHT_KEEP_MS (a sleeping computer) is not written');
});

test('recordFightSamples: a body dated before the ask is written with the totals of the body kept, not of an older one offered (js/maps-early.js)', () => {
  const p = fresh();
  const asked = p.clock.now;
  const copyAt = asked - 2 * MIN - p.run('steadyClockLead');
  const offer = (m, at) => { p.ctx.__m = m; p.run(`latestBodyAt.set(__m, ${at})`); p.call('keepNewestMatch', m); };
  offer(stepOf(1), copyAt - MIN);
  offer(stepOf(2), copyAt);
  p.call('recordFightSamples', [stepOf(1)], asked);
  const [sample] = p.call('readFightLog')[OPEN_ID];
  assert.deepEqual(JSON.parse(JSON.stringify(sample.n)), JSON.parse(JSON.stringify(p.call('fightTotals', stepOf(2)))));
});

test('recordFightSamples: a sample dated on the page\'s own clock moves when the clock is measured, a copy\'s does not (js/maps-early.js)', () => {
  const at = (p) => JSON.parse(JSON.stringify(p.call('readFightLog')[OPEN_ID].map((s) => s.at)));
  const own = fresh();
  own.call('keepNewestMatch', stepOf(1));
  own.call('keepNewestMatch', stepOf(2));
  const rose = own.run(`newestMatches.get('${OPEN_ID}').at`);
  own.call('recordFightSamples', [stepOf(2)], rose + 2 * MIN);
  assert.deepEqual(at(own), [rose], 'the state: written at its own date, before the ask');
  own.call('moveFightSamples', 5000, true);
  assert.deepEqual(at(own), [rose + 5000], 'the page\'s clock was off: the sample moves with it');
  const copy = fresh();
  const copyAt = copy.clock.now - 2 * MIN - copy.run('steadyClockLead');
  copy.ctx.__m = stepOf(1);
  copy.run(`latestBodyAt.set(__m, ${copyAt})`);
  copy.call('keepNewestMatch', copy.ctx.__m);
  copy.call('recordFightSamples', [stepOf(1)], copy.clock.now);
  copy.call('moveFightSamples', 5000, true);
  assert.deepEqual(at(copy), [copyAt], 'a copy\'s date is the server\'s: it stays');
});

// A match gapNote: the body before the gap, the body after it, one map's kills at a time.
function gapNote(p, before, after) {
  p.call('missedMakeNote', before, after, p.clock.now - 20 * MIN, p.clock.now, 'pause');
  return p.run(`missedNotes.get('${OPEN_ID}')`);
}

const withKills = (m, perType) => {
  const x = clone(m);
  for (const map of x.maps) map.kills = { red: perType[map.type] || 0, blue: 0, green: 0 };
  return x;
};

test('missedView: a map the body says has fewer kills than before is not a negative count (js/maps-early.js)', () => {
  const p = fresh();
  const before = withKills(openMatch, { Center: 100, RedHome: 100 });
  const after = withKills(openMatch, { Center: 90, RedHome: 150 });
  const view = gapNote(p, before, after);
  assert.deepEqual(JSON.parse(JSON.stringify(view.perMap.map((m) => [m.type, m.n]))), [['RedHome', 50]]);
  assert.equal(view.kills, 50);
});

test('missedView: the kills count from the newest body kept, not from a lagging one the summary was made on (js/maps-early.js)', () => {
  const p = fresh();
  p.call('keepNewestMatch', withKills(openMatch, { Center: 100, RedHome: 300 }));
  const view = gapNote(p, withKills(openMatch, { Center: 100, RedHome: 100 }), withKills(openMatch, { Center: 100, RedHome: 150 }));
  assert.equal(view.kills, 200, 'what the page now holds, 300 less the 100 before');
});

test('ageByScoreSum: a first sight takes the time of the oldest line of its week with its score, never an earlier week\'s (js/maps-early.js)', () => {
  const p = fresh();
  const body = stepOf(1);
  p.call('keepNewestMatch', body);
  const sum = p.call('colorSum', body.scores);
  const week = Date.parse(body.start_time);
  const line = (at) => ({ at, n: {}, score: sum });
  p.call('ageByScoreSum', new Map([[OPEN_ID, [line(week - 60 * MIN), line(p.clock.now - 30 * MIN)]]]));
  assert.equal(p.run(`newestMatches.get('${OPEN_ID}').at`), p.clock.now - 30 * MIN);
});

test('ageByScoreSum: a score this page watched rise keeps its time (js/maps-early.js)', () => {
  const p = fresh();
  p.call('keepNewestMatch', stepOf(1));
  p.call('keepNewestMatch', stepOf(2));
  assert.equal(p.run(`newestMatches.get('${OPEN_ID}').rose`), true, 'control: the rise was watched');
  const sum = p.call('colorSum', stepOf(2).scores);
  p.call('ageByScoreSum', new Map([[OPEN_ID, [{ at: p.clock.now - 30 * MIN, n: {}, score: sum }]]]));
  assert.equal(p.run(`newestMatches.get('${OPEN_ID}').at`), p.clock.now);
});

const base24h = 24 * 60 * MIN;

test('missedMatchOffered: a summary only for a real gap, with its changes and kills (js/maps-early.js)', () => {
  const { after, offer } = happened();
  const a = after();
  const n = offer(a.m, 12 * MIN, 30000);
  assert.ok(n && n.kind === 'pause', 'a real gap raises a summary');
  assert.equal(n.changes.length, 2);
  assert.ok(a.taken.every((x) => Array.from(n.changes).some((c) => c.id === x)), 'the changes listed are the objectives taken');
  assert.equal(n.kills, 50, 'the kills other than after minus before');
  const edge = after();
  assert.equal(offer(edge.m, base24h - 1000, 30000).kind, 'pause', '1 s under 24 h still raises one');
});

test('missedMatchOffered: never for the same body, a body behind, a new week, a laptop asleep, a 7-minute stop, a gap with no read, or over 24 h (js/maps-early.js)', () => {
  const { after, offer, M0 } = happened();
  assert.equal(offer(clone(M0), 12 * MIN, 30000), null, 'the same body');
  assert.equal(offer(after().m, base24h + 1000, 30000), null, 'a pause over 24 h');
  const behind = clone(M0); behind.scores.red -= 50; behind.maps[0].kills.red += 5;
  assert.equal(offer(behind, 12 * MIN, 30000), null, 'a body behind');
  const week = after().m; week.start_time = new Date(Date.parse(M0.start_time) + 7 * 86400000).toISOString();
  assert.equal(offer(week, 12 * MIN, 30000), null, 'a new week');
  assert.equal(offer(after().m, 20 * MIN, 5 * MIN), null, 'a laptop asleep');
  assert.equal(offer(after().m, 7 * MIN, 30000), null, 'a 7-minute stop');
  assert.equal(offer(after().m, 12 * MIN, 13 * MIN), null, 'a gap with no read in it');
});

test('missedMatchOffered: a stop of exactly 10 min raises none, 10 min and 1 s does (js/maps-early.js)', () => {
  const { after, offer } = happened();
  assert.equal(offer(after().m, 10 * MIN, 30000), null);
  assert.equal(offer(after().m, 10 * MIN + 1000, 30000).kind, 'pause');
});

test('missedOnVisibility: a tab hidden exactly 10 min is not away, 10 min and 1 s is (js/maps-early.js)', () => {
  const { p, id, now, reset } = happened();
  const back = (ms) => {
    reset();
    p.ctx.__bodies = new Map([[id, clone(openMatch)]]);
    p.run(`missedHidden = { at: ${now - ms}, bodies: __bodies }`);
    p.run('missedOnVisibility()');
    return p.run('missedReturn');
  };
  assert.equal(back(10 * MIN), null);
  assert.ok(back(10 * MIN + 1000));
});

test('missedMatchOffered: a return to the tab raises one when something changed, follows a newer body, none when nothing changed (js/maps-early.js)', () => {
  const { p, id, now, reset, after } = happened();
  const arm = () => {
    reset();
    p.ctx.__bodies = new Map([[id, clone(openMatch)]]);
    p.run(`missedReturn = { since: ${now - 5 * MIN}, answered: 0, bodies: __bodies }`);
  };
  const offerNow = (body) => { p.ctx.__kept = { match: body, at: now }; p.call('missedMatchOffered', body, p.ctx.__kept); return p.run(`missedNotes.get('${id}')`); };
  arm();
  const r = after();
  let n = offerNow(r.m);
  assert.ok(n && n.kind === 'return' && n.kills === 50);
  n.open = true; n.wideOpen = false;
  const newer = clone(r.m); newer.maps[0].kills.red += 9; newer.scores.red += 20;
  n = offerNow(newer);
  assert.equal(n.kills, 59, 'the summary follows the newer body');
  assert.equal(Array.from(n.perMap).reduce((t, m) => t + m.n, 0), 59);
  assert.equal(n.open, true, 'what the reader had opened stays');
  assert.equal(n.wideOpen, false);
  arm();
  p.ctx.__kept = { match: clone(openMatch), at: now };
  p.call('missedMatchOffered', clone(openMatch), p.ctx.__kept);
  assert.equal(p.run(`missedNotes.get('${id}')`), undefined, 'nothing changed, no summary');
});

test('missedMatchOffered: the return\'s 2 min count from its first answer, not from the return (js/maps-early.js)', () => {
  const { p, id, now, reset, after } = happened();
  const arm = () => {
    reset();
    p.clock.now = now;
    p.ctx.__bodies = new Map([[id, clone(openMatch)]]);
    p.run(`missedReturn = { since: ${now - 5 * MIN}, answered: 0, bodies: __bodies }`);
  };
  const offer = (body) => { p.ctx.__kept = { match: body, at: p.clock.now }; p.call('missedMatchOffered', body, p.ctx.__kept); };
  const r = after();
  arm();
  p.clock.now = now + 3 * MIN;
  offer(r.m);
  assert.equal(p.run(`missedNotes.get('${id}')`)?.kind, 'return', '3 min of failed reads, then the first answer');
  arm();
  offer({ ...clone(openMatch), id: 'another' });
  p.clock.now = now + 2 * MIN + 1000;
  offer(r.m);
  assert.equal(p.run(`missedNotes.get('${id}')`), undefined, 'past 2 min after another match answered');
});

test('missedPeriod: the period is the data\'s: the history says when the total before first appeared (js/maps-early.js)', () => {
  const { p, id, now, reset, after, sample, history, lastOffer, M0 } = happened();
  const stalled = clone(M0); stalled.maps[0].kills.red += 200;
  const longer = after(stalled);
  longer.m.maps[1].kills.green += 7;
  for (const map of longer.m.maps) for (const o of map.objectives) if (longer.taken.includes(o.id)) o.last_flipped = new Date(now - 3 * MIN).toISOString();
  const pause = (kept, at) => { p.ctx.__kept = { match: kept, at: now - at }; p.call('missedMatchOffered', longer.m, p.ctx.__kept); return p.run(`missedNotes.get('${id}')`); };
  history(sample(now - 40 * MIN, M0), sample(now - 36 * MIN, stalled));
  reset(); lastOffer(30000);
  let n = pause(stalled, 12 * MIN);
  assert.equal(n.since, now - 36 * MIN, 'a body stopped 36 min does not start the period at the stop');
  assert.equal(n.sure, true);
  assert.ok(n.end >= n.since && n.end <= now + 1000, 'the period ended before the page read the new body');
  const diff = p.call('missedKillTotal', longer.m) - p.call('missedKillTotal', stalled);
  assert.equal(n.kills, diff);
  assert.equal(Array.from(n.perMap).reduce((t, m) => t + m.n, 0), diff);
  assert.equal(n.perMap.length, 2, 'only the maps that moved are listed');
  assert.ok(Array.from(n.perMap).some((m) => m.type === stalled.maps[0].type && m.n === 50));
  assert.ok(Array.from(n.perMap).some((m) => m.type === stalled.maps[1].type && m.n === 7));
  // The new body already in the history: the period ends where it first showed.
  history(sample(now - 40 * MIN, M0), sample(now - 36 * MIN, stalled), sample(now - 2 * MIN, longer.m));
  reset(); lastOffer(30000);
  n = pause(stalled, 12 * MIN);
  assert.ok(n.sure);
  assert.equal(n.end, now - 2 * MIN);
  // A return: the body before is older than the tab's hiding.
  history(sample(now - 50 * MIN, M0), sample(now - 30 * MIN, stalled));
  reset();
  p.ctx.__bodies = new Map([[id, clone(stalled)]]);
  p.run(`missedReturn = { since: ${now - 5 * MIN}, answered: 0, bodies: __bodies }`);
  p.ctx.__kept = { match: longer.m, at: now };
  p.call('missedMatchOffered', longer.m, p.ctx.__kept);
  n = p.run(`missedNotes.get('${id}')`);
  assert.equal(n.kind, 'return');
  assert.equal(n.since, now - 30 * MIN, 'a return starts at the hiding, not where the body before began');
  assert.equal(n.sure, true);
  // A normal return: a row a minute, none with the total of the body before.
  const lower = clone(M0); lower.maps[0].kills.red += 190;
  const upper = clone(M0); upper.maps[0].kills.red += 210;
  history(sample(now - 14 * MIN, lower), sample(now - 13 * MIN, lower), sample(now - 12 * MIN + 30000, upper), sample(now - 11 * MIN, upper));
  reset(); lastOffer(30000);
  n = pause(stalled, 12 * MIN);
  assert.equal(n.sure, true, 'a normal return between rows is sure');
  assert.equal(n.since, now - 12 * MIN);
  // The oldest reading there is only bounds the start: not sure, never later.
  history(sample(now - 36 * MIN, stalled));
  reset(); lastOffer(30000);
  n = pause(stalled, 12 * MIN);
  assert.equal(n.sure, false, 'the oldest reading is not taken as the exact start');
  assert.equal(n.since, now - 36 * MIN);
  // No reading of that total at all: the page's own time, not sure.
  history();
  reset(); lastOffer(30000);
  n = pause(stalled, 12 * MIN);
  assert.equal(n.sure, false);
  assert.ok(n.since <= now - 12 * MIN);
});

test('missedMatchOffered: a listed flip older than the period starts it, a future one is skipped, a recent one is reached (js/maps-early.js)', () => {
  const { p, id, now, reset, after, sample, history, lastOffer, M0 } = happened();
  const old = after();
  const flips = (k) => [].concat(...old.m.maps.map((x) => x.objectives)).find((x) => x.id === old.taken[k]);
  flips(0).last_flipped = new Date(now - 120 * MIN).toISOString();
  flips(1).last_flipped = new Date(now + 60 * MIN).toISOString();
  history();
  reset();
  p.ctx.__bodies = new Map([[id, clone(M0)]]);
  p.run(`missedReturn = { since: ${now - 5 * MIN}, answered: 0, bodies: __bodies }`);
  p.ctx.__kept = { match: old.m, at: now };
  p.call('missedMatchOffered', old.m, p.ctx.__kept);
  let n = p.run(`missedNotes.get('${id}')`);
  assert.equal(n.kind, 'return');
  assert.equal(n.since, now - 120 * MIN, 'a return with a flip 2 h old starts at the flip');
  assert.equal(n.sure, true);
  const pause = () => { reset(); lastOffer(30000); p.ctx.__kept = { match: clone(M0), at: now - 12 * MIN }; p.call('missedMatchOffered', old.m, p.ctx.__kept); return p.run(`missedNotes.get('${id}')`); };
  n = pause();
  assert.equal(n.kind, 'pause');
  assert.equal(n.since, now - 120 * MIN, 'a pause with a flip 2 h old starts at the flip');
  assert.equal(n.sure, true);
  flips(0).last_flipped = new Date(now - MIN).toISOString();
  history(sample(now - 40 * MIN, M0), sample(now - 5 * MIN, old.m));
  n = pause();
  assert.ok(n.end >= now - MIN, 'the period reaches a flip it lists');
});

test('missedMatchOffered: over 40 objectives taken, the newest 40 by their flip are listed (js/maps-early.js)', () => {
  const { now, offer, M0 } = happened();
  const m = clone(M0); const order = [];
  for (const map of m.maps) for (const o of map.objectives) if (['Camp', 'Tower', 'Keep'].includes(o.type)) { o.owner = FLIP_TO[o.owner] || 'Red'; order.push(o); }
  order.forEach((o, i) => { o.last_flipped = new Date(now - (order.length - i) * MIN).toISOString(); });
  m.maps[0].kills.red += 5;
  assert.ok(order.length > 40, 'the state: over 40 objectives to take');
  const n = offer(m, 12 * MIN, 30000);
  assert.deepEqual(Array.from(n.changes, (c) => c.id), order.slice(-40).map((o) => o.id));
});

test('missedMatchOffered: Ruins and Spawn never chips, kills never below 0, a summary gone after 10 min (js/maps-early.js)', () => {
  const { p, id, now, offer, after, M0 } = happened();
  const ruins = clone(M0);
  for (const map of ruins.maps) for (const o of map.objectives) if (o.type === 'Ruins' || o.type === 'Spawn') o.owner = FLIP_TO[o.owner] || 'Red';
  ruins.maps[0].kills.red += 5;
  assert.equal(offer(ruins, 12 * MIN, 30000).changes.length, 0, 'Ruins or Spawn became chips');
  const fewer = after().m; fewer.maps[0].kills.red -= 500;
  const low = offer(fewer, 12 * MIN, 30000);
  assert.ok(!low || low.kills >= 0, 'kills went below 0');
  const n = offer(after().m, 12 * MIN, 30000);
  assert.equal(p.run(`missedNoteFor('${id}') !== null`), true, 'control: the summary is up');
  n.until = now - 1;
  assert.equal(p.run(`missedNoteFor('${id}')`), null, 'a summary outlived its 10 minutes');
});

// ---- A body dated by the sheet's score sum, /api/kills down (js/maps-early.js) ----
function sheetDated(lines, bodyAge = 0) {
  const p = fresh();
  p.call('keepNewestMatch', stepOf(1));
  const sum = p.call('colorSum', stepOf(1).scores);
  const week = Date.parse(stepOf(1).start_time);
  p.run(`newestMatches.get('${OPEN_ID}').rose = false; newestMatches.get('${OPEN_ID}').at = ${p.clock.now - bodyAge * MIN}`);
  // The sheet as the Apps Script writes it: at, match, four maps, the week's start, the score sum.
  const csv = lines.map(([age, delta]) => [p.clock.now - age * MIN, OPEN_ID, 0, 0, 0, 0, week, sum + delta].join(',')).join('\n');
  p.ctx.AbortController = AbortController;
  p.ctx.fetch = async () => ({ ok: true, text: async () => csv });
  p.run('readOwnKills = async () => { throw new Error("down"); }');
  p.run('killSheet = null; killSheetAt = 0');
  return p.run('getKillSheet()').then(() => p.clock.now - p.run(`newestMatches.get('${OPEN_ID}').at`));
}

test('getKillSheet: with /api/kills down the body takes the time of the oldest sheet line with its score sum, not a newer equal one or one behind it (js/maps-early.js)', async () => {
  const age = await sheetDated([[30, -5], [20, 0], [10, 0], [1, 0]]);
  assert.equal(age, 20 * MIN);
});

test('getKillSheet: with /api/kills down no sheet line with the body\'s score sum leaves its time as it was (js/maps-early.js)', async () => {
  const age = await sheetDated([[30, -5], [20, -3], [1, -1]]);
  assert.equal(age, 0);
});

test('getKillSheet: with /api/kills down a body already dated before the equal sheet line does not move to it (js/maps-early.js)', async () => {
  const age = await sheetDated([[30, -5], [20, 0], [1, 0]], 25);
  assert.equal(age, 25 * MIN);
});

// ---- When the kill history is read again (js/maps-early.js) ----------------------------------------------
// A page whose reads of the history are counted: our /api/kills answers `rows` (none: it fails), the sheet nothing.
function historyReads(rows = null) {
  const p = fresh();
  const reads = { own: 0, sheet: 0 };
  p.ctx.AbortController = AbortController;
  p.ctx.fetch = async () => { reads.sheet++; return { ok: true, text: async () => '' }; };
  p.set('fetchOwnApi', async () => { reads.own++; if (!rows) throw new Error('down'); return { rows }; });
  p.ctx.document = { visibilityState: 'visible', addEventListener() {} };
  return { p, reads, ask: () => p.run('keepKillSheet()'), asks: () => reads.own };
}

test('keepKillSheet: visible, the history is asked again once the last ask is 5 min old; hidden, never (js/maps-early.js)', async () => {
  const { p, ask, asks } = historyReads([[recordedAt, OPEN_ID, 1, 2, 3, 4]]);
  const ttl = p.run('KILLS_SHEET_TTL_MS');
  assert.equal(ttl, 5 * MIN);
  await ask();
  assert.equal(asks(), 1, 'the first ask reads');
  p.clock.now += ttl - 1000;
  assert.equal(ask(), null, 'under 5 min: no ask');
  p.clock.now += 1000;
  await ask();
  assert.equal(asks(), 2, 'at 5 min: asked again');
  p.ctx.document.visibilityState = 'hidden';
  p.clock.now += 60 * MIN;
  assert.equal(ask(), null, 'hidden: never');
  assert.equal(asks(), 2);
});

// ---- A read that failed in both sources is asked again soon (js/maps-early.js) -----------------------------
// Both sources down until `net.up`; each ask counts. A repaint of the badges and highlights is counted too.
function bothDown() {
  const p = fresh();
  const net = { up: false, asks: 0, paints: 0 };
  p.ctx.AbortController = AbortController;
  p.ctx.fetch = async () => { if (!net.up) throw new Error('down'); return { ok: true, text: async () => '' }; };
  p.set('fetchOwnApi', async () => { net.asks++; if (!net.up) throw new Error('down'); return { rows: [[recordedAt, OPEN_ID, 1, 2, 3, 4]] }; });
  p.ctx.document = { visibilityState: 'visible', addEventListener() {} };
  p.set('paintMapBadges', () => { net.paints++; });
  return { p, net, t: timers(p), ask: () => p.run('keepKillSheet()') };
}
const SEC = 1000;

test('keepKillSheet: after a read that failed in both sources the wait is 15 s, doubling per failure up to the 5 min TTL (js/maps-early.js)', async () => {
  const { p, net, ask } = bothDown();
  await ask();
  assert.equal(net.asks, 1);
  const gaps = [];
  for (let i = 0; i < 6; i++) {
    let waited = 0;
    while (ask() === null) { p.clock.now += SEC; waited += SEC; assert.ok(waited <= 6 * MIN, 'asks within the TTL'); }
    await p.run('killSheetInFlight');
    gaps.push(waited / SEC);
  }
  assert.deepEqual(gaps, [15, 30, 60, 120, 240, 300], 'each wait twice the last, ending at KILLS_SHEET_TTL_MS');
  assert.equal(p.run('killSheetWait()'), 5 * MIN, 'and stays there');
});

test('keepKillSheet: a read that answers returns the wait to the TTL and the tile is repainted by the timer that retried (js/maps-early.js)', async () => {
  const { p, net, t, ask } = bothDown();
  await ask();
  t.run(14 * SEC);
  assert.equal(net.asks, 1, 'the retry is not due at 14 s');
  t.run(SEC);
  await new Promise((r) => setImmediate(r));
  assert.equal(net.asks, 2, 'the timer asked again at 15 s with nothing else calling');
  net.up = true;
  const paintedBefore = net.paints;
  t.run(30 * SEC);
  await new Promise((r) => setImmediate(r));
  assert.equal(net.asks, 3, 'the doubled wait: asked at 30 s more');
  assert.ok(net.paints > paintedBefore, 'the answer repaints the badges and the Hottest fight');
  assert.equal(p.run('killSheetWait()'), 5 * MIN, 'answered: the TTL again');
  p.clock.now += 5 * MIN - SEC;
  assert.equal(ask(), null, 'answered: not asked before the TTL');
});

test('askKillSheetBack: the network or the tab back asks at once after a failed read, never hidden, never in flight, never after an answer (js/maps-early.js)', async () => {
  const { p, net, ask } = bothDown();
  await ask();
  net.up = true;
  p.ctx.document.visibilityState = 'hidden';
  p.run('askKillSheetBack()');
  assert.equal(net.asks, 1, 'hidden: no ask');
  p.ctx.document.visibilityState = 'visible';
  p.run('askKillSheetBack()');
  p.run('askKillSheetBack()');
  assert.equal(net.asks, 2, 'back: asked at once, 1 s after the failure, and a second event joins the read in flight');
  await p.run('killSheetInFlight');
  p.run('askKillSheetBack()');
  assert.equal(net.asks, 2, 'after an answer: no ask before the TTL');
  assert.ok(net.paints >= 1, 'repainted');
  p.clock.now += 6 * MIN;
  p.run('askKillSheetBack()');
  assert.equal(net.asks, 2, 'after an answer, even a copy past its TTL waits for keepKillSheet, not the tab or the network');
});

test('getKillSheet: an open map counting from its own readings asks again by the minute, not the 5 min of the cache (js/maps.js KILLS_ASK_AGAIN_MS)', async () => {
  const { p, asks } = historyReads([[recordedAt, OPEN_ID, 1, 2, 3, 4]]);
  await p.run('getKillSheet()');
  p.clock.now += MIN - 1000;
  await p.run('getKillSheet(KILLS_ASK_AGAIN_MS)');
  assert.equal(asks(), 1, 'a copy 59 s old is kept');
  p.clock.now += 1000;
  await p.run('getKillSheet(KILLS_ASK_AGAIN_MS)');
  assert.equal(asks(), 2, 'a copy a minute old is read again');
  await p.run('getKillSheet()');
  assert.equal(asks(), 2, 'the default keeps it 5 min');
});

test('getKillSheet: /api/kills down, the sheet is read instead (js/maps-early.js)', async () => {
  const { p, reads } = historyReads(null);
  await p.run('getKillSheet()');
  assert.deepEqual({ ...reads }, { own: 1, sheet: 1 });
});

test('getKillSheet: a sheet that never answers ends empty at REQUEST_TIMEOUT_MS, and the next ask reads it again (js/maps-early.js)', async () => {
  const { p, reads } = historyReads(null);
  const timers = [];
  p.ctx.setTimeout = (fn, ms) => { timers.push({ fn, ms }); return timers.length; };
  p.ctx.fetch = (url, { signal }) => { reads.sheet++; return new Promise((_, no) => signal.addEventListener('abort', () => no(new Error('aborted')))); };
  let size = null;
  p.run('getKillSheet()').then((m) => { size = m.size; });
  await new Promise((r) => setImmediate(r));
  assert.equal(reads.sheet, 1, 'the sheet read went out');
  assert.equal(size, null, 'no answer yet');
  const deadline = timers.find((t) => t.ms === p.run('REQUEST_TIMEOUT_MS'));
  assert.ok(deadline, `a deadline of REQUEST_TIMEOUT_MS among ${timers.map((t) => t.ms)}`);
  deadline.fn();
  await new Promise((r) => setImmediate(r));
  assert.equal(size, 0, 'the ask settles empty once the deadline passed');
  p.run('getKillSheet()');
  await new Promise((r) => setImmediate(r));
  assert.equal(reads.sheet, 2, 'the next ask reads the sheet again');
});

test('ageFromHistory: a newest line 7 min old dates a first sight back; lines all 30 min old are not trusted (js/maps-early.js)', () => {
  for (const [age, others, moved] of [[7, 1, true], [30, 30, false]]) {
    const p = fresh();
    const now = p.clock.now;
    const kept = matches.filter((m) => Date.parse(m.end_time) > now);
    for (const m of kept) p.call('keepNewestMatch', clone(m));
    p.run('for (const k of newestMatches.values()) { k.rose = false; k.at = Date.now(); }');
    const rows = new Map(kept.map((m) => [m.id, [{ at: now - (m.id === OPEN_ID ? age : others) * MIN, n: p.call('fightTotals', m) }]]));
    p.ctx.__rows = rows;
    p.run('ageFromHistory(__rows)');
    const quiet = now - p.run(`newestMatches.get('${OPEN_ID}').at`);
    if (moved) assert.ok(quiet >= 6 * MIN, `backdated by a live history: ${quiet / MIN} min`);
    else assert.ok(quiet <= MIN, `a history with every line old moved the match's time: ${quiet / MIN} min`);
  }
});

// ---- The retry of the return (js/maps-early.js) ---------------------------------------------------------
test('returnRetryTake: one retry per return; a body ahead spends it, our copy no further along does not (js/maps-early.js)', () => {
  const { p, M0 } = happened();
  p.ctx.document = { visibilityState: 'visible', addEventListener() {} };
  assert.equal(p.call('returnRetryTake'), false, 'no return, no retry');
  p.call('missedOnVisibility');
  assert.equal(p.call('returnRetryTake'), true, 'the first failed read of the return');
  assert.equal(p.call('returnRetryTake'), false, 'only once');
  p.call('missedOnVisibility');
  p.call('missedMatchOffered', clone(M0), { match: clone(M0), at: p.clock.now });
  assert.equal(p.call('returnRetryTake'), true, 'the same body again is no answer');
  p.call('missedOnVisibility');
  const up = clone(M0);
  up.scores.red += 10;
  p.call('missedMatchOffered', up, { match: clone(M0), at: p.clock.now });
  assert.equal(p.call('returnRetryTake'), false, 'a body ahead landed: nothing owed');
});

// ---- The first map's picture on hover (js/maps-early.js) -------------------------------------------------
test('askFirstMapPicture: asks once per picture; Save-Data or a 2g connection asks for none (js/maps-early.js)', () => {
  for (const [conn, want] of [[undefined, 1], [{ saveData: false, effectiveType: '4g' }, 1], [{ saveData: true, effectiveType: '4g' }, 0],
    [{ saveData: false, effectiveType: '2g' }, 0], [{ saveData: false, effectiveType: 'slow-2g' }, 0], [{ saveData: false, effectiveType: '3g' }, 1]]) {
    const p = fresh();
    const asked = [];
    p.ctx.Image = class { set src(v) { asked.push(v); } };
    p.ctx.navigator = { ...p.ctx.navigator, connection: conn };
    const btn = {};
    p.ctx.__btn = btn;
    p.ctx.__m = clone(openMatch);
    p.run('tierMapButtons.set(__btn, { match: __m })');
    p.call('askFirstMapPicture', btn);
    p.call('askFirstMapPicture', btn);
    assert.equal(asked.length, want, JSON.stringify(conn));
  }
});
