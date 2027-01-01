// The open map's K/D this skirmish, over the board (js/maps.js paintSkirmish, paintOwn): that it is the map's whose tab
// is on, turns with the skirmish under an open window, and never moves the board but on a tab just picked. Its counts,
// its guards and its words are the rules' (tests/unit/page/skirmish-kd.test.mjs).
import { test, expect } from './support/fixtures.mjs';
import { gw2 } from './support/gw2.mjs';
import { FOCUS, MIN } from './support/scenarios.mjs';
import { jump, load, openMap, pushedMap } from './support/steps.mjs';

const FIGHTS = { kills: { Center: [13, 14, 12], BlueHome: [3, 2, 1] }, deaths: { Center: [14, 12, 13], BlueHome: [2, 3, 1] } };
const QUIET = { kills: {} };
const popover = '.info-popover';
const own = page => page.locator(`${popover} .wvw-own`);
const held = page => page.locator(`${popover} .wvw-board-head .wvw-board-team`);
const tab = (page, type) => page.locator(`${popover} .wvw-tab[data-type="${type}"]`);
const boardTop = page => page.locator(`${popover} .wvw-board`).evaluate(e => e.getBoundingClientRect().top);

test.describe('the skirmish turns under the open map', () => {
  // The recorded skirmish ends 105 min after the recording: the 5th minute of the open window.
  test.use({ origin: 'https://wvwrelink.com', clock: 'playwright', locale: 'en-US', timezoneId: 'America/Sao_Paulo',
    timeline: gw2.match(FOCUS).advance(100, FIGHTS).pageOpens().advance(8, QUIET).advance(6, FIGHTS) });
  test('a tab brings its own map\'s K/D at once, and the turn starts it over with its hour', async ({ page, wvw }) => {
    const minutes = await pushedMap(page, wvw);
    await minutes(1);
    await expect(own(page)).toContainText('EBG only');
    await expect(held(page)).toHaveText('All maps');
    const before = await own(page).locator('[role="img"]').evaluateAll(cs => cs.map(c => c.getAttribute('aria-label')));
    expect(before).toHaveLength(3);
    for (const label of before) expect(label).toMatch(/^.+: K\/D \d+\.\d\d, [\d,]{3,} kills, [\d,]{3,} deaths$/);
    // In the click itself, with no read and no tick between.
    const clicked = await tab(page, 'BlueHome').evaluate(b => {
      b.click();
      const box = document.querySelector('.info-popover .wvw-own');
      return { head: box.querySelector('.wvw-own-head b').textContent, cards: [...box.querySelectorAll('[role="img"]')].map(c => c.getAttribute('aria-label')) };
    });
    expect(clicked.head).toBe('Blue BL only');
    expect(clicked.cards).toHaveLength(3);
    for (const label of clicked.cards) expect(before).not.toContain(label);
    const rows = await page.locator(`${popover} .wvw-board-row[data-focus-color] .wvw-board-team`).allTextContents();
    expect(clicked.cards.map(l => l.split(':')[0]), 'in the board\'s order').toEqual(rows);

    const top = await boardTop(page);
    await minutes(6);
    await expect(own(page)).toContainText('No kills on Blue BL yet this skirmish.');
    await expect(own(page)).toHaveAccessibleName('Blue BL only, skirmish K/D since 03:00 PM');
    expect(await boardTop(page), 'empty, the block is as tall').toBe(top);
    await minutes(4);
    await expect(own(page)).not.toContainText('No kills');
    await expect(own(page).getByRole('img', { name: / kills, / })).toHaveCount(3);
    expect(await boardTop(page), 'the first kills').toBe(top);
  });
});

test.describe('the count comes and goes under the open map', () => {
  // Our copy is out as the page opens and back 2 min later; then it stops before the turn and the game's own body
  // moves on to the next skirmish without it, and the game stops answering too. Tier 4: the others were recorded with the turn still to come.
  test.use({ origin: 'https://wvwrelink.com', clock: 'playwright', locale: 'en-US', viewport: { width: 360, height: 800 },
    timeline: gw2.match('1-4').advance(95, FIGHTS).latestStatus(503).pageOpens().advance(2, FIGHTS).latestStatus(null).advance(4, FIGHTS).latestHeld(true).advance(6, FIGHTS).status(503).advance(14, FIGHTS) });
  test('the board stays in its place until a tab is picked, and is the board of before without the count', async ({ page, wvw }) => {
    const minutes = await pushedMap(page, wvw, '1-4');
    await expect(own(page)).toBeHidden();
    await expect(held(page)).toHaveText('Held');
    const bare = await boardTop(page);
    await minutes(4);
    await expect(page.locator(`${popover} .wvw-hud-l .wvw-hud-team`), 'our readings are here').toHaveCount(3);
    await expect(own(page)).toBeHidden();
    expect(await boardTop(page), 'it came under a finger').toBe(bare);
    for (const pane of ['captures', 'board']) await page.locator(`${popover} .wvw-subtab[data-pane="${pane}"]`).click();
    await expect(own(page), 'back on the Board tab').toContainText('EBG only');
    await tab(page, 'BlueHome').click();
    await expect(own(page)).toContainText('Blue BL only');
    await expect(held(page)).toHaveText('All maps');
    const full = await boardTop(page);
    expect(full).toBeGreaterThan(bare);
    const under = await page.locator(`${popover} .wvw-pane`).evaluate(e => e.getBoundingClientRect().bottom - e.querySelector('.wvw-board').getBoundingClientRect().bottom);
    expect(under, 'the pane takes the block in, with the room it leaves under the board').toBeGreaterThan(50);

    await minutes(16);
    await expect(held(page), 'the count is gone').toHaveText('Held');
    await expect(own(page)).toBeHidden();
    expect(await boardTop(page), 'its room stays').toBe(full);
    await tab(page, 'Center').click();
    expect(await boardTop(page), 'and closes with the next tab').toBe(bare);
  });
});

test.describe('the skirmish turns with the push barred', () => {
  // 2 min before the turn.
  test.use({ origin: 'https://wvwrelink.com', clock: 'playwright', locale: 'en-US',
    timeline: gw2.match('1-4').advance(103, FIGHTS).pageOpens().advance(6, FIGHTS) });
  test('the new skirmish\'s count is on the open map within 90 s', async ({ page, wvw }) => {
    await load(page, wvw);
    await openMap(page, wvw, page.locator('.tier-map-btn[aria-label*="NA Tier 4"]'));
    await tab(page, 'Center').click();
    const since = own(page).locator('.wvw-own-since');
    const hour = await since.textContent();
    await jump(page, wvw, 110 * 1000, { times: 5 });
    await expect(since, 'before the turn').toHaveText(hour);
    await jump(page, wvw, 100 * 1000, { times: 10 });
    await expect(since).not.toHaveText(hour);
    await expect(own(page)).toBeVisible();
  });
});

test.describe('the week turns under the open map', () => {
  // The new week's first minutes: kills, and nothing held for the board to show.
  const turn = Math.floor(gw2.match('1-4').newWeek().end / MIN);
  test.use({ origin: 'https://wvwrelink.com', clock: 'playwright', locale: 'en-US',
    timeline: gw2.match('1-4').freeze(turn - 16).advance(12, FIGHTS).pageOpens().advance(3, FIGHTS).newWeek().advance(9, FIGHTS).advance(3, { ...FIGHTS, flips: 6 }) });
  test('the block leaves with the board and comes back with it, on the new week\'s count', async ({ page, wvw }) => {
    const minutes = await pushedMap(page, wvw, '1-4');
    await expect(own(page)).toBeVisible();
    const hour = await own(page).locator('.wvw-own-since').textContent();
    const seen = [];
    for (let i = 0; i < 14; i++) {
      await minutes(1);
      seen.push(await page.evaluate(() => [document.querySelectorAll('.info-popover .wvw-board-row').length > 0,
        document.querySelector('.info-popover .wvw-own').checkVisibility({ visibilityProperty: true })].join()));
    }
    expect(seen, 'the board leaves, and the block never stands without it').toContain('false,false');
    expect(seen).not.toContain('false,true');
    await expect(own(page)).toBeVisible();
    await expect(own(page).locator('.wvw-own-since')).not.toHaveText(hour);
  });
});
