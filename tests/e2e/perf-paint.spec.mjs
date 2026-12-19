// What the page costs to draw while it stands still and is watched, counted
// rather than timed. The compositor layers and why each exists, the looping
// animations moving on the embers' clock (js/boot.js), the ones that cannot run
// on the compositor (a new one is a new cost per frame: it fails until it is
// named here), the finite effects that come back (a timer, an iteration count) held to the
// same, the embers on a layer of their own, and the photo on none and with no
// filter and no blend mode (its effect is baked into the file). Raster, paint and
// layout counts per 2 s go to one "e2e paint: ..." line, and to $GITHUB_STEP_SUMMARY on CI,
// never to a failure: a count over a span of time is not a rule. Frames drawn are perf-frames.spec.mjs's.
//
// LayerTree is an experimental CDP domain: a test that breaks after a Chrome
// update points at the domain first, not at the page.
import { appendFileSync, readFileSync } from 'node:fs';
import { test, expect } from './support/fixtures.mjs';
import { fightsOnThree, playing } from './support/scenarios.mjs';
import { comingBack, compositorLook, fightOn, load, looping, relinkWorld } from './support/steps.mjs';

const budget = JSON.parse(readFileSync(new URL('./data/budget.json', import.meta.url), 'utf8')).paint;

// The exact list: add a name here only on purpose.
const OFF_COMPOSITOR = [];

test.use({
  timeline: playing(150), timezoneId: 'UTC', locale: 'en-US', viewport: { width: 1280, height: 800 },
});
test.describe.configure({ timeout: 120000 });

const offCompositor = async page => (await compositorLook(page)).loopOff;

// No animation with an end still in flight, running or paused (the page pauses every one it adopts and moves it on
// by the embers' frames, js/boot.js: the Relink bar's shine pass, the turn's edge, a slide's mark coming in) and
// the rotation's next turn more than 3 s away.
const settled = page => page.evaluate(() => {
  const fill = document.querySelector('.hl-step[aria-pressed="true"] .hl-step-fill');
  const done = !document.getAnimations()
    .some(a => (a.playState === 'running' || a.playState === 'paused') && Number.isFinite(a.effect && a.effect.getComputedTiming().endTime));
  return done && !!fill && parseFloat(/scaleX\(([\d.]+)\)/.exec(fill.style.transform || '')?.[1] ?? 'NaN') <= 0.4;
});

// The highlights' panel arrived (it paints after the cards' slide) with its first slide's mark in, the page
// settled and the embers drawing: what the counts below are taken against.
async function warmed(page, drawing) {
  await expect(page.locator('.hl-slide.is-in > .hl-deco-ic'), 'the highlights\' first slide in').toHaveCount(1, { timeout: 15000 });
  await expect.poll(() => settled(page), { message: 'run-once animations still playing, or the next turn near', timeout: 15000 }).toBe(true);
  await expect.poll(() => page.evaluate(drawing), { message: 'the embers drawing' }).toBeGreaterThan(0);
}

test('standing still and watched, the layers and the animations stay inside the budget', async ({ page, wvw, context, browser }) => {
  await page.addInitScript(() => {
    window.__emberDraws = 0;
    const draw = CanvasRenderingContext2D.prototype.drawImage;
    CanvasRenderingContext2D.prototype.drawImage = function (...a) {
      if (this.canvas && this.canvas.id === 'fxEmbers') window.__emberDraws++;
      return draw.apply(this, a);
    };
  });
  await load(page, wvw);
  await warmed(page, () => window.__emberDraws);

  const cdp = await context.newCDPSession(page);
  let layers = [];
  cdp.on('LayerTree.layerTreeDidChange', e => { if (e.layers) layers = e.layers; });
  // The document first: a layer names its element only after the DOM domain has been asked for it.
  await cdp.send('DOM.enable');
  const root = (await cdp.send('DOM.getDocument', { depth: 0 })).root.nodeId;
  await cdp.send('Performance.enable');

  // The layers, and why each exists, read one by one from a report taken on a settled page. A layer of the report
  // that is gone when it is asked about (the read ran into a shine pass or the next turn) makes the picture one that
  // never was, so the report is taken again, and the count is of that report alone. The embers' layer not yet named in
  // it is taken again too, but on the last round the report stands and the embers' own assertion says so.
  const ROUNDS = 5;
  let shot, reasons, reasonsOf, why = '';
  const ownLayer = async selector => {
    const { nodeId } = await cdp.send('DOM.querySelector', { nodeId: root, selector });
    const { node } = await cdp.send('DOM.describeNode', { nodeId });
    return reasonsOf.get(node.backendNodeId) || [];
  };
  for (let round = 1; ; round++) {
    await expect.poll(() => settled(page), { message: 'the page settling again', timeout: 7000 }).toBe(true);
    await cdp.send('LayerTree.disable');
    layers = [];
    await cdp.send('LayerTree.enable');
    await expect.poll(() => layers.length, { message: 'LayerTree reported no layers' }).toBeGreaterThan(0);
    // The first report names few of the elements; a second one names them all.
    await cdp.send('LayerTree.disable');
    layers = [];
    await cdp.send('LayerTree.enable');
    await expect.poll(() => layers.length, { message: 'LayerTree reported no layers' }).toBeGreaterThan(0);
    const report = layers;
    reasons = {};
    // An element can own several layers (itself and what draws into it): its reasons are all of theirs.
    reasonsOf = new Map();
    let gone = null;
    for (const l of report) {
      const r = await cdp.send('LayerTree.compositingReasons', { layerId: l.layerId })
        .catch(e => { if (/No layer matching/.test(e.message)) return null; throw e; });
      if (!r) { gone = l; break; }
      for (const id of r.compositingReasonIds) reasons[id] = (reasons[id] || 0) + 1;
      if (l.backendNodeId) reasonsOf.set(l.backendNodeId, [...(reasonsOf.get(l.backendNodeId) || []), ...r.compositingReasonIds]);
    }
    if (!gone) {
      shot = report;
      if ((await ownLayer('#fxEmbers')).length || round === ROUNDS) break;
      why = 'the embers\' layer not named in the report';
    } else why = `layer ${gone.layerId} (backend node ${gone.backendNodeId}) gone before it was asked about`;
    expect(round, `no whole report in ${ROUNDS} rounds, the last: ${why}`).toBeLessThan(ROUNDS);
  }
  const photo = await ownLayer('.fx-photo');
  // A filter or a blend mode on a full-viewport layer is redone on every frame.
  const photoStyle = await page.evaluate(() => {
    const cs = getComputedStyle(document.querySelector('.fx-photo'));
    return { filter: cs.filter, mixBlendMode: cs.mixBlendMode };
  });
  const embers = await ownLayer('#fxEmbers');

  // The looping animations advance (by currentTime: the clock pauses them) and the embers draw.
  const drawsBefore = await page.evaluate(() => window.__emberDraws);
  const loop = await looping(page, { ms: 600 });
  const drawn = (await page.evaluate(() => window.__emberDraws)) - drawsBefore;
  const off = await offCompositor(page);

  // Three windows after the warm-up, for the summary line.
  const windows = [];
  for (let w = 0; w < 3; w++) {
    const m0 = (await cdp.send('Performance.getMetrics')).metrics;
    await browser.startTracing(page, { categories: ['devtools.timeline', 'disabled-by-default-devtools.timeline'] });
    await page.waitForTimeout(2000);
    const ev = JSON.parse((await browser.stopTracing()).toString()).traceEvents;
    const m1 = (await cdp.send('Performance.getMetrics')).metrics;
    const d = n => m1.find(x => x.name === n).value - m0.find(x => x.name === n).value;
    const count = n => ev.filter(e => e.name === n).length;
    windows.push({ raster: count('RasterTask'), paint: count('Paint'), updateLayer: count('UpdateLayer'), layout: d('LayoutCount'), style: d('RecalcStyleCount') });
  }

  const line = `e2e paint: ${shot.length} layers, ${JSON.stringify(reasons)}, per 2 s: ${windows.map(w => `raster ${w.raster} paint ${w.paint} update ${w.updateLayer} layout ${w.layout} style ${w.style}`).join(' | ')}`;
  console.log(line);
  if (process.env.GITHUB_ACTIONS === 'true' && process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, `- ${line}\n`);

  const RAISE = 'if the rise is on purpose, raise the ceiling in data/budget.json in the same PR';
  expect(shot.length, `layers: ${shot.length}, ceiling ${budget.layers}; ${RAISE}`).toBeLessThanOrEqual(budget.layers);
  expect(Object.keys(reasons).filter(r => !(r in budget.reasons)), 'a reason for a layer with no ceiling in data/budget.json').toEqual([]);
  for (const [r, ceiling] of Object.entries(budget.reasons)) {
    expect(reasons[r] || 0, `layers for ${r}: ${reasons[r] || 0}, ceiling ${ceiling}; ${RAISE}`).toBeLessThanOrEqual(ceiling);
  }
  // Its own layer is one more full-viewport layer to composite on every frame.
  expect(photo, 'the photo draws into the background\'s layer, not one of its own').toEqual([]);
  expect(photoStyle, 'the photo carries its effect in the file, not in a filter or a blend mode').toEqual({ filter: 'none', mixBlendMode: 'normal' });
  expect(embers, 'the embers canvas is its own layer').toContain('Canvas');
  expect(drawn, 'ember frames drawn in 0.6 s').toBeGreaterThan(0);
  expect(loop.moved, `looping animations moving: ${JSON.stringify(loop)}`).toBeGreaterThan(0);
  expect(loop.still, `looping animations standing still: ${JSON.stringify(loop)}`).toBe(0);
  expect(loop.onCss, 'looping animations left on CSS').toEqual([]);
  expect(off, 'infinite animations off the compositor (name a new one in OFF_COMPOSITOR only on purpose)').toEqual(OFF_COMPOSITOR);
});

// The map open on a fight: the busiest map's tab and the HUD's corner strike, and what they loop stays on the compositor.
test.describe('a map open on a fight', () => {
  test.use({ clock: 'playwright', timeline: fightsOnThree(25) });

  test('the swords and the number loop on the compositor', async ({ page, wvw }) => {
    await fightOn(page, wvw);
    await page.locator('.info-popover .wvw-tab.is-striking').click();
    await expect(page.locator('.info-popover .wvw-hud-l.is-striking'), 'the corner strikes').toHaveCount(1);
    expect(await offCompositor(page), 'infinite animations off the compositor on a map with a fight').toEqual(OFF_COMPOSITOR);
    const back = await comingBack(page, { ms: 10000, step: 1000 });
    expect(back.filter(e => e.off.length), 'effects that come back off the compositor on a map with a fight').toEqual([]);
  });
});

// The relink bar's shine is a finite pass started again by a timer, not infinite: what loops is not all that costs
// a frame. The time is the bar's own, in milliseconds from the page's opening (`relinkWorld`). Both states draw
// the pass through the same code, so one is watched.
const DAY = 24 * 3600 * 1000, MIN = 60 * 1000;
test.describe('the relink bar\'s shine', () => {
  test.use({ clock: 'playwright' });

  test('comes back on the compositor', async ({ page, wvw }) => {
    await relinkWorld(page, wvw, {
      lockout: 3 * DAY, assign: { na: 7 * DAY + 1 * MIN, eu: 6 * DAY },
      na: { start: -2 * DAY, end: 3 * DAY }, eu: { start: -2 * DAY, end: 3 * DAY }, published: 0,
    });
    await load(page, wvw);
    await page.clock.pauseAt(await wvw.now() + 1000);
    await page.clock.fastForward(2 * MIN);
    const back = await comingBack(page, { ms: 9000, step: 1000 });
    expect(back.map(e => e.name).filter(n => n.startsWith('relink-shine')), 'the shine passing again').not.toEqual([]);
    expect(back.filter(e => e.off.length), 'effects that come back off the compositor').toEqual([]);
  });
});
