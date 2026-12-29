// Where a popover stands beside its icon (js/popover.js, positionPopover), run in Node (page/harness.mjs): below the
// icon when it fits, else above, its left edge on the icon's, and never closer than 12 px to the window's edges.
import test from 'node:test';
import assert from 'node:assert/strict';
import { fresh } from './harness.mjs';

// A popover opened over an icon 16 px tall whose top is at the first of `steps`, then moved by a scroll (a number) or
// redrawn at another height ({ h }), or closed and opened anew ('open'): the side it ends on, and its top.
function after(h, ...steps) {
  const p = fresh();
  p.ctx.visualViewport = { width: 1280, height: 800 };
  let pop = { offsetWidth: 300, offsetHeight: h, style: {} };
  let top;
  const icon = { getBoundingClientRect: () => ({ left: 100, top, bottom: top + 16, right: 116 }) };
  for (const step of steps) {
    if (step === 'open') pop = { offsetWidth: 300, offsetHeight: pop.offsetHeight, style: {} };
    else if (typeof step === 'number') { top = step; p.call('positionPopover', pop, icon); }
    else p.call('redrawInPlace', pop, icon, () => { pop.offsetHeight = step.h; });
  }
  return [pop.isBelow ? 'below' : 'above', parseFloat(pop.style.top)];
}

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

test('positionPopover: a popover redrawn at another height stays on its side, and leaves it only for room it has lost (js/popover.js)', () => {
  assert.deepEqual(after(500, 520, { h: 200 }), ['above', 314], 'shorter, with room below now');
  assert.deepEqual(after(500, 520, { h: 200 }, 518), ['above', 312], 'and a first scroll');
  assert.deepEqual(after(500, 520, { h: 200 }, { h: 500 }), after(500, 520), 'back at its height');
  assert.deepEqual(after(200, 450, { h: 400 }), ['below', 388], 'taller, with room above only');
  assert.deepEqual(after(200, 450, { h: 400 }, 451), ['below', 388], 'and a scroll before it has fitted');
  assert.deepEqual(after(500, 520, { h: 200 }, 217), ['below', 239], 'the room above lost');
  assert.deepEqual(after(200, 450, { h: 400 }, 300, 450), ['above', 44], 'the room below lost after it fitted');
  assert.deepEqual(after(200, 100, { h: 400 }, 390), ['below', 388], 'lost with none above either');
  assert.deepEqual(after(500, 520, { h: 200 }, 'open', 300), ['below', 322], 'the next one opened chooses its own');
  assert.deepEqual(after(200, 450, { h: 200 }, 600, 450), ['below', 472], 'the same height: the side is chosen at every scroll');
});
