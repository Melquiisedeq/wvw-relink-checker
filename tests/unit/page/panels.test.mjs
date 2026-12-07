// The page's rules in js/panels.js, run in Node without a browser: the scripts load into a node:vm and the rules are fed
// bodies from the e2e recording, mutated by a fixed-seed PRNG where a test says so (page/harness.mjs).
import test from 'node:test';
import assert from 'node:assert/strict';
import { matches, MIN, clone, fresh, naTiers, teamsOf, bodyAt } from './harness.mjs';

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
const withFigures = (field, figures) => ({ ...JSON.parse(JSON.stringify(matches[0])), [field]: figures });

test('isTiedOnVp: tied is another side on the same VP, whatever the third has, and never on a score alone (js/panels.js)', () => {
  const p = fresh();
  const tied = (vp, color) => {
    p.ctx.__m = withFigures('victory_points', vp);
    return p.run(`isTiedOnVp(__m, '${color}')`);
  };
  const scores = (red, blue) => ({ red, blue, green: 0 });
  const two = { red: 30, blue: 30, green: 10 };
  assert.equal(tied(two, 'red'), true, 'two sides on 30: the first is tied');
  assert.equal(tied(two, 'blue'), true, 'and the second');
  assert.equal(tied(two, 'green'), false, 'the third, alone on 10, is not');
  const apart = { red: 50, blue: 0, green: 30 };
  assert.equal(tied(apart, 'red'), false, 'a side on 0 does not tie one on 50');
  assert.equal(tied(apart, 'green'), false);
  assert.equal(tied({ red: 0, blue: 0, green: 0 }, 'blue'), true, 'the new week: all on 0 are tied');
  p.ctx.__m = { ...withFigures('victory_points', two), scores: scores(900, 100) };
  assert.equal(p.run("isTiedOnVp(__m, 'red')"), true, 'the same VP with far apart scores is still a tie');
  p.ctx.__m = { ...withFigures('victory_points', apart), scores: scores(500, 500) };
  assert.equal(p.run("isTiedOnVp(__m, 'red')"), false, 'the same score on different VP is not a tie');
});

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

// The tier's close race (js/panels.js, skirmishFight): neighbours in the skirmish within 5 % of the larger score.
test('skirmishFight: the pair on top, the pair below, all three, none, and 5 % exactly is a race (js/panels.js)', () => {
  const p = fresh();
  const fight = (red, blue, green) => {
    const f = clone(p.call('skirmishFight', { red, blue, green }));
    return [f.fight, [...f.who].sort().join(' ')];
  };
  assert.deepEqual(fight(1000, 960, 500), ['top', 'blue red'], 'the 1st and 2nd 4 % apart');
  assert.deepEqual(fight(500, 1000, 960), ['top', 'blue green'], 'whatever the week\'s order of the colours');
  assert.deepEqual(fight(1000, 800, 788), ['low', 'blue green'], 'the 2nd and 3rd 1.5 % apart');
  assert.deepEqual(fight(960, 980, 1000), ['all', 'blue green red'], 'both pairs within');
  assert.deepEqual(fight(1000, 951, 905), ['all', 'blue green red'], 'both pairs within, the 1st and 3rd 9.5 % apart');
  assert.deepEqual(fight(1000, 700, 450), [null, ''], 'comfortable');
  assert.deepEqual(fight(1000, 950, 500), ['top', 'blue red'], '50 of 1000 is 5 % exactly: a race');
  assert.deepEqual(fight(1000, 949, 500), [null, ''], '51 of 1000 is not');
  assert.deepEqual(fight(1000, 1000, 500), ['top', 'blue red'], 'tied on top');
  assert.deepEqual(fight(1000, 500, 500), ['low', 'blue green'], 'tied below');
  assert.deepEqual(fight(0, 0, 0), [null, ''], 'no score yet is no race');
  assert.deepEqual(fight(100, 0, 0), [null, ''], 'nor two teams on 0');
});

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
  p.run('hlVpHolds = undefined');
  assert.deepEqual(gains(m, 3, 2, 1), { red: '', blue: '', green: '' }, 'js/highlights.js not loaded yet: the box waits empty');
});
