// Where the explanation bubble sits (js/dom.js tipSpot): under its text, centred on it, held 8 px inside the
// window, and over the text only when it fits there and not below. The browser keeps the taps, the keys and
// the closing (notice-tips.spec.mjs, standings-vp.spec.mjs).
import test from 'node:test';
import assert from 'node:assert/strict';
import { loadPage } from './harness.mjs';

const p = loadPage();
const spot = (box, w, h, vw = 390, vh = 800) =>
  p.run(`tipSpot(${JSON.stringify({ ...box, right: box.left + box.width, bottom: box.top + box.height })}, ${w}, ${h}, ${vw}, ${vh})`);

test('under the text, 8 px below it and centred on it', () => {
  assert.deepEqual({ ...spot({ left: 100, top: 50, width: 120, height: 40 }, 200, 60) }, { left: 60, top: 98 });
});

test('held 8 px inside a 320 px window on either side', () => {
  assert.deepEqual({ ...spot({ left: 0, top: 50, width: 40, height: 40 }, 260, 60, 320) }, { left: 8, top: 98 });
  assert.deepEqual({ ...spot({ left: 290, top: 50, width: 30, height: 20 }, 260, 60, 320) }, { left: 52, top: 78 });
});

test('over the text when it does not fit below, and below when it fits neither way', () => {
  // 700 + 8 + 90 = 798 > 792: over, 8 px above the text's top.
  assert.deepEqual({ ...spot({ left: 100, top: 660, width: 100, height: 40 }, 200, 90) }, { left: 50, top: 562 });
  // Exactly to the 8 px margin below still fits.
  assert.deepEqual({ ...spot({ left: 100, top: 660, width: 100, height: 40 }, 200, 84) }, { left: 50, top: 708 });
  // No room above either (60 - 90 - 8 < 8): below, where the page can scroll to it.
  assert.deepEqual({ ...spot({ left: 100, top: 60, width: 100, height: 700 }, 200, 90) }, { left: 50, top: 768 });
});
