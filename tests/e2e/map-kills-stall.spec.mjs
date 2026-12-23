// Kills published in steps of 14 min (support/scenarios.mjs killSteps, 12 a minute on EBG, the score rising
// every minute): each step's kills were made over the whole stall, so every figure of the fight says that
// pace, never the step as if made in 10 min. The Hottest fight, the map's kills corner and the EBG tab's title
// say one count, within the rounding of the corner's minutes. A step inside the window counting whole is
// map-corners.test.mjs's (stall25, stall19). After a stall of 24 min the step counts over it, swords held.
import { test, expect } from './support/fixtures.mjs';
import { load, openMap, paceRange } from './support/steps.mjs';
import { FOCUS, killSteps, killStepsAfterJump } from './support/scenarios.mjs';

test.use({ clock: 'playwright', locale: 'en-US', viewport: { width: 1280, height: 900 } });

const POP = '.info-popover';
const tier = FOCUS.split('-')[1];
const hottest = page => page.getByRole('region', { name: /^Highlights, / }).getByRole('button', { name: /^Hottest fight/ });
const corner = page => page.locator(POP).getByRole('button', { name: /^(\d+|–) kills/ });

// The clock walks every half minute from the opening to `min`, the board's reads being this page's log; the
// Hottest fight's kills per 10 min read at each step from `from` on; at each of `open`, the map opened, its
// corner and the EBG tab read, and closed.
async function watch(page, wvw, { from, min, open }) {
  await load(page, wvw);
  const tiles = [];
  const maps = [];
  for (let i = 1; i <= min * 2; i++) {
    await page.clock.fastForward(30 * 1000);
    await wvw.settle();
    if (i < from * 2) continue;
    const name = await hottest(page).getAttribute('aria-label');
    const h = name.match(new RegExp(`^Hottest fight, NA · T${tier}: (\\d+) kills per 10 minutes on Eternal Battlegrounds,`));
    tiles.push({ at: i / 2, name, n: h && Number(h[1]) });
    if (!open.includes(i / 2)) continue;
    await openMap(page, wvw, page.locator(`.tier-map-btn[aria-label*="NA Tier ${tier}"]`));
    const said = (await corner(page).innerText()).replace(/\s+/g, ' ');
    const tip = await corner(page).getAttribute('title');
    const tab = await page.locator(`${POP} .wvw-tab[data-type="Center"]`).getAttribute('title');
    const c = said.match(/^(\d+) kills (?:·|in) (\d+) ?m/);
    maps.push({ at: i / 2, said, tip, tab, tile: tiles[tiles.length - 1], kills: c && Number(c[1]), mins: c && Number(c[2]) });
    await page.keyboard.press('Escape');
    await expect(page.locator(POP)).toHaveCount(0);
  }
  return { tiles, maps };
}

// The figures agree: the tab's title, with swords, is the corner's; the Hottest fight, the corner's per 10 min.
function same({ tiles, maps }, lit = true) {
  for (const t of tiles) expect(t.n, `${t.at} min after opening: the Hottest fight on EBG of T${tier}, "${t.name}"`).not.toBeNull();
  for (const m of maps) {
    const at = `${m.at} min after opening`;
    expect(m.kills, `${at}: the corner counts, "${m.said}"`).not.toBeNull();
    expect(m.tab, `${at}: the tab's title`).toBe(lit ? `Eternal Battlegrounds — ${m.kills} kills in ${m.mins} min, more than any other map` : 'Eternal Battlegrounds');
    const [lo, hi] = paceRange(m.kills, m.mins);
    expect(m.tile.n >= lo && m.tile.n <= hi, `${at}: "${m.tile.name}" against the corner's "${m.said}" (${lo} to ${hi})`).toBe(true);
  }
}

test.describe('kills in steps of 14 min', () => {
  test.use({ timeline: killSteps(14, 12, 56) });
  test('each step counts over its stall: 12 a minute, never 168 kills in 10 min', async ({ page, wvw }) => {
    const seen = await watch(page, wvw, { from: 15.5, min: 31, open: [17, 24, 31] });
    same(seen);
    for (const t of seen.tiles) expect(t.n, `${t.at} min after opening: "${t.name}", the pace is 120 per 10 min`).toBeLessThanOrEqual(125);
    for (const m of seen.maps) {
      expect(m.kills, `${m.at} min after opening: the corner's "${m.said}", one step`).toBe(168);
      expect(m.mins, `${m.at} min after opening: the corner's "${m.said}", over the stall`).toBeGreaterThanOrEqual(13);
      expect(m.mins, `${m.at} min after opening: the corner's "${m.said}", over the stall`).toBeLessThanOrEqual(15);
    }
  });
});

// A step after 24 min of still kills, 3 a minute: 72 kills, 30 per 10 min over the stall, no swords past 20 min of
// stall; the title still names the stall, since the step counted whole would light them.
test.describe('a step after 24 min of still kills', () => {
  test.use({ timeline: killSteps(24, 3, 48) });
  test('counts over the stall, and the corner says the stall held the swords', async ({ page, wvw }) => {
    const seen = await watch(page, wvw, { from: 27, min: 27, open: [27] });
    same(seen, false);
    const [m] = seen.maps;
    expect([m.kills, m.mins], `the corner's "${m.said}"`).toEqual([72, 24]);
    expect(m.tip, 'the corner\'s title').toMatch(/ No swords: the kills came all at once after 24 min with no updates\.$/);
    // The count spans the stall: the Hottest fight says the data paused.
    expect(m.tile.name, 'the Hottest fight').toMatch(/, game data paused · \d{1,2}:\d{2} [AP]M\. Open the live map on it$/);
  });
});

// The jump after 24 min of still kills, then steps of 3 min: the last step is short, but the 10 min window still holds
// the jump, so the Hottest fight keeps saying the data paused, at the stall's start, until the jump leaves the window.
test.describe('the normal steps after a jump', () => {
  test.use({ timeline: killStepsAfterJump(24, 3, 12, 45) });
  test('the Hottest fight says the data paused while the window holds the jump, then "now"', async ({ page, wvw }) => {
    const { tiles } = await watch(page, wvw, { from: 26, min: 41, open: [] });
    const paused = tiles.filter(t => t.at >= 26 && t.at <= 34);
    expect(paused.length).toBeGreaterThan(0);
    for (const t of paused) expect(t.name, `${t.at} min after opening`).toMatch(/, game data paused · \d{1,2}:\d{2} [AP]M\. Open the live map on it$/);
    // The hour is the stall's start, not the jump's; from 30 min on only the window holds the jump.
    const [, hh, mm, ap] = paused.find(t => t.at >= 30).name.match(/paused · (\d{1,2}):(\d{2}) ([AP]M)/);
    const shown = ((Number(hh) % 12) + (ap === 'PM' ? 12 : 0)) * 60 + Number(mm);
    const now = await page.evaluate(() => { const d = new Date(); return d.getHours() * 60 + d.getMinutes(); });
    expect((now - shown + 1440) % 1440, 'minutes between the stall\'s start shown and now').toBeGreaterThanOrEqual(26);
    const last = tiles[tiles.length - 1];
    expect(last.name, `${last.at} min after opening, the jump out of the window`).toMatch(/, now\. Open the live map on it$/);
  });
});

// The same state in the map's corner: the window's kills are counted over the stall since it began, so from the jump
// to the window's end the corner and the Hottest fight say the pace of 12 a minute, never the jump as 10 min's.
test.describe('the corner while the window holds the jump', () => {
  test.use({ timeline: killStepsAfterJump(24, 3, 12, 45) });
  test('counts over the stall: about 120 per 10 min, the balloon naming the stall', async ({ page, wvw }) => {
    const { tiles, maps } = await watch(page, wvw, { from: 30, min: 36, open: [32] });
    const [m] = maps;
    expect(m.said, 'the corner').toMatch(/^\d+ kills · \d+ min$/);
    expect(m.mins, 'minutes the corner counts over').toBeGreaterThanOrEqual(30);
    expect(m.mins, 'minutes the corner counts over').toBeLessThanOrEqual(31);
    const [lo, hi] = paceRange(m.kills, m.mins);
    expect(lo, 'the corner\'s pace per 10 min').toBeLessThanOrEqual(125);
    expect(hi, 'the corner\'s pace per 10 min').toBeGreaterThanOrEqual(115);
    expect(m.tip, 'its balloon').toMatch(/No swords: the kills came all at once after 24 min with no updates\.$/);
    // The jump is in the window until 34 min; after it the steps' own spread (4 steps of 36 in 10 min) is another matter.
    for (const t of tiles.filter(t => t.at <= 33.5)) {
      expect(t.n, `${t.at} min after opening: "${t.name}"`).toBeLessThanOrEqual(125);
    }
    // The corner is read as the map opens, a moment after the tile, and its minutes are rounded.
    expect(Math.abs(m.tile.n - m.kills * 10 / m.mins), `the Hottest fight "${m.tile.name}" against the corner "${m.said}"`).toBeLessThanOrEqual(6);
  });
});
