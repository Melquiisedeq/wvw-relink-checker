// The guild search: the strip the arrow hangs leaves by itself. What a lookup's answer keeps against
// the guild is tests/unit/page/search.test.mjs.
import { test, expect } from './support/fixtures.mjs';
import { load, search } from './support/steps.mjs';

test.use({ viewport: { width: 1280, height: 800 } });
const team = page => page.locator('#searchAnswer .search-team').textContent();

test("guild found: the arrow's strip names the guild and leaves by itself", async ({ page, wvw }) => {
  expect(wvw.guilds.length, 'guilds in the recording').toBeGreaterThanOrEqual(2);
  await load(page, wvw);
  await search(page, wvw.guilds[0]);
  const named = (await page.locator('#searchAnswer .search-who').textContent()).replace(/ is on$/, '');
  await page.getByRole('button', { name: new RegExp(`^Show ${await team(page)} in the standings`) }).click();
  await expect.poll(() => page.evaluate(() => window.__found.strip), { message: 'the strip appearing' })
    .toBe(`${named} · from your search`);
  await expect.poll(() => page.evaluate(() => window.__found.gone && !document.querySelector('.guild-found-strip')),
    { message: 'the strip leaving by itself', timeout: 20000 }).toBe(true);
  await wvw.settle();
});
