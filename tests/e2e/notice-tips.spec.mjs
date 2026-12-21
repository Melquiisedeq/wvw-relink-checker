// The relink bar's blocks explain themselves on a tap and from the keyboard (js/dom.js, js/relink.js): the
// sentence of their `title` in one bubble, read out by a live region, closed by a second tap, a tap elsewhere,
// Esc, Tab away and the bar's own redraw. Where the bubble sits, every edge of it, is
// tests/unit/page/explain-tip.test.mjs; the tier arrow's bubble is standings-vp.spec.mjs.
import { test, expect } from './support/fixtures.mjs';
import { relinkWorld } from './support/steps.mjs';
import { HOUR, MIN } from './support/scenarios.mjs';

const DAY = 24 * HOUR;
// Past each whole minute, so a countdown does not tip over while a test works.
const S = 45 * 1000;
const RESET = 'When the current matchups end and every tier is redrawn for the week ahead. Weekly — the relink that rebuilds the teams themselves is monthly.';
const LOCKOUT = 'The last moment to set your WvW guild. After it passes your team for the next month is fixed and cannot be changed.';
const MONTH = { lockout: 6 * DAY + 6 * HOUR + S, assign: { na: 10 * DAY + S, eu: 10 * DAY - 8 * HOUR + S },
  na: { start: -2 * DAY, end: 3 * DAY + 3 * HOUR + S }, eu: { start: -2 * DAY, end: 3 * DAY + 3 * HOUR + S } };

test.use({ clock: 'playwright', timezoneId: 'UTC', locale: 'en-US', viewport: { width: 320, height: 700 }, hasTouch: true });

const banner = page => page.locator('#relinkBanner');
const block = (page, name) => banner(page).getByRole('button', { name });
const bubble = (page, text) => page.getByRole('status').getByText(text, { exact: true });

async function open(page, wvw, state = MONTH) {
  await relinkWorld(page, wvw, state);
  await page.goto(wvw.url);
  await expect(banner(page)).toBeVisible();
  await wvw.settle();
}

test('a tap on a block opens its sentence under it, inside a 320 px screen, one bubble at a time', async ({ page, wvw }) => {
  await open(page, wvw);
  const reset = block(page, /Next Reset/);
  await reset.tap();
  await expect(bubble(page, RESET)).toBeVisible();
  await expect(reset).toHaveAttribute('aria-expanded', 'true');
  const [b, t] = [await reset.boundingBox(), await bubble(page, RESET).boundingBox()];
  expect(t.y, 'under the block').toBeGreaterThanOrEqual(b.y + b.height);
  expect(t.x, '8 px from the left edge at least').toBeGreaterThanOrEqual(8);
  expect(t.x + t.width, '8 px from the right edge at least').toBeLessThanOrEqual(312);
  // The finger, not `locator.tap()`, which waits for a covered target: the press closes the bubble, the click reaches the block.
  const lockout = await block(page, /Season Lockout/).boundingBox();
  const [x, y] = [lockout.x + lockout.width / 2, lockout.y + lockout.height / 2];
  expect(x >= t.x && x <= t.x + t.width && y >= t.y && y <= t.y + t.height, 'the tapped point is under the bubble').toBe(true);
  await page.touchscreen.tap(x, y);
  await expect(bubble(page, LOCKOUT)).toBeVisible();
  await expect(bubble(page, RESET), 'the first one closed').toHaveCount(0);
  await expect(reset).toHaveAttribute('aria-expanded', 'false');
});

test('a second tap, a tap elsewhere, Esc and Tab away each close it', async ({ page, wvw }) => {
  await open(page, wvw);
  const reset = block(page, /Next Reset/);
  await reset.tap();
  await expect(bubble(page, RESET)).toBeVisible();
  await reset.tap();
  await expect(bubble(page, RESET), 'a second tap').toHaveCount(0);

  await reset.tap();
  await expect(bubble(page, RESET)).toBeVisible();
  // The h1's centre is under the bubble at this width: tap its last pixels, below the bubble's bottom edge.
  const [h1, tip] = [page.getByRole('heading', { level: 1 }), await page.locator('.explain-tip').boundingBox()];
  const box = await h1.boundingBox();
  const y = box.height - 6;
  expect(box.y + y, 'the tapped point is below the bubble').toBeGreaterThan(tip.y + tip.height);
  await h1.tap({ position: { x: box.width / 2, y } });
  await expect(bubble(page, RESET), 'a tap elsewhere').toHaveCount(0);

  await reset.tap();
  await expect(bubble(page, RESET)).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(bubble(page, RESET), 'Esc').toHaveCount(0);
  await expect(reset, 'the focus back on the block').toBeFocused();

  await reset.tap();
  await expect(bubble(page, RESET)).toBeVisible();
  await page.keyboard.press('Tab');
  await expect(block(page, /Season Lockout/)).toBeFocused();
  await expect(bubble(page, RESET), 'Tab to the next block').toHaveCount(0);
  await expect(bubble(page, LOCKOUT), 'and the next one stays shut').toHaveCount(0);
});

test('Tab to a block and Enter or Space opens it, Enter held opens it once', async ({ page, wvw }) => {
  await open(page, wvw);
  await block(page, /Next Reset/).focus();
  // Held: the key's repeats do not turn it off again.
  await page.keyboard.down('Enter');
  await page.keyboard.down('Enter');
  await page.keyboard.up('Enter');
  await expect(bubble(page, RESET)).toBeVisible();
  await page.keyboard.press('Tab');
  await expect(block(page, /Season Lockout/)).toBeFocused();
  await page.keyboard.press(' ');
  await expect(bubble(page, LOCKOUT)).toBeVisible();
  await page.keyboard.press(' ');
  await expect(bubble(page, LOCKOUT), 'Space again closes it').toHaveCount(0);
});

test('the bar redrawn at its minute takes the bubble with it, also when it turns into the Relink bar', async ({ page, wvw }) => {
  await open(page, wvw, { lockout: 1 * MIN + S, assign: { na: 3 * DAY + 18 * HOUR, eu: 3 * DAY + 10 * HOUR } });
  await block(page, /Season Lockout/).tap();
  await expect(bubble(page, LOCKOUT)).toBeVisible();
  await page.clock.fastForward(2 * MIN);
  await expect(banner(page)).toHaveClass(/is-rebuild/);
  await expect(bubble(page, LOCKOUT)).toHaveCount(0);
});

test('a click with no press and no focus, as a screen reader sends it: one bubble, and Esc brings the focus to its block', async ({ page, wvw }) => {
  await open(page, wvw);
  const [reset, lockout] = [block(page, /Next Reset/), block(page, /Season Lockout/)];
  await reset.dispatchEvent('click');
  await expect(bubble(page, RESET)).toBeVisible();
  await lockout.dispatchEvent('click');
  await expect(bubble(page, LOCKOUT)).toBeVisible();
  await expect(bubble(page, RESET), 'the first one closed').toHaveCount(0);
  await expect(banner(page).locator('[aria-expanded="true"]')).toHaveCount(1);
  await expect(lockout).not.toBeFocused();
  await page.keyboard.press('Escape');
  await expect(bubble(page, LOCKOUT)).toHaveCount(0);
  await expect(lockout).toBeFocused();
});

test('the minute\'s redraw keeps the keyboard\'s focus on the same block', async ({ page, wvw }) => {
  await open(page, wvw);
  const lockout = block(page, /Season Lockout/);
  await lockout.focus();
  await lockout.evaluate(e => e.setAttribute('data-before', ''));
  await page.clock.fastForward(60 * 1000);
  await expect(banner(page).locator('[data-before]'), 'the minute drew the bar again').toHaveCount(0);
  await expect(lockout).toBeFocused();
});
