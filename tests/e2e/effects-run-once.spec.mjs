// A page's run-once effects (transitions, CSS animations, element.animate) ride the same clock while
// they last, and whatever stops it hands them back to play out.
import { test, expect } from './support/fixtures.mjs';
import { load, frames } from './support/steps.mjs';

const ARGS = ['--disable-frame-rate-limit', '--disable-gpu-vsync'];
test.use({
  viewport: { width: 1280, height: 800 }, locale: 'en-US',
  launchOptions: [async ({ launchOptions }, use) => use({ ...launchOptions, args: [...(launchOptions.args || []), ...ARGS] }), { scope: 'worker' }],
});

// The run-once animations on the page: moving on the clock (paused before their end), paused at or
// past it (which never finish), and not finished.
const runOnce = page => page.evaluate(() => {
  const name = a => `${a.animationName || a.transitionProperty || 'animate'} on ${a.effect.target.getAttribute('class')}`;
  const all = document.getAnimations().filter(a => a.effect && a.effect.getComputedTiming().iterations !== Infinity);
  const paused = all.filter(a => a.playState === 'paused');
  return {
    onClock: paused.filter(a => a.currentTime < a.effect.getComputedTiming().endTime).length,
    pastEnd: paused.filter(a => a.currentTime >= a.effect.getComputedTiming().endTime).map(name),
    left: all.filter(a => a.playState !== 'finished').map(name),
  };
});
const allFinish = (page, message) => expect.poll(async () => {
  const { pastEnd, left } = await runOnce(page);
  return { pastEnd, left };
}, { message, timeout: 5000 }).toEqual({ pastEnd: [], left: [] });

const cuts = {
  'the tab hidden': page => page.evaluate(() => {
    Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => 'hidden' });
    document.dispatchEvent(new Event('visibilitychange'));
  }),
  'reduced motion set': page => page.emulateMedia({ reducedMotion: 'reduce' }),
  'nothing': null,
};
for (const [cut, stop] of Object.entries(cuts)) {
  test(`a run-once effect cut mid-way by ${cut} never stays paused`, async ({ page, wvw }) => {
    await load(page, wvw);
    // The Check's sparks and, once the answer lands, the crest on its card run once on the clock.
    await page.locator('#guildInput').fill(wvw.guilds[0]);
    await page.locator('#runBtn').click();
    await expect.poll(async () => (await runOnce(page)).onClock, { message: 'run-once effects on the clock' }).toBeGreaterThan(0);
    if (stop) await stop(page);
    await allFinish(page, `run-once effects after ${cut}`);
    await expect(page.locator('#searchAnswer .search-card'), 'the answer shown').toBeVisible();
    await expect(page.locator('#searchAnswer .answer-fx-part'), 'the crest played out and left the card clean').toHaveCount(0);
  });
}

test('a run-once effect cancelled on the clock just before the tab hides is not played again', async ({ page, wvw }) => {
  await load(page, wvw);
  // The Check's sparks and, once the answer lands, the crest on its card run once on the clock.
  await page.locator('#guildInput').fill(wvw.guilds[0]);
  await page.locator('#runBtn').click();
  // Found, cancelled and hidden in one script: no clock frame can finish the effect in between.
  await expect.poll(() => page.evaluate(() => {
    if (window.__cancelled) return window.__cancelled.playStateOnHide;
    const a = document.getAnimations().find(x => x.effect.getComputedTiming().iterations !== Infinity
      && x.playState === 'paused' && x.currentTime < x.effect.getComputedTiming().endTime);
    if (!a) return 'none on the clock';
    window.__cancelled = a;
    a.cancel();
    Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => 'hidden' });
    document.dispatchEvent(new Event('visibilitychange'));
    return (a.playStateOnHide = a.playState);
  }), { message: 'the cancelled effect once the tab is hidden' }).toBe('idle');
  await page.evaluate(() => {
    Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => 'visible' });
    document.dispatchEvent(new Event('visibilitychange'));
  });
  // Twenty frames of the shown tab, each a chance for the clock to play it again.
  await frames(page, 20);
  expect(await page.evaluate(() => window.__cancelled.playState), 'the cancelled effect with the tab shown again').toBe('idle');
  await allFinish(page, 'the other run-once effects');
});
