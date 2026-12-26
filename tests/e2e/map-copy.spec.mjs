// The waypoint's chat link reaches the clipboard exactly, or is put on the
// screen when no way of copying works. Which way is tried when, and what each
// answers, is copyChatLink's rule (tests/unit/page/maps.test.mjs).
import { test, expect } from './support/fixtures.mjs';
import { boardOpen, search } from './support/steps.mjs';
import { waypointIdOf } from './support/page.mjs';

test.use({ viewport: { width: 1280, height: 800 }, locale: 'en-US' });
test.describe.configure({ timeout: 60 * 1000 });

const POP = '.info-popover';

const selected = page => page.$$eval(`${POP} .is-selected`, gs => gs.map(g => g.dataset.obj));

// The waypoint's chat link: the byte 4 and the point's id, little-endian, in
// base64 between [& and ].
const code = id => `[&${Buffer.from([4, id & 255, (id >> 8) & 255, (id >> 16) & 255, (id >> 24) & 255]).toString('base64')}]`;

const BADGE = `${POP} .wvw-wp.is-copyable`;
async function badge(page, wvw) {
  await boardOpen(page, wvw);
  const tabs = page.locator(`${POP} .wvw-tab`);
  const n = await tabs.count();
  for (let i = 0; i < n; i++) {
    await tabs.nth(i).click();
    await wvw.settle();
    if (await page.locator(BADGE).count()) break;
  }
  const target = page.locator(BADGE).first();
  await expect(target, 'a map with a waypoint to copy').toBeAttached();
  const obj = await target.evaluate(g => g.closest('[data-obj]').dataset.obj);
  const want = await waypointIdOf(page, obj);
  return { target, want: code(want), obj };
}

// What the page sees of the clipboard: none;
// execCommand('copy') counted, with the text it was asked to copy.
const rig = (page, { write, exec }) => page.evaluate(({ write, exec }) => {
  window.__copy = { exec: 0, text: null };
  if (write === 'absent') Object.defineProperty(navigator, 'clipboard', { value: undefined, configurable: true });
  document.execCommand = cmd => {
    if (cmd !== 'copy') return false;
    window.__copy.exec++;
    window.__copy.text = document.activeElement?.value ?? null;
    if (exec === 'throw') throw new Error('refused');
    return exec === 'ok';
  };
}, { write, exec });

// The page's timers move only by runFor: the word's 1.4 s is stepped through, not waited for.
test.describe('what a screen reader is told of a copy', () => {
  test.use({ clock: 'playwright' });

  test("'copied', from a keep and from a spawn, by mouse and by keyboard, again while the word is still up", async ({ page, wvw, context }) => {
    await context.grantPermissions(['clipboard-read', 'clipboard-write']);
    const { target, obj } = await badge(page, wvw);
    await page.clock.pauseAt(await page.evaluate(() => Date.now()) + 1000);
    const pop = page.locator(POP);
    const region = pop.locator(':scope > [role="status"]'), words = pop.locator('.wvw-wp-note');
    const spawn = pop.getByRole('button', { name: /^Blue spawn waypoint/ });
    for (const [what, copy] of [
      ['a keep, mouse', () => target.click()],
      ['a keep, keyboard', () => pop.locator(`[data-obj="${obj}"] + .wvw-wp-key`).press('Enter')],
      ['a spawn, mouse', () => spawn.click()],
      ['a spawn, keyboard', () => spawn.press(' ')],
    ]) {
      await copy();
      await expect(words, what).toHaveCount(1);
      await page.clock.runFor(100);
      await expect(region, what).toHaveText('copied');
      // Emptied with the word on the map.
      await page.clock.runFor(1400);
      await expect(region, `${what}: then emptied`).toHaveText('');
      await expect(words, what).toHaveCount(0);
    }
    // Every change of the region's text, as a screen reader would be handed it.
    await region.evaluate(el => {
      window.__said = [];
      new MutationObserver(() => window.__said.push(el.textContent)).observe(el, { childList: true, characterData: true, subtree: true });
    });
    const said = () => page.evaluate(() => window.__said);
    await spawn.click();
    await expect(words).toHaveCount(1);
    await page.clock.runFor(800);
    await spawn.click();
    await expect(words).toHaveCount(2);
    await page.clock.runFor(800);
    expect(await said(), "past the first copy's 1.4 s, the second is still said").toEqual(['copied', '', 'copied']);
    await page.clock.runFor(800);
    expect(await said(), 'and leaves by its own').toEqual(['copied', '', 'copied', '']);
    // A pick made while the word is still up.
    await spawn.click();
    await expect(words).toHaveCount(1);
    await page.clock.runFor(100);
    await expect(region).toHaveText('copied');
    await pop.locator(`[data-obj="${obj}"]`).press('Enter');
    await expect(region).toHaveText(/details under Objective$/);
    await page.clock.runFor(1500);
    await expect(words).toHaveCount(0);
    await expect(region, "the pick's words stay").toHaveText(/details under Objective$/);
  });
});

test.describe('copying the waypoint link', () => {
  test('clipboard allowed: exactly the [&...] code is copied and the badge says so', async ({ page, wvw, context }) => {
    await context.grantPermissions(['clipboard-read', 'clipboard-write']);
    const { target, want } = await badge(page, wvw);
    await target.click();
    await expect(page.locator(`${POP} .wvw-wp-note`)).toHaveText('copied');
    expect(await page.evaluate(() => navigator.clipboard.readText()), 'what the clipboard holds').toBe(want);
    expect(await selected(page), 'copying does not pick the objective behind').toEqual([]);
  });

  test('no clipboard and the old way declining: the code is shown, then leaves by itself', async ({ page, wvw }) => {
    const { target, want } = await badge(page, wvw);
    await rig(page, { write: 'absent', exec: 'no' });
    await target.click();
    const note = page.locator(`${POP} .wvw-wp-note`);
    await expect(note).toHaveText(want);
    const tried = await page.evaluate(() => window.__copy);
    expect(tried.exec, 'times the old way was tried').toBe(1);
    expect(tried.text, 'the text the old way was asked to copy').toBe(want);
    await expect(note, 'the note leaves by itself').toHaveCount(0, { timeout: 5000 });
  });

  test("a team's spawn waypoint copies its own link, by mouse and by keyboard", async ({ page, wvw, context }) => {
    await context.grantPermissions(['clipboard-read', 'clipboard-write']);
    await boardOpen(page, wvw);
    const pop = page.locator(POP);
    const copied = () => page.evaluate(() => navigator.clipboard.readText());
    await expect(pop.getByRole('button', { name: /spawn waypoint/ })).toHaveCount(3);
    await pop.getByRole('button', { name: /^Blue spawn waypoint/ }).click();
    await expect(pop.locator('.wvw-wp-note', { hasText: 'copied' })).toBeVisible();
    expect(await copied(), "blue's").toBe(code(1018));
    await pop.getByRole('button', { name: /^Red spawn waypoint/ }).press('Enter');
    await expect.poll(copied, { message: "red's" }).toBe(code(1019));
    expect(await selected(page), 'no objective is picked').toEqual([]);
  });

  test("a spawn's mark: an icon as wide as a keep's, a cyan ring under mouse or keyboard, a click taken past the disc", async ({ page, wvw }) => {
    await boardOpen(page, wvw);
    const pop = page.locator(POP);
    const widths = what => pop.locator(what).evaluateAll(all => all.map(e => e.getBoundingClientRect().width.toFixed(1)));
    await expect(pop.locator('.wvw-spawn image')).toHaveCount(3);
    const spawns = await widths('.wvw-spawn image'), keeps = await widths('.wvw-wp image');
    expect(keeps.length, 'waypoints on keeps').toBeGreaterThan(0);
    expect(new Set([...spawns, ...keeps]).size, `spawns ${spawns}, keeps ${keeps}`).toBe(1);

    const mark = name => pop.getByRole('button', { name: new RegExp(`^${name} spawn waypoint`) });
    const ring = name => mark(name).locator('.disc');
    const cyan = 'rgb(127, 232, 255)';
    await expect(ring('Green')).toHaveCSS('stroke', 'none');
    await mark('Green').hover();
    await expect(ring('Green')).toHaveCSS('stroke', cyan);
    await mark('Blue').focus();
    await page.keyboard.press('Tab');
    await expect(mark('Green')).toBeFocused();
    await page.mouse.move(0, 0);
    await expect(ring('Green')).toHaveCSS('stroke', cyan);

    // Shares of the disc's radius, out from its centre: the click reaches 84 where the disc ends at 62.
    const takes = share => mark('Green').locator('.disc').evaluate((disc, share) => {
      const c = disc.getBoundingClientRect(), r = disc.r.baseVal.value * disc.getScreenCTM().a;
      return Boolean(document.elementFromPoint(c.x + c.width / 2 + r * share, c.y + c.height / 2).closest('.wvw-spawn'));
    }, share);
    expect(await takes(1.3), 'a click just past the disc is the spawn\'s').toBe(true);
    expect(await takes(1.42), 'a click farther out is not').toBe(false);
  });

  test('on a computer no control covers a spawn waypoint or the word it writes', async ({ page, wvw, context }) => {
    await context.grantPermissions(['clipboard-read', 'clipboard-write']);
    await boardOpen(page, wvw);
    const pop = page.locator(POP);
    const covered = what => pop.evaluate((p, what) => {
      const box = e => e.getBoundingClientRect();
      const over = [...p.querySelectorAll('.wvw-zoom button, .wvw-scorebar, .wvw-hud')].map(box);
      return [...p.querySelectorAll(what)].map(box).filter(d => {
        // A disc by its circle, a word by its box.
        const r = what === '.wvw-spawn .reach' ? d.width / 2 : 0, [l, t, R, b] = [d.left + r, d.top + r, d.right - r, d.bottom - r];
        return over.some(o => Math.hypot(Math.max(o.left - R, 0, l - o.right), Math.max(o.top - b, 0, t - o.bottom)) <= r);
      }).length;
    }, what);
    for (const tab of ['Red BL', 'Blue BL', 'Green BL', 'EBG']) {
      await pop.getByRole('button', { name: tab, exact: true }).click();
      await wvw.settle();
      await expect(pop.locator('.wvw-spawn')).toHaveCount(3);
      // Held back by a low window, and as wide as its box.
      for (const height of [600, 1100]) {
        await page.setViewportSize({ width: 1280, height });
        await expect.poll(() => covered('.wvw-spawn .reach'), { message: `marks under a control on ${tab}, ${height} px high` }).toBe(0);
      }
    }
    await pop.getByRole('button', { name: /^Red spawn waypoint/ }).click();
    await expect(pop.locator('.wvw-wp-note', { hasText: 'copied' })).toBeVisible();
    expect(await covered('.wvw-wp-note'), "red's word under a control").toBe(0);
  });

  test('a code that could not be copied is whole inside the map, by its edge and zoomed, by keyboard; the mark grows like the markers', async ({ page, wvw }) => {
    await boardOpen(page, wvw);
    await rig(page, { write: 'absent', exec: 'no' });
    const pop = page.locator(POP);
    const whole = async (team, id) => {
      const mark = pop.getByRole('button', { name: new RegExp(`^${team} spawn waypoint`) });
      // Tab, not focus(): only a focus the keyboard gave brings the view along.
      await page.keyboard.press('Tab');
      await expect(mark).toBeFocused();
      await page.keyboard.press('Enter');
      const note = pop.getByText(code(id));
      await expect(note).toBeVisible();
      const [text, map, disc] = await Promise.all([note, pop.locator('.wvw-plot-wrap'), mark.locator('.disc')].map(l => l.boundingBox()));
      expect(disc.x >= map.x && disc.x + disc.width <= map.x + map.width, `${team}'s mark is in sight`).toBe(true);
      expect(text.x, `the start of ${team}'s code`).toBeGreaterThanOrEqual(map.x);
      expect(text.x + text.width, `the end of ${team}'s code`).toBeLessThanOrEqual(map.x + map.width);
      await expect(note).toHaveCount(0);
    };
    const share = () => pop.evaluate(p => p.querySelector('.wvw-spawn').getCTM().a / p.querySelector('.wvw-marker').getCTM().a);
    await page.setViewportSize({ width: 1280, height: 1100 });
    await pop.getByRole('button', { name: /^Blue spawn waypoint/ }).focus();
    await whole('Green', 1020);
    for (let i = 0; i < 3; i++) await pop.getByRole('button', { name: 'Zoom in' }).click();
    await expect.poll(share, { message: 'the scale of a marker' }).toBeCloseTo(1, 3);
    await pop.getByRole('button', { name: /^Red spawn waypoint/ }).focus();
    await whole('Blue', 1018);
    await whole('Green', 1020);
  });
});
