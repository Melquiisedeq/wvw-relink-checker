import { test, expect } from './support/fixtures.mjs';
import { abort } from './support/faults.mjs';
import { firstTier, later, load, openMap } from './support/steps.mjs';

test.use({ viewport: { width: 1280, height: 800 } });

// Tier shields: the markers whose title names a tier ("· T<n>").
const tiers = page => page.$$eval('.info-popover .wvw-plot g[role="button"] > title', t => t.filter(e => / \u00b7 T\d/.test(e.textContent)).length);

// The upgrade catalogue failing once does not blank the tier shields for the session (getUpgradeCatalogue keeps
// no failure, tests/unit/page/maps.test.mjs): the next opening draws them.
test('a failed upgrade catalogue is asked for again on the next opening', async ({ page, wvw }) => {
  const down = await abort(page, wvw, /\/v2\/wvw\/upgrades/);
  await load(page, wvw);
  const tier = await firstTier(page);
  await openMap(page, wvw, tier.button);
  await expect.poll(() => down.reads, 'the first opening tried the catalogue and its retries').toBe(3);
  await wvw.settle();
  expect(await tiers(page), 'no tier shields on the failed opening').toBe(0);
  await page.locator('.info-popover .info-popover-close').click();
  await expect(page.locator('.info-popover')).toHaveCount(0);
  down.off();
  await openMap(page, wvw, tier.button);
  await expect.poll(() => tiers(page), 'tier shields on the second opening').toBeGreaterThan(0);
});

// The same, while the popover stays open: its 30 s refresh asks for the catalogue again and the shields appear
// without a reopening.
test('a failed upgrade catalogue is asked for again by the open map\'s refresh', async ({ page, wvw }) => {
  const down = await abort(page, wvw, /\/v2\/wvw\/upgrades/);
  await load(page, wvw);
  const tier = await firstTier(page);
  await openMap(page, wvw, tier.button);
  await expect.poll(() => down.reads, 'the opening tried the catalogue and its retries').toBe(3);
  await wvw.settle();
  expect(await tiers(page), 'no tier shields while the catalogue is missing').toBe(0);
  expect(down.reads, 'nothing asked between the opening and the refresh').toBe(3);
  down.off();
  await later(page, wvw, 31 * 1000);
  await expect.poll(() => tiers(page), 'tier shields from the refresh, popover never closed').toBeGreaterThan(0);
});
