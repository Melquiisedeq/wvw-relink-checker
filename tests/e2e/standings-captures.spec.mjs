// A team's captures of the week (js/captures.js): the button on the card opens them, and what our copy brings is drawn
// under the open window. The sums, the leaders and the notes in place of them are captures.test.mjs's (tests/unit/page).
import { test, expect } from './support/fixtures.mjs';
import { FOCUS, MIN, copyTaken, plainReset, playing } from './support/scenarios.mjs';
import { gw2 } from './support/gw2.mjs';
import { jump, load } from './support/steps.mjs';

test.use({ viewport: { width: 360, height: 660 }, hasTouch: true, isMobile: true, clock: 'playwright', reducedMotion: 'reduce' });

const TYPES = { camp: { red: 310, blue: 204, green: 275 }, tower: { red: 62, blue: 33, green: 64 }, keep: { red: 15, blue: 4, green: 7 }, castle: { red: 3, blue: 1, green: 3 } };
const POINTS = { red: 23456, blue: 11234, green: 17890 };

const cardOf = (page) => page.locator(`.standing-match[data-match-id="${FOCUS}"]`);
const button = (page) => cardOf(page).getByRole('button', { name: /^Show captures of / }).first();
const onCards = (page) => cardOf(page).locator('.stat-value:has(.captures-btn)').allTextContents();

test.describe('midweek', () => {
  test.use({ timeline: playing(90) });

  test('the captures open with the points alone, and the types that arrive are drawn under them, the card on the same count', async ({ page, wvw }) => {
    let typed = false;
    const served = await copyTaken(page, wvw, { count: (e, taken) => ({ ...taken, points: { ...POINTS, red: POINTS.red + (typed ? 2000 : 0) }, ...(typed && { types: TYPES }) }) });
    await load(page, wvw);
    await button(page).tap();
    const pop = page.locator('.info-popover');
    await expect(pop.getByText(/^.+ · Captures$/)).toBeVisible();
    await expect(pop.getByText('23,456')).toBeVisible();
    await expect(pop.getByText('Camps')).toHaveCount(0);
    expect((await onCards(page)).map((t) => t.trim()).sort()).toEqual(['11.2k', '17.9k', '23.5k']);

    typed = true;
    await jump(page, wvw, 6 * MIN, { times: 2 });
    for (const name of ['Camps', 'Towers', 'Keeps', 'Castle']) await expect(pop.getByText(name, { exact: true })).toBeVisible();
    await expect(pop.getByText('25,456')).toBeVisible();
    expect(served[FOCUS].types.keep.red).toBe(15);
    expect((await onCards(page)).map((t) => t.trim()).sort(), 'the card, under the window').toEqual(['11.2k', '17.9k', '25.5k']);
  });
});

test.describe('midweek, with our copy not answering', () => {
  test.use({ timeline: playing(10).latestStatus(503) });

  test('the card has a dash and the window says the counts are not available, not that nobody took anything', async ({ page, wvw }) => {
    await load(page, wvw);
    expect((await onCards(page)).map((t) => t.trim())).toEqual(['–', '–', '–']);
    await button(page).tap();
    await expect(page.locator('.info-popover').getByText('Capture counts are not available right now.')).toBeVisible();
  });
});

test.describe('over the week turn', () => {
  test.use({ timeline: gw2.match(FOCUS).resetOnTime().advance(12).pageOpens().advance(5).newWeek().advance(30) });

  // The board drawn on the new week closes the window, as it does every other of a card.
  test('the captures left open show the week that ended until the new one takes the board, never its numbers', async ({ page, wvw }) => {
    await plainReset(page);
    let first;
    await copyTaken(page, wvw, { count: (e, taken) => {
      first ??= e.body.start_time;
      return e.body.start_time === first ? { ...taken, points: POINTS, types: TYPES } : { ...taken, points: { red: 5, blue: 10, green: 15 } };
    } });
    await load(page, wvw);
    await button(page).tap();
    const pop = page.locator('.info-popover');
    await expect(pop.getByText('23,456')).toBeVisible();
    // Straight past the turn, as a laptop that wakes: the recorded bodies end 2 min before the reset.
    await page.clock.setSystemTime(wvw.recordedAt + wvw.timeline.end - 30 * MIN + 5000);
    const seen = [];
    for (let i = 0; i < 12; i++) {
      seen.push(await pop.evaluateAll((all) => all.map((e) => /23,456/.test(e.textContent) && /Camps/.test(e.textContent)).join()));
      await jump(page, wvw, MIN / 2);
    }
    expect(seen[0], 'open over the turn').toBe('true');
    expect(seen).not.toContain('false');
    await expect.poll(async () => (await onCards(page)).map((t) => t.trim()).sort(), 'the new week on the card').toEqual(['10', '15', '5']);
  });
});
