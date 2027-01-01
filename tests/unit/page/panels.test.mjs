// The page's rules in js/panels.js, fed bodies from the e2e recording.
import test from 'node:test';
import assert from 'node:assert/strict';
import { matches, MIN, clone, fresh, naTiers, teamsOf, bodyAt, stubDom } from './harness.mjs';

test('standingsBoard: a tier remembered and left out of the list comes back as its line-up (js/panels.js)', () => {
  const p = fresh();
  const [a, b, c, d] = naTiers();
  p.call('weekStoreOffer', bodyAt(d, p.clock.now - 10 * MIN));
  const board = p.call('standingsBoard', [a, b, c]);
  assert.deepEqual(clone(board.map((m) => m.id)), ['1-1', '1-2', '1-3', '1-4']);
  assert.equal(board[3].lineupOnly, true, 'the fourth is the remembered line-up, not a waiting card');
  assert.equal(board[3].waitingId, undefined);
  assert.deepEqual(teamsOf(p, board[3]), teamsOf(p, d));
});

// What the standings cards print as a tie or a lead (js/panels.js).
const withFigures = (field, figures) => ({ ...clone(matches[0]), [field]: figures });

test('getStatLeaders: a side with no deaths has no K/D and cannot lead it (js/panels.js)', () => {
  const p = fresh();
  p.ctx.__m = {
    ...withFigures('kills', { red: 100, blue: 50, green: 30 }),
    deaths: { red: 0, blue: 25, green: 30 },
  };
  assert.equal(p.run('getStatLeaders(__m)').kd, 'blue', 'the dash is not a ratio: 2.00 leads over 1.00');
  p.ctx.__m.deaths = { red: 0, blue: 0, green: 0 };
  assert.equal(p.run('getStatLeaders(__m)').kd, null, 'nobody has a ratio, nobody leads');
});

test('skirmishPctText: one decimal, truncated, so a point short of the leader never reads 100.0% (js/panels.js)', () => {
  const p = fresh();
  const pct = (scores) => scores.map((s) => p.call('skirmishPctText', s, Math.max(...scores)));
  assert.deepEqual(pct([1789, 1788, 1000]), ['100.0%', '99.9%', '55.8%'], 'a point short of the leader');
  assert.deepEqual(pct([2000, 1999, 1000]), ['100.0%', '99.9%', '50.0%'], 'a point short, past the half tenth');
  assert.deepEqual(pct([500, 500, 250]), ['100.0%', '100.0%', '50.0%'], 'an exact tie');
  assert.deepEqual(pct([100, 29, 1]), ['100.0%', '29.0%', '1.0%'], 'a tenth the float product would drop');
  assert.deepEqual(pct([0, 0, 0]), ['0.0%', '0.0%', '0.0%'], 'no score at all');
});

// The VP at the end of each bar of the tier (js/panels.js, skirmishGains).
test('skirmishGains: the VP each place takes, the place with the table wrong, nothing before it loads (js/panels.js)', () => {
  const p = fresh();
  const gains = (m, red, blue, green) => {
    p.ctx.__m = m;
    p.ctx.__sc = { red, blue, green };
    return clone(p.run('skirmishGains(__m, __sc)'));
  };
  const m = matches[0];
  assert.equal(m.id, '1-1');
  assert.deepEqual(gains(m, 3, 2, 1), { red: '+23 VP', blue: '+18 VP', green: '+14 VP' }, 'the table holds: 23, 18, 14 at this hour');
  assert.deepEqual(gains(m, 1, 3, 2), { red: '+14 VP', blue: '+23 VP', green: '+18 VP' }, 'by the skirmish\'s order, not the colours\'');
  assert.deepEqual(gains(m, 3, 3, 1), { red: '+23 VP', blue: '+23 VP', green: '+14 VP' }, 'teams tied take the higher place\'s VP');
  const off = clone(m);
  off.victory_points.red += 1;
  assert.deepEqual(gains(off, 3, 2, 1), { red: '1st', blue: '2nd', green: '3rd' }, 'the table does not hold: the place');
  assert.deepEqual(gains(off, 1, 3, 3), { red: '3rd', blue: '1st', green: '1st' }, 'tied, the higher place');
  const nothing = { red: '', blue: '', green: '' };
  assert.deepEqual(gains(m, 0, 0, 0), nothing, 'nobody has scored: no place to pay yet');
  assert.deepEqual(gains(off, 0, 0, 0), nothing, 'nobody has scored, the table wrong: no place to name');
  assert.deepEqual(gains(m, 0, 0, 1), { red: '+18 VP', blue: '+18 VP', green: '+23 VP' }, 'one team has scored: every place is paid');
  assert.deepEqual(gains(m, 5, 5, 5), { red: '+23 VP', blue: '+23 VP', green: '+23 VP' }, 'a three-way tie with points is a tie');
  p.run('hlVpHolds = undefined');
  assert.deepEqual(gains(m, 3, 2, 1), nothing, 'js/highlights.js not loaded yet: the box waits empty');
});

test('buildSkirmishBar: the bar is the score\'s share of the leader\'s, and a sliver with nothing scored (js/panels.js)', () => {
  const p = fresh();
  stubDom(p);
  const width = (score, leader) => p.call('buildSkirmishBar', 'red', score, leader, null).querySelector('.skirmish-bar-fill').style.width;
  assert.deepEqual([width(200, 200), width(50, 200), width(0, 0)], ['100%', '25%', '4%']);
});
