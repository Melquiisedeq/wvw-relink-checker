// The push (js/api.js, wvwrelink.com/api/ws): with the tab visible on the site's
// own address, a socket tells the page of each newer copy, and the page reads that
// version, /api/latest?v=<at>.<tag>, after a random wait of 1 to 4 s, and
// draws it. While it is live the peek keeps the idle pace; dropped, refused or
// silent, the peek takes back its own until the socket is back. A hidden tab holds
// no socket and a page anywhere else opens none. The waits between tries, the rest,
// the pong and which messages are the Worker's are push.test.mjs's (tests/unit/page).
import { test, expect } from './support/fixtures.mjs';
import { FOCUS, MIN, connectionDrops, hidden, livePush, plainReset, playing, playingHalfMinutes, pushWeekTurn, visible } from './support/scenarios.mjs';
import { versionName } from './support/gw2.mjs';
import { firstTier, jump, load, openMap, play } from './support/steps.mjs';
import { loadNow, loadSettled, newestVersionKnown, pushHeardAt, pushIsLive, scoreOf, weekOf } from './support/page.mjs';

const SITE = 'https://wvwrelink.com';
const SUMMARY = /\/api\/latest\/summary$/;
const VERSION = /\/api\/latest\?v=(\d+)\.[0-9a-f]{32}$/;
const COPY = /\/api\/latest$/;
// js/api.js: PUSH_DATA_WAIT_MS and PUSH_SPREAD_MS, the latest a push read can come after the push.
const READ_BY = 4 * 1000;
// Math.random() at its middle: every wait the page draws is half its ceiling.
const HALF = 'Math.random = () => 0.5;';
// A push read's wait with it, 1 s and half of 3 s, and a little more.
const WAITED = 2600;
// Past the paint's wait for the first read (LATEST_WAIT_MS), and with WAITED under the 4 s that read is given.
const PAINTED = 1300;

// Reduced motion: the ember field stands still, so the minutes of clock below run fast.
test.use({ viewport: { width: 1280, height: 800 }, timeline: playing(), clock: 'playwright', origin: SITE, reducedMotion: 'reduce' });
test.describe.configure({ timeout: 120 * 1000 });

function reads(page) {
  const n = { summary: 0, copy: 0, versions: [] };
  page.on('request', r => {
    const u = r.url();
    if (SUMMARY.test(u)) n.summary++;
    else if (COPY.test(u)) n.copy++;
    else if (VERSION.test(u)) n.versions.push(Number(VERSION.exec(u)[1]));
  });
  return n;
}

// On to 10 s past one of the world's next writes, the version pushed and read:
// the push live (again). A fixed place in the minute: a jump that lands just
// before a write sees that write while its read waits, and the read asks for a
// version no longer the newest (the Worker's 404).
async function relive(page, wvw, push, { early = false } = {}) {
  // On to a version this page holds neither by a push nor by another read.
  const known = await newestVersionKnown(page);
  const newestOf = msg => Math.max(...msg.matches.map(m => m.at));
  let at = 0;
  for (let i = 0; i < 3 && at <= known; i++) {
    const now = await wvw.now();
    const grid = newestOf(await wvw.told()) * 1000 + 10 * 1000;
    await page.clock.setSystemTime(grid + Math.max(1, Math.ceil((now + 1 - grid) / MIN)) * MIN);
    at = newestOf(await wvw.told());
  }
  expect(at, `no newer version than ${known} after 3 jumps`).toBeGreaterThan(known);
  await push.sync();
  // The message on the page before the clock runs its wait.
  await expect.poll(() => pushHeardAt(page), 'the version heard').toBe(at);
  // `early`: the read waits 2.5 s (HALF), so the push is not live within a second of the version heard.
  for (let t = 0; early && t < 1000; t += 250) {
    expect(await pushIsLive(page), `live ${t} ms after the version heard, on the connection's own message`).toBe(false);
    await page.clock.runFor(250);
  }
  await page.clock.runFor(early ? WAITED - 1000 : WAITED);
  await expect.poll(() => pushIsLive(page), 'the push is live').toBe(true);
}

// The page loaded with its socket open, and live: a minute on, a version pushed and read.
async function live(page, wvw) {
  await page.addInitScript(HALF);
  const push = await livePush(page, wvw);
  // A greeting's read waits on the running clock, and once landed the push is live before relive
  // can see it is not: relive's message is the first connection's first; the next ones are greeted.
  push.greet = false;
  await load(page, wvw);
  await expect.poll(() => push.open, 'the socket is open').toBe(1);
  push.greet = true;
  await relive(page, wvw, push, { early: true });
  return push;
}

// The page opened with the clock held and its first read of /api/latest unanswered: `route` is that read.
async function firstReadOut(page, wvw) {
  await page.addInitScript(HALF);
  const push = await livePush(page, wvw);
  push.greet = false;
  await page.clock.pauseAt(wvw.opensAt + 1000);
  const asked = new Promise(done => page.route(COPY, done, { times: 1 }));
  const n = reads(page);
  await page.goto(wvw.url);
  const route = await asked;
  await expect.poll(() => push.open, 'the socket is open').toBe(1);
  return { push, n, route };
}

// The message on the page, and its wait (2.5 s, HALF) run out with the first read still unanswered.
async function namedMeanwhile(page, wvw, push) {
  const told = await wvw.told();
  const at = Math.max(...told.matches.map(m => m.at));
  await push.tell(told);
  await expect.poll(() => pushHeardAt(page), 'the version heard').toBe(at);
  await page.clock.runFor(WAITED);
  return at;
}

test('a first read that ends after the paint, at the version pushed, is on the list without a second read', async ({ page, wvw }) => {
  const { push, n, route } = await firstReadOut(page, wvw);
  await page.clock.runFor(PAINTED);
  await expect(page.locator('#standingsGridNA > .standing-match')).toHaveCount(wvw.tiers.NA);
  const drawn = await scoreOf(page, FOCUS);
  // The game's bodies on show are the opening's; the read is answered two minutes on.
  await page.clock.setSystemTime(await wvw.now() + 2 * MIN);
  await namedMeanwhile(page, wvw, push);
  await route.fallback();
  await expect.poll(() => scoreOf(page, FOCUS), 'the new score').toBeGreaterThan(drawn);
  await wvw.settle();
  expect(n.versions, 'versions read').toEqual([]);
  expect(n.copy, 'reads of /api/latest').toBe(1);
});

test('a push newer than what the first read brings is read after it, and on the list', async ({ page, wvw }) => {
  const { push, n, route } = await firstReadOut(page, wvw);
  await expect(page.locator('#standingsGridNA > .standing-match')).toHaveCount(0);
  await page.clock.runFor(PAINTED);
  await expect(page.locator('#standingsGridNA > .standing-match')).toHaveCount(wvw.tiers.NA);
  const drawn = await scoreOf(page, FOCUS);
  const opened = await wvw.now();
  await page.clock.setSystemTime(opened + 2 * MIN);
  const at = await namedMeanwhile(page, wvw, push);
  expect(n.versions, 'versions read with the first read out').toEqual([]);
  // The first read is answered as of the opening, the version's read as of its own minute.
  await page.clock.setSystemTime(opened);
  await page.route(VERSION, async r => {
    await page.clock.setSystemTime(opened + 2 * MIN);
    await r.fallback();
  });
  await route.fallback();
  await expect.poll(() => n.versions, 'the version read').toEqual([at]);
  await expect.poll(() => scoreOf(page, FOCUS), 'the new score').toBeGreaterThan(drawn);
  expect(n.copy, 'reads of /api/latest by no version').toBe(1);
});

test('a push is read by its version and on the list within 5 s of the message', async ({ page, wvw }) => {
  const push = await live(page, wvw);
  // The first peek, armed before the push was live, out of the way.
  await play(page, 31 * 1000);
  await wvw.settle();
  const n = reads(page);
  const drawn = await scoreOf(page, FOCUS);
  // Two minutes of play, told as two ingests: only the newer version is read.
  await page.clock.setSystemTime(await wvw.now() + MIN);
  await push.tell();
  await page.clock.setSystemTime(await wvw.now() + MIN);
  const told = await wvw.told();
  const newest = Math.max(...told.matches.map(m => m.at));
  const want = told.matches.find(m => m.id === FOCUS).score;
  expect(want, 'the world moved on').toBeGreaterThan(drawn);
  await push.tell(told);
  // From the message: the wait (2.5 s here), then the read and the paint, held to 1 s.
  await page.clock.runFor(WAITED);
  await expect.poll(() => n.versions, 'the version is read once its wait is up').toEqual([newest]);
  await expect.poll(() => scoreOf(page, FOCUS), { message: 'the pushed number on the list', timeout: 1000 }).toBe(want);
  expect(n.summary, 'summary reads after the push').toBe(0);
  expect(n.copy, 'reads of /api/latest by no version after the push').toBe(0);
  expect(push.misuse, 'messages from the page but ping').toBe(0);
});

test('a version whose matches come behind its message is on the list with nothing read; one whose binary is lost is read', async ({ page, wvw }) => {
  const push = await live(page, wvw);
  await play(page, 31 * 1000);
  await wvw.settle();
  const n = reads(page);
  for (const [data, read] of [[true, 0], [false, 1]]) {
    push.data = data;
    const drawn = await scoreOf(page, FOCUS);
    await page.clock.setSystemTime(await wvw.now() + MIN);
    const want = (await wvw.told()).matches.find(m => m.id === FOCUS).score;
    expect(want, 'the world moved on').toBeGreaterThan(drawn);
    await push.tell();
    if (data) await expect.poll(() => scoreOf(page, FOCUS), 'the pushed number, the clock held').toBe(want);
    await play(page, READ_BY);
    await expect.poll(() => n.versions.length, `versions read, the binary ${data ? 'come' : 'lost'}`).toBe(read);
    await expect.poll(() => scoreOf(page, FOCUS), 'the pushed number').toBe(want);
  }
  expect(n.copy, 'reads of /api/latest by no version').toBe(0);
});

test('an open map whose match a push read moved reads it at once', async ({ page, wvw }) => {
  const push = await live(page, wvw);
  await play(page, 31 * 1000);
  const { button, id, url } = await firstTier(page);
  expect(id, 'the first tier is the match that plays').toBe(FOCUS);
  await openMap(page, wvw, button);
  const n = reads(page);
  let pulls = 0;
  page.on('request', r => { if (r.url() === url && n.versions.length) pulls++; });
  await page.clock.setSystemTime(await wvw.now() + 2 * MIN);
  await push.tell();
  for (let t = 0; t < READ_BY && !n.versions.length; t += 3000) await play(page, 3000);
  expect(n.versions, 'the version read').toHaveLength(1);
  // The clock held from here: the map's own poll cannot come.
  await expect.poll(() => pulls, 'map reads after the push read').toBe(1);
});

test.describe('a block ending under the open skirmish score', () => {
  test.use({ timeline: playing(340) });
  test('both sides move on to it with the push\'s read alone, Total on the same chart', async ({ page, wvw, context }) => {
    const push = await live(page, wvw);
    await play(page, 31 * 1000);
    await page.locator(`.standing-match[data-match-id="${FOCUS}"] .side-red`)
      .getByRole('button', { name: /^Show skirmish score trend for / }).click();
    const pop = page.locator('.info-popover');
    // The next block ends and its push comes: what the page read for it.
    const blockEnds = async () => {
      await wvw.settle();
      const n = reads(page);
      await page.clock.setSystemTime(await wvw.now() + 110 * MIN);
      await push.tell();
      await page.clock.runFor(WAITED);
      return () => [n.summary, n.copy, n.versions.length];
    };
    const PUSH_ALONE = [0, 0, 1];   // the summary, our copy, the version pushed

    const chart = pop.getByRole('slider', { name: 'Block to read' });
    const finished = Number(await chart.getAttribute('aria-valuemax'));
    const kept = await chart.elementHandle();
    await chart.focus();
    await chart.press('Home');
    const forTotal = await blockEnds();
    await expect(chart).toHaveAttribute('aria-valuemax', `${finished + 1}`);
    expect(forTotal(), 'read under Total').toEqual(PUSH_ALONE);
    await expect(chart).toBeFocused();
    await expect(chart).toHaveAttribute('aria-valuenow', '1');
    expect(await kept.evaluate((el) => el.isConnected), 'the same chart').toBe(true);
    // A finger down on the line's dot when a minute passes keeps its drag, past the chart's edge too.
    const box = await chart.boundingBox();
    const dot = await chart.locator('.activity-dot').first().boundingBox();
    const cdp = await context.newCDPSession(page);
    const touch = (type, x) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x, y: dot.y + dot.height / 2 }] });
    await touch('touchStart', dot.x + dot.width / 2);
    await expect(chart).toHaveAttribute('aria-valuenow', `${finished + 1}`);
    const left = pop.locator('.trend-live-left');
    const said = await left.textContent();
    await page.clock.runFor(MIN);
    await expect(left).not.toHaveText(said);
    await touch('touchMove', box.x - 10);
    await expect(chart).toHaveAttribute('aria-valuenow', '1');
    await touch('touchEnd');

    await pop.getByRole('tab', { name: 'By map' }).click();
    const when = pop.locator('.bymap-when');
    await expect(when).toContainText(/^Block \d+ /);
    const block = Number(/\d+/.exec(await when.textContent())[0]);
    const forByMap = await blockEnds();
    await expect(when).toContainText(new RegExp(`^Block ${block + 1} `));
    expect(forByMap(), 'read under By map').toEqual(PUSH_ALONE);

    await page.keyboard.press('Escape');
    await page.locator(`.standing-match[data-match-id="${FOCUS}"] .side-red`)
      .getByRole('button', { name: /^Show K\/D by map for / }).click();
    const figures = pop.locator('.pop-figure-value').first();
    const before = await figures.textContent();
    const close = pop.getByRole('button', { name: 'Close' });
    await close.focus();
    await blockEnds();
    await expect(figures).not.toHaveText(before);
    await expect(close).toBeFocused();
  });
});

test('with the socket live the peek reads one summary in two minutes; dropped, the next comes at its own 30 s', async ({ page, wvw }) => {
  const push = await live(page, wvw);
  const n = reads(page);
  await play(page, 4 * MIN, { using: true, push });
  const withSocket = n.summary;
  expect(withSocket, 'summary reads in 4 min, the socket live').toBeLessThanOrEqual(3);
  expect(push.pings, 'pings in 4 min (one each 45 s)').toBeGreaterThanOrEqual(5);
  // Dropped just after a peek: the next comes at the peek's own floor, not the idle pace.
  for (let i = 0; i < 60 && n.summary === withSocket; i++) await play(page, 3000, { using: true, push });
  const peeked = n.summary;
  push.refuse = true;
  await connectionDrops(push);
  // The page has seen the close before the clock runs: a late close would leave the peek too little of the 31 s.
  await expect.poll(() => pushIsLive(page), 'the drop reached the page').toBe(false);
  // No input meanwhile: only the drop itself can bring the peek forward.
  await play(page, 31 * 1000);
  // The clock holds here: a read the 31 s brought is only waiting for its request to reach the counter.
  await expect.poll(() => n.summary - peeked, 'summary reads in the 31 s after the drop').toBeGreaterThanOrEqual(1);
});

test('a version that is not there gives the peek back its pace until the next push', async ({ page, wvw }) => {
  const push = await live(page, wvw);
  await play(page, 31 * 1000);
  await wvw.settle();
  const n = reads(page);
  const told = await wvw.told();
  // One second past the timeline's newest: the Worker's 404, no copy.
  wvw.allowLog(VERSION);
  const ahead = told.matches.map(m => (m.id === FOCUS ? { ...m, at: m.at + 1 } : m));
  await push.tell({ matches: ahead, version: versionName(Math.max(...ahead.map(m => m.at))) });
  await play(page, READ_BY);
  await expect.poll(() => n.versions, 'the version asked').toHaveLength(1);
  expect(await pushIsLive(page), 'live after a failed read').toBe(false);
  // The peek's own 30 s from the last one, not the 2 min of a live push.
  await play(page, 70 * 1000, { using: true });
  expect(n.summary, 'summary reads in the 70 s after').toBeGreaterThanOrEqual(2);
});

// The tries and the rest are push.test.mjs's: here, the browser's 'online' event ends the rest.
test('a socket lost with the network rests after its tries, and is tried at once when the network is back', async ({ page, wvw }) => {
  const push = await live(page, wvw);
  const before = push.opened;
  push.refuse = 1011;
  await connectionDrops(push);
  // Five tries in the first half minute, the last over a minute old: 'online' is not held back by it.
  await play(page, 100 * 1000);
  expect(push.opened - before, 'tries in 100 s').toBe(5);
  push.refuse = false;
  await page.evaluate(() => window.dispatchEvent(new Event('online')));
  await expect.poll(() => push.open, 'open again when the network is back').toBe(1);
  expect(push.opened - before, 'tries in all').toBe(6);
});

test('a socket that stops answering is closed after the wait for its pong, and opened again', async ({ page, wvw }) => {
  const push = await live(page, wvw);
  await connectionDrops(push, { silent: true });
  // The ping 45 s after the opening, its pong waited 10 s, the try again after 0.5 s.
  await play(page, 57 * 1000);
  await expect.poll(() => push.opened, 'opened again').toBe(2);
  await expect.poll(() => push.open, 'the new socket open').toBe(1);
});

test('a hidden tab closes its socket and opens none; shown, it opens one at once', async ({ page, wvw }) => {
  const push = await live(page, wvw);
  await hidden(page, wvw, 0);
  await expect.poll(() => push.open, 'closed when hidden').toBe(0);
  await play(page, 5 * MIN);
  expect(push.opened, 'opened while hidden').toBe(1);
  await visible(page);
  await expect.poll(() => push.open, 'open again when shown').toBe(1);
  expect(push.opened).toBe(2);
});

// The Worker's ceilings (4013 here; 1013 alike, push.test.mjs): the rest itself is push.test.mjs's.
test('a socket refused: the peek at its 30 s, and showing the tab tries again, not at each show', async ({ page, wvw }) => {
  const push = await live(page, wvw);
  const n = reads(page);
  const before = push.opened;
  push.refuse = 4013;
  await connectionDrops(push);
  await play(page, 2 * MIN, { using: true });
  expect(push.opened - before, 'connections in 2 min, refused').toBe(1);
  expect(n.summary, 'summary reads in 2 min, refused').toBeGreaterThanOrEqual(3);
  // Shown two minutes after its last try: at once, and refused again.
  await hidden(page, wvw, 0);
  await visible(page);
  await expect.poll(() => push.opened, 'the try when shown').toBe(before + 2);
  const rested = push.opened;
  for (let i = 0; i < 5; i++) {
    await hidden(page, wvw, 0);
    await visible(page);
    await page.evaluate(() => window.dispatchEvent(new Event('online')));
    await page.clock.runFor(1000);
  }
  expect(push.opened, 'tries on five shows and five networks back in 5 s').toBe(rested);
  // A minute from the last try: one.
  await play(page, 57 * 1000);
  expect(push.opened, 'tries a minute after the last').toBe(rested + 1);
  push.refuse = false;
  await hidden(page, wvw, 2 * MIN);
  await visible(page);
  await expect.poll(() => push.open, 'back when shown').toBe(1);
});

test.describe('a game that moves each 30 s', () => {
  test.use({ timeline: playingHalfMinutes() });

  test('a socket that answers and tells nothing more: the peek sees the version missed and takes back its pace', async ({ page, wvw }) => {
    const push = await live(page, wvw);
    const n = reads(page);
    await connectionDrops(push, { quiet: true });
    // Each version the peek sees is under 30 s old; the next peek (2 min at most)
    // sees one over 30 s past the last the push named.
    await play(page, 3 * MIN, { using: true, push });
    expect(await pushIsLive(page), 'live with versions missed').toBe(false);
    const before = n.summary;
    await play(page, 2 * MIN, { using: true, push });
    expect(n.summary - before, 'summary reads in 2 min after').toBeGreaterThanOrEqual(3);
    expect(push.open, 'the socket stays open').toBe(1);
  });
});

test('a tab hidden before its push read is due reads that version when it comes back', async ({ page, wvw }) => {
  const push = await live(page, wvw);
  const n = reads(page);
  await page.clock.setSystemTime(await wvw.now() + MIN);
  const told = await wvw.told();
  await push.tell(told);
  await page.clock.runFor(500);
  await hidden(page, wvw, 0);
  await expect.poll(() => push.open, 'closed when hidden').toBe(0);
  // Back in the same minute: the new socket's first message names the same version.
  await page.route(/\/api\/latest$/, route => route.fulfill({ status: 503, body: 'down' }));
  wvw.allowLog(/\/api\/latest$/);
  await visible(page);
  await expect.poll(() => push.open, 'open again').toBe(1);
  await page.clock.runFor(WAITED);
  await expect.poll(() => n.versions, 'the version read after the return').toEqual([Math.max(...told.matches.map(x => x.at))]);
});

test.describe('anywhere but wvwrelink.com', () => {
  test.use({ origin: null });

  test('the page opens no socket and peeks as it does without one', async ({ page, wvw }) => {
    const push = await livePush(page, wvw);
    const n = reads(page);
    await load(page, wvw);
    await jump(page, wvw, 2 * MIN, { times: 12 });
    expect(push.opened, 'sockets opened').toBe(0);
    expect(n.summary, 'summary reads in 2 min').toBeGreaterThanOrEqual(3);
  });
});

// The week turns with the push live, the older group serving the week that ended in every
// second minute.
test.describe('the week turns with the push live', () => {
  test.use({ timeline: pushWeekTurn(10, 8) });

  test('the list and the map stay on the new week through each push and peek', async ({ page, wvw }) => {
    await plainReset(page);
    const push = await live(page, wvw);
    await wvw.settle();
    const oldStart = (await weekOf(page, FOCUS)).list;
    // The week's first minutes: only the focus plays here, so the copy's other tiers keep the `at` of
    // the week's start, and inside the reset window the page takes the copy's week only within LATEST_SUMMARY_FRESH_MS of it.
    let turn = Math.ceil((wvw.recordedAt + wvw.timeline.end - 8 * MIN) / MIN) * MIN;
    if (Math.floor((turn - wvw.recordedAt) / MIN) % 2) turn += MIN;   // an even minute: the newest body
    const start = wvw.timeline.body(FOCUS, turn - wvw.recordedAt + 5000).start_time;
    expect(start, 'the week turned').not.toBe(oldStart);
    await page.clock.setSystemTime(turn + 5000);
    await wvw.settle();
    const weeks = async () => ({ ...await weekOf(page, FOCUS),
      grid: await page.locator('#standingsGridNA .standing-match').count() });
    let drawn = false;
    for (let i = 0; i < 12; i++) {
      await page.evaluate(() => window.dispatchEvent(new Event('scroll')));
      await push.sync();
      await play(page, WAITED);
      await wvw.settle();
      await jump(page, wvw, 30 * 1000 - WAITED);
      const seen = await weeks();
      expect(seen.map, `what the map pull kept, ${i * 30} s on`).toBe(start);
      // The list may still hold the week that ended until its five-minute read; once it holds the new one it keeps it.
      if (drawn) expect(seen.list, `the list's week, ${i * 30} s on`).toBe(start);
      drawn ||= seen.list === start;
      expect(seen.grid, 'the tiers drawn').toBe(wvw.tiers.NA);
    }
    expect(drawn, 'the new week reached the list').toBe(true);
    // In an odd minute the older group answers with the week that ended: a game read of the list and
    // a map pull are both served that body, and the page refuses it.
    const old = [];
    page.on('response', async r => {
      if (!r.url().startsWith('https://api.guildwars2.com/v2/wvw/matches?')) return;
      const body = await r.json().catch(() => null);
      for (const m of [].concat(body ?? [])) if (m?.id === FOCUS && m.start_time === oldStart) old.push(r.url());
    });
    let odd = await wvw.now() + 5000;
    while (Math.floor((odd - wvw.recordedAt) / MIN) % 2 === 0) odd += MIN;
    await page.clock.setSystemTime(Math.floor((odd - wvw.recordedAt) / MIN) * MIN + wvw.recordedAt + 5000);
    await loadNow(page);
    await loadSettled(page);
    await wvw.settle();
    const { button } = await firstTier(page);
    await openMap(page, wvw, button);
    expect(old.length, 'bodies of the week that ended served').toBeGreaterThanOrEqual(2);
    const seen = await weeks();
    expect(seen.list, 'the list after the older body').toBe(start);
    expect(seen.map, 'what the map pull kept').toBe(start);
  });
});
