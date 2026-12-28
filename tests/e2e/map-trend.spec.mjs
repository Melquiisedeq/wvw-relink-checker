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

// Half an hour into the recording's last block, on a phone.
test.describe('the week on each map', () => {
  test.use({ clock: 'playwright', viewport: { width: 360, height: 660 }, hasTouch: true, isMobile: true });
  // A page each: a tap right after a pinch can miss what it aims at.
  // Beside the chart: the first finger is off it, so nothing but the second one's own guards keeps it from picking.
  for (const over of ['over the Total chart', 'over two By map charts', 'on a By map chart and beside it']) {
    test(`two fingers ${over} zoom the page and pick no block`, async ({ page, wvw, context }) => {
      await load(page, wvw);
      await page.locator('.standing-match[data-match-id="1-1"] .side-red')
        .getByRole('button', { name: /^Show skirmish score trend for / }).tap();
      const pop = page.locator('.info-popover');
      const byMap = over !== 'over the Total chart';
      if (byMap) await pop.getByRole('tab', { name: 'By map' }).tap();
      const charts = pop.locator(byMap ? '.bymap-plot' : '.activity-chart');
      await expect(charts.first()).toBeVisible();
      const point = async (target, across) => {
        const box = await target.boundingBox();
        return { x: box.x + box.width * across, y: box.y + box.height / 2 };
      };
      const reading = pop.locator(byMap ? '.bymap-when' : '.trend-caption');
      if (byMap) {
        // The first block: there in any recording, and away from the ones under the pinch.
        const chosen = await point(charts.nth(3), 0.005);
        await page.touchscreen.tap(chosen.x, chosen.y);
        await expect(reading).toContainText(/^Block 1 /);
      } else await expect(reading).toHaveText('Average per block');
      const before = await reading.textContent();

      const [first, second] = over === 'over the Total chart' ? [await point(charts, 0.45), await point(charts, 0.55)]
        : [over === 'over two By map charts' ? await point(charts.nth(0), 0.4) : await point(pop.locator('.bymap-legend'), 0.4),
          await point(charts.nth(2), 0.6)];
      // Two contacts, not Input.synthesizePinchGesture: that one zooms nothing here, whatever touch-action says.
      const cdp = await context.newCDPSession(page);
      const touch = (type, touchPoints) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints });
      const length = Math.hypot(second.x - first.x, second.y - first.y);
      const apart = (by) => {
        const x = (second.x - first.x) / length * by;
        const y = (second.y - first.y) / length * by;
        return [{ x: first.x - x, y: first.y - y, id: 1 }, { x: second.x + x, y: second.y + y, id: 2 }];
      };
      const scale = () => page.evaluate(() => visualViewport.scale);
      expect(await scale()).toBe(1);
      await touch('touchStart', [{ ...first, id: 1 }]);
      await touch('touchStart', apart(0));
      for (let by = 5; by <= 70; by += 5) await touch('touchMove', apart(by));
      await touch('touchEnd', []);
      await expect.poll(scale).toBeGreaterThan(1);
      await expect(reading).toHaveText(before);
      await wvw.settle();
    });
  }

  test('By map opens on the last finished block, a chosen block is read on every map, and Total comes back', async ({ page, wvw, context }) => {
    const match = recordedJson(ALL).find(m => m.id === '1-1');
    const total = match.skirmishes.length;
    await load(page, wvw);
    await page.clock.setFixedTime(Date.parse(match.start_time) + (total - 1) * 2 * H + 30 * MIN);
    const trigger = page.locator('.standing-match[data-match-id="1-1"] .side-red')
      .getByRole('button', { name: /^Show skirmish score trend for / });
    await trigger.tap();
    const pop = page.locator('.info-popover');
    await pop.getByRole('tab', { name: 'By map' }).tap();

    // The boxes give red, blue and green on each map, as the recording has them.
    const reads = async (n, why) => {
      await expect(pop.locator('.bymap-when'), why).toContainText(new RegExp(`^Block ${n} `));
      const maps = match.skirmishes[n - 1].map_scores;
      const points = ['Center', 'GreenHome', 'BlueHome', 'RedHome'].flatMap(type => {
        const { scores } = maps.find(m => m.type === type);
        return [scores.red, scores.blue, scores.green].map(v => v.toLocaleString('en-US'));
      });
      await expect(pop.locator('.bymap-val'), why).toHaveText(points);
    };
    await reads(total - 1, 'at rest');
    await expect(pop.getByRole('tab', { name: 'By map', selected: true }), 'the focus stays on the tab').toBeFocused();
    const box = await pop.evaluate(el => [el.scrollHeight - el.clientHeight, el.scrollWidth - el.clientWidth]);
    expect(box, 'nothing to scroll').toEqual([0, 0]);

    const slider = pop.getByRole('slider', { name: 'Block to read' });
    await slider.press('ArrowRight');
    await reads(total, 'the block being played');
    await slider.press('Home');
    await reads(1, 'the slider at its start');
    // The third map's plot, tapped in the middle of its 84 blocks.
    const plot = await pop.locator('.bymap-plot').nth(2).boundingBox();
    await page.touchscreen.tap(plot.x + plot.width * 40.5 / 84, plot.y + plot.height / 2);
    await reads(41, 'a finger on a plot');
    const cdp = await context.newCDPSession(page);
    const touch = (type, y, block = 10) => cdp.send('Input.dispatchTouchEvent', { type,
      touchPoints: type === 'touchEnd' ? [] : [{ x: plot.x + plot.width * (block - 0.5) / 84, y }] });
    await touch('touchStart', plot.y + 5);
    await reads(10, 'a finger about to scroll');
    for (let i = 1; i <= 6; i++) await touch('touchMove', plot.y + 5 + i * 15);
    await reads(41, 'the finger went to scroll: the block chosen before it');
    await touch('touchEnd');
    await touch('touchStart', plot.y + 5);
    for (let block = 15; block <= 30; block += 5) await touch('touchMove', plot.y + 5, block);
    await touch('touchEnd');
    await reads(30, 'a finger dragged sideways: the block it stopped on');

    // Wide enough for the window to be wider than the popover Total goes back to.
    // The window's resize event comes after its new size, and one landing once Total has left the expanded
    // state closes the popover: the key waits for it.
    const resize = await page.evaluateHandle(() => ({ done: new Promise(done => addEventListener('resize', () => done(), { once: true })) }));
    await page.setViewportSize({ width: 430, height: 800 });
    await resize.evaluate(({ done }) => done);
    await pop.getByRole('tab', { name: 'By map' }).press('ArrowLeft');
    await expect(pop.getByRole('tab', { name: 'Total', selected: true })).toBeFocused();
    await expect(pop.getByText('Average per block')).toBeVisible();
    const chart = await pop.locator('.activity-chart').evaluate(el => [el.viewBox.baseVal.width, el.clientWidth]);
    expect(chart[0], 'Total is drawn at the width it shows at').toBe(chart[1]);
    await pop.getByRole('tab', { name: 'By map' }).tap();
    await reads(total - 1, 'opened again');
    // Clicks with no press before them, a screen reader's and the keyboard's.
    await pop.getByRole('tab', { name: 'Total' }).dispatchEvent('click');
    await expect(pop.getByText('Average per block')).toBeVisible();
    await pop.getByRole('tab', { name: 'Total' }).press('ArrowRight');
    await pop.getByRole('button', { name: 'Shrink back to normal size' }).press('Enter');
    await expect(pop.getByText('Average per block')).toBeVisible();
    await pop.getByRole('tab', { name: 'Total' }).press('ArrowRight');
    await reads(total - 1, 'by the arrows');
    await page.keyboard.press('Escape');
    await expect(pop).toHaveCount(0);
    await expect(trigger).toBeFocused();
    await wvw.settle();
  });
});
