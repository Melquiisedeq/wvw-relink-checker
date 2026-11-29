// Kills published in steps (support/scenarios.mjs killSteps, the score rising every minute) with the map open
// from the opening to the end: the open map rereads the history only after a gap or while counting from its own
// readings, so the start of every later stall lives only in this page's own log. Every figure still says the stall's pace, read every half minute:
// the map's kills corner, the EBG tab's title and the Hottest fight.
import { test, expect } from './support/fixtures.mjs';
import { load, openMap } from './support/steps.mjs';
import { FOCUS, killSteps } from './support/scenarios.mjs';

test.use({ clock: 'playwright', locale: 'en-US', viewport: { width: 1280, height: 900 } });

const POP = '.info-popover';
const tier = FOCUS.split('-')[1];
const hottest = page => page.getByRole('region', { name: /^Highlights, / }).getByRole('button', { name: /^Hottest fight/ });
const corner = page => page.locator(POP).getByRole('button', { name: /^(\d+|–) kills/ });

// The map opened right after the load and never closed; from `from` to `min` minutes, every half minute.
async function watchOpen(page, wvw, { from, min }) {
  await load(page, wvw);
  await openMap(page, wvw, page.locator(`.tier-map-btn[aria-label*="NA Tier ${tier}"]`));
  const seen = [];
  for (let i = 1; i <= min * 2; i++) {
    await page.clock.fastForward(30 * 1000);
    await wvw.settle();
    if (i < from * 2) continue;
    const said = (await corner(page).innerText()).replace(/\s+/g, ' ');
    const c = said.match(/^(\d+) kills (?:·|in) (\d+) ?m/);
    const name = await hottest(page).getAttribute('aria-label');
    const h = name.match(new RegExp(`^Hottest fight, NA · T${tier}: (\\d+) kills per 10 minutes on Eternal Battlegrounds,`));
    seen.push({
      at: `${i / 2} min after opening`, said, kills: c && Number(c[1]), mins: c && Number(c[2]), name, n: h && Number(h[1]),
      tab: await page.locator(`${POP} .wvw-tab[data-type="Center"]`).getAttribute('title'),
    });
  }
  return seen;
}

test.describe('kills in steps of 14 min, the map open throughout', () => {
  test.use({ timeline: killSteps(14, 12, 56) });
  test('each step counts over its whole stall: 168 kills in 14 min, 120 per 10 min', { tag: '@quarantine' }, async ({ page, wvw }) => {
    const seen = await watchOpen(page, wvw, { from: 15.5, min: 50 });
    for (const s of seen) {
      expect([s.kills, s.mins >= 13 && s.mins <= 15], `${s.at}: the corner's "${s.said}", one step over its stall`).toEqual([168, true]);
      expect(s.n, `${s.at}: "${s.name}", the pace is 120 per 10 min`).not.toBeNull();
      expect(s.n, `${s.at}: "${s.name}", the pace is 120 per 10 min`).toBeLessThanOrEqual(125);
      // The Hottest fight is the corner's count per 10 min: 168 over 13 to 15 min, so 112 at least.
      expect(Math.abs(s.n - s.kills * 10 / s.mins), `${s.at}: "${s.name}" against the corner's "${s.said}"`).toBeLessThanOrEqual(1);
      if (s.tab !== 'Eternal Battlegrounds') {
        expect(s.tab, `${s.at}: the tab's title with swords`).toBe(`Eternal Battlegrounds — ${s.kills} kills in ${s.mins} min, more than any other map`);
      }
    }
  });
});

// A stall of 24 min, 3 a minute: 72 kills over 24 min, the swords held, until the stall's start is past the log's keep.
test.describe('a step after 24 min of still kills, the map open throughout', () => {
  test.use({ timeline: killSteps(24, 3, 48) });
  test('counts over the whole stall', async ({ page, wvw }) => {
    const seen = await watchOpen(page, wvw, { from: 26, min: 40 });
    for (const s of seen) {
      expect([s.kills, s.mins], `${s.at}: the corner's "${s.said}"`).toEqual([72, 24]);
      expect(s.tab, `${s.at}: the tab's title, no swords`).toBe('Eternal Battlegrounds');
    }
  });
});
