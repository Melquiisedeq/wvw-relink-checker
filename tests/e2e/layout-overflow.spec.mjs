// Nothing past the screen's edge: the page at 320, 360 and 390 px, in four fonts, at rest, after a guild search, with
// a tier's map open, and with the teams notice up, a favorite guild marked in all of them; and at 360 px (and 320 in DejaVu Sans) with the text at 130 %, and
// then each popover and the relink bar's bubble open inside the screen. At 320 and 360 px each team's stats also stay
// on two lines. At 560, 640 and 720 px no team name is cut. A week's widest numbers stay in their cells from a phone to
// 1920 px, and in the captures window and the Matchup, each inside the screen, no team name breaks inside a word. No
// stat label loses a pixel to its own box from 768 to 1920 px, and a word wider than its box is cut at the side.
//
// The text at 130 % is what a phone's browser does with it: the page zoom grows, so the viewport shrinks to width and
// height / 1.3 CSS px, and innerWidth, vw and the popover placement follow. That is a mobile viewport of that size
// (support/steps.mjs, phone()), and the test checks innerWidth is the width asked for. At 100 % the viewport is a
// plain narrow window: a mobile one widens itself to fit whatever sticks out, so innerWidth would no longer say the
// page is too wide.
// The font is swapped by a constructed style sheet (the CSP refuses a <style> tag) and confirmed as the one Chrome
// painted with: the named one is among the fonts painted; serif and monospace differ from the default's.
// One page per width and font goes through the states, so a failure names the one it was in.
import { test, expect } from './support/fixtures.mjs';
import { pastEdge } from './support/edge.mjs';
import { openMap, phone, pushedMap, relinkWorld, search } from './support/steps.mjs';
import { gw2 } from './support/gw2.mjs';
import { FOCUS, HOUR, copyTaken, favoriteGuild, opened, playing } from './support/scenarios.mjs';

import { allTeamNames, raiseNotice, teamNamesByRegion } from './support/page.mjs';

const ZOOM = 1.3;
// The relink bar up, so that its blocks, which open the bubble, are on the page.
const DAY = 24 * HOUR, S = 45 * 1000;
const BAR = { lockout: 6 * DAY + 6 * HOUR + S, assign: { na: 10 * DAY + S, eu: 10 * DAY - 8 * HOUR + S },
  na: { start: -2 * DAY, end: 3 * DAY + 3 * HOUR + S }, eu: { start: -2 * DAY, end: 3 * DAY + 3 * HOUR + S } };

const WIDTHS = [320, 360, 390];
const FONTS = [
  { name: 'default', css: '' },
  { name: 'DejaVu Sans', css: "'DejaVu Sans'", painted: 'DejaVu Sans' },
  { name: 'serif', css: 'serif' },
  { name: 'monospace', css: 'monospace' },
];
const CASES = [
  ...WIDTHS.flatMap(width => FONTS.map(font => ({ width, font, name: `${width} px, ${font.name}` }))),
  ...FONTS.map(font => ({ width: 360, font, zoom: ZOOM, name: `360 px, ${font.name}, text at 130 %` })),
  // 320 px: the widest of the fonts only, the one that breaks the most text.
  { width: 320, font: FONTS[1], zoom: ZOOM, name: '320 px, DejaVu Sans, text at 130 %' },
];

// Measured while the crest plays on the answer card, the card is not as it ends. Quiet is: its parts gone.
const quiet = page => page.evaluate(() => !document.querySelector('.answer-fx-part'));

// Reachable: scrolled to the middle of the screen, the point at its centre hits the element itself
// (the sticky notice does not cover it) and the centre is inside the screen.
async function reachable(page, locator, what) {
  await locator.evaluate(e => e.scrollIntoView({ block: 'center' }));
  const hit = await locator.evaluate(e => {
    const b = e.getBoundingClientRect(), x = b.left + b.width / 2, y = b.top + b.height / 2;
    const top = document.elementFromPoint(x, y);
    return { in: x >= 0 && x <= innerWidth && y >= 0 && y <= innerHeight, hit: !!top && e.contains(top), under: top ? top.tagName.toLowerCase() + '.' + top.className : null };
  });
  expect(hit.hit && hit.in, `${what}: on screen, and its centre hits the element (hit: ${hit.under})`).toBe(true);
}

async function fits(page, wvw, what, inner) {
  await wvw.settle();
  await expect.poll(() => quiet(page), { message: `${what}: the page still shaking or dropping its panels`, timeout: 15000 }).toBe(true);
  const m = await page.evaluate(pastEdge);
  if (inner) expect(m.inner, `${what}: the layout widened past the screen`).toBe(inner);
  expect(m.past, `${what}: past the edge of ${m.inner} px`).toEqual([]);
}

// An open popover or bubble whole inside the screen, every edge of it.
async function inside(page, locator, what) {
  await expect(locator, `${what}: open`).toBeVisible();
  const b = await locator.evaluate(e => { const r = e.getBoundingClientRect(); return { top: r.top, bottom: r.bottom, left: r.left, right: r.right, vw: innerWidth, vh: innerHeight }; });
  expect(b.left, `${what}: left edge`).toBeGreaterThanOrEqual(0);
  expect(b.right, `${what}: right edge, of ${b.vw} px`).toBeLessThanOrEqual(b.vw);
  expect(b.top, `${what}: top edge`).toBeGreaterThanOrEqual(0);
  expect(b.bottom, `${what}: bottom edge, of ${b.vh} px`).toBeLessThanOrEqual(b.vh);
}

// The popover does not scroll sideways, each row of headline figures fills its width with every number inside
// its box, a total's label is whole, the K/D title takes two lines at most, the column words and a map's
// numbers sit against the right edge, each column of numbers ends on one line down the rows, and a team's
// captures, and each tier button's shields and name, stay inside their box.
async function noSideways(pop, what) {
  const m = await pop.evaluate(e => {
    const edge = e.getBoundingClientRect().left + e.clientLeft + e.clientWidth, bad = [];
    for (const figures of e.querySelectorAll('.pop-figures')) {
      const rows = new Map();
      for (const box of figures.children) {
        const b = box.getBoundingClientRect(), value = box.querySelector('.pop-figure-value').getBoundingClientRect();
        if (value.left < b.left - 0.5 || value.right > b.right + 0.5) bad.push(`${box.textContent}: the number past its box`);
        rows.set(Math.round(b.top), Math.max(rows.get(Math.round(b.top)) ?? 0, b.right));
      }
      const end = figures.getBoundingClientRect().right;
      for (const right of rows.values()) if (Math.abs(right - end) > 0.5) bad.push(`a row of figures ends at ${Math.round(right)}, not at ${Math.round(end)}`);
    }
    for (const own of e.querySelectorAll('.captures-team b, .captures-name, .captures-one b, .captures-tiers button')) {
      const r = document.createRange(), box = (own.tagName === 'BUTTON' ? own : own.parentNode).getBoundingClientRect();
      r.selectNodeContents(own);
      const text = r.getBoundingClientRect();
      if (text.left < box.left - 0.5 || text.right > box.right + 0.5 || own.scrollWidth > own.clientWidth + 1 && own.clientWidth) bad.push(`${own.textContent}: past its box, or cut`);
    }
    for (const l of e.querySelectorAll('.pop-bar-total .pop-bar-label')) if (l.scrollWidth > l.clientWidth) bad.push(`${l.textContent}: cut`);
    for (const t of e.querySelectorAll('.pop-section:has(.pop-kd-nums) .pop-section-title')) {
      const r = document.createRange();
      r.selectNodeContents(t);
      if (new Set([...r.getClientRects()].map(b => Math.round(b.top))).size > 2 || t.scrollWidth > t.clientWidth) bad.push(`${t.textContent}: more than two lines, or cut`);
    }
    for (const column of ['.pop-bar-value', '.pop-kd-kills', '.pop-kd-deaths', '.pop-bar-pct']) {
      const ends = new Set([...e.querySelectorAll(`.pop-bar-row ${column}, .pop-kd-nums ${column}`)].map(c => Math.round(c.getBoundingClientRect().right)));
      if (ends.size > 1) bad.push(`${column}: the column ends at ${[...ends].join(' and ')}`);
    }
    for (const n of e.querySelectorAll('.pop-section > :last-child, .pop-kd-row > .pop-kd-nums')) if (Math.abs(n.getBoundingClientRect().right - n.parentElement.getBoundingClientRect().right) > 0.5) bad.push(`${n.parentElement.textContent}: off the right edge`);
    for (const c of e.querySelectorAll('*')) if (c.getBoundingClientRect().right > edge + 0.5) bad.push(`${c.tagName} ${c.getAttribute('class')}: past the popover's edge`);
    return { scroll: e.scrollWidth, client: e.clientWidth, bad };
  });
  expect(m.bad, what).toEqual([]);
  expect(m.scroll, `${what}: scrolls sideways`).toBeLessThanOrEqual(m.client);
}

// At 320 px each map's K/D row is one line: the bar gives up width before the numbers move under it.
async function kdRowsOnOneLine(page, name) {
  await page.getByRole('button', { name: /^Show K\/D by map for / }).locator('visible=true').first().click();
  const rows = page.locator('.info-popover .pop-kd-row');
  await expect(rows.first(), `${name}: K/D open`).toBeVisible();
  const under = await rows.evaluateAll(list => list.filter(r => r.querySelector('.pop-kd-nums').getBoundingClientRect().top >= r.querySelector('.pop-bar-label').getBoundingClientRect().bottom).map(r => r.textContent));
  expect(under, `${name}: K/D rows on two lines`).toEqual([]);
  await page.keyboard.press('Escape');
  await expect(page.locator('.info-popover')).toHaveCount(0);
}

// Each team's stats on two lines, two cells side by side: each label on one line and uncut, each number on
// one line with its key beside it, both inside the cell.
const statLines = page => page.evaluate(() => {
  const bad = [];
  const lines = el => { const r = document.createRange(); r.selectNodeContents(el); return new Set([...r.getClientRects()].map(b => Math.round(b.top))).size; };
  for (const line of document.querySelectorAll('.standing-side-stats')) {
    const name = line.closest('.standing-side').querySelector('.standing-side-name').textContent;
    const cells = [...line.querySelectorAll('.stat-cell')];
    const tops = cells.map(c => c.getBoundingClientRect().top).sort((a, b) => a - b);
    const rowCount = tops.filter((t, i) => i === 0 || t - tops[i - 1] > 1).length;
    if (rowCount !== 2) bad.push(`${name}: the cells on ${rowCount} lines, not 2`);
    for (const cell of cells) {
      const label = cell.querySelector('.stat-label'), value = cell.querySelector('.stat-value'), key = value.querySelector('button');
      const what = `${name}, ${label.textContent.trim()}`;
      if (lines(label) !== 1 || label.scrollWidth > label.clientWidth) bad.push(`${what}: the label wraps or is cut`);
      const r = document.createRange();
      r.selectNodeContents(value.firstChild);
      const num = r.getBoundingClientRect(), k = key.getBoundingClientRect(), box = cell.getBoundingClientRect();
      const mid = k.top + k.height / 2;
      if (r.getClientRects().length !== 1 || mid < num.top || mid > num.bottom) bad.push(`${what}: the number and its key not on one line`);
      if (num.left < box.left - 0.5 || k.right > box.right + 0.5) bad.push(`${what}: the number or its key past the cell`);
    }
  }
  return bad;
});

// The board's PPT column inside the board with a row picked, at its longest: three digits, beside cells of two; and
// room in every row for the start of its team's name.
async function boardFits(page, name) {
  const rows = page.locator('.info-popover .wvw-board-row:not(.wvw-board-head)');
  await rows.first().locator('.wvw-board-team').press('Enter');
  await expect(rows.first(), `${name}: the row picked`).toHaveClass(/is-picked/);
  const { past, names } = await page.locator('.info-popover .wvw-board').evaluate(board => {
    for (const e of board.querySelectorAll('.wvw-board-row:not(.wvw-board-head) .wvw-board-ppt')) e.textContent = '+695';
    for (const e of board.querySelectorAll('.wvw-board-cell b')) e.textContent = '88';
    const inner = board.getBoundingClientRect().right - board.clientLeft;
    return {
      past: [...board.querySelectorAll('.wvw-board-ppt')].map(e => Math.round((e.getBoundingClientRect().right - inner) * 10) / 10).filter(over => over > 0),
      names: [...board.querySelectorAll('.wvw-board-row:not(.wvw-board-head) .wvw-board-team')]
        .filter(e => e.clientWidth < 4 * parseFloat(getComputedStyle(e).fontSize)).map(e => `${e.textContent}: ${e.clientWidth} px`),
    };
  });
  expect(past, `${name}: px of PPT past the board`).toEqual([]);
  expect(names, `${name}: teams with less than four letters' room`).toEqual([]);
  // Let go: with a row picked, Escape clears the pick before it closes the map.
  await rows.first().locator('.wvw-board-team').press('Enter');
  await expect(rows.first(), `${name}: the row let go`).not.toHaveClass(/is-picked/);
}

// Every other popover a visitor opens, and the bubble of the relink bar, each whole inside the screen.
async function popoversInside(page, wvw, name) {
  const pop = page.locator('.info-popover');
  const close = async () => { await page.keyboard.press('Escape'); await expect(pop).toHaveCount(0); };
  const open = async (button, what) => {
    await button.scrollIntoViewIfNeeded();
    await button.click();
    await inside(page, pop, `${name}: ${what}`);
    await wvw.settle();
  };
  const guilds = page.getByRole('button', { name: /^Show guilds on / }).locator('visible=true').first();
  await open(guilds, 'the guild list beside its button');
  await reachable(page, page.getByRole('button', { name: 'Expand for a full-list screenshot' }), `${name}: the expand button`);
  // The same 12 px of margin the other popovers keep, on both sides.
  const side = await pop.evaluate(e => { const r = e.getBoundingClientRect(); return { left: r.left, right: innerWidth - r.right }; });
  expect(side.left, `${name}: the guild list's left margin`).toBeGreaterThanOrEqual(12);
  expect(side.right, `${name}: the guild list's right margin`).toBeGreaterThanOrEqual(12);
  await page.getByRole('button', { name: 'Expand for a full-list screenshot' }).click();
  await expect(pop).toHaveClass(/info-popover--expanded/);
  await inside(page, pop, `${name}: the guild list expanded`);
  await page.getByRole('button', { name: 'Close', exact: true }).click();
  await expect(pop).toHaveCount(0);
  // Each side's clip-path takes the touch of whatever sticks out of it: every key, not only the first.
  const keys = page.locator('.map-kd-btn');
  for (let i = 0, n = await keys.count(); i < n; i++) await reachable(page, keys.nth(i), `${name}: K/D key ${i + 1} of ${n}`);
  await open(page.getByRole('button', { name: /^Show K\/D by map for / }).locator('visible=true').first(), 'K/D');
  await noSideways(pop, `${name}: K/D`);
  await close();
  await open(page.getByRole('button', { name: /^Show captures of / }).locator('visible=true').first(), 'the captures');
  await expect(pop.getByText('Castle'), `${name}: the captures by type`).toBeVisible();
  await noSideways(pop, `${name}: the captures`);
  await pop.getByRole('button', { name: 'T3' }).click();
  await inside(page, pop, `${name}: the captures at T3`);
  await noSideways(pop, `${name}: the captures at T3`);
  await close();
  await open(page.getByRole('button', { name: /^What is Activity for / }).locator('visible=true').first(), 'Activity');
  await noSideways(pop, `${name}: Activity`);
  await close();
  await open(page.getByRole('button', { name: /^Show skirmish score trend for / }).locator('visible=true').first(), 'the score trend');
  await noSideways(pop, `${name}: the score trend`);
  await close();
  await open(page.getByRole('button', { name: /^Show the VP race of / }).first(), 'the VP race');
  await noSideways(pop, `${name}: the VP race`);
  await pop.getByRole('button', { name: 'Finish' }).click();
  await inside(page, pop, `${name}: the VP race's finish`);
  await noSideways(pop, `${name}: the VP race's finish`);
  await close();
  const target = page.locator('#relinkBanner .explain-target').first();
  await target.scrollIntoViewIfNeeded();
  await target.click();
  await inside(page, page.locator('.explain-tip'), `${name}: the relink bar's bubble`);
  await page.keyboard.press('Escape');
}

test.describe('every edge', () => {
  // Our copy brings the captures, and only a timeline serves it.
  test.use({ timeline: opened() });

  for (const { width, font, zoom, name } of CASES) {
    test(`nothing past the edge, ${name}`, async ({ page, wvw }) => {
      const screen = zoom ? Math.round(width / zoom) : width;
      if (zoom) {
        await phone(page, screen, { exact: false, height: Math.round(800 / zoom) });
        await relinkWorld(page, wvw, BAR);
      } else await page.setViewportSize({ width, height: 800 });
      await favoriteGuild(page);
      // Numbers as wide as a week's end brings, in the cards and in the window.
      // relinkWorld moves the week: a count of another week is not shown.
      await copyTaken(page, wvw, { count: (e, taken) => {
        if (zoom) e.start = Date.parse(e.body.start_time = new Date(wvw.opensAt + BAR.na.start).toISOString());
        const byType = of => Object.fromEntries(['camp', 'tower', 'keep', 'castle'].map(t => [t, of]));
        return { ...taken, points: { red: 188888, blue: 88888, green: 128888 }, types: byType({ red: 3888, blue: 2888, green: 2088 }),
          tiers: byType({ red: [0, 0, 0, 3888], blue: [0, 0, 0, 2888], green: [0, 0, 0, 2088] }) };
      } });
      await page.goto(wvw.url);
      if (zoom) await expect.poll(() => page.evaluate(() => innerWidth), { message: `the ${screen} px screen of the text at 130 %` }).toBe(screen);
      await expect(page.locator('#standingsGridNA > .standing-match')).toHaveCount(wvw.tiers.NA);
      await expect(page.locator('#standingsGridEU > .standing-match')).toHaveCount(wvw.tiers.EU);
      await expect(page.locator('.fav-mine .fav-crest svg'), 'the favorite guild on its card').toBeVisible();
      const cdp = await page.context().newCDPSession(page);
      await cdp.send('DOM.enable');
      await cdp.send('CSS.enable');
      const painted = async () => {
        // Fonts are reported for what has been laid out and painted.
        await page.evaluate(() => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r))));
        const { root } = await cdp.send('DOM.getDocument', { depth: 0 });
        const { nodeId } = await cdp.send('DOM.querySelector', { nodeId: root.nodeId, selector: '#guildInput' });
        const { fonts } = await cdp.send('CSS.getPlatformFontsForNode', { nodeId });
        return fonts.map(f => f.familyName).sort();
      };
      const before = await painted();
      // A constructed sheet: the page's CSP refuses an inline <style>.
      if (font.css) {
        await page.evaluate(css => {
          const sheet = new CSSStyleSheet();
          sheet.replaceSync(css);
          document.adoptedStyleSheets = [...document.adoptedStyleSheets, sheet];
        }, `*, *::before, *::after { font-family: ${font.css} !important; }`);
      }
      const families = await painted();
      if (font.painted) expect(families, `the fonts Chrome painted the page with, wanted ${font.painted}`).toContain(font.painted);
      else if (font.css) expect(families, `the fonts Chrome painted with under ${font.name}, the same as the default's`).not.toEqual(before);
      await fits(page, wvw, `${name}, at rest`, screen);
      expect(await statLines(page), `${name}: stats past their lines`).toEqual([]);
      await reachable(page, page.locator('.fav-off'), `${name}: the favorite guild's heart`);
      if (!zoom && width === 320) await kdRowsOnOneLine(page, name);
      await search(page, wvw.guilds[0]);
      await fits(page, wvw, `${name}, after a search`, screen);
      await openMap(page, wvw, page.locator('.tier-map-btn').first());
      await fits(page, wvw, `${name}, map open`, screen);
      // Whole on the screen, and at 100 % 94 % of its width: a narrower cap would shrink it.
      const box = await page.locator('.info-popover').evaluate(e => { const b = e.getBoundingClientRect(); return { top: b.top, bottom: b.bottom, left: b.left, right: b.right, width: b.width, vw: innerWidth, vh: innerHeight }; });
      expect(box.top, `${name}: the map's top`).toBeGreaterThanOrEqual(0);
      expect(box.bottom, `${name}: the map's bottom, of ${box.vh} px`).toBeLessThanOrEqual(box.vh);
      expect(box.left, `${name}: the map's left`).toBeGreaterThanOrEqual(0);
      expect(box.right, `${name}: the map's right, of ${box.vw} px`).toBeLessThanOrEqual(box.vw);
      if (!zoom) expect(box.width, `${name}: the map's width`).toBeCloseTo(box.vw * 0.94, 0);
      await boardFits(page, name);
      await page.keyboard.press('Escape');
      await expect(page.locator('.info-popover-backdrop'), 'the map\'s popover closed').toHaveCount(0);
      if (zoom) await popoversInside(page, wvw, name);
      await raiseNotice(page);
      await expect(page.locator('#teamsNotice')).toBeVisible();
      await fits(page, wvw, `${name}, teams notice up`, screen);
      await reachable(page, page.locator('.teams-notice-close'), `${name}: the notice's close button`);
      await reachable(page, page.locator('#runBtn'), `${name}: the Check button`);
      await reachable(page, page.locator('#standingsGridNA > .standing-match').first(), `${name}: a standings card`);
    });
  }
});

// In a tier narrower than 210 px each label goes over its number: beside a wide one it puts the key past its
// side's clip-path, where it takes no touch. The recorded numbers are short, so the wide ones go in the text.
test('every stat key takes a touch on a 263 px screen, with wide numbers in DejaVu Sans', async ({ page, wvw }) => {
  await phone(page, 263, { exact: false, height: Math.round(800 / ZOOM) });
  await relinkWorld(page, wvw, BAR);
  await page.goto(wvw.url);
  await expect.poll(() => page.evaluate(() => innerWidth), { message: 'the 263 px screen of the text at 130 %' }).toBe(263);
  await expect(page.locator('#standingsGridNA > .standing-match')).toHaveCount(wvw.tiers.NA);
  await page.evaluate(() => {
    const sheet = new CSSStyleSheet();
    sheet.replaceSync("*, *::before, *::after { font-family: 'DejaVu Sans' !important; }");
    document.adoptedStyleSheets = [...document.adoptedStyleSheets, sheet];
  });
  await wvw.settle();
  await page.evaluate(() => {
    for (const cell of document.querySelectorAll('.standing-side-stats .stat-cell')) {
      const label = cell.querySelector('.stat-label').textContent.trim();
      const wide = { Captures: '99.9k', Activity: '199.9k', 'K/D': '10.25' }[label];
      if (wide) cell.querySelector('.stat-value').firstChild.nodeValue = wide;
    }
  });
  const keys = page.locator('.standing-side-stats .stat-value button').locator('visible=true');
  const n = await keys.count();
  expect(n, 'the stat keys on the page').toBeGreaterThan(0);
  for (let i = 0; i < n; i++) await reachable(page, keys.nth(i), `stat key ${i + 1} of ${n}`);
  // A repaint of the rows would have wiped the wide text and let the narrow limit pass.
  const text = await page.locator('.standing-side-stats .stat-value').allTextContents();
  expect(text.some(t => t.startsWith('99.9k')) && text.some(t => t.includes('199.9k')) && text.some(t => t.includes('10.25')), 'the wide numbers still on the page').toBe(true);
});

const usingFont = (page, css) => page.evaluate(family => {
  const sheet = new CSSStyleSheet();
  if (family) sheet.replaceSync(`*, *::before, *::after { font-family: ${family} !important; }`);
  document.adoptedStyleSheets = [sheet];
}, css);

// A week's widest numbers in every team's cells: each label whole, each number and key inside their cell and clear of
// each other, of the label and of the next cell.
const wideStats = page => page.evaluate(() => {
  const bad = [], box = e => e.getBoundingClientRect();
  const text = node => { const r = document.createRange(); r.selectNodeContents(node); return box(r); };
  for (const line of document.querySelectorAll('.standing-side-stats')) {
    const cells = [...line.querySelectorAll('.stat-cell')].map(cell => {
      const label = cell.querySelector('.stat-label'), value = cell.querySelector('.stat-value');
      const what = label.textContent.trim();
      value.firstChild.nodeValue = { Skirmish: '10.4k', Captures: '99.9k', Activity: '199.9k', 'K/D': '10.25' }[what];
      return { what, cell, label, num: value.firstChild, key: value.querySelector('button') };
    });
    cells.forEach(({ what, cell, label, num, key }, i) => {
      const c = box(cell), l = text(label.firstChild), n = text(num), k = box(key), next = cells[i + 1];
      if (label.scrollWidth > label.clientWidth) bad.push(`${what}: the label cut`);
      if (n.left < c.left + 2 || k.right > c.right + 0.5) bad.push(`${what}: past its cell, ${Math.round(c.left + 2 - n.left)} px left, ${Math.round(k.right - c.right)} px right`);
      if (k.left - n.right < 1) bad.push(`${what}: the number touches its key`);
      if (l.bottom > n.top + 4 && n.left - l.right < 3) bad.push(`${what}: the number ${(n.left - l.right).toFixed(1)} px from its label`);
      if (next && Math.abs(box(next.cell).top - c.top) < 2 && box(next.cell).left < c.right) bad.push(`${what}: its cell over the next`);
    });
  }
  return [...new Set(bad)];
});

test('the widest numbers of a week stay in their cells, on a phone and in every arrangement of a computer', async ({ page, wvw }) => {
  await page.goto(wvw.url);
  await expect(page.locator('#standingsGridNA > .standing-match')).toHaveCount(wvw.tiers.NA);
  const tier = () => page.locator('#standingsGridNA > .standing-match').first().evaluate(e => { const cs = getComputedStyle(e); return e.clientWidth - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight); });
  const screens = [];
  for (const width of [360, 390, 768, 1280, 1400, 1500, 1920]) for (const zoom of [1, ZOOM]) screens.push({ width: Math.round(width / zoom), name: `${width} px at ${zoom * 100} %` });
  // The first width of the two arrangements in one line.
  for (const t of [380, 645]) {
    let width = t;
    await expect.poll(async () => {
      await page.setViewportSize({ width, height: 800 });
      const left = t - await tier();
      width += left;
      return left;
    }, { message: `a screen with tiers of ${t} px` }).toBe(0);
    screens.push({ width, name: `a tier of ${t} px` });
  }
  const bad = {};
  for (const font of FONTS.slice(0, 2)) {
    await usingFont(page, font.css);
    for (const s of screens) {
      await page.setViewportSize({ width: s.width, height: 800 });
      await wvw.settle();
      const found = await wideStats(page);
      if (found.length) bad[`${s.name}, ${font.name}`] = found;
    }
  }
  expect(bad).toEqual({});
});

test.describe('the By hour tab of the activity window', () => {
  test.use({ timeline: playing() });

  test('no three team names of a region break inside a word or touch at 320 and 360 px, nor with the text at 130 %', async ({ page, wvw }) => {
    await page.goto(wvw.url);
    await wvw.settle();
    const pop = page.locator('.info-popover');
    const regions = await teamNamesByRegion(page), broken = {};
    for (const [width, size] of [[320, 100], [360, 100], [360, 130], [Math.round(360 / ZOOM), 100]]) {
      await page.setViewportSize({ width, height: 800 });
      await page.evaluate((s) => { document.documentElement.style.fontSize = `${s}%`; }, size);
      await wvw.settle();
      await page.locator('.activity-info-btn').locator('visible=true').first().click();
      await pop.getByRole('tab', { name: 'By hour' }).click();
      await expect(pop.locator('.hour-name')).toHaveCount(3);
      for (const font of FONTS.slice(0, 2)) {
        await usingFont(page, font.css);
        const bad = await pop.locator('.hour-teams').evaluate((row, lists) => {
          const out = [], els = [...row.querySelectorAll('.hour-name')], box = row.getBoundingClientRect();
          const words = (el) => [...el.textContent.matchAll(/\S+/g)].map((word) => {
            const r = document.createRange();
            r.setStart(el.firstChild, word.index);
            r.setEnd(el.firstChild, word.index + word[0].length);
            return { lines: r.getClientRects().length, ...r.getBoundingClientRect().toJSON() };
          });
          const check = (...names) => {
            els.forEach((el, i) => { el.textContent = names[i]; });
            // Where the name before ends.
            let edge = box.left - 4;
            for (const el of els) {
              const all = words(el);
              if (all.some((w) => w.lines > 1 || w.left < edge + 4 || w.right > box.right + .5)) { out.push(names.join(' | ')); return; }
              edge = Math.max(...all.map((w) => w.right));
            }
          };
          for (const list of lists) list.forEach((a, i) => list.slice(i + 1).forEach((b, j) => list.slice(i + j + 2).forEach((c) => check(a, b, c))));
          return out;
        }, regions);
        if (bad.length) broken[`${width} px, text at ${size} %, ${font.name}`] = [bad.length, ...bad.slice(0, 5)];
      }
      await page.keyboard.press('Escape');
      await expect(pop).toHaveCount(0);
    }
    expect(broken).toEqual({});
  });
});

test.describe('the captures window and the Matchup', () => {
  test.use({ timeline: opened(), clock: 'playwright' });

  test('no team name breaks inside a word at 320, 360 and 390 px, nor with the text at 130 %', async ({ page, wvw }) => {
    await copyTaken(page, wvw);
    await page.goto(wvw.url);
    const pop = page.locator('.info-popover');
    const names = await allTeamNames(page), broken = {};
    for (const zoom of [1, ZOOM]) for (const width of WIDTHS) {
      await page.setViewportSize({ width: Math.round(width / zoom), height: Math.round(800 / zoom) });
      await wvw.settle();
      for (const [button, label] of [[/^Show captures of /, '.captures-name'], [/^Show the matchup of /, '.matchup-totals span']]) {
        await page.getByRole('button', { name: button }).locator('visible=true').first().click();
        await expect(pop.locator(label)).toHaveCount(3);
        for (const font of FONTS.slice(0, 2)) {
          const name = `${label}, ${width} px at ${zoom * 100} %, ${font.name}`;
          await usingFont(page, font.css);
          await inside(page, pop, name);
          await noSideways(pop, name);
          const bad = await pop.locator(label).first().evaluate((el, all) => {
            const out = [], box = el.parentNode.getBoundingClientRect();
            for (const name of all) {
              el.textContent = name;
              for (const word of name.matchAll(/\S+/g)) {
                const r = document.createRange();
                r.setStart(el.firstChild, word.index);
                r.setEnd(el.firstChild, word.index + word[0].length);
                const b = r.getBoundingClientRect();
                if (r.getClientRects().length > 1 || b.left < box.left || b.right > box.right) out.push(`${name}: ${word[0]}`);
              }
            }
            return out;
          }, names);
          if (bad.length) broken[name] = bad;
        }
        await page.keyboard.press('Escape');
        await expect(pop).toHaveCount(0);
      }
    }
    expect(broken).toEqual({});
  });
});

// Between a phone and the column's full width a tier is too narrow for a row's one-line arrangement: a long team
// name would get only what the numbers leave.
test('no team name is cut at 560, 640 and 720 px, in DejaVu Sans', async ({ page, wvw }) => {
  await page.goto(wvw.url);
  await expect(page.locator('#standingsGridNA > .standing-match')).toHaveCount(wvw.tiers.NA);
  await expect(page.locator('#standingsGridEU > .standing-match')).toHaveCount(wvw.tiers.EU);
  await page.evaluate(() => {
    const sheet = new CSSStyleSheet();
    sheet.replaceSync("*, *::before, *::after { font-family: 'DejaVu Sans' !important; }");
    document.adoptedStyleSheets = [...document.adoptedStyleSheets, sheet];
  });
  for (const width of [560, 640, 720]) {
    await page.setViewportSize({ width, height: 800 });
    await wvw.settle();
    const names = await page.locator('.standing-side-name').evaluateAll(all =>
      all.map(e => ({ name: e.textContent, shown: e.clientWidth > 0, cut: e.scrollWidth > e.clientWidth })));
    expect(names.filter(n => n.shown).length, `${width} px: the names on screen`).toBe(3 * (wvw.tiers.NA + wvw.tiers.EU));
    expect(names.filter(n => n.cut).map(n => n.name), `${width} px: names cut`).toEqual([]);
  }
});

// A computer's two arrangements, the numbers beside the name (1280 px) and under it: the longest name fits whole
// with a four-digit VP, and clear of its box.
test('the longest team name is whole and clear of a four-digit VP at 1280, 1400 and 1500 px, in Liberation Sans', async ({ page, wvw }) => {
  await page.goto(wvw.url);
  await expect(page.locator('#standingsGridNA > .standing-match')).toHaveCount(wvw.tiers.NA);
  await page.evaluate(() => {
    const sheet = new CSSStyleSheet();
    sheet.replaceSync("*, *::before, *::after { font-family: 'Liberation Sans' !important; }");
    document.adoptedStyleSheets = [...document.adoptedStyleSheets, sheet];
  });
  for (const width of [1280, 1400, 1500]) {
    await page.setViewportSize({ width, height: 800 });
    await wvw.settle();
    const row = await page.locator('#standingsGridNA .standing-side').first().evaluate(side => {
      const name = side.querySelector('.standing-side-name');
      name.textContent = 'Lutgardis Conservatory';
      side.querySelector('.standing-vp .stat-value').firstChild.textContent = '2888';
      const left = side.querySelector('.standing-vp').getBoundingClientRect().left;
      return { cut: name.scrollWidth - name.clientWidth, gap: left - side.querySelector('.server-guilds-btn').getBoundingClientRect().right };
    });
    expect(row.cut, `${width} px: the name, px cut`).toBe(0);
    expect(row.gap, `${width} px: from the guilds key to the VP`).toBeGreaterThanOrEqual(10);
  }
});

// A stat label never cuts above or below: the card paints the same with each label's box 3 px taller above
// and below, which moves nothing and leaves the side cuts alone.
test.describe('density 2', () => {
  test.use({ deviceScaleFactor: 2, reducedMotion: 'reduce' });
  test('the stat labels are painted whole', async ({ page, wvw }) => {
    await page.goto(wvw.url);
    const card = page.locator('.standing-match').first();
    await expect(card.locator('.stat-cell > .stat-label')).toHaveCount(12);
    await page.evaluate(() => document.fonts.ready);
    await wvw.settle();
    const paint = async css => {
      await page.evaluate(text => {
        const sheet = new CSSStyleSheet();
        sheet.replaceSync(text);
        document.adoptedStyleSheets = [sheet];
      }, css);
      return card.screenshot({ animations: 'disabled' });
    };
    const trimmed = [];
    for (const width of [768, 1280, 1920]) {
      await page.setViewportSize({ width, height: 900 });
      const shown = await paint('');
      const whole = await paint('.stat-cell > .stat-label{padding-block:3px!important;margin-block:-3px!important}');
      if (!shown.equals(whole)) trimmed.push(`${width} px`);
    }
    expect(trimmed).toEqual([]);
  });
});

// Letters spaced out by the visitor's own style: the word no longer fits its box.
test('a stat label wider than its box is cut at the side, at 390 px', async ({ page, wvw }) => {
  await page.setViewportSize({ width: 390, height: 900 });
  await page.goto(wvw.url);
  const labels = page.locator('.standing-match').first().locator('.stat-cell > .stat-label');
  await expect(labels).toHaveCount(12);
  await page.evaluate(() => {
    const sheet = new CSSStyleSheet();
    sheet.replaceSync('.stat-cell > .stat-label{letter-spacing:.4em!important}');
    document.adoptedStyleSheets = [sheet];
  });
  const cut = await labels.evaluateAll(all => all.filter(l => l.scrollWidth > l.clientWidth).map(l => {
    l.scrollIntoView({ block: 'center' });
    const box = l.getBoundingClientRect(), cell = l.parentNode.getBoundingClientRect();
    const value = l.parentNode.querySelector('.stat-value').getBoundingClientRect();
    return {
      label: l.textContent.trim(),
      spills: document.elementFromPoint(box.right + 1, box.top + box.height / 2) === l,
      pushesTheNumber: value.right > cell.right + 0.5,
    };
  }));
  expect(cut.length).toBeGreaterThan(0);
  expect(cut.filter(c => c.spills || c.pushesTheNumber)).toEqual([]);
});

// The skirmish's K/D over the board, with four-digit counts on EBG, small ones on Blue BL and none on Green BL: no
// number past its card, and one height for the three, or the board would jump from tab to tab.
test.describe('the open map\'s K/D over the board', () => {
  const BIG = { kills: { Center: [1113, 1214, 1012], BlueHome: [3, 2, 1] }, deaths: { Center: [1114, 1212, 1313], BlueHome: [2, 0, 1] } };
  test.use({ origin: 'https://wvwrelink.com', clock: 'playwright', locale: 'en-US', hasTouch: true, timeline: gw2.match(FOCUS).advance(12).advance(1, BIG).pageOpens().advance(5, { kills: {} }) });
  test('whole, and the board in one place whatever the map', async ({ page, wvw }) => {
    await (await pushedMap(page, wvw))(1);
    const measure = type => page.evaluate(t => {
      const pop = document.querySelector('.info-popover'), range = document.createRange();
      pop.querySelector(`.wvw-tab[data-type="${t}"]`).click();
      const own = pop.querySelector('.wvw-own'), board = pop.querySelector('.wvw-board'), bad = [];
      for (const e of own.querySelectorAll('.wvw-own-head > *, .wvw-own-card > b, .wvw-own-counts > span > span, .wvw-own-cards p')) {
        if (getComputedStyle(e).visibility === 'hidden') continue;
        const host = (e.closest('.wvw-own-card') || own).getBoundingClientRect();
        range.selectNodeContents(e);
        if ([...range.getClientRects()].some(r => r.left < host.left || r.right > host.right + 0.5 || r.bottom > host.bottom)) bad.push(e.textContent);
      }
      const box = own.getBoundingClientRect(), at = board.getBoundingClientRect(), label = board.querySelector('.wvw-board-head .wvw-board-team');
      return { bad, words: own.textContent, height: box.height, gap: Math.round(at.top - box.bottom), under: pop.querySelector('.wvw-pane').getBoundingClientRect().bottom - at.bottom,
        label: [label.textContent, label.scrollWidth - label.clientWidth] };
    }, type);
    for (const { css } of FONTS.slice(0, 2)) for (const [width, zoom] of [[320, 1], [360, 1], [390, 1], [760, 1], [761, 1], [1280, 1], [1920, 1], [320, ZOOM], [360, ZOOM], [390, ZOOM], [1280, ZOOM]]) {
      await page.setViewportSize({ width, height: 900 });
      await page.evaluate(([font, size]) => {
        const sheet = new CSSStyleSheet();
        sheet.replaceSync(`html { font-size: ${size}%; }${font && ` *, *::before, *::after { font-family: ${font} !important; }`}`);
        document.adoptedStyleSheets = [sheet];
      }, [css, zoom * 100]);
      await wvw.settle();
      const at = `${width} px, ${css || 'the site\'s font'}, text at ${zoom * 100} %`;
      const seen = [];
      for (const type of ['Center', 'BlueHome', 'GreenHome']) seen.push(await measure(type));
      expect(seen[0].words, `${at}: the state`).toMatch(/1,\d{3}/);
      expect(seen[2].words, `${at}: the state`).toMatch(/No kills on Green BL since /);
      for (const s of seen) {
        expect(s.bad, `${at}: past its card`).toEqual([]);
        expect(s.gap, `${at}: the board under it`).toBe(4);
        expect(s.under, `${at}: the board inside the pane`).toBeGreaterThanOrEqual(0);
        expect(s.label, `${at}: whose the board is`).toEqual(['All maps', 0]);
      }
      expect(seen.map(s => s.height), `${at}: one height`).toEqual(Array(3).fill(seen[0].height));
    }
  });
});

// The map's left corner with its three teams and three-digit numbers, in its longest states: a big fight framed, the
// same with the API behind, back from a gap in our history, and soon after a stop. Its words stay inside its box, the box clear of the
// score bar, and the swords between two teams clear of their names. Each corner's balloon, the left one under the lines
// it explains, is whole on the map.
test.describe('the teams in the map\'s corner', () => {
  const SMALL = { kills: { Center: [3, 4, 2] } };
  const BIG = { kills: { Center: [129, 154, 106] }, deaths: { Center: [148, 130, 111] } };
  const STATES = [
    { name: 'a big fight, then the API behind', timeline: gw2.match(FOCUS).advance(12, SMALL).pageOpens().advance(1, SMALL).advance(1, BIG).advance(1, SMALL).advance(8, { kills: {} }).freeze(20), minutes: 3, tied: 2, unproven: 7, stale: 7 },
    { name: 'back from a gap', timeline: gw2.match(FOCUS).advance(6, SMALL).killHistory(false).advance(11, SMALL).killHistory(true).advance(1, BIG).advance(1, SMALL).pageOpens().advance(2, SMALL).freeze(20), minutes: 2, tied: 2, stale: 7 },
    { name: 'a big fight 4 min after a stop', timeline: gw2.match(FOCUS).advance(1, SMALL).advance(23, { kills: {} }).advance(1, { kills: { Center: [100, 100, 100] } }).advance(2, SMALL).pageOpens().advance(1, SMALL).advance(1, BIG).advance(6, SMALL), minutes: 3, tied: 2 },
  ];
  const measure = page => page.evaluate(() => {
    const btn = document.querySelector('.info-popover .wvw-hud-l .wvw-hud-btn'), box = btn.getBoundingClientRect(), bad = [];
    const range = document.createRange();
    const rects = e => { range.selectNodeContents(e); return [...range.getClientRects()].filter(r => r.width); };
    for (const e of btn.querySelectorAll('.wvw-hud-team, .wvw-hud-bigfight, .wvw-hud-small, .wvw-hud-small2')) {
      if (rects(e).some(r => r.left < box.left - 0.5 || r.right > box.right + 0.5)) bad.push(`${e.textContent}: past the box`);
      if (e.clientWidth && e.scrollWidth > e.clientWidth + 1) bad.push(`${e.textContent}: cut`);
    }
    // Two hours may part at the dash between them, never inside one.
    for (const when of btn.querySelectorAll('.wvw-hud-when')) {
      if (new Set(rects(when).map(r => Math.round(r.top))).size > when.textContent.split('–').length) bad.push(`${when.textContent}: an hour on two lines`);
    }
    for (const swords of btn.querySelectorAll('.wvw-hud-seam svg')) {
      const s = swords.getBoundingClientRect();
      for (const team of btn.querySelectorAll('.wvw-hud-tied .wvw-hud-team')) {
        if (rects(team).some(r => r.right > s.left + 0.5 && r.bottom > s.top && r.top < s.bottom)) bad.push(`${team.textContent}: under the swords`);
      }
    }
    return { bad, clear: document.querySelector('.info-popover .wvw-scorebar').getBoundingClientRect().left - box.right };
  });
  // Opened and closed again. Neither it nor the map scrolls: what either leaves out is lost.
  const balloon = (page, side, open = false) => page.evaluate(([s, was]) => {
    const map = document.querySelector('.info-popover .wvw-plot-wrap'), btn = map.querySelector(`.wvw-hud-${s} .wvw-hud-btn`);
    if (!was) btn.click();
    const note = map.querySelector('.wvw-hud-note'), m = map.getBoundingClientRect(), range = document.createRange();
    range.selectNodeContents(note);
    const n = note.getBoundingClientRect(), t = range.getBoundingClientRect();
    btn.click();
    return { open: n.height > 0, room: Math.min(n.top - m.top, m.bottom - n.bottom, n.left - m.left, m.right - n.right),
      text: Math.min(n.bottom - t.bottom, t.top - n.top), under: n.top - btn.getBoundingClientRect().bottom, words: note.textContent };
  }, [side, open]);
  for (const state of STATES) test.describe(state.name, () => {
    test.use({ origin: 'https://wvwrelink.com', clock: 'playwright', locale: 'en-US', hasTouch: true, timeline: state.timeline });
    test(`${state.name}: whole, and clear of the score bar`, async ({ page, wvw }) => {
      test.slow();
      const minutes = await pushedMap(page, wvw);
      await minutes(state.minutes);
      const corner = page.locator('.info-popover .wvw-hud-l');
      const check = async what => {
        await expect(corner.locator('.wvw-hud-team'), `${what}: the three teams`).toHaveText([/^\d{3} /, /^\d{3} /, /^\d{3} /]);
        for (const { css } of FONTS.slice(0, 2)) for (const [width, zoom] of [[320, 1], [360, 1], [390, 1], [1280, 1], [390, ZOOM], [360, ZOOM], [320, ZOOM], [1280, ZOOM]]) {
          await page.setViewportSize({ width, height: 900 });
          await page.evaluate(([font, size]) => {
            const sheet = new CSSStyleSheet();
            sheet.replaceSync(`html { font-size: ${size}%; }${font && ` *, *::before, *::after { font-family: ${font} !important; }`}`);
            document.adoptedStyleSheets = [sheet];
          }, [css, zoom * 100]);
          await wvw.settle();
          const m = await measure(page);
          const at = `${what}, ${width} px, ${css || 'the site\'s font'}, text at ${zoom * 100} %`;
          expect(m.bad, at).toEqual([]);
          expect(m.clear, `${at}: the corner to the score bar`).toBeGreaterThanOrEqual(2);
          for (const side of ['l', 'r']) {
            const b = await balloon(page, side);
            expect(b.open, `${at}: the balloon (${side}) is open`).toBe(true);
            expect(b.room, `${at}: the balloon (${side}) to the map's edge: "${b.words}"`).toBeGreaterThanOrEqual(2);
            expect(b.text, `${at}: its words (${side}) to its own edge`).toBeGreaterThanOrEqual(0);
            if (zoom === 1) expect(b.under, `${at}: the balloon (${side}) to the corner it explains`).toBeGreaterThanOrEqual(0);
          }
        }
      };
      await expect(corner.locator('.wvw-hud-tied .wvw-hud-team'), 'framed').toHaveCount(state.tied);
      await check(state.name);
      if (state.unproven) {
        // Left open, the balloon goes down as the corner takes one more line.
        await page.evaluate(() => { document.adoptedStyleSheets = []; });
        await page.setViewportSize({ width: 360, height: 900 });
        await corner.locator('.wvw-hud-btn').click();
        await minutes(state.unproven);
        await expect(corner.locator('.wvw-hud-small2'), 'the state: no newer data').toHaveText(/^data up to /);
        expect((await balloon(page, 'l', true)).under, 'left open: the balloon to the corner it explains').toBeGreaterThanOrEqual(0);
        await check('no newer data');
      }
      if (!state.stale) return;
      await minutes(state.stale);
      await expect(corner.locator('.wvw-hud-small2'), 'the state: the API behind').toHaveText(/^⚠\sdata up to /);
      await expect(corner.locator('.wvw-hud-tied'), 'the frame gone grey').toHaveCSS('box-shadow', /^rgb\(74, 84, 97\)/);
      await check('the API behind');
    });
  });
});
