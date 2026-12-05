// How often the page, standing still and watched, asks the screen for a frame. An
// infinite CSS animation draws one at every beat of the monitor, which stutters a
// video playing in another window; on the embers' clock (js/boot.js) the page draws
// only when the embers do. The frame limit is lifted here, so a looping animation
// left on CSS draws as fast as the machine goes, well past the embers. Counted
// against the embers' own frames, not the second: a busy machine slows both.
import { test, expect } from './support/fixtures.mjs';
import { load, frames } from './support/steps.mjs';
import { hidden } from './support/scenarios.mjs';

const ARGS = ['--disable-frame-rate-limit', '--disable-gpu-vsync'];
test.use({
  viewport: { width: 1280, height: 800 }, locale: 'en-US',
  launchOptions: [async ({ launchOptions }, use) => use({ ...launchOptions, args: [...(launchOptions.args || []), ...ARGS] }), { scope: 'worker' }],
});

// Frames drawn by the compositor over `ms`, and how many animation frames drew embers;
// `act` runs once the count has started.
async function count(page, ms, act) {
  const cdp = await page.context().newCDPSession(page);
  let drawn = 0;
  cdp.on('Tracing.dataCollected', d => { for (const e of d.value) if (e.name === 'DrawFrame') drawn++; });
  await cdp.send('Tracing.start', { traceConfig: { includedCategories: ['disabled-by-default-devtools.timeline.frame'] } });
  const embers0 = await page.evaluate(() => window.__emberFrames);
  const t0 = Date.now();
  if (act) await act();
  await page.waitForTimeout(Math.max(0, ms - (Date.now() - t0)));
  const embers = (await page.evaluate(() => window.__emberFrames)) - embers0;
  const done = new Promise(r => cdp.once('Tracing.tracingComplete', r));
  await cdp.send('Tracing.end');
  await done;
  await cdp.detach();
  return { drawn, embers };
}

const countEmberFrames = page => page.addInitScript(() => {
  let tick = 0, counted = -1;
  window.__emberFrames = 0;
  const raf = window.requestAnimationFrame.bind(window);
  window.requestAnimationFrame = cb => raf(t => { tick++; cb(t); });
  const draw = CanvasRenderingContext2D.prototype.drawImage;
  CanvasRenderingContext2D.prototype.drawImage = function (...a) {
    if (this.canvas && this.canvas.id === 'fxEmbers' && counted !== tick) { counted = tick; window.__emberFrames++; }
    return draw.apply(this, a);
  };
});

// The load's run-once effects over (no animation with an end still playing) and the embers drawing: what
// the counts below are taken against.
async function warmed(page, drawing) {
  await expect.poll(() => page.evaluate(() => document.getAnimations()
    .filter(a => a.playState === 'running' && Number.isFinite(a.effect && a.effect.getComputedTiming().endTime)).length),
  { message: 'run-once animations still playing', timeout: 15000 }).toBe(0);
  await expect.poll(() => page.evaluate(drawing), { message: 'the embers drawing' }).toBeGreaterThan(0);
}

test('standing still and watched, the page draws only when the embers do', { tag: '@timing' }, async ({ page, wvw }) => {
  await countEmberFrames(page);
  await load(page, wvw);
  await warmed(page, () => window.__emberFrames);

  const running = await count(page, 3000);
  const line = `${running.drawn} frames drawn for ${running.embers} ember frames in 3 s`;
  test.info().annotations.push({ type: 'frames', description: line });
  console.log('perf-frames.spec: ' + line);
  expect(running.embers, 'the embers drawing (the count works)').toBeGreaterThan(30);
  expect(running.drawn, 'frames drawn: the trace works').toBeGreaterThan(0);
  // About one a frame of embers; a looping animation on CSS draws two or more.
  expect.soft(running.drawn, `${line}: about one per ember frame`).toBeLessThan(1.5 * running.embers);

  // The clock stopped by hiding the tab (only its visibilityState: the browser still
  // draws): whatever still draws is moving on its own.
  await hidden(page, wvw, 0);
  // The stop hands back the run-once effects and the loading indicators, which play on in a hidden
  // tab: whichever was running at the hide is let finish before the count.
  const handedBack = () => page.evaluate(() => document.getAnimations().filter(a => a.playState === 'running'
    && (Number.isFinite(a.effect.getComputedTiming().endTime) || a.effect.target.closest('.spinner, .btn-pips')))
    .map(a => `${a.animationName || a.constructor.name} on ${a.effect.target.className}`));
  await expect.poll(handedBack, { message: 'the handed-back animations finished', timeout: 15000 }).toEqual([]);
  // The frames already on their way to the screen when the loops stopped: nothing on the page tells of them.
  await page.waitForTimeout(300);
  const still = await count(page, 2000);
  console.log(`perf-frames.spec: ${still.drawn} frames drawn in 2 s with the clock stopped`);
  expect(still.drawn, 'frames drawn in 2 s with the clock stopped').toBeLessThan(20);
});

test('a click draws only when the embers do: switching a map, opening and closing a popover', { tag: '@timing' }, async ({ page, wvw }) => {
  await countEmberFrames(page);
  await load(page, wvw);
  await warmed(page, () => window.__emberFrames);
  const popover = page.locator('.info-popover');
  const clicks = {
    'opening a map': () => page.locator('.tier-map-btn').first().click(),
    'switching the map': async () => {
      const tabs = page.locator('.info-popover .wvw-tab');
      await tabs.and(page.locator(':not(.is-active)')).first().click();
    },
    'closing the popover': () => page.locator('.info-popover .info-popover-close').click(),
  };
  for (const [what, click] of Object.entries(clicks)) {
    const r = await count(page, 1000, click);
    const line = `${what}: ${r.drawn} frames drawn for ${r.embers} ember frames in 1 s`;
    test.info().annotations.push({ type: 'frames', description: line });
    console.log('perf-frames.spec: ' + line);
    // The count works; how many the click leaves the embers depends on the machine.
    expect(r.embers, `${what}: the embers drawing`).toBeGreaterThan(0);
    // A few frames of the click's own (the press, the answer, the map built); a run-once effect
    // on CSS draws as fast as the machine goes, dozens more.
    expect.soft(r.drawn - r.embers, `${line}: frames beyond the embers'`).toBeLessThan(20);
    if (what === 'opening a map') await expect(popover.locator(".wvw-plot g[role='button']").first()).toBeAttached();
    await wvw.settle();
    await warmed(page, () => window.__emberFrames);
  }
  await expect(popover).toHaveCount(0);
});
