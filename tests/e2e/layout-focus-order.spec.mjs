// Tab follows what the screen shows (WCAG 2.4.3): left column, the middle, right column
// on a wide screen, top to bottom on a narrow one, whichever column the visitor put first, a favorite guild marked.
import { test, expect } from './support/fixtures.mjs';
import { favoriteGuild } from './support/scenarios.mjs';
import { load, phone } from './support/steps.mjs';

const loadMarked = async (page, wvw) => {
  await favoriteGuild(page);
  await load(page, wvw);
  await expect(page.locator('.fav-off')).toBeVisible();
};
const hearts = stops => stops.filter(s => s.name.includes('fav-off')).length;

// Every Tab stop from the top of the page until focus leaves it, as where it sits on the
// screen: the column (by the rails' boxes) and the top in page coordinates.
async function tabStops(page) {
  // A click on the page's own margin puts Tab's starting point at the top of the page, not after a focused button.
  await page.evaluate(() => scrollTo(0, 0));
  await page.mouse.click(2, 300);
  const stops = [];
  for (let i = 0; i < 200; i++) {
    await page.keyboard.press('Tab');
    const at = await page.evaluate(() => {
      const el = document.activeElement;
      if (!el || el === document.body) return null;
      const b = el.getBoundingClientRect(), mid = b.left + b.width / 2;
      const [l, r] = ['.rail-left', '.rail-right'].map(s => document.querySelector(s).getBoundingClientRect());
      const inMain = !!el.closest('main');
      const column = el.closest('.rail') || inMain ? (mid < l.right ? 'left' : mid > r.left ? 'right' : 'middle') : 'outside';
      return { column, top: b.top + scrollY, bottom: b.bottom + scrollY, left: b.left, right: b.right, name: `${el.tagName}.${el.className}` };
    });
    if (!at) return stops;
    stops.push(at);
  }
  throw new Error('Tab never left the page');
}
// Stops that sit above the one before (a pixel or two of rounding between neighbours is not that), unless on the
// same line and to its right, as a raised tier arrow after the guilds button.
const sameLineAfter = (s, p) => s.top < p.bottom && s.bottom > p.top && s.left >= p.right - 2;
const risers = stops => stops.filter(s => s.column !== 'outside')
  .filter((s, i, all) => i && s.top < all[i - 1].top - 2 && !sameLineAfter(s, all[i - 1])).map(s => s.name);
const columns = stops => stops.map(s => s.column).filter((c, i, all) => c !== all[i - 1] && c !== 'outside');

test.describe('wide', () => {
  test.use({ viewport: { width: 1600, height: 900 } });

  test('Tab goes left, middle, right, and stays so after the swap and after the window passes through a narrow width', async ({ page, wvw }) => {
    await loadMarked(page, wvw);
    expect(columns(await tabStops(page)), 'from the first load').toEqual(['left', 'middle', 'right']);
    await page.getByRole('button', { name: 'Swap the NA and EU columns' }).first().click();
    // The columns slide for a while: a box measured in flight is on neither side.
    await expect(page.locator('.rail.is-swapping')).toHaveCount(0);
    expect(columns(await tabStops(page)), 'after the swap').toEqual(['left', 'middle', 'right']);
    const swap = page.getByRole('button', { name: 'Swap the NA and EU columns' }).first();
    await swap.focus();
    await page.setViewportSize({ width: 1280, height: 900 });
    // The columns move on the width change, not on the network settling.
    await expect(page.locator('.page > :first-child'), 'the middle first, narrow').toHaveClass(/wrap/);
    await expect(swap, 'the focus stays on the button that moved').toBeFocused();
    await wvw.settle();
    const narrow = await tabStops(page);
    expect(risers(narrow), 'narrow: stops above the one before').toEqual([]);
    await page.setViewportSize({ width: 1600, height: 900 });
    await wvw.settle();
    expect(columns(await tabStops(page)), 'wide again').toEqual(['left', 'middle', 'right']);
  });
});

// The 1400 px of the CSS and of the script agree: one pixel either side, the DOM matches the screen.
for (const [width, wide] of [[1399, false], [1400, true]]) {
  test(`the DOM order matches the screen at ${width} px`, async ({ page, wvw }) => {
    await page.setViewportSize({ width, height: 900 });
    await loadMarked(page, wvw);
    const stops = await tabStops(page);
    expect(hearts(stops), 'the heart, a stop').toBe(1);
    if (wide) expect(columns(stops)).toEqual(['left', 'middle', 'right']);
    else {
      expect(stops.filter(s => s.column !== 'outside').length, 'stops in the page').toBeGreaterThan(20);
      expect(risers(stops), 'stops above the one before').toEqual([]);
    }
    expect(await page.evaluate(() => document.querySelector('.rail-left').getBoundingClientRect().left < document.querySelector('main').getBoundingClientRect().left), 'rails beside the middle').toBe(wide);
  });
}

test('Tab goes top to bottom at 360 px', async ({ page, wvw }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await loadMarked(page, wvw);
  await phone(page, 360);
  await wvw.settle();
  const stops = await tabStops(page);
  expect(hearts(stops), 'the heart, a stop').toBe(1);
  expect(stops.filter(s => s.column !== 'outside').length, 'stops in the page').toBeGreaterThan(20);
  expect(risers(stops), 'stops that sit above the one before').toEqual([]);
});
