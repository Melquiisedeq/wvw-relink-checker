// The favorite guild on the page (js/favorite.js): marked and unmarked from the answer, kept across a visit, its card
// lit through the board's redraws and dark while the week's team is not known, and nothing of it downloaded by whoever
// never marked one. What is believed of the mark, which card and when it is asked for: tests/unit/page/favorite.test.mjs.
import { test, expect } from './support/fixtures.mjs';
import { answer, hold } from './support/faults.mjs';
import { gw2 } from './support/gw2.mjs';
import { FOCUS, favoriteGuild, plainReset } from './support/scenarios.mjs';
import { check, iso, jump, load, recordedJson, relinkWorld, serveList, stopClock } from './support/steps.mjs';
import { loadNow, loadSettled } from './support/page.mjs';

test.use({ viewport: { width: 1280, height: 800 } });
const GAME = 'https://api.guildwars2.com/v2/';
const MIN = 60 * 1000, DAY = 24 * 60 * MIN;

// Every card lit, as `match color`.
const lit = page => page.locator('.fav-mine').evaluateAll(all => all.map(e =>
  `${e.closest('.standing-match').dataset.matchId} ${/side-(red|blue|green)/.exec(e.className)[1]}`));
// The highlights' lines lit, by the color of each.
const litLines = page => page.locator('.hl-mine').evaluateAll(all => [...new Set(all.map(e => /side-(red|blue|green)/.exec(e.className)[1]))]);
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
  focus.kills.green = 999999;
  await serveList(page, list);
  await load(page, wvw);
  const order = () => page.locator(`.standing-match[data-match-id="${FOCUS}"] .standing-side`).evaluateAll(all => all.map(e => /side-(red|blue|green)/.exec(e.className)[1]));
  const turns = () => page.evaluate(() => [...document.querySelectorAll('.fav-mine .fav-turn')].map(i => i.getAnimations()[0].currentTime));
  await expect.poll(order).toEqual(['red', 'blue', 'green']);
  await expect.poll(async () => Math.min(...await turns()), 'the light has gone some way').toBeGreaterThan(1500);
  // The highlights come first in the page, and their light is not the card's.
  await expect.poll(() => litLines(page)).toEqual(['green']);
  await page.evaluate(() => { for (const i of document.querySelectorAll('button.hl-tile .hl-mine .fav-turn')) i.getAnimations()[0].currentTime = 0; });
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

// ---- the keyboard on the board while it is drawn again (keepingFocus, js/standings.js) ----------

const control = (page, id, card, name) => page.locator(`.standing-match[data-match-id="${id}"] ${card}`).getByRole('button', { name });
const TREND = /^Show skirmish score trend for /, KD = /^Show K\/D by map for /, GUILDS = /^Show guilds on /, HEART = /^Remove .* as my favorite guild$/;
const ARROW = /next reset$|tier$/;

test('a card that overtakes in a browser without moveBefore keeps the keyboard on its heart, its key and its arrow', async ({ page, wvw }) => {
  await page.addInitScript(() => { delete Element.prototype.moveBefore; });
  await favoriteGuild(page, { color: 'green' });
  const list = recordedJson(GAME + 'wvw/matches?ids=all');
  const focus = list.find(m => m.id === FOCUS);
  focus.victory_points = { red: 300, blue: 200, green: 100 };
  await serveList(page, list);
  await load(page, wvw);
  // The side that climbs is the one taken off the page and put back.
  for (const [color, name, points] of [['green', HEART, 400], ['blue', KD, 500], ['red', ARROW, 600]]) {
    const held = control(page, FOCUS, `.side-${color}`, name);
    await held.focus();
    focus.victory_points[color] = points;
    await loadNow(page);
    await expect(page.locator(`.standing-match[data-match-id="${FOCUS}"] .standing-side`).first(), `${color} overtook`).toHaveClass(new RegExp(`side-${color}`));
    await expect(held, `the keyboard on ${name} of ${color}`).toBeFocused();
  }
});

test('a board built again gives the keyboard back to the same control of the same team, or to what is in its place', async ({ page, wvw }) => {
  const list = recordedJson(GAME + 'wvw/matches?ids=all');
  const of = id => list.find(m => m.id === id);
  // Red last in the tier it lands on, so that its place is not the first one.
  of('1-3').victory_points = { red: 100, blue: 300, green: 200 };
  await serveList(page, list);
  await load(page, wvw);
  const nameIn = (id, color) => page.locator(`.standing-match[data-match-id="${id}"] .side-${color} .standing-side-name`).textContent();
  const swap = (a, b) => { [of(a).all_worlds.red, of(b).all_worlds.red] = [of(b).all_worlds.red, of(a).all_worlds.red]; };

  const team = await nameIn('1-2', 'red');
  await control(page, '1-2', '.side-red', KD).focus();
  await page.evaluate(() => scrollTo(0, document.documentElement.scrollHeight));
  const scrolled = await page.evaluate(() => scrollY);
  swap('1-2', '1-3');
  await loadNow(page);
  const moved = control(page, '1-3', '.side-red', KD);
  await expect(moved, 'the team, in its new tier').toHaveAccessibleName(`Show K/D by map for ${team}`);
  await expect(moved).toBeFocused();
  await expect(moved, 'control: off the screen').not.toBeInViewport();
  expect(await page.evaluate(() => scrollY), 'the page left where it was read').toBe(scrolled);

  // Its tier on another line-up, its own not in yet.
  const row = await moved.evaluate(b => [...b.closest('.standing-match').querySelectorAll('.standing-side')].indexOf(b.closest('.standing-side')));
  of('1-3').all_worlds.red = [12999];
  await loadNow(page);
  await expect(page.locator('.standing-side-name', { hasText: team })).toHaveCount(0);
  await expect(page.locator('.standing-match[data-match-id="1-3"] .standing-side').nth(row).getByRole('button', { name: KD }), 'the team off the board: the card in its place').toBeFocused();

  // A window open: the keyboard on its button, then in it.
  const opener = control(page, '1-2', '.side-blue', GUILDS);
  await opener.press('Enter');
  await opener.focus();
  of('1-3').all_worlds.red = [12996];
  await loadNow(page);
  await expect(page.locator('.standing-match[data-match-id="1-3"]')).toContainText('12996');
  await expect(opener, 'its window open').toBeFocused();
  const expand = page.getByRole('button', { name: 'Expand for a full-list screenshot' });
  await expand.focus();
  of('1-3').all_worlds.red = [12997];
  await loadNow(page);
  await expect(page.locator('.standing-match[data-match-id="1-3"]')).toContainText('12997');
  await expect(expand, 'a window open over the drawing').toBeFocused();
  await page.keyboard.press('Escape');

  // The score gone, its key with it.
  await control(page, '1-3', '.side-blue', TREND).focus();
  for (const m of list) m.skirmishes = [];
  await loadNow(page);
  await expect(control(page, '1-3', '.side-blue', GUILDS), 'the key gone: the first of the card').toBeFocused();

  // A week that ended leaves an EU card no control.
  await control(page, '2-3', '.side-blue', KD).focus();
  const ended = iso(await wvw.now() - MIN);
  for (const m of list) if (m.id[0] === '2') m.end_time = ended;
  await loadNow(page);
  await expect(page.locator('.standing-match[data-match-id="2-3"] .standing-stale').first()).toBeVisible();
  await expect(control(page, '2-3', '.tier-keys', /^Show the live map for /), 'no control on the card: the tier\'s').toBeFocused();

  await page.evaluate(() => document.activeElement.blur());
  of('1-3').all_worlds.red = [12998];
  await loadNow(page);
  await expect(page.locator('.standing-match[data-match-id="1-3"]')).toContainText('12998');
  expect(await page.evaluate(() => document.activeElement === document.body), 'a keyboard that was not on the board is not brought to it').toBe(true);

  // A region left with nothing to hold the keyboard.
  await control(page, '1-3', '.side-blue', GUILDS).focus();
  list.splice(0, list.length, ...list.filter(m => m.id[0] !== '1'));
  await loadNow(page);
  await expect(page.locator('#standingsGridNA .standing-match')).toHaveCount(0);
  await expect(page.locator('#standingsStatusNA')).toHaveText("Couldn't load NA standings.");
});

test.describe('over the week turn', () => {
  // Nothing brings the new week until the read held is let go.
  test.use({ clock: 'playwright', timeline: gw2.match(FOCUS).resetOnTime().latestStatus(503).advance(12).pageOpens().advance(5).newWeek({ relink: true }).advance(6), reducedMotion: 'reduce' });
  const NA = '#standingsGridNA .standing-match';
  const opened = async (page, wvw) => {
    await plainReset(page);
    await load(page, wvw);
    await stopClock(page, wvw);
    const release = await hold(page, /\/v2\/wvw\/matches/);
    await loadNow(page);
    await expect.poll(() => release.reads, 'the read out').toBeGreaterThan(0);
    return release;
  };
  const weekEnds = async (page, wvw) => {
    await page.clock.setSystemTime(wvw.recordedAt + wvw.timeline.end - 6 * MIN + 1000);
    await page.clock.runFor(31 * 1000);
    await expect(page.locator(`${NA} .standing-stale`).first()).toBeVisible();
  };

  test('the keyboard on the heart stays with the team while the week ends and when the new one comes', async ({ page, wvw }) => {
    await favoriteGuild(page);
    const release = await opened(page, wvw);
    const heart = control(page, FOCUS, '.fav-mine', HEART);
    await heart.focus();
    const team = await page.locator('.fav-mine .standing-side-name').textContent();
    const guilds = page.getByRole('button', { name: `Show guilds on ${team}`, exact: true });
    await weekEnds(page, wvw);
    await expect(heart).toHaveCount(0);
    await expect(guilds, 'the week ended').toBeFocused();
    await page.clock.setSystemTime(wvw.recordedAt + wvw.timeline.end - 3 * MIN);
    release();
    await loadNow(page);   // the read held is given up on by now
    await loadSettled(page);
    expect(await guilds.evaluate(b => b.closest('.standing-match').dataset.matchId), 'the new week').not.toBe(FOCUS);
    await expect(guilds).toBeFocused();
  });

  test('the VP race open when the week ends, its key gone with it, leaves the keyboard on its tier', async ({ page, wvw }) => {
    await opened(page, wvw);
    await page.getByRole('button', { name: 'Show the VP race of NA Tier 2' }).press('Enter');
    await expect(page.locator('.info-popover')).toBeVisible();
    await weekEnds(page, wvw);
    await expect(page.locator('.info-popover')).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Show the live map for NA Tier 2' })).toBeFocused();
  });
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
    await expect.poll(() => litLines(page), 'and in the highlights').toEqual(['red']);

    await jump(page, wvw, 2 * MIN + 3000);
    await expect.poll(() => lit(page), 'the week over').toEqual([]);
    expect(await litLines(page)).toEqual([]);
    await watch(page);

    fav.color = null;
    // Kills that put the new team in the highlights.
    await serveList(page, recordedJson(GAME + 'wvw/matches?ids=all').map(m => ({ ...m, kills: m.id === FOCUS ? { ...m.kills, green: 999999 } : m.kills,
      start_time: at(m.id[0] === '1' ? 2 * MIN : -2 * DAY), end_time: at(m.id[0] === '1' ? 7 * DAY : 5 * DAY) })));
    await jump(page, wvw, 3 * MIN, { times: 6 });
    expect(fav.tables.reads, 'asked again').toBeGreaterThan(0);
    expect(await lit(page), 'the new week, no team yet').toEqual([]);
    expect(await litLines(page)).toEqual([]);

    fav.color = 'green';
    for (let m = 0; m < 12 && !(await lit(page)).length; m++) await jump(page, wvw, MIN, { times: 2 });
    expect(await lit(page)).toEqual([`${FOCUS} green`]);
    expect(await litLines(page)).toEqual(['green']);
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
    const heart = page.getByRole('button', { name: `Remove ${fav.name} as my favorite guild` });
    await heart.focus();
    await page.evaluate(() => scrollTo(0, document.documentElement.scrollHeight));
    fav.color = 'green';
    await answer(page, '**/api/relink', { window: windowId, published: 5 });
    for (let m = 0; m < 6 && !(await page.locator('#teamsNotice').isVisible()); m++) await jump(page, wvw, MIN);
    await expect(page.locator('#teamsNotice')).toBeVisible();
    await expect.poll(() => lit(page)).toEqual([`${FOCUS} green`]);
    await expect(heart, 'the keyboard goes with the heart').toBeFocused();
    await expect(heart, 'the page is not scrolled to it').not.toBeInViewport();
  });
});
