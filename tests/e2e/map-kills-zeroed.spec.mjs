// The game zeroes the three borderlands' kills mid-week with the page open on a fight on Red Borderlands
// (support/scenarios.mjs bordersZeroed), the map open throughout and read every minute, no gap: fewer kills under a
// higher score are refused as a group behind, and each refusal asks for our readers' rows again, until those show
// the zero has stayed (js/maps-early.js, killRestarts); then the zeroed body is taken and the map counts from zero.
import { test, expect } from './support/fixtures.mjs';
import { load, openMap, jump } from './support/steps.mjs';
import { FOCUS, MIN, bordersZeroed } from './support/scenarios.mjs';

test.use({ clock: 'playwright', locale: 'en-US', viewport: { width: 1280, height: 900 }, reducedMotion: 'reduce' });

const POP = '.info-popover';
const corner = page => page.locator(POP).getByRole('button', { name: /^(\d+|–) kills/ });
const redTab = page => page.locator(`${POP} .wvw-tab[data-type="RedHome"]`);

test.describe('the borderlands zeroed by the game, the map open', () => {
  test.use({ timeline: bordersZeroed(6, 45) });
  test('Red Borderlands lights again from zero, the tab visible throughout, without a reload', async ({ page, wvw }) => {
    test.setTimeout(90 * 1000);   // 84 half-minute leaps, each settled
    await load(page, wvw);
    await openMap(page, wvw, page.locator(`.tier-map-btn[aria-label*="NA Tier ${FOCUS.split('-')[1]}"]`));
    await expect(redTab(page), 'the state: a fight on Red Borderlands before the zero').toHaveAttribute('title', /^Red Borderlands — \d+ kills/);
    // 10 min after the zero: not yet known to stay.
    await jump(page, wvw, 16 * MIN, { times: 32 });
    expect(await redTab(page).getAttribute('title'), '16 min after the opening: no swords yet').toBe('Red Borderlands');
    // 36 min after: the rows of the last 30 min show it stayed; the next minute's body is taken.
    await jump(page, wvw, 26 * MIN, { times: 52 });
    await expect(redTab(page), '42 min after the opening: Red Borderlands lit, 6 a minute from zero')
      .toHaveAttribute('title', 'Red Borderlands — 60 kills in 10 min, more than any other map');
    await expect(corner(page), 'the corner (EBG, 2 a minute) counts on the newest body').toHaveText(/^20\s*kills\s*·\s*10 ?min/);
  });
});
