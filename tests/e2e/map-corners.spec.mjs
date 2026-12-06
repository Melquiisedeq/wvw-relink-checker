// For the corners the clock is the fixture's
// shim, jumped with wvw.skew; the page's kept bodies, the kill history and the score time
// are planted in the page, and the match is served back so nothing replaces them.
//
// Each test opens a new page and asks of the game only what the recording
// holds: the tier's match (?id=), the lists, and the guild tactics, which the
// recording answers one by one in any order (support/recordings.mjs). A read it
// cannot answer fails the test, naming the address.
import { test, expect } from './support/fixtures.mjs';
import { pastEdge, afterShot } from './support/edge.mjs';
import { answer, fail } from './support/faults.mjs';
import { phone, recordedJson, load, firstTier, openMap, later } from './support/steps.mjs';
import { gw2 } from './support/gw2.mjs';
import { allQuietNow, askKills, forgetKillHistory, keptBody, loadNow, loadSettled,
  quietFor } from './support/page.mjs';
import { FOCUS, killRows } from './support/scenarios.mjs';

test.use({ viewport: { width: 1280, height: 900 }, locale: 'en-US' });

const GAME = 'https://api.guildwars2.com/v2/wvw/matches?id=';
const ALL = 'https://api.guildwars2.com/v2/wvw/matches?ids=all';
const hud = sel => `.info-popover .wvw-plot-wrap ${sel}`;

// The body of `id` one point up in the board's next read, then
// still for `rose` ms; returns it, and its kills by map in the order of the map's tabs.
async function roseAgo(page, wvw, id, rose) {
  const match = structuredClone(await keptBody(page, id));
  match.scores.red += 1;
  await answer(page, ALL, recordedJson(ALL).map(m => (m.id === id ? match : m)));
  await loadNow(page);
  await loadSettled(page);
  if (rose) await later(page, wvw, rose);
  const T = ['Center', 'RedHome', 'BlueHome', 'GreenHome'].map(t => {
    const k = match.maps.find(m => m.type === t)?.kills || {};
    return (k.red || 0) + (k.blue || 0) + (k.green || 0);
  });
  return { match, T };
}

// The balloon of a corner, opened by a tap and closed again.
const balloon = async (page, side) => {
  const btn = page.locator(`.info-popover .wvw-hud-${side} .wvw-hud-btn`);
  await btn.click();
  const said = await page.locator('.info-popover .wvw-hud-note').textContent();
  await btn.click();
  return said;
};
const touchAction = page => page.evaluate(() => getComputedStyle(document.querySelector('.info-popover .wvw-plot-wrap')).touchAction);

test.describe('map corners', () => {
  test('opens as "data from", not amber nor spoken; the kills match the hot tab', async ({ page, wvw }) => {
    await load(page, wvw);
    const badged = page.locator('.tier-map-btn:has(.tier-map-badge)').first();
    await expect(badged, 'a tier button carrying the swords badge').toBeAttached();
    const busiest = /busiest: (.+)$/.exec(await badged.getAttribute('aria-label'))?.[1] || '';
    // The standings' score time made old before the map opens: the corner must
    // not show it. An observer notes any amber or spoken turn from the start.
    await page.evaluate(() => {
      __skewClock(100000); window.__amber = false;
      new MutationObserver(() => {
        if (document.querySelector('.wvw-hud-ago.is-stale') || document.querySelector('.wvw-hud-live')?.textContent) window.__amber = true;
      }).observe(document.body, { subtree: true, childList: true, attributes: true, characterData: true });
    });
    await openMap(page, wvw, badged);
    await expect(page.locator(hud('.wvw-hud-r'))).toBeVisible();
    await expect(page.locator(hud('.wvw-hud-ago')), 'the corner starts with "data from"').toHaveText(/^data from \d/);
    await wvw.settle();
    expect(await page.evaluate(() => window.__amber), 'the corner went amber, or spoke, on opening').toBe(false);
    await expect(page.locator(hud('.wvw-hud-live'))).toHaveText('');
    await expect(page.locator(hud('.wvw-hud-ago.is-stale')), 'amber after the opening read').toHaveCount(0);

    const hot = page.locator('.info-popover .wvw-tab.is-hot');
    await expect(hot, `the button says busiest "${busiest}"`).toHaveText(busiest);
    const hotTab = { type: await hot.getAttribute('data-type'), title: await hot.getAttribute('title') };
    await page.locator(`.info-popover .wvw-tab[data-type="${hotTab.type}"]`).click();
    await expect(page.locator(hud('.wvw-hud-l'))).toBeVisible();
    const kills = await page.locator(hud('.wvw-hud-big')).textContent();
    expect(hotTab.title, `the corner says ${kills} kills`).toContain(` ${kills} kills `);
    await expect(page.locator(hud('.wvw-hud-l.is-cold')), 'swords neutral on the hot tab').toHaveCount(0);

    const cold = await page.evaluate(() => [...document.querySelectorAll('.info-popover .wvw-tab')].find(t => !t.classList.contains('is-lit'))?.dataset.type);
    expect(cold, 'a tab without swords').toBeTruthy();
    await page.locator(`.info-popover .wvw-tab[data-type="${cold}"]`).click();
    await expect(page.locator(hud('.wvw-hud-l.is-cold')), 'the kills corner, neutral, on a tab without swords').toBeVisible();
    // With a hot tab there are rates, so a number. Never a bare 0 from no measurement.
    const big = await page.locator(hud('.wvw-hud-big')).textContent();
    expect(big).toMatch(/^\d+$/);
    // A number always carries the minutes it was counted over.
    const small = await page.locator(hud('.wvw-hud-small')).first().innerText();
    expect(small, `"${big}" with "${small}", a count with no window`).toMatch(/^kills (· \d+ min|in \d+ min)$/);
  });

  test('the same body for 400 s turns it amber; a higher score brings it back', async ({ page, wvw }) => {
    await load(page, wvw);
    const badged = await firstTier(page, page.locator('.tier-map-btn:has(.tier-map-badge)').first());
    const url = GAME + badged.id;
    const one = recordedJson(url);
    await openMap(page, wvw, badged.button);
    await expect(page.locator(hud('.wvw-hud-r'))).toBeVisible();
    // A frozen API: the recorded body answered again on every pull for 400 s
    // more. Each answer arrives; none is new data.
    const same = await answer(page, url, one);
    await later(page, wvw, 400000);
    expect(same.reads, 'pulls of the map over 400 s').toBeGreaterThanOrEqual(1);
    await expect(page.locator(hud('.wvw-hud-ago.is-stale')), 'amber after 6 min of the same body').toHaveText(/^⚠ data from \d/);
    await expect(page.locator(hud('.wvw-hud-live'))).toContainText('No new map data for');
    // Stale data claims no fight; what the kills corner says then is map-corners.test.mjs's.
    await expect(page.locator('.info-popover .wvw-tab.is-hot'), 'swords on stale data').toHaveCount(0);
    same.off();
    // The score one point up: new data, the corner back to a plain "data from".
    await answer(page, url, { ...one, scores: { ...one.scores, red: (Number(one.scores?.red) || 0) + 1 } });
    await later(page, wvw, 31000);
    await expect(page.locator(hud('.wvw-hud-ago')), '"data from" unmarked again on a higher score').toHaveText(/^data from \d/);
    await expect(page.locator(hud('.wvw-hud-ago.is-stale'))).toHaveCount(0);
    await expect(page.locator(hud('.wvw-hud-live'))).toContainText('New map data again');
  });

  test('zoom hides the corners and "home" shows them; a swipe scrolls the page, a drag moves the map', async ({ page, wvw }) => {
    await load(page, wvw);
    await openMap(page, wvw, page.locator('.tier-map-btn').first());
    await expect(page.locator(hud('.wvw-hud-r'))).toBeVisible();
    expect(await touchAction(page), 'the whole map: a swipe must scroll the page').toBe('pan-y');
    expect(await page.evaluate(() => getComputedStyle(document.querySelector('.info-popover')).overscrollBehaviorY)).toBe('contain');
    await page.locator('.info-popover .wvw-zoom button').first().click();
    await expect(page.locator(hud('.wvw-hud-r')), 'corners hidden while zoomed').toBeHidden();
    expect(await touchAction(page), 'the zoomed map: the drag moves the map').toBe('none');
    await page.locator('.info-popover .wvw-zoom button:last-child').click();
    await expect(page.locator(hud('.wvw-hud-r')), 'corners back after "home"').toBeVisible();
    expect(await touchAction(page)).toBe('pan-y');
  });

  test('the cursor is the hand only while zoomed; an objective keeps the pointing hand', async ({ page, wvw }) => {
    await load(page, wvw);
    await openMap(page, wvw, page.locator('.tier-map-btn').first());
    const cursor = sel => page.evaluate(s => getComputedStyle(document.querySelector(s)).cursor, sel);
    const wrap = '.info-popover .wvw-plot-wrap';
    expect(await cursor(wrap), 'the whole map: nothing to drag').toBe('auto');
    expect(await cursor(`${wrap} .wvw-marker`), 'an objective').toBe('pointer');
    await page.locator('.info-popover .wvw-zoom button').first().click();
    await expect(page.locator(wrap)).toHaveClass(/is-zoomed/);
    expect(await cursor(wrap), 'the zoomed map: the drag moves it').toBe('grab');
    expect(await cursor(`${wrap} .wvw-marker`), 'an objective, zoomed').toBe('pointer');
    const box = await page.locator(wrap).boundingBox();
    await page.mouse.move(box.x + 6, box.y + box.height / 2);
    await page.mouse.down();
    await page.mouse.move(box.x + 30, box.y + box.height / 2, { steps: 4 });
    expect(await cursor(wrap), 'dragging').toBe('grabbing');
    await page.mouse.up();
    expect(await cursor(wrap), 'after the drag').toBe('grab');
  });
});

// The kill history says a match stopped before this page ever saw it move:
// the corner opens amber with a dash. A score up clears it. Only /api/kills is
// swapped; the kept matches are put as a first sight with no rise. A history
// with every line old is not trusted: maps-early.test.mjs (ageFromHistory).
test.describe('history ages first sight', () => {
  const reset = async (page, wvw, id, ageOfTarget, ageOfOthers) => {
    const rows = await killRows(page, id, ageOfTarget, ageOfOthers);
    await answer(page, wvw.url + 'api/kills', { rows });
    await allQuietNow(page);
    await askKills(page, { stale: true });
  };
  const kept = quietFor;

  test('a newest line 7 min old opens amber with a dash; a score up clears it', async ({ page, wvw }) => {
    await load(page, wvw);
    const tier = await firstTier(page);
    await reset(page, wvw, tier.id, 7 * 60000, 60000);
    expect(await kept(page, tier.id), 'the match backdated by a live history').toBeGreaterThanOrEqual(6 * 60000);
    await openMap(page, wvw, tier.button);
    await expect(page.locator(hud('.wvw-hud-ago')), 'the corner opens amber').toHaveText(/^⚠ data from /);
    await expect(page.locator(hud('.wvw-hud-ago.is-stale'))).toBeAttached();
    await expect(page.locator(hud('.wvw-hud-big')), 'the kills corner is a dash on opening').toHaveText('–');
    // The score up, on the kept body: back to a plain "data from".
    const bumped = await keptBody(page, tier.id);
    bumped.scores.red = (Number(bumped.scores.red) || 0) + 1;
    await answer(page, GAME + tier.id, bumped);
    await later(page, wvw, 31000);
    await expect(page.locator(hud('.wvw-hud-ago'))).toHaveText(/^data from \d/);
    await expect(page.locator(hud('.wvw-hud-ago.is-stale'))).toHaveCount(0);
  });
});

// The corners' texts for each state are map-corners.test.mjs's. Here what only the browser has: the viewer's
// time zone, and the room the widest texts take on a phone. Times are in ms before now: `top`, when the kills
// reached their newest total; `rows`, [minutes before `top`, kills added on Center]; `rose`, how long ago the
// score last rose.
test.describe('corners by the data clock', () => {
  test.use({ timezoneId: 'America/Sao_Paulo' });

  // The score one point up in the board's next read, still for `rose` ms after; then the kill history forgotten
  // and served on top of the body's; returns the body, to serve back.
  const plant = async (page, wvw, id, sc) => {
    const { match, T } = await roseAgo(page, wvw, id, sc.rose || 0);
    await forgetKillHistory(page);
    const now = await wvw.now();
    const rows = sc.rows.map(([mins, bonus]) => [now - sc.top - mins * 60e3, id, ...T.map((n, k) => (k === 0 ? n + bonus : n))]);
    await answer(page, wvw.url + 'api/kills', { rows });
    await askKills(page, { stale: true });
    return match;
  };
  const open = async (page, wvw, sc) => {
    await load(page, wvw);
    const tier = await firstTier(page);
    await answer(page, GAME + tier.id, await plant(page, wvw, tier.id, sc));
    await openMap(page, wvw, tier.button);
    await page.locator('.info-popover .wvw-tab[data-type="Center"]').click();
    await expect(page.locator(hud('.wvw-hud-l'))).toBeVisible();
    await expect(page.locator(hud('.wvw-hud-r'))).toBeVisible();
    return tier;
  };

  // Nothing past the corners' room either side of the score bar, nor past the screen's edge, at 390 and 320 px.
  const roomAt = async (page, wvw, what) => {
    for (const width of [390, 320]) {
      const cdp = await phone(page, width, { exact: false });
      await wvw.settle();
      const room = await page.evaluate(() => {
        const r = s => { const e = document.querySelector('.info-popover .wvw-plot-wrap ' + s); return e && e.offsetParent ? e.getBoundingClientRect() : null; };
        const l = r('.wvw-hud-l .wvw-hud-btn'), rt = r('.wvw-hud-r .wvw-hud-btn'), bar = r('.wvw-scorebar');
        return { left: l && bar ? Math.round(l.right - bar.left) : null, right: rt && bar ? Math.round(bar.right - rt.left) : null };
      });
      await afterShot(page, expect);
      const spill = (await page.evaluate(pastEdge)).past;
      expect(room.left !== null && room.right !== null, `${what}, ${width} px: a corner or the score bar is missing`).toBe(true);
      expect(room.left <= 0 && room.right <= 0, `${what}, ${width} px: a corner reaches ${room.left}px / ${room.right}px into the score bar`).toBe(true);
      expect(spill, `${what}, ${width} px: nothing past the screen's edge`).toEqual([]);
      await cdp.send('Emulation.clearDeviceMetricsOverride');
    }
  };

  test('the right corner and its balloon say the score time in the viewer\'s zone; one line fits a phone', async ({ page, wvw }) => {
    await open(page, wvw, { top: 20e3, rows: [[9, 0], [0, 70]] });
    await expect(page.locator(hud('.wvw-hud-big')), 'the state: a window of 9 min').toHaveText('70');
    const when = await page.locator(hud('.wvw-hud-ago')).getAttribute('datetime');
    const want = await page.evaluate(w => new Date(w).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }), when);
    await expect(page.locator(hud('.wvw-hud-ago')), 'the right corner').toHaveText(`data from ${want}`);
    expect(await page.evaluate(w => new Date(w).getUTCHours() !== new Date(w).getHours(), when), "the time is in the viewer's zone, not UTC's hour").toBe(true);
    const tip = await balloon(page, 'r');
    expect(tip, 'the right balloon').toMatch(/^Score last changed at .*\. This page checks the game every 30 s; last answer \d+ (s|min) ago\. The game's data runs about 40 s behind play\.$/);
    expect(tip).toContain(`Score last changed at ${want}`);
    // The one-line count keeps to its room on a phone too.
    await roomAt(page, wvw, '"kills · 9 min"');
  });

  // The widest left text, "no new kills since before HH:MM", then the right one amber and the left "⚠ data up to".
  test('on a phone the widest texts keep to the corners\' room either side of the score bar', async ({ page, wvw }) => {
    const rows = Array.from({ length: 30 }, (_, i) => [145 - i * 5, 0]);
    await open(page, wvw, { top: 2 * 60e3, rows });
    await expect(page.locator(hud('.wvw-hud-small2')), 'the state: still all along').toHaveText(/^no new kills since before \S+ \S+$/);
    await roomAt(page, wvw, '"no new kills since before"');
    await later(page, wvw, 7 * 60e3);
    await expect(page.locator(hud('.wvw-hud-ago')), 'the state: the score 7 min old').toHaveText(/^⚠ data from /);
    await expect(page.locator(hud('.wvw-hud-small2')), 'the state: the API behind').toHaveText(/^⚠\sdata up to \S+ \S+$/);
    await roomAt(page, wvw, '"⚠ data from" and "⚠ data up to"');
  });
});

// Both the Worker's history and the sheet down. The page's own log of its readings is the subject: the clock
// walks in four pulls 3 min apart, the fewest that put one 8 to 15 min behind the last.
test.describe('no kill history mid-week', () => {
  test.use({ timezoneId: 'America/Sao_Paulo', timeline: gw2.match(FOCUS).advance(12).pageOpens().advance(30) });
  test('the page counts itself: a dash with its tip, then a number', async ({ page, wvw }) => {
    await fail(page, wvw, /\/api\/kills$/);
    await fail(page, wvw, /^https:\/\/docs\.google\.com\//);
    await load(page, wvw);
    const tier = await firstTier(page);
    await openMap(page, wvw, tier.button);
    await page.locator('.info-popover .wvw-tab[data-type="Center"]').click();
    const big = page.locator(hud('.wvw-hud-big'));
    await expect(big, 'no reading yet').toHaveText('–');
    const opened = await page.evaluate(() => Date.now());
    const clock = ms => page.evaluate(t => new Date(t).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }), ms);
    expect(await balloon(page, 'l'), 'the tip names the start and the end of the count')
      .toBe(`Counting since ${await clock(opened)}, ready about ${await clock(opened + 10 * 60e3)}: the kill history does not reach 10 minutes back yet.`);
    for (let i = 0; i < 4; i++) await later(page, wvw, 3 * 60e3);
    await expect(big, 'the page measured the window by itself').toHaveText(/^\d+$/);
    expect(await balloon(page, 'l')).toMatch(/^Player kills on this map in the last \d+ minutes\./);
  });
});
