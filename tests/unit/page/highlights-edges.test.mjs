// The highlights' choices at their edges (js/highlights.js), in Node: the skirmish's minutes left, the hour a paused
// fight says, the Closest match's ties and the Hottest fight's ties.
import test from 'node:test';
import assert from 'node:assert/strict';
import { matches, MIN, clone, fresh } from './harness.mjs';

const keep = (p, list) => {
  p.ctx.__list = list;
  p.run('newestMatches.clear(); for (const m of __list) newestMatches.set(m.id, { match: m, at: Date.now(), rose: true })');
};
const na = () => matches.filter((m) => m.id.startsWith('1-')).map(clone);
const iso = (t) => new Date(t).toISOString();
const hhmm = (t) => new Date(t).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });

// A running match whose last skirmish ends `ms` from the page's now.
function endingIn(p, ms) {
  const m = na()[0];
  const sk = m.skirmishes[m.skirmishes.length - 1];
  m.start_time = iso(p.clock.now + ms - 2 * 60 * MIN * sk.id);
  return m;
}

test('hlSkirmishNow: 120 min left is shown, a millisecond more is not; a part of a minute counts as a whole one', () => {
  const p = fresh();
  assert.equal(p.call('hlSkirmishNow', endingIn(p, 120 * MIN)).left, 120);
  assert.equal(p.call('hlSkirmishNow', endingIn(p, 120 * MIN + 1)), null);
  assert.equal(p.call('hlSkirmishNow', endingIn(p, 90 * 1000)).left, 2);
  assert.equal(p.call('hlSkirmishNow', endingIn(p, -5 * MIN)).left, 0);
});

test('hlSkirmishNow: the minutes left are by the server\'s clock, not the visitor\'s', () => {
  const p = fresh();
  const m = endingIn(p, 50 * MIN);
  p.set('ownClockLead', 10 * MIN);
  assert.equal(p.call('hlSkirmishNow', m).left, 60);
});

test('hlLeft: 1 min is still minutes, an hour is "1 h 0 min"', () => {
  const p = fresh();
  assert.equal(p.call('hlLeft', 1), '1 min left');
  assert.equal(p.call('hlLeft', 59), '59 min left');
  assert.equal(p.call('hlLeft', 60), '1 h 0 min left');
});

test('the Hottest fight\'s "game data paused" says the hour of the score\'s last rise, not of the reading', () => {
  const p = fresh();
  const m = matches[0];
  keep(p, [m]);
  const view = { clock: p.clock.now - 20 * MIN, silence: 20 * MIN, frozen: true, strange: false, alive: true };
  assert.equal(p.call('hlFightWhen', { m, calm: false, view }).text, `game data paused · ${hhmm(p.clock.now)}`);
});

test('the Closest match: level in VP, the one with the higher score is the first of the pair', () => {
  const p = fresh();
  const list = na();
  list[0].victory_points = { red: 50, blue: 100, green: 100 };
  list[0].scores = { red: 1, blue: 1, green: 9 };
  for (const m of list.slice(1)) m.victory_points = { red: 300, blue: 200, green: 100 };
  keep(p, list);
  const c = p.call('hlClosest');
  assert.equal(c.m.id, list[0].id);
  assert.equal(c.gap, 0);
  assert.deepEqual([c.a.color, c.b.color], ['green', 'blue']);
});

test('the Closest match: a week kept but over is the new week\'s line, not nothing', () => {
  const p = fresh();
  const list = na();
  for (const m of list) m.end_time = iso(p.clock.now - MIN);
  keep(p, list);
  assert.equal(p.call('hlClosest').fresh, true);
});

test('the Closest match: a skirmish level between the pair names no leader', () => {
  const p = fresh();
  const list = na();
  for (const m of list) m.skirmishes[m.skirmishes.length - 1].scores = { red: 5, blue: 5, green: 5 };
  keep(p, list);
  const c = p.call('hlClosest');
  assert.equal(c.lead, null);
  for (const m of list) m.skirmishes[m.skirmishes.length - 1].scores = { red: 9, blue: 5, green: 1 };
  keep(p, list);
  const d = p.call('hlClosest');
  assert.equal(d.lead.color, ['red', 'blue', 'green'].find((c) => c === d.a.color || c === d.b.color), 'the higher of the two scores');
});

// The Hottest fight over views handed out per match, as hotMapOf would.
function hot(views) {
  const p = fresh();
  const list = na();
  keep(p, list);
  p.ctx.__views = views(list);
  p.run('hotMapOf = (m) => __views[m.id]');
  return { p, list, got: p.call('hlHot') };
}

test('the Hottest fight: two lit maps with the same rate, the first match keeps it', () => {
  const { list, got } = hot((l) => Object.fromEntries(l.map((m) => [m.id, { hot: 'Center', rates: { per: new Map([['Center', 5]]) }, view: {} }])));
  assert.equal(got.m.id, list[0].id);
  assert.equal(got.calm, undefined);
});

test('the Hottest fight: with none lit, two maps with the same rate, the first one keeps it', () => {
  const { list, got } = hot((l) => Object.fromEntries(l.map((m) => [m.id, { hot: null, rates: { per: new Map([['RedHome', 3], ['BlueHome', 3]]) }, view: {} }])));
  assert.equal(got.calm, true);
  assert.equal(got.m.id, list[0].id);
  assert.equal(got.type, 'RedHome');
});

test('the Hottest fight: with no rate anywhere, the reason is the first match\'s', () => {
  const { got } = hot((l) => Object.fromEntries(l.map((m, i) => [m.id, { hot: null, rates: null, view: { which: i } }])));
  assert.equal(got.wait.which, 0);
});
