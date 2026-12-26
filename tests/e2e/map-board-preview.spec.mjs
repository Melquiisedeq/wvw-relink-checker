// Pointing a mouse at the map board previews what a click there would pick: the objectives lit on the open map and
// the map's bar following the team, the pick untouched. Leaving the board puts back what was there, a pick included;
// a preview that holds nothing on the map darkens it all; the element just clicked has no preview until the pointer
// leaves it. A touch screen and a touch pointer preview nothing. The rules are tests/unit/page/map-board-preview.test.mjs.
import { test, expect } from './support/fixtures.mjs';
import { answer } from './support/faults.mjs';
import { boardOpen as opened } from './support/steps.mjs';
import { keptMatch } from './support/page.mjs';

const POP = '.info-popover';
const ROW = `${POP} .wvw-board-row[data-focus-color]`;
const LIT = `${POP} .wvw-marker.is-lit`;
const PLOT = `${POP} .wvw-plot`;
const WRAP = `${POP} .wvw-plot-wrap`;
const cell = (page, color, type) => page.locator(`${ROW}[data-focus-color="${color}"] [data-focus-type="${type}"]`);
const colorOf = page => page.locator(ROW).first().getAttribute('data-focus-color');

test.describe('the board previews on a mouse', () => {
  test.use({ viewport: { width: 1280, height: 800 }, locale: 'en-US' });
  test.describe.configure({ timeout: 60 * 1000 });

  test("a name lights its team and the bar follows; leaving puts it back, the pick never touched", async ({ page, wvw }) => {
    await opened(page, wvw);
    const color = await colorOf(page);
    await page.locator(ROW).first().locator('.wvw-board-team').hover();
    await expect(page.locator(PLOT)).toHaveClass(/is-focused/);
    await expect(page.locator(LIT).first()).toBeAttached();
    await expect(page.locator(`${WRAP}[data-focus-team="${color}"]`)).toHaveCount(1);
    expect(await page.locator(LIT).evaluateAll((gs, c) => gs.map(g => g.classList.contains(`own-${c}`)), color)).not.toContain(false);
    await expect(page.locator(`${POP} .is-picked, ${POP} .wvw-board [aria-pressed="true"]`), 'the pick is untouched').toHaveCount(0);
    await page.mouse.move(5, 5);
    await expect(page.locator(PLOT)).not.toHaveClass(/is-focused/);
    await expect(page.locator(LIT)).toHaveCount(0);
    await expect(page.locator(`${WRAP}[data-focus-team]`)).toHaveCount(0);
  });

  test('a cell lights its team and type, a column header the type, the bar staying on the pick', async ({ page, wvw }) => {
    await opened(page, wvw);
    const color = await colorOf(page);
    await page.locator(ROW).first().locator('.wvw-board-team').hover();
    await expect(page.locator(LIT).first()).toBeAttached();
    const team = await page.locator(LIT).count();
    await cell(page, color, 'Tower').hover();
    await expect.poll(() => page.locator(LIT).count(), { message: "fewer than the team's: only its towers" }).toBeLessThan(team);
    expect(await page.locator(LIT).evaluateAll((gs, c) => gs.map(g => g.classList.contains(`own-${c}`)), color)).not.toContain(false);
    const mine = await page.locator(LIT).count();
    expect(mine).toBeGreaterThan(0);
    await page.locator(`${POP} .wvw-board-head [data-focus-type="Tower"]`).hover();
    await expect.poll(() => page.locator(LIT).count(), { message: 'every tower, whoever holds it' }).toBeGreaterThan(mine);
    await expect(page.locator(`${WRAP}[data-focus-team]`), 'a column has no team').toHaveCount(0);
    await page.locator(ROW).first().locator('.wvw-board-team').click();
    await page.locator(`${POP} .wvw-board-head [data-focus-type="Camp"]`).hover();
    await expect(page.locator(PLOT)).toHaveClass(/is-focused/);
    await expect(page.locator(`${WRAP}[data-focus-team="${color}"]`), "a column keeps the bar on the picked team").toHaveCount(1);
  });

  test('with a pick made, the preview shows something else and leaving goes back to the pick', async ({ page, wvw }) => {
    await opened(page, wvw);
    const color = await colorOf(page);
    await page.locator(`${POP} .wvw-board-head [data-focus-type="Tower"]`).click();
    await page.mouse.move(5, 5);
    const picked = await page.locator(LIT).count();
    expect(picked).toBeGreaterThan(0);
    await page.locator(ROW).first().locator('.wvw-board-team').hover();
    await expect.poll(() => page.locator(`${WRAP}[data-focus-team="${color}"]`).count(), { message: 'the preview took the bar' }).toBe(1);
    await expect(page.locator(`${POP} .wvw-board-head [data-focus-type="Tower"]`)).toHaveClass(/is-picked/);
    await page.mouse.move(5, 5);
    await expect(page.locator(`${WRAP}[data-focus-team]`)).toHaveCount(0);
    await expect(page.locator(LIT)).toHaveCount(picked);
    await expect(page.locator(`${POP} .wvw-board-head [data-focus-type="Tower"]`)).toHaveClass(/is-picked/);
  });

  test("a map refresh under a resting pointer keeps the preview and the bar", async ({ page, wvw }) => {
    const tier = await opened(page, wvw);
    const color = await colorOf(page);
    await page.locator(ROW).first().locator('.wvw-board-team').hover();
    await expect(page.locator(PLOT)).toHaveClass(/is-focused/);
    const lit = await page.locator(LIT).evaluateAll(gs => gs.map(g => g.dataset.obj));
    const kept = await keptMatch(page, tier.id);
    const flip = kept.maps.flatMap(m => m.objectives).find(o => lit.includes(o.id) && /^\d+-\d+$/.test(o.id));
    const next = { red: 'Blue', blue: 'Green', green: 'Red' }[color];
    for (const m of kept.maps) for (const o of m.objectives) if (o.id === flip.id) o.owner = next;
    await answer(page, tier.url, kept);
    await wvw.skew(31000);
    await page.evaluate(() => window.dispatchEvent(new Event('focus')));
    await expect(page.locator(`${POP} .wvw-marker.own-${next.toLowerCase()}[data-obj="${flip.id}"]`), 'the handed-over objective repainted').toBeAttached();
    await expect(page.locator(PLOT)).toHaveClass(/is-focused/);
    await expect(page.locator(`${WRAP}[data-focus-team="${color}"]`)).toHaveCount(1);
    await expect(page.locator(`${LIT}[data-obj="${flip.id}"]`), 'the preview was redrawn on the new owners').toHaveCount(0);
    await page.mouse.move(5, 5);
    await expect(page.locator(PLOT)).not.toHaveClass(/is-focused/);
  });

  test('a preview with nothing on the map darkens it all', async ({ page, wvw }) => {
    await opened(page, wvw);
    await page.locator(`${ROW} .wvw-board-cell.is-none`).first().hover();
    await expect(page.locator(PLOT)).toHaveClass(/is-focused/);
    await expect(page.locator(`${POP} .wvw-focus-veil`)).toHaveCount(1);
    await expect(page.locator(LIT)).toHaveCount(0);
  });

  test('after a click the element has no preview until the pointer leaves it', async ({ page, wvw }) => {
    await opened(page, wvw);
    const color = await colorOf(page);
    const c = cell(page, color, 'Tower');
    await c.click();
    await expect(c).toHaveClass(/is-picked/);
    await c.click();
    await expect(c).not.toHaveClass(/is-picked/);
    await page.mouse.move(0, 0);
    await c.hover();
    await expect(page.locator(LIT).first(), 'out and back in, the preview is back').toBeAttached();
    await c.click();
    await c.click();
    await expect(c).not.toHaveClass(/is-picked/);
    const box = await c.boundingBox();
    await page.mouse.move(box.x + box.width / 2 + 2, box.y + box.height / 2 + 1);
    await expect(page.locator(PLOT), 'the pointer stayed on the clicked cell').not.toHaveClass(/is-focused/);
    await expect(page.locator(LIT)).toHaveCount(0);
  });

  test('a touch pointer on the board previews nothing', async ({ page, wvw }) => {
    await opened(page, wvw);
    await page.locator(ROW).first().locator('.wvw-board-team').dispatchEvent('pointermove', { pointerType: 'touch' });
    await page.locator(ROW).first().locator('.wvw-board-team').dispatchEvent('pointermove', { pointerType: 'pen' });
    await expect(page.locator(PLOT)).not.toHaveClass(/is-focused/);
    await expect(page.locator(LIT)).toHaveCount(0);
  });
});

test.describe('the board on a phone', () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, locale: 'en-US' });
  test.describe.configure({ timeout: 60 * 1000 });

  test('a mouse event on the board previews nothing where nothing can hover', async ({ page, wvw }) => {
    await opened(page, wvw, 390);
    await page.locator(ROW).first().locator('.wvw-board-team').dispatchEvent('pointermove', { pointerType: 'mouse' });
    await expect(page.locator(PLOT)).not.toHaveClass(/is-focused/);
    await expect(page.locator(LIT)).toHaveCount(0);
  });
});
