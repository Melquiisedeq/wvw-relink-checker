// The relink bar's blocks explain themselves on a tap and from the keyboard (js/dom.js, js/relink.js): the
// sentence of their `title` in one bubble, read out by a live region, closed by a second tap, a tap elsewhere,
// Esc, Tab away and the bar's own redraw. Where the bubble sits, every edge of it, is
// tests/unit/page/explain-tip.test.mjs; the tier arrow's bubble is standings-vp.spec.mjs.
import { test, expect } from './support/fixtures.mjs';
import { relinkWorld } from './support/steps.mjs';
import { fail } from './support/faults.mjs';
import { HOUR, MIN } from './support/scenarios.mjs';

const DAY = 24 * HOUR;
// Past each whole minute, so a countdown does not tip over while a test works.
const S = 45 * 1000;
const RESET = 'NA: Sat 02:00 AM\nEU: Fri 06:00 PM (your time)\n\nWhen the current matchups end and every tier is redrawn for the week ahead. Weekly — the relink that rebuilds the teams themselves is monthly.';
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

test('a tap on a block opens its sentence under the stacked blocks, the block outlined, inside a 320 px screen, one bubble at a time', async ({ page, wvw }) => {
  await open(page, wvw);
  const [reset, lockout] = [block(page, /Next Reset/), block(page, /Season Lockout/)];
  await reset.tap();
  await expect(bubble(page, RESET)).toBeVisible();
  await expect(reset).toHaveAttribute('aria-expanded', 'true');
  await expect(reset).toHaveCSS('outline-style', 'solid');
  await expect(lockout).toHaveCSS('outline-style', 'none');
  const [last, t] = [await lockout.boundingBox(), await page.locator('.explain-tip').boundingBox()];
  expect(t.y, 'under the last block, the other countdown in sight').toBeGreaterThanOrEqual(last.y + last.height + 7);
  expect(t.x, '8 px from the left edge at least').toBeGreaterThanOrEqual(8);
  expect(t.x + t.width, '8 px from the right edge at least').toBeLessThanOrEqual(312);
  await lockout.tap();
  await expect(bubble(page, LOCKOUT)).toBeVisible();
  await expect(bubble(page, RESET), 'the first one closed').toHaveCount(0);
  await expect(reset).toHaveAttribute('aria-expanded', 'false');
  await expect(reset).toHaveCSS('outline-style', 'none');
  await expect(lockout).toHaveCSS('outline-style', 'solid');
  await page.setViewportSize({ width: 461, height: 700 });
  await expect(lockout, 'side by side: the bubble touches its block, no outline').toHaveCSS('outline-style', 'none');
  await expect(bubble(page, LOCKOUT)).toBeVisible();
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
  // The bubble covers what is under the blocks at this width: the tap goes to the page's margin below it.
  const tip = await page.locator('.explain-tip').boundingBox();
  await page.touchscreen.tap(4, tip.y + tip.height + 20);
  await expect(bubble(page, RESET), 'a tap elsewhere').toHaveCount(0);
  await expect(reset, 'its outline with it').toHaveCSS('outline-style', 'none');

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
  await expect(block(page, /Next Reset/), 'the keyboard\'s ring, not the open block\'s outline').toHaveCSS('outline-width', '2px');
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

test.describe('the reset on the visitor\'s clock', () => {
  test.use({ timezoneId: 'America/Sao_Paulo' });
  const row = (page, region) => page.locator(`#resetRow${region}`);
  const relink = page => page.locator('#nextRelink');
  const toggle = page => page.getByRole('button', { name: 'WvW reset times' });
  const box = page => page.locator('#resetTimes');
  const shut = async (page, why) => {
    await expect(box(page), why).toBeHidden();
    await expect(toggle(page), why).toHaveAttribute('aria-expanded', 'false');
  };
  const opened = async (page, why) => {
    await expect(box(page), why).toBeInViewport({ ratio: .99 });
    await expect(toggle(page), why).toHaveAttribute('aria-expanded', 'true');
  };

  test('a tap on Next Reset opens each region\'s hour before the sentence, and the footer\'s block, closed until asked, tells them and the relink, in the columns\' order', async ({ page, wvw }) => {
    await open(page, wvw);
    await shut(page, 'closed as the page opens');
    await block(page, /Next Reset/).tap();
    await expect(page.locator('.explain-tip')).toHaveText(/^NA: Fri 11:00\sPM\nEU: Fri 03:00\sPM \(your time\)\n\nWhen the current matchups end/,
      { useInnerText: true });
    await page.keyboard.press('Escape');
    // At the foot of the screen, where opening would leave the block below the fold.
    await toggle(page).evaluate(el => el.scrollIntoView({ block: 'end' }));
    await expect(box(page)).not.toBeInViewport();
    await toggle(page).tap();
    await opened(page, 'a tap opens it, brought on screen');
    await expect(row(page, 'NA')).toHaveText(/^NA Saturday 02:00 UTC Fri 11:00\sPM your time$/);
    await expect(row(page, 'EU')).toHaveText(/^EU Friday 18:00 UTC Fri 03:00\sPM your time$/);
    const [na, eu] = [MONTH.assign.na, MONTH.assign.eu].map(ms => new Date(wvw.opensAt + ms)
      .toLocaleDateString('en-US', { timeZone: 'America/Sao_Paulo', month: 'short', day: 'numeric' }));
    await expect(relink(page)).toHaveText(`Next relink: NA ${na} · EU ${eu}`);
    const rows = page.locator('.reset-row > b');
    await expect(rows).toHaveText(['NA', 'EU']);
    await page.locator('.rail-swap').first().click();
    await expect(rows).toHaveText(['EU', 'NA']);
    await expect(relink(page)).toHaveText(`Next relink: EU ${eu} · NA ${na}`);
    await toggle(page).tap();
    await shut(page, 'a second tap closes it');
    await page.locator('.rail-swap').first().click();
    await expect(rows, 'kept up to date while closed').toHaveText(['NA', 'EU']);
    for (const key of ['Enter', 'Space']) {
      await toggle(page).press(key);
      await opened(page, `${key} opens it`);
      await toggle(page).press(key);
      await shut(page, `${key} closes it`);
    }
  });

  test('with the relink timer failing, the relink line stays out and the hours stay', async ({ page, wvw }) => {
    await relinkWorld(page, wvw, MONTH);
    await fail(page, wvw, /\/wvw\/timers\/teamAssignment/);
    await page.goto(wvw.url);
    await wvw.settle();
    await toggle(page).tap();
    await opened(page, 'open, so that the relink line can be seen missing');
    await expect(row(page, 'NA')).toHaveText(/Saturday 02:00 UTC Fri 11:00\sPM your time$/);
    await expect(row(page, 'EU')).toHaveText(/Friday 18:00 UTC Fri 03:00\sPM your time$/);
    await expect(relink(page)).toBeHidden();
  });
});

test.describe('the reset times without JavaScript', () => {
  // Wider than the stacked footer, where the links share the button's line.
  test.use({ javaScriptEnabled: false, viewport: { width: 1280, height: 700 } });

  test('the block is open under its title, with no button', async ({ page, wvw }) => {
    await page.goto(wvw.url);
    const title = page.getByRole('heading', { name: 'WvW reset times' });
    await expect(title).toBeVisible();
    await title.scrollIntoViewIfNeeded();
    expect((await title.boundingBox()).width, 'the title is on screen, not only read out').toBeGreaterThan(100);
    await expect(page.locator('#resetRowNA')).toContainText('Saturday 02:00 UTC');
    await expect(page.locator('#resetRowNA')).toBeVisible();
    await expect(page.locator('#resetToggle')).toBeHidden();
    const rule = await page.locator('.gw2-band-links a').first().evaluate(a => getComputedStyle(a, '::before').display);
    expect(rule, 'no separator ahead of the first link').toBe('none');
  });
});
