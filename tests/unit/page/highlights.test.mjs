// The rules of js/highlights.js, fed bodies from the e2e recording. Their edges: highlights-edges.test.mjs.
import test from 'node:test';
import assert from 'node:assert/strict';
import { matches, MIN, clone, fresh, openMatch, stubDom, naTiers, keep } from './harness.mjs';
import { WAR_VP } from '../../e2e/support/gw2.mjs';

test('the site\'s skirmish VP table is the factory\'s WAR_VP', () => {
  const p = fresh();
  assert.deepEqual(clone(p.run('SKIRMISH_VP')), clone(WAR_VP));
});

test('the table holds against the recorded weeks, and not with one VP more', () => {
  const p = fresh();
  for (const m of matches) {
    assert.equal(p.call('hlVpHolds', m), true, m.id);
    const off = clone(m);
    off.victory_points.red += 1;
    assert.equal(p.call('hlVpHolds', off), false, m.id);
  }
});

test('the Closest match: level if it ended now names no winner', () => {
  const p = fresh();
  const m = matches[0];
  const a = { color: 'red', name: 'Mosswood', vp: 1447 };
  const b = { color: 'blue', name: 'Lutgardis', vp: 1443 };
  const c = (next, vp) => ({ m, gap: 4, place: 1, a, b, next, sk: { left: 69, vp, sc: { red: 1, blue: 2, green: 0 } } });
  const tied = c(0, { red: 14, blue: 18, green: 12 });
  assert.equal(p.call('hlFav', tied).tied, true);
  const said = p.call('hlClosestSaid', tied);
  assert.match(said, /, and the two would be tied\. 1 h 9 min left in this skirmish\./);
  assert.doesNotMatch(said, /stay ahead|would pass/);
  const ahead = c(1, { red: 15, blue: 18, green: 12 });
  assert.equal(p.call('hlFav', ahead).tied, false);
  assert.match(p.call('hlClosestSaid', ahead), /Mosswood would stay ahead, by 1\./);
  const passes = c(-2, { red: 12, blue: 18, green: 14 });
  assert.equal(p.call('hlFav', passes).x.name, 'Lutgardis');
  // No table to trust: the week's leader, nothing "if it ended now".
  const none = c(undefined, null);
  assert.equal(p.call('hlFav', none).tied, false);
  assert.match(p.call('hlClosestSaid', none), /Mosswood leads the week\./);
  // Level in the week with no table: no leader picked by the sort's order.
  const level = { m, gap: 0, place: 1, a, b: { ...b, vp: a.vp }, sk: { left: 69, vp: null, sc: { red: 1, blue: 2, green: 0 } } };
  assert.equal(p.call('hlFav', level).tied, true);
  const saidLevel = p.call('hlClosestSaid', level);
  assert.match(saidLevel, /0 apart this week\. The two are tied this week\. 1 h 9 min left in this skirmish\./);
  assert.doesNotMatch(saidLevel, /leads the week/);
});

test('the Closest match: the neighbours fewest VP apart, 2nd and 3rd too; a tie goes to the top pair, then to the first match', () => {
  const p = fresh();
  const list = naTiers();
  const set = (m, [blue, green, red]) => { m.victory_points = { blue, green, red }; m.scores = { blue: 3, green: 2, red: 1 }; };
  set(list[0], [116, 79, 76]);
  set(list[1], [113, 87, 71]);
  set(list[2], [113, 87, 71]);
  set(list[3], [110, 82, 79]);
  keep(p, list);
  const c = p.call('hlClosest');
  assert.equal(c.m.id, list[0].id);
  assert.equal(c.place, 2);
  assert.equal(c.gap, 3);
  assert.deepEqual([c.a.color, c.b.color], ['green', 'red']);
  assert.match(p.call('hlClosestSaid', c), /^Closest match, NA · T1: Green, .+, 79 VP; Red, .+, 76 VP; 3 apart this week\./);
  // The same 3 VP in the top pair, in a later tier: it wins the tie.
  set(list[2], [90, 87, 71]);
  keep(p, list);
  const first = p.call('hlClosest');
  assert.equal(first.m.id, list[2].id);
  assert.equal(first.place, 1);
  assert.match(p.call('hlClosestSaid', first), /^Closest match, NA · T3: /);
  // Two matches level on a 2nd place pair: the first in order.
  set(list[2], [113, 87, 84]);
  set(list[3], [120, 82, 79]);
  keep(p, list);
  assert.equal(p.call('hlClosest').m.id, list[0].id);
  // Each pair's reading of the week with no table: "ahead this week" for the 2nd × 3rd pair, "leads" for the top one.
  const m = list[0];
  const a = { color: 'green', name: 'Mosswood', vp: 79 };
  const b = { color: 'red', name: 'Lutgardis', vp: 76 };
  const none = (place) => ({ m, gap: 3, place, a, b, next: undefined, sk: { left: 69, vp: null, sc: { red: 1, blue: 2, green: 0 } } });
  assert.match(p.call('hlClosestSaid', none(2)), /Mosswood is ahead this week\./);
  assert.match(p.call('hlClosestSaid', none(1)), /Mosswood leads the week\./);
});

test('the Closest match\'s foot: "set to win" and "leads the week" for the top pair, "set to stay ahead" and "ahead this week" for the lower pair', () => {
  const p = fresh();
  const a = { color: 'red', name: 'Mosswood', vp: 100 };
  const b = { color: 'blue', name: 'Lutgardis', vp: 99 };
  const word = (place, next, proj = true) => {
    const c = { m: matches[0], gap: 1, place, a, b, next, sk: { left: 5, vp: proj ? { red: 1, blue: 1, green: 1 } : null, sc: { red: 1, blue: 0, green: 0 } } };
    return p.call('hlFavWord', c, p.call('hlFav', c));
  };
  assert.equal(word(1, 3), 'set to win');
  assert.equal(word(2, 3), 'set to stay ahead');
  assert.equal(word(1, -3), 'set to pass');
  assert.equal(word(2, -3), 'set to pass');
  assert.equal(word(1, undefined, false), 'leads the week');
  assert.equal(word(2, undefined, false), 'ahead this week');
});

test('the Closest match\'s foot: a tie names nobody, "if it ended now" only with the points to add up', () => {
  const p = fresh();
  stubDom(p);
  const a = { color: 'red', name: 'Mosswood', vp: 100 };
  const b = { color: 'blue', name: 'Lutgardis', vp: 100 };
  const foot = (gap, vp, next) => p.call('hlFavFoot', { m: matches[0], gap, place: 1, a, b, next, sk: { left: 5, vp, sc: { red: 1, blue: 0, green: 0 } } }).textContent;
  const pts = { red: 1, blue: 1, green: 1 };
  assert.match(foot(0, pts, 0), /^Tied if it ended now · 5 min left/);
  assert.match(foot(0, null), /^Tied this week · 5 min left/);
  assert.match(foot(1, pts, 1), /^Mosswood set to win · 5 min left/);
});

test('the Hottest fight with no rate: the spinner before the first read, the reset with no running match', () => {
  const p = fresh();
  p.set('killSheet', null);
  assert.equal(p.call('hlWaitText', undefined), null);
  p.set('killSheet', new Map());
  assert.equal(p.call('hlWaitText', undefined), 'Counting starts about 10 min after the reset');
  assert.equal(p.call('hlWaitText', { noWindow: 'reset' }), 'Counting starts about 10 min after the reset');
  assert.equal(p.call('hlWaitText', { noWindow: 'data' }), 'Not enough kill data to count 10 minutes');
});

test('the Hottest fight\'s line follows the map corner\'s looks', () => {
  const p = fresh();
  const now = p.clock.now;
  const m = matches[0];
  const view = (o) => ({ stopFrom: o.stopFrom || 0, clock: now - o.silence, silence: o.silence, frozen: !!o.frozen, strange: false, alive: !!o.alive, long: !!o.long, gap: o.gap ? { from: now - o.gap } : null, prevRun: o.prevRun === undefined ? Infinity : o.prevRun });
  const when = (calm, o) => ({ ...p.call('hlFightWhen', { m, calm, view: view(o) }) });
  const hhmm = (t) => new Date(t).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  // The score stopped rising past HUD_STALE_MS: paused, whatever the pace says.
  assert.deepEqual(when(true, { silence: 20 * MIN, frozen: true }), { text: `game data paused · ${hhmm(now - 20 * MIN)}`, still: true });
  assert.deepEqual(when(false, { silence: 2 * MIN, frozen: true }), { text: `game data paused · ${hhmm(now - 2 * MIN)}`, still: true });
  // Calm only on a body that rose lately; else only when the data is from.
  assert.deepEqual(when(true, { silence: 2 * MIN, alive: true }), { text: 'quiet now', still: true });
  assert.deepEqual(when(true, { silence: 2 * MIN }), { text: `data up to ${hhmm(now - 2 * MIN)}`, still: true });
  // A count that spans a stop: paused at the stop's start, calm or lit; the earlier of the two stops when both.
  const stop = (t) => ({ text: `game data paused · ${hhmm(t)}`, still: true });
  assert.deepEqual(when(true, { silence: 2 * MIN, alive: true, prevRun: 24 * MIN }), stop(now - 2 * MIN - 24 * MIN));
  assert.deepEqual(when(true, { silence: 2 * MIN, alive: true, long: true, gap: 40 * MIN }), stop(now - 40 * MIN));
  assert.deepEqual(when(false, { silence: 2 * MIN, alive: true, long: true, gap: 40 * MIN }), stop(now - 40 * MIN));
  assert.deepEqual(when(false, { silence: 2 * MIN, alive: true, long: true, gap: 40 * MIN, prevRun: 50 * MIN }), stop(now - 52 * MIN));
  // A still run past 10 min that ended inside the window, the last step short: paused at that run's start.
  assert.deepEqual(when(false, { silence: MIN, alive: true, prevRun: 3 * MIN, stopFrom: now - 25 * MIN }), stop(now - 25 * MIN));
  assert.deepEqual(when(true, { silence: MIN, alive: true, prevRun: 3 * MIN, stopFrom: now - 25 * MIN }), stop(now - 25 * MIN));
  assert.deepEqual(when(false, { silence: MIN, alive: true, prevRun: 10 * MIN }), { text: 'now', still: false });
  assert.deepEqual(when(false, { silence: MIN, alive: true, gap: 12 * MIN }), { text: 'now', still: false });
  // Lit: now; silent past KILLS_QUIET_MS on a live body, the last kill's age; too soon to tell, when the data is from.
  assert.deepEqual(when(false, { silence: MIN, alive: true }), { text: 'now', still: false });
  assert.deepEqual(when(false, { silence: 10 * MIN, alive: true }), { text: 'last kill 10 min ago', still: false });
  assert.deepEqual(when(false, { silence: 7 * MIN, alive: true }), { text: `data up to ${hhmm(now - 7 * MIN)}`, still: true });
});

test('killLook: the map corner\'s looks, from the score\'s age and the kills\' silence (js/maps-early.js)', () => {
  const p = fresh();
  const look = (v, stale) => ({ ...p.call('killLook', { clock: 1, strange: false, alive: true, ...v }, stale) });
  assert.deepEqual(look({ silence: MIN }, false), { odd: false, old: false, unproven: false });
  assert.deepEqual(look({ silence: MIN }, true), { odd: true, old: true, unproven: false });
  assert.deepEqual(look({ silence: MIN, strange: true }, false), { odd: true, old: true, unproven: false });
  assert.deepEqual(look({ silence: 10 * MIN }, false), { odd: false, old: true, unproven: false });
  assert.deepEqual(look({ silence: 7 * MIN }, false), { odd: false, old: true, unproven: true });
  assert.deepEqual(look({ silence: 10 * MIN, alive: false }, false), { odd: false, old: true, unproven: true });
  assert.deepEqual(look({ silence: 10 * MIN, clock: 0 }, true), { odd: false, old: false, unproven: false });
});

test('the Busiest map counts the last 30 min\'s takes, and names the week\'s newest when there is none', () => {
  const p = fresh();
  const now = p.clock.now;
  const list = naTiers();
  const iso = (t) => new Date(t).toISOString();
  for (const m of list) {
    m.start_time = iso(now - 5 * 60 * MIN);
    m.end_time = iso(now + 7 * 24 * 60 * MIN);
    for (const map of m.maps) for (const o of map.objectives) { o.owner = 'Red'; o.last_flipped = m.start_time; }
  }
  const tower = list[0].maps.find((x) => x.type === 'BlueHome').objectives.find((o) => o.type === 'Tower');
  tower.owner = 'Blue';
  const old = list[1].maps[0].objectives.find((o) => o.type === 'Camp');
  old.last_flipped = iso(now - 3 * 60 * MIN);
  old.owner = 'Green';
  tower.last_flipped = iso(now - 31 * MIN);
  keep(p, list);
  assert.equal(p.call('hlFlips').length, 0, 'none in 30 min');
  assert.equal(p.run('hlNewest.objective'), 'Tower', 'the newest take of the week');
  tower.last_flipped = iso(now - 29 * MIN);
  keep(p, list);
  const flips = p.call('hlFlips');
  assert.equal(flips.length, 1);
  assert.equal(flips[0].type, 'BlueHome');
  assert.equal(flips[0].n, 1);
  assert.deepEqual({ ...flips[0].by }, { red: 0, blue: 1, green: 0 });
  assert.equal(flips[0].last.type, 'Tower');
});

test('the Busiest map drops the stamp a map opens with, 3 min 41 s after the week starts, and counts the takes after it', () => {
  const p = fresh();
  const now = p.clock.now;
  const list = naTiers();
  const iso = (t) => new Date(t).toISOString();
  for (const m of list) {
    m.start_time = iso(now - 10 * MIN);
    for (const map of m.maps) for (const o of map.objectives) { o.owner = 'Red'; o.last_flipped = iso(now - 10 * MIN + 221000); }
  }
  keep(p, list);
  assert.equal(p.call('hlFlips').length, 0, 'every objective stamped at the opening, none taken');
  assert.equal(p.run('hlNewest'), null, 'the opening is no take, for the quiet tile either');
  const tower = list[0].maps.find((x) => x.type === 'BlueHome').objectives.find((o) => o.type === 'Tower');
  tower.owner = 'Blue';
  tower.last_flipped = iso(now - 5 * MIN);
  keep(p, list);
  const flips = p.call('hlFlips');
  assert.equal(flips.length, 1);
  assert.equal(flips[0].n, 1, 'the real take counts');
  assert.equal(p.run('hlNewest.objective'), 'Tower');
});

test('one tier on the new week, the others kept on the week that ended: every highlight is the live tier\'s (js/highlights.js)', () => {
  const p = fresh();
  const list = naTiers();
  const live = list[1];
  // Last week's hold more kills, closer VP and later takes.
  const old = list.filter((m) => m !== live).map((m) => {
    const o = clone(m);
    o.end_time = new Date(p.clock.now - MIN).toISOString();
    o.kills = { red: 9e6, blue: 8e6, green: 7e6 };
    o.victory_points = { red: 2000, blue: 1999, green: 1998 };
    for (const x of o.maps) for (const b of x.objectives) b.last_flipped = new Date(p.clock.now - 5000).toISOString();
    return o;
  });
  p.set('hotMapOf', (m) => ({ rates: { per: new Map([['Center', m === live ? 1 : 99]]) }, hot: 'Center', view: {} }));
  keep(p, [...old, live]);
  assert.equal(p.call('hlHot').m.id, live.id, 'the Hottest fight');
  assert.equal(p.call('hlClosest').m.id, live.id, 'the Closest match');
  const flips = p.call('hlFlips').map((f) => f.m.id);
  assert.ok(flips.length && flips.every((id) => id === live.id), `the Busiest map: ${flips}`);
  const leaders = p.call('hlLeaders').filter((x) => !x.wait);
  assert.ok(leaders.length >= 3);
  assert.ok(leaders.every((x) => x.r.m.id === live.id), 'the Leaders');
});

test('the Closest match: the fewest VP apart, a new week on 0 VP, the skirmish if it ended now', () => {
  const p = fresh();
  const list = naTiers();
  keep(p, list);
  const c = p.call('hlClosest');
  const gaps = list.flatMap((m) => { const v = Object.values(m.victory_points).sort((a, b) => b - a); return [v[0] - v[1], v[1] - v[2]]; });
  assert.equal(c.gap, Math.min(...gaps));
  assert.ok(c.sk && c.sk.vp, 'the recorded week adds up: the skirmish has its points');
  assert.equal(c.next, (c.a.vp + c.sk.vp[c.a.color]) - (c.b.vp + c.sk.vp[c.b.color]));
  // Who is ahead in the skirmish under way.
  const lead = (a, b) => {
    p.set('hlSkirmishNow', () => ({ sc: { red: 0, blue: 0, green: 0, [c.a.color]: a, [c.b.color]: b }, left: 5, vp: null }));
    return p.call('hlClosest').lead?.color ?? null;
  };
  assert.deepEqual([lead(2, 1), lead(1, 2), lead(1, 1)], [c.a.color, c.b.color, null]);
  for (const m of list) m.victory_points = { red: 0, blue: 0, green: 0 };
  keep(p, list);
  assert.equal(p.call('hlClosest').fresh, true);
  keep(p, []);
  assert.equal(p.call('hlClosest'), null);
  assert.equal(p.call('hlLeft', 69), '1 h 9 min left');
  assert.equal(p.call('hlLeft', 60), '1 h 0 min left');
  assert.equal(p.call('hlLeft', 59), '59 min left');
  assert.equal(p.call('hlLeft', 1), '1 min left');
  assert.equal(p.call('hlLeft', 0), 'ending now');
  assert.equal(p.call('hlSpan', 75 * MIN), '1 h 15 min');
});

test('the map badges\' repaint of every tier repaints the highlights; of one tier, not', () => {
  const p = fresh();
  p.run('document = { querySelectorAll: () => [] }; globalThis.__painted = 0; paintHighlights = () => { __painted += 1; }');
  p.call('paintMapBadges', '1-1');
  assert.equal(p.run('__painted'), 0);
  p.call('paintMapBadges');
  assert.equal(p.run('__painted'), 1);
});

test('the Leaders: only a metric with a value, and K/D from the first death', () => {
  const p = fresh();
  const shorts = (m) => {
    p.run('newestMatches.clear()');
    p.call('keepNewestMatch', m);
    return [...p.call('hlLeaders')].map((x) => x.short);
  };
  assert.deepEqual(shorts(clone(openMatch)), ['Kills', 'VP', 'Active', 'K/D']);
  // A week's first minutes: no kill, no VP, and the objectives not yet worth a tick: nothing to lead.
  const zero = clone(openMatch);
  for (const k of ['kills', 'deaths', 'victory_points']) for (const c of ['red', 'blue', 'green']) zero[k][c] = 0;
  for (const map of zero.maps) for (const o of map.objectives) o.points_tick = 0;
  assert.deepEqual(shorts(zero), []);
  // Kills are in, VP not, and no team has a death: no K/D (nothing to divide by).
  const some = clone(zero);
  some.kills.red = 5;
  assert.deepEqual(shorts(some), ['Kills', 'Active']);
  some.deaths.red = 1;
  assert.deepEqual(shorts(some), ['Kills', 'Active', 'K/D']);
  // Red's one death and no kill: K/D 0 is no leader.
  some.kills.red = 0;
  assert.deepEqual(shorts(some), ['Active']);
});

// A copy's count as the Worker serves it (taken: {points, flips, maps, by}), kept for the body's match and week.
const takenFor = (p, body, taken, at = p.clock.now / 1000) => {
  p.ctx.__b = body;
  p.ctx.__e = { id: body.id, start: Date.parse(body.start_time), at, taken };
  p.run('latestTakenKeep(__e)');
};
test('the Leaders count the copy\'s capture points, and the Busiest its takes; with no count, as before', () => {
  const p = fresh();
  const now = p.clock.now;
  const list = naTiers();
  const iso = (t) => new Date(t).toISOString();
  for (const m of list) {
    m.start_time = iso(now - 5 * 60 * MIN);
    m.end_time = iso(now + 7 * 24 * 60 * MIN);
    for (const map of m.maps) for (const o of map.objectives) { o.owner = 'Red'; o.last_flipped = m.start_time; }
  }
  const shorts = () => p.call('hlLeaders').filter((x) => !x.wait).map((x) => x.short);
  // Nothing at all yet, kills and VP included: no box, no sentence alone in it.
  const quiet = clone(list);
  for (const m of quiet) for (const k of ['kills', 'deaths', 'victory_points']) for (const c of ['red', 'blue', 'green']) m[k][c] = 0;
  keep(p, quiet);
  assert.equal(p.call('hlLeaders').length, 0);
  keep(p, list);
  // The week's first minutes: the others have a value, no objective was taken; its slide says the week is new.
  assert.equal(p.call('hlLeaders').find((x) => x.short === 'Captures').wait, true);
  assert.equal(shorts().includes('Captures'), false, 'no count, no such metric');
  // A take the page sees in `last_flipped` with no count: the metric stays out, with no sentence either.
  const camp = list[0].maps[0].objectives.find((o) => o.type === 'Camp');
  camp.last_flipped = iso(now - 10 * MIN);
  keep(p, list);
  assert.equal(shorts().includes('Captures'), false);
  assert.equal(p.call('hlLeaders').some((x) => x.short === 'Captures'), false, 'no slide of any kind: the week is not new');
  camp.last_flipped = list[0].start_time;
  // A count (flips, no points yet) is no new week either, though the page sees no take: no metric, no sentence.
  list.forEach((m) => takenFor(p, m, { points: { red: 0, blue: 0, green: 0 }, flips: { red: 1, blue: 0, green: 0 }, maps: {} }));
  keep(p, list);
  assert.equal(p.call('hlLeaders').filter((x) => x.short === 'Captures').length, 0);
  list.forEach((m) => takenFor(p, m, undefined));
  // The counts of three matches, the sum made apart: each team's points over the matches it is in, the best row.
  const counts = [{ red: 300, blue: 75, green: 125 }, { red: 10, blue: 900, green: 0 }, { red: 0, blue: 0, green: 40 }];
  list.slice(0, 3).forEach((m, i) => takenFor(p, m, { points: counts[i], flips: { red: 1, blue: 1, green: 1 }, maps: { [m.maps[0].id]: 4 + i, [m.maps[1].id]: 1 } }));
  const zero = { red: 0, blue: 0, green: 0 };
  list.slice(3).forEach((m) => takenFor(p, m, { points: zero, flips: zero, maps: {} }));
  keep(p, list);
  const best = Math.max(...counts.flatMap((c) => Object.values(c)));
  const top = p.call('hlLeaders').find((x) => x.short === 'Captures');
  assert.equal(top.wait, undefined);
  assert.equal(top.val(top.r), best);
  assert.equal(top.r.m.id, list[1].id);
  assert.equal(top.r.color, 'blue');
  // The Busiest: the server's count, not the owners the page infers (none flipped here).
  const flips = p.call('hlFlips');
  assert.deepEqual(clone(flips.slice(0, 3).map((f) => [f.m.id, f.type, f.n])), [[list[2].id, list[2].maps[0].type, 6], [list[1].id, list[1].maps[0].type, 5], [list[0].id, list[0].maps[0].type, 4]]);
  assert.equal(flips.length, 6, 'a map the count has no take on is not there');
  assert.equal(flips[0].split, false, 'the count with no teams\' takes: the number alone');
  // A take the page sees on the map: its owner is no part of the server's number, which still stands alone.
  const seen = list[2].maps[0].objectives.find((o) => o.type === 'Camp');
  seen.last_flipped = iso(now - 10 * MIN);
  seen.owner = 'Green';
  assert.equal(p.call('hlFlips').find((f) => f.m === list[2] && f.type === list[2].maps[0].type).split, false, 'the owners the page sees are no split of the server\'s number');
  seen.last_flipped = list[2].start_time;
  seen.owner = 'Red';
  // A tier with no count is left out until its own arrives: the leader comes from the tiers counted.
  takenFor(p, list[1], undefined);
  const without = p.call('hlLeaders').find((x) => x.short === 'Captures');
  assert.equal(without.r.m.id, list[0].id, 'the uncounted tier is out of the count');
  assert.equal(without.val(without.r), 300);
  takenFor(p, list[1], { points: counts[1], flips: { red: 1, blue: 1, green: 1 }, maps: { [list[1].maps[0].id]: 5, [list[1].maps[1].id]: 1 } });
  assert.equal(p.call('hlLeaders').find((x) => x.short === 'Captures').r.m.id, list[1].id, 'with its count back it is in the count');
  takenFor(p, list[0], { points: counts[0], flips: { red: 1, blue: 1, green: 1 }, maps: { [list[0].maps[0].id]: 4, [list[0].maps[1].id]: 1 } });
  // Only the maps with a take, by a plain id.
  takenFor(p, list[2], { points: { red: 1, blue: 1, green: 1 }, flips: { red: 1, blue: 1, green: 1 }, maps: { abc: 2, 7: 0, 8: 3, '123456': 1 } });
  assert.deepEqual(clone(p.run('latestTakenFor(__b).taken.maps')), { 8: 3 });
  // An id that is a name on every object is no take.
  assert.equal(p.run('Object.hasOwn(latestTakenFor(__b).taken.maps, "constructor")'), false);
  assert.equal(p.run('latestTakenFor(__b).taken.maps.constructor'), undefined);
  // The teams' takes: by a plain id, each a whole count of each colour up to 10,000, at most 12 maps; any other is none.
  const by = { abc: { red: 1, blue: 0, green: 0 }, 7: { red: 1, blue: 0 }, 8: { red: 1, blue: 2, green: 0, x: 5 }, 9: { red: 10001, blue: 0, green: 0 },
    10: { red: 10000, blue: 0, green: -1 }, 11: { red: 10000, blue: 0, green: 0 }, constructor: { red: 1, blue: 1, green: 1 } };
  takenFor(p, list[2], { points: { red: 1, blue: 1, green: 1 }, flips: { red: 1, blue: 1, green: 1 }, maps: { 8: 3 }, by });
  assert.deepEqual(clone(p.run('latestTakenFor(__b).taken.by')), { 8: { red: 1, blue: 2, green: 0 }, 11: { red: 10000, blue: 0, green: 0 } });
  const many = Object.fromEntries(Array.from({ length: 20 }, (_, i) => [String(100 + i), { red: 1, blue: 0, green: 0 }]));
  takenFor(p, list[2], { points: { red: 1, blue: 1, green: 1 }, flips: { red: 1, blue: 1, green: 1 }, maps: {}, by: many });
  assert.deepEqual(Object.keys(p.run('latestTakenFor(__b).taken.by')), Object.keys(many).slice(0, 12));
  for (const bad of [[], 'x', null]) {
    takenFor(p, list[2], { points: { red: 1, blue: 1, green: 1 }, flips: { red: 1, blue: 1, green: 1 }, maps: {}, by: bad });
    assert.deepEqual(Object.keys(p.run('latestTakenFor(__b).taken.by')), [], 'no teams\' takes from ' + JSON.stringify(bad));
  }
  // A count with the wrong shape is no count.
  takenFor(p, list[2], { points: { red: 1, blue: 1 }, flips: { red: 1, blue: 1, green: 1 }, maps: {} });
  assert.equal(p.run('latestTakenFor(__b)'), null);
  takenFor(p, list[2], { points: { red: 1, blue: -1, green: 1 }, flips: { red: 1, blue: 1, green: 1 }, maps: {} });
  assert.equal(p.run('latestTakenFor(__b)'), null);
});

// The count is the match's and its week's, not the body's: a later body the game gives, further along, keeps it; a
// body of another week, the copy's next entry with no count, do not.
test('the copy\'s count stays with a later body of the same week, never with another week\'s', () => {
  const p = fresh();
  const now = p.clock.now;
  const iso = (t) => new Date(t).toISOString();
  const list = naTiers();
  for (const m of list) { m.start_time = iso(now - 5 * 60 * MIN); m.end_time = iso(now + 7 * 24 * 60 * MIN); }
  list.forEach((m, i) => takenFor(p, m, { points: { red: 20 - i, blue: 1, green: 1 }, flips: { red: 1, blue: 1, green: 1 }, maps: {}, by: {} }));
  keep(p, list);
  // The first tier leads when it has its count; without it another tier leads, the first is out of the metric.
  const shown = () => p.call('hlLeaders').find((x) => x.short === 'Captures').r.m.id === list[0].id;
  assert.equal(shown(), true);
  // The game's next body of each match: another object, the same id and week.
  const later = clone(list);
  keep(p, later);
  assert.equal(shown(), true, 'a later body of the same week keeps the count');
  // The same id, another week: the count is last week's.
  const next = clone(list);
  next[0].start_time = iso(now - 4 * 60 * MIN);
  keep(p, next);
  assert.equal(shown(), false, 'another week takes no count');
  p.ctx.__b = next[0];
  assert.equal(p.run('latestTakenFor(__b)'), null);
  // Another match of the same week has a count of its own only.
  p.ctx.__b = { id: '1-9', start_time: list[0].start_time };
  assert.equal(p.run('latestTakenFor(__b)'), null, 'the count is the match\'s');
  keep(p, later);
  assert.equal(shown(), true);
  // The copy's next entry for the match with no count: none kept.
  takenFor(p, later[0], undefined);
  assert.equal(shown(), false);
});

const redTook = (n) => ({ points: { red: n, blue: 0, green: 0 }, flips: { red: n, blue: 0, green: 0 }, maps: {}, by: {} });
const redPoints = (p, m) => { p.ctx.__b = m; return p.run('latestTakenFor(__b)?.taken.points.red ?? null'); };

test('the copy\'s count never goes back: an entry read before the one kept changes nothing, with a count or without (js/api.js)', () => {
  const p = fresh();
  const m = naTiers()[0];
  const at = p.clock.now / 1000;
  takenFor(p, m, redTook(20), at);
  takenFor(p, m, redTook(10), at - 60);
  assert.equal(redPoints(p, m), 20, 'an older count');
  takenFor(p, m, undefined, at - 60);
  assert.equal(redPoints(p, m), 20, 'an older entry with no count');
  for (const bad of [null, 'soon', -1]) {
    takenFor(p, m, redTook(10), bad);
    assert.equal(redPoints(p, m), 20, `an entry of ${bad}`);
  }
  // A newer entry with no count: none, and an older one does not bring it back.
  takenFor(p, m, undefined, at + 60);
  assert.equal(redPoints(p, m), null, 'the newer entry has no count');
  takenFor(p, m, redTook(20), at);
  assert.equal(redPoints(p, m), null, 'the older count came back');
  // With no time to read, a count is taken only where none is dated.
  const other = naTiers()[1];
  takenFor(p, other, redTook(5), 'soon');
  assert.equal(redPoints(p, other), 5);
});

test('the copy\'s count is kept week by week: last week\'s entry and this week\'s leave each other alone (js/api.js)', () => {
  const p = fresh();
  const old = naTiers()[0];
  const week = clone(old);
  week.start_time = old.end_time;
  const at = p.clock.now / 1000;
  takenFor(p, old, redTook(900), at);
  takenFor(p, week, redTook(3), at + 60);
  assert.deepEqual([redPoints(p, old), redPoints(p, week)], [900, 3], 'the new week came with the old still on show');
  takenFor(p, old, redTook(901), at + 120);
  takenFor(p, old, undefined, at + 180);
  assert.deepEqual([redPoints(p, old), redPoints(p, week)], [null, 3], 'the old week came late');
});

test('offerLatest: a count that changed paints the highlights, once, with no body further along; the same again does not (js/api.js)', () => {
  const p = fresh();
  p.ctx.queueMicrotask = (f) => f();
  const list = naTiers();
  keep(p, list);
  p.run('var __paints = 0; paintHighlights = () => { __paints++; }');
  // As a read hands them: the counts first, then the bodies, none ahead of the kept.
  const offer = (how, n, at) => {
    for (const m of list) takenFor(p, m, n === null ? undefined : redTook(n), at);
    p.call(how, clone(list));
    return p.run('__paints');
  };
  const at = p.clock.now / 1000;
  assert.equal(offer('offerLate', 5, at), 1, 'the first count, late');
  assert.equal(offer('offerLate', 5, at + 10), 1, 'a newer entry, the same count');
  assert.equal(offer('offerLate', 4, at), 1, 'an older entry');
  assert.equal(offer('offerLatest', 6, at + 20), 2, 'a new count, on a peek or a cycle');
  assert.equal(offer('offerLatest', null, at + 30), 3, 'the count gone');
  // js/highlights.js not there yet, or lost: the bodies are taken all the same.
  p.run('paintHighlights = undefined');
  assert.doesNotThrow(() => offer('offerLatest', 7, at + 40));
});

test('the Busiest map: the server\'s split when it adds up to its number, said as taken; else the number alone', () => {
  const p = fresh();
  const now = p.clock.now;
  const iso = (t) => new Date(t).toISOString();
  const list = naTiers();
  for (const m of list) {
    m.start_time = iso(now - 5 * 60 * MIN);
    m.end_time = iso(now + 7 * 24 * 60 * MIN);
    for (const map of m.maps) for (const o of map.objectives) { o.owner = 'Red'; o.last_flipped = m.start_time; }
  }
  const m = list[0];
  const id = String(m.maps[0].id);
  const one = { points: { red: 1, blue: 1, green: 1 }, flips: { red: 1, blue: 1, green: 1 } };
  list.forEach((x) => takenFor(p, x, { ...one, maps: {}, by: {} }));
  takenFor(p, m, { ...one, maps: { [id]: 76 }, by: { [id]: { red: 40, blue: 30, green: 6 } } });
  keep(p, list);
  let f = p.call('hlFlips')[0];
  assert.deepEqual(clone([f.n, f.split, f.took, f.by]), [76, true, true, { red: 40, blue: 30, green: 6 }]);
  // One short of the number (no Worker of ours sends it): the number alone.
  takenFor(p, m, { ...one, maps: { [id]: 76 }, by: { [id]: { red: 40, blue: 30, green: 5 } } });
  f = p.call('hlFlips')[0];
  assert.deepEqual([f.n, f.split, f.took], [76, false, false]);
  // No `by` at all, a Worker before the teams: the number alone too.
  takenFor(p, m, { ...one, maps: { [id]: 76 } });
  f = p.call('hlFlips')[0];
  assert.deepEqual([f.n, f.split], [76, false]);
  // No count: the page's own, each objective once by its owner now, held now.
  list.forEach((x) => takenFor(p, x, undefined));
  const camp = m.maps[0].objectives.find((o) => o.type === 'Camp');
  camp.owner = 'Green';
  camp.last_flipped = iso(now - 10 * MIN);
  f = p.call('hlFlips')[0];
  assert.deepEqual(clone([f.n, f.split, f.took, f.by]), [1, true, false, { red: 0, blue: 0, green: 1 }]);
});

test('the Busiest map says the hour of a count older than the map\'s corner allows', () => {
  const p = fresh();
  const now = p.clock.now;
  const iso = (t) => new Date(t).toISOString();
  const list = naTiers();
  for (const m of list) { m.start_time = iso(now - 5 * 60 * MIN); m.end_time = iso(now + 7 * 24 * 60 * MIN); }
  const id = String(list[0].maps[0].id);
  const t = { points: { red: 1, blue: 1, green: 1 }, flips: { red: 1, blue: 1, green: 1 }, maps: { [id]: 3 }, by: { [id]: { red: 3, blue: 0, green: 0 } } };
  takenFor(p, list[0], t, (now - 20 * MIN) / 1000);
  keep(p, list);
  const from = () => { const f = p.call('hlFlips').find((x) => x.m.id === list[0].id && x.n === 3); return p.call('hlDataFrom', f.m, f.at); };
  assert.equal(from(), ' · data from ' + p.call('hlHhmm', now - 20 * MIN));
  takenFor(p, list[0], t, (now - MIN) / 1000);
  assert.equal(from(), '');
  // Both old: the older of the body and the count, each way round.
  const bodyAt = (t0) => p.run(`newestMatches.get(${JSON.stringify(list[0].id)}).at = ${t0}`);
  bodyAt(now - 30 * MIN);
  p.run('latestTaken.clear()');
  takenFor(p, list[0], t, (now - 20 * MIN) / 1000);
  assert.equal(from(), ' · data from ' + p.call('hlHhmm', now - 30 * MIN), 'the body older');
  bodyAt(now - 15 * MIN);
  assert.equal(from(), ' · data from ' + p.call('hlHhmm', now - 20 * MIN), 'the count older');
});

test('the Leaders: a tie for first place leaves the metric out; on VP the skirmish under way breaks it', () => {
  const p = fresh();
  const read = (m) => {
    p.run('newestMatches.clear()');
    p.call('keepNewestMatch', m);
    return [...p.call('hlLeaders')];
  };
  const m = clone(openMatch);
  m.start_time = '2026-09-26T02:00:00Z';
  // Skirmish 1 ended with Red and Blue level on 43 VP (the first place's points to both), Green 21.
  m.skirmishes = [{ id: 1, scores: { red: 100, blue: 100, green: 50 } }, { id: 2, scores: { red: 10, blue: 5, green: 1 } }];
  m.victory_points = { red: 43, blue: 43, green: 21 };
  m.kills = { red: 7, blue: 7, green: 1 };
  const kills = (list) => list.map((x) => x.short);
  let list = read(m);
  assert.ok(!kills(list).includes('Kills'), 'a tie on kills: no leader');
  const vp = list.find((x) => x.short === 'VP');
  assert.ok(vp, 'a tie on VP is broken by the skirmish');
  assert.equal(vp.r.color, 'red');
  assert.equal(vp.r.ahead, 7, 'Red would take 31 VP, Blue 24');
  assert.match(p.call('hlLeadersSaid', list), /Tied on VP · 7 VP ahead this skirmish\./);
  // Red leads the kills too: the tie on VP is said beside its VP only.
  const led = clone(m);
  led.kills = { red: 9, blue: 7, green: 1 };
  const said = p.call('hlLeadersSaid', read(led));
  assert.match(said, /^Most kills/);
  assert.equal(said.split('Tied on VP').length - 1, 1, 'the note once, whatever else Red leads');
  // The same VP in a match with no table that holds: the tie cannot be broken across the two.
  const other = clone(m);
  other.id = '1-2';
  other.skirmishes = [];
  p.run('newestMatches.clear()');
  p.call('keepNewestMatch', m);
  p.call('keepNewestMatch', other);
  assert.ok(![...p.call('hlLeaders')].some((x) => x.short === 'VP'), 'a team with no count to break it with');
  // The skirmish level too: the tie stands, and the metric is out.
  m.skirmishes[1].scores = { red: 10, blue: 10, green: 1 };
  assert.ok(!kills(read(m)).includes('VP'));
  // A table that does not hold (VP the finished skirmishes do not add up to): nothing to break it with.
  m.skirmishes[1].scores = { red: 10, blue: 5, green: 1 };
  m.victory_points = { red: 44, blue: 44, green: 21 };
  assert.ok(!kills(read(m)).includes('VP'));
  // One ahead on kills: the leader again.
  m.kills.red = 8;
  assert.ok(kills(read(m)).includes('Kills'));
});

const drawn = (p) => { stubDom(p); return p; };

// The NA tiers live, their week begun `startAgo` before now, every objective Red's since the reset.
function week(p, startAgo) {
  const now = p.clock.now;
  const iso = (t) => new Date(t).toISOString();
  const list = naTiers();
  for (const m of list) {
    m.start_time = iso(now - startAgo);
    m.end_time = iso(now + 7 * 24 * 60 * MIN);
    for (const map of m.maps) for (const o of map.objectives) { o.owner = 'Red'; o.last_flipped = m.start_time; }
  }
  const take = (m, map, type, ago, owner = 'Green') => {
    const o = m.maps[map].objectives.find((x) => x.type === type && x.last_flipped === m.start_time);
    o.owner = owner;
    o.last_flipped = iso(now - ago);
    return o;
  };
  return { list, now, take, iso };
}

test('hlFlips: the week\'s first minute is the reset, 30 min is in and a millisecond more is out, ruins and spawns never count, the most first', () => {
  const p = fresh();
  // The week ten minutes old: a take stamped one minute after the reset is the reset's.
  let w = week(p, 10 * MIN);
  const first = w.take(w.list[0], 0, 'Camp', 9 * MIN);
  keep(p, w.list);
  assert.equal(p.call('hlFlips').length, 0, 'the reset\'s first minute');
  assert.equal(p.run('hlNewest'), null, 'and no take of the week');
  first.last_flipped = w.iso(w.now - 9 * MIN + 1);
  keep(p, w.list);
  assert.equal(p.call('hlFlips').length, 1, 'a millisecond after it is a take');
  // Hours into the week: the 30 min window's two edges.
  w = week(p, 5 * 60 * MIN);
  const edge = w.take(w.list[0], 0, 'Camp', 30 * MIN);
  keep(p, w.list);
  assert.deepEqual(clone(p.call('hlFlips').map((f) => f.n)), [1], 'a take exactly 30 min old is in');
  edge.last_flipped = w.iso(w.now - 30 * MIN - 1);
  keep(p, w.list);
  assert.equal(p.call('hlFlips').length, 0, 'one millisecond older is out');
  assert.equal(p.run('hlNewest.objective'), 'Camp', 'and still the week\'s newest');
  // A ruin or a spawn changing hands is no take, inside the window or as the week's newest.
  w = week(p, 5 * 60 * MIN);
  const has = (type) => w.list[0].maps.findIndex((x) => x.objectives.some((o) => o.type === type));
  w.take(w.list[0], has('Ruins'), 'Ruins', 5 * MIN);
  w.take(w.list[0], has('Spawn'), 'Spawn', 5 * MIN);
  keep(p, w.list);
  assert.equal(p.call('hlFlips').length, 0);
  assert.equal(p.run('hlNewest'), null);
  // The map with the most takes first.
  w = week(p, 5 * 60 * MIN);
  w.take(w.list[1], 2, 'Camp', 5 * MIN);
  for (const t of ['Camp', 'Tower', 'Keep']) w.take(w.list[0], 3, t, 6 * MIN, 'Blue');
  keep(p, w.list);
  assert.deepEqual(clone(p.call('hlFlips').map((f) => [f.m.id, f.type, f.n])), [[w.list[0].id, w.list[0].maps[3].type, 3], [w.list[1].id, w.list[1].maps[2].type, 1]]);
});

test('hlTeamName: the team\'s name, a long unknown one whole, and the colour on a side with no team', () => {
  const p = fresh();
  const m = clone(matches.find((x) => x.id === '1-1'));
  const id = p.call('matchTeamId', m, 'red');
  assert.ok(id, 'the recording has a team on red');
  assert.equal(p.call('hlTeamName', m, 'red'), p.call('getTeamName', id));
  m.all_worlds.blue = [999999991];
  assert.equal(p.call('hlTeamName', m, 'blue'), 'Unknown team (ID 999999991)');
  m.all_worlds = { red: null, blue: [], green: [1001] };
  assert.deepEqual(['red', 'blue', 'green'].map((c) => p.call('hlTeamName', m, c)), ['Red', 'Blue', 'Green']);
});

test('the Busiest map\'s tile: what it says and shows, taken by, held now by, the number alone, no take in 30 min, and data from an hour', () => {
  const p = drawn(fresh());
  const w = week(p, 5 * 60 * MIN);
  const m = w.list[0];
  m.all_worlds = { red: null, blue: null, green: null };
  const id = String(m.maps[0].id);
  const where = { Center: 'Eternal Battlegrounds', RedHome: 'Red Borderlands', BlueHome: 'Blue Borderlands', GreenHome: 'Green Borderlands' }[m.maps[0].type];
  const one = { points: { red: 1, blue: 1, green: 1 }, flips: { red: 1, blue: 1, green: 1 } };
  w.list.forEach((x) => takenFor(p, x, { ...one, maps: {}, by: {} }));
  const tile = () => {
    const f = p.call('hlFlips')[0];
    const t = f ? p.call('hlBusyTile', f) : p.call('hlQuietBusyTile', p.run('hlNewest'));
    const ring = t.querySelectorAll('.hl-pulse-ring').length;
    return clone({ aria: t.getAttribute('aria-label'), big: t.querySelector('.hl-num')?.textContent ?? null, unit: t.querySelector('.hl-unit')?.textContent ?? null,
      line: t.querySelectorAll('.hl-map').map((x) => x.textContent), takers: t.querySelectorAll('.hl-taker').map((x) => x.textContent),
      split: t.querySelectorAll('.hl-split').length, ring });
  };
  // The server's split adds up: taken by, the most first, each team's count shown.
  takenFor(p, m, { ...one, maps: { [id]: 8 }, by: { [id]: { red: 1, blue: 5, green: 2 } } });
  keep(p, w.list);
  assert.deepEqual(tile(), { aria: `Busiest map, NA · T1: 8 objectives taken in the last 30 minutes on ${where}, taken by Blue 5, Green 2, Red 1. Open the live map on it`,
    big: '8', unit: 'objectives taken', line: [`${where} · last 30 min`], takers: ['Blue5', 'Green2', 'Red1'], split: 1, ring: 1 });
  // A count with no split: the number alone.
  takenFor(p, m, { ...one, maps: { [id]: 8 } });
  assert.deepEqual(tile(), { aria: `Busiest map, NA · T1: 8 objectives taken in the last 30 minutes on ${where}. Open the live map on it`,
    big: '8', unit: 'objectives taken', line: [`${where} · last 30 min`], takers: [], split: 0, ring: 1 });
  takenFor(p, m, { ...one, maps: { [id]: 1 } });
  assert.deepEqual(tile(), { aria: `Busiest map, NA · T1: 1 objective taken in the last 30 minutes on ${where}. Open the live map on it`,
    big: '1', unit: 'objective taken', line: [`${where} · last 30 min`], takers: [], split: 0, ring: 1 });
  // A count of no take in 30 min, whatever the owners' dates say: none, and the week's newest take, from the owners.
  w.take(m, 0, 'Tower', 10 * MIN);
  takenFor(p, m, { ...one, maps: {}, by: {} });
  const hhmm = p.call('hlHhmm', w.now - 10 * MIN);
  assert.deepEqual(tile(), { aria: `Busiest map, NA · T1: no objective taken in the last 30 minutes; Last capture ${hhmm} on ${where}. Open the live map on it`,
    big: null, unit: null, line: [`Last capture ${hhmm}`, where], takers: [], split: 0, ring: 0 });
  // No count: the page's own, one take, held now by its owner.
  w.list.forEach((x) => takenFor(p, x, undefined));
  assert.deepEqual(tile(), { aria: `Busiest map, NA · T1: 1 objective taken in the last 30 minutes on ${where}, held now by Green 1, Red 0, Blue 0. Open the live map on it`,
    big: '1', unit: 'objective taken', line: [`${where} · last 30 min`], takers: ['Green1', 'Red0', 'Blue0'], split: 1, ring: 1 });
  // The data stopped (the body 20 min old): the hour it is from, and the ring stands still, with the split or without.
  p.run(`newestMatches.get(${JSON.stringify(m.id)}).at = ${w.now - 20 * MIN}`);
  const from = ` · data from ${p.call('hlHhmm', w.now - 20 * MIN)}`;
  assert.deepEqual([tile().line, tile().ring, tile().split], [[`${where} · last 30 min${from}`], 0, 1]);
  p.run('latestTaken.clear()');
  takenFor(p, m, { ...one, maps: { [id]: 8 } }, (w.now - 20 * MIN) / 1000);
  assert.deepEqual([tile().line, tile().ring, tile().split], [[`${where} · last 30 min${from}`], 0, 0]);
  // Nothing taken this week: the new week's line.
  const quiet = week(p, 5 * 60 * MIN);
  quiet.list.forEach((x) => takenFor(p, x, undefined));
  keep(p, quiet.list);
  assert.deepEqual(tile().line, ['New week · first numbers soon']);
});

// One running match on show, the teams' numbers set; no team on any side, so each is named by its colour.
function leadersOf(p, set = {}, taken = undefined) {
  const m = clone(openMatch);
  m.id = '1-3';
  m.all_worlds = { red: null, blue: null, green: null };
  m.kills = { red: 1000, blue: 400, green: 100 };
  m.deaths = { red: 500, blue: 900, green: 600 };
  m.victory_points = { red: 10, blue: 30, green: 20 };
  for (const map of m.maps) for (const o of map.objectives) { o.points_tick = 0; o.last_flipped = m.start_time; }
  Object.assign(m, set);
  takenFor(p, m, taken);
  p.run('newestMatches.clear()');
  p.call('keepNewestMatch', m);
  return p.call('hlLeaders');
}

test('the Leaders\' labels: each metric\'s team, number and unit as said and as shown, the new week\'s slide in the place of capture points', () => {
  const p = drawn(fresh());
  const list = leadersOf(p);
  const said = 'Most kills, this week: Red, 1,000 kills, NA · T3. Most VP, this week: Blue, 30 VP, NA · T3. '
    + 'Capture points, this week: New week · counted from the first objective taken. '
    + 'Most active, this week: Red, 1,500 kills + deaths, NA · T3. Best K/D, this week: Red, 2.00 kills per death, NA · T3.';
  assert.equal(p.call('hlLeadersSaid', list), said);
  const slides = [...list].map((x, k) => p.call('hlLeaderSlide', x, k, list.length).textContent);
  assert.deepEqual(slides, [
    'Most killsLeaders · 1/5 · this weekRedT31,000kills',
    'VPVPMost VPLeaders · 2/5 · this weekBlueT330VP',
    'Capture pointsLeaders · 3/5 · this weekNew week · counted from the first objective taken',
    'Most activeLeaders · 4/5 · this weekRedT31,500kills + deaths',
    'K/DBest K/DLeaders · 5/5 · this weekRedT3K/D2.00',
  ]);
  const tone = (kills) => {
    const some = leadersOf(drawn(fresh()), { kills: { red: kills, blue: 1, green: 1 }, deaths: { red: 1000, blue: 1000, green: 1000 } });
    return p.call('hlKdBig', [...some].find((x) => x.kd)).querySelector('.hl-num').className;
  };
  assert.equal(tone(999), 'hl-num', 'a K/D written 1.00');
  assert.equal(tone(900), 'hl-num kd-bad', 'control');
  // The API stopped: half an hour on, the same body says the same, the week's, never "now" nor an hour.
  p.clock.now += 30 * MIN;
  assert.equal(p.call('hlLeadersSaid', p.call('hlLeaders')), said);
  for (const s of [...list].map((x, k) => p.call('hlLeaderSlide', x, k, list.length).textContent)) assert.doesNotMatch(s, /\bnow\b|data from/);
  // With the copy's count: the capture points, saying what is summed.
  const counted = leadersOf(p, {}, { points: { red: 0, blue: 1200, green: 5 }, flips: { red: 0, blue: 9, green: 1 }, maps: {} });
  const captures = [...counted].findIndex((x) => x.short === 'Captures');
  assert.match(p.call('hlLeadersSaid', counted), / Capture points, this week: Blue, 1,200 points from captures, scaled by tier, NA · T3\. /);
  assert.equal(p.call('hlLeaderSlide', counted[captures], captures, counted.length).textContent,
    'Capture pointsLeaders · 3/5 · this weekBlueT31,200points from captures, scaled by tier');
});

test('hlHeld: the pause, reduced motion unless Play was pressed, the pointer, the keyboard\'s focus, a hidden tab and a list of one each hold the turning', () => {
  const p = fresh();
  p.run('hlRot.list = [{}, {}]');
  assert.equal(p.call('hlHeld'), false, 'as the page loads');
  const held = (code) => { p.run(`hlRot.paused = null; hlRot.hover = false; hlRot.focus = false; hlReducedMq.matches = false; ${code}`); return p.call('hlHeld'); };
  assert.equal(held(''), false);
  assert.equal(held('hlRot.list = [{}]'), true, 'one metric: nothing to turn to');
  p.run('hlRot.list = [{}, {}]');
  assert.equal(held('hlRot.paused = true'), true);
  assert.equal(held('hlReducedMq.matches = true'), true);
  assert.equal(held('hlReducedMq.matches = true; hlRot.paused = false'), false, 'Play pressed turns it with reduced motion too');
  assert.equal(held('hlRot.hover = true'), true);
  assert.equal(held('hlRot.focus = true'), true);
  p.run('var __doc = document; document = { visibilityState: \'hidden\' }');
  assert.equal(held(''), true);
  p.run('document.visibilityState = \'visible\'');
  assert.equal(held(''), false);
  p.run('document = __doc');
});

test('hlTurnTick: the fill moves by the time between frames, never more than 100 ms of it, and turns at 5 s', () => {
  const p = fresh();
  p.run('var emberField = { nextFrame() {} }');
  const slide = (short) => ({ short, label: short, r: { color: 'red' }, val: () => 1, big: () => '1' });
  p.ctx.__list = [slide('a'), slide('b')];
  p.run('hlRot.list = __list; hlRot.idx = 0; hlRot.ms = 0; hlRot.last = 1000; hlRot.paused = null; hlRot.hover = false; hlRot.focus = false');
  const tick = (now) => { p.call('hlTurnTick', now); return clone(p.run('[hlRot.idx, hlRot.ms, hlRot.last]')); };
  assert.deepEqual([...tick(1016)], [0, 16, 1016]);
  assert.deepEqual([...tick(61016)], [0, 116, 61016], 'a minute between two frames (a laptop waking) moves it 100 ms');
  assert.deepEqual([...tick(61000)], [0, 116, 61000], 'a frame before the last moves nothing');
  p.run('hlRot.ms = 4950');
  assert.deepEqual([...tick(61100)].slice(0, 2), [1, 0], 'past 5 s: the next metric, from 0');
  // Held, no time counts.
  p.run('hlRot.ms = 200; hlRot.last = 1000; hlRot.hover = true');
  assert.deepEqual([...tick(1050)].slice(0, 2), [1, 200]);
});

test('hlLeadersBox: a repaint carries on from the same metric and the same instant of its 5 s; a metric gone starts the first from 0', () => {
  const p = fresh();
  const list = leadersOf(p);
  p.run('hlRot.key = \'Active\'; hlRot.ms = 3000; hlRot.idx = 3');
  p.run('var emberField = { nextFrame() {} }');
  p.call('hlLeadersBox', list);
  assert.deepEqual(clone(p.run('[hlRot.idx, hlRot.ms, hlRot.key]')), [3, 3000, 'Active']);
  // Mounted: the box laid out as the state says, the 5 s not started again.
  p.call('hlRotArrive');
  assert.deepEqual(clone(p.run('[hlRot.idx, hlRot.ms, hlRot.key]')), [3, 3000, 'Active'], 'the mounted box goes on from the same instant');
  // A list with one metric fewer before it: the same metric, at its new place, the time kept.
  p.call('hlLeadersBox', list.filter((x) => x.short !== 'VP'));
  assert.deepEqual(clone(p.run('[hlRot.idx, hlRot.ms, hlRot.key]')), [2, 3000, 'Active']);
  p.call('hlLeadersBox', list.filter((x) => x.short !== 'Active'));
  assert.deepEqual(clone(p.run('[hlRot.idx, hlRot.ms, hlRot.key]')), [0, 0, 'Kills']);
});

test('the Closest match\'s tile: the pair it names, their VP in two rows, the gap, and a side with no team named by its colour', () => {
  const p = drawn(fresh());
  const list = naTiers();
  const set = (m, [blue, green, red]) => { m.victory_points = { blue, green, red }; m.scores = { blue: 3, green: 2, red: 1 }; };
  set(list[0], [116, 79, 70]);
  set(list[1], [113, 87, 85]);
  set(list[2], [113, 97, 71]);
  set(list[3], [110, 92, 79]);
  list[1].all_worlds = { red: null, blue: null, green: null };
  keep(p, list);
  const t = p.call('hlClosestTile', p.call('hlClosest'));
  assert.match(t.getAttribute('aria-label'), /^Closest match, NA · T2: Green, Green, 87 VP; Red, Red, 85 VP; 2 apart this week\. /);
  assert.equal(t.querySelector('.hl-big').textContent, '2VP apart');
  assert.deepEqual(clone(t.querySelectorAll('.hl-vprow').map((r) => [r.querySelector('.hl-cut-nm').textContent, r.querySelector('.hl-vp').textContent])),
    [['Green', '87 VP'], ['Red', '85 VP']]);
  // The skirmish bar: each segment's width is the split rule's for its own team, each score under its own team's end.
  const c = p.call('hlClosest');
  c.sk = { left: 5, vp: null, sc: { [c.a.color]: 5055, [c.b.color]: 5030 } };
  c.lead = null;
  const bar = p.call('hlSkBar', c);
  const shareA = p.call('hlSplitShare', 5055, 5030);
  assert.deepEqual(clone(bar.querySelectorAll('.hl-seg').map((x) => Number(x.style.flexGrow))), [shareA, 1 - shareA]);
  assert.deepEqual(clone(bar.querySelectorAll('.hl-under-n').map((x) => [x.className, x.textContent])),
    [[`hl-under-n side-${c.a.color}`, '5,055'], [`hl-under-n side-${c.b.color}`, '5,030']]);
});

test('the Closest match while nobody has scored: no VP at the bar\'s ends, their line kept, nothing "if it ended now"', () => {
  const p = drawn(fresh());
  const list = naTiers();
  const score = (red, blue = 0, green = 0) => {
    for (const m of list) m.skirmishes[m.skirmishes.length - 1].scores = { red, blue, green };
    keep(p, list);
    const c = p.call('hlClosest');
    return { c, t: p.call('hlClosestTile', c) };
  };
  const ends = (t) => t.querySelectorAll('.hl-gain').map((x) => x.textContent);
  const zero = score(0);
  assert.equal(zero.c.next, undefined);
  assert.deepEqual(clone(ends(zero.t)), ['\u00a0', '\u00a0'], 'a blank in each end');
  assert.doesNotMatch(zero.t.getAttribute('aria-label'), /If this skirmish ended now/);
  assert.match(zero.t.querySelector('.hl-sk-line').textContent, / (leads the week|ahead this week) · /);
  assert.deepEqual(clone(zero.t.querySelectorAll('.hl-under-n').map((x) => x.textContent)), ['0', '0']);
  const one = score(1);
  assert.ok(ends(one.t).every((x) => /^\+\d+ VP$/.test(x)), 'one team scored: the points are back');
  assert.match(one.t.getAttribute('aria-label'), /If this skirmish ended now/);
  const level = score(1, 1, 1);
  const first = p.call('hlSkirmishVp', level.c.m, level.c.m.skirmishes.at(-1), { red: 1, blue: 0, green: 0 }).red;
  assert.deepEqual(clone(ends(level.t)), [`+${first} VP`, `+${first} VP`], 'level with points: the 1st place\'s to both');
  // A table that does not hold shows no points when someone scores, so it keeps no line for them.
  for (const m of list) m.victory_points.red += 1;
  assert.deepEqual(clone(ends(score(0).t)), []);
});

test('the Leaders: a VP tie with one of the tied yet to see a point in its skirmish is not broken', () => {
  const p = fresh();
  // Each match gave Red the first place's 43 VP in skirmish 1.
  const match = (id, now) => ({ ...clone(openMatch), id, start_time: '2026-09-26T02:00:00Z', victory_points: { red: 43, blue: 32, green: 21 },
    skirmishes: [{ id: 1, scores: { red: 100, blue: 50, green: 10 } }, { id: 2, scores: now }] });
  const vp = (now) => {
    p.run('newestMatches.clear()');
    p.call('keepNewestMatch', match('1-1', now));
    p.call('keepNewestMatch', match('1-2', { red: 1, blue: 5, green: 3 }));
    return [...p.call('hlLeaders')].find((x) => x.short === 'VP');
  };
  assert.equal(vp({ red: 5, blue: 3, green: 1 }).r.m.id, '1-1');
  assert.equal(vp({ red: 0, blue: 0, green: 0 }), undefined);
});

test('the Closest match\'s bar splits at ten times the distance from the middle, held 45 % off it', () => {
  const p = fresh();
  const share = (a, b) => p.call('hlSplitShare', a, b);
  assert.equal(share(0, 0), 0.5, 'no points yet: the middle');
  assert.equal(share(7, 7), 0.5, 'level: the middle');
  assert.ok(Math.abs(share(5055, 5030) - 0.51239) < 1e-4, 'ten times the distance');
  assert.ok(Math.abs(share(5030, 5055) - 0.48761) < 1e-4, 'and mirrored for the other team');
  assert.ok(Math.abs(share(52, 48) - 0.7) < 1e-12, '52 % is 20 points of the bar off the middle');
  assert.ok(Math.abs(share(545, 455) - 0.95) < 1e-12, 'the cap is reached at a 54.5 % share');
  assert.ok(Math.abs(share(54, 46) - 0.9) < 1e-12, 'and just under it the split still moves');
  assert.ok(Math.abs(share(100, 0) - 0.95) < 1e-12, 'held 45 % off the middle, one side');
  assert.ok(Math.abs(share(0, 100) - 0.05) < 1e-12, 'and the other');
});
