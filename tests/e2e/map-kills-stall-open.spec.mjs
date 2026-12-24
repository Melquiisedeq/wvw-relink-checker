// Kills published in steps (support/scenarios.mjs killSteps, the score rising every minute) with the map open
// from the opening to the end: the open map rereads the history only after a gap or while counting from its own
// readings, so the start of every later stall lives only in this page's own log. The clock walks every half minute
// for that log; every figure still says the stall's pace, read at three moments: the map's kills corner, the EBG
// tab's title and the Hottest fight. The corner rounds the stall to whole minutes and the pace does not
// (map-corners.test.mjs, fightCount): they agree within that rounding.
import { test, expect } from './support/fixtures.mjs';
import { load, openMap, paceRange, stopClock } from './support/steps.mjs';
import { FOCUS, killSteps } from './support/scenarios.mjs';

test.use({ clock: 'playwright', locale: 'en-US', viewport: { width: 1280, height: 900 } });

const POP = '.info-popover';
const tier = FOCUS.split('-')[1];
const hottest = page => page.getByRole('region', { name: /^Highlights, / }).getByRole('button', { name: /^Hottest fight/ });
const corner = page => page.locator(POP).getByRole('button', { name: /^(\d+|–) kills/ });

// The map opened right after the load and never closed; the Hottest fight read at each step from `from` on, the
// corner and the tab at each of `at` (minutes after the opening) until the last.
async function watchOpen(page, wvw, { from, at }) {
  const min = Math.max(...at);
  const tiles = [];
  await load(page, wvw);
  await openMap(page, wvw, page.locator(`.tier-map-btn[aria-label*="NA Tier ${tier}"]`));
  // A slow step would land the pass that logs a jump up to a minute late, and the pace be counted over a shorter stall.
  await stopClock(page, wvw);
  const seen = [];
  for (let i = 1; i <= min * 2; i++) {
    await page.clock.fastForward(30 * 1000);
    await wvw.settle();
    if (i < from * 2) continue;
    const name = await hottest(page).getAttribute('aria-label');
    const h = name.match(new RegExp(`^Hottest fight, NA · T${tier}: (\\d+) kills per 10 minutes on Eternal Battlegrounds,`));
    tiles.push({ at: `${i / 2} min after opening`, name, n: h && Number(h[1]) });
    if (!at.includes(i / 2)) continue;
    const said = (await corner(page).innerText()).replace(/\s+/g, ' ');
    const c = said.match(/^(\d+) kills (?:·|in) (\d+) ?m/);
    seen.push({
      at: `${i / 2} min after opening`, said, kills: c && Number(c[1]), mins: c && Number(c[2]), name: tiles.at(-1).name, n: tiles.at(-1).n,
      tip: await corner(page).getAttribute('title'),
      tab: await page.locator(`${POP} .wvw-tab[data-type="Center"]`).getAttribute('title'),
    });
  }
  return { seen, tiles };
}

test.describe('kills in steps of 14 min, the map open throughout', () => {
  test.use({ timeline: killSteps(14, 12, 56) });
  test('each step counts over its whole stall: 168 kills in 14 min, 120 per 10 min', async ({ page, wvw }) => {
    test.setTimeout(90 * 1000);   // 96 half-minute steps, each settled
    const { seen, tiles } = await watchOpen(page, wvw, { from: 15.5, at: [20, 34, 48] });
    for (const t of tiles) {
      expect(t.n, `${t.at}: "${t.name}", the pace is 120 per 10 min`).not.toBeNull();
      expect(t.n, `${t.at}: "${t.name}", the pace is 120 per 10 min`).toBeLessThanOrEqual(125);
    }
    for (const s of seen) {
      expect([s.kills, s.mins >= 13 && s.mins <= 15], `${s.at}: the corner's "${s.said}", one step over its stall`).toEqual([168, true]);
      expect(s.n, `${s.at}: "${s.name}", the pace is 120 per 10 min`).not.toBeNull();
      expect(s.n, `${s.at}: "${s.name}", the pace is 120 per 10 min`).toBeLessThanOrEqual(125);
      // The Hottest fight is the corner's count per 10 min, within the rounding of its minutes.
      const [lo, hi] = paceRange(s.kills, s.mins);
      expect(s.n >= lo && s.n <= hi, `${s.at}: "${s.name}" against the corner's "${s.said}" (${lo} to ${hi})`).toBe(true);
      expect(s.tab, `${s.at}: the tab's title with swords`).toBe(`Eternal Battlegrounds — ${s.kills} kills in ${s.mins} min, more than any other map`);
    }
  });
});

// A stall of 24 min, 3 a minute: 72 kills over 24 min, the swords held, until the stall's start is past the log's keep.
test.describe('a step after 24 min of still kills, the map open throughout', () => {
  test.use({ timeline: killSteps(24, 3, 48) });
  test('counts over the whole stall', async ({ page, wvw }) => {
    test.setTimeout(90 * 1000);   // 78 half-minute steps, each settled
    // Under its floor the stall's pace is not the Hottest fight of the region: that check is map-kills-stall.spec.mjs's.
    const { seen } = await watchOpen(page, wvw, { from: 27, at: [27, 33, 39] });
    for (const s of seen) {
      // The span is between the page's own readings, each stamped on the pass that lands it: a pass late and the
      // stall's 24 min read 24.5 or more, which the corner rounds to 25.
      expect([s.kills, s.mins >= 24 && s.mins <= 25], `${s.at}: the corner's "${s.said}"`).toEqual([72, true]);
      expect(s.tab, `${s.at}: the tab's title, no swords`).toBe('Eternal Battlegrounds');
    }
    // Right after the step, while the step counted whole would light them.
    expect(seen[0].tip, `${seen[0].at}: the corner's title names the stall that held the swords`).toMatch(/ No swords: the kills came all at once after (?:24|25) min with no updates\.$/);
  });
});
