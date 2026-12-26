// What is new in the game updates: a line /api/notes lists that this browser had not seen carries a "New" badge,
// lights a dot on another filter that draws it and the bell in the panel's header, and, with the panel off screen,
// a pill at the top that brings it; all of it goes once the line has been on screen for 2 s, and stays gone. The
// rule's variants are in tests/unit/page/news-new.test.mjs. Every answer here is served by the spec, shaped as the
// Worker serves it (worker/notes.mjs, publish).
import { test, expect } from './support/fixtures.mjs';
import { iso, stopClock } from './support/steps.mjs';
import { hidden, visible } from './support/scenarios.mjs';
import { countSheens } from './support/page.mjs';

const WIKI = 'https://wiki.guildwars2.com/wiki/';
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const DAY = 864e5;
const MIN = 60000;

// A line as the Worker serves it, `ago` days before the page opens.
const line = (opens, ago, text, type, extra = {}) => {
  const day = iso(opens - ago * DAY).slice(0, 10);
  const d = new Date(opens - ago * DAY);
  return {
    day, update: `Update - ${MONTHS[d.getUTCMonth()]} ${d.getUTCDate()}, ${d.getUTCFullYear()}`,
    section: 'World vs. World', sub: '', text, type, hotfix: false, page: `${WIKI}Game_updates/${day}`, link: null, ...extra,
  };
};
// What the visitor saw before: a rule as the lead, a reward and a fix a few days back.
const seenBefore = opens => [
  line(opens, 3, 'Keep waypoints now stay open for 30 seconds after the objective becomes contested.', 'wvw_rule'),
  line(opens, 5, 'Reward tracks now give a second chest at tier 3.', 'reward'),
  line(opens, 5, 'Fixed an issue that caused the Example Borderlands garrison gate to stay closed after a capture.', 'bug', { section: 'Bug Fixes' }),
];
const FIX = 'Fixed an issue that caused the Example camp to stay neutral after a capture.';
const FIX2 = 'Fixed an issue that caused the Example tower lord to reset its health after a capture.';
const RULE = 'Siege golems now take part in the War Score of the objective they were built in.';
const fix = opens => line(opens, 1, FIX, 'bug', { section: 'Bug Fixes' });
const rule = opens => line(opens, 1, RULE, 'wvw_rule');
const fix2 = opens => line(opens, 1, FIX2, 'bug', { section: 'Bug Fixes' });

// /api/notes answers `served.notes` at each read; `served.reads` counts them.
async function serveNotes(page, notes) {
  const served = { notes, reads: 0 };
  await page.route('**/api/notes', async route => {
    served.reads += 1;
    await route.fulfill({ contentType: 'application/json', body: JSON.stringify({ v: 'a'.repeat(16), wiki: 1, notes: served.notes }) });
  });
  return served;
}
const panel = page => page.getByRole('region', { name: 'Game updates for WvW' });
const badge = scope => scope.getByText('New', { exact: true });
const bell = page => panel(page).locator('.news-src').getByText('(new)');
const pill = page => page.getByRole('button', { name: /^New game update/ });
// `row` on screen, then its 2 s: `gone` goes.
const seenAfter = async (page, row, gone) => {
  await expect(row).toBeInViewport({ ratio: 0.5 });
  await page.clock.runFor(2000);
  await expect(gone).toHaveCount(0);
};
// Read once, the moment `row` is drawn: the clock flows, and a line on screen for 2 s would lose its badge.
const badgesWith = async (p, row) => { await expect(row).toBeVisible(); return badge(p).count(); };

test.describe('at 1280 px', () => {
  test.use({ viewport: { width: 1280, height: 800 }, clock: 'playwright' });

  test('a new fix: dot, bell and badge agree across the filters; seen for 2 s they all go and stay gone, through an answer that leaves it out', async ({ page, wvw }) => {
    const served = await serveNotes(page, seenBefore(wvw.opensAt));
    await page.goto(wvw.url);
    const p = panel(page);
    // The first visit: nothing is new.
    expect(await badgesWith(p, p.getByRole('button', { name: 'Fixes' }))).toBe(0);
    await expect(bell(page)).toHaveCount(0);
    await expect(p.getByRole('button', { name: 'Fixes (new)' })).toHaveCount(0);

    served.notes = [fix(wvw.opensAt), ...seenBefore(wvw.opensAt)];
    await page.reload();
    // WvW never draws a fix: the dots and the bell say where it is.
    await expect(p.getByRole('button', { name: 'All (new)' })).toBeVisible();
    await expect(p.getByRole('button', { name: 'Fixes (new)' })).toBeVisible();
    await expect(p.getByRole('button', { name: 'WvW', exact: true })).toHaveAttribute('aria-pressed', 'true');
    await expect(bell(page)).toHaveCount(1);
    await expect(badge(p)).toHaveCount(0);

    // A glimpse in All, under 2 s, then Fixes: the line is still new there, with its dot and the bell.
    await stopClock(page, wvw);
    await p.getByRole('button', { name: 'All (new)' }).click();
    const row = p.locator('.news-r').filter({ hasText: FIX });
    await expect(badge(row)).toBeVisible();
    await expect(p.getByRole('button', { name: 'Fixes (new)' })).toBeVisible();
    await page.clock.runFor(500);
    await p.getByRole('button', { name: 'Fixes (new)' }).click();
    await expect(badge(row)).toBeVisible();
    await expect(p.getByRole('button', { name: 'All (new)' })).toBeVisible();
    await expect(bell(page)).toHaveCount(1);

    await page.clock.resume();
    await seenAfter(page, row, badge(p));
    await expect(p.getByRole('button', { name: 'All', exact: true })).toBeVisible();
    await expect(p.getByText('(new)')).toHaveCount(0);
    await page.reload();
    expect(await badgesWith(p, p.locator('.news-r').filter({ hasText: FIX })), 'the badge back after a reload').toBe(0);
    await expect(p.getByText('(new)')).toHaveCount(0);

    // An answer that leaves the line out (the Worker holding a hotfix's line back again), then the line back
    // beside a new one: only the new one is new.
    served.notes = seenBefore(wvw.opensAt);
    await page.reload();
    await expect(p.getByRole('button', { name: 'Fixes', exact: true })).toBeVisible();
    served.notes = [fix(wvw.opensAt), fix2(wvw.opensAt), ...seenBefore(wvw.opensAt)];
    await page.reload();
    await expect(p.getByRole('button', { name: 'Fixes', exact: true })).toHaveAttribute('aria-pressed', 'true');
    const back = p.locator('.news-r').filter({ hasText: FIX });
    await expect(back).toBeVisible();
    expect(await badge(back).count(), 'the line seen, back after an answer without it').toBe(0);
    await expect(badge(p.locator('.news-r').filter({ hasText: FIX2 }))).toBeVisible();
  });

  test('the notes are read again when the tab comes back after 10 min, and a new line shows', async ({ page, wvw }) => {
    const served = await serveNotes(page, seenBefore(wvw.opensAt));
    await page.goto(wvw.url);
    const p = panel(page);
    await expect(p).toBeVisible();
    expect(served.reads).toBe(1);
    served.notes = [rule(wvw.opensAt), ...seenBefore(wvw.opensAt)];
    await hidden(page, wvw, 10 * MIN + 1000);
    await visible(page);
    await expect.poll(() => served.reads).toBe(2);
    await expect(badge(p.locator('.news-lead'))).toBeVisible();
    await expect(p.getByText(RULE.slice(0, -1))).toBeVisible();
    await expect(bell(page)).toHaveCount(1);
  });
});

test.describe('at 360 px, the panel below the fold', () => {
  test.use({ viewport: { width: 360, height: 640 }, clock: 'playwright' });

  // A visit before this one saw the first notes; this one reads them with `fresh` on top.
  const returning = async (page, wvw, fresh) => {
    const served = await serveNotes(page, seenBefore(wvw.opensAt));
    await page.goto(wvw.url);
    await expect(panel(page)).toBeAttached();
    served.notes = [fresh(wvw.opensAt), ...seenBefore(wvw.opensAt)];
    await page.reload();
    return served;
  };

  test('the pill at the top brings the panel, follows the scroll, and goes once the new line is seen', async ({ page, wvw }) => {
    // A fix: WvW, the filter open, does not draw it, so it stays new while the panel is on screen.
    await returning(page, wvw, fix);
    const p = panel(page);
    await expect(pill(page)).toHaveAccessibleName('New game update ↓');
    await expect(pill(page)).toBeInViewport();
    await expect(p).not.toBeInViewport({ ratio: 0.5 });
    await pill(page).click();
    await expect(p).toBeInViewport();
    await expect(pill(page)).toBeHidden();
    await page.evaluate(() => scrollTo(0, 0));
    await expect(pill(page)).toHaveAccessibleName('New game update ↓');
    await pill(page).click();
    await p.getByRole('button', { name: 'Fixes (new)' }).click();
    await seenAfter(page, p.locator('.news-r').filter({ hasText: FIX }), badge(p));
    await page.evaluate(() => scrollTo(0, 0));
    await expect(p).not.toBeInViewport();
    await expect(pill(page)).toBeHidden();
    await expect(bell(page)).toHaveCount(0);
  });

  test('with reduced motion the pill\'s sheen stands still; the new lead it brings goes with no click', async ({ page, wvw }) => {
    const sheens = await countSheens(page);
    await returning(page, wvw, rule);
    await expect(pill(page)).toBeVisible();
    await page.clock.runFor(8500);
    expect(await sheens(), 'the sheen every 4 s without the setting').toBeGreaterThanOrEqual(3);
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.reload();
    await expect(pill(page)).toBeVisible();
    await page.clock.runFor(9000);
    expect(await sheens(), 'the sheen with reduced motion').toBe(0);
    await pill(page).click();
    await seenAfter(page, panel(page).locator('.news-lead'), badge(panel(page)));
    await expect(bell(page)).toHaveCount(0);
  });
});
