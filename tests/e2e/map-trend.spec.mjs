// The skirmish trend's match is served and its score's time is the page's clock when it rose (page.clock).
import { test, expect } from './support/fixtures.mjs';
import { answer } from './support/faults.mjs';
import { recordedJson, load } from './support/steps.mjs';
import { loadNow, loadSettled } from './support/page.mjs';

test.use({ viewport: { width: 1280, height: 900 }, locale: 'en-US' });

const ALL = 'https://api.guildwars2.com/v2/wvw/matches?ids=all';

// The skirmish trend, red's, of NA tier 1's match (1-1) served with a case's blocks: the page sees the
// body a point lower first, then its score rise with the page's clock at the case's `at` (the score's
// time), and the trend opens with the clock stood at `now`.
const H = 3600000;
const MIN = 60000;
const sk = n => ({ scores: { red: n, blue: n, green: n } });
const iso = t => new Date(t).toISOString();

async function openTrend(page, wvw, { start, blocks, at, now }) {
  const id = '1-1';
  const recorded = recordedJson(ALL);
  const match = { ...structuredClone(recorded.find(m => m.id === id)),
    start_time: iso(start), end_time: iso(start + 168 * H), skirmishes: blocks.map(sk) };
  let body = { ...match, scores: { ...match.scores, red: match.scores.red - 1 } };
  await answer(page, ALL, () => recorded.map(m => (m.id === id ? body : m)));
  await load(page, wvw);
  // The same body just before: it ends the gap of the jump, so the rise is one the page watched.
  await page.clock.setFixedTime(at - 10e3);
  await loadNow(page, 'manual');
  await loadSettled(page);
  body = match;
  await page.clock.setFixedTime(at);
  await loadNow(page, 'manual');
  await loadSettled(page);
  await page.clock.setFixedTime(now);
  await page.locator(`.standing-match[data-match-id="${id}"] .side-red`)
    .getByRole('button', { name: /^Show skirmish score trend for / }).click();
  return page.locator('.info-popover--trend');
}

// The trend's rules, every case of the stalled data and the minutes, are in tests/unit/page/stat-popovers.test.mjs; here
// the button opens on the score's time the page saw rise: the body 10 min behind the clock, 60 min into block 65, which
// holds 500 points, is told by its own minute.
const PLAY = [...Array(64).fill(1000), 500];
const BLOCK = 128 * H;
const CASE = { blocks: PLAY, at: BLOCK + 50 * MIN, now: BLOCK + 60 * MIN };

test.describe('skirmish trend', () => {
  test.use({ clock: 'playwright' });
  test('the button opens the trend on the score\'s time the page saw rise', async ({ page, wvw }) => {
    const start = wvw.opensAt + H - CASE.at;
    const trend = await openTrend(page, wvw, { start, blocks: CASE.blocks, at: start + CASE.at, now: start + CASE.now });
    expect(await trend.textContent(), 'the body\'s own minute').toMatch(/60 min left\s*Points by minute 50/);
  });
});

// The chart of eleven finished blocks, 100 to 1,100 points, and a twelfth being played, on a phone.
test.describe('reading one block of the skirmish chart', () => {
  test.use({ clock: 'playwright', timezoneId: 'America/New_York', viewport: { width: 390, height: 700 }, hasTouch: true, isMobile: true });
  test('a finger, the arrows and the mouse show a block\'s points in place of the averages, and leaving brings them back', async ({ page, wvw, context }) => {
    const blocks = Array.from({ length: 12 }, (_, i) => (i + 1) * 100);
    const start = wvw.opensAt - 23 * H;
    const trend = await openTrend(page, wvw, { start, blocks, at: wvw.opensAt, now: wvw.opensAt });
    const chart = trend.getByRole('slider', { name: 'Block to read' });
    const legend = trend.locator('.trend-legend');
    // Which hours they are: tests/unit/page/stat-popovers.test.mjs. Here the clock is the recording's.
    const HOURS = '[A-Z][a-z]{2} [\\d:]+\\s[AP]M–[\\d:]+\\s[AP]M';
    // The caption, the legend's three numbers and what a screen reader hears, together.
    const reads = async (caption, points, why) => {
      const shown = trend.locator('.trend-caption');
      await expect(shown, why).toHaveText(caption.startsWith('Block') ? new RegExp(`^${caption} · ${HOURS}$`) : caption);
      await expect(legend.getByText(points, { exact: true }), why).toHaveCount(3);
      const said = (await chart.getAttribute('aria-valuetext')).replace(/\s/g, ' ');
      expect(said.startsWith(`${(await shown.textContent()).replace(/\s/g, ' ')}: `) && said.endsWith(` ${points}`), `${why}: "${said}"`).toBe(true);
    };
    await reads('Average per block', '600', 'at rest');

    const box = await chart.boundingBox();
    const cdp = await context.newCDPSession(page);
    const touch = (type, x, y) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x, y }] });
    const y = box.y + 50;
    await touch('touchStart', box.x + box.width - 8, y);
    await reads('Block 11', '1,100', 'a finger on the last block');
    // The chart leaves 30 px at its left for the scale and 8 at its right.
    const eighth = box.x + 30 + (box.width - 38) * 0.7;
    await touch('touchMove', eighth, y);
    await reads('Block 8', '800', 'dragged to the eighth');
    for (const x of [200, 100, 30]) await touch('touchMove', box.x + x, y);
    await reads('Block 1', '100', 'dragged to the first');
    await touch('touchEnd');
    await reads('Block 1', '100', 'the finger lifted: still on show');

    await page.keyboard.press('ArrowRight');
    await reads('Block 2', '200', 'the next block');
    await page.keyboard.press('ArrowLeft');
    await page.keyboard.press('ArrowLeft');
    await reads('Block 1', '100', 'never before the first');
    await page.keyboard.press('End');
    await reads('Block 11', '1,100', 'End: the last');
    await page.keyboard.press('ArrowRight');
    await reads('Block 11', '1,100', 'never past the last');
    await page.keyboard.press('Home');
    await reads('Block 1', '100', 'Home: the first');

    await trend.getByText('This week by map').tap();
    await reads('Average per block', '600', 'a tap elsewhere');

    await touch('touchStart', eighth, y);
    await reads('Block 8', '800', 'a finger about to scroll');
    for (let i = 1; i <= 6; i++) await touch('touchMove', eighth, y + i * 15);
    await reads('Average per block', '600', 'the finger went to scroll');
    await touch('touchEnd');

    await page.mouse.move(eighth, y);
    await reads('Block 8', '800', 'the mouse over the eighth');
    await page.mouse.move(eighth, box.y + box.height + 60);
    await reads('Average per block', '600', 'the mouse gone');

    // Dispatched: Chrome sends a mouse's events along with a real pen's, and those would take the reading down.
    await chart.dispatchEvent('pointermove', { pointerType: 'pen', clientX: eighth, clientY: y });
    await reads('Block 8', '800', 'a pen hovering over the eighth');
    await chart.dispatchEvent('pointerleave', { pointerType: 'pen' });
    await reads('Average per block', '600', 'the pen gone');
    await wvw.settle();
  });
});
