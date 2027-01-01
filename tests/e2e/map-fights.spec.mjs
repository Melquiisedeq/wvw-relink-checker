// Swords on every map with a fight, the busiest one striking (js/maps-early.js killView's `lit`,
// js/maps.js markHotTab and strikeCorner). NA tier 1 plays fights on three maps for 25 minutes:
// Green BL the busiest (14 kills a minute), EBG (8) and Red BL (6) past the floor of 50 in ten minutes,
// Blue BL (4) under it. The map is open the whole time, so the page's one-second repaint runs over it.
import { test, expect } from './support/fixtures.mjs';
import { fightOn, jump, load, looping, pushedMap } from './support/steps.mjs';
import { FOCUS, fightOnOne, fightsOnThree, zergFight } from './support/scenarios.mjs';

test.describe.configure({ timeout: 90 * 1000 });
test.use({ clock: 'playwright', timeline: fightsOnThree(25), locale: 'en-US', viewport: { width: 1280, height: 900 } });

const POP = '.info-popover';
const tab = type => `${POP} .wvw-tab[data-type="${type}"]`;
const hud = `${POP} .wvw-plot-wrap .wvw-hud-l`;

// What a tab wears: the plain swords, the striking pair, and how many animations run inside it (the line under it included).
const worn = (page, type) => page.evaluate(t => {
  const b = document.querySelector(`.info-popover .wvw-tab[data-type="${t}"]`);
  return {
    lit: b.classList.contains('is-lit'), hot: b.classList.contains('is-hot'),
    plain: !!b.querySelector('.wvw-tab-swords'), strike: !!b.querySelector('.wvw-clash'),
    room: getComputedStyle(b).paddingLeft,
    under: b.querySelector('.wvw-tab-swords') ? getComputedStyle(b.querySelector('.wvw-tab-swords')).visibility : null,
    moving: b.getAnimations({ subtree: true }).filter(a => a instanceof CSSAnimation).length,
  };
}, type);

test('every map past the floor wears swords, only the busiest strikes, the one under wears none', async ({ page, wvw }) => {
  await fightOn(page, wvw);
  expect(await worn(page, 'GreenHome'), 'the busiest').toMatchObject({ lit: true, hot: true, plain: true, strike: true, room: '22px', under: 'hidden' });
  expect((await worn(page, 'GreenHome')).moving, 'the busiest tab animates').toBeGreaterThan(5);
  for (const type of ['Center', 'RedHome']) {
    expect(await worn(page, type), `${type}, past the floor`).toEqual({ lit: true, hot: false, plain: true, strike: false, room: '22px', under: 'visible', moving: 0 });
  }
  expect(await worn(page, 'BlueHome'), 'Blue BL, under the floor').toEqual({ lit: false, hot: false, plain: false, strike: false, room: '11px', under: null, moving: 0 });
  await expect(page.locator(tab('GreenHome')), 'the busiest says so').toHaveAttribute('title', /^Green Borderlands — \d+ kills in \d+ min, more than any other map$/);
  await expect(page.locator(tab('Center'))).toHaveAttribute('title', /^Eternal Battlegrounds — \d+ kills in \d+ min$/);
  await expect(page.locator(tab('RedHome'))).toHaveAttribute('title', /^Red Borderlands — \d+ kills in \d+ min$/);
  await expect(page.locator(tab('BlueHome'))).toHaveAttribute('title', 'Blue Borderlands');
});

test('the corner is orange on every map with a fight and strikes only on the busiest', async ({ page, wvw }) => {
  await fightOn(page, wvw);
  const corner = () => page.evaluate(sel => {
    const l = document.querySelector(sel);
    return { cold: l.classList.contains('is-cold'), striking: l.classList.contains('is-striking'),
      clash: !!l.querySelector('.wvw-hud-clash'), shine: l.querySelectorAll('.wvw-hud-shine').length,
      lit: (c => c ? c.dataset.text === l.querySelector('.wvw-hud-big').firstChild.textContent : null)(l.querySelector('.wvw-hud-shine-in')), moving: l.getAnimations({ subtree: true }).filter(a => a instanceof CSSAnimation).length,
      icon: getComputedStyle(l.querySelector('.wvw-hud-swords > img')).visibility, ...(n => ({
        // The number's colour and its own shadow; the light over it is the shine window.
        number: [n.color, n.webkitBackgroundClip, n.textShadow === 'none' ? 'none' : 'shadow', n.filter.startsWith('drop-shadow')].join('|') }))(getComputedStyle(l.querySelector('.wvw-hud-big'))) };
  }, hud);
  const states = {};
  for (const type of ['Center', 'RedHome', 'BlueHome', 'GreenHome']) {
    await page.locator(tab(type)).click();
    await expect(page.locator(`${POP} .wvw-tab.is-active`)).toHaveAttribute('data-type', type);
    states[type] = await corner();
  }
  expect(states.GreenHome.cold, 'the busiest map').toBe(false);
  expect(states.GreenHome.striking && states.GreenHome.clash, 'strikes').toBe(true);
  expect(states.GreenHome.moving, 'the corner animates').toBeGreaterThan(5);
  expect(states.GreenHome.icon, 'the plain icon steps aside for the strike').toBe('hidden');
  expect(states.GreenHome.shine, 'a window of light over the number').toBe(1);
  expect(states.GreenHome.lit, 'the light carries the number\'s digits').toBe(true);
  expect(states.GreenHome.number, 'the number keeps its colour, under the shine').toBe('rgb(255, 176, 112)|border-box|shadow|false');
  for (const type of ['Center', 'RedHome']) {
    expect(states[type], `${type}: orange and still`).toMatchObject({ cold: false, striking: false, clash: false, shine: 0, moving: 0, icon: 'visible', number: 'rgb(255, 176, 112)|border-box|shadow|false' });
  }
  expect(states.BlueHome, 'Blue BL: neutral as before').toMatchObject({ cold: true, striking: false, clash: false, moving: 0, icon: 'visible' });
});

test('the shine over the number follows the number while the corner keeps striking', async ({ page, wvw }) => {
  await load(page, wvw);
  await page.locator(`.tier-map-btn[aria-label*="NA Tier ${FOCUS.split('-')[1]}"]`).click();
  await expect(page.locator(`${POP} .wvw-plot g[role='button']`).first()).toBeVisible();
  await page.locator(tab('GreenHome')).click();
  const read = () => page.evaluate(sel => {
    const l = document.querySelector(sel);
    const c = l.querySelector('.wvw-hud-shine-in');
    return { striking: l.classList.contains('is-striking'), big: l.querySelector('.wvw-hud-big').firstChild.textContent, copy: c && c.dataset.text };
  }, hud);
  // Leaps of 30 s up to the first look with the corner striking, then on to the first count that moves.
  let seen = await read();
  for (let i = 0; i < 40 && !seen.striking; i++) { await jump(page, wvw, 30 * 1000); seen = await read(); }
  expect(seen, 'the light carries the number').toMatchObject({ striking: true, copy: seen.big });
  const first = seen;
  for (let i = 0; i < 20 && seen.big === first.big && seen.striking; i++) { await jump(page, wvw, 30 * 1000); seen = await read(); }
  expect(seen.striking, 'the corner still strikes').toBe(true);
  expect(seen.big, 'the count moved').not.toBe(first.big);
  expect(seen.copy, 'and the light moved with it').toBe(seen.big);
});

test('the strike is not rebuilt by the page\'s repaint, and the corner joins it in step', async ({ page, wvw }) => {
  await fightOn(page, wvw);
  await page.evaluate(() => { window.__clash = document.querySelector('.info-popover .wvw-tab[data-type="GreenHome"] .wvw-clash'); });
  await page.clock.fastForward(3000);
  expect(await page.evaluate(() => window.__clash.isConnected && window.__clash === document.querySelector('.info-popover .wvw-tab[data-type="GreenHome"] .wvw-clash')),
    'the same element after three repaints').toBe(true);
  await page.locator(tab('Center')).click();
  await page.clock.fastForward(1000);
  await page.locator(tab('GreenHome')).click();
  const gap = await page.evaluate(sel => {
    const own = list => list.filter(a => a instanceof CSSAnimation);
    const t = own(document.querySelector('.info-popover .wvw-tab[data-type="GreenHome"]').getAnimations({ subtree: true }));
    const c = own(document.querySelector(sel).getAnimations({ subtree: true }));
    const at = list => list.map(a => Number(a.currentTime));
    return { tab: Math.min(...at(t)), corner: Math.min(...at(c)), moving: c.length };
  }, hud);
  expect(gap.moving).toBeGreaterThan(5);
  expect(gap.tab, 'the tab has been striking for a while').toBeGreaterThan(1000);
  expect(Math.abs(gap.tab - gap.corner), `the tab at ${gap.tab} ms, the corner at ${gap.corner}`).toBeLessThan(300);
});

test.describe('reduced motion', () => {
  test.beforeEach(async ({ page }) => { await page.emulateMedia({ reducedMotion: 'reduce' }); });

  test('the strike, the line under the tab and the number stand still', async ({ page, wvw }) => {
    await fightOn(page, wvw);
    await page.locator(tab('GreenHome')).click();
    const r = await looping(page);
    expect(r.still, 'looping animations on the page').toBeGreaterThan(20);
    expect(r.moved, `moving: ${JSON.stringify(r)}`).toBe(0);
    expect(r.onCss, 'left running on CSS').toEqual([]);
    // The tab's and the corner's own, by name: the page holds more than these.
    const names = await page.evaluate(sel => [...document.querySelector('.info-popover .wvw-tab[data-type="GreenHome"]').getAnimations({ subtree: true }),
      ...document.querySelector(sel).getAnimations({ subtree: true })].map(a => `${a.animationName}:${a.playState}`), hud);
    for (const n of ['clash-line', 'clash-punch', 'clash-swing-up', 'clash-swing-back', 'clash-flash', 'clash-shine', 'clash-spark']) {
      expect(names.filter(x => x.startsWith(`${n}:`)).length, n).toBeGreaterThan(0);
    }
    expect(names.filter(x => !x.endsWith(':paused')), 'not paused').toEqual([]);
  });
});

test.describe('a fight on one map only', () => {
  test.use({ timeline: fightOnOne(25) });

  test('keeps the plain swords: no strike, no line, a still corner', async ({ page, wvw }) => {
    await fightOn(page, wvw);
    expect(await worn(page, 'GreenHome'), 'the only map with a fight').toEqual({ lit: true, hot: true, plain: true, strike: false, room: '22px', under: 'visible', moving: 0 });
    await expect(page.locator(tab('GreenHome'))).not.toHaveClass(/is-striking/);
    for (const type of ['Center', 'RedHome', 'BlueHome']) expect((await worn(page, type)).lit, `${type}, under the floor`).toBe(false);
    await page.locator(tab('GreenHome')).click();
    await expect(page.locator(hud), 'the corner is orange').not.toHaveClass(/is-cold/);
    await expect(page.locator(hud), 'and does not strike').not.toHaveClass(/is-striking/);
    await expect(page.locator(`${hud} .wvw-hud-clash`)).toHaveCount(0);
  });
});

// The pushed copy is the only thing that brings the readings of each team to an open page, and the push exists on the
// site's own address.
test.describe('the teams in the fight', () => {
  test.use({ origin: 'https://wvwrelink.com', timeline: zergFight(14) });
  test('a zerg fight lights in the corner when it happens and leaves it ten minutes later', async ({ page, wvw }) => {
    const minutes = await pushedMap(page, wvw);
    const corner = page.locator(`${hud} .wvw-hud-btn`);
    const spoken = { lit: /^\d+ kills · \d+ min Zerg fight \d+ Blue \d+ Red \d+ Green$/, calm: /^\d+ kills · \d+ min \d+ Blue \d+ Red \d+ Green$/ };
    await minutes(0);
    await expect(corner, 'small fights: three teams, no zerg').toHaveAccessibleName(spoken.calm);
    await minutes(3);
    await expect(corner, 'the zerg fight, in words').toHaveAccessibleName(spoken.lit);
    await expect(page.locator(`${hud} .wvw-hud-tied .wvw-hud-team`), 'framed: who killed most first').toHaveText([/^\d+ Blue$/, /^\d+ Red$/]);
    const teams = await page.locator(`${hud} .wvw-hud-team b`).allTextContents();
    await expect(page.locator(`${hud} .wvw-hud-big`), 'the lines add up to the number').toHaveText(String(teams.reduce((n, x) => n + Number(x), 0)));
    await minutes(6);
    await expect(corner, 'still inside the ten minutes').toHaveAccessibleName(spoken.lit);
    await minutes(4);
    await expect(corner, 'out of them').toHaveAccessibleName(spoken.calm);
  });
});
