// The guild search: the strip the arrow hangs leaves by itself. What a lookup's answer keeps against
// the guild is tests/unit/page/search.test.mjs.
import { test, expect } from './support/fixtures.mjs';
import { load, search } from './support/steps.mjs';

test.use({ viewport: { width: 1280, height: 800 }, clock: 'playwright' });
const team = page => page.locator('#searchAnswer .search-team').textContent();

test("guild found: the arrow's strip names the guild and leaves by itself", async ({ page, wvw }) => {
  expect(wvw.guilds.length, 'guilds in the recording').toBeGreaterThanOrEqual(2);
  await load(page, wvw);
  await search(page, wvw.guilds[0]);
  const named = (await page.locator('#searchAnswer .search-who').textContent()).replace(/ is on$/, '');
  await page.getByRole('button', { name: new RegExp(`^Show ${await team(page)} in the standings`) }).click();
  await expect.poll(() => page.evaluate(() => window.__found.strip), { message: 'the strip appearing' })
    .toBe(`${named} · from your search`);
  await page.clock.fastForward(8000);
  await expect(page.locator('.guild-found-strip'), 'the strip leaving by itself').toHaveCount(0);
  await wvw.settle();
});
