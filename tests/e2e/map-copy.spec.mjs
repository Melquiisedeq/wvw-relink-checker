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
    await expect(pop.getByText('copied')).toBeVisible();
    expect(await copied(), "blue's").toBe(code(1018));
    await pop.getByRole('button', { name: /^Red spawn waypoint/ }).press('Enter');
    await expect.poll(copied, { message: "red's" }).toBe(code(1019));
    expect(await selected(page), 'no objective is picked').toEqual([]);
  });
});
