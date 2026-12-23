// An open map and our copy (/api/latest): the copy is read when the summary
// (/api/latest/summary, which the peek reads every 40 s) shows the
// map's match further along than the page holds, and then at once. With the
// visitor's whole group behind (copyBehindAll), each new body of the copy
// reaches the map within 22 s of being written (the peek at `at` + 11 s,
// PEEK_AFTER_MS, plus a STEP and a settle), a copy that answers late
// included, the copy read once per minute mark (the latency per mark is what is measured, so the watch steps
// by STEP); with the group in step (playing), the game's own answer is as far
// along as the summary and the copy is not read at all.
import { test, expect } from './support/fixtures.mjs';
import { fail } from './support/faults.mjs';
import { FOCUS, MIN, copyBehindAll, playing } from './support/scenarios.mjs';
import { jump } from './support/steps.mjs';
import { doubleMapReads, keptScore, logPaintedScores, mapsScriptIn, openMapMatchId, summaryReadAt } from './support/page.mjs';

test.use({ viewport: { width: 1280, height: 800 }, clock: 'playwright' });
const PLOT = ".info-popover .wvw-plot g[role='button']";
const COPY = /\/api\/latest$/;
const GAME = /^https:\/\/api\.guildwars2\.com\/v2\/wvw\/matches/;
const sum = m => ['red', 'blue', 'green'].reduce((n, c) => n + m.scores[c], 0);
// Under OWN_API_TIMEOUT_MS (js/config.js): a jump past it aborts a read still in flight.
const STEP = 3000;

// Returns the reader of the score the open map shows.
async function mapOpen(page, wvw) {
  await page.goto(wvw.url);
  await expect(page.locator('#standingsGridNA > .standing-match')).toHaveCount(wvw.tiers.NA);
  await wvw.settle();
  await expect.poll(() => mapsScriptIn(page), { message: 'maps.js in' }).toBe(true);
  const shownScore = await logPaintedScores(page);
  await page.locator('.tier-map-btn').first().click();
  await expect(page.locator(PLOT).first()).toBeAttached();
  await wvw.settle();
  expect(await openMapMatchId(page), 'the map open is the match that plays').toBe(FOCUS);
  return shownScore;
}

// `minutes` of the page's clock in STEP jumps, each let settle: the page time
// and the score the map shows after each, and the copy reads in the span.
async function watch(page, wvw, shownScore, minutes, step = () => page.clock.fastForward(STEP)) {
  const copies = [];
  page.on('request', r => { if (COPY.test(r.url())) copies.push(r.url()); });
  const samples = [];
  for (let i = 0; i < minutes * MIN / STEP; i++) {
    await step();
    await wvw.settle();
    const [shown, held] = [await shownScore(), await keptScore(page, FOCUS)];
    samples.push({ t: await wvw.now(), shown, held, copies: copies.length });
  }
  return { samples, copies };
}

// Map open, from the first summary read, 3 min watched in STEP jumps: each
// new body of the copy on the map within 22 s of its minute mark, and the
// copy reads. `refused`: every match read of the game's fails from the open map on;
// `within`: how soon after its minute mark a new body is on the map.
// `copyMs`: each read of the copy answers that late.
async function behindWatched(page, wvw, { refused = false, within = 22 * 1000, copyMs = 0 } = {}) {
  test.setTimeout(120 * 1000);   // four minutes of the page's clock, each STEP settled
  // From the open map on, the page's clock is paused and moves only here, one
  // move at a time: a STEP, or a late copy's wait. A running clock adds a busy
  // machine's slow answers to the page's time, and a peek that begins
  // over 5 s late skips its next mark (peekNext, js/standings.js).
  let moves = Promise.resolve(), paused = false;
  const move = how => { const run = moves.then(how); moves = run.catch(() => {}); return run; };
  const step = () => move(() => page.clock.fastForward(STEP));
  if (copyMs) {
    await page.route(COPY, async route => {
      if (paused) await move(() => page.clock.runFor(copyMs));
      else await new Promise(r => setTimeout(r, copyMs));
      return route.fallback();
    });
  }
  const shownScore = await mapOpen(page, wvw);
  await page.clock.pauseAt(await wvw.now() + STEP);
  paused = true;
  if (refused) await fail(page, wvw, GAME, 429);
  // Before the first summary the map's read behind the kept body asks the
  // copy by the rule without one (js/api.js, latestWanted), under a minute
  // before the first minute mark's: the watch starts after it.
  await expect.poll(async () => { await step(); await wvw.settle(); return summaryReadAt(page); },
    { message: 'the first summary read', timeout: 30 * 1000 }).toBeGreaterThan(0);
  const t0 = await wvw.now();
  const minutes = 3;
  const { samples, copies } = await watch(page, wvw, shownScore, minutes, step);
  const end = samples.at(-1).t;
  const copyAt = t => sum(wvw.timeline.body(FOCUS, t - wvw.recordedAt));
  const late = [];
  let marks = 0;
  // The timeline moves on whole minutes after the recording.
  const first = wvw.recordedAt + Math.ceil((t0 - wvw.recordedAt) / MIN) * MIN;
  for (let m = first; m <= end - 40 * 1000; m += MIN) {
    const v = copyAt(m);
    expect(v, `the copy rises at the minute mark ${(m - wvw.recordedAt) / MIN}`).toBeGreaterThan(copyAt(m - 1));
    marks++;
    const by = key => { const s = samples.find(x => x.t >= m && x[key] >= v); return s ? s.t - m : Infinity; };
    const held = by('held'), shown = by('shown');
    if (shown > within) late.push(`${(m - wvw.recordedAt) / MIN} min: held ${held / 1000} s, shown ${shown / 1000} s`);
  }
  expect(marks, 'minute marks watched').toBeGreaterThanOrEqual(minutes - 1);
  expect(late, `new bodies of the copy on the map later than ${within / 1000} s`).toEqual([]);
  // A read is due once per minute mark (the peek, aligned to the summary's
  // `at`), but fires at the end of the jump that passes its due time, and is
  // timed by the sample after it: two reads a minute apart are seen a STEP
  // closer for each, and a refused read (a sleep per jump) moves either by a
  // STEP more. The peek's marks are 20 s apart and its floor puts it two marks
  // on (40 s), so a read lands 11 s past a minute mark, or 1 s past it when the
  // peek at 51 s saw no newer `at` and its retry came 10 s later: 50 or 70 s
  // apart, 41 s once the sample slack is taken off, whatever the game answers;
  // a second read per mark would be under 40 s.
  const when = samples.filter((s, i) => s.copies > (i ? samples[i - 1].copies : 0)).map(s => s.t - t0);
  const close = when.filter((t, i) => i && t - when[i - 1] < MIN - 10 * 1000 - 3 * STEP);
  expect(close, `reads of /api/latest under 41 s apart (all at ${when.map(t => Math.round(t / 1000)).join(' ')} s into the watch)`).toEqual([]);
  expect(copies.length, 'reads of /api/latest, a new body of the copy each minute').toBeGreaterThanOrEqual(minutes - 1);
}

// Two reads of the open map start together (the peek's and the map's own poll
// can fall on the same moment): the first carries the copy and lands after the
// second, which has none to carry (the game answered with the body kept), and its
// body is drawn all the same, though the second painted first. The copy's answer is
// held until the second read's game answer has landed, then let go inside the first
// read's LATEST_WAIT_MS (js/api.js), so the first read brings it and paints it itself.
// (The copy landing past that wait, offerLate: tests/unit/page/api.test.mjs.)
async function twoReads(page, wvw) {
  test.setTimeout(90 * 1000);
  const shownScore = await mapOpen(page, wvw);
  await expect.poll(async () => { await page.clock.fastForward(STEP); await wvw.settle(); return summaryReadAt(page); },
    { message: 'the first summary read', timeout: 30 * 1000 }).toBeGreaterThan(0);
  const before = await shownScore();
  let release, asked;
  const gate = new Promise(r => { release = r; });
  const held = new Promise(r => { asked = r; });
  await page.route(COPY, async route => { asked(); await gate; return route.fallback(); });
  // The game's reads in flight: none left once the copy is held means the second read has landed.
  const game = new Set();
  page.on('request', r => { if (GAME.test(r.url())) game.add(r); });
  for (const end of ['requestfinished', 'requestfailed']) page.on(end, r => game.delete(r));
  await doubleMapReads(page);
  // On in STEPs to the peek that sees the map's match ahead; the settle that would wait on the held copy is cut short.
  let copyAsked = false;
  held.then(() => { copyAsked = true; });
  await expect.poll(async () => {
    if (!copyAsked) { await page.clock.fastForward(STEP); await Promise.race([wvw.settle().catch(() => {}), held]); }
    return copyAsked;
  }, { message: 'the copy asked by the first read', timeout: 60 * 1000 }).toBe(true);
  await expect.poll(() => game.size, { message: 'the second read\'s game answer landed' }).toBe(0);
  const reads = [];
  page.on('request', r => { if (GAME.test(r.url())) reads.push(r.url()); });
  release();
  await wvw.settle();
  expect(await keptScore(page, FOCUS), 'the copy kept').toBeGreaterThan(before);
  await expect.poll(() => shownScore(), { message: 'the copy on the map, painted by the first read', timeout: 5000 }).toBeGreaterThan(before);
  expect(reads, 'reads of the game after the copy landed: none, the first read painted it').toEqual([]);
}

test.describe("the visitor's whole group behind", () => {
  test.use({ timeline: copyBehindAll(10, 30) });

  const title = 'each new body of the copy is on the map within 22 s; once the summary is read, the copy reads are 41 s apart or more';
  test(title, async ({ page, wvw }) => { await behindWatched(page, wvw); });

  // Past LATEST_WAIT_MS (js/api.js) the map's read paints the game's body;
  // the copy, when it lands, makes the map read again (offerLate).
  test('a read of the open map that carries the new copy is painted though a second one, with the game\'s older body, painted first', async ({ page, wvw }) => {
    await twoReads(page, wvw);
  });

});

// The visitor's reads refused (their group down, their IP barred) while our
// readers go on: the copy stands in for the game's answer, on time or late.
test.describe("the visitor's match reads refused", () => {
  test.use({ timeline: playing() });

  // The map's read again, once the late copy lands (offerLate), first waits
  // out the game's refusals and their retries (js/api.js, fetchJson).
  test(`a copy that answers in 2 s: each new body of the copy is on the map within 45 s; the copy reads are 41 s apart or more`, async ({ page, wvw }) => {
    await behindWatched(page, wvw, { refused: true, within: 45 * 1000, copyMs: 2000 });
  });
});

test.describe("the visitor's group in step", () => {
  test.use({ timeline: playing() });

  test('the open map never reads the copy', async ({ page, wvw }) => {
    const shownScore = await mapOpen(page, wvw);
    const copies = [];
    page.on('request', r => { if (COPY.test(r.url())) copies.push(r.url()); });
    const before = await shownScore();
    // Four minutes in leaps of 20 s, the peek's marks: each peek and each map poll fires.
    await jump(page, wvw, 4 * MIN, { times: 12 });
    expect(await shownScore(), 'the map moved with the game').toBeGreaterThan(before);
    expect(copies, 'reads of /api/latest with the map open').toEqual([]);
  });
});
