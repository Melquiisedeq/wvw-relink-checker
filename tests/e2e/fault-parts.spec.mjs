// A script of the page that does not download, one at a time. Each one the page needs makes it say to reload,
// where the search's and the standings' statuses go, and Check stays usable; boot.js too, which starts the page.
// Without js/wvw-static.js (the maps read the game instead: map-relink.spec.mjs) or
// js/region.js (the watcher) the page works, without a word. That the lists hold every script index.html loads
// is tests/unit/e2e/parts.test.mjs. Last, the files read after the opening, when they come from a newer deploy than the page.
import { test, expect } from './support/fixtures.mjs';
import { abort } from './support/faults.mjs';
import { NEEDED } from './support/parts.mjs';

const RELOAD = "Part of the page didn't load. Reload to fix it.";
for (const file of NEEDED) {
  test(`js/${file}.js missing: the page says to reload, and Check is not left off`, async ({ page, wvw }) => {
    // The files after a missing one read its names as they load, and on leaving: those failures are the missing file's.
    const { problems } = wvw;
    Object.defineProperty(problems, 'push', {
      value: (...lines) => Array.prototype.push.apply(problems, lines.filter(p => !/^exception: ReferenceError: /.test(p))),
    });
    const down = await abort(page, wvw, new RegExp(`/js/${file}\\.js$`));
    await page.goto(wvw.url);
    for (const id of ['#searchAnswer', '#standingsStatusNA', '#standingsStatusEU']) {
      await expect(page.locator(id)).toHaveText(RELOAD);
    }
    await expect(page.getByText(RELOAD).first(), 'said where it is seen, above the field').toBeVisible();
    await expect(page.locator('#searchAnswer .search-err')).toHaveText(RELOAD);
    await expect(page.locator('#hlBox'), 'no empty panel above the notice').toHaveCount(0);
    expect(down.reads, 'reads cut off').toBeGreaterThan(0);
    await page.locator('#guildInput').fill(wvw.guilds[0]);
    await page.locator('#runBtn').click();
    await page.locator('#guildInput').press('Enter');
    await wvw.settle();
    await expect(page.locator('#runBtn')).toBeEnabled();
    await expect(page.locator('#runBtn')).toHaveText('Check');
    for (const id of ['#searchAnswer', '#standingsStatusNA', '#standingsStatusEU']) {
      await expect(page.locator(id), 'nothing started writes over it').toHaveText(RELOAD);
    }
    await expect(page.locator('#searchAnswer .search-card')).toHaveCount(0);
  });
}

// A stylesheet that fails is not a script: css/facets.css is in index.html.
for (const [file, pattern] of [['', null], ['js/wvw-static.js', /\/js\/wvw-static\.js$/],
  ['js/region.js', /\/js\/region\.js$/], ['css/facets.css', /\/css\/facets\.css$/]]) {
  test(`${file ? `${file} missing` : 'every script in'}: Check runs and shows its result, without a word about it`, async ({ page, wvw }) => {
    const down = pattern ? await abort(page, wvw, pattern) : null;
    await page.goto(wvw.url);
    await expect(page.locator('#standingsGridNA > .standing-match')).toHaveCount(wvw.tiers.NA);
    await expect(page.locator('#standingsStatusNA')).toContainText('Synced');
    await page.locator('#guildInput').fill(wvw.guilds[0]);
    await page.locator('#runBtn').click();
    if (down) expect(down.reads, 'reads cut off').toBeGreaterThan(0);
    await expect(page.locator('#searchAnswer .search-card')).toBeVisible();
    await expect(page.locator('#runBtn'), 'Check is not left off').toBeEnabled();
    await expect(page.locator('#runBtn')).toHaveText('Check');
    await expect(page.locator('body')).not.toContainText('Reload');
  });
}

// The file with its entry point asking, as a newer deploy's may, for a name this page does not have.
async function newer(page, wvw, file, entry) {
  const state = { reads: 0 };
  await page.route(`${wvw.url}js/${file}.js`, async (route) => {
    state.reads++;
    const res = await route.fetch();
    const own = await res.text();
    const body = own.replace(entry, (line) => `${line}\n  nameOfTheNewerPage();`);
    expect(body, `${file}.js has its entry point`).not.toBe(own);
    await route.fulfill({ response: res, body });
  });
  return state;
}

test('files of a newer deploy than the open page: By map and the maps say to reload, on every tap, and the highlights close', async ({ page, wvw }) => {
  const byMap = await newer(page, wvw, 'by-map', /^function showScoreByMap\(.*\{$/m);
  await newer(page, wvw, 'maps', /^async function fillTierMaps\(.*\{$/m);
  await newer(page, wvw, 'highlights', /^async function startHighlights\(.*\{$/m);
  await page.goto(wvw.url);
  await expect(page.locator('#standingsGridNA > .standing-match')).toHaveCount(wvw.tiers.NA);
  await expect(page.locator('#hlBox'), 'no empty panel waiting for good').toHaveCount(0);
  const pop = page.locator('.info-popover');
  await page.getByRole('button', { name: /^Show skirmish score trend for / }).first().click();
  for (const tap of ['first', 'second']) {
    await pop.getByRole('tab', { name: 'By map' }).click();
    await expect(pop.getByRole('status'), `By map, ${tap} tap`).toHaveText(RELOAD);
    await expect(pop.getByRole('tab', { name: 'Total', selected: true })).toBeVisible();
  }
  expect(byMap.reads, 'a file that came is not run twice').toBe(1);
  await page.keyboard.press('Escape');
  const maps = page.locator('.tier-map-btn').first();
  for (const tap of ['first', 'second']) {
    await maps.click();
    await expect(pop, `the maps, ${tap} tap`).toHaveText(RELOAD);
    await page.keyboard.press('Escape');
    await expect(pop).toHaveCount(0);
  }
  // What the page caught it still reports, once in each file (the fixture drops a repeated line). Nothing else may have failed.
  const planted = (p) => p.startsWith('exception: ReferenceError: nameOfTheNewerPage is not defined');
  await expect.poll(() => wvw.problems.filter(planted).map((p) => p.match(/\/(\w+\.js):/)[1]).sort(), 'failures reported')
    .toEqual(['highlights.js', 'maps.js']);
  wvw.problems.splice(0, Infinity, ...wvw.problems.filter((p) => !planted(p)));
});
