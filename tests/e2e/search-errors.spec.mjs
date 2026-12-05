// A guild search the game did not answer: the short phrase with "Try again", which asks again. Which phrase
// each failure gets (not found, no team yet, the game not answering) is tests/unit/page/search.test.mjs.
import { test, expect } from './support/fixtures.mjs';
import { abort } from './support/faults.mjs';
import { answered, load } from './support/steps.mjs';

test.use({ viewport: { width: 1280, height: 800 }, locale: 'en-US' });

const SEARCH = /^https:\/\/api\.guildwars2\.com\/v2\/guild\/search\?/;
const SILENT = "The game isn't answering. Try again";

async function checkOne(page, wvw, name) {
  await load(page, wvw);
  await page.getByRole('combobox', { name: 'Guild name, exactly as in game' }).fill(name);
  await page.getByRole('button', { name: 'Check' }).click();
  await answered(page);
  return page.locator('#searchAnswer .search-err');
}

test('the connection dropping: the game is not answering, and Try again asks again', async ({ page, wvw }) => {
  const dropped = await abort(page, wvw, SEARCH);
  await expect(await checkOne(page, wvw, 'Offline Guild')).toHaveText(SILENT);
  const reads = dropped.reads;
  await page.getByRole('button', { name: 'Try again' }).click();
  await answered(page);
  expect(dropped.reads, 'Try again asked the game again').toBeGreaterThan(reads);
});
