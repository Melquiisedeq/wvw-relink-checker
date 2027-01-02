// The sums and the sentences of a tier's Matchup (js/matchup.js). The window around it is the VP race's (openReadLate, js/panels.js).
import test from 'node:test';
import assert from 'node:assert/strict';
import { matches, clone, fresh } from './harness.mjs';
import { WAR_VP } from '../../e2e/support/gw2.mjs';

const H = 3600000;
const COLORS = ['red', 'blue', 'green'];
const plain = (x) => JSON.parse(JSON.stringify(x));
// A whole week of a real tier: the points of red, blue and green in each skirmish.
const WEEK = `
12378,6775,9930 10631,4899,4923 6837,5207,3197 2231,5434,4842 2203,6729,3445 4226,5368,5431
9078,3700,10495 7394,5351,5599 6623,7273,8141 8535,8182,6097 10629,6640,7936 11058,5816,11673
13322,6450,11986 10326,8620,7235 6273,6846,3609 5352,7501,5600 2058,7305,3557 6033,4725,5505
8106,7220,7197 8763,5518,5729 6593,6205,5637 9999,5856,6841 12623,9235,9110 13255,7213,9713
14560,8844,10783 6550,5274,7476 2999,7943,5964 1435,8076,3496 4678,7426,2840 5662,3962,4981
7844,3878,6456 6017,5754,4891 4111,4780,7303 7581,5205,4626 11565,5602,6004 10846,7166,9822
10272,7660,13222 9949,7078,8513 5973,5628,6852 4022,5891,5881 3619,6232,4436 5193,4889,5348
7026,4598,8563 6800,5118,4150 5682,5935,8277 6741,7165,5884 8848,5841,5916 9443,7835,11094
10296,9801,10526 10624,5839,5773 4661,3988,3865 2717,5879,5757 2547,8697,3704 4900,6620,4000
7181,7405,8076 5640,5169,7882 5865,5625,4962 7653,7009,5961 8991,5694,7637 8978,7237,13075
13175,8360,16236 11467,4830,9762 4849,5207,7923 3824,7256,5974 5354,6022,5978 5393,3891,6799
5908,5427,6673 6742,5088,4780 7381,7122,7695 8470,4953,7989 6812,5247,6913 9683,6904,7078
9765,5705,10822 9014,6355,6781 5715,5424,6750 5037,6828,5408 2155,6818,7173 4419,6306,4572
4922,5331,7788 7840,6589,4847 4835,9337,6931 6529,6338,4784 7504,5296,8246 10510,7463,8355`;
const real = WEEK.trim().split(/\s+/).map((s) => s.split(',').map(Number));

// A live match of tier 1 whose finished skirmishes are `rows`, and one more being played that red leads by far.
function live(rows, { region = 1, start = '2026-12-26T02:00:00Z' } = {}) {
  const victory_points = { red: 0, blue: 0, green: 0 };
  const scored = (row) => Object.fromEntries(COLORS.map((c, i) => [c, row[i]]));
  rows.forEach((row, i) => {
    const pays = WAR_VP[region][(Date.parse(start) / H / 2 + i) % 12];
    row.forEach((n, k) => { victory_points[COLORS[k]] += pays[row.filter((o) => o > n).length]; });
  });
  const skirmishes = [...rows, [90000, 1, 1]].map((row, i) => ({ id: i + 1, scores: scored(row) }));
  const end_time = new Date(Date.parse(start) + 180 * H).toISOString();
  return { ...clone(matches.find((m) => m.id === '1-1')), id: `${region}-1`, start_time: start, end_time, skirmishes, victory_points };
}
function pageAt(m) {
  const p = fresh();
  p.clock.now = Date.parse(m.start_time) + (m.skirmishes.length * 2 - 1) * H;
  return p;
}
const of = (m) => plain(pageAt(m).call('matchupOf', m));
const says = (m, i) => { const p = pageAt(m); return plain(p.call('matchupSays', p.call('matchupOf', m), i)).map((s) => `${s.good ? '+' : '-'} ${s.text}`.replaceAll('\u00a0', ' ')); };
const times = (n, ...rows) => Array.from({ length: n }, (_, i) => rows[i % rows.length]);

// What `read` answers with the reader's clock in `zone`.
function inZone(zone, read) {
  const was = process.env.TZ;
  process.env.TZ = zone;
  try { return read(); } finally { if (was === undefined) delete process.env.TZ; else process.env.TZ = was; }
}

test('a real week: the share of the VP by part of the day, the close skirmishes, the points and the sentences', () => {
  const week = live(real);
  const got = of(week);
  assert.equal(got.played, 84, 'the one being played is not in');
  assert.deepEqual(got.blocks.map((b) => b.won), [[79, 3, 67], [22, 76, 50], [65, 26, 55], [73, 27, 46]]);
  assert.deepEqual(got.blocks.map((b) => b.pays), ['31\u201343', '19\u201323', '19\u201323', '23\u201331']);
  assert.deepEqual(got.total, [66, 24, 57]);
  assert.deepEqual(got.close, { all: 24, teams: [{ won: 9, of: 18 }, { won: 5, of: 14 }, { won: 10, of: 16 }] });
  const sorted = real.map((row) => row[0]).sort((a, b) => a - b);
  assert.deepEqual(got.spread[0], { worst: sorted[0], typical: (sorted[41] + sorted[42]) / 2, best: sorted[83] });
  assert.deepEqual(inZone('America/Sao_Paulo', () => [0, 1, 2].map((i) => says(week, i))), [
    ['+ Best 9 PM\u20133 AM: 79% VP won', '- Weakest 3 AM\u20139 AM: 22% VP won'],
    ['+ Best 3 AM\u20139 AM: 76% VP won', '- Weakest 9 PM\u20133 AM: 3% VP won'],
    ['+ Wins close skirmishes: 10 of 16', '+ No weak hours: 46% or more all day'],
  ]);
});

test('Europe pays by its own table, and a tie takes the highest place: both win it', () => {
  const got = of(live(times(12, [300, 300, 100]), { region: 2, start: '2026-12-25T18:00:00Z' }));
  assert.deepEqual(got.blocks.map((b) => [b.pays, ...b.won]), [['31\u201351', 100, 100, 0], ['15', 100, 100, 0], ['15\u201322', 100, 100, 0], ['22\u201331', 100, 100, 0]]);
  assert.deepEqual(got.close, { all: 12, teams: [{ won: 12, of: 12 }, { won: 12, of: 12 }, { won: 0, of: 0 }] });
});

test('close is 10% or less behind the first, and one without a point is not', () => {
  const close = (row) => of(live(times(12, row))).close.all;
  assert.deepEqual([[1000, 900, 1], [1000, 899, 1], [0, 0, 0]].map(close), [12, 0, 0]);
});

test('the first day has no number, nor a week whose VP do not add up', () => {
  assert.deepEqual(of(live(real.slice(0, 11))), { early: true });
  assert.equal(of(live(real.slice(0, 12))).played, 12);
  const off = live(real);
  off.victory_points.red++;
  assert.equal(of(off), null);
});

test('few close skirmishes say nothing; a team with one sentence gets that one', () => {
  const swept = (n) => live([...times(n, [1000, 990, 100]), ...times(24 - n, [1000, 500, 100])]);
  assert.ok(!says(swept(7), 0).join().includes('close'));
  assert.deepEqual(says(swept(8), 1), ['+ No weak hours: 46% or more all day', '- Loses close skirmishes: won 0 of 8']);
  assert.match(says(live(times(12, [1000, 500, 100])), 2).join(), /^- Weakest [^,]+: 0% VP won$/, 'one is enough');
});

test('a best part of the day starts at 60%, a weak one at 40%, close skirmishes speak from 60% and up to 40% won', () => {
  const kinds = (won, close) => plain(fresh().call('matchupSays', {
    blocks: [{ from: 'a', to: 'b', won: [won, 0, 0] }, { from: 'c', to: 'd', won: [50, 50, 50] }], close: { teams: [close] },
  }, 0)).map((s) => s.text.split(/ [a\d]|:/)[0]);
  const few = { won: 0, of: 0 };
  assert.deepEqual([[60, few], [59, few]].map((at) => kinds(...at)), [['Best', 'No weak hours'], ['No weak hours']]);
  assert.deepEqual([[41, few], [40, few]].map((at) => kinds(...at)), [['No weak hours'], ['Weakest']]);
  const rate = (won) => kinds(50, { won, of: 100 });
  assert.deepEqual([60, 59, 41, 40].map(rate), [['Wins close skirmishes', 'No weak hours'], ['No weak hours'], ['No weak hours'], ['No weak hours', 'Loses close skirmishes']]);
});

test('the hours in the reader\'s zone, half hours too, and one offset when the clocks change inside the week', () => {
  const names = (zone, ...at) => inZone(zone, () => of(live(...at)).blocks.map((b) => `${b.from} ${b.to}`.replaceAll('\u00a0', ' ')));
  assert.deepEqual(names('America/Sao_Paulo', real), ['9 PM 3 AM', '3 AM 9 AM', '9 AM 3 PM', '3 PM 9 PM']);
  assert.deepEqual(names('Asia/Kolkata', real), ['5:30 AM 11:30 AM', '11:30 AM 5:30 PM', '5:30 PM 11:30 PM', '11:30 PM 5:30 AM']);
  // New York leaves summer time in the 17th skirmish of this week.
  const week = (n) => [real.slice(0, n), { start: '2026-10-31T00:00:00Z' }];
  assert.deepEqual(names('America/New_York', ...week(12)), ['8 PM 2 AM', '2 AM 8 AM', '8 AM 2 PM', '2 PM 8 PM']);
  assert.deepEqual(names('America/New_York', ...week(17)), ['7 PM 1 AM', '1 AM 7 AM', '7 AM 1 PM', '1 PM 7 PM']);
});
