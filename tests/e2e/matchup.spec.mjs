// A tier's Matchup (js/matchup.js): the first key of the tier opens it, and it changes under a newer copy. Its sums and
// sentences are matchup.test.mjs's (tests/unit/page); a failed file and a late js/highlights.js, the VP race's.
import { test, expect } from './support/fixtures.mjs';
import { FOCUS, MIN, playing, weekAtZero } from './support/scenarios.mjs';
import { jump, load } from './support/steps.mjs';

const TIER = FOCUS.split('-')[1];
const KEY = { name: `Show the matchup of NA Tier ${TIER}` };
test.use({ viewport: { width: 360, height: 660 }, hasTouch: true, isMobile: true, timeline: playing(150), clock: 'playwright', reducedMotion: 'reduce' });

test('the Matchup opens from the first key with its four parts, and a new copy changes it in place', async ({ page, wvw }) => {
  await load(page, wvw);
  await page.getByRole('button', KEY).tap();
  const pop = page.getByRole('dialog', { name: `Tier ${TIER} Matchup` });
  await expect(pop.getByText(`Tier ${TIER} · Matchup`, { exact: true })).toBeVisible();
  await expect(pop.getByText(/^(Best|Weakest|Wins close|Loses close|No weak hours)/).first()).toBeVisible();
  const hours = pop.getByRole('img', { name: /VP for 1st place: .+ \d+%, .+ \d+%, .+ \d+%$/ });
  await expect(hours).toHaveCount(4);
  const tops = await hours.evaluateAll((all) => all.map((h) => Math.round(h.getBoundingClientRect().top)));
  expect(new Set(tops).size, 'the hours of the day stand side by side').toBe(1);
  await expect(pop.getByText(/^Close skirmishes$/)).toBeVisible();
  await expect(pop.getByRole('img', { name: /^worst .+, typical .+, best / })).toHaveCount(3);

  const after = pop.getByText(/^After \d+ of 84 skirmishes$/);
  const before = parseInt((await after.textContent()).slice(6), 10);
  await jump(page, wvw, 125 * MIN, { times: 5 });
  await expect(after).toHaveText(`After ${before + 1} of 84 skirmishes`);
});

// Where the three do not fit beside the tier's name they go under it together; where they do not fit even there (320 px
// with a letter of 130 %, or in DejaVu Sans, the widest a visitor's computer may paint with) the group wraps.
for (const width of [320, 360]) {
  test(`the keys of a tier stay whole and inside it at ${width} px, in one line in a letter as wide as Arial`, async ({ page, wvw }) => {
    await page.setViewportSize({ width, height: 660 });
    await load(page, wvw);
    for (const [letter, size, family] of [['own at 130 %', '130%', ''], ['DejaVu Sans', '', 'DejaVu Sans'], ['Liberation Sans', '', 'Liberation Sans']]) {
      const rows = await page.evaluate(([fontSize, fontFamily]) => {
        document.documentElement.style.fontSize = fontSize;
        const sheet = new CSSStyleSheet();
        if (fontFamily) sheet.replaceSync(`*, *::before, *::after { font-family: '${fontFamily}' !important; }`);
        document.adoptedStyleSheets = [sheet];
        return [...document.querySelectorAll('.standing-match-title')].map((title) => {
          const box = title.getBoundingClientRect();
          const keys = [...title.querySelectorAll('.tier-action')];
          const at = keys.map((k) => k.getBoundingClientRect());
          return {
            keys: keys.map((k) => k.textContent.trim()),
            cut: keys.filter((k) => k.scrollWidth > k.clientWidth + 1).length,
            outside: at.filter((k) => k.left < box.left - 1 || k.right > box.right + 1).length,
            lines: new Set(at.map((k) => Math.round(k.top))).size,
            beside: at[0].top < title.firstElementChild.getBoundingClientRect().bottom,
          };
        });
      }, [size, family]);
      expect(rows.length).toBeGreaterThan(0);
      for (const { lines, beside, ...row } of rows) {
        expect(row, letter).toEqual({ keys: ['Matchup', 'VP race', 'Maps'], cut: 0, outside: 0 });
        if (letter === 'Liberation Sans') expect({ lines, beside }, letter).toEqual({ lines: 1, beside: width === 360 });
      }
    }
  });
}

test.describe('a week in its first minutes', () => {
  test.use({ timeline: weekAtZero() });
  test('the Matchup says it is too early, and draws nothing', async ({ page, wvw }) => {
    await load(page, wvw);
    await jump(page, wvw, wvw.recordedAt + wvw.timeline.end - await wvw.now());
    await page.getByRole('button', KEY).tap();
    const pop = page.getByRole('dialog', { name: `Tier ${TIER} Matchup` });
    await expect(pop.getByText('Too early to tell. Come back after the first day.')).toBeVisible();
    await expect(pop.getByRole('img')).toHaveCount(0);
  });
});
