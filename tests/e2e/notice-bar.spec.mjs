// The relink bar (js/relink.js) on the page: a calm state, the lockout's alert, a
// reset night and the Relink bar on screen, and what the one-minute tick and the
// refreshes do to them, each from a new page whose timers (lockout, teamAssignment),
// matches and relink count are answered relative to the page's own clock, so
// that the states stay where they are as the recording ages. Which state each set
// of timers is, and the bar each draws, is tests/unit/page/relink.test.mjs.
import { test, expect } from './support/fixtures.mjs';
import { answer, fail, hold } from './support/faults.mjs';
import { jump, recordedJson, relinkWorld, serveList, iso } from './support/steps.mjs';
import { HOUR, MIN } from './support/scenarios.mjs';

const GAME = 'https://api.guildwars2.com/v2/';
const DAY = 24 * HOUR;
// Past each whole minute, so the page's clock running on while a test works
// does not tip a countdown over into the minute below.
const S = 45 * 1000;

test.use({ clock: 'playwright', timezoneId: 'UTC', locale: 'en-US', viewport: { width: 1280, height: 900 } });

const banner = page => page.locator('#relinkBanner');

const titles = page => banner(page).locator('.relink-stat-title');
const ACCENT = 'rgb(102, 245, 255)';
const alertLine = page => banner(page).locator('.relink-alert');

async function open(page, wvw, state) {
  const made = await relinkWorld(page, wvw, state);
  await page.goto(wvw.url);
  await expect(banner(page)).toBeVisible();
  await wvw.settle();
  return made;
}

test('a normal month: Next Reset and the lockout counting, nothing shouting', async ({ page, wvw }) => {
  await open(page, wvw, { lockout: 6 * DAY + 6 * HOUR + S, assign: { na: 10 * DAY + S, eu: 10 * DAY - 8 * HOUR + S },
    na: { start: -2 * DAY, end: 3 * DAY + 3 * HOUR + S }, eu: { start: -2 * DAY, end: 3 * DAY + 3 * HOUR + S } });
  await expect(titles(page)).toHaveText(['Next Reset', 'Season Lockout']);
  await expect(banner(page).locator('.relink-stat-value').first()).toHaveText('NA 3d 3h · EU 3d 3h');
  await expect(banner(page).locator('.relink-stat-value').nth(1)).toHaveText('6d 6h');
  await expect(alertLine(page)).toHaveCount(0);
  await expect(banner(page)).not.toHaveClass(/is-(lockout|urgent|reset-alone|relink-week|rebuild)/);
  // The lockout far off wears the plain style, its number the reset's .time format.
  await expect(banner(page).locator('.relink-stat--primary')).toHaveCount(0);
  const lockoutValue = banner(page).locator('.relink-stat-value').nth(1);
  await expect(lockoutValue).toHaveCSS('color', 'rgb(242, 246, 250)');
  await expect(lockoutValue).toHaveCSS('font-weight', '700');
  await expect(lockoutValue).toHaveCSS('font-size', await banner(page).locator('.time').first().evaluate(n => getComputedStyle(n).fontSize));
});

test('390 px: the bar has its height before the game answers, and with one block of the two', async ({ page, wvw }) => {
  await page.setViewportSize({ width: 390, height: 800 });
  await relinkWorld(page, wvw, { lockout: 6 * DAY + 6 * HOUR + S, assign: { na: 10 * DAY + S, eu: 10 * DAY - 8 * HOUR + S },
    na: { start: -2 * DAY, end: 3 * DAY + 3 * HOUR + S }, eu: { start: -2 * DAY, end: 3 * DAY + 3 * HOUR + S } });
  const timers = await hold(page, /\/v2\/wvw\/timers\//);
  const matches = await hold(page, /\/v2\/wvw\/matches/);
  await page.goto(wvw.url, { waitUntil: 'commit' });
  const top = () => page.locator('.title-row').evaluate(e => e.getBoundingClientRect().top + scrollY);
  await expect.poll(() => timers.reads).toBeGreaterThan(0);
  const tops = [await top()];
  timers();
  await expect(titles(page)).toHaveText(['Season Lockout']);
  tops.push(await top());
  matches();
  await expect(titles(page)).toHaveText(['Next Reset', 'Season Lockout']);
  tops.push(await top());
  expect(Math.max(...tops) - Math.min(...tops), `the title at ${tops}`).toBeLessThanOrEqual(2);
});

test('the lockout inside 3 days: the alert line, and the relink stands down', async ({ page, wvw }) => {
  await open(page, wvw, { lockout: 2 * DAY + 5 * HOUR + S, assign: { na: 6 * DAY + S, eu: 5 * DAY + 16 * HOUR + S },
    // NA's reset 90 min away would be a reset night on any other bar.
    na: { start: -2 * DAY, end: 90 * MIN + S }, eu: { start: -2 * DAY, end: 3 * DAY } });
  await expect(banner(page)).toHaveClass(/is-lockout/);
  await expect(banner(page)).not.toHaveClass(/is-urgent|is-reset-alone/);
  await expect(titles(page)).toHaveText(['Next Relink', 'Season Lockout']);
  await expect(banner(page).locator('.relink-stat--primary .relink-stat-title')).toHaveText('Season Lockout');
  await expect(banner(page).locator('.relink-stat-value').nth(1)).toHaveText('2d 5h');
  await expect(alertLine(page)).toContainText('Set your WvW guild before the lockout — or pick a team');
  await expect(alertLine(page)).not.toContainText('reset night');
  await expect(titles(page).nth(1).locator('svg'), 'the warning on the lockout').toHaveCount(1);
});

test('reset night in one region only, the lockout far off: the reset stands alone, its region named and lit', async ({ page, wvw }) => {
  const lockout = 6 * DAY;
  const assign = { na: 10 * DAY, eu: 10 * DAY };
  const near = { start: -2 * DAY, end: 1 * HOUR + 50 * MIN + S };
  const far = { start: -2 * DAY, end: 2 * HOUR + 10 * MIN + S };
  await open(page, wvw, { lockout, assign, na: near, eu: far });
  await expect(banner(page)).toHaveClass(/is-urgent/);
  await expect(banner(page)).toHaveClass(/is-reset-alone/);
  await expect(alertLine(page)).toContainText('NA reset night.');
  await expect(alertLine(page)).not.toContainText('EU');
  await expect(titles(page)).toHaveText(['Next Reset']);
  await expect(banner(page).locator('.relink-stat-value')).toHaveText('NA 1h 50m');
  await expect(banner(page).locator('.time.is-now')).toHaveText('1h 50m');
  await expect(banner(page).locator('.relink-rule')).toHaveCount(2);
  await expect(banner(page).locator('.relink-divider')).toHaveCount(0);
  await expect(titles(page)).toHaveCSS('font-family', /Georgia/);
  await expect(titles(page)).toHaveCSS('text-decoration-line', 'none');
  await expect(banner(page).locator('.region')).toHaveCSS('color', 'rgb(143, 188, 203)');
  await expect(banner(page).locator('.region')).toHaveCSS('font-weight', '500');
});

test('the reset that opens the last week, the lockout far off: both blocks, the swords, the lockout plain under the pulse', async ({ page, wvw }) => {
  await open(page, wvw, { lockout: 3 * DAY + 5 * HOUR + 50 * MIN + S,
    assign: { na: 6 * DAY + 23 * HOUR + 40 * MIN + S, eu: 6 * DAY + 15 * HOUR + 40 * MIN + S },
    na: { start: -3 * MIN, end: 7 * DAY - 3 * MIN + S }, eu: { start: -8 * HOUR, end: 7 * DAY - 8 * HOUR + S } });
  await expect(banner(page)).toHaveClass(/is-urgent/);
  await expect(banner(page)).toHaveClass(/is-relink-week/);
  await expect(banner(page)).not.toHaveClass(/is-reset-alone/);
  await expect(titles(page)).toHaveText(['Next Relink', 'Season Lockout']);
  await expect(titles(page).first().locator('.swords-icon')).toHaveCount(2);
  await expect(banner(page).locator('.relink-stat--primary')).toHaveCount(0);
  // The last week's title wears its own look over the reset's: no underline, no line under it, the accent.
  await expect(titles(page).first()).toHaveCSS('text-decoration-line', 'none');
  await expect(titles(page).first()).toHaveCSS('background-image', 'none');
  await expect(titles(page).first()).toHaveCSS('color', ACCENT);
  await expect(titles(page).nth(1)).toHaveCSS('text-decoration-line', 'none');
});

// ---- The shine: a band across the last week's title or the Relink word, from the state's first instant ----
// The state begins at the end of a jump with the clock stopped, so the jump's end is the shine's own zero and
// each step after it is exact.
async function enter(page, wvw, state) {
  await open(page, wvw, state);
  await page.clock.pauseAt(await wvw.now() + 1000);
  await page.clock.fastForward(2 * MIN);
  await wvw.settle();
}
// Where the band's middle is across its holder, 0 at the left edge and 1 at the right; null with no pass running.
const bandOn = holder => holder.evaluate(e => {
  const w = e.querySelector('.relink-shine');
  if (!w) return null;
  const a = e.getBoundingClientRect(), b = w.getBoundingClientRect();
  return (b.left + b.width / 2 - a.left) / a.width;
});
// Two minutes before the last week, both regions' assignments inside it after the jump.
const BEFORE_WEEK = { assign: { na: 7 * DAY + 1 * MIN, eu: 6 * DAY + 12 * HOUR },
  na: { start: -2 * DAY, end: 3 * DAY + 3 * HOUR + S }, eu: { start: -2 * DAY, end: 3 * DAY + 3 * HOUR + S } };

test('the last week\'s shine: a pass on entering, again at 4 s, and the minute\'s redraw resumes it', async ({ page, wvw }) => {
  await enter(page, wvw, { ...BEFORE_WEEK, lockout: 3 * DAY + 10 * HOUR + S });
  await expect(banner(page)).toHaveClass(/is-relink-week/);
  const title = titles(page).first();
  await page.clock.runFor(1000);
  const mid = await bandOn(title);
  expect(mid, 'the first pass, 1 s in').toBeGreaterThan(0.2);
  await page.clock.runFor(1500);
  expect(await bandOn(title), 'between passes, at 2.5 s').toBeNull();
  await page.clock.runFor(2000);
  expect(await bandOn(title), 'the second pass, at 4.5 s').toBeGreaterThan(0);
  // The minute's tick falls inside the jump and runs at its end, 61 s: a pass 1 s in on the state's clock.
  await titles(page).first().evaluate(e => e.setAttribute('data-before', ''));
  await page.clock.fastForward(56500);
  await expect(banner(page).locator('[data-before]'), 'the minute drew the bar again').toHaveCount(0);
  expect(await bandOn(title), 'resumed 1 s in, not started over').toBeGreaterThan(mid - 0.15);
});

test('the last week\'s shine with the lockout inside 3 days: the title the same, the pass again at 4 s', async ({ page, wvw }) => {
  await enter(page, wvw, { ...BEFORE_WEEK, lockout: 2 * DAY + 5 * HOUR + S });
  await expect(banner(page)).toHaveClass(/is-lockout/);
  await expect(banner(page)).toHaveClass(/is-relink-week/);
  const title = titles(page).first();
  await expect(title).toHaveCSS('color', ACCENT);
  await expect(title.locator('.swords-icon').first()).toHaveCSS('opacity', '1');
  await page.clock.runFor(1000);
  expect(await bandOn(title), 'the first pass, 1 s in').toBeGreaterThan(0.2);
  await page.clock.runFor(3500);
  expect(await bandOn(title), 'the second pass, at 4.5 s').toBeGreaterThan(0);
});

test('the Relink bar\'s shine: a pass on entering across the rules, again at 7 s and not at 4', async ({ page, wvw }) => {
  await enter(page, wvw, { lockout: 1 * MIN + S, assign: { na: 3 * DAY + 18 * HOUR, eu: 3 * DAY + 10 * HOUR } });
  await expect(banner(page)).toHaveClass(/is-rebuild/);
  const word = banner(page).locator('.relink-word');
  await page.clock.runFor(1000);
  expect(await bandOn(word), 'the first pass, 1 s in').toBeGreaterThan(0.2);
  await page.clock.runFor(3500);
  expect(await bandOn(word), 'at rest at 4.5 s').toBeNull();
  await page.clock.runFor(3000);
  expect(await bandOn(word), 'the second pass, at 7.5 s').toBeGreaterThan(0);
});

// The refreshes fail from the start, so nothing but the clock moves between the two sides of the
// instant the old week ends: the line may not depend on a reading that only a refresh renews.
test('the instant the week ends, with no refresh answering: the line stays lit until the next reading', async ({ page, wvw }) => {
  test.setTimeout(90 * 1000);
  await open(page, wvw, { lockout: 6 * DAY, assign: { na: 10 * DAY, eu: 10 * DAY },
    na: { start: -7 * DAY + 5 * MIN, end: 10 * MIN + S }, eu: { start: -2 * DAY, end: 3 * DAY } });
  await expect(alertLine(page)).toContainText('NA reset night.');
  const matches = await fail(page, wvw, /^https:\/\/api\.guildwars2\.com\/v2\/wvw\/matches/);
  await jump(page, wvw, 11 * MIN);
  for (const [past, minutes] of [[1, 1], [4, 3]]) {
    await jump(page, wvw, minutes * MIN);
    await expect(banner(page).locator('.relink-stat-value').first()).toContainText('NA any moment now');
    await expect(alertLine(page), `${past} min past the end`).toContainText('NA reset night.');
  }
  expect(matches.reads, 'a refresh did try, and failed').toBeGreaterThan(0);
});

test('a new week just published: reset night for 5 minutes, then not', async ({ page, wvw }) => {
  await open(page, wvw, { lockout: 6 * DAY, assign: { na: 10 * DAY, eu: 10 * DAY },
    na: { start: -1 * MIN, end: 7 * DAY - 1 * MIN }, eu: { start: -2 * DAY, end: 3 * DAY } });
  await expect(alertLine(page)).toContainText('NA reset night.');
  await page.clock.fastForward(6 * MIN);
  await expect(banner(page).locator('.relink-stat-value').first()).toContainText('NA 6d 23h');
  await expect(alertLine(page)).toHaveCount(0);
  await expect(banner(page)).not.toHaveClass(/is-urgent/);
});

test('the Relink bar: from the lockout to NA landing, EU done first, then gone', async ({ page, wvw }) => {
  await open(page, wvw, { lockout: -1 * HOUR, assign: { na: 2 * DAY + S, eu: 2 * DAY - 8 * HOUR + S }, published: 0 });
  await expect(banner(page)).toHaveClass(/is-rebuild/);
  await expect(banner(page).locator('.relink-word-text')).toHaveText('Relink');
  await expect(titles(page)).toHaveCount(0);
  await expect(banner(page).locator('.relink-stat-value')).toHaveText('NA 2d 0h · EU 1d 16h');
  await expect(alertLine(page)).toHaveText('New link, new enemies, and a month of good fights ahead.');

  // EU has landed, NA has not: EU says done, NA still counts.
  await page.clock.fastForward(1 * DAY + 17 * HOUR);
  await expect(banner(page).locator('.relink-stat-value')).toHaveText('NA 7h 0m · EU done');
  // The refresh the jump started must answer before the next jump: its 10 s
  // limit is a page timer, and a slow answer would fall to the unrecorded fallback.
  await wvw.settle();
  // NA lands: the bar is the ordinary one again.
  await page.clock.fastForward(7 * HOUR + 5 * MIN);
  await expect(banner(page)).not.toHaveClass(/is-rebuild/);
  await expect(banner(page).locator('.relink-word-text')).toHaveCount(0);
  await expect(titles(page).first()).toHaveText('Next Reset');
  await expect(banner(page).locator('.relink-stat-value').last()).toHaveText('Locked until relink');
});

test('the Relink bar is not up while the lockout is still ahead', async ({ page, wvw }) => {
  await open(page, wvw, { lockout: 1 * MIN + S, assign: { na: 3 * DAY + 18 * HOUR, eu: 3 * DAY + 10 * HOUR } });
  await expect(banner(page)).not.toHaveClass(/is-rebuild/);
  await expect(titles(page).last()).toHaveText('Season Lockout');
  await page.clock.fastForward(2 * MIN);
  await expect(banner(page)).toHaveClass(/is-rebuild/);
});

// EU failing instead is tests/unit/page/relink.test.mjs (updateRelinkFromMatches).
test('NA failing a refresh keeps its countdown going', async ({ page, wvw }) => {
  await open(page, wvw, { lockout: 6 * DAY, assign: { na: 10 * DAY, eu: 10 * DAY },
    na: { start: -2 * DAY, end: 5 * HOUR + S }, eu: { start: -2 * DAY, end: 5 * HOUR + S } });
  const value = banner(page).locator('.relink-stat-value').first();
  await expect(value).toHaveText('NA 5h 0m · EU 5h 0m');
  // The next refresh: the whole list does not answer, the list of ids does,
  // and one region's matches fail.
  await fail(page, wvw, /^https:\/\/api\.guildwars2\.com\/v2\/wvw\/matches\?ids=all$/);
  const region = await fail(page, wvw, /matches\?ids=1-/);
  for (const left of ['4h 54m', '4h 48m']) {
    await wvw.settle();   // what the last jump started (a retry's reads included) answers before this one
    const had = region.reads;
    await page.clock.fastForward(5 * MIN);
    await expect.poll(() => region.reads, { message: "the refresh reading NA's matches" }).toBeGreaterThan(had);
    await wvw.settle();
    // The bar is drawn on the minute: this tick is the first after the refresh answered.
    await page.clock.fastForward(MIN);
    await expect(value).toHaveText(`NA ${left} · EU ${left}`);
  }
});

test('no clock anywhere: no bar', async ({ page, wvw }) => {
  await relinkWorld(page, wvw, { na: null, eu: null });
  await answer(page, GAME + 'wvw/matches', []);
  await page.goto(wvw.url);
  await wvw.settle();
  await expect(banner(page)).toBeHidden();
  // The lockout turns up on the next timers refresh: the bar was down for want of data.
  await answer(page, GAME + 'wvw/timers/lockout', { na: iso(wvw.opensAt + 6 * DAY) });
  await page.clock.fastForward(10 * MIN);
  await expect(titles(page)).toHaveText(['Season Lockout']);
});

// Friday 18:00 UTC, EU's weekly reset, with the game's API not having the new week yet.
// NA's week is still running (it resets at 02:00 UTC), so its countdown goes on.
async function resetMinute(page, wvw, now) {
  const t = Date.parse(now), reset = Date.parse('2026-10-23T18:00:00Z');
  await page.clock.setSystemTime(t);
  const old = { start: reset - 7 * DAY, end: reset };
  const newer = { start: reset, end: reset + 7 * DAY };
  const naWeek = { start: Date.parse('2026-10-17T02:00:00Z'), end: Date.parse('2026-10-24T02:00:00Z') };
  const list = (eu, euWeek) => recordedJson(GAME + 'wvw/matches?ids=all')
    .filter(m => m.id[0] === '1' || eu(m))
    .map(m => { const w = m.id[0] === '1' ? naWeek : euWeek(m); return { ...m, start_time: iso(w.start), end_time: iso(w.end) }; });
  await answer(page, GAME + 'wvw/timers/lockout', {});
  await answer(page, GAME + 'wvw/timers/teamAssignment', {});
  return { old, newer, list };
}
const euStatus = page => page.locator('.standings-card:has(#standingsAlertEU)');
const counter = page => banner(page).locator('.relink-stat-value').first();

const euButton = page => euStatus(page).locator('.retry-btn');
const resetWords = 'Weekly reset · new matchups arriving';

// One page through EU's reset minutes, from 18:00:30 on, each phase a different way the
// game's API can fail to have the new week: the whole API 503 (the id list fails, so both
// columns fail), then only the EU matches 503 (a region's read fails, null), then an
// answer with no EU matches in it (empty), then a partial one (tier 1 on the new week).
// None may say unknown or an error for EU, and none shows its "Try again" button.
test('the EU reset minute says resetting through a 503, an empty answer and a partial one', async ({ page, wvw }) => {
  test.setTimeout(90 * 1000);
  // The extra tries wait 5 s and then 15 s, which keeps the phases inside the 15 minutes.
  await page.addInitScript(() => { Math.random = () => 0; });
  const { old, newer, list } = await resetMinute(page, wvw, '2026-10-23T18:00:30Z');
  // The week before was loaded: EU's matches still carry the old week, which has ended.
  let served = await serveList(page, list(() => true, () => old));
  await page.goto(wvw.url);
  await wvw.settle();
  await expect(counter(page)).toHaveText('NA 7h 59m · EU resetting');
  const calm = async () => {
    await wvw.settle();
    await expect(counter(page)).toHaveText(/EU resetting/);
    await expect(euStatus(page)).toContainText(resetWords);
    await expect(euStatus(page)).not.toContainText(/Couldn't load|unknown/);
    await expect(euButton(page), 'no Try again beside a note that is not an error').toBeHidden();
    await expect(banner(page)).not.toContainText('unknown');
  };
  // Phase 1: the whole game API answers 503.
  const down = await fail(page, wvw, /^https:\/\/api\.guildwars2\.com\/v2\/wvw\/matches/);
  await page.clock.fastForward(5 * MIN + 20 * 1000);
  await expect.poll(() => down.reads, { message: 'the refresh failing' }).toBeGreaterThan(0);
  await calm();
  down.off();
  // Phase 2: the list of ids answers, and only the reads of EU's matches 503.
  const all = await fail(page, wvw, /matches\?ids=all$/);
  const eu = await fail(page, wvw, /matches\?ids=2-/);
  await page.clock.fastForward(10 * 1000);
  await expect.poll(() => eu.reads, { message: 'the refresh reading EU' }).toBeGreaterThan(0);
  await calm();
  all.off(); eu.off(); served.off();
  // Phase 3: the answer has no EU matches in it.
  served = await serveList(page, list(() => false, () => old));
  await page.clock.fastForward(20 * 1000);
  await calm();
  await expect(page.locator('#standingsGridEU > .standing-match'), 'last week\'s tiers stay up').toHaveCount(wvw.tiers.EU);
  await expect(page.locator('#standingsGridEU'), "the line-up note").toContainText("Last week's line-up");
  // Phase 4: tier 1 on the new week, the rest still on the old.
  served.off();
  await serveList(page, list(() => true, m => (m.id === '2-1' ? newer : old)));
  await page.clock.fastForward(5 * MIN + 20 * 1000);
  await wvw.settle();
  await expect(counter(page)).toHaveText(/EU 6d 23h/);
  await expect(euStatus(page)).not.toContainText(/Couldn't load|unknown|Weekly reset/);
});

test('past the reset window the error is the usual one', async ({ page, wvw }) => {
  const { old, list } = await resetMinute(page, wvw, '2026-10-23T18:20:30Z');
  await serveList(page, list(() => false, () => old));
  await fail(page, wvw, /matches\?ids=all$/);
  await fail(page, wvw, /matches\?ids=2-/);
  await page.goto(wvw.url);
  await wvw.settle();
  await expect(counter(page)).toHaveText('NA 7h 39m · EU unknown');
  await expect(euStatus(page)).toContainText(/Couldn't load standings\. Trying again in/);
  await expect(page.locator('body')).not.toContainText(resetWords);
  await expect(euButton(page), 'the usual Try again button').toBeVisible();
});
