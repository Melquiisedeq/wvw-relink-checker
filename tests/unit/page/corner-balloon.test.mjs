// The map's right corner and its balloon (js/maps.js buildMapCorners) over the body on show: ours (a copy read,
// latestBodyAt) or the game's, and what the live region says as the data turns old and back; and the left
// corner's second line through a silence of the kills while the score keeps rising. Read back on the harness's
// stand-in DOM (cornerPage, paintCorners); the browser keeps the copy on the map and the list (freshness-time.spec.mjs).
import test from 'node:test';
import assert from 'node:assert/strict';
import { MIN, clone, cornerPage, paintCorners } from './harness.mjs';

const ID = '1-1';
// The body on show came from our copy; the game last answered this page `answered` ms back.
const fromCopy = (c, { answered }) => {
  c.p.run(`latestBodyAt.set(newestMatches.get('${ID}').match, ${c.now})`);
  c.p.run(`gameAnsweredAt.set('${ID}', ${c.now - answered})`);
};

test('the balloon on our copy says it was read by our server and when the game last answered; on the game\'s own body, the plain line (js/maps.js)', () => {
  const c = cornerPage({ rose: 2 * MIN });
  fromCopy(c, { answered: 10 * MIN });
  const first = paintCorners(c);
  assert.equal(first.rightTip, `Score last changed at ${c.hh(2 * MIN)}, read by our server. The game last answered this page 10 min ago.`);
  // The game answered just now with a body behind the copy's: the copy's body stands, and so does its wording.
  c.p.run(`gameAnsweredAt.set('${ID}', ${c.now - 4000})`);
  assert.equal(paintCorners(c, first.wrap, first.corners).rightTip, `Score last changed at ${c.hh(2 * MIN)}, read by our server. The game last answered this page 4 s ago.`);
  // The game's own body, ahead of the copy's, on show: its answer is the game's last.
  const along = clone(c.m);
  along.scores.red += 5000;
  c.p.call('keepNewestMatch', along);
  c.m = along;
  assert.equal(paintCorners(c, first.wrap, first.corners).rightTip,
    `Score last changed at ${c.hh(0)}. This page checks the game every 30 s; last answer 0 s ago. The game's data runs about 40 s behind play.`);
});

test('the balloon on an old copy says how old, in the same sentence (js/maps.js)', () => {
  const c = cornerPage({ rose: 20 * MIN });
  fromCopy(c, { answered: 20 * MIN });
  const r = paintCorners(c);
  assert.equal(r.right, `\u26a0 data from ${c.hh(20 * MIN)}`);
  assert.equal(r.rightTip, `Score last changed at ${c.hh(20 * MIN)}, 20 min ago, read by our server. The game last answered this page 20 min ago.`);
});

test('the live region: a map opened on old data says nothing; turning current says so, turning old again says how long (js/maps.js)', () => {
  const c = cornerPage({ rose: 20 * MIN });
  const first = paintCorners(c);
  assert.equal(first.stale, true);
  assert.equal(first.live, '', 'the opening on old data says nothing');
  const up = clone(c.m);
  up.scores.red += 1;
  c.p.call('keepNewestMatch', up);
  c.m = up;
  const back = paintCorners(c, first.wrap, first.corners);
  assert.equal(back.stale, false);
  assert.equal(back.live, 'New map data again');
  c.p.clock.now += 7 * MIN;
  const old = paintCorners(c, first.wrap, first.corners);
  assert.equal(old.live, 'No new map data for 7 min');
});

// The kills rising 12 a minute for 20 min, then silent `silent` min, the score still rising: the left corner's line 2.
const silence = (silent) => {
  const rows = [];
  for (let k = 20; k >= 0; k--) rows.push([(silent + k) * MIN, (20 - k) * 12]);
  const c = cornerPage({ rose: 0, rows });
  return { c, read: paintCorners(c).read };
};

test('the left corner through a silence of the kills, the score rising: "data up to" to 9 min, "no new kills since" after, warned once 15 kills at the pace are missing (js/maps.js)', () => {
  for (const silent of [6, 8.9]) {
    const { c, read } = silence(silent);
    assert.equal(read.line2, `data up to ${c.hh(silent * MIN)}`, `${silent} min`);
    assert.equal(read.dim, false, `${silent} min`);
  }
  for (const silent of [9.1, 10]) {
    const { c, read } = silence(silent);
    assert.equal(read.line2, `no new kills since ${c.hh(silent * MIN)}`, `${silent} min`);
    assert.equal(read.dim, false, `${silent} min`);
  }
  // 9 min, then 15 kills at 12 a minute: 10.25 min.
  for (const silent of [10.5, 15]) {
    const { c, read } = silence(silent);
    assert.equal(read.line2, `\u26a0\u00a0data up to ${c.hh(silent * MIN)}`, `${silent} min`);
    assert.equal(read.dim, true, `${silent} min`);
  }
});
