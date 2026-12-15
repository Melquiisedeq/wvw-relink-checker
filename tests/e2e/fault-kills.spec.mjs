// /api down so that the page falls back to the sheets.
import { test, expect } from './support/fixtures.mjs';
import { answer, fail, stall } from './support/faults.mjs';
import { firstTier, load, openMap, play } from './support/steps.mjs';
import { allQuietNow, askKills, forgetCommunityGuilds, quietFor } from './support/page.mjs';
import { killRows, playing, visible } from './support/scenarios.mjs';

test.use({ viewport: { width: 1280, height: 800 } });

// Only our /api/kills out, /api/relink answering: the kill history comes from the sheet,
// and a map shows its age from it, amber, as with /api/kills.
test('only /api/kills down: the sheet still gives the history, and the map its age', async ({ page, wvw }) => {
  let target;
  const sheet = await answer(page, /^https:\/\/docs\.google\.com\/spreadsheets\/.*sheet=kills/, async () => {
    const rows = await killRows(page, target, 7 * 60000);
    return rows.map(r => r.join(',')).join('\n');
  }, { contentType: 'text/csv', noStore: false });
  const relink = [];
  page.on('response', r => { if (/^http:\/\/127\.0\.0\.1:\d+\/api\/relink$/.test(r.url())) relink.push(r.status()); });
  await load(page, wvw);
  const tier = await firstTier(page);
  target = tier.id;
  const down = await fail(page, wvw, /^http:\/\/127\.0\.0\.1:\d+\/api\/kills$/);
  await allQuietNow(page);
  await askKills(page, { stale: true });
  expect(relink, 'answers of /api/relink, which stayed up').toContain(200);
  expect(down.reads, 'reads of /api/kills that failed').toBeGreaterThan(0);
  expect(sheet.reads, 'reads of the sheet instead').toBeGreaterThan(0);
  expect(await quietFor(page, tier.id), 'the match backdated by the sheet\'s history')
    .toBeGreaterThanOrEqual(6 * 60000);
  await openMap(page, wvw, tier.button);
  await expect(page.locator('.info-popover .wvw-plot-wrap .wvw-hud-ago'), 'the map opens amber, from the sheet').toHaveText(/^⚠ data from /);
  await expect(page.locator('.info-popover .wvw-plot-wrap .wvw-hud-big')).toHaveText('–');
  await wvw.settle();
});

// A sheet that never answers: the page ends the read itself at REQUEST_TIMEOUT_MS (js/config.js) and
// carries on as it does when the read fails (for the kill history: maps-early.test.mjs, getKillSheet).
test.describe('a sheet that never answers', () => {
  test.use({ clock: 'playwright' });
  const pastDeadline = (page) => page.clock.runFor(11 * 1000);

  test('the community guild list: the popover says it could not load, and opens with the list the next time', async ({ page, wvw }) => {
    const silent = await stall(page, /^https:\/\/docs\.google\.com\/spreadsheets\/.*sheet=SoloGuilds/);
    await load(page, wvw);
    await forgetCommunityGuilds(page);
    const btn = page.locator('.server-guilds-btn').locator('visible=true').first();
    const body = page.locator('.info-popover--guilds');
    await btn.click();
    await expect(body).toContainText('Loading community list');
    await expect.poll(() => silent.reads, { message: 'the read went out and got no answer' }).toBe(1);
    await pastDeadline(page);
    await expect(body, 'the message once the deadline passed').toContainText("Couldn't load the community guild list right now.");
    await btn.click();
    await btn.click();
    await expect(page.locator('.info-popover--guilds .guild-line').first(), 'the next opening reads again and lists').toBeVisible();
  });
});

// Both sources of the kill history down while the page loads (a tab reopened before the network), then back: the
// tab shown and the network returning each ask at once, and the Hottest fight counts without a map opened
// (js/maps-early.js, askKillSheetBack). The retry timer is maps-early.test.mjs's.
test.describe('the kill history down at the load, then back', () => {
  test.use({ clock: 'playwright', locale: 'en-US', timezoneId: 'UTC', reducedMotion: 'reduce', timeline: playing(40) });

  test('the tab shown and the network back ask for the history at once, and the Hottest fight counts', async ({ page, wvw }) => {
    const own = await fail(page, wvw, /\/api\/kills$/);
    const sheet = await fail(page, wvw, /^https:\/\/docs\.google\.com\/spreadsheets\/.*sheet=kills/);
    await load(page, wvw);
    const panel = page.getByRole('region', { name: /^Highlights, / });
    const wait = panel.getByText(/^Counting since .* · ready about \d\d:\d\d [AP]M$/);
    const hot = panel.getByRole('button', { name: /^Hottest fight, .* kills per 10 minutes on / });
    await play(page, 60e3);
    await expect(wait, 'the state: the tile waits, the history out').toHaveCount(1);
    const before = own.reads;
    expect(before + sheet.reads, 'the state: both sources were asked and refused').toBeGreaterThan(1);
    await visible(page);
    await play(page, 1e3);
    expect(own.reads, 'the tab shown asked at once, the retry not yet due').toBeGreaterThan(before);
    own.off();
    sheet.off();
    await page.context().setOffline(true);
    await page.context().setOffline(false);
    await play(page, 2e3);
    await expect(hot, 'the network back asked, and the tile counts from the history').toBeVisible();
    await expect(wait, 'no wait is promised any more').toHaveCount(0);
  });
});
