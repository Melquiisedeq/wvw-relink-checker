// A press at a button's top edge or in one of its corners does what a press in
// its middle does. A pressed button sinks 1 or 2 px, and a press on the place it
// just left would otherwise release on whatever is behind it, losing the click.
import { test, expect } from './support/fixtures.mjs';
import { load, firstTier, openMap, frame } from './support/steps.mjs';
import { favoriteGuild } from './support/scenarios.mjs';

test.use({ viewport: { width: 1280, height: 800 } });
test.describe.configure({ timeout: 2 * 60 * 1000 });

// The press has taken hold: the button's transitions have run their course and
// a frame has been drawn (nothing else makes the :active transform arrive).
async function sunk(page, button) {
  await button.evaluate(b => Promise.all(b.getAnimations().map(a => a.finished.catch(() => {}))));
  await frame(page);
}

// Press a button with the mouse 1 px under its top edge and release on the spot.
async function press(page, button) {
  const box = await button.boundingBox();
  const x = box.x + box.width / 2, y = box.y + 1;
  await page.mouse.move(x, y);
  await page.mouse.down();
  await sunk(page, button);
  await page.mouse.up();
}

test("a map's tab pressed 1 px under its top edge changes the map", async ({ page, wvw }) => {
  await load(page, wvw);
  const { button } = await firstTier(page);
  await openMap(page, wvw, button);
  const tab = page.locator('.info-popover .wvw-tab[data-type="BlueHome"]');
  await expect(tab).not.toHaveClass(/is-active/);
  await press(page, tab);
  await expect(tab).toHaveClass(/is-active/);
});

// Where a visitor can press the button at its edge: 1 px under the middle of the top, and the
// outermost point of its own on each corner's diagonal (a rounded or cut corner starts further in).
// Measured from the pixel the browser snaps the box to, which a fractional box starts above.
const edges = (button, box) => button.evaluate((b, r) => {
  const x = Math.round(r.x), y = Math.round(r.y);
  const width = Math.round(r.x + r.width) - x, height = Math.round(r.y + r.height) - y;
  const own = (px, py) => { const e = document.elementFromPoint(px, py); return !!e && b.contains(e); };
  const points = own(x + width / 2, y + 1) ? [['top', x + width / 2, y + 1]] : [];
  for (const [name, cx, cy, dx, dy] of [['top left', x, y, 1, 1], ['top right', x + width, y, -1, 1],
    ['bottom left', x, y + height, 1, -1], ['bottom right', x + width, y + height, -1, -1]]) {
    for (let d = 0.25; d < Math.min(width, height) / 2; d += 0.25) {
      if (own(cx + dx * d, cy + dy * d)) { points.push([name, cx + dx * d, cy + dy * d]); break; }
    }
  }
  return points;
}, box);

// Every enabled button of `scope` on screen: each of those points, with the button pressed, is still
// the button's. The release is off the button, on the popover's own padding when the scope is
// inside one (a click there reaches the popover, which stays open) and on the page's corner otherwise.
async function sweep(page, scope = 'button') {
  const lost = [];
  const buttons = page.locator(scope).and(page.locator(':enabled'));
  const count = await buttons.count();
  let visible = 0, covered = 0, swept = 0;
  for (let i = 0; i < count; i++) if (await buttons.nth(i).isVisible()) visible++;
  for (let i = 0; i < count; i++) {
    const button = buttons.nth(i);
    if (!(await button.isVisible())) continue;
    await button.scrollIntoViewIfNeeded();
    const box = await button.boundingBox();
    const x = box.x + box.width / 2, y = box.y + 1;
    // Covered by something else at rest (a stacked layer): not pressable there either.
    const points = await edges(button, box);
    if (points[0]?.[0] !== 'top') { covered++; continue; }
    const away = scope === 'button' ? [2, 2] : await page.evaluate(() => {
      const r = document.querySelector('.info-popover').getBoundingClientRect();
      return [r.x + 3, r.y + 3];
    });
    await page.mouse.move(x, y);
    await page.mouse.down();
    await sunk(page, button);
    const gone = await button.evaluate((b, at) => at.filter(([, px, py]) => !b.contains(document.elementFromPoint(px, py))).map(([name]) => name), points);
    await page.mouse.move(...away);
    const bare = await page.evaluate(([px, py]) => !document.elementFromPoint(px, py)?.closest('button'), away);
    expect(bare, 'the release point is not on a button').toBe(true);
    await page.mouse.up();
    swept++;
    if (scope !== 'button') await expect(page.locator('.info-popover'), `the popover after pressing button ${i}`).toHaveCount(1);
    if (gone.length) lost.push(gone.join(', ') + ' of ' + await button.evaluate(b => b.tagName.toLowerCase() + [...b.classList].map(c => '.' + c).join('') + (b.dataset.type ? `[data-type=${b.dataset.type}]` : '')));
  }
  expect(swept + covered, 'every visible button was swept or covered').toBe(visible);
  expect(swept, 'buttons swept').toBeGreaterThan(0);
  return lost;
}

test('every visible button, pressed at its top edge or in a corner, is still under the cursor', async ({ page, wvw }) => {
  test.setTimeout(5 * 60 * 1000);
  await favoriteGuild(page);
  await load(page, wvw);
  await expect(page.locator('.fav-off')).toBeVisible();
  expect(await sweep(page), 'buttons that left the cursor in the page').toEqual([]);
  const { button } = await firstTier(page);
  await openMap(page, wvw, button);
  expect(await sweep(page, '.info-popover button'), 'buttons that left the cursor with the map open').toEqual([]);
  await page.keyboard.press('Escape');
  await page.getByRole('button', { name: /^Show the VP race of / }).first().click();
  await expect(page.locator('.vp-race-path')).toBeVisible();
  expect(await sweep(page, '.info-popover .vp-race-tabs button'), 'buttons that left the cursor in the VP race').toEqual([]);
});
