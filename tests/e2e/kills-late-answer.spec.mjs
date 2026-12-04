// An answer of /api/kills that reaches the page hours after it was asked for (a frozen tab, a computer asleep) counts from
// the ask, not from its arrival: the page asks again, and the Hottest fight takes the new history (js/maps-early.js, getKillSheet).
import { test, expect } from './support/fixtures.mjs';
import { FOCUS, HOUR, playing } from './support/scenarios.mjs';
import { loadNow, loadSettled } from './support/page.mjs';
import { recording } from './support/recordings.mjs';

test.use({ viewport: { width: 1280, height: 800 }, clock: 'playwright', timeline: playing(400) });

const KILLS = /\/api\/kills$/;
const panel = page => page.getByRole('region', { name: /^Highlights, / });

test('an answer of /api/kills held for 5 hours is not taken as new: the page asks again and the Hottest fight counts', async ({ page, wvw }) => {
  const stale = [[recording().recordedAt, FOCUS, 0, 0, 0, 0]];
  let answerFirst;
  const gate = new Promise(go => { answerFirst = go; });
  let reads = 0, held = false;
  await page.route(KILLS, async route => {
    reads++;
    if (held) return route.fallback();
    held = true;
    await gate;
    await route.fulfill({ status: 200, contentType: 'application/json', headers: { 'Access-Control-Allow-Origin': '*', 'Cache-Control': 'no-store' }, body: JSON.stringify({ rows: stale }) });
  });
  await page.goto(wvw.url);
  await expect(page.locator('#standingsGridNA > .standing-match')).toHaveCount(wvw.tiers.NA);
  await expect.poll(() => reads, { message: 'the first read of /api/kills, held' }).toBe(1);

  await wvw.skew(5 * HOUR);
  answerFirst();
  await wvw.settle();
  await loadNow(page);
  await loadSettled(page);
  await expect.poll(() => reads, { message: 'a second read: the held answer was not new' }).toBeGreaterThan(1);
  await wvw.settle();
  await expect(panel(page).getByRole('button', { name: /^Hottest fight, NA · T\d: [\d,]+ kills per 10 minutes on / }),
    'the Hottest fight counts from the new answer').toBeVisible();
  await expect(panel(page).getByText(/Counting since|Not enough kill data/)).toHaveCount(0);
});
