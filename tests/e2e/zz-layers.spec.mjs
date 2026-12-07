import { writeFileSync } from 'node:fs';
import { test, expect } from './support/fixtures.mjs';
import { playing } from './support/scenarios.mjs';
import { load } from './support/steps.mjs';
test.use({ timeline: playing(150), timezoneId: 'UTC', locale: 'en-US', viewport: { width: 1280, height: 800 } });
test.describe.configure({ timeout: 120000 });
test('dump layers', async ({ page, wvw, context }) => {
  await load(page, wvw);
  await expect.poll(() => page.evaluate(() => document.getAnimations().filter(a => a.playState === 'running' && Number.isFinite(a.effect && a.effect.getComputedTiming().endTime)).length), { timeout: 15000 }).toBe(0);
  await page.waitForTimeout(1500);
  const cdp = await context.newCDPSession(page);
  let layers = [];
  cdp.on('LayerTree.layerTreeDidChange', e => { if (e.layers) layers = e.layers; });
  await cdp.send('DOM.enable');
  await cdp.send('DOM.getDocument', { depth: -1 });
  await cdp.send('LayerTree.enable');
  await expect.poll(() => layers.length).toBeGreaterThan(0);
  await cdp.send('LayerTree.disable'); layers = []; await cdp.send('LayerTree.enable');
  await expect.poll(() => layers.length).toBeGreaterThan(0);
  const out = [];
  for (const l of layers) {
    const r = await cdp.send('LayerTree.compositingReasons', { layerId: l.layerId });
    let name = '-';
    if (l.backendNodeId) {
      try {
        const { object } = await cdp.send('DOM.resolveNode', { backendNodeId: l.backendNodeId });
        const { result } = await cdp.send('Runtime.callFunctionOn', { objectId: object.objectId, returnByValue: true,
          functionDeclaration: 'function(){const e=this.nodeType===1?this:this.parentElement;const p=e.closest(".standing-match");return e.tagName+"."+String(e.className&&e.className.baseVal!==undefined?e.className.baseVal:e.className).replace(/ /g,".")+(p?" @"+p.dataset.matchId:"")}' });
        name = result.value;
      } catch { name = 'node?'; }
    }
    out.push(`${r.compositingReasonIds.join(',')}\t${name}\t${Math.round(l.offsetX)},${Math.round(l.offsetY)} ${Math.round(l.width)}x${Math.round(l.height)}`);
  }
  for (const line of out.sort()) console.log("LAYER\t" + line);
  console.log('layers', layers.length);
});
