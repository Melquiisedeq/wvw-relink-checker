// The Hottest fight when the kill history is out (/api/kills and the spreadsheet fail) and only our copy of the
// game's matches answers: the copy's readings fill the page's own log, so the tile counts by the time it promised
// (js/maps-early.js, recordFightSamples).
import { test, expect } from './support/fixtures.mjs';
import { fail } from './support/faults.mjs';
import { load, jump } from './support/steps.mjs';
import { MIN, playing } from './support/scenarios.mjs';

test.describe.configure({ timeout: 4 * 60 * 1000 });
test.use({ viewport: { width: 1280, height: 800 }, clock: 'playwright', locale: 'en-US', timezoneId: 'UTC', reducedMotion: 'reduce', timeline: playing(40) });

const panel = page => page.getByRole('region', { name: /^Highlights, / });

test('the kill history out, the copy in date: the Hottest fight counts by the "ready about" time it showed', async ({ page, wvw }) => {
  await fail(page, wvw, /\/api\/kills$/);
  await fail(page, wvw, /^https:\/\/docs\.google\.com\//);
  await load(page, wvw);
  const hot = panel(page).getByRole('button', { name: /^Hottest fight/ });
  const wait = panel(page).getByText(/^Counting since .* · ready about \d\d:\d\d [AP]M$/);
  // The tile paints on the first minute's cycle; half a minute a step keeps the wait short.
  await expect.poll(async () => { await jump(page, wvw, 30e3); return wait.count(); }, { message: 'the state: the tile promises a time', intervals: [1] }).toBe(1);
  const [, hh, mm, ap] = (await wait.innerText()).match(/ready about (\d\d):(\d\d) ([AP]M)$/);
  const day = new Date(await wvw.now());
  const ready = Date.UTC(day.getUTCFullYear(), day.getUTCMonth(), day.getUTCDate(), (Number(hh) % 12) + (ap === 'PM' ? 12 : 0), Number(mm));
  const left = ready - await wvw.now();
  expect(left, 'the state: the promise is about ten minutes ahead').toBeGreaterThan(5 * MIN);
  await jump(page, wvw, left + 30e3, { times: Math.ceil((left + 30e3) / 30e3) });
  await expect(hot, 'the tile counted by the promised time').toBeVisible();
});
