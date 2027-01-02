// The Activity window's "By hour" tab (js/by-hour.js): read on its first pick, the hours a tap reads, and what stands in
// its place without the numbers. The rates and what counts are by-hour.test.mjs's (tests/unit/page).
import { test, expect } from './support/fixtures.mjs';
import { fail, hold } from './support/faults.mjs';
import { FOCUS, playing } from './support/scenarios.mjs';
import { load } from './support/steps.mjs';

test.use({ viewport: { width: 360, height: 740 }, hasTouch: true, isMobile: true, locale: 'en-US', timezoneId: 'America/Sao_Paulo', reducedMotion: 'reduce' });

const FOUGHT = /\/api\/fought\/1$/;
async function openActivity(page, wvw) {
  await load(page, wvw);
  await page.locator(`.standing-match[data-match-id="${FOCUS}"] .activity-info-btn`).first().tap();
  const pop = page.locator('.info-popover');
  await expect(pop.getByText('Tier total')).toBeVisible();
  return { pop, tab: (name) => pop.getByRole('tab', { name, exact: true }) };
}

test.describe('on the last day of the week', () => {
  test.use({ timeline: playing() });

  test('By hour is read on its first pick alone, opens on the hours of now, and a tap reads other hours, with the window in its place', async ({ page, wvw }) => {
    const asked = [];
    page.on('request', (r) => { if (FOUGHT.test(r.url())) asked.push(r.url()); });
    const { pop, tab } = await openActivity(page, wvw);
    const place = async () => { const b = await pop.boundingBox(); return [Math.round(b.y), Math.round(b.height)]; };
    const before = await place();
    expect(asked, 'nothing read for the Week tab').toEqual([]);

    const answered = page.waitForResponse(FOUGHT);
    await tab('By hour').tap();
    const { matches } = await (await answered).json();
    // The recording is of 16:15 UTC, 1:15 PM in São Paulo.
    const hours = pop.getByRole('slider', { name: 'Hours to read' });
    await expect(pop.getByText('1 PM–3 PM', { exact: true })).toBeVisible();
    expect(await place(), 'the tabs stay under the finger').toEqual(before);

    // 21:00 in São Paulo is midnight UTC: the 12th skirmish of each of NA's days.
    const nights = matches.find((m) => m.id === FOCUS).skirmishes.filter(([n]) => n % 12 === 0);
    const counted = nights.reduce((a, s) => a + s[2] - s[1], 0) / 3600;
    expect(counted, 'nights cut short').toBeLessThan(nights.length * 2);
    const rates = [3, 4, 5].map((i) => Math.round(nights.reduce((a, s) => a + s[i] + s[i + 3], 0) / counted).toLocaleString('en-US'));
    expect(new Set(rates).size, 'three numbers to tell apart').toBe(3);
    await pop.locator('.hour-col').nth(8).tap();
    await expect(pop.getByText('9 PM–11 PM', { exact: true })).toBeVisible();
    await expect(hours).toHaveAttribute('aria-valuetext', new RegExp(`^9.PM–11.PM: \\D+${rates[0]}, \\D+${rates[1]}, \\D+${rates[2]}$`));
    for (const n of rates) await expect(pop.getByText(n, { exact: true })).toBeVisible();

    const paints = () => pop.locator('.hour-bars span').evaluateAll((all) => all.map((el) => getComputedStyle(el).backgroundColor));
    const own = await paints();
    await page.emulateMedia({ forcedColors: 'active' });
    expect(await paints(), "high contrast leaves the bars the teams' colours").toEqual(own);
    await page.emulateMedia({ forcedColors: 'none' });

    await hours.focus();
    await page.keyboard.press('ArrowRight');
    await expect(pop.getByText('11 PM–1 AM', { exact: true })).toBeVisible();

    await tab('Week').tap();
    await expect(pop.getByText('Tier total')).toBeVisible();
    expect(await place()).toEqual(before);
    await tab('By hour').tap();
    await expect(pop.getByText('1 PM–3 PM', { exact: true })).toBeVisible();
  });
});

test.describe('with less than a day counted', () => {
  test.use({ timeline: playing().foughtFrom(72) });

  test('By hour says why it has no chart, and a read that failed is asked again on a tap of the same tab, the Week tab as it was', async ({ page, wvw }) => {
    const down = await fail(page, wvw, FOUGHT);
    const { pop, tab } = await openActivity(page, wvw);
    await tab('By hour').tap();
    const failed = pop.getByText("Couldn't load, try again");
    await expect(failed).toBeVisible();
    await tab('Week').tap();
    await expect(pop.getByText('Tier total')).toBeVisible();
    await tab('By hour').tap();
    await expect(failed).toBeVisible();
    down.off();
    await tab('By hour').tap();
    const note = pop.getByText(/^Not enough numbers yet\./);
    await expect(note).toBeVisible();
    const middle = async (loc) => { const box = await loc.boundingBox(); return box.y + box.height / 2; };
    expect(Math.abs(await middle(note) - await middle(pop.getByRole('tabpanel'))), 'the words in the middle of the space').toBeLessThan(3);
    await expect(pop.locator('.hour-col')).toHaveCount(0);

    // Back on Week with the answer still out: it is not drawn over it.
    const release = await hold(page, FOUGHT);
    const again = await openActivity(page, wvw);
    await again.tab('By hour').tap();
    await expect.poll(() => release.reads).toBe(1);
    await again.tab('Week').tap();
    const answered = page.waitForResponse(FOUGHT);
    release();
    await answered;
    await wvw.settle();
    await expect(again.pop.getByText('Tier total')).toBeVisible();
  });
});
