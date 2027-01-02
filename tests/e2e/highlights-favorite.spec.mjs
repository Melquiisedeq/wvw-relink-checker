// The favorite guild's team in the highlights (js/favorite.js dresses the lines js/highlights.js builds). Dark at the
// week's turn: standings-favorite.spec.mjs, with the card. Still with reduced motion: effects-embers.spec.mjs.
import { test, expect } from './support/fixtures.mjs';
import { hold } from './support/faults.mjs';
import { MIN, copyTaken, favoriteGuild, playing } from './support/scenarios.mjs';
import { check, jump, load } from './support/steps.mjs';

// The match whose red team is in the three tiles; the count puts it on a slide of the Leaders too.
const ON = '1-4';
test.use({ viewport: { width: 1280, height: 800 }, clock: 'playwright', timeline: playing(40, ON) });

// Every line lit, as `place text`.
const lit = page => page.locator('.hl-panel .hl-mine:has(.hl-dot > .fav-heart):has(> .fav-ring)').evaluateAll(all => all.map(e =>
  `${e.closest('.hl-slide') ? 'leaders' : e.closest('[data-hl]').dataset.hl} ${e.textContent}`));
// Where everything of the panel stands.
const places = page => page.locator('.hl-panel, .hl-panel :is(.hl-team, .hl-mt-team, .hl-taker-n, .hl-vp, .hl-foot)').evaluateAll(all => all.map(e => {
  const { x, y, width, height } = e.getBoundingClientRect();
  return [x, y + scrollY, width, height].map(Math.round).join(' ');
}));

test('marked with the panel up, its team is lit in the four places and said once, the light goes on through a turn of the slides and a repaint, and unmarked it is dark', async ({ page, wvw }) => {
  const fav = await favoriteGuild(page, { match: ON, color: 'red', kept: false });
  let points = 99999;
  await copyTaken(page, wvw, { count: (e, taken) => ({ ...taken, points: { ...taken.points, ...(e.id === ON && { red: points }) } }) });
  await load(page, wvw);
  await check(page, wvw, fav.name);
  const mark = page.getByRole('button', { name: /^My favorite guild: / });
  const said = page.locator('.hl-panel').getByText(`My favorite guild, ${fav.name}, is on Lutgardis Conservatory`, { exact: true });
  await expect(page.locator('.hl-vprow')).toHaveCount(2);
  const before = await places(page);
  expect(await lit(page), 'before it is marked').toEqual([]);

  await mark.press('Enter');
  await expect.poll(() => lit(page)).toEqual([
    expect.stringMatching(/^leaders Lutgardis Conservatory/),
    'hot Lutgardis Conservatory',
    expect.stringMatching(/^busy Lutgardis Conservatory\d+$/),
    expect.stringMatching(/^close Lutgardis Conservatory\d+ VP$/),
  ]);
  await expect(said).toHaveCount(1);
  expect(await places(page), 'nothing moves').toEqual(before);

  const lights = where => page.locator(`${where} .fav-turn`).evaluateAll(all => all.flatMap(e => e.getAnimations()).map(a => a.currentTime));
  expect(await lights('.hl-slide'), 'nothing turns on a slide out of sight').toEqual([]);
  await expect(page.locator('.hl-panel .fav-turn').first(), 'its raster kept as it turns').toHaveCSS('will-change', 'transform');
  await page.locator('.hl-panel').evaluate(panel => {
    panel.id = 'painted-before';
    for (const e of panel.querySelectorAll('button.hl-tile .fav-turn')) e.getAnimations()[0].currentTime = 5000;
  });
  await page.locator('.hl-panel').getByRole('button', { name: 'Capture points' }).click();
  expect((await lights('.hl-slide.is-on')).map(at => at >= 5000), 'come on, its slide\'s light is where the others are').toEqual([true]);
  points += 1000;
  await jump(page, wvw, MIN);
  await expect(page.locator('#painted-before'), 'painted again').toHaveCount(0);
  expect(await lit(page)).toHaveLength(4);
  expect(Math.min(...await lights('.hl-panel')), 'the light goes on').toBeGreaterThanOrEqual(5000);

  await mark.press('Enter');
  await expect.poll(() => lit(page), 'unmarked').toEqual([]);
  await expect(page.locator('.hl-panel').locator('.fav-part, .fav-heart')).toHaveCount(0);
  await expect(said).toHaveCount(0);
});

test('painted while its team is asked for again at the teams notice it is dark, and lit when the answer is the same team', async ({ page, wvw }) => {
  await favoriteGuild(page, { match: ON, color: 'red' });
  const notice = await hold(page, /\/api\/relink/);
  const guilds = await hold(page, /\/v2\/wvw\/guilds\/na/);
  await page.goto(wvw.url);
  const said = page.locator('.hl-panel').getByText(/^My favorite guild, /);
  await expect.poll(async () => (await lit(page)).length).toBeGreaterThan(0);

  await notice();
  await expect.poll(() => guilds.reads, 'its team asked for').toBeGreaterThan(0);
  // The panel alone is painted, not the board.
  for (const region of ['EU', 'NA']) await page.locator('.hl-panel').getByRole('button', { name: region, exact: true }).click();
  await expect(page.locator('.hl-vprow').first()).toContainText('Lutgardis Conservatory');
  expect(await lit(page)).toEqual([]);
  await expect(said).toHaveCount(0);

  await guilds();
  await expect.poll(async () => (await lit(page)).length, 'found again').toBeGreaterThan(0);
  await expect(said).toHaveCount(1);
});
