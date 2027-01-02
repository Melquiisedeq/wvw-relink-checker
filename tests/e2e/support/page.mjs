// The one door to the page's insides. Every name of site/js a test needs is here,
// each behind a function named for what it reads or does; specs and the other
// support files find the page by its roles, its text, its requests and its clock,
// and come here only for what none of those shows. tests/unit/e2e/spec-port.test.mjs
// fails on a name of site/js anywhere else. What a function hands the page runs
// there: it can only use its own arguments. A spy here returns its own reader, so
// no spec touches the window.__ it writes.

// ---- the matches the page holds ---------------------------------------
// The body the page keeps for a tier (the newest seen), as a copy.
export const keptBody = (page, id) => page.evaluate(i => newestMatches.get(i).match, id);

// The same, its score last rising now.
export const keptMatch = (page, id) =>
  page.evaluate(i => { const k = newestMatches.get(i); k.at = Date.now(); return JSON.parse(JSON.stringify(k.match)); }, id);

// The total score of the body kept for `id`.
export const keptScore = (page, id) => page.evaluate(i => colorSum(newestMatches.get(i).match.scores), id);

// The week (start_time) of the body kept for `id`, and of the one the board draws.
export const weekOf = (page, id) =>
  page.evaluate(i => ({ list: matchDataCache.get(i)?.start_time, map: newestMatches.get(i)?.match.start_time }), id);

export const keptLive = (page, id) => page.evaluate(i => matchIsLive(newestMatches.get(i).match), id);

// How long since the score of `id` last rose, by the page's reckoning (ms).
export const quietFor = (page, id) => page.evaluate(i => Date.now() - newestMatches.get(i).at, id);

// Every match but `except` seen rising now (in the game all nine move).
export const othersRisingNow = (page, except) =>
  page.evaluate(id => { for (const [k, kept] of newestMatches) if (k !== id) kept.at = Date.now(); }, except);

// Every match seen rising now, none marked as just risen.
export const allQuietNow = page =>
  page.evaluate(() => { for (const k of newestMatches.values()) { k.rose = false; k.at = Date.now(); } });

// `body` handed to the page as if a read had brought it.
export const keepNewest = (page, body) => page.evaluate(m => { keepNewestMatch(m); }, body);

// ---- the board ------------------------------------------------------------
// The score `id` has on the page's board, or -1 while it has no body for it.
export const scoreOf = (page, id) => page.evaluate(i => { const m = matchDataCache.get(i); return m ? colorSum(m.scores) : -1; }, id);

// Every body the board draws, as copies.
export const boardBodies = page => page.evaluate(() => [...matchDataCache.values()].map(m => JSON.parse(JSON.stringify(m))));

// The first live match the board draws, as a copy, with its id, start and total score.
export const liveOnBoard = page => page.evaluate(() => {
  const m = [...matchDataCache.values()].find(x => matchIsLive(x));
  return { id: m.id, start: Date.parse(m.start_time), score: colorSum(m.scores), body: JSON.parse(JSON.stringify(m)) };
});

// A load of the standings now, as `origin` would start it ('cycle' by default).
export const loadNow = (page, origin) => page.evaluate(o => { loadStandings(o); }, origin);

// The refresh a standings tick runs; what it returns (false: skipped).
export const refreshBoard = page => page.evaluate(() => refreshStandings());

// Resolves once no load of the standings is in flight.
export const loadSettled = page => page.waitForFunction(() => !standingsInFlight);

export const retryWaiting = page => page.evaluate(() => !!standingsRetry);

// ---- the copy (/api/latest) and the peek ----------------------------------
// The page's first read of /api/latest/summary after this call is held in the page
// (no timeout, whatever the clock does); later reads go through. Returns held(),
// 1 once it is out, and release(object), which answers it.
export async function holdSummary(page) {
  await page.evaluate(() => {
    window.__summaryHeld = 0;
    const read = fetchOwnApi;
    fetchOwnApi = function (url, ...a) {
      if (url !== LATEST_SUMMARY_URL || window.__summaryHeld) return read.call(this, url, ...a);
      window.__summaryHeld++;
      return new Promise((resolve) => { window.__releaseSummary = resolve; });
    };
  });
  return {
    held: () => page.evaluate(() => window.__summaryHeld),
    release: sum => page.evaluate(v => window.__releaseSummary(v), sum),
  };
}

// Counts the peek timers the page sets from here on; returns the count's reader.
export async function countPeekTimers(page) {
  await page.evaluate(() => {
    window.__armed = 0;
    const set = window.setTimeout;
    window.setTimeout = function (fn, ...rest) {
      if (typeof fn === 'function' && fn.name === 'runPeek') window.__armed++;
      return set.call(this, fn, ...rest);
    };
  });
  return () => page.evaluate(() => window.__armed);
}

// Whether the last standings tick found a popover open and was skipped.
export const tickSkipped = page => page.evaluate(() => standingsSkipped);

// The skipped tick forgotten: nothing is owed.
export const forgetSkippedTick = page => page.evaluate(() => { standingsSkipped = false; });

// The next peek `ms` from now, in place of the one scheduled.
export const nextPeekIn = (page, ms) => page.evaluate(t => { clearTimeout(peekTimer); peekTimer = setTimeout(runPeek, t); }, ms);

// ---- the maps -------------------------------------------------------------
export const mapsScriptIn = page => page.evaluate(() => typeof fillTierMaps === 'function');

// Appended to js/maps.js as it is served: logs, for each popover the late script
// fills, whether it is the one open; scriptFills(page) reads the log.
export const LOG_SCRIPT_FILLS = '\n;(() => { const fill = fillTierMaps; window.__fills = [];' +
  ' fillTierMaps = function (p, ...rest) { window.__fills.push(p === activePopover); return fill.call(this, p, ...rest); }; })();\n';
export const scriptFills = page => page.evaluate(() => window.__fills);

// The objective catalogue held until release(); fills() reads, for each popover the
// maps are drawn into, whether it is the one open.
export async function holdCatalogueAndLogFills(page) {
  await page.evaluate(() => {
    let go;
    const gate = new Promise(ok => { go = ok; });
    window.__release = go;
    window.__fills = [];
    const catalogue = getObjectiveCatalogue;
    getObjectiveCatalogue = async () => { await gate; return catalogue(); };
    const fill = renderTierMapsContent;
    renderTierMapsContent = function (p, ...rest) { window.__fills.push(p === activePopover); return fill.call(this, p, ...rest); };
  });
  return { release: () => page.evaluate(() => window.__release()), fills: () => page.evaluate(() => window.__fills) };
}

// Logs the total score each map opening draws from; returns the log's reader.
export async function logOpeningScores(page) {
  await page.evaluate(() => {
    window.__opened = [];
    const fill = renderTierMapsContent;
    renderTierMapsContent = function (p, m, ...rest) { window.__opened.push(colorSum(m.scores)); return fill.call(this, p, m, ...rest); };
  });
  return () => page.evaluate(() => window.__opened);
}

// Logs the total score of each body the open map paints; returns the reader of the last one (null: none painted).
export async function logPaintedScores(page) {
  await page.evaluate(() => {
    window.__painted = [];
    const paint = paintMapBoard;
    paintMapBoard = function (board, m, ...rest) { window.__painted.push(colorSum(m.scores)); return paint.call(this, board, m, ...rest); };
  });
  return () => page.evaluate(() => window.__painted.at(-1) ?? null);
}

// The community guild list forgotten, as on a page that never read it.
export const forgetCommunityGuilds = page => page.evaluate(() => { communityGuildsCache = null; });

// ---- the kill history -----------------------------------------------------
// One line per match the page holds, `id` last seen `age` ms ago and the others
// `othersAge`, with the kills of the body kept (support/scenarios.mjs, killRows).
export const killLines = (page, id, age, othersAge) =>
  page.evaluate(([target, a, b]) => [...newestMatches.entries()].map(([k, kept]) => {
    const n = fightTotals(kept.match);
    return [Date.now() - (k === target ? a : b), k, ...KILLS_MAP_ORDER.map(t => n[t] || 0)];
  }), [id, age, othersAge]);

// One ask of the kill history, as the map asks: how many matches it gives.
// `stale`: the copy in hand counts as old; `forget`: there is none.
export const askKills = (page, { stale = false, forget = false } = {}) => page.evaluate(async ([s, f]) => {
  if (f) killSheet = null;
  if (s || f) killSheetAt = 0;
  return (await getKillSheet()).size;
}, [stale, forget]);

// No kill history in hand nor stored, as on a first visit.
export const forgetKillHistory = page => page.evaluate(() => { localStorage.removeItem(FIGHT_KEY); killSheet = null; });

// Logs the title of the open "what you missed" block right after the page's own
// handlers on each read of the kill history (null: no block); returns the log's reader.
export async function logTitlesAtKillReads(page) {
  await page.evaluate(() => {
    const read = getKillSheet;
    window.__titles = [];
    getKillSheet = () => {
      const p = read().then(v => v);
      p.then(() => queueMicrotask(() => queueMicrotask(() => {
        const t = document.querySelector('.info-popover .wvw-missed:not(.is-leaving) .wvw-missed-title');
        window.__titles.push(t ? [...t.childNodes].filter(n => !(n.classList && n.classList.contains('wvw-missed-counts'))).map(n => n.textContent).join('').trim() : null);
      })));
      return p;
    };
  });
  return () => page.evaluate(() => window.__titles);
}

// ---- what you missed ------------------------------------------------------
export const missedNoted = (page, id) => page.evaluate(i => missedNotes.has(i), id);

// Resolves once the note of `id` is held (mouse or focus on it) as `want` says.
export const missedHeld = (page, id, want) => page.waitForFunction(([i, w]) => missedNotes.get(i)?.held === w, [id, want]);

// Whether the note of `id` is past its ten minutes.
export const missedOverdue = (page, id) => page.evaluate(i => missedNotes.has(i) && steadyNow() > missedNotes.get(i).until, id);

// The note of `id` no longer marked as held: only a repaint writes it again.
export const unholdMissed = (page, id) => page.evaluate(i => { missedNotes.get(i).held = null; }, id);

export const missedWeekLive = (page, id) => page.evaluate(i => missedNotes.has(i) && matchIsLive(missedNotes.get(i).after), id);

// Counts the repaints of the block from here on; returns the count's reader. No
// outside sign: a repaint that would draw the same block returns before the DOM.
export async function countMissedPaints(page) {
  await page.evaluate(() => {
    const paint = paintMissed;
    window.__missedPaints = 0;
    paintMissed = (...a) => { window.__missedPaints++; return paint(...a); };
  });
  return () => page.evaluate(() => window.__missedPaints);
}

// ---- the teams notice -----------------------------------------------------
// The teams notice raised the way the page raises it: NA's teams assigned, one guild list published.
export const raiseNotice = page => page.evaluate(() => {
  const win = 1900000000;
  lockoutTime = Date.now() - 60000; assignNA = win * 1000;
  relinkState = { window: win, published: 1 }; relinkStateAt = Date.now();
  localStorage.removeItem('wvw-relink-checker:teams-notice');
  updateRelinkBanner();
});

// The id of the waypoint the map draws for objective `obj`, as the chat link carries it.
export const waypointIdOf = (page, obj) => page.evaluate(o => WAYPOINT_AT[o][2], obj);

// What the map's refresh starts each of its reads of the game as: twice, together.
export const doubleMapReads = page => page.evaluate(() => { const read = mapAhead; mapAhead = ids => { read(ids); read(ids); }; });

// The match of the button that opened the map on screen.
export const openMapMatchId = page => page.evaluate(() => tierMapButtons.get(activeTrigger)?.match.id);

// When the page last read the copy's summary (ms; 0: never).
export const summaryReadAt = page => page.evaluate(() => latestSummaryAt);

// ---- weeks and line-ups -----------------------------------------------------
// The name the page gives the team `id` (a string), of each of `ids`, and of every team.
export const teamName = (page, id) => page.evaluate(i => getTeamName(i), id);
export const teamNames = (page, ids) => page.evaluate(t => t.map(getTeamName), ids);
export const allTeamNames = (page) => page.evaluate(() => Object.values(TEAM_NAMES));
// NA's names and EU's: the two lists whose teams meet.
export const teamNamesByRegion = (page) => page.evaluate(() => ['11', '12'].map(r => Object.keys(TEAM_NAMES).filter(id => id.startsWith(r)).map(getTeamName)));

// The match the page keeps for team `t`, and whether it keeps one for `t` (a string or its number).
export const teamMatchKept = (page, t) => page.evaluate(i => teamToMatchId.get(i), t);
export const teamMatchRemembered = (page, t) => page.evaluate(m => teamToMatchId.has(m) || teamToMatchId.has(Number(m)), t);

// The Check's match for team `t`: its id, whether it came from the page's memory of the week, and whether
// a body from memory sits among those the page keeps.
export const matchForTeam = (page, t) => page.evaluate(x => getMatchForTeam(x).then(m => ({ id: m.id, memory: !!m.fromMemory,
  cached: [...matchDataCache.values(), ...[...newestMatches.values()].map(k => k.match)].some(b => b.fromMemory) })), t);

// The week and the name of the red team of the body kept for `id`.
export const keptWeekAndRed = (page, id) => page.evaluate(i => { const m = newestMatches.get(i).match; return { start: m.start_time, red: getTeamName(matchTeamId(m, 'red')) }; }, id);

// What the page has bound to the open map's reads of the focus and of the push.
export const mapHandlers = page => page.evaluate(() => [typeof mapCatchUp, typeof mapAhead]);

// Counts the failed loads of the standings the page plans a retry for, from its start;
// returns the count's reader. No outside sign: the retry heals the board within seconds.
export async function countFailedLoads(page) {
  await page.addInitScript(() => addEventListener('DOMContentLoaded', () => {
    const plan = planStandingsRetry;
    window.__failedLoads = 0;
    window.planStandingsRetry = () => { window.__failedLoads++; plan(); };
  }));
  return () => page.evaluate(() => window.__failedLoads);
}

// Counts the passes of light over the news pill (each an animate() on its band), from each load;
// returns the count's reader. The browser's own frames, not the fake clock, would end a pass.
export async function countSheens(page) {
  await page.addInitScript(() => {
    const animate = Element.prototype.animate;
    window.__sheens = 0;
    Element.prototype.animate = function (...a) {
      if (this.classList.contains('news-alert-band')) window.__sheens++;
      return animate.apply(this, a);
    };
  });
  return () => page.evaluate(() => window.__sheens);
}

// ---- the push ---------------------------------------------------------------
// The newest version (the `at`, in seconds) the page heard by a push.
export const pushHeardAt = page => page.evaluate(() => pushHeard);
// The newest of that and the one its own read of the copy holds: what the page knows of the world.
export const newestVersionKnown = page => page.evaluate(() => Math.max(pushHeard, latestHeldAt));

// Whether the page counts the push as live.
export const pushIsLive = page => page.evaluate(() => pushLive());

// ---- the VP race -----------------------------------------------------------
// Both screens of the window `btn` opened, drawn at every point of the week and every hour it can start: which texts of the
// chart meet or leave it, and what does not fit the window, in `font` or, without one, in the page's own.
export const vpRaceClashes = (btn, font) => btn.evaluate((b, family) => {
  const sheet = new CSSStyleSheet();
  if (family) sheet.replaceSync(`*, *::before, *::after { font-family: '${family}' !important; }`);
  document.adoptedStyleSheets = [...document.adoptedStyleSheets, sheet];
  const pop = document.querySelector('.info-popover');
  const host = pop.lastElementChild;
  const shown = vpRaceOf(newestForPopover(b));
  const longest = Object.values(TEAM_NAMES).sort((p, q) => q.length - p.length);
  const found = {};
  const at = (n, day, hour, apart) => {
    const where = `${n} done, starts ${day} ${hour}:00, ${apart} VP apart`;
    const note = (what) => { (found[what] ??= []).push(where); };
    const teams = shown.teams.map((t, i) => {
      const vp = Array.from({ length: WEEK_BLOCKS + 1 }, (_, k) => k * (23 - i * apart));
      return { ...t, name: longest[i], past: vp.slice(0, n + 1), ahead: vp.slice(n), vp: vp[n], end: vp[WEEK_BLOCKS] };
    });
    const race = { ...shown, n, rest: WEEK_BLOCKS - n, teams, start: new Date(2026, 11, day === 'Fri' ? 4 : 5, hour).getTime(),
      chases: shown.chases.map((c, i) => ({ ...c, ahead: teams[i], behind: teams[i + 1] })) };
    const inside = (screen) => { if (pop.scrollWidth > pop.clientWidth) note(`${screen} scrolls sideways`); };

    host.replaceChildren();
    vpRacePath(host, race);
    const chart = host.querySelector('.vp-race-path').getBoundingClientRect();
    const texts = [...host.querySelectorAll('.vp-race-path text')].map((e) => {
      // None of them has a letter under its foot; capitals and figures are up to 0.75 of the size.
      const foot = e.y.baseVal[0].value;
      return { says: e.textContent, box: e.getBoundingClientRect(), foot, head: foot - parseFloat(getComputedStyle(e).fontSize) * 0.75 };
    });
    texts.forEach(({ says, box, foot, head }, i) => {
      if (box.left < chart.left - 1 || box.right > chart.right + 1) note(`${says} outside the chart`);
      for (const other of texts.slice(i + 1)) {
        const o = other.box;
        if (box.left < o.right + 2 && o.left < box.right + 2 && head < other.foot + 2 && other.head < foot + 2) note(`${says} on ${other.says}`);
      }
    });
    for (const label of ['now', 'at reset', '1st', '2nd', '3rd']) if (!texts.some((t) => t.says === label)) note(`no ${label}`);
    if (texts.length < 5 + 6) note('a whole day without its name');
    inside('Path');
    host.replaceChildren();
    vpRaceFinish(host, race);
    inside('Finish');
    for (const e of host.querySelectorAll('.vp-race-have')) if (e.scrollWidth > e.clientWidth) note(`${e.textContent} cut in its bar`);
  };
  for (let n = 12; n < WEEK_BLOCKS; n++) for (const apart of [0, 1, 4]) at(n, 'Fri', 20, apart);
  // The week starts on a Friday or a Saturday, by the visitor's zone.
  for (const n of [12, 48, 83]) for (const day of ['Fri', 'Sat']) for (let hour = 0; hour < 24; hour++) at(n, day, hour, 1);
  document.adoptedStyleSheets = document.adoptedStyleSheets.filter((s) => s !== sheet);
  return Object.entries(found).map(([what, where]) => `${what}: ${where.length} times, first with ${where[0]}`);
}, font);

// ---- time and the corners ------------------------------------------------------
// How long (ms) the kill history of `id` has been silent, and the kills per 10 min the corner rates Center at (0: none).
export const killViewOf = (page, id) => page.evaluate(i => {
  const kept = newestMatches.get(i);
  const view = kept ? killView(kept.match, null) : null;
  return { silence: view ? view.silence : 0, ebg: view && view.rates ? Math.round(view.rates.per.get('Center')) : 0 };
}, id);

// How many requests one read of the game makes when every try fails (fetchJson).
export const triesPerRead = page => page.evaluate(() => MAX_RETRIES + 1);
