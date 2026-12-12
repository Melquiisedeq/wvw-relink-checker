// The glows that flash or beat when something happens (the urgent and lockout
// bars, a guild found; a new score's, in standings-vp.spec.mjs) are painted once and only their opacity
// moves, so no frame repaints them. Each state is brought up and every running
// CSS animation, one-shot or looping, is read: none may move a property the
// compositor cannot run alone (the guild strip's clip-path, named in its own test, is the
// one exception). perf-paint.spec.mjs holds the looping ones at rest;
// this one reaches the states it never sees.
import { test, expect } from './support/fixtures.mjs';
import { HOUR, MIN } from './support/scenarios.mjs';
import { COMPOSITABLE, NOT_PROPERTIES, compositorLook, compositorLookWith, load, relinkWorld, search } from './support/steps.mjs';

const DAY = 24 * HOUR;
const S = 45 * 1000;
test.use({ viewport: { width: 1280, height: 900 }, locale: 'en-US', timezoneId: 'UTC' });

// A relink bar inside its window: `lockout` and `na` are milliseconds from the page's opening.
async function bar(page, wvw, { lockout, na }) {
  const week = { start: -2 * DAY, end: na };
  await relinkWorld(page, wvw, { lockout, assign: { na: 10 * DAY, eu: 10 * DAY }, na: week, eu: week });
  await page.goto(wvw.url);
  await expect(page.locator('#relinkBanner')).toBeVisible();
  await wvw.settle();
}

test('the urgent bar beats on the compositor', async ({ page, wvw }) => {
  await bar(page, wvw, { lockout: 6 * DAY, na: HOUR + 50 * MIN + S });
  await expect(page.locator('#relinkBanner')).toHaveClass(/is-urgent/);
  const { names, off } = await compositorLook(page);
  expect(names, 'the beat is running').toContain('urgent-pulse');
  expect(off).toEqual({});
});

test('the lockout bar beats on the compositor', async ({ page, wvw }) => {
  await bar(page, wvw, { lockout: 2 * DAY + 5 * HOUR + S, na: 3 * DAY });
  await expect(page.locator('#relinkBanner')).toHaveClass(/is-lockout/);
  const { names, off } = await compositorLook(page);
  expect(names, 'the beat is running').toContain('lockout-pulse');
  expect(off).toEqual({});
});

test("a guild found: the spotlight, the card's mark and its sheen run on the compositor", async ({ page, wvw }) => {
  await load(page, wvw);
  await search(page, wvw.guilds[0]);
  await page.locator('#searchAnswer .search-go').click();
  const { off } = await compositorLookWith(page, ['tier-spot', 'found-mark', 'search-sheen']);
  // The strip's entrance runs too: its clip-path is the exception, named in its own test.
  expect(off).toEqual({ 'guild-found-in-clip': ['clipPath'] });
});

test('the crest on the answer card runs on the compositor: opacity and transform only', async ({ page, wvw }) => {
  await load(page, wvw);
  await search(page, wvw.guilds[0]);
  const { off } = await compositorLookWith(page, ['answer-crest', 'answer-run-turn', 'answer-run-ring', 'answer-edge-glow']);
  expect(off).toEqual({});
});

// The strip's clip-path animations, by exact name, are the one thing off the COMPOSITABLE list:
// they change no layout, and Chrome composites a clip-path animation only when nothing else
// shares it, so each stays apart from its fade.
const offList = samples => {
  const off = {};
  for (const { props } of samples) for (const [name, ...ps] of props) {
    const bad = ps.filter(p => !NOT_PROPERTIES.includes(p) && !COMPOSITABLE.includes(p));
    if (bad.length) off[name] = bad;
  }
  return off;
};

// The strip takes its room at once and is uncovered by clip-path: its height is
// the final one from the first frame and the cards below jump, they do not slide.
test('the guild strip opens and closes without moving its height', async ({ page, wvw }) => {
  await load(page, wvw);
  await page.evaluate(() => {
    window.__h = [];
    const tick = () => {
      const s = document.querySelector('.guild-found-strip');
      if (s) window.__h.push({ h: s.getBoundingClientRect().height, leaving: s.classList.contains('is-leaving'), anim: s.getAnimations().map(a => a.animationName),
        props: s.getAnimations().map(a => [a.animationName, ...new Set(a.effect.getKeyframes().flatMap(k => Object.keys(k)))]) });
      window.__raf = requestAnimationFrame(tick);
    };
    tick();
  });
  await search(page, wvw.guilds[0]);
  await page.getByRole('button', { name: /^Show .+ in the standings/ }).click();
  const strip = page.locator('.guild-found-strip');
  await expect(strip).toBeVisible();
  // It leaves on its own, some seconds on, and is gone once its exit has played.
  await expect(strip).toHaveCount(0, { timeout: 15000 });
  const open = await page.evaluate(() => window.__h.filter(x => !x.leaving));
  expect(open.length, 'sampled while open').toBeGreaterThan(20);
  expect(open.some(x => x.anim.includes('guild-found-in-clip')), 'the entrance ran').toBe(true);
  expect(new Set(open.map(x => x.h)).size, `one height: ${[...new Set(open.map(x => x.h))]}`).toBe(1);
  expect(open[0].h).toBeGreaterThan(15);
  expect(offList(open), 'the entrance: only the clip animation is off the list').toEqual({ 'guild-found-in-clip': ['clipPath'] });
  // The exit: the room stays until the strip is removed.
  const leaving = await page.evaluate(() => window.__h.filter(x => x.leaving));
  expect(leaving.some(x => x.anim.includes('guild-found-out-clip')), 'the exit ran').toBe(true);
  expect(new Set(leaving.map(x => x.h)).size, 'the exit keeps its height').toBe(1);
  expect(leaving[0].h).toBe(open[0].h);
  expect(offList(leaving), 'the exit: only the clip animation is off the list').toEqual({ 'guild-found-out-clip': ['clipPath'] });
});
