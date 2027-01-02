// What a screen reader gets from the standings, the notice and the result table:
// no live region that rewrites itself between two good reads, one heading per
// tier, the side and the arrow in words, and a table that keeps its roles on a phone.
// What the keyboard reaches on the map and in the search, and high contrast.
import { test, expect } from './support/fixtures.mjs';
import { answer, fail, hold } from './support/faults.mjs';
import { FOCUS, MIN, awayAndBack, copyTaken, favoriteGuild, missed, playing } from './support/scenarios.mjs';
import { boardOpen, check, firstTier, jump, later, load, openMap, phone, search, stopClock } from './support/steps.mjs';
import { gw2 } from './support/gw2.mjs';
import { keptMatch, waypointIdOf } from './support/page.mjs';

const ALL = 'https://api.guildwars2.com/v2/wvw/matches?ids=all';
const ALL_RE = /^https:\/\/api\.guildwars2\.com\/v2\/wvw\/matches\?ids=all$/;
const EU_ONLY = /^https:\/\/api\.guildwars2\.com\/v2\/wvw\/matches\?ids=2-[1-9](,2-[1-9])*$/;

test.use({ viewport: { width: 1280, height: 800 } });

test('the Synced lines are not live regions; the notice stays rendered, empty, between its texts', async ({ page, wvw }) => {
  await load(page, wvw);
  for (const r of ['NA', 'EU']) {
    const line = page.locator(`#standingsStatus${r}`);
    await expect(line).toContainText('Synced');
    await expect(line, `${r} Synced line: no role`).not.toHaveAttribute('role', /.+/);
    await expect(line, `${r} Synced line: no aria-live`).not.toHaveAttribute('aria-live', /.+/);
  }
  await page.locator('.teams-notice-close').click();
  const notice = await page.evaluate(() => {
    const n = document.getElementById('teamsNotice');
    return { display: getComputedStyle(n).display, empty: n.childNodes.length === 0, role: n.getAttribute('role'),
      border: getComputedStyle(n).borderBottomWidth, height: n.getBoundingClientRect().height };
  });
  expect(notice, 'rendered (not display:none) and empty, a live region that exists before it speaks')
    .toEqual({ display: 'block', empty: true, role: 'status', border: '0px', height: 0 });
});

test('the title says fan site and the footer carries the ArenaNet trademark notice', async ({ page, wvw }) => {
  await load(page, wvw);
  await expect(page).toHaveTitle(/\(Fan Site\)$/);
  await expect(page.locator('.gw2-band-fine')).toContainText('Unofficial fan site, not affiliated with or endorsed by ArenaNet.');
  await expect(page.locator('.gw2-band-fine')).toContainText(
    '© ArenaNet LLC. All rights reserved. NCSOFT, ArenaNet, Guild Wars, Guild Wars 2, GW2, Heart of Thorns, Path of Fire, End of Dragons, Secrets of the Obscure, Janthir Wilds, Visions of Eternity, and all associated logos, designs, and composite marks are trademarks or registered trademarks of NCSOFT Corporation. All other trademarks are the property of their respective owners.');
});

test('a failure first quiet, then retried, shows its Try again button', async ({ page, wvw }) => {
  // EU answers with nothing: the quiet alert, no retry planned. A return of the tab
  // then meets EU failing: the retry is planned over the quiet alert.
  const none = [await answer(page, ALL, []), await answer(page, EU_ONLY, [])];
  await page.goto(wvw.url);
  await expect(page.locator('#standingsAlertEU')).toHaveText("Couldn't load EU standings.");
  await expect(page.locator('#standingsAlertEU')).toHaveAttribute('role', 'status');
  await expect(page.locator('#standingsAlertEU .retry-btn')).toHaveCount(0);
  await fail(page, wvw, ALL_RE);
  await fail(page, wvw, EU_ONLY);
  for (const n of none) n.off();
  await awayAndBack(page, wvw, 10 * MIN);
  await expect(page.locator('#standingsAlertEU'), 'the retry planned').toContainText(/Trying again in \d+ s/);
  await expect(page.locator('#standingsAlertEU .retry-btn'), 'not left clipped by the quiet alert').toBeVisible();
  // The quiet alert is a 1 px box clipped to nothing: visible only if it is not the quiet one.
  expect((await page.locator('#standingsAlertEU').boundingBox()).height, 'the alert drawn, not clipped to a pixel').toBeGreaterThan(8);
});

test('one heading per tier, the map button saying Maps and named for its tier, the side and the arrow in words', async ({ page, wvw }) => {
  await load(page, wvw);
  for (const r of ['NA', 'EU']) {
    const heads = page.locator(`#standingsGrid${r} > .standing-match`).getByRole('heading', { level: 3 });
    await expect(heads, `${r}: a heading per tier`).toHaveCount(wvw.tiers[r]);
    await expect(heads.first()).toHaveText(/^Tier \d+$/);
    // The word on the key is short; the name a screen reader gets still says which tier's live map it opens.
    const first = page.locator(`#standingsGrid${r} > .standing-match`).first();
    const tier = (await heads.first().textContent()).replace('Tier ', '');
    const key = first.getByRole('button', { name: `Show the live map for ${r} Tier ${tier}` });
    await expect(key, `${r}: the first tier's map button`).toHaveText('Maps');
  }
  const sides = await page.locator('.standing-side-top .dot').evaluateAll(d => d.map(e => e.textContent));
  expect(sides.length).toBeGreaterThan(0);
  for (const s of sides) expect(s).toMatch(/^(Red|Blue|Green) side$/);
  const arrows = await page.locator('.movement-indicator').evaluateAll(a => a.map(e => e.textContent));
  expect(arrows.length).toBeGreaterThan(0);
  for (const t of arrows) expect(t).toMatch(/Moves up next reset|Moves down next reset|Stays in this tier next reset|Already the (top|bottom) tier/);
});

// ---- The map by keyboard --------------------------------------------------------
const POP = '.info-popover';
const chatLink = id => `[&${Buffer.from([4, id & 255, (id >> 8) & 255, (id >> 16) & 255, (id >> 24) & 255]).toString('base64')}]`;

test('Tab on the map: every stop has a name, and a keep\'s waypoint is one, ringed over its badge, that copies the link; it leaves with the waypoint', async ({ page, wvw, context }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  const tier = await boardOpen(page, wvw);
  const pop = page.locator(POP);
  await pop.focus();
  const stops = [];
  for (let i = 0; i < 120; i++) {
    await page.keyboard.press('Tab');
    const at = await page.evaluate(() => {
      const a = document.activeElement;
      if (a.dataset.seen) return null;
      a.dataset.seen = '1';
      return { on: `${a.tagName}.${a.getAttribute('class')}`, name: a.getAttribute('aria-label') || a.textContent.trim() || a.title };
    });
    if (!at) break;
    stops.push(at);
  }
  expect(stops.length, 'stops walked').toBeGreaterThan(20);
  expect(stops.filter(s => !s.name || s.on.startsWith('svg')), 'stops with no name, or the whole drawing').toEqual([]);

  const marker = pop.locator('.wvw-marker', { has: page.locator('.is-copyable') }).first();
  const obj = await marker.getAttribute('data-obj');
  const keys = pop.getByRole('button', { name: /waypoint/ }).and(page.locator(':not(.wvw-spawn)'));
  const badges = pop.locator('.wvw-wp.is-copyable');
  const before = await badges.count();
  await expect(keys, 'one stop per badge').toHaveCount(before);

  await marker.focus();
  await page.keyboard.press('Tab');
  const key = page.locator(':focus');
  await expect(key, 'the stop after its marker').toHaveAttribute('aria-label', /waypoint — click to copy its chat link/);
  const ring = key.locator('.disc');
  await expect(ring, 'the spawn\'s ring').toHaveCSS('stroke', 'rgb(127, 232, 255)');
  const mid = l => l.evaluate(e => { const r = e.getBoundingClientRect(); return [r.x + r.width / 2, r.y + r.height / 2]; });
  const [rx, ry] = await mid(ring), [bx, by] = await mid(marker.locator('.is-copyable image'));
  expect(Math.hypot(rx - bx, ry - by), 'px from the ring to the badge').toBeLessThan(1);
  await page.keyboard.press('Enter');
  await expect(pop.locator('.wvw-wp-note')).toHaveText('copied');
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(chatLink(await waypointIdOf(page, obj)));
  await expect(pop.locator('.is-selected'), 'copying picks no objective').toHaveCount(0);
  // A screen reader's click is an event of its own, with no key behind it.
  await pop.locator('.wvw-board-row[data-focus-color] .wvw-board-team').first().press('Enter');
  await expect(pop.locator('.wvw-plot')).toHaveClass(/is-focused/);
  await keys.first().dispatchEvent('click');
  await expect(pop.locator('.wvw-plot'), 'the team picked on the board stays so').toHaveClass(/is-focused/);

  const body = await keptMatch(page, tier.id);
  const keep = body.maps.flatMap(m => m.objectives).find(o => o.id === obj);
  keep.owner = { Red: 'Blue', Blue: 'Green', Green: 'Red' }[keep.owner];
  keep.yaks_delivered = 0;
  body.scores.red += 1;
  await answer(page, tier.url, body);
  await keys.first().focus();
  await later(page, wvw, 31000);
  await expect(badges, 'the keep taken, its waypoint gone').toHaveCount(before - 1);
  await expect(keys, 'and its stop').toHaveCount(before - 1);
  await expect(pop.locator(`.wvw-marker[data-obj="${obj}"]`), 'the focus it had goes to its marker').toBeFocused();
});

test('an objective picked by keyboard is told and marked, once, and the pane\'s buttons say which is open', async ({ page, wvw }) => {
  const tier = await boardOpen(page, wvw);
  const pop = page.locator(POP);
  const pressed = pop.locator('.wvw-marker[aria-pressed="true"]');
  const pane = name => pop.getByRole('group', { name: 'Map details' }).getByRole('button', { name });
  await expect(pane('Board')).toHaveAttribute('aria-pressed', 'true');
  await expect(pressed).toHaveCount(0);
  const second = pop.locator('.wvw-marker').nth(1);
  await pop.locator('.wvw-marker').first().press('Enter');
  await second.press('Enter');
  await expect(pressed, 'only the last one picked').toHaveCount(1);
  await expect(second).toHaveAttribute('aria-pressed', 'true');
  await expect(pane('Objective')).toHaveAttribute('aria-pressed', 'true');
  await expect(pane('Board')).toHaveAttribute('aria-pressed', 'false');
  const said = pop.getByRole('status').filter({ hasText: /: details under Objective$/ });
  await expect(said).toHaveCount(1);

  await said.evaluate(el => {
    window.__said = 0;
    new MutationObserver(() => { window.__said++; }).observe(el, { childList: true, characterData: true, subtree: true });
  });
  const body = await keptMatch(page, tier.id);
  body.scores.red += 1000;
  await answer(page, tier.url, body);
  await later(page, wvw, 31000);
  expect((await keptMatch(page, tier.id)).scores.red, 'the new body is on the page').toBe(body.scores.red);
  await expect(second, 'still marked after an update').toHaveAttribute('aria-pressed', 'true');
  await second.press('Enter');
  expect(await page.evaluate(() => window.__said), 'times an update, or the same pick, told it again').toBe(0);
  await pop.locator('.wvw-tab:not(.is-active)').first().click();
  await expect(pop.locator('.wvw-detail-empty'), 'another map, nothing picked').toHaveCount(1);
  await expect(said, 'and nothing said to be').toHaveCount(0);
});

// ---- The search by keyboard -------------------------------------------------------
test('Enter with a mouse at hand keeps the focus in the field, its list shut, the window left and back too', async ({ page, wvw }) => {
  await load(page, wvw);
  const field = page.getByRole('combobox', { name: 'Guild name, exactly as in game' });
  await field.fill(wvw.guilds[0]);
  await field.press('Enter');
  await expect(page.locator('#searchAnswer .search-card')).toBeVisible();
  await expect(page.locator('#runBtn')).toBeEnabled();
  await expect(field).toBeFocused();
  await expect(field).toHaveAttribute('aria-expanded', 'false');
  // The window left and back: the browser tells the field while it is still the active element.
  await field.evaluate(el => { el.dispatchEvent(new FocusEvent('blur')); el.dispatchEvent(new FocusEvent('focus')); });
  await expect(field, 'the window back: the answer stays in sight').toHaveAttribute('aria-expanded', 'false');
  await field.press('Tab');
  await field.focus();
  await expect(field, 'the field reached again opens it').toHaveAttribute('aria-expanded', 'true');
  await wvw.settle();
});

test.describe('on a touch screen', () => {
  test.use({ hasTouch: true, isMobile: true, viewport: { width: 360, height: 800 } });
  for (const hovers of [false, true]) {
    test(`Enter leaves the field, so the keyboard closes${hovers ? ', on a phone that claims to hover too' : ''}`, async ({ page, wvw }) => {
      // Playwright has no switch for hover: that half of the query is answered yes, the pointer stays the phone's own.
      if (hovers) await page.addInitScript(() => {
        const real = window.matchMedia.bind(window);
        window.matchMedia = q => real(q.replace('(hover: hover)', '(min-width: 0px)'));
      });
      await load(page, wvw);
      expect(await page.evaluate(() => [matchMedia('(hover: hover)').matches, matchMedia('(pointer: coarse)').matches]),
        'hovers, coarse').toEqual([hovers, true]);
      const field = page.getByRole('combobox', { name: 'Guild name, exactly as in game' });
      await field.fill(wvw.guilds[0]);
      await field.press('Enter');
      await expect(page.locator('#searchAnswer .search-card')).toBeVisible();
      await expect(field).not.toBeFocused();
      await wvw.settle();
    });
  }
});

// ---- High contrast ------------------------------------------------------------------
test('in high contrast the favorite\'s card and its line in the highlights are framed, without their light, and its switch says on and off', async ({ page, wvw }) => {
  const { name } = await favoriteGuild(page);
  await page.emulateMedia({ forcedColors: 'active' });
  await load(page, wvw);
  await check(page, wvw, name);
  await expect(page.locator('.fav-mine')).toHaveCSS('outline-style', 'solid');
  await expect(page.locator('.fav-mine .fav-heart')).toBeVisible();
  // Round the heart too: the line's own box starts at its middle.
  const frame = page.locator('.hl-mine > .fav-ring').first();
  await expect(frame).toHaveCSS('outline-style', 'solid');
  expect(await frame.evaluate(e => e.parentNode.querySelector('.fav-heart').getBoundingClientRect().left - e.getBoundingClientRect().left), 'px from the frame to the heart').toBeGreaterThan(1);
  await page.keyboard.press('Tab');
  await page.locator('.fav-off').focus();
  await expect(page.locator('.fav-mine .fav-heart'), 'the keyboard on it').toHaveCSS('outline-style', 'solid');
  for (const light of await page.locator('.fav-mine > .fav-ring, .fav-squash, .fav-halo, .fav-glow').all()) await expect(light).toBeHidden();
  const line = page.getByRole('button', { name: `My favorite guild: ${name}` });
  const look = () => line.locator('.fav-switch').evaluate(e => [getComputedStyle(e).backgroundColor, getComputedStyle(e, '::after').left]);
  const on = await look();
  await line.press('Enter');
  await expect(line).toHaveAttribute('aria-pressed', 'false');
  await expect.poll(async () => (await look()).every((v, i) => v !== on[i]), 'its ground and its knob').toBe(true);
});

test('in high contrast the open map marks the chosen button, keeps its tabs\' stripes and fills what lies over it', async ({ page, wvw }) => {
  await boardOpen(page, wvw);
  const borders = () => page.evaluate(() => Object.fromEntries([['map tabs', '.wvw-tab'], ['pane', '.wvw-subtabs .wvw-subtab'],
    ['region', '.hl-reg .wvw-subtab'], ['leaders', '.hl-step']].map(([what, all]) => {
    const wide = [...document.querySelectorAll(all)].map(e => [e.matches('.is-active,[aria-pressed="true"]'), getComputedStyle(e).borderTopWidth]);
    const of = on => [...new Set(wide.filter(([a]) => a === on).map(([, w]) => w))].join();
    return [what, `${of(true)} / ${of(false)}`];
  })));
  const none = { 'map tabs': '0px / 0px', pane: '0px / 0px', region: '0px / 0px', leaders: '0px / 0px' };
  expect(await borders(), 'outside high contrast, none').toEqual(none);
  const tabs = () => page.locator('.wvw-tab').evaluateAll(all => all.map(e => {
    const stripe = getComputedStyle(e, '::after');
    return { text: getComputedStyle(e).color, content: stripe.content, paint: stripe.backgroundColor,
      top: stripe.top, height: stripe.height, short: e.clientWidth - parseFloat(stripe.width) };
  }));
  const grounds = () => page.locator('.wvw-hud-btn, .wvw-hud-note, .wvw-zoom button')
    .evaluateAll(all => [...new Set(all.map(e => getComputedStyle(e).backgroundColor))]);
  const plain = await tabs();
  expect(plain.map(t => t.content), 'outside high contrast, the stripe is the shadow').toEqual(Array(4).fill('none'));
  // Non-text contrast, 3:1 (WCAG 1.4.11), against a white and a black system ground.
  const contrast = (paint, white) => {
    const [r, g, b] = paint.match(/[\d.]+/g).map(Number).map(v => (v <= .04045 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4));
    const lum = .2126 * r + .7152 * g + .0722 * b;
    return white ? 1.05 / (lum + .05) : (lum + .05) / .05;
  };
  for (const [colorScheme, ground, ink] of [['dark', 'rgb(0, 0, 0)', 'rgb(255, 255, 255)'], ['light', 'rgb(255, 255, 255)', 'rgb(0, 0, 0)']]) {
    await page.emulateMedia({ forcedColors: 'active', colorScheme });
    const forced = await tabs();
    expect(forced.map(t => `${t.content} ${t.top} ${t.height}`), colorScheme).toEqual(Array(4).fill('"" 0px 2px'));
    for (const t of forced) expect(Math.abs(t.short), `${colorScheme}: the stripe spans its tab`).toBeLessThan(1);
    expect(new Set(forced.map(t => t.paint)).size, `${colorScheme}: a colour for each map`).toBe(4);
    for (const t of forced) expect(contrast(t.paint, colorScheme === 'light'), `${colorScheme}: ${t.paint} seen`).toBeGreaterThanOrEqual(3);
    expect([...new Set(forced.map(t => t.text))], `${colorScheme}: the tabs' text is still the system's`).toEqual([ink]);
    expect(await grounds(), `${colorScheme}: corners, note and zoom, filled`).toEqual([ground]);
  }
  expect(await borders(), 'chosen / others').toEqual(Object.fromEntries(Object.keys(none).map(k => [k, '2px / 0px'])));
  // The board's pick, whose ground and stripe this mode drops: a team, a team's type, a type; the focus still shows on it.
  const board = page.locator('.info-popover .wvw-board');
  const picked = () => board.locator('.is-picked').evaluateAll(all => all.map(e => getComputedStyle(e))
    .filter(s => s.outlineStyle === 'solid').map(s => s.outlineWidth));
  const row = board.locator('.wvw-board-row[data-focus-color]').first();
  expect(await picked(), 'nothing picked').toEqual([]);
  for (const [what, at, focused] of [['a team', row.locator('.wvw-board-team')], ['a type of a team', row.locator('.wvw-board-cell').first(), '4px'], ['a type', board.locator('.wvw-board-head [data-focus-type]').first(), '4px']]) {
    await at.click();
    await page.evaluate(() => document.activeElement.blur());
    expect(await picked(), `${what}, picked`).toEqual(['2px']);
    if (focused) {
      await at.press('Enter');
      await at.press('Enter');
      expect(await picked(), `${what}, picked and focused`).toEqual([focused]);
    }
  }
  // Pressed, ::after is the box that covers the place the tab sank from.
  await page.locator('.wvw-tab:not(.is-active)').first().hover();
  await page.mouse.down();
  expect(await page.locator('.wvw-tab:active').evaluate(e => getComputedStyle(e, '::after').top), 'the press box').toBe('-3px');
  await page.mouse.move(0, 0);
  await page.mouse.up();
});

test('in high contrast the chosen, hovered and focused controls stay marked and the floating lists are backed', async ({ page, wvw }) => {
  await page.addInitScript(() => localStorage.setItem('wvw-relink-checker:recent-guilds', '["Alpha Guild","Beta Guild"]'));
  const note = { day: new Date(wvw.opensAt).toISOString().slice(0, 10), update: 'Update', section: 'World vs. World', sub: '', text: 'Fixed a gate.', type: 'bug', hotfix: false, page: 'https://wiki.guildwars2.com/wiki/Game_updates', link: null };
  await page.route('**/api/notes', route => route.fulfill({ contentType: 'application/json', body: JSON.stringify({ v: 'a'.repeat(16), wiki: 1, notes: [note] }) }));
  await page.goto(wvw.url);
  const filters = page.getByRole('group', { name: 'Show' }).getByRole('button');
  await expect(filters).toHaveCount(3);
  await wvw.settle();
  const field = page.getByRole('combobox', { name: /^Guild name/ });
  await field.click();
  await field.press('ArrowDown');
  const option = on => page.getByRole('option', { selected: on });
  await expect(option(true)).toHaveText('Alpha Guild');
  const css = (at, ...props) => at.evaluate((e, props) => props.map(p => getComputedStyle(e)[p]).join(' '), props);
  const outline = at => css(at, 'outlineStyle', 'outlineWidth').then(o => o.startsWith('none') ? 'none' : o);
  const bar = page.locator('.search-bar'), list = page.locator('.recent-guilds');
  const pressed = page.getByRole('group', { name: 'Show' }).getByRole('button', { pressed: true });
  const marks = async () => {
    await option(false).hover();
    const seen = {
      filters: (await filters.evaluateAll(all => all.map(e => {
        const s = getComputedStyle(e);
        return `${e.getAttribute('aria-pressed')} ${s.borderTopWidth} ${s.outlineStyle === 'none' ? 'none' : `${s.outlineStyle} ${s.outlineWidth}`}`;
      }))).sort(),
      chosen: await outline(option(true)),
      hovered: await outline(option(false)),
      search: await outline(bar),
      backed: (await css(list, 'backgroundColor')) !== 'rgba(0, 0, 0, 0)' && !(await css(list, 'backgroundColor')).endsWith(', 0)'),
    };
    await page.mouse.move(0, 0);
    seen.unhovered = await outline(option(false));
    return seen;
  };
  expect(await marks(), 'outside high contrast, as ever').toEqual({
    filters: ['false 1px none', 'false 1px none', 'true 1px none'], chosen: 'none', hovered: 'none', search: 'none', backed: false, unhovered: 'none',
  });
  await page.emulateMedia({ forcedColors: 'active' });
  expect(await marks()).toEqual({
    filters: ['false 1px none', 'false 1px none', 'true 1px solid 2px'], chosen: 'solid 2px', hovered: 'solid 1px', search: 'solid 2px', backed: true, unhovered: 'none',
  });
  // The focus leaves the field: its mark goes. By keyboard onto the chosen filter: not the mark it had.
  await field.press('Escape');
  await pressed.focus();
  await page.keyboard.press('Shift+Tab');
  await page.keyboard.press('Tab');
  await expect(pressed).toBeFocused();
  expect(await outline(bar), 'the field left').toBe('none');
  expect(await outline(pressed), 'the chosen filter, focused').toBe('solid 4px');
  await page.locator('.tier-map-btn').first().click();
  await expect(page.locator('.info-popover')).toBeVisible();
  expect(await css(page.locator('.info-popover'), 'backgroundColor'), 'a popover is not seen through').toBe('rgb(255, 255, 255)');
});

test('in high contrast the bars keep their colours and their tracks, and the dots theirs', async ({ page, wvw }) => {
  const note = { day: new Date(wvw.opensAt).toISOString().slice(0, 10), update: 'Update', section: 'World vs. World', sub: '', text: 'Fixed a gate.', type: 'bug', hotfix: false, page: 'https://wiki.guildwars2.com/wiki/Game_updates', link: null };
  await page.route('**/api/notes', route => route.fulfill({ contentType: 'application/json', body: JSON.stringify({ v: 'a'.repeat(16), wiki: 1, notes: [note] }) }));
  // A browser that has seen no line: the one served is new.
  await page.addInitScript(() => localStorage.setItem('wvw-relink-checker:news-seen', '[]'));
  await load(page, wvw);
  const paints = (sel, props = ['backgroundColor', 'backgroundImage'], pseudo = null) => page.locator(sel)
    .evaluateAll((all, [props, pseudo]) => all.map(e => props.map(p => getComputedStyle(e, pseudo)[p]).join(' ')), [props, pseudo]);
  const unique = async (...args) => [...new Set(await paints(...args))];
  // A light system's text colour, thinned: a grey seen on its white.
  const GREY = 'color(srgb 0 0 0 / 0.22) none';
  const TEXT = 'rgb(0, 0, 0) none';
  const stay = async (fills, tracks) => {
    for (const sel of [...fills, ...tracks]) await expect(page.locator(sel).first(), sel).toBeAttached();
    await page.emulateMedia({ forcedColors: 'none' });
    const own = {};
    for (const sel of [...fills, ...tracks]) own[sel] = await paints(sel);
    await page.emulateMedia({ forcedColors: 'active' });
    for (const sel of fills) expect(await paints(sel), `${sel}: its own paint`).toEqual(own[sel]);
    for (const sel of tracks) {
      expect([...new Set(await paints(sel))], `${sel}: a track on white`).toEqual([GREY]);
      expect(own[sel], `${sel}: outside high contrast, its own`).not.toContain(GREY);
    }
  };
  await stay(['.standing-side-top .dot', '.skirmish-bar-fill', '.hl-dot', '.hl-split .hl-seg', '.hl-mid', '.news-dot'], ['.skirmish-bar-track']);
  expect(await unique('.hl-step', undefined, '::after'), 'the step lines, on white').toEqual([GREY]);
  for (const sel of ['.hl-step-fill', '.movement-bar', '.live-dot']) expect(await unique(sel), `${sel}: the text's colour`).toEqual([TEXT]);
  // White is also the forced colour here: its dark ring is what shows the middle mark kept.
  expect(await paints('.hl-mid', ['boxShadow']), 'the middle mark, ringed').not.toContain('none');

  const side = page.locator('.standing-match[data-match-id="1-1"] .side-red');
  const pop = page.locator('.info-popover');
  const rows = '.info-popover .pop-bar-row:not(.pop-bar-total) .pop-bar-track';
  const close = () => pop.locator('.info-popover-close').click();
  await side.getByRole('button', { name: /^Show skirmish score trend for / }).click();
  await stay(['.trend-legend-dot', '.info-popover .pop-bar-fill'], ['.trend-time', rows]);
  expect(await unique('.trend-time-fill'), 'the block clock, in the system highlight').toEqual(['rgba(5, 0, 73, 0.8) none']);
  expect(await unique('.trend-time-tick'), 'its ticks, in the ground colour').toEqual(['rgb(255, 255, 255) none']);
  expect(await unique('.trend-live-dot'), "the playing block's dot: the text's colour").toEqual([TEXT]);
  expect(await paints('.pop-bar-total .pop-bar-track'), 'the total has no track').toEqual(['rgba(0, 0, 0, 0) none']);
  await pop.getByRole('tab', { name: 'By map' }).click();
  await stay(['.bymap-key', '.bymap-bar.is-lead .bymap-fill'], []);
  await close();
  for (const button of ['.map-kd-btn', '.activity-info-btn']) {
    await side.locator(button).click();
    await stay(['.info-popover .pop-bar-fill'], [rows]);
    await close();
  }
  await page.getByRole('button', { name: 'Show the VP race of NA Tier 1' }).click();
  await expect(page.locator('.vp-race-now')).toBeAttached();
  expect(await unique('.vp-race-now', ['stroke']), "the chart's line at now, the text's colour").toEqual(['rgb(0, 0, 0)']);
  expect(await unique('.vp-race-small', ['fill']), 'the words over the chart and under it, too').toEqual(['rgb(0, 0, 0)']);
  await pop.getByRole('button', { name: 'Finish' }).click();
  await stay(['.vp-race-have', '.vp-race-rest'], ['.vp-race-bar']);
  await close();
  await page.getByRole('button', { name: 'Show the matchup of NA Tier 1' }).click();
  await stay(['.matchup-bars i', '.matchup-line i', '.matchup-line u', '.matchup-track i'], ['.matchup-track']);
  expect(await unique('.matchup-totals > div', ['color']), 'the letters of its cards, which bring a dark ground').toEqual(['rgb(255, 255, 255)']);
  await close();
  const release = await hold(page, /\/v2\/guild\/search\?/);
  const asked = search(page, wvw.guilds[0]);
  await stay(['.btn-pips span'], []);
  release();
  await asked;
  await stay(['.search-rival .search-dot'], []);

  const tier = await firstTier(page);
  await openMap(page, wvw, tier.button);
  await pop.locator('.wvw-board-row[data-focus-color] [data-focus-type]').filter({ visible: true }).first().click();
  await stay(['.wvw-scorebar-seg', '.wvw-focus-dot'], []);
  // A tower on its way up a tier: it has both the shields and the yak bar.
  const body = await keptMatch(page, tier.id);
  const tower = body.maps.find(m => m.type === 'Center').objectives.find(o => o.type === 'Tower');
  tower.yaks_delivered = 30;
  await answer(page, tier.url, body);
  await later(page, wvw, 31000);
  await pop.locator(`.wvw-marker[data-obj="${tower.id}"]`).dispatchEvent('click');
  await stay(['.wvw-yakbar i'], ['.wvw-yakbar']);
  expect(await unique('.wvw-tierchip i'), "the tier shields: the text's colour").toEqual([TEXT]);
  await close();
  await wvw.settle();
});

// Against what is behind them, on a dark system ground and on a light one: the faded bars are seen, and the leader's
// more.
test('in high contrast the leader of a By map box stands out over the others on either ground', async ({ page, wvw }) => {
  await load(page, wvw);
  await page.locator('.standing-match[data-match-id="1-1"] .side-red').getByRole('button', { name: /^Show skirmish score trend for / }).click();
  await page.locator(POP).getByRole('tab', { name: 'By map' }).click();
  await expect(page.locator('.bymap-bar.is-lead').first()).toBeVisible();
  for (const colorScheme of ['dark', 'light']) {
    await page.emulateMedia({ forcedColors: 'active', colorScheme });
    const boxes = await page.locator('.bymap-box').evaluateAll((all, ground) => {
      const rgb = e => {
        const c = getComputedStyle(e).backgroundColor, n = c.match(/[\d.]+/g).map(Number);
        return { v: n.slice(0, 3).map(x => c.startsWith('color(') ? x : x / 255), a: n[3] ?? 1 };
      };
      const light = v => v.map(x => (x <= 0.04045 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4))
        .reduce((sum, x, i) => sum + x * [0.2126, 0.7152, 0.0722][i], 0.05);
      const against = bar => {
        const track = rgb(bar.querySelector('.bymap-track'));
        const under = light(track.v.map(x => x * track.a + ground * (1 - track.a)));
        const fill = light(rgb(bar.querySelector('.bymap-fill')).v);
        return Math.max(fill, under) / Math.min(fill, under);
      };
      return all.map(box => {
        const bars = [...box.querySelectorAll('.bymap-bar')];
        const of = lead => bars.filter(b => b.classList.contains('is-lead') === lead).map(against);
        return { lead: of(true), rest: of(false) };
      });
    }, colorScheme === 'dark' ? 0 : 1);
    expect(boxes, `${colorScheme}: one a map`).toHaveLength(4);
    for (const { lead, rest } of boxes) {
      expect([lead.length, rest.length], `${colorScheme}: a leader and two behind`).toEqual([1, 2]);
      expect(Math.min(...rest), `${colorScheme}: a faded bar against the ground`).toBeGreaterThan(1.7);
      expect(lead[0], `${colorScheme}: the leader's contrast over the next`).toBeGreaterThan(Math.max(...rest));
    }
  }
});

test.describe('in high contrast, midweek', () => {
  test.use({ timeline: playing(90) });

  test('the captures window keeps its bars and its team cards', async ({ page, wvw }) => {
    // The window draws its bars only with the counts of each type.
    const types = Object.fromEntries(['camp', 'tower', 'keep', 'castle'].map(type => [type, { red: 3, blue: 1, green: 2 }]));
    await copyTaken(page, wvw, { count: (e, taken) => ({ ...taken, types }) });
    await load(page, wvw);
    await page.locator('.standing-match[data-match-id="1-1"] .captures-btn').first().click();
    const paints = (sel, ...props) => page.locator(`${POP} ${sel}`)
      .evaluateAll((all, props) => all.map(e => props.map(p => getComputedStyle(e)[p]).join(' ')), props);
    await expect(page.locator(`${POP} .captures-one i`)).toHaveCount(12);
    const own = { bars: await paints('.captures-one i', 'backgroundColor'), cards: await paints('.captures-team', 'backgroundImage', 'color') };
    for (const colorScheme of ['dark', 'light']) {
      await page.emulateMedia({ forcedColors: 'active', colorScheme });
      expect(await paints('.captures-one i', 'backgroundColor'), `${colorScheme}: the bars, in their teams' colours`).toEqual(own.bars);
      expect(await paints('.captures-team', 'backgroundImage', 'color'), `${colorScheme}: the team cards and their white letters`).toEqual(own.cards);
      // On a light ground the see-through gradient alone would leave the white letters unread.
      expect([...new Set(await paints('.captures-team', 'backgroundColor'))], `${colorScheme}: a dark ground under each card`).toEqual(['rgb(23, 27, 33)']);
    }
  });
});

test.describe('in high contrast, after time away', () => {
  test.use({ timeline: missed(150, 30) });

  test("the summary's chips keep the dot of who held the objective", async ({ page, wvw }) => {
    await load(page, wvw);
    await openMap(page, wvw, (await firstTier(page)).button);
    await awayAndBack(page, wvw, 25 * MIN);
    await wvw.settle();
    const dots = () => page.locator(`${POP} .wvw-chip-from`).evaluateAll(all => all.map(e => getComputedStyle(e).backgroundColor));
    await expect(page.locator(`${POP} .wvw-chip-from`).first()).toBeAttached();
    const own = await dots();
    await page.emulateMedia({ forcedColors: 'active' });
    expect(await dots()).toEqual(own);
  });
});

// ---- a balloon gives the focus back -----------------------------------------
const inHighlights = (page, name) => page.getByRole('region', { name: /^Highlights, / }).getByRole('button', { name });
const mapUp = page => expect(page.locator(`${POP} .wvw-plot g[role='button']`).first()).toBeAttached();

test('a map opened from a Highlights tile gives the focus back to that tile, on screen; the next balloon does not', async ({ page, wvw }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await load(page, wvw);
  const closings = {
    Escape: () => page.keyboard.press('Escape'),
    'the X': () => page.locator(POP).getByRole('button', { name: 'Close' }).press('Enter'),
    'the backdrop': () => page.locator('.info-popover-backdrop').click({ position: { x: 2, y: 2 } }),
  };
  for (const [name, close] of Object.entries(closings)) {
    const tile = inHighlights(page, name === 'the X' ? /^Busiest map/ : /^Hottest fight/);
    await tile.focus();
    await page.keyboard.press('Enter');
    await mapUp(page);
    const at = await page.evaluate(() => window.scrollY);
    await close();
    await expect(page.locator(POP), name).toHaveCount(0);
    await expect(tile, `${name}: the tile`).toBeFocused();
    await expect(tile, `${name}: the tile on screen`).toBeInViewport({ ratio: 1 });
    expect(await page.evaluate(() => window.scrollY), `${name}: a tile still on screen moves nothing`).toBe(at);
  }
  const maps = page.locator('.tier-map-btn').first();
  await maps.press('Enter');
  await mapUp(page);
  await page.keyboard.press('Escape');
  await expect(maps, 'opened from its own button').toBeFocused();
});

test('closing a map leaves the page where the person scrolled it; a balloon that closes by itself does not move it', async ({ page, wvw }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await load(page, wvw);
  const tile = inHighlights(page, /^Hottest fight/);
  await tile.press('Enter');
  await mapUp(page);
  await page.evaluate(() => window.scrollBy(0, 1500));
  // A line gained above the tile while the person was away from it.
  await page.evaluate(() => { document.body.style.paddingTop = '16px'; });
  const at = await page.evaluate(() => window.scrollY);
  await page.keyboard.press('Escape');
  await expect(tile).toBeFocused();
  await expect(tile, 'the tile, left behind by the scroll').not.toBeInViewport();
  expect(await page.evaluate(() => window.scrollY)).toBe(at);
  // A new width closes the balloon and lays the page out again, its button far down.
  await page.setViewportSize({ width: 1280, height: 800 });
  // The resize is told on the next frame, and would close a balloon opened before it.
  await page.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))));
  const button = page.locator('#standingsGridNA > .standing-match').last().getByRole('button', { name: /^Show guilds on / }).last();
  await button.press('Enter');
  await expect(page.locator(POP)).toBeVisible();
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(page.locator(POP)).toHaveCount(0);
  await expect(button).toBeFocused();
  await expect(button, 'not pulled to it').not.toBeInViewport();
  // Scrolled back up, away from where the balloon was opened: the close stays there.
  await button.press('Enter');
  await expect(page.locator(POP)).toBeVisible();
  await page.evaluate(() => window.scrollTo(0, 0));
  await page.keyboard.press('Escape');
  await expect(button).toBeFocused();
  expect(await page.evaluate(() => window.scrollY), 'left at the top').toBe(0);
  // The page takes the button above the screen, with nobody scrolling.
  await button.scrollIntoViewIfNeeded();
  await button.press('Enter');
  await expect(page.locator(POP)).toBeVisible();
  await page.evaluate(() => { document.documentElement.style.overflowAnchor = 'none'; document.body.style.marginTop = '-900px'; });
  await expect(button).not.toBeInViewport();
  await page.keyboard.press('Escape');
  await expect(button, 'brought down from above').toBeInViewport({ ratio: 1 });
});

// The Highlights painted again under the open map: kills counted on, then the turn of the week, whose Busiest map tile
// has nothing to open.
test.describe('the Highlights painted again under the map a tile opened', () => {
  test.use({ clock: 'playwright', timeline: gw2.match(FOCUS).resetOnTime().advance(12).pageOpens().advance(5).newWeek().advance(30), viewport: { width: 390, height: 844 } });

  test('the new tile takes the focus; with no tile to take it, the match\'s Maps button does, brought to the screen', async ({ page, wvw }) => {
    await load(page, wvw);
    await stopClock(page, wvw);
    const hot = inHighlights(page, /^Hottest fight/);
    let was = await hot.elementHandle();
    await hot.press('Enter');
    await mapUp(page);
    await jump(page, wvw, 5 * MIN);
    await expect.poll(() => was.evaluate(e => e.isConnected), 'the tile, painted again').toBe(false);
    await page.keyboard.press('Escape');
    await expect(hot).toBeFocused();
    await expect(hot).toBeInViewport({ ratio: 1 });

    const busy = inHighlights(page, /^Busiest map/);
    await busy.press('Enter');
    await mapUp(page);
    await jump(page, wvw, wvw.timeline.end + 3 * MIN - await wvw.now() + wvw.recordedAt);
    await page.clock.runFor(MIN);
    await wvw.settle();
    await expect(busy, 'nothing to open in the new week yet').toHaveCount(0);
    await page.locator(POP).getByRole('button', { name: 'Close' }).press('Enter');
    const focused = page.locator(':focus');
    await expect(focused).toHaveAccessibleName(/Tier \d/);
    await expect(focused, 'the Maps button, on screen').toBeInViewport({ ratio: 1 });
  });
});
