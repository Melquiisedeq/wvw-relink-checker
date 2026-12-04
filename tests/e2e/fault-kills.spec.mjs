// /api down so that the page falls back to the sheets.
import { test, expect } from './support/fixtures.mjs';
import { answer, fail, stall } from './support/faults.mjs';
import { firstTier, load, openMap } from './support/steps.mjs';
import { allQuietNow, askKills, forgetCommunityGuilds, quietFor } from './support/page.mjs';
import { killRows } from './support/scenarios.mjs';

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
