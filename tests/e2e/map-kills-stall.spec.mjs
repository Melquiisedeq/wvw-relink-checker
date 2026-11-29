// Kills published in steps of 14 min (support/scenarios.mjs killSteps, 12 a minute on EBG, the score rising
// every minute): each step's kills were made over the whole stall, so every figure of the fight says that
// pace, never the step as if made in 10 min. The Hottest fight, the map's kills corner and the EBG tab's title
// say one count. Steps of 7 are the control: a step inside the window counts whole, over 10 min.
import { test, expect } from './support/fixtures.mjs';
import { load, openMap } from './support/steps.mjs';
import { FOCUS, killSteps } from './support/scenarios.mjs';

test.use({ clock: 'playwright', locale: 'en-US', viewport: { width: 1280, height: 900 } });

const POP = '.info-popover';
const tier = FOCUS.split('-')[1];
const hottest = page => page.getByRole('region', { name: /^Highlights, / }).getByRole('button', { name: /^Hottest fight/ });
const corner = page => page.locator(POP).getByRole('button', { name: /^(\d+|–) kills/ });

// Every half minute from the opening to `min`, the Hottest fight's kills per 10 min from `from` on; at each of
// `open`, the map opened, its corner (the count and its title) and the EBG tab read, and closed again.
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
    expect(Math.abs(m.tile.n - m.kills * 10 / m.mins), `${at}: "${m.tile.name}" against the corner's "${m.said}"`).toBeLessThanOrEqual(1);
  }
}

test.describe('kills in steps of 14 min', () => {
  test.use({ timeline: killSteps(14, 12, 56) });
  test('each step counts over its stall: 12 a minute, never 168 kills in 10 min', async ({ page, wvw }) => {
    const seen = await watch(page, wvw, { from: 15.5, min: 32, open: [17, 31] });
    same(seen);
    for (const t of seen.tiles) expect(t.n, `${t.at} min after opening: "${t.name}", the pace is 120 per 10 min`).toBeLessThanOrEqual(125);
    for (const m of seen.maps) {
      expect(m.kills, `${m.at} min after opening: the corner's "${m.said}", one step`).toBe(168);
      expect(m.mins, `${m.at} min after opening: the corner's "${m.said}", over the stall`).toBeGreaterThanOrEqual(13);
      expect(m.mins, `${m.at} min after opening: the corner's "${m.said}", over the stall`).toBeLessThanOrEqual(15);
    }
  });
});

test.describe('kills in steps of 7 min', () => {
  test.use({ timeline: killSteps(7, 12, 42) });
  test('a step inside the window counts whole, over 10 min', async ({ page, wvw }) => {
    const seen = await watch(page, wvw, { from: 15.5, min: 32, open: [17, 31] });
    same(seen);
    for (const m of seen.maps) expect(m.mins, `${m.at} min after opening: the corner's "${m.said}"`).toBe(10);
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
    expect(m.tip, 'the corner\'s title').toMatch(/ No swords: the last jump came after 24 min without new kill data\.$/);
  });
});
