// Named states of the world and of the tab, for the time tests. The timelines
// (support/gw2.mjs) go to the `wvw` fixture with test.use({ timeline }); the
// tab's moves take the page.
//
//   test.use({ timeline: frozen(40), clock: 'playwright' });
//   ... await hidden(page, wvw, 2 * HOUR); await visible(page);
import { gw2 } from './gw2.mjs';
import { recording } from './recordings.mjs';
import { answer, fail } from './faults.mjs';
import { recordedJson } from './steps.mjs';
import { killLines, othersRisingNow } from './page.mjs';

export const MIN = 60 * 1000;
export const HOUR = 60 * MIN;
// The match that plays: NA tier 1, whose recorded week runs ~9 h 40 min past
// the recording (EU's ends 1 h 43 min after it).
export const FOCUS = '1-1';

// Twelve minutes of a fight on EBG (30 kills a minute) before the page opens,
// so the kill window has a base and the swords can show on the first read.
export const opened = (id = FOCUS) => gw2.match(id).advance(12).pageOpens();

// One objective of the focus match taken `ago` minutes before the page opens, every other take in the region
// older than 40 min: the Busiest map's window, with no count of our copy's.
export const oneTakeAgo = (ago = 29, id = FOCUS) => gw2.match(id).advance(40).advance(1, { flips: 1 }).advance(ago).pageOpens();

// `min` minutes of play, the API answering as it goes.
export const playing = (min = 40, id) => opened(id).advance(min);

// The same, the three borderlands as the Seared Borderlands (1652, 1654, 1651).
export const seared = (min = 40, id) => gw2.match(id ?? FOCUS).seared().advance(12).pageOpens().advance(min);

// The Seared Borderlands' last week turning over to the Desert and Alpine ones: the page opens on 1652, 1654
// and 1651, the week turns, and in the `min` minutes after it Red takes a camp, tower or keep on each home map
// (1099, 96, 95), so the new borderlands have owners to draw.
export const searedWeekTurn = (min = 8, id = FOCUS) => {
  const homes = recordedJson('https://api.guildwars2.com/v2/wvw/matches?id=' + id).maps.filter(m => m.type.endsWith('Home'))
    .map(m => m.objectives.find(o => ['Camp', 'Tower', 'Keep'].includes(o.type)).id);
  return gw2.match(id).seared({ untilWeek: true }).advance(12).pageOpens().newWeek().advance(min, { flips: homes });
};

// The same, the game moving each 30 s: each version of our copy is under 30 s
// old whenever it is read.
export const playingHalfMinutes = (min = 40, id) => opened(id).advance(min, { every: 0.5 });

// The API answers the same body for `min` minutes, after 4 of play, then 12
// more of play.
export const frozen = (min = 40, id) => opened(id).advance(4).freeze(min).advance(12);

// The API stuck on one body in the middle of a fight: 4 min of play once the page is open, then the same body
// for `min` minutes, with the kills' pace of the fight still in the history.
export const frozenMidFight = (min = 20, id) => opened(id).advance(4).freeze(min);

// Kills no two teams share, so that no metric is tied at the top (the Leaders leave a tie out).
const UNEVEN_KILLS = { Center: [12, 11, 10] };

// A week's first minutes: the page open on the recorded week, the region turns (gw2.newWeek) and the focus
// plays `min` minutes of it, every team still on 0 VP.
export const weekAtZero = (min = 6, id = FOCUS) => opened(id).newWeek().advance(min, { kills: UNEVEN_KILLS });

// A week's first minutes with nothing happening (`quiet` of them: no kill, no score), then `min` minutes of play.
export const weekFirstKill = (quiet = 2, min = 4, id = FOCUS) => opened(id).newWeek().advance(quiet, { kills: {}, score: {} }).advance(min, { kills: UNEVEN_KILLS });

// The turn of an EU week with the game's list still without the region when the page opens (our copy down as long):
// `gone` minutes of it, then both back and `min` minutes of the new week's play.
export const turnRegionGone = (gone = 3, min = 6, id = '2-1') => gw2.match(id).resetOnTime().advance(12).newWeek().regionGone('2').latestStatus(503).pageOpens()
  .advance(gone).regionGone(null).latestStatus(null).advance(min, { kills: UNEVEN_KILLS });

// Mid-week, the page opening with the game's list without the EU matches and our copy down.
export const regionGoneAtOpen = (min = 5, id = '2-1') => gw2.match(id).advance(12).regionGone('2').latestStatus(503).pageOpens().advance(min);

// Mid-week, the game's API and our copy both down when the page opens: no standings ever answer.
export const downAtOpen = (min = 5, id = '2-1') => gw2.match(id).advance(12).status(503).latestStatus(503).pageOpens().advance(min);


// Teams the table does not name, each with a long id so that the name the page makes of it ("Unknown team (ID …)")
// is long (gw2.teams), `min` minutes of play.
export const longTeams = (min = 10, id) => opened(id).teams({ red: '999999991', blue: '999999992', green: '999999993' }).advance(min);

// Only the red side keeps its team (gw2.teams), `min` minutes of play.
export const redOnly = (min = 10, id) => opened(id).teams({ blue: null, green: null }).advance(min);

// The EU matches missing from the game's list for `gone` minutes starting `after` minutes into play, our copy down as long,
// then both back, and `min` minutes more of play (a relink settling: the list takes about an hour).
export const regionGone = (after = 3, gone = 9, min = 25, id) => opened(id).advance(after).regionGone('2').latestStatus(503)
  .advance(gone).regionGone(null).latestStatus(null).advance(min);

// A server group `lag` minutes behind answering every second minute, for
// `min` minutes of play; /api/latest down, so that only the page's own guard
// (keepNewestMatch) stands between the older group and the screen.
export const twoPools = (lag = 10, min = 30, id) => opened(id).latestStatus(503).olderPool(lag).advance(min);

// The visitor's whole group `lag` minutes behind on every read for `min`
// minutes of play, /api/latest up with the newest: a page opened (or
// reloaded) gets a body behind first and the newer one only from the copy.
export const copyBehindAll = (lag = 10, min = 30, id) =>
  opened(id).olderPool(lag, { every: true }).advance(min);

// The week turns (counters at zero) and the group `lag` minutes behind, in
// every second minute, serves the week that ended: /api/latest down, so only
// the page's own guard stands between that body and the screen.
export const weekTurnBehind = (lag = 10, min = 6, id) =>
  opened(id).latestStatus(503).newWeek().olderPool(lag).advance(min);

// The week turns with the push live: /api/latest up with the new week's bodies while the visitor's own group,
// `lag` minutes behind in every second minute, still serves the week that ended. Inside the reset window the
// page takes the copy's new week only when it starts on the reset the page keeps (resetOnTime), and only on a
// plain reset (plainReset, before the page opens). For a page opened on the site's own address with
// `livePush`; the minute of play after it opens is the newer version the push goes live on (freshness-push.spec, `relive`).
export const pushWeekTurn = (lag = 10, min = 6, id = FOCUS) =>
  gw2.match(id).resetOnTime().advance(12).pageOpens().advance(1).newWeek().olderPool(lag).advance(min);

// Our copy ahead of the visitor's group, and old: 40 min of play, then our readers stop while every read of the
// visitor's lands on a group `lag` minutes behind; the page opens `age` minutes later and plays `min` more, its
// own reads behind the copy all along.
export const copyAheadOld = (age = 20, lag = 30, min = 8, id) => {
  if (!(age + min < lag)) throw new Error('scenarios: copyAheadOld needs age + min < lag');
  return gw2.match(id ?? FOCUS).advance(40).latestHeld(true).olderPool(lag, { every: true }).advance(age).pageOpens().advance(min);
};

// The NA week turns with our copy ahead: /api/latest holds every tier's new week (the red teams one tier up,
// tier 1's to the last, as a reset's moves) while every read of the visitor's lands on a group `lag` minutes
// behind, still on the week that ended. The weeks end on the reset the page keeps (resetOnTime), so the copy's
// start is the reset's own. The recording's assignment timer names that reset a relink; plainReset (below) makes
// it a weekly one.
export const copyAheadAtTurn = ({ lag = 10, min = 6 } = {}) =>
  gw2.match(FOCUS).resetOnTime().advance(12).pageOpens().newWeek({ relink: true }).olderPool(lag, { every: true }).advance(min);

// The NA week turns and the game's list leaves the region out from 5 min past the reset to 55, its every answer a 404
// from 44 to 47, our copy turning the tiers one by one: 2 at 7 min, 3 and 4 at 30 min, 1 at 40. The teams move as
// in copyAheadAtTurn. The page opens `opens` min past the reset (23 or 45), or before it.
export const leftOutAtTurn = ({ opens = null } = {}) => {
  const from = (tl, min) => (min === opens ? tl.pageOpens() : tl);
  const at23 = from(gw2.match('1-2').resetOnTime().advance(12), null).latestHeld(true, { ids: ['1-1', '1-2', '1-3', '1-4'] })
    .newWeek({ relink: true }).olderPool(10, { every: true }).advance(5).olderPool(0).regionGone('1').advance(2)
    .latestHeld(false, { ids: ['1-2'] }).advance(16);
  const at45 = from(at23, 23).advance(7).latestHeld(false, { ids: ['1-3', '1-4'] }).advance(10).latestHeld(false, { ids: ['1-1'] })
    .advance(4).status(404, { visitor: true }).advance(1);
  return from(at45, 45).advance(2).status(null).advance(8).regionGone(null).advance(7);
};

// A skirmish ends while the tab is away: `min` minutes of play carry the match past its next two-hour mark (the
// recording's is 105 min after it), a server group `lag` minutes behind answering every second minute. A tab
// back in an odd minute just past the mark gets the older group's body, risen but with the victory points of
// before the mark, while /api/latest holds the newest.
export const skirmishAway = (min = 100, lag = 5, id) => opened(id).olderPool(lag).advance(min);

// The game goes on while its API answers `code` for `min` minutes, after 4 of
// play, then 12 more with the API back.
export const apiDown = (min = 10, code = 503, id) =>
  opened(id).advance(4).status(code).advance(min).status(null).advance(12);

// The visitor's server group down (or their IP refused, `code` 429) for `min`
// minutes, after 4 of play, then 12 more with it back; our readers, on the
// other group, go on, so /api/latest and /api/kills stay current.
export const visitorDown = (min = 10, code = 503, id) =>
  opened(id).advance(4).status(code, { visitor: true }).advance(min).status(null).advance(12);

// The game goes on and its API answers, but /api/kills gets no rows for `gap`
// minutes (our readers stopped): `before` minutes of play, the gap, `after`
// more, and the page opens then, with no log of its own to fill the hole.
export const killsGap = (gap = 12, before = 6, after = 2, id) =>
  gw2.match(id ?? FOCUS).advance(before).killHistory(false).advance(gap).killHistory(true).advance(after).pageOpens().advance(2);

// Fights on three of the four maps for `min` minutes after the opening, the fourth below the swords' floor
// (50 kills in ten minutes): Green BL the busiest (14 a minute), EBG (8) and Red BL (6) past it, Blue BL (4, 40 per ten minutes) under.
export const fightsOnThree = (min = 25, id) =>
  opened(id).advance(min, { kills: { GreenHome: 14, Center: 8, RedHome: 6, BlueHome: 4 } });

// A fight on one map only: Green BL 14 kills a minute, the others under the floor.
export const fightOnOne = (min = 25, id) =>
  opened(id).advance(min, { kills: { GreenHome: 14, Center: 2, RedHome: 1, BlueHome: 1 } });

// On EBG, the three teams in small fights, and in the 2nd minute after the opening one big fight: Blue kills 32 of
// Red or more, with Green in it too; then `after` minutes of the small fights.
const SKIRMISHERS = { kills: { Center: [3, 4, 2] } };
export const bigFight = (after = 1, id = FOCUS) =>
  gw2.match(id).advance(12, SKIRMISHERS).pageOpens().advance(1, SKIRMISHERS)
    .advance(1, { kills: { Center: [29, 54, 16] }, deaths: { Center: [48, 30, 21] } }).advance(after, SKIRMISHERS);

// A busy match whose kills the API publishes in steps: every `step` minutes
// the step's kills land at once on EBG (`pace` a minute), while the score
// rises every minute, for `min` minutes after the opening. `lag`: the
// visitor's whole server group that many minutes behind, so every step
// reaches the page through /api/latest.
export const killSteps = (step = 7, pace = 12, min = 42, lag = 0, id) => {
  let tl = opened(id);
  if (lag) tl = tl.olderPool(lag, { every: true });
  for (let done = 0; done < min; done += step) {
    tl = tl.advance(1, { kills: { Center: pace * step } });
    if (step > 1) tl = tl.advance(step - 1, { kills: {} });
  }
  return tl;
};

// Kills published in one stall of `stall` minutes (`pace` a minute on EBG), the jump after it, then steps of
// `step` minutes until `min` minutes after the opening; the score rises every minute: the normal step that follows a
// recovery jump, with the jump still inside the Hottest fight's 10 minutes.
export const killStepsAfterJump = (stall = 24, step = 3, pace = 12, min = 45, id) => {
  let tl = opened(id).advance(1, { kills: { Center: pace } }).advance(stall - 1, { kills: {} });
  tl = tl.advance(1, { kills: { Center: pace * stall } });
  for (let done = 1; done + step <= min - stall; done += step) {
    tl = tl.advance(step - 1, { kills: {} }).advance(1, { kills: { Center: pace * step } });
  }
  return tl;
};

// A fight of `pace` kills a minute on EBG for `fight` minutes from the opening,
// then `quiet` minutes of still kills, the score rising: a steady size for the
// swords, the 30 a minute before the opening out of every window.
export const fightStops = (pace = 7, fight = 18, quiet = 20, id) =>
  opened(id).advance(fight, { kills: { Center: pace } }).advance(quiet, { kills: {} });

// `min` minutes of play with `flips` objectives changing hands, from the moment
// the page opens: what a tab away for that long comes back to.
export const missed = (min = 5, flips = 3, id) => opened(id).advance(min, { flips });

// The same, with the API answering the same body for the last `stopped` minutes
// of the absence: the body a tab comes back to is that old.
export const missedStopped = (min = 67, flips = 6, stopped = 23, id) => missed(min, flips, id).freeze(stopped);

// A long absence's world: `min` minutes of a slow fight (`pace` kills a minute
// on EBG) with `flips` objectives changing hands, from the opening.
export const missedLong = (min = 480, flips = 40, pace = 3, id) =>
  opened(id).advance(min, { kills: { Center: pace }, flips });

// A fight on EBG (`pace` kills a minute, `flips` objectives) for `old` minutes
// ending 1 to 2 minutes before the week's end, which the page opens `old` + 1 to
// 2 minutes before, after 12 minutes of play; the week turns and the new one is played `fresh` minutes: a
// tab hidden before the turn comes back to the new week's few kills and flips.
export const missedWeekTurn = (old = 20, fresh = 40, pace = 3, flips = 6, id) => {
  const turn = gw2.match(id ?? FOCUS).newWeek().end;
  return gw2.match(id ?? FOCUS).freeze(Math.floor(turn / MIN) - 13 - old).advance(12).pageOpens()
    .advance(old, { kills: { Center: pace }, flips }).newWeek().advance(fresh, { kills: { Center: 2 }, flips: 2 });
};

// The API answers one body for `frozen` − 3 minutes, then three minutes of a fight
// with `flips` objectives changing hands, and the week turns: a tab that stayed
// visible through the silence reads the change just before the turn.
export const missedFrozenAtTurn = (frozen = 13, flips = 3, fresh = 40, id) => {
  const turn = gw2.match(id ?? FOCUS).newWeek().end;
  return gw2.match(id ?? FOCUS).freeze(Math.floor(turn / MIN) - frozen - 15).advance(12).pageOpens()
    .freeze(frozen - 3).advance(3, { flips }).newWeek().advance(fresh, { kills: { Center: 2 }, flips: 2 });
};

// A tab hidden for hours. `away` minutes of a slow fight from the opening, then the API stuck for
// everyone for `stuck` minutes while the game goes on (our readers too: /api/latest keeps that moment's bodies and
// /api/kills, as the Worker serves it, answers 503 after 20 min with no row), then `after` minutes with it back.
export const stuckAway = (away = 440, stuck = 30, after = 30, id) =>
  gw2.match(id ?? FOCUS).workerKills().advance(12).pageOpens().advance(away, { kills: { Center: 3, BlueHome: 1 } })
    .stall(true).advance(stuck).stall(false).advance(after, { kills: { Center: 3, BlueHome: 1 } });

// Our readers stuck (/api/latest keeps its bodies, /api/kills goes to 503) while the visitor's whole group runs `behind`
// minutes behind and moves, its score rising: the page keeps and logs those bodies, their kills hours old under a time
// of now. A fight on every map for `min` minutes from the opening; then the group catches up and our readers are back,
// and one read brings `behind` minutes of kills.
export const catchUpBehind = (min = 470, behind = 400, after = 10, id) => {
  const kills = { Center: 4, RedHome: 1, BlueHome: 1, GreenHome: 1 };
  return gw2.match(id ?? FOCUS).workerKills().advance(12).pageOpens().latestHeld(true).olderPool(behind, { every: true })
    .advance(min, { kills }).olderPool(0).latestHeld(false).advance(after, { kills });
};

// The game zeroes the three borderlands' kills mid-week (the end of a beta), the page open `before` minutes
// on a fight on Red Borderlands; then `after` minutes of a fight of 6 a minute there, from zero, the score going on.
export const bordersZeroed = (before = 6, after = 45, id = FOCUS) => {
  const kills = { Center: 2, RedHome: 6 };
  return gw2.match(id).workerKills().advance(12, { kills }).pageOpens().advance(before, { kills }).zeroMaps()
    .advance(after, { kills });
};

// The world as of an absolute instant (`iso`, UTC): the recorded weeks rolled over to the one that holds it,
// twelve minutes of a fight ending at most a minute before it. The fixture installs the page's clock there; a
// test that needs the instant to the second sets it itself (page.clock.setSystemTime) before opening the page.
// Weeks turn at their ends, so an instant such as a reset is served as the new week.
export const at = (iso, id = FOCUS) => {
  const t = Date.parse(iso) - recording().recordedAt;
  if (!(t > 12 * MIN)) throw new Error(`scenarios: ${iso} is not 12 minutes after the recording`);
  return gw2.match(id).freeze(Math.floor(t / MIN) - 12).advance(12).pageOpens();
};

// ---- the kill history ------------------------------------------------
// One line per match the page holds (it must be loaded), the match `id` last
// seen `age` ms ago and the others `othersAge`, each with the kills of the body
// the page keeps: a body ahead of its line is not dated by it (js/api.js,
// ageFirstSightFromHistory). The same lines for /api/kills ({ rows }) and for
// the kills sheet (as CSV).
export const killRows = (page, id, age, othersAge = MIN) =>
  killLines(page, id, age, othersAge);

// ---- the tab ---------------------------------------------------------
// A hidden tab cannot be had for real in a test browser (headless, Xvfb,
// another tab on top, setWebLifecycleState frozen: the timers go on). What the page reads is simulated: document.visibilityState and
// .hidden, the visibilitychange event, and the clock jumping the time away.
async function setVisibility(page, state) {
  await page.evaluate(s => {
    if (!('__visibility' in window)) {
      Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => window.__visibility });
      Object.defineProperty(document, 'hidden', { configurable: true, get: () => window.__visibility === 'hidden' });
    }
    window.__visibility = s;
    if (s === 'hidden') window.dispatchEvent(new Event('blur'));
    document.dispatchEvent(new Event('visibilitychange'));
    if (s === 'visible') window.dispatchEvent(new Event('focus'));
  }, state);
}

// The tab goes to the background and `ms` pass (wvw.skew: no timer fires).
export async function hidden(page, wvw, ms) {
  await setVisibility(page, 'hidden');
  await wvw.skew(ms);
}

// The tab comes back.
export async function visible(page) {
  await setVisibility(page, 'visible');
}

// The tab goes away for `ms` and comes back. `wvw` is anything with skew(ms)
// (the fixture's). With `othersSeen`, the matches but FOCUS are marked as seen
// rising at the return: only FOCUS plays in this world, in the game all nine move.
// A tab already hidden (opened in the background) is not hidden again.
export async function awayAndBack(page, wvw, ms, { othersSeen = false } = {}) {
  if (await page.evaluate(() => document.hidden)) await wvw.skew(ms);
  else await hidden(page, wvw, ms);
  if (othersSeen) await othersRisingNow(page, FOCUS);
  await visible(page);
}

export { wake } from './steps.mjs';

// ---- the push ----------------------------------------------------------
// The Live object's socket (worker/index.mjs) for a page opened on the site's own address (test.use({ origin:
// 'https://wvwrelink.com' }); the page opens no socket anywhere else): each connection gets the timeline's
// summary with its version, 'pong' to 'ping' and, for anything else, a close 1008. Set before the page opens.
//   const push = await livePush(page, wvw);
//   await push.tell();             // the ingest stored a newer copy: every open socket hears it
//   await push.sync();             // told only if the world has a version not told yet (each step of a test)
//   push.data = true;              // from here each tell to a ?v=2 socket brings its matches, in the binary behind it
//   push.refuse = true;            // each new connection closed at once, 1013 (or the code given: 4013, 1011)
//   push.greet = false;            // a new connection gets no first message: the next push.sync is its first
//   await connectionDrops(push);   // the connection falls mid-visit (below)
export async function livePush(page, wvw) {
  const open = new Set();
  let synced = 0;
  const newestOf = msg => Math.max(0, ...msg.matches.map(m => m.at));
  const push = {
    opened: 0, pings: 0, misuse: 0, data: false, refuse: false, mute: false, quiet: false, greet: true,
    get open() { return open.size; },
    async tell(msg) {
      const text = typeof msg === 'string' ? msg : JSON.stringify(msg ?? await wvw.told());
      const data = push.data ? await wvw.toldData() : null;
      for (const ws of open) {
        ws.send(text);
        if (data && ws.url().endsWith('?v=2')) ws.send(data);
      }
    },
    async sync() {
      const msg = await wvw.told();
      if (push.quiet || !msg || newestOf(msg) <= synced) return;
      synced = newestOf(msg);
      await push.tell(msg);
    },
    drop(code = 1001) { for (const ws of [...open]) { open.delete(ws); ws.close({ code, reason: 'going away' }); } },
  };
  await page.routeWebSocket(/^wss:\/\/wvwrelink\.com\/api\/ws(\?v=2)?$/, async ws => {
    push.opened++;
    if (push.refuse) return ws.close({ code: push.refuse === true ? 1013 : push.refuse, reason: 'try again later' });
    open.add(ws);
    ws.onClose(() => open.delete(ws));
    ws.onMessage(m => {
      if (m === 'ping') { push.pings++; if (!push.mute) ws.send('pong'); return; }
      push.misuse++;
      open.delete(ws);
      ws.close({ code: 1008, reason: 'policy violation' });
    });
    // No round trip to the page first: a read of the page's own could hold the version before the greeting.
    const known = wvw.toldNow();
    if (known && push.greet) { ws.send(JSON.stringify(known)); synced = Math.max(synced, newestOf(known)); }
  });
  return push;
}

// The connection falls mid-visit: the Worker closes it (a deploy: 1001); or,
// `silent`, it stays open and stops answering, so only the page's own wait for
// its 'pong' can tell; or, `quiet`, it stays open and answers, and no ingest
// tells it anything more (the object's notice failing), so only the peek can tell.
export async function connectionDrops(push, { silent = false, quiet = false } = {}) {
  if (silent) push.mute = true;
  else if (quiet) push.quiet = true;
  else push.drop();
}

// ---- the reset ---------------------------------------------------------
// The reset a timeline reaches is a plain weekly one: the game's assignment timer and
// /api/relink name the relink four weeks on. Set before the page opens.
export async function plainReset(page) {
  const url = 'https://api.guildwars2.com/v2/wvw/timers/teamAssignment';
  const was = recordedJson(url);
  const on = t => new Date(Date.parse(t) + 28 * 24 * HOUR).toISOString().replace('.000Z', 'Z');
  const at = { na: on(was.na), eu: on(was.eu) };
  await answer(page, url, at);
  await answer(page, /\/api\/relink$/, { window: Date.parse(at.na) / 1000, published: 0 });
}

// Our copy (/api/latest, any version) as `alter(answer, now)` leaves it: the Worker's answer
// from the same timeline as the fixture's, parsed ({ at, matches: [{ id, start, score, at, by,
// v, body }] }), at the page's time; the summary stays the timeline's.
export async function copyAltered(page, wvw, alter) {
  const own = wvw.timeline.serve();
  await page.route(/\/api\/latest(\?|$)/, async route => {
    if (route.request().method() !== 'GET') return route.fallback();
    const now = await wvw.now();
    const hit = own.answer(route.request().url(), now);
    if (!hit || hit === 'hang' || hit.status !== 200) return route.fallback();
    await route.fulfill({ status: 200, body: JSON.stringify(alter(JSON.parse(hit.body.toString('utf8')), now)),
      headers: { 'Content-Type': 'application/json; charset=utf-8', 'Access-Control-Allow-Origin': '*', 'Cache-Control': 'no-store',
        Date: new Date(Math.floor(now / 1000) * 1000).toUTCString() } });
  });
}

// Our copy with the Worker's `taken` count on each match (worker/index.mjs, takenOf), as `count` makes it from
// the body: by default the objectives flipped since the week's first minute, each worth its `points_capture`,
// and the maps' takes in the 30 min up to the entry's `at`, by the team that took each (`by`), plus `extra`
// takes on each map with one that `by` leaves out, a count the Worker never serves: the page then gives the
// number alone (js/highlights.js).
// A stand-in for the accumulator: the specs check what the page shows of a count, not how the Worker makes it.
// Returns what it served, { id: taken }, as of the last answer.
export async function copyTaken(page, wvw, { extra = 0, count = null } = {}) {
  const served = {};
  await copyAltered(page, wvw, data => {
    for (const e of data.matches) {
      const start = Date.parse(e.body.start_time);
      const taken = { points: { red: 0, blue: 0, green: 0 }, flips: { red: 0, blue: 0, green: 0 }, maps: {}, by: {} };
      for (const map of e.body.maps) {
        for (const o of map.objectives) {
          const t = Date.parse(o.last_flipped);
          const c = String(o.owner).toLowerCase();
          if (!(o.points_capture > 0) || !(c in taken.points) || !(t > start + MIN)) continue;
          taken.points[c] += o.points_capture;
          taken.flips[c] += 1;
          if (t > e.at * 1000 - 30 * MIN) {
            taken.maps[map.id] = (taken.maps[map.id] || 0) + 1;
            taken.by[map.id] ||= { red: 0, blue: 0, green: 0 };
            taken.by[map.id][c] += 1;
          }
        }
        if (taken.maps[map.id]) taken.maps[map.id] += extra;
      }
      // None before the first take of the week, as the Worker leaves it out.
      served[e.id] = count ? count(e, taken) : (Object.values(taken.flips).some(n => n > 0) ? taken : undefined);
      if (served[e.id]) e.taken = served[e.id];
    }
    return data;
  });
  return served;
}

// A guild of the NA tables on the `color` team of `match`, found by its name or its id, and with `kept` the
// favorite this browser already holds (asked `ago` ms before the page opens). `picture` is what the game gives of it:
// 'emblem' (drawn here in black, the recording's being transparent), 'none' (the guild has none) or 'error' (the emblem's
// images do not come). `color` and `picture` may be changed in the returned object while the page is open.
export async function favoriteGuild(page, { match: on = FOCUS, color = 'red', picture = 'emblem', kept = true, ago = 1000, name = 'Lanterns Of The Deep Wood', tag = 'LDW' } = {}) {
  const GAME = 'https://api.guildwars2.com/v2/';
  const id = 'AAAAAAAA-0000-4000-8000-000000000220';
  const match = recordedJson(GAME + 'wvw/matches?ids=all').find(m => m.id === on);
  const teamOf = c => match.all_worlds[c].find(n => n >= 10000);
  const state = { id, name, tag, color, picture, get teamId() { return String(teamOf(state.color)); } };
  const emblem = { background: { id: 23, colors: [93] }, foreground: { id: 120, colors: [2, 2] }, flags: [] };
  state.tables = await answer(page, GAME + 'wvw/guilds/na', () => (state.color ? { [id]: teamOf(state.color) } : {}));
  state.asks = await answer(page, `${GAME}guild/${id}`, () => ({ id, name, tag, ...(state.picture === 'none' ? {} : { emblem }) }));
  await answer(page, `${GAME}guild/search?name=${encodeURIComponent(name)}`, [id]);
  await page.route('https://render.guildwars2.com/**', route => (state.picture === 'error'
    ? route.fulfill({ status: 404, headers: { 'Access-Control-Allow-Origin': '*' } })
    : route.fulfill({ status: 200, contentType: 'image/svg+xml', headers: { 'Access-Control-Allow-Origin': '*' },
      body: '<svg xmlns="http://www.w3.org/2000/svg" width="128" height="128"><path d="M64 10 112 40 98 104 64 120 30 104 16 40ZM64 34 46 74h36Z" fill-rule="evenodd"/></svg>' })));
  if (kept) {
    // Once per tab: a reload finds what the page left there.
    await page.addInitScript(([key, mark, before]) => {
      if (sessionStorage.getItem('favorite planted')) return;
      sessionStorage.setItem('favorite planted', '1');
      localStorage.setItem(key, JSON.stringify({ ...mark, askedAt: Date.now() - before }));
    }, ['wvw-relink-checker:favorite-guild', { id, name, teamId: state.teamId }, ago]);
  }
  return state;
}
