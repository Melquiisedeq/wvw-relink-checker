import { test, expect } from './support/fixtures.mjs';
import { answer } from './support/faults.mjs';
import { FOCUS, MIN, awayAndBack, playing, skirmishAway } from './support/scenarios.mjs';
import { compositorLookWith, load } from './support/steps.mjs';
import { loadNow, loadSettled } from './support/page.mjs';

test.use({ viewport: { width: 1280, height: 800 }, locale: 'en-US' });

// A refresh that moves one side's VP pulses the edge of that side's card and no
// other, and the flash and the pulse run on the compositor. The class goes when the
// pulse ends (js/standings.js), so the sides are taken as each pulse starts. The match
// is the playing one: the recording's own week is over, and its cards show last week's line-up.
test.describe('a side\'s VP moves on a refresh', () => {
  test.use({ timeline: playing(10) });
  test('that side\'s card pulses and the others do not', async ({ page, wvw }) => {
    await page.goto(wvw.url);
    const sides = page.locator(`.standing-match[data-match-id="${FOCUS}"] .standing-side`);
    await expect(sides).toHaveCount(3);
    await wvw.settle();
    const pulsing = () => sides.evaluateAll(els => els.filter(e => e.classList.contains('side-pulse'))
      .map(e => ['red', 'blue', 'green'].find(c => e.classList.contains('side-' + c))));
    const url = 'https://api.guildwars2.com/v2/wvw/matches?ids=all';
    const list = await page.evaluate(async u => (await fetch(u)).json(), url);
    const mine = list.find(m => m.id === FOCUS);
    mine.victory_points.red += 7;
    await answer(page, /^https:\/\/api\.guildwars2\.com\/v2\/wvw\/matches\?ids=/, url => {
      const want = new URL(url).searchParams.get('ids');
      const ids = want === 'all' ? null : want.split(',');
      return list.filter(m => !ids || ids.includes(m.id));
    }, { contentType: 'application/json' });
    expect(await pulsing(), 'cards pulsing before the refresh').toEqual([]);
    await page.evaluate(id => {
      window.__pulsed = [];
      document.addEventListener('animationstart', e => {
        if (e.animationName !== 'side-pulse' || !e.target.closest(`.standing-match[data-match-id="${id}"]`)) return;
        window.__pulsed.push(['red', 'blue', 'green'].find(c => e.target.classList.contains('side-' + c)));
      });
    }, FOCUS);
    await loadNow(page, 'manual');
    const { off } = await compositorLookWith(page, ['value-flash', 'side-pulse']);
    expect(off, 'the flash and the pulse move only what the compositor runs alone').toEqual({});
    await expect(page.locator(`.standing-match[data-match-id="${FOCUS}"] .side-red .standing-vp .stat-value`),
      'red VP after the refresh').toHaveText(mine.victory_points.red.toLocaleString('en-US'));
    await expect.poll(() => page.evaluate(() => window.__pulsed), { message: 'the sides whose card pulsed after red VP moved' }).toEqual(['red']);
  });
});

// Two sides reach the same VP on a refresh with the card left on the page: neither loses its arrow, each shows
// the one of its rank (the war score breaks the tie).
test.describe('two sides tie on VP on a refresh', () => {
  test.use({ timeline: playing(10) });
  test('each keeps the arrow of its rank', async ({ page, wvw }) => {
    await page.goto(wvw.url);
    const match = page.locator(`.standing-match[data-match-id="${FOCUS}"]`);
    await expect(match.locator('.standing-side')).toHaveCount(3);
    await wvw.settle();
    const url = 'https://api.guildwars2.com/v2/wvw/matches?ids=all';
    const list = await page.evaluate(async u => (await fetch(u)).json(), url);
    const mine = list.find(m => m.id === FOCUS);
    const byVp = Object.keys(mine.victory_points).sort((a, b) => mine.victory_points[b] - mine.victory_points[a]);
    const [first, second] = byVp;
    mine.victory_points[second] = mine.victory_points[first];
    await answer(page, /^https:\/\/api\.guildwars2\.com\/v2\/wvw\/matches\?ids=/, u => {
      const want = new URL(u).searchParams.get('ids');
      const ids = want === 'all' ? null : want.split(',');
      return list.filter(m => !ids || ids.includes(m.id));
    }, { contentType: 'application/json' });
    await loadNow(page, 'manual');
    await expect(match.locator(`.side-${second} .standing-vp .stat-value`), 'the second side tied on VP')
      .toHaveText(mine.victory_points[first].toLocaleString('en-US'));
    const [ahead, behind] = mine.scores[first] >= mine.scores[second] ? [first, second] : [second, first];
    const mark = (c) => match.locator(`.side-${c} .movement-indicator`);
    await expect(mark(ahead), 'the tied side ahead on score').toHaveAttribute('title', 'Already the top tier');
    await expect(mark(behind), 'the tied side behind on score').toHaveAttribute('title', 'Stays in this tier next reset');
    // The same score too: red ranks before blue, blue before green.
    mine.scores[second] = mine.scores[first];
    await loadNow(page, 'manual');
    await loadSettled(page);
    const [early, late] = ['red', 'blue', 'green'].filter(c => c === first || c === second);
    await expect(mark(early), 'tied on VP and score, the side first on screen').toHaveAttribute('title', 'Already the top tier');
    await expect(mark(late), 'and the one after it').toHaveAttribute('title', 'Stays in this tier next reset');
  });
});

// The tier arrow's sentence, which the mouse reads in its `title`, opens on a tap (js/dom.js, js/panels.js); a
// refresh that reorders the sides replaces the arrow, and its bubble goes with it.
test.describe('the tier arrow on a touch screen', () => {
  test.use({ timeline: playing(10), viewport: { width: 390, height: 844 }, hasTouch: true });
  test('a tap opens its sentence, and the arrow replaced by a new order takes it away', async ({ page, wvw }) => {
    await page.goto(wvw.url);
    const match = page.locator(`.standing-match[data-match-id="${FOCUS}"]`);
    await expect(match.locator('.standing-side')).toHaveCount(3);
    await wvw.settle();
    const first = match.locator('.standing-side').filter({ has: page.locator('.rank-badge', { hasText: /^1$/ }) });
    const arrow = first.locator('.standing-vp').getByRole('button');
    const sentence = await arrow.getAttribute('title');
    expect(sentence, 'the leader\'s arrow explains itself').toMatch(/tier/);
    // Beside the 20 px mark, inside the 44 px the finger gets.
    const box = await arrow.boundingBox();
    await arrow.tap({ position: { x: -10, y: box.height / 2 } });
    await expect(page.getByRole('status').getByText(sentence, { exact: true })).toBeVisible();

    const url = 'https://api.guildwars2.com/v2/wvw/matches?ids=all';
    const list = await page.evaluate(async u => (await fetch(u)).json(), url);
    const mine = list.find(m => m.id === FOCUS);
    const top = Math.max(...Object.values(mine.victory_points));
    const leader = Object.keys(mine.victory_points).find(c => mine.victory_points[c] === top);
    const other = Object.keys(mine.victory_points).find(c => c !== leader);
    mine.victory_points[other] = top + 50;
    await answer(page, /^https:\/\/api\.guildwars2\.com\/v2\/wvw\/matches\?ids=/, u => {
      const want = new URL(u).searchParams.get('ids');
      const ids = want === 'all' ? null : want.split(',');
      return list.filter(m => !ids || ids.includes(m.id));
    }, { contentType: 'application/json' });
    await loadNow(page, 'manual');
    await expect(match.locator(`.side-${leader} .rank-badge`), 'the leader overtaken').toHaveText('2');
    await expect(page.getByRole('status').getByText(sentence, { exact: true }), 'its arrow replaced').toHaveCount(0);
    await expect(match.locator(`.side-${leader} .standing-vp`).getByRole('button'), 'the focus the tap gave moves to the new arrow')
      .toBeFocused();
  });
});

// Only the focus match plays in this world; in the game all nine move, so the
// others are marked as seen rising at the return, as the game's answer would have them.
test.describe('a skirmish ends while the tab is away', () => {
  test.use({ timeline: skirmishAway(100, 5) });
  // `loadedHidden`: a tab opened in the background (a middle-click), hidden
  // before any script of the page runs, as support/scenarios.mjs hides it.
  for (const loadedHidden of [false, true]) test(`the VP comes back with the other numbers${loadedHidden ? ' (opened in the background)' : ''}`, async ({ page, wvw }) => {
    if (loadedHidden) {
      await page.addInitScript(() => {
        window.__visibility = 'hidden';
        Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => window.__visibility });
        Object.defineProperty(document, 'hidden', { configurable: true, get: () => window.__visibility === 'hidden' });
      });
    }
    await load(page, wvw);
    const tl = wvw.timeline;
    const back = 107.5 * MIN;
    const older = tl.body(FOCUS, back - 5 * MIN), newest = tl.body(FOCUS, back);
    expect(tl.skirmishAt(FOCUS, back - 5 * MIN), 'the state: the older group\'s body is from before the mark')
      .toBeLessThan(tl.skirmishAt(FOCUS, back));
    expect(newest.victory_points, 'the state: the mark moved the VP').not.toEqual(older.victory_points);
    const side = c => page.locator(`.standing-match[data-match-id="${FOCUS}"] .side-${c}`);
    const activity = async c => (await side(c).locator('.standing-side-stats .stat-value').nth(1).evaluate(el => el.firstChild.nodeValue)).trim();
    const before = await activity('red');
    const away = wvw.recordedAt + back - await wvw.now();
    await awayAndBack(page, wvw, away, { othersSeen: true });
    await expect.poll(() => activity('red'), 'red Activity after the return').not.toBe(before);
    await wvw.settle();
    const vp = c => side(c).locator('.standing-vp .stat-value').textContent();
    for (const c of ['red', 'blue', 'green']) {
      expect(await vp(c), `${c} VP after the return`).toBe(newest.victory_points[c].toLocaleString('en-US'));
    }
  });
});
