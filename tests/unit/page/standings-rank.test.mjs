// The standings rules of js/panels.js, with cases written by hand: who is 1st,
// 2nd and 3rd, the arrow for the next reset, and the two number formats.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { loadPage, fresh, stubDom, stubEl } from './harness.mjs';

const page = loadPage(0);
const call = (name, ...args) => {
  page.ctx.__args = args;
  return page.run(`${name}(...__args)`);
};
const plain = (x) => JSON.parse(JSON.stringify(x));
const rank = (vp, scores) => plain(call('rankMatchByVictoryPoints', { victory_points: vp, scores }));

test('rank: more victory points ranks higher', () => {
  assert.deepEqual(rank({ red: 10, blue: 30, green: 20 }, { red: 9, blue: 1, green: 5 }), { blue: 1, green: 2, red: 3 });
});

test('rank: a tie on victory points goes to the higher war score', () => {
  assert.deepEqual(rank({ red: 20, blue: 20, green: 10 }, { red: 100, blue: 200, green: 900 }), { blue: 1, red: 2, green: 3 });
});

test('rank: a tie on both goes to the first of red, blue, green', () => {
  assert.deepEqual(rank({ red: 5, blue: 5, green: 5 }, { red: 7, blue: 7, green: 7 }), { red: 1, blue: 2, green: 3 });
  assert.deepEqual(rank({ red: 5, blue: 9, green: 9 }, { red: 7, blue: 7, green: 7 }), { blue: 1, green: 2, red: 3 });
});

test('rank: missing fields count as zero', () => {
  assert.deepEqual(plain(call('rankMatchByVictoryPoints', {})), { red: 1, blue: 2, green: 3 });
  assert.deepEqual(rank({ green: 1 }, undefined), { green: 1, red: 2, blue: 3 });
});

test('movement: 1st moves up, except in tier 1', () => {
  assert.equal(call('getRelinkMovement', 1, 3, 5).dir, 'up');
  assert.equal(call('getRelinkMovement', 1, '3', 5).dir, 'up');
  assert.equal(call('getRelinkMovement', 1, 1, 5).dir, 'stay');
  assert.equal(call('getRelinkMovement', 1, 1, null).dir, 'stay');
});

test('movement: 2nd stays, wherever the tier is', () => {
  for (const [tier, max] of [[1, 5], [3, 5], [5, 5], [3, null]]) {
    assert.equal(call('getRelinkMovement', 2, tier, max).dir, 'stay');
  }
});

test('movement: 3rd moves down, except in the last tier; unknown last tier gives no mark', () => {
  assert.equal(call('getRelinkMovement', 3, 3, 5).dir, 'down');
  assert.equal(call('getRelinkMovement', 3, 5, 5).dir, 'stay');
  assert.equal(call('getRelinkMovement', 3, '5', 5).dir, 'stay');
  const unknown = plain(call('getRelinkMovement', 3, 5, null));
  assert.deepEqual(unknown, { dir: 'unknown', label: '' });
  assert.equal(call('getRelinkMovement', 3, 5, undefined).dir, 'unknown');
});

test('movement: labels', () => {
  assert.equal(call('getRelinkMovement', 1, 2, 5).label, 'Moves up next reset');
  assert.equal(call('getRelinkMovement', 1, 1, 5).label, 'Already the top tier');
  assert.equal(call('getRelinkMovement', 2, 2, 5).label, 'Stays in this tier next reset');
  assert.equal(call('getRelinkMovement', 3, 2, 5).label, 'Moves down next reset');
  assert.equal(call('getRelinkMovement', 3, 5, 5).label, 'Already the bottom tier');
});

test('formatKd: two decimals, a dash with no deaths', () => {
  assert.equal(call('formatKd', 10, 4), '2.50');
  assert.equal(call('formatKd', 1, 3), '0.33');
  assert.equal(call('formatKd', 0, 5), '0.00');
  assert.equal(call('formatKd', 7, 0), '–');
  assert.equal(call('formatKd', 0, 0), '–');
});

test('kdTone: the colour of the K/D as written, so a 1.00 has none', () => {
  for (const [kills, deaths, written, tone] of [
    [497, 500, '0.99', 'bad'],
    [199, 200, '0.99', 'bad'], // 0.995, which toFixed writes down
    [999, 1000, '1.00', null],
    [1000, 1000, '1.00', null],
    [251, 250, '1.00', null],
    [201, 200, '1.00', null], // 1.005, which toFixed writes down
    [503, 500, '1.01', 'good'],
    [7, 0, '–', null],
    [0, 0, '–', null],
  ]) {
    assert.equal(call('formatKd', kills, deaths), written, `${kills}/${deaths}`);
    assert.equal(call('kdTone', kills, deaths), tone, `${kills}/${deaths}`);
  }
});

test('a side\'s K/D written 1.00 has no colour, on the card as built and after a repaint takes the old one off', () => {
  const p = fresh();
  stubDom(p);
  p.run('appendStatKey = () => {}');
  const built = (kills, deaths) => p.call('buildStandingStats', { id: '1-1' }, 'red',
    { kills, deaths, kd: p.call('formatKd', kills, deaths), skirmish: null, serverName: 'Server', leaders: {} })
    .querySelectorAll('.stat-value')[2].className;
  assert.equal(built(999, 1000), 'stat-value');
  assert.equal(built(1001, 999), 'stat-value', '1.00 above one');
  assert.equal(built(900, 1000), 'stat-value kd-bad', 'control');

  const values = ['Captures', 'Activity', 'K/D'].map((text) => Object.assign(stubEl('span'), { textContent: text }));
  const vp = stubEl('span');
  const side = { querySelector: (sel) => (sel === '.standing-vp' ? vp : stubEl('span')), querySelectorAll: () => values };
  vp.appendChild(Object.assign(stubEl('span'), { className: 'stat-value' }));
  const painted = (kills, deaths) => {
    p.call('patchStandingSide', { id: '1-1', kills: { red: kills }, deaths: { red: deaths } }, 'red', side, { red: 1 }, {}, null, false);
    return values[2].className;
  };
  assert.equal(painted(1200, 1000), 'kd-good', 'control');
  assert.equal(painted(1001, 1000), '');
  assert.equal(painted(800, 1000), 'kd-bad', 'control');
  assert.equal(painted(999, 1000), '');
});

test('no number is written in the browser\'s own language: 26,978 beside a K/D of 1.30, never 26.978', () => {
  assert.equal(call('withCommas', 26978), '26,978');
  const js = new URL('../../../site/js/', import.meta.url);
  const own = readdirSync(js).filter((name) => /\.toLocaleString\(\s*\)|NumberFormat\(\s*\)/.test(readFileSync(new URL(name, js), 'utf8')));
  assert.deepEqual(own, [], 'withCommas (js/panels.js) writes them');
});

test('formatCompact: thousands as k from 1,000, the plain number below', () => {
  assert.equal(call('formatCompact', 0), '0');
  assert.equal(call('formatCompact', 999), '999');
  assert.equal(call('formatCompact', 1000), '1.0k');
  assert.equal(call('formatCompact', 11434), '11.4k');
  assert.equal(call('formatCompact', 1234567), '1234.6k');
});
