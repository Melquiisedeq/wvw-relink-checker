// A tier's VP race (js/vp-race.js): the button beside Maps opens it, its two screens change in place, and a newer copy is
// drawn under the screen chosen. The sums, the answers and the notes in place of them are vp-race.test.mjs's (tests/unit/page).
import { test, expect } from './support/fixtures.mjs';
import { FOCUS, MIN, playing } from './support/scenarios.mjs';
import { abort, hold } from './support/faults.mjs';
import { vpRaceClashes } from './support/page.mjs';
import { jump, load } from './support/steps.mjs';

test.use({ viewport: { width: 360, height: 660 }, hasTouch: true, isMobile: true, timeline: playing(150), clock: 'playwright', reducedMotion: 'reduce' });

test('the VP race opens on Path, changes to Finish, and stays on it through a new copy', async ({ page, wvw }) => {
  await load(page, wvw);
  const pop = page.locator('.info-popover');
  const says = (text) => expect(pop.getByText(text)).toBeVisible();
  await page.getByRole('button', { name: `Show the VP race of NA Tier ${FOCUS.split('-')[1]}` }).tap();
  await expect(pop.getByText(`Tier ${FOCUS.split('-')[1]} · VP race`, { exact: true })).toBeVisible();
  await expect(pop.getByRole('img', { name: /^Likely finish: .+ about \d+ VP, .+ about \d+ VP, .+ about \d+ VP$/ })).toBeVisible();
  await expect(pop.getByRole('button', { name: 'Path', pressed: true })).toBeVisible();
  await says('Dotted: the likely path. Shade: where it may still go.');
  await expect(pop.getByText(/^Can .+ pass .+\?/)).toHaveCount(2);

  const finish = pop.getByRole('button', { name: 'Finish' });
  await finish.tap();
  await finish.focus();
  await says('If the week goes on like this:');
  await expect(pop.getByRole('img')).toHaveCount(0);

  const left = pop.getByText(/^\d+ skirmish(es)? left$/);
  const before = parseInt(await left.textContent(), 10);
  await jump(page, wvw, 125 * MIN, { times: 5 });
  await expect(left).toHaveText(new RegExp(`^${before - 1} skirmish(es)? left$`));
  await expect(pop.getByRole('button', { name: 'Finish', pressed: true })).toBeFocused();
  await says('If the week goes on like this:');
});

test('a screen of another height leaves the VP race on the side it opened, through the first scroll and back', async ({ page, wvw }) => {
  await load(page, wvw);
  const btn = page.getByRole('button', { name: `Show the VP race of NA Tier ${FOCUS.split('-')[1]}` });
  // Low enough that Path has no room below the button, high enough that Finish has.
  await btn.evaluate((b) => window.scrollTo(0, b.getBoundingClientRect().bottom + scrollY - 230));
  await btn.tap();
  const pop = page.locator('.info-popover');
  await expect(pop.getByRole('img', { name: /^Likely finish/ })).toBeVisible();
  const place = async () => {
    const [p, b] = [await pop.boundingBox(), await btn.boundingBox()];
    return { top: Math.round(p.y), fitsBelow: 660 - (b.y + b.height) >= p.height + 12 };
  };
  const opened = await place();
  expect(opened, 'above, against the top of the screen').toEqual({ top: 12, fitsBelow: false });

  await pop.getByRole('button', { name: 'Finish' }).tap();
  await expect(pop.getByText('If the week goes on like this:')).toBeVisible();
  expect(await place()).toEqual({ top: 12, fitsBelow: true });
  const y = await page.evaluate(() => { const was = scrollY; window.scrollBy(0, 2); return scrollY - was; });
  expect(y, 'the page scrolled').toBe(2);
  await page.evaluate(() => new Promise((done) => { requestAnimationFrame(() => requestAnimationFrame(done)); }));
  expect(await place(), 'after a first touch of scroll').toEqual({ top: 12, fitsBelow: true });

  await pop.getByRole('button', { name: 'Path' }).tap();
  await expect(pop.getByRole('img', { name: /^Likely finish/ })).toBeVisible();
  expect(await place(), 'back on Path').toEqual(opened);
});

test('whatever hour the week starts and however far it is, the VP race\'s texts keep apart and inside the window', async ({ page, wvw }) => {
  await load(page, wvw);
  const btn = page.getByRole('button', { name: `Show the VP race of NA Tier ${FOCUS.split('-')[1]}` });
  const chart = page.getByRole('img', { name: /^Likely finish/ });
  for (const width of [360, 1280]) {
    await page.setViewportSize({ width, height: 660 });
    await expect(chart, 'another width closes the window').toHaveCount(0);
    await btn.tap();
    await expect(chart).toBeVisible();
    const [drawn, text] = [await chart.boundingBox(), await page.getByText(/^Dotted: /).boundingBox()];
    expect(Math.abs(drawn.x - text.x), `${width}: starts with the text`).toBeLessThan(2);
    expect(Math.abs(drawn.width - text.width), `${width}: ends with the text`).toBeLessThan(2);
    expect(drawn.height, `${width}: no taller for being wider`).toBeLessThan(232);
    expect(await vpRaceClashes(btn), `${width}, in the page's font`).toEqual([]);
    expect(await vpRaceClashes(btn, 'DejaVu Sans'), `${width}, in DejaVu Sans`).toEqual([]);
  }
});

test('js/highlights.js lost under the open window: it stops waiting and says so', async ({ page, wvw }) => {
  await abort(page, wvw, /\/js\/highlights\.js$/);
  const release = await hold(page, wvw.url + 'js/highlights.js');
  await page.goto(wvw.url, { waitUntil: 'commit' });
  await page.getByRole('button', { name: `Show the VP race of NA Tier ${FOCUS.split('-')[1]}` }).tap();
  const pop = page.locator('.info-popover');
  await expect(pop.getByRole('button', { name: 'Path', pressed: true })).toBeVisible();
  await expect(pop.getByText('Loading…', { exact: true })).toBeVisible();
  release();
  await expect(pop.getByText("Couldn't load. Reload the page to try again.")).toBeVisible();
});
