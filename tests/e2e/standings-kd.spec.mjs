// The "This skirmish" tab of a team's K/D window (js/stat-popovers.js renderMapKdPopoverContent): it opens on the week,
// turns with the skirmish while open, and its tabs never leave the finger. Its counts and words are the rules'
// (tests/unit/page/skirmish-kd.test.mjs).
import { test, expect } from './support/fixtures.mjs';
import { gw2 } from './support/gw2.mjs';
import { FOCUS } from './support/scenarios.mjs';
import { pushedPage } from './support/steps.mjs';

const FIGHTS = { kills: { Center: [13, 14, 12], BlueHome: [3, 2, 1] }, deaths: { Center: [14, 12, 13], BlueHome: [2, 3, 1] } };
const QUIET = { kills: {} };
const pop = page => page.locator('.info-popover');
const tab = (page, name) => pop(page).getByRole('tab', { name });
const figures = page => pop(page).locator('.pop-figure-value').allTextContents();
const open = page => page.locator(`.standing-match[data-match-id="${FOCUS}"] .side-red .map-kd-btn`).click();

test.describe('the skirmish turns under the open window', () => {
  // The recorded skirmish ends 105 min after the recording: the 5th minute of the open window.
  test.use({ origin: 'https://wvwrelink.com', clock: 'playwright', locale: 'en-US', timezoneId: 'America/Sao_Paulo', viewport: { width: 360, height: 800 },
    timeline: gw2.match(FOCUS).advance(100, FIGHTS).pageOpens().advance(8, QUIET).advance(6, FIGHTS) });
  test('opens on the week, shows the skirmish, and starts over at the turn with its tabs in place', async ({ page, wvw }) => {
    const minutes = await pushedPage(page, wvw);
    await minutes(1);
    await open(page);
    await expect(tab(page, 'Week')).toHaveAttribute('aria-selected', 'true');
    const week = await figures(page);
    const top = () => tab(page, 'This skirmish').evaluate(e => e.getBoundingClientRect().top);
    const at = await top();
    await tab(page, 'This skirmish').click();
    await expect(pop(page).getByRole('tabpanel', { name: 'This skirmish' })).toContainText('this skirmish’s fighting');
    const [kills, deaths] = (await figures(page)).map(n => Number(n.replace(/,/g, '')));
    expect(kills, 'a part of the week').toBeGreaterThan(0);
    expect(kills).toBeLessThan(Number(week[0].replace(/,/g, '')));
    expect(deaths).toBeGreaterThan(0);
    expect(await top(), 'the tabs, the skirmish picked').toBe(at);
    await minutes(7);
    await expect(pop(page)).toContainText('No kills or deaths yet this skirmish.');
    expect(await figures(page), 'no row of zeros').toEqual([]);
    expect(await top(), 'the tabs, at the turn').toBe(at);
    await minutes(4);
    await expect(pop(page).locator('.pop-kd-row')).toHaveCount(4);
    expect(Number((await figures(page))[0]), 'the new skirmish alone').toBeLessThan(kills);
    await tab(page, 'This skirmish').press('ArrowLeft');
    await expect(tab(page, 'Week')).toBeFocused();
    await expect(pop(page)).toContainText('this week’s fighting');
  });
});

test.describe('the game stops before the turn, the window open', () => {
  // The count of a skirmish seen from its start, on a small phone with the text enlarged; the body on screen stays the last.
  test.use({ origin: 'https://wvwrelink.com', clock: 'playwright', locale: 'en-US', timezoneId: 'America/Sao_Paulo', viewport: { width: 277, height: 615 },
    timeline: gw2.match(FOCUS).advance(222, FIGHTS).pageOpens().advance(1, FIGHTS).freeze(20) });
  test('past the turn it says since when it counts, inside the window', async ({ page, wvw }) => {
    const minutes = await pushedPage(page, wvw);
    await minutes(1);
    await open(page);
    await tab(page, 'This skirmish').click();
    const since = pop(page).locator('.trend-count');
    await expect(since).toHaveText('');
    await minutes(4);
    await expect(since).toHaveText('since 03:00 PM');
    expect(await since.evaluate(e => e.scrollWidth - e.clientWidth), 'px of the hour past its place').toBe(0);
    expect(await since.evaluate(e => Math.round(e.getBoundingClientRect().right - document.querySelector('#kdPanel').getBoundingClientRect().right)), 'px past the numbers under it').toBeLessThanOrEqual(0);
  });
});

test.describe('the game stands still over the turn', () => {
  // From 8 min before it to 12 min after; a small phone with the text enlarged.
  test.use({ origin: 'https://wvwrelink.com', clock: 'playwright', locale: 'en-US', timezoneId: 'America/Sao_Paulo', viewport: { width: 277, height: 615 },
    timeline: gw2.match(FOCUS).advance(216, FIGHTS).pageOpens().advance(1, FIGHTS).freeze(20).advance(4, FIGHTS) });
  test('the skirmish counted late is marked, inside the window, and the week is not', async ({ page, wvw }) => {
    const minutes = await pushedPage(page, wvw);
    await minutes(24);
    await open(page);
    const since = pop(page).locator('.trend-count');
    await tab(page, 'This skirmish').click();
    await expect(since).toHaveText('⚠ since 05:13 PM');
    await expect(since).toHaveCSS('color', 'rgb(255, 179, 71)');
    expect(await since.evaluate(e => e.scrollWidth - e.clientWidth), 'px of the hour past its place').toBe(0);
    expect(await since.evaluate(e => Math.round(e.getBoundingClientRect().right - document.querySelector('#kdPanel').getBoundingClientRect().right)), 'px past the numbers under it').toBeLessThanOrEqual(0);
    await tab(page, 'Week').click();
    await expect(since).toHaveText('');
    await expect(since).not.toHaveCSS('color', 'rgb(255, 179, 71)');
  });
});
