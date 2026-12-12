// What pointing at the map board previews (js/maps.js boardSpec, boardPreviewStep, focusBarTeam): the spec a name, a
// cell and a column header stand for, when the preview starts, ends and stays off after a click, and which team the
// map's bar follows. What the popover shows of it is tests/e2e/map-board-preview.spec.mjs.
import test from 'node:test';
import assert from 'node:assert/strict';
import { fresh } from './harness.mjs';

const plain = (x) => JSON.parse(JSON.stringify(x));
const step = (p, state, k) => plain(p.call('boardPreviewStep', state, k));
const bar = (p, pick, spot) => p.call('focusBarTeam', pick, spot);

test('the preview starts on an element, moves to the next, ends off the board, and stays when nothing moved', () => {
  const p = fresh();
  const none = { key: '', skip: '' };
  assert.deepEqual(step(p, none, 'red|'), { key: 'red|', skip: '', act: 'show' });
  assert.deepEqual(step(p, { key: 'red|', skip: '' }, 'red|'), { key: 'red|', skip: '', act: null }, 'the same element: nothing to repaint');
  assert.deepEqual(step(p, { key: 'red|', skip: '' }, 'red|Camp'), { key: 'red|Camp', skip: '', act: 'show' });
  assert.deepEqual(step(p, { key: 'red|', skip: '' }, ''), { key: '', skip: '', act: 'end' });
  assert.deepEqual(step(p, none, ''), { key: '', skip: '', act: null }, 'nothing previewed, nothing to end');
});

test('after a click the clicked element has no preview until the pointer leaves it', () => {
  const p = fresh();
  const clicked = { key: '', skip: 'red|' };
  assert.deepEqual(step(p, clicked, 'red|'), { key: '', skip: 'red|', act: null }, 'still on it: no preview');
  assert.deepEqual(step(p, clicked, 'red|Camp'), { key: 'red|Camp', skip: '', act: 'show' }, 'another element previews and forgets the click');
  assert.deepEqual(step(p, clicked, ''), { key: '', skip: '', act: null }, 'off the board forgets the click');
  assert.deepEqual(step(p, step(p, clicked, 'red|Camp'), 'red|'), { key: 'red|', skip: '', act: 'show' }, 'back on the clicked one after leaving it: previews');
});

test("the map's bar follows the previewed team when the preview asks for it, else the pick's", () => {
  const p = fresh();
  const pick = { color: 'blue', type: null };
  assert.equal(bar(p, pick, null), 'blue');
  assert.equal(bar(p, null, null), null);
  assert.equal(bar(p, pick, { spec: { color: 'red', type: 'Camp' }, bar: true }), 'red');
  assert.equal(bar(p, pick, { spec: { color: null, type: 'Tower' }, bar: true }), 'blue', 'a column previews no team: the bar stays on the pick');
  assert.equal(bar(p, null, { spec: { color: null, type: 'Tower' }, bar: true }), null, 'a column and no pick: no team');
  assert.equal(bar(p, pick, { spec: { color: 'red', type: null }, bar: false }), 'blue', 'a chip pointed at leaves the bar on the pick');
  assert.equal(bar(p, null, { spec: { ids: [1] }, bar: false }), null);
});
