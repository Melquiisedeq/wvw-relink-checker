// Where a popover stands beside its icon (js/popover.js, positionPopover), run in Node (page/harness.mjs): below the
// icon when it fits, else above, its left edge on the icon's, and never closer than 12 px to the window's edges.
import test from 'node:test';
import assert from 'node:assert/strict';
import { fresh } from './harness.mjs';

// A popover w × h placed for an icon at [left, top, bottom] in a window vw × vh: its { left, top } in px.
function placed({ vw = 1280, vh = 800, w = 300, h = 200, icon: [left, top, bottom] }) {
  const p = fresh();
  // Chrome has visualViewport, which the page reads first; the layout viewport is set apart from it.
  p.ctx.visualViewport = { width: vw, height: vh };
  p.ctx.innerWidth = vw + 100;
  p.ctx.innerHeight = vh + 100;
  const pop = { offsetWidth: w, offsetHeight: h, style: {} };
  p.call('positionPopover', pop, { getBoundingClientRect: () => ({ left, top, bottom, right: left + 16 }) });
  return { left: parseFloat(pop.style.left), top: parseFloat(pop.style.top) };
}

test('positionPopover: below the icon when it fits with 12 px to spare, else above, 6 px off it (js/popover.js)', () => {
  assert.deepEqual(placed({ icon: [100, 100, 116] }), { left: 100, top: 122 }, 'room below');
  // 800 - 588 = 212 = 200 + 12: just fits below.
  assert.deepEqual(placed({ icon: [100, 572, 588] }), { left: 100, top: 800 - 200 - 12 }, 'exactly the room below');
  assert.deepEqual(placed({ icon: [100, 573, 589] }), { left: 100, top: 573 - 200 - 6 }, 'a pixel short: above');
});

test('positionPopover: held 12 px inside the window\'s edges, whatever the icon (js/popover.js)', () => {
  assert.equal(placed({ icon: [4, 100, 116] }).left, 12, 'an icon at the left edge');
  assert.equal(placed({ icon: [1200, 100, 116] }).left, 1280 - 300 - 12, 'an icon near the right edge');
  // The icon scrolled out of sight above: the popover at the top edge.
  assert.equal(placed({ icon: [100, -400, -384] }).top, 12, 'the icon above the window');
  // No room above or below: the top edge.
  assert.equal(placed({ vh: 300, icon: [100, 150, 166] }).top, 12, 'no room either way, a short window: the top edge wins');
  // Room below counted as 12 px, then the popover 6 px under the icon: held back to 12 px from the bottom.
  assert.equal(placed({ h: 700, icon: [100, 72, 88] }).top, 800 - 700 - 12, 'below, held off the bottom edge');
});
