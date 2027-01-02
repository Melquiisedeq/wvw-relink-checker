// The page's first screen: the NA/EU swap, the tiers' marks of age, and the five-minute tick.
import { test, expect } from './support/fixtures.mjs';
import { firstTier, jump, load, matchReads, openMap, phone } from './support/steps.mjs';
import { MIN, awayAndBack } from './support/scenarios.mjs';

test.use({ viewport: { width: 1280, height: 800 } });

test('the NA/EU swap moves the columns, and back', async ({ page, wvw }) => {
  await page.goto(wvw.url);
  await expect(page.locator('#standingsGridNA > .standing-match').first()).toBeVisible();
  const root = page.locator('html');
  const was = await root.evaluate(h => h.dataset.railFirst);
  const other = was === 'na' ? 'EU' : 'NA', same = was === 'na' ? 'NA' : 'EU';
  await page.locator('.rail-swap').first().click();
  await expect(root, 'swapped columns (data-rail-first unchanged)').not.toHaveAttribute('data-rail-first', was);
  await expect(page.locator(`.rail-left #standingsGrid${other}`), 'columns on their new sides').toBeAttached();
  await expect(page.locator(`.rail-right #standingsGrid${same}`), 'columns on their new sides').toBeAttached();
  await page.locator('.rail-swap').first().click();
  await expect(root, 'columns back on their sides').toHaveAttribute('data-rail-first', was);
  await wvw.settle();
});

test('the swap is remembered when the page is reloaded', async ({ page, wvw }) => {
  await page.goto(wvw.url);
  await expect(page.locator('#standingsGridNA > .standing-match').first()).toBeVisible();
  const root = page.locator('html');
  const was = await root.evaluate(h => h.dataset.railFirst);
  await page.locator('.rail-swap').first().click();
  await expect(root).not.toHaveAttribute('data-rail-first', was);
  const now = await root.evaluate(h => h.dataset.railFirst);
  await page.reload();
  await expect(page.locator('#standingsGridNA > .standing-match').first()).toBeVisible();
  await expect(root, 'the side chosen before the reload').toHaveAttribute('data-rail-first', now);
  await wvw.settle();
});

// A swap slides the four halves of the relink bar (NA, NA time, EU, EU time);
// a swap undone before its first frame (two in the same task) slides none. The
// move is measured with the running animation included, so the second swap
// finds each half where it will end and has nothing to move; measured any
// other way, a half would jump on a swap repeated in mid-flight.
test('the relink bar halves slide on a swap, and none does on a swap undone before its first frame', async ({ page, wvw }) => {
  await page.goto(wvw.url);
  await expect(page.locator('#relinkBanner .region').first()).toBeVisible();
  await wvw.settle();
  const swapping = page.locator('#relinkBanner .is-swapping');
  const click = n => page.evaluate(k => { for (let i = 0; i < k; i++) document.querySelector('.rail-swap').click(); }, n);

  await click(1);
  await expect(swapping, 'halves wearing is-swapping after one swap').toHaveCount(4);
  await expect(swapping, 'the class is gone once they arrived').toHaveCount(0);

  await click(2);
  await expect(page.locator('#relinkBanner .time').first(), 'the bar after two swaps').toBeVisible();
  expect(await swapping.count(), 'halves that moved nothing and were given is-swapping').toBe(0);
  await wvw.settle();
});

// The recorded body repeated for 1600 s leaves no swords badge on any tier, and at
// 320 px no tier title row overflows or takes more than two lines, its name and its keys (that no box spills past the edge is layout-overflow.spec.mjs).
test('no tier wears a mark after 1600 s of the same body, and at 320 px no title row overflows', async ({ page, wvw }) => {
  await page.goto(wvw.url);
  await expect(page.locator('#standingsGridNA > .standing-match').first()).toBeVisible();
  await wvw.settle();
  expect(await page.locator('.tier-map-badge').count(), 'tiers wearing the swords badge before the gap').toBeGreaterThan(0);
  await page.evaluate(() => localStorage.removeItem('wvw-fight-v1'));
  await awayAndBack(page, wvw, 1600000);
  await expect(page.locator('.tier-map-badge'), 'tiers wearing a mark after 1600 s of the same body').toHaveCount(0);
  await wvw.settle();
  expect(await page.locator('.standing-match').count(), 'tiers in the standings').toBeGreaterThan(0);
  await phone(page, 320, { exact: false });
  await wvw.settle();
  const spill = await page.evaluate(() => ({
    rows: [...document.querySelectorAll('.standing-match-title')].filter(t => t.scrollWidth > t.clientWidth).length,
    // The name's line and the keys' under it: 28 px each, 5 apart.
    tall: [...document.querySelectorAll('.standing-match-title')].filter(t => t.offsetHeight > 61).length,
  }));
  expect(spill, 'at 320 px: title rows overflowing, titles of more than two lines').toEqual({ rows: 0, tall: 0 });
});

// A refresh that skips (a popover open) is not counted by the scheduler, so closing the popover runs it. Reads of
// the game's list (ids=all) are the refreshes. That one that ran is counted is tests/unit/page/api.test.mjs
// (schedulePeriodicRefresh).
const LIST = /\/wvw\/matches\?ids=all$/;
test.describe('the standings tick', () => {
  test.use({ clock: 'playwright', reducedMotion: 'reduce' });

  test('a skipped refresh does not spend its turn', async ({ page, wvw }) => {
    await load(page, wvw);
    const { button } = await firstTier(page);
    await openMap(page, wvw, button);
    const asked = matchReads(page);
    await jump(page, wvw, 5 * MIN + 3000, { times: 5 });
    expect(asked.filter(u => LIST.test(u)), 'list reads over a tick with a map open').toEqual([]);
    await page.keyboard.press('Escape');
    await expect(page.locator('.info-popover')).toHaveCount(0);
    await expect.poll(() => asked.filter(u => LIST.test(u)).length, { message: 'list reads when the map closes after the skip' }).toBe(1);
    await wvw.settle();
    expect(asked.filter(u => LIST.test(u)).length, 'one list read, not two').toBe(1);
  });
});
