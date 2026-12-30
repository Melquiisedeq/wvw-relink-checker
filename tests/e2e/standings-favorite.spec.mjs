// The favorite guild on the page (js/favorite.js): marked and unmarked from the answer, kept across a visit, its card
// lit through the board's redraws and dark while the week's team is not known, and nothing of it downloaded by whoever
// never marked one. What is believed of the mark, which card and when it is asked for: tests/unit/page/favorite.test.mjs.
import { test, expect } from './support/fixtures.mjs';
import { answer } from './support/faults.mjs';
import { FOCUS, favoriteGuild, plainReset } from './support/scenarios.mjs';
import { check, jump, load, recordedJson, relinkWorld, serveList } from './support/steps.mjs';
import { loadNow } from './support/page.mjs';

test.use({ viewport: { width: 1280, height: 800 } });
const GAME = 'https://api.guildwars2.com/v2/';
const MIN = 60 * 1000, DAY = 24 * 60 * MIN;

// Every card lit, as `match color`.
const lit = page => page.locator('.fav-mine').evaluateAll(all => all.map(e =>
  `${e.closest('.standing-match').dataset.matchId} ${/side-(red|blue|green)/.exec(e.className)[1]}`));
const line = page => page.getByRole('button', { name: /^My favorite guild: / });
const emblem = page => page.locator('.fav-mine .fav-crest svg');

test('marked on the answer, the guild lights its card, also on the next visit, until it is unmarked, here or in another tab', async ({ page, wvw }) => {
  const fav = await favoriteGuild(page, { color: 'blue', kept: false });
  await plainReset(page);   // no teams notice, which would have the table asked for again
  await load(page, wvw);
  await check(page, wvw, fav.name);
  await expect(line(page)).toHaveAccessibleName(`My favorite guild: ${fav.name}`);
  await expect(line(page)).toHaveAttribute('aria-pressed', 'false');
  expect(await lit(page), 'before it is marked').toEqual([]);

  await line(page).press('Enter');
  await expect(line(page)).toHaveAttribute('aria-pressed', 'true');
  expect(await lit(page)).toEqual([`${FOCUS} blue`]);
  await expect(page.locator('.fav-mine .sr-only.fav-part')).toHaveText(`My favorite guild, ${fav.name}, is on this team`);
  await expect(emblem(page), 'the emblem behind the card').toHaveCount(1);
  await expect(page.locator('.fav-answer-crest svg'), 'and behind the answer').toHaveCount(1);

  // The fixture's clock starts every document at the same instant: a minute on, the mark is of the past.
  await page.addInitScript(() => globalThis.__skewClock(60 * 1000));
  await page.reload();
  await expect.poll(() => lit(page), 'the next visit').toEqual([`${FOCUS} blue`]);
  await wvw.settle();
  expect(fav.tables.reads, 'the team of this week is known: no table asked for again').toBe(1);

  await check(page, wvw, fav.name);
  await line(page).click();
  await expect(line(page)).toHaveAttribute('aria-pressed', 'false');
  expect(await lit(page), 'unmarked').toEqual([]);
  await expect(page.locator('.fav-part, .fav-answer-crest'), 'nothing left on the card').toHaveCount(0);

  await line(page).click();
  await expect.poll(() => lit(page)).toHaveLength(1);
  // The same site in a frame is another window to the storage: this page hears of it.
  await page.evaluate(() => {
    const other = document.body.appendChild(document.createElement('iframe'));
    other.contentWindow.localStorage.removeItem('wvw-relink-checker:favorite-guild');
  });
  await expect.poll(() => lit(page), 'unmarked in another tab').toEqual([]);
  await expect(line(page)).toHaveAttribute('aria-pressed', 'false');
});

test('a press on the card\'s heart takes the favorite off, everywhere, and the keyboard stays on the card', async ({ page, wvw }) => {
  const fav = await favoriteGuild(page);
  await page.setViewportSize({ width: 320, height: 800 });
  await load(page, wvw);
  await check(page, wvw, fav.name);
  await expect(line(page)).toHaveAttribute('aria-pressed', 'true');
  const card = page.locator(`.standing-match[data-match-id="${FOCUS}"] .side-red`);
  const heart = card.getByRole('button', { name: `Remove ${fav.name} as my favorite guild` });
  await heart.scrollIntoViewIfNeeded();
  expect(await heart.evaluate(b => {
    const r = b.getBoundingClientRect(), x = r.x + r.width / 2, y = r.y + r.height / 2;
    const own = (px, py) => b.contains(document.elementFromPoint(px, py));
    let wide = 0, high = 0;
    for (let d = 0; d < r.width; d++) wide += own(r.x + d, y);
    for (let d = 0; d < r.height; d++) high += own(x, r.y + d);
    return Math.min(wide, high);
  }), 'the finger\'s place, none of it under the name').toBeGreaterThanOrEqual(24);

  await heart.press('Enter');
  expect(await lit(page)).toEqual([]);
  await expect(page.locator('.fav-part, .fav-answer-crest'), 'nothing left of it').toHaveCount(0);
  await expect(card.locator('.dot'), 'the colour dot again').not.toHaveCSS('background-image', 'none');
  await expect(line(page), 'the answer\'s switch').toHaveAttribute('aria-pressed', 'false');
  await expect(card.locator('.server-guilds-btn'), 'the next control of the card').toBeFocused();
  await expect(page.locator('#standingsAlertNA'), 'said').toHaveText(`${fav.name} is no longer my favorite guild`);
  expect(await page.evaluate(() => localStorage.getItem('wvw-relink-checker:favorite-guild'))).toBeNull();
  await page.reload();
  await expect(card).toBeVisible();
  await wvw.settle();
  expect(await lit(page), 'the next visit').toEqual([]);
});

test('who never marked a guild downloads nothing of it until a search; one without an emblem has its tag on a shield', async ({ page, wvw }) => {
  const fav = await favoriteGuild(page, { kept: false, picture: 'none' });
  const files = [];
  page.on('request', r => { if (/\/favorite\.(js|css)$/.test(new URL(r.url()).pathname)) files.push(new URL(r.url()).pathname); });
  await load(page, wvw);
  expect(files, 'at the opening').toEqual([]);
  await check(page, wvw, fav.name);
  await expect(line(page)).toBeVisible();
  expect(files.sort()).toEqual(['/css/favorite.css', '/js/favorite.js']);
  await line(page).click();
  await expect(page.locator('.fav-mine .fav-shield text')).toHaveText(fav.tag);
});

test('an emblem that failed leaves the heart and the light, and comes with the next drawing', async ({ page, wvw }) => {
  wvw.allowLog(/render\.guildwars2\.com|status of 404/);
  const fav = await favoriteGuild(page, { picture: 'error' });
  const failed = page.waitForResponse(r => new URL(r.url()).hostname === 'render.guildwars2.com' && r.status() === 404);
  await load(page, wvw);
  await failed;
  await expect(page.locator('.fav-mine .fav-heart')).toBeVisible();
  await expect(emblem(page), 'neither the emblem nor the shield').toHaveCount(0);
  fav.picture = 'emblem';
  await loadNow(page);
  await expect(emblem(page)).toHaveCount(1);
  await expect(page.locator('.fav-mine .fav-shield')).toHaveCount(0);
});

test('the board redrawn in another order keeps one card lit and its light where it was', async ({ page, wvw }) => {
  // With moveBefore a moved card keeps its animations by itself; a browser without it starts them again.
  await page.addInitScript(() => { delete Element.prototype.moveBefore; });
  await favoriteGuild(page, { color: 'green' });
  const list = recordedJson(GAME + 'wvw/matches?ids=all');
  const focus = list.find(m => m.id === FOCUS);
  focus.victory_points = { red: 300, blue: 200, green: 100 };
  focus.skirmishes.at(-1).scores = { red: 3000, blue: 2000, green: 1000 };
  await serveList(page, list);
  await load(page, wvw);
  const order = () => page.locator(`.standing-match[data-match-id="${FOCUS}"] .standing-side`).evaluateAll(all => all.map(e => /side-(red|blue|green)/.exec(e.className)[1]));
  const turns = () => page.evaluate(() => [...document.querySelectorAll('.fav-mine .fav-turn')].map(i => i.getAnimations()[0].currentTime));
  await expect.poll(order).toEqual(['red', 'blue', 'green']);
  await expect.poll(async () => Math.min(...await turns()), 'the light has gone some way').toBeGreaterThan(1500);
  const before = await turns();
  await page.evaluate(() => document.addEventListener('animationstart', e => {
    if (e.animationName !== 'side-pulse' || !e.target.matches('.fav-mine')) return;
    window.__pulseOverBorder = Number(getComputedStyle(e.target, '::before').zIndex) > Number(getComputedStyle(e.target.querySelector('.fav-ring')).zIndex);
  }));
  focus.victory_points = { red: 200, blue: 100, green: 300 };
  focus.skirmishes.at(-1).scores = { red: 2000, blue: 1000, green: 3000 };
  await loadNow(page);
  await expect.poll(order, 'overtaken').toEqual(['green', 'red', 'blue']);
  const after = await turns();
  expect(after).toHaveLength(before.length);
  for (const [i, at] of after.entries()) expect(at, 'the turn went on').toBeGreaterThanOrEqual(before[i]);
  expect(await lit(page)).toEqual([`${FOCUS} green`]);
  await expect.poll(() => page.evaluate(() => window.__pulseOverBorder), 'the pulse of its new numbers, over the border').toBe(true);

  // Painted again with no drawing in between, as when another tab writes the mark.
  const [was, now] = await page.evaluate(() => {
    const at = () => [...document.querySelectorAll('.fav-mine .fav-turn')].map(i => i.getAnimations()[0]);
    for (const a of at()) a.currentTime += 700;
    const was = at().map(a => a.currentTime);
    window.dispatchEvent(new StorageEvent('storage', { key: 'wvw-relink-checker:favorite-guild' }));
    return [was, at().map(a => a.currentTime)];
  });
  expect(now, 'the light does not jump back').toEqual(was);
  expect(now, 'one light').toHaveLength(1);
});

test.describe('across the relink', () => {
  test.use({ clock: 'playwright', timezoneId: 'UTC', locale: 'en-US' });

  // Every team lit from here on, also between two steps of the clock.
  const watch = page => page.evaluate(() => {
    const seen = window.__lit = [];
    const look = () => {
      for (const e of document.querySelectorAll('.fav-mine')) {
        const c = /side-(red|blue|green)/.exec(e.className)[1];
        if (!seen.includes(c)) seen.push(c);
      }
    };
    new MutationObserver(look).observe(document.body, { subtree: true, childList: true, attributes: true, attributeFilter: ['class'] });
  });
  const litSince = page => page.evaluate(() => window.__lit);

  test('the week ends with the page open: the old card goes dark, none is lit while the game has no team, then the new one', async ({ page, wvw }) => {
    const fav = await favoriteGuild(page, { color: 'red' });
    const { at } = await relinkWorld(page, wvw, { na: { start: -7 * DAY, end: 2 * MIN }, assign: { na: 2 * MIN, eu: 28 * DAY }, published: 0 });
    await page.goto(wvw.url);
    await expect.poll(() => lit(page)).toEqual([`${FOCUS} red`]);
    await wvw.settle();
    expect(fav.tables.reads, 'in date').toBe(0);

    await jump(page, wvw, 2 * MIN + 3000);
    await expect.poll(() => lit(page), 'the week over').toEqual([]);
    await watch(page);

    fav.color = null;
    await serveList(page, recordedJson(GAME + 'wvw/matches?ids=all').map(m => ({ ...m,
      start_time: at(m.id[0] === '1' ? 2 * MIN : -2 * DAY), end_time: at(m.id[0] === '1' ? 7 * DAY : 5 * DAY) })));
    await jump(page, wvw, 3 * MIN, { times: 6 });
    expect(fav.tables.reads, 'asked again').toBeGreaterThan(0);
    expect(await lit(page), 'the new week, no team yet').toEqual([]);

    fav.color = 'green';
    for (let m = 0; m < 12 && !(await lit(page)).length; m++) await jump(page, wvw, MIN, { times: 2 });
    expect(await lit(page)).toEqual([`${FOCUS} green`]);
    expect(await litSince(page), 'never the old team in the new week').toEqual(['green']);
  });

  test('a file that failed at the opening is asked for again; at the teams notice the team is too, and its card changes', async ({ page, wvw }) => {
    const fav = await favoriteGuild(page, { color: 'red' });
    const { windowId } = await relinkWorld(page, wvw, { lockout: -60 * MIN, assign: { na: 2 * DAY, eu: 2 * DAY - 480 * MIN }, published: 0 });
    wvw.allowLog(/\/js\/favorite\.js$/);
    let down = true;
    await page.route('**/js/favorite.js', route => (down ? route.abort() : route.fallback()));
    await page.goto(wvw.url);
    await wvw.settle();
    expect(await lit(page), 'its script did not come').toEqual([]);
    down = false;
    await jump(page, wvw, 31 * 1000);
    await expect.poll(() => lit(page)).toEqual([`${FOCUS} red`]);
    await wvw.settle();
    fav.color = 'green';
    await answer(page, '**/api/relink', { window: windowId, published: 5 });
    for (let m = 0; m < 6 && !(await page.locator('#teamsNotice').isVisible()); m++) await jump(page, wvw, MIN);
    await expect(page.locator('#teamsNotice')).toBeVisible();
    await expect.poll(() => lit(page)).toEqual([`${FOCUS} green`]);
  });
});
