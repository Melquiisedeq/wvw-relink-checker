// The found team's card shines for a second (the sheen) when the arrow brings it into view. A
// standings repaint in that second, the push's, plays the sheen again and does not drop it; one
// after it leaves the card as it is.
import { test, expect } from './support/fixtures.mjs';
import { FOCUS, MIN, livePush, playing } from './support/scenarios.mjs';
import { load, play } from './support/steps.mjs';
import { scoreOf } from './support/page.mjs';

test.use({ viewport: { width: 1280, height: 800 }, timeline: playing(), clock: 'playwright', origin: 'https://wvwrelink.com', reducedMotion: 'reduce' });
test.describe.configure({ timeout: 120 * 1000 });

const field = page => page.getByRole('combobox', { name: 'Guild name, exactly as in game' });
const sheen = page => page.locator('.standing-side .found-mark.is-fresh');

// The world moves on two minutes, before the search: the page's clock may not jump while the mark runs.
async function moveOn(page, wvw) {
  await page.clock.setSystemTime(await wvw.now() + 2 * MIN);
  // Paused: the page's clock moves only by runFor, so the repaint's age is the steps' sum.
  for (let ahead = 100; ; ahead *= 2) {
    try { return await page.clock.pauseAt(await wvw.now() + ahead); }
    catch (e) { if (!/past/.test(String(e)) || ahead > 5000) throw e; }
  }
}

for (const [gap, stays] of [[200, true], [3000, false]]) {
  test(`a push repaint ${gap} ms after the card's mark came: ${stays ? 'the sheen plays again' : 'no new sheen'}`, async ({ page, wvw }) => {
    await page.addInitScript('Math.random = () => 0.1;');
    const push = await livePush(page, wvw);
    push.greet = false;
    await load(page, wvw);
    await expect.poll(() => push.open, 'the socket is open').toBe(1);
    push.greet = true;
    // The matches come with the message, so the repaint is at once, not after a read's wait.
    push.data = true;
    await play(page, 31 * 1000);
    await wvw.settle();
    await moveOn(page, wvw);
    await field(page).focus();
    await page.keyboard.insertText(wvw.guilds[0]);
    await page.getByRole('button', { name: 'Check' }).click();
    const team = await page.locator('#searchAnswer .search-team').textContent();
    await page.getByRole('button', { name: new RegExp(`^Show ${team} in the standings`) }).click();
    await expect(page.locator('.tier-spot')).toHaveCount(1);
    await page.clock.runFor(400);
    await expect(sheen(page), 'the mark comes with its sheen').toHaveCount(1);
    await page.clock.runFor(gap);
    await page.locator('.found-mark').evaluate(e => e.setAttribute('data-first', ''));
    const drawn = await scoreOf(page, FOCUS);
    const told = await wvw.told();
    const want = told.matches.find(m => m.id === FOCUS).score;
    expect(want, 'the world moved on').toBeGreaterThan(drawn);
    await push.tell(told);
    await page.clock.runFor(400);
    await expect.poll(() => scoreOf(page, FOCUS), 'the pushed score is on the list').toBe(want);
    await expect(page.locator('.found-mark[data-first]'), 'the repaint put a new mark layer on the card').toHaveCount(0);
    await expect(page.locator('.standing-side .found-mark'), 'the mark is still on its card').toHaveCount(1);
    await expect(sheen(page)).toHaveCount(stays ? 1 : 0);
    await wvw.settle();
  });
}
