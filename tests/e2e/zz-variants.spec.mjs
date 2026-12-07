import { test, expect } from './support/fixtures.mjs';
import { playing } from './support/scenarios.mjs';
import { load } from './support/steps.mjs';
test.use({ timeline: playing(150), timezoneId: 'UTC', locale: 'en-US', viewport: { width: 1280, height: 800 } });
test.describe.configure({ timeout: 300000 });
const VARIANTS = {
  none: [],
  gainNoBg: ['.skirmish-gain{background:none!important}'],
  gainHidden: ['.skirmish-gain{visibility:hidden!important}'],
  gainGone: ['.skirmish-gain{display:none!important}'],
  sheenOff: ['.rank-1::after{animation:none!important;display:none!important}'],
  rowContain: ['.skirmish-bar-row{contain:paint}'],
  sideIsolate: ['.standing-side{isolation:isolate}'],
  gainRelZ: ['.skirmish-gain{position:relative;z-index:0}'],
  rank1Clip: ['.rank-1{overflow:hidden}'],
};
for (const [name, rules] of Object.entries(VARIANTS)) {
  test(`variant ${name}`, async ({ page, wvw, context }) => {
    await load(page, wvw);
    await page.evaluate((rules) => { const s = [...document.styleSheets].filter(x => { try { return x.cssRules; } catch { return false; } }).pop(); for (const r of rules) s.insertRule(r, s.cssRules.length); }, rules);
    await expect.poll(() => page.evaluate(() => document.getAnimations().filter(a => a.playState === 'running' && Number.isFinite(a.effect && a.effect.getComputedTiming().endTime)).length), { timeout: 15000 }).toBe(0);
    await page.waitForTimeout(1500);
    const cdp = await context.newCDPSession(page);
    let layers = [];
    cdp.on('LayerTree.layerTreeDidChange', e => { if (e.layers) layers = e.layers; });
    await cdp.send('DOM.enable'); await cdp.send('DOM.getDocument', { depth: -1 });
    await cdp.send('LayerTree.enable'); await expect.poll(() => layers.length).toBeGreaterThan(0);
    await cdp.send('LayerTree.disable'); layers = []; await cdp.send('LayerTree.enable');
    await expect.poll(() => layers.length).toBeGreaterThan(0);
    const counts = {}; let tier = 0;
    for (const l of layers) {
      const r = await cdp.send('LayerTree.compositingReasons', { layerId: l.layerId });
      for (const id of r.compositingReasonIds) counts[id] = (counts[id] || 0) + 1;
      if (l.backendNodeId && r.compositingReasonIds.includes('Overlap')) {
        try {
          const { object } = await cdp.send('DOM.resolveNode', { backendNodeId: l.backendNodeId });
          const { result } = await cdp.send('Runtime.callFunctionOn', { objectId: object.objectId, returnByValue: true, functionDeclaration: 'function(){const e=this.nodeType===1?this:this.parentElement;return !!e.closest(".standing-match")}' });
          if (result.value) tier++;
        } catch {}
      }
    }
    console.log(`VARIANT\t${name}\tlayers=${layers.length}\tOverlap=${counts.Overlap||0}\ttierOverlap=${tier}\t${JSON.stringify(counts)}`);
  });
}
