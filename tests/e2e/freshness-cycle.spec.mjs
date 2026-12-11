// The five-minute refresh (js/standings.js, loadStandings): with our copy fresh and
// holding the weeks on show, it reads of the game only the matches whose own `at` is
// old, and the copy's summary when the one in hand is too old to say; with the copy
// old, or /api failing, it reads the game's list as ever.
import { test, expect } from './support/fixtures.mjs';
import { answer, fail } from './support/faults.mjs';
import { gw2 } from './support/gw2.mjs';
import { FOCUS, MIN, livePush, playingHalfMinutes, regionGone } from './support/scenarios.mjs';
import { jump, load, matchReads, search } from './support/steps.mjs';
import { boardBodies, loadNow, loadSettled, scoreOf, summaryReadAt, weekOf } from './support/page.mjs';

test.use({ viewport: { width: 1280, height: 800 }, clock: 'playwright', reducedMotion: 'reduce' });
test.describe.configure({ timeout: 120 * 1000 });

const LIST = /\/wvw\/matches\?ids=all$/;

// On, in leaps of the peek's retry, until the page reads the copy's summary by itself again; its Date header tells
// the page its clock's lead.
async function summaryReadAgain(page, wvw) {
  const was = await summaryReadAt(page);
  await expect.poll(async () => { await jump(page, wvw, 10 * 1000); return summaryReadAt(page); },
    { message: 'a read of the summary', timeout: 60 * 1000 }).not.toBe(was);
}
const SUMMARY = /\/api\/latest\/summary$/;
// The cycle runs every 5 min. A leap of 30 s, the peek's floor, settles the reads of each before the next; a retry
// 10 s after a peek (PEEK_RETRY_MS) may share its leap, which only these counts of the game's reads see, not judge.
const PEEK = 30 * 1000;

test.describe('fresh copy', () => {
  test.use({ timeline: playingHalfMinutes(14) });

  test('10 minutes of an idle tab read the summary, never the game\'s list', async ({ page, wvw }) => {
    await load(page, wvw);
    const asked = matchReads(page);
    let summaries = 0;
    page.on('request', r => { if (SUMMARY.test(r.url())) summaries++; });
    const before = await scoreOf(page, FOCUS);
    await jump(page, wvw, 10 * MIN, { times: 10 * MIN / PEEK });
    expect(asked.filter(u => LIST.test(u)), 'reads of ids=all after the first load').toEqual([]);
    expect(summaries, 'summary reads').toBeGreaterThan(0);
    expect(await scoreOf(page, FOCUS), 'the board follows the copy').toBeGreaterThan(before);
  });

  test('with /api down the cycle reads the game', async ({ page, wvw }) => {
    await load(page, wvw);
    const asked = matchReads(page);
    await fail(page, wvw, /\/api\/latest/);
    await jump(page, wvw, 6 * MIN, { times: 6 * MIN / PEEK });
    expect(asked.filter(u => LIST.test(u)).length, 'reads of ids=all in 6 minutes').toBeGreaterThanOrEqual(1);
  });
});

// Only the focus match plays in the factory, so the copy's `at` of the other eight is old
// while the focus's is new: the cycle draws from the copy and asks the game for those eight, once.
const OTHERS = /\/wvw\/matches\?ids=(?!all$)/;
const idsOf = u => decodeURIComponent(new URL(u).searchParams.get('ids')).split(',');

test.describe('one match standing still in the copy', () => {
  test.use({ timeline: playingHalfMinutes(14) });

  test('the cycle asks the game for the stalled matches only, in one read', async ({ page, wvw }) => {
    await load(page, wvw);
    const asked = matchReads(page);
    const all = (await boardBodies(page)).map(m => m.id).sort();
    const before = await scoreOf(page, FOCUS);
    await jump(page, wvw, 6 * MIN, { times: 6 * MIN / PEEK });
    const reads = asked.filter(u => OTHERS.test(u));
    expect(reads.length, 'reads by id in 6 minutes').toBe(1);
    expect(idsOf(reads[0]).sort(), 'the stalled matches').toEqual(all.filter(id => id !== FOCUS));
    expect(asked.filter(u => LIST.test(u)), 'reads of ids=all').toEqual([]);
    expect(await scoreOf(page, FOCUS), 'the board follows the copy').toBeGreaterThan(before);
  });

  test('that read failing is silence: the copy draws the board', async ({ page, wvw }) => {
    await load(page, wvw);
    const down = await fail(page, wvw, OTHERS);
    const asked = matchReads(page);
    const before = await scoreOf(page, FOCUS);
    await jump(page, wvw, 6 * MIN, { times: 6 * MIN / PEEK });
    expect(down.reads, 'reads that failed').toBeGreaterThanOrEqual(1);
    expect(await scoreOf(page, FOCUS), 'the board follows the copy').toBeGreaterThan(before);
    expect(asked.filter(u => LIST.test(u)), 'reads of ids=all (a failed load would retry with one)').toEqual([]);
    await expect(page.locator('.standings-alert .retry-btn'), 'no failure message').toHaveCount(0);
  });

  test('a stalled match that moves in the game reaches the board, without the list', async ({ page, wvw }) => {
    await load(page, wvw);
    const bodies = await boardBodies(page);
    const moved = bodies.find(m => m.id !== FOCUS).id;
    await answer(page, OTHERS, url => idsOf(url).map(id => {
      const m = structuredClone(bodies.find(b => b.id === id));
      if (id === moved) {
        for (const k of Object.keys(m.scores)) m.scores[k] += 5000;
        for (const k of Object.keys(m.kills)) m.kills[k] += 5000;
      }
      return m;
    }), { contentType: 'application/json' });
    const asked = matchReads(page);
    const before = await scoreOf(page, moved);
    await jump(page, wvw, 6 * MIN, { times: 6 * MIN / PEEK });
    expect(await scoreOf(page, moved), 'the game\'s newer body of the stalled match').toBeGreaterThan(before);
    expect(asked.filter(u => LIST.test(u)), 'reads of ids=all').toEqual([]);
  });
});

// A tier that failed to load: the cycle reads the game, whatever the copy says.
test.describe('a tier that failed', () => {
  test.use({ timeline: playingHalfMinutes(14) });

  test('the cycle reads the game though the copy is fresh', async ({ page, wvw }) => {
    await load(page, wvw);
    const asked = matchReads(page);
    await loadNow(page);
    await loadSettled(page);
    await wvw.settle();
    expect(asked.filter(u => LIST.test(u)), 'reads of ids=all with every tier loaded').toEqual([]);
    // The NA failure comes through both reads: ids=all refused, then the read by region for NA (404, not retried).
    const naDown = await fail(page, wvw, /\/wvw\/matches\?ids=(all$|1-)/, 404);
    await loadNow(page, 'manual');
    await loadSettled(page);
    await wvw.settle();
    expect(naDown.reads, 'the NA read refused').toBeGreaterThanOrEqual(1);
    await expect(page.locator('.standings-alert .retry-btn'), 'NA marked as failed').not.toHaveCount(0);
    const before = asked.filter(u => LIST.test(u)).length;
    await loadNow(page);
    await loadSettled(page);
    await wvw.settle();
    expect(asked.filter(u => LIST.test(u)).length - before, 'reads of ids=all with a tier failed').toBeGreaterThanOrEqual(1);
  });
});

// With the push live, each message names only the matches that moved: the summary
// the page holds joins them, so the weeks on show stay known and the cycle needs no read.
test.describe('the push live, the summary not answering', () => {
  test.use({ timeline: playingHalfMinutes(14), origin: 'https://wvwrelink.com' });

  test('10 minutes of an idle tab, each push naming one match, never read the game\'s list', async ({ page, wvw }) => {
    const push = await livePush(page, wvw);
    await load(page, wvw);
    await expect.poll(() => push.open, 'the socket is open').toBe(1);
    await fail(page, wvw, SUMMARY);
    const asked = matchReads(page);
    for (let i = 0; i < 10 * MIN / PEEK; i++) {
      await jump(page, wvw, PEEK);
      const told = await wvw.told();
      await push.tell({ ...told, matches: told.matches.filter(m => m.id === FOCUS) });
    }
    await wvw.settle();
    expect(asked.filter(u => LIST.test(u)), 'reads of ids=all after the first load').toEqual([]);
  });
});

// The servers' clock says the NA reset was 30 s ago and the game's week has turned, while the copy still
// holds the old week with a word 35 s old: the cycle reads the game, not the copy, and the list shows the new
// week. The visitor's clock is 10 min slow so that a guard read on it does not see the reset (ahead, it would
// fall in the arrival window and not fail).
test.describe('the week turned, the copy held', () => {
  test.use({ timeline: gw2.match(FOCUS).resetOnTime().advance(110).pageOpens().advance(474.5, { every: 0.5 }).latestHeld(true).newWeek().advance(2, { every: 0.5 }) });

  test('the cycle reads the game and the list shows the new week', async ({ page, wvw }) => {
    await load(page, wvw);
    const was = (await weekOf(page, FOCUS)).list;
    const turn = wvw.recordedAt + wvw.timeline.end - 2 * MIN;
    const now = turn + 30 * 1000;
    expect(wvw.timeline.body(FOCUS, now - wvw.recordedAt).start_time, 'the game has the new week').not.toBe(was);
    await wvw.skew(now - await wvw.now());
    await wvw.ahead(-10 * MIN);
    await summaryReadAgain(page, wvw);
    const asked = matchReads(page);
    await loadNow(page);
    await loadSettled(page);
    await wvw.settle();
    expect(asked.filter(u => LIST.test(u)).length, 'reads of ids=all').toBeGreaterThanOrEqual(1);
    expect((await weekOf(page, FOCUS)).list, 'the week on show').not.toBe(was);
  });
});

// A relink settling: the game's list leaves EU out for a while, then gives it back. The cycle that finds it
// missing says so and drops its matches; the first one after the game gives it back draws it again, though our copy is fresh.
test.describe('a region gone from the game\'s list', () => {
  test.use({ timeline: regionGone(3, 9, 25) });

  test('the cycle after the game gives EU back reads the game and draws it', async ({ page, wvw }) => {
    await load(page, wvw);
    const asked = matchReads(page);
    const listReads = () => asked.filter(u => LIST.test(u)).length;
    const euStatus = page.locator('#standingsStatusEU');
    const euRows = page.locator('#standingsGridEU .standing-side');
    await jump(page, wvw, 5 * MIN);
    await jump(page, wvw, 5 * MIN);
    expect(listReads(), 'reads of ids=all while EU is out: one per cycle').toBeGreaterThanOrEqual(2);
    await expect(euStatus, 'EU said missing while the list lacks it').toHaveText("Couldn't load EU standings.");
    await expect(euRows).toHaveCount(0);
    await expect(page.locator('#standingsStatusNA'), 'NA drawn on').toContainText('Synced');
    const before = listReads();
    await jump(page, wvw, 5 * MIN);
    expect(listReads() - before, 'reads of ids=all by the cycle that brings EU back').toBeGreaterThanOrEqual(1);
    await expect(euStatus, 'EU back at the next cycle').toContainText('Synced');
    await expect(page.locator('#standingsGridEU > .standing-match')).toHaveCount(wvw.tiers.EU);
  });
});

// A search made while the list lacks EU puts the one match of the guild's tier in the cache, which is not EU in hand.
test.describe('a search while a region is gone from the game\'s list', () => {
  test.use({ timeline: regionGone(3, 9, 28) });

  test('the cycle after the game gives EU back draws all its tiers, not only the searched one', async ({ page, wvw }) => {
    await load(page, wvw);
    await jump(page, wvw, 5 * MIN);
    await jump(page, wvw, 5 * MIN);
    await jump(page, wvw, 3 * MIN);
    await search(page, 'Gift Of Envoy');
    await jump(page, wvw, 5 * MIN);
    await jump(page, wvw, 5 * MIN);
    await jump(page, wvw, 2 * MIN);
    await expect(page.locator('#standingsStatusEU')).toContainText('Synced');
    await expect(page.locator('#standingsGridEU > .standing-match')).toHaveCount(wvw.tiers.EU);
    await expect(page.locator('#standingsGridEU .standings-waiting'), 'no tier waiting on the game').toHaveCount(0);
  });
});
