'use strict';
// The tier maps' early half: map buttons and swords badge, the fight log, the
// "What happened" bookkeeping. The drawing code is js/maps.js, loaded by
// loadMapsScript; it reads what this file declares, so this file stays where
// index.html loads it (check-structure.mjs fails if the quoted path is missing).

// Tab order. Red last: it is the heaviest of the three, and second it fights EBG for the eye.
const MAP_PANEL_ORDER = ['Center', 'BlueHome', 'GreenHome', 'RedHome'];
const MAP_TAB_NAME = Object.freeze({
  Center: 'EBG', RedHome: 'Red BL', BlueHome: 'Blue BL', GreenHome: 'Green BL',
});
// How often open tier maps re-read their own match. A copy that lags is
// fetchMatches' job (js/api.js), not a reason to poll faster.
const MAP_REFRESH_MS = 30 * 1000;
// Past this, the corner stops calling the map "updated" and says how long
// its data has not moved. Not lower without checking a quiet tier at night.
const HUD_STALE_MS = 6 * 60 * 1000;

// ---- the fight log --------------------------------------------------
// What puts the crossed swords on a map tab. Kills are running totals for
// the week, so a busy map takes two readings apart in time; every standings
// refresh drops a snapshot here. The shared half is the kills sheet
// (KILLS_SHEET_ID in js/config.js).
const FIGHT_KEY = 'wvw-fight-v1';
const FIGHT_KEEP_MS = 40 * 60 * 1000;
const FIGHT_MIN_GAP_MS = 60 * 1000;
// The whole keep at one reading a minute: an open map rereads the history only after a gap or while counting from
// its own readings (js/maps.js, pullFresh), so a stall's start (killView's prevRun and window) is in this log alone.
const FIGHT_MAX_SAMPLES = FIGHT_KEEP_MS / FIGHT_MIN_GAP_MS;
// A sample older than this is not a baseline: a dead sheet's rows keep ageing
// and would give a plausible, meaningless rate.
const FIGHT_STALE_MS = 3 * 60 * 60 * 1000;

// Player kills per map, and only those: deaths also count everyone who
// died to a lord, a guard or a fall, which would lift an empty map.
function fightTotals(match) {
  const out = {};
  for (const m of (match && match.maps) || []) {
    let n = 0;
    for (const c of COLORS) n += Number((m.kills || {})[c] || 0);
    out[m.type] = n;
  }
  return out;
}

function readFightLog() {
  // Blocked storage throws rather than returning null.
  try {
    const raw = localStorage.getItem(FIGHT_KEY);
    const obj = raw ? JSON.parse(raw) : null;
    const out = {};
    if (!obj || typeof obj !== 'object' || Array.isArray(obj)) return out;
    for (const id of Object.keys(obj)) {
      if (!Array.isArray(obj[id])) continue;
      out[id] = obj[id].filter((s) => s && typeof s === 'object' && Number.isFinite(s.at)
        && s.n && typeof s.n === 'object');
    }
    return out;
  } catch { return {}; }
}

// The earliest logged reading of the match's week, under FIGHT_KEEP_MS old,
// with more kills on some map than `match` (the body is from before it), or 0.
// Lets fetchMatches catch a stale first body (js/api.js, matchesToReread).
// The log is writable by anything on this origin: malformed counts as no reading.
function fightLogAheadAt(match) {
  if (!match || typeof match.id !== 'string' || !matchIsLive(match)) return 0;
  const log = readFightLog();
  const list = Object.prototype.hasOwnProperty.call(log, match.id) ? log[match.id] : null;
  if (!Array.isArray(list)) return 0;
  const week = Date.parse(match.start_time);
  if (!Number.isFinite(week)) return 0;
  const now = steadyNow();
  const have = fightTotals(match);
  let first = 0;
  for (const s of list.slice(-FIGHT_MAX_SAMPLES)) {
    const at = s && typeof s === 'object' ? Number(s.at) : NaN;
    // Before the week began: last week's kills, or another match's after a relink.
    if (!Number.isFinite(at) || at < week || at > now || now - at > FIGHT_KEEP_MS) continue;
    const n = s.n && typeof s.n === 'object' ? s.n : null;
    if (!n || !Object.keys(have).some((t) => { const v = Number(n[t]); return Number.isFinite(v) && v > have[t]; })) continue;
    if (!first || at < first) first = at;
  }
  return first;
}

// The `at`s this page wrote before the first accepted clock reading, per match: they sit on this page's clock and move
// with it, like the bodies' `clockAt` (js/api.js). Another tab's samples and the history's are never listed.
const unmeasuredSamples = new Map();
function moveFightSamples(delta, measured) {
  if (delta) {
    const log = readFightLog();
    for (const [id, ats] of unmeasuredSamples) {
      for (const s of log[id] || []) {
        if (!ats.has(s.at)) continue;
        ats.delete(s.at);
        s.at += delta;
        if (!measured) ats.add(s.at);
      }
    }
    try { localStorage.setItem(FIGHT_KEY, JSON.stringify(log)); } catch { /* storage off */ }
  }
  if (measured) unmeasuredSamples.clear();
}

// `asked` is when the request went out; the sample is stamped with it, not with the write time (a sleeping
// computer would carry the waking-up time), or with the body's own date when that is earlier. Only bodies whose score
// rose are written (watched by this page, or dated by a copy): a first sight may be the lagging group's copy.
// Samples too close are declined.
function recordFightSamples(matches, asked) {
  const log = readFightLog();
  const now = steadyNow();
  const askedAt = asked - steadyClockLead;
  const seen = new Set();
  for (const match of matches) {
    if (!match || typeof match.id !== 'string' || !Array.isArray(match.maps)) continue;
    seen.add(match.id);
    // Ageing counts from the real now, not from `asked`. Samples sit on the server's time, like the history's.
    const kept = (log[match.id] || []).filter((s) => s && now - s.at <= FIGHT_KEEP_MS);
    const newest = newestMatches.get(match.id);
    const last = kept[kept.length - 1];
    // A body dated before the ask is written at that date: stamped with the ask, it would claim kills already counted.
    // Its totals are the kept body's: a later one (the other region's read) may have replaced the body offered here.
    // A negative gap (an answer overtaken by a later one, or a body read again) is refused too.
    const stamp = newest ? Math.min(askedAt, newest.at) : 0;
    if (newest && newest.rose && now - stamp <= FIGHT_KEEP_MS
      && (!last || stamp - last.at >= FIGHT_MIN_GAP_MS)) {
      kept.push({ at: stamp, n: fightTotals(newest.match) });
      // A date on the server's time (a copy's) does not move with the page's clock.
      if (!clockMeasured && (stamp === askedAt || stamp === newest.clockAt)) {
        if (!unmeasuredSamples.has(match.id)) unmeasuredSamples.set(match.id, new Set());
        unmeasuredSamples.get(match.id).add(stamp);
      }
    }
    log[match.id] = kept.slice(-FIGHT_MAX_SAMPLES);
  }
  // Unmentioned matches drop only once they age out: the maps popover records
  // one match at a time.
  for (const id of Object.keys(log)) {
    if (seen.has(id)) continue;
    const kept = log[id].filter((s) => s && now - s.at <= FIGHT_KEEP_MS);
    if (kept.length) log[id] = kept; else delete log[id];
  }
  try { localStorage.setItem(FIGHT_KEY, JSON.stringify(log)); } catch { /* storage off */ }
}


// The shared half of the fight log, taken whether or not anyone was looking:
// how a first-ever visitor learns which map is busy. Cached; asked again by an
// open map counting from its own readings (js/maps.js, pullFresh) and by keepKillSheet.
let killSheet = null;
let killSheetAt = 0;
let killSheetInFlight = null;

// A first-seen match is backdated to the history's newest line, only while the
// history itself is alive (a general freeze and a stopped trigger look alike).
// A body with fewer kills than that line is backdated either way.
const HISTORY_LIVE_MS = 10 * 60 * 1000;

function ageFromHistory(byMatch) {
  ageBehindHistory(byMatch, fightTotals);
  const now = steadyNow();
  let alive = false;
  for (const list of byMatch.values()) {
    const last = list && list[list.length - 1];
    if (last && now - last.at <= HISTORY_LIVE_MS) { alive = true; break; }
  }
  if (alive) ageFirstSightFromHistory(byMatch, HUD_STALE_MS, fightTotals);
}

// When the last read went out, answered or not: an open map counting from its own readings asks again by it
// (js/maps.js, pullFresh), and a failed read leaves killSheetAt where it was.
let killSheetAskedAt = 0;

// Reads in a row that failed in both sources. Then the history is asked again after KILLS_RETRY_MS, doubling each
// failure up to KILLS_SHEET_TTL_MS: a tab reopened before the network leaves the Hottest fight at
// "Counting since" until a read lands.
const KILLS_RETRY_MS = 15 * 1000;
let killSheetFailures = 0;
let killRetryTimer = 0;

// `maxAge`: how old the copy in hand may be. A copy is as old as its ask: an answer held by a frozen tab or a
// sleeping computer arrives old, and `killSheetAt` must not make it new.
async function getKillSheet(maxAge = KILLS_SHEET_TTL_MS) {
  if (killSheet && Date.now() - killSheetAt < maxAge) return killSheet;
  if (killSheetInFlight) return killSheetInFlight;
  const askedAt = Date.now();
  killSheetAskedAt = askedAt;

  killSheetInFlight = (async () => {
    try {
      let fromSheet = false;
      killSheet = await readOwnKills().catch(() => { fromSheet = true; return readKillSheet(); });
      killSheetAt = askedAt;
      ageFromHistory(killSheet);
      if (fromSheet) ageByScoreSum(killSheet);
      killSheetFailures = 0;
    } catch {
      // The local log still answers; only a cold visit loses out.
      if (!killSheet) killSheet = new Map();
      killSheetFailures++;
      clearTimeout(killRetryTimer);
      killRetryTimer = setTimeout(() => {
        const read = keepKillSheet();
        if (read) read.then(() => paintMapBadges());
      }, killSheetWait());
    }
    killSheetInFlight = null;
    return killSheet;
  })();
  return killSheetInFlight;
}

function killSheetWait() {
  return killSheetFailures ? Math.min(KILLS_RETRY_MS * 2 ** (killSheetFailures - 1), KILLS_SHEET_TTL_MS) : KILLS_SHEET_TTL_MS;
}

// The standings' reads of our copy enter the fight log at their own date, and
// readings past FIGHT_STALE_MS leave the count: with the tab visible the history is asked again once the last
// ask, answered or not, is KILLS_SHEET_TTL_MS old (killSheetWait after a failed read); hidden, never. Null when it
// does not ask; else getKillSheet's promise.
function keepKillSheet() {
  if (document.visibilityState !== 'visible' || Date.now() - killSheetAskedAt < killSheetWait()) return null;
  return getKillSheet();
}

// The tab or the network back after a failed read: asked at once.
function askKillSheetBack() {
  if (!killSheetFailures || document.visibilityState !== 'visible') return;
  getKillSheet().then(() => paintMapBadges());
}
document.addEventListener('visibilitychange', askKillSheetBack);
addEventListener('online', askKillSheetBack);

// One reading into the map both sources fill: match id to samples.
function addKillSample(by, at, id, counts, score) {
  if (!Number.isFinite(at) || !at || !id) return;
  const n = {};
  KILLS_MAP_ORDER.forEach((t, i) => { n[t] = Number(counts[i]) || 0; });
  if (!by.has(id)) by.set(id, []);
  const sample = { at, n };
  if (score !== undefined && score !== '' && Number.isFinite(Number(score))) sample.score = Number(score);
  by.get(id).push(sample);
}

// /api/kills carries no score sum; the sheet's eighth column does. A first-sight
// body is dated by the oldest line of its week with the same sum.
function ageByScoreSum(byMatch) {
  for (const [id, kept] of newestMatches) {
    if (kept.rose) continue;
    const week = Date.parse(kept.match.start_time);
    const sum = colorSum(kept.match.scores);
    const line = ((byMatch.get(id)) || []).find((s) => s.score === sum && !(s.at < week));
    // A line with fewer kills than the body dates its score alone.
    if (line && line.at < kept.at) dateKeptBack(kept, line.at, sumKills(line.n) >= kept.killTotal);
  }
}

function sortKillSamples(by) {
  for (const list of by.values()) list.sort((a, b) => a.at - b.at);
  return by;
}

// Rows as [at, match, Center, RedHome, BlueHome, GreenHome], the sheet's
// columns. An empty answer is a failure too, so the sheet is the fallback.
async function readOwnKills() {
  const data = await fetchOwnApi(OWN_KILLS_URL);
  const rows = data && data.rows;
  if (!Array.isArray(rows) || !rows.length) throw new Error('no rows');
  const by = new Map();
  for (const r of rows) {
    if (!Array.isArray(r) || r.length < 2 + KILLS_MAP_ORDER.length) continue;
    addKillSample(by, Number(r[0]), typeof r[1] === 'string' ? r[1] : '', r.slice(2));
  }
  if (!by.size) throw new Error('no usable rows');
  return sortKillSamples(by);
}

async function readKillSheet() {
  // Without a deadline a silent connection leaves killSheetInFlight pending
  // for every later caller.
  return fetchWithTimeout(KILLS_SHEET_URL, { cache: 'no-store' }, REQUEST_TIMEOUT_MS, async (res) => {
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const by = new Map();
    for (const r of parseCsv(await res.text())) {
      if (!r || r.length < 2 + KILLS_MAP_ORDER.length) continue;
      addKillSample(by, Number(r[0]), String(r[1] || ''), r.slice(2), r[7]);
    }
    return sortKillSamples(by);
  });
}

// Both halves as one sorted series, only the match's own week: kills restart
// at the reset, so last week's line would read as no fight.
function fightReadings(match) {
  const id = match && match.id;
  const local = readFightLog()[id] || [];
  const shared = (killSheet && killSheet.get(id)) || [];
  // Older than FIGHT_STALE_MS is dropped: better no swords than a stale rate.
  const week = Date.parse(match && match.start_time);
  const floor = Math.max(steadyNow() - FIGHT_STALE_MS, Number.isFinite(week) ? week : 0);
  return [...shared, ...local]
    .filter((s) => s && s.at >= floor)
    .sort((a, b) => a.at - b.at);
}

// A map the game zeroed mid-week: every reading since its last at half its high or more is below that half, enough
// of them for long enough (a group behind alternating comes back sooner), the body too. Per map, its first reading
// below.
const RESTART_MS = 30 * 60 * 1000;
const RESTART_READINGS = 5;

function killRestarts(readings, body, now = steadyNow()) {
  const out = {};
  for (const type in body) {
    let high = 0;
    for (const s of readings) high = Math.max(high, Number(s.n[type]) || 0);
    const half = high / 2;
    let last = -1;
    readings.forEach((s, i) => { if ((Number(s.n[type]) || 0) >= half) last = i; });
    const below = readings.slice(last + 1);
    if (last < 0 || !(Number(body[type]) < half) || below.length < RESTART_READINGS
      || now - readings[last].at < RESTART_MS) continue;
    out[type] = below[0].at;
  }
  return out;
}

// `high`, when kept, is a reading at its `at`: a page that kept the old counts may hold no other.
function killRestartedMaps(low, high) {
  const readings = fightReadings(low);
  const kept = newestMatches.get(low.id);
  if (kept && kept.match === high && Number.isFinite(kept.at)) {
    readings.push({ at: kept.at, n: fightTotals(high) });
    readings.sort((a, b) => a.at - b.at);
  }
  return Object.keys(killRestarts(readings, fightTotals(low)));
}

function fightSamples(match) {
  const readings = fightReadings(match);
  const from = killRestarts(readings, fightTotals(match));
  // Inside a week kills only rise, but for a zero: a reading below an earlier one on some map is a server group behind, its
  // counts older than its time, and as a base it would count hours of kills as minutes.
  const high = {};
  return readings
    .map((s) => {
      const gone = Object.keys(from).filter((t) => s.at < from[t] && t in s.n);
      if (!gone.length) return s;
      const n = { ...s.n };
      for (const t of gone) delete n[t];
      return { ...s, n };
    })
    .filter((s) => {
      if (Object.keys(s.n).some((t) => (Number(s.n[t]) || 0) < (high[t] || 0))) return false;
      for (const t in s.n) high[t] = Math.max(high[t] || 0, Number(s.n[t]) || 0);
      return true;
    });
}

const killCountingSince = new Map(); // match id -> when killView first found no window for it

// Silent past this, the corner says only how far the kill data goes.
const KILLS_QUIET_MS = 5.5 * 60 * 1000;
// A silence up to this long can still be one of the API's own kill steps plus
// the delay before this page learns of the next (js/api.js, LATEST_QUIET_MS +
// LATEST_GAP_MS). "Quiet map" and the late-kills warning (view.strange) start
// only past it.
const KILLS_STEP_MS = 9 * 60 * 1000;
// "Quiet map" is claimed only when the API is known to be moving: this page
// saw the match's score go up within this long. A stopped API looks like a
// quiet map from outside.
const KILLS_ALIVE_MS = 3 * 60 * 1000;
// Past KILLS_STEP_MS plus the time the match takes to make this many kills at
// its own pace, silence means late kills, not a quiet map.
const KILLS_LATE_KILLS = 15;
// A step after more than this of still kills is the source catching up: when
// it happened is unknown, so no swords until the next step...
const KILLS_CATCHUP_MS = 10 * 60 * 1000;
// ...unless the stall was no longer than this and the jump spread over the
// longer of window and stall still reaches HOT_FLOOR per 10 min.
const KILLS_CATCHUP_MAX_MS = 20 * 60 * 1000;

function sumKills(n) {
  let t = 0;
  for (const k in n) t += Number(n[k]) || 0;
  return t;
}

// Each map's kills at their highest in `body` and the readings: inside a week
// kills only rise, so that is the newest count of each.
function killHighs(body, list) {
  const out = {};
  for (const type in body) {
    let high = Number(body[type]) || 0;
    for (const s of list) high = Math.max(high, Number(s.n[type]) || 0);
    out[type] = high;
  }
  return out;
}

// Which map is busy and how much the corner may say: the corner, the swords
// and the badge all read this, so they cannot part. `types`: the maps to pick
// from, in tie order. The window aims at 10 min back, within 8 to 15; the rates' span is it, or a longer stall.
const HOT_WANT_MS = 10 * 60 * 1000;
const WINDOW_MIN_MS = 8 * 60 * 1000;
const WINDOW_MAX_MS = 15 * 60 * 1000;
const HOT_NOW_MS = 60 * 1000;  // a kept body this fresh paints the swords without waiting for the read
const HOT_FLOOR = 50;      // kills per ten minutes: a real fight, not API noise
// A fight under HOT_BIG per 10 min keeps its swords through HOT_SMALL_WANT_MS of silence, not HOT_WANT_MS:
// longer lights too many that have ended; shorter blinks them out between the API's own steps.
const HOT_BIG = 75;
const HOT_SMALL_WANT_MS = 7 * 60 * 1000;
// Kills per 10 min on one map past which the window spans a source catching up (a group that moved hours behind,
// then the present), not a fight: no count and no swords until the window has passed the jump.
const KILLS_CEILING = 1000;

function killView(match, types, now = steadyNow()) {
  const view = { clock: 0, atLeast: false, silence: 0, prevRun: Infinity, rates: null, pace: 0,
    strange: false, frozen: false, alive: false, hot: null, lit: [], jumpHeld: false, noWindow: 'data', counting: null, long: false, longOk: false, gap: null, stall: 0, stallFrom: 0, stopFrom: 0, still: false, upTo: 0, high: null };
  // Nothing is claimed on a match that is not running.
  if (!match || !matchIsLive(match)) return view;
  const rose = matchScoreRoseAt(match.id);
  view.frozen = now - rose > HUD_STALE_MS;
  const kept = newestMatches.get(match.id);
  view.alive = !!kept && !!kept.rose && now - kept.at <= KILLS_ALIVE_MS;

  // `clock`: when the kills last moved, the time of the first reading (shared history, this browser's log, or the
  // body in hand) whose total over the four maps reached the newest total. The body counts from when its total came
  // (keepNewestMatch, js/api.js), not from when someone looked.
  const list = fightSamples(match);
  const body = fightTotals(match);
  const bodyTotal = sumKills(body);
  const series = list.map((s) => ({ at: s.at, total: sumKills(s.n) }));
  const listTop = series.reduce((m, s) => Math.max(m, s.total), 0);
  const killsAt = kept && kept.killTotal === bodyTotal ? kept.killsAt : undefined;
  const unread = !series.length || bodyTotal > listTop;
  // A reading holding the body's total may be later than the body that brought it, itself too close to the last to be
  // written. Before the oldest reading the body adds nothing: "the kill history goes back to" names that reading.
  if (unread || (bodyTotal === listTop && killsAt > series[0].at)) {
    // With no reading of its total, a body's kills are as old as its score: one body carries both.
    series.push({ at: unread ? Math.min(killsAt ?? rose, rose) : killsAt, total: bodyTotal });
    series.sort((a, b) => a.at - b.at);
  }
  view.high = killHighs(body, list);
  const top = Math.max(bodyTotal, listTop);
  const first = series.findIndex((s) => s.total >= top);
  view.clock = series[first].at;
  view.atLeast = first === 0;
  view.silence = Math.max(0, now - view.clock);
  if (first > 0) {
    const before = series[first - 1].total;
    view.prevRun = view.clock - series.find((s) => s.total >= before).at;
  }

  let base = null;
  // The window's rates before a stall spreads them: jumpHeld asks whether the jump counted whole would light.
  let rawPer = null;
  for (const s of list) {
    const back = view.clock - s.at;
    if (back < WINDOW_MIN_MS || back > WINDOW_MAX_MS) continue;
    if (!base || Math.abs(back - HOT_WANT_MS) < Math.abs(view.clock - base.at - HOT_WANT_MS)) base = s;
  }
  if (!base) {
    for (const s of list) if (s.at <= view.clock - HOT_WANT_MS) base = s;
  }
  if (!base) {
    const start = Date.parse(match.start_time);
    // Right after the reset or a relink there is nothing earlier to count from.
    if (Number.isFinite(start) && view.clock - start < WINDOW_MAX_MS + HOT_WANT_MS) view.noWindow = 'reset';
    else if (view.atLeast && list.length && list[list.length - 1].at - view.clock >= HOT_WANT_MS) {
      // Every reading holds the newest total for 10 minutes or more: the last
      // kill came before the oldest, when is unknown.
      killCountingSince.delete(match.id);
      view.still = true;
      view.upTo = list[list.length - 1].at;
      view.rates = { per: new Map(Object.keys(body).map((type) => [type, 0])), span: HOT_WANT_MS };
    } else {
      // Mid-week with no history to lean on: this page's own readings fill in.
      if (!killCountingSince.has(match.id)) killCountingSince.set(match.id, now);
      const since = Math.min(killCountingSince.get(match.id), list.length ? list[0].at : now);
      view.counting = { since, ready: since + HOT_WANT_MS };
    }
  } else {
    killCountingSince.delete(match.id);
    const span = view.clock - base.at;
    // A still run past KILLS_CATCHUP_MS that ends inside the window: its kills arrived as one jump, so the count
    // spans a stop that began where the run did, whatever the last step's own length.
    let runFrom = series[0].at;
    for (let i = 1; i < series.length; i++) {
      if (series[i].total === series[i - 1].total) continue;
      // `stall`: the stop, longer than the window, that a jump inside the window ended (only one can), from `stallFrom`.
      if (series[i].at > base.at && series[i].at - runFrom > span) {
        view.stall = series[i].at - runFrom;
        view.stallFrom = runFrom;
      }
      if (series[i].at > base.at && series[i].at - runFrom > KILLS_CATCHUP_MS) {
        if (!view.stopFrom) view.stopFrom = runFrom;
      }
      runFrom = series[i].at;
    }
    const per = new Map();
    let moved = 0;
    for (const type in body) {
      const d = Math.max(0, view.high[type] - (Number(base.n[type]) || 0));
      moved += d;
      per.set(type, d * (600000 / span));
    }
    if (![...per.values()].some((n) => n > KILLS_CEILING)) {
      view.long = span > WINDOW_MAX_MS;
      // A long window still counts for the swords up to the catch-up limit: the rates are per 10 min.
      view.longOk = view.long && span <= KILLS_CATCHUP_MAX_MS;
      const next = list.find((s) => s.at > base.at);
      view.gap = { from: base.at, to: next ? Math.min(next.at, view.clock) : view.clock };
      view.rates = { per, span };
      view.pace = moved / (span / 60000);
      // A stall longer than the window made all its
      // kills for as long as the window holds the jump that ended it: rates and span are from the stall's start,
      // so the corner, the tab, the swords and the Hottest fight say one pace, and it does not jump with each step.
      if (view.stall) {
        const since = view.clock - view.stallFrom;
        rawPer = per;
        view.rates = { per: new Map([...per].map(([type, n]) => [type, n * (span / since)])), span: since };
      }
    }
  }
  if (view.pace > 0) {
    view.strange = view.silence > KILLS_STEP_MS + (KILLS_LATE_KILLS / view.pace) * 60000;
  }

  const catching = view.stall > KILLS_CATCHUP_MS;
  if (view.rates && (!view.long || view.longOk) && !view.strange && !view.frozen && view.silence <= HOT_WANT_MS) {
    const canLight = !catching || view.stall <= KILLS_CATCHUP_MAX_MS;
    const pick = types || MAP_PANEL_ORDER.filter((t) => (match.maps || []).some((m) => m.type === t));
    let bestN = 0;
    let rawBest = 0;
    const sizes = new Map();
    // A strict win, so a tie keeps the first map and the swords do not flip.
    for (const type of pick) {
      const n = view.rates.per.get(type) || 0;
      rawBest = Math.max(rawBest, (rawPer || view.rates.per).get(type) || 0);
      sizes.set(type, n);
      if (canLight && n > bestN) { bestN = n; view.hot = type; }
    }
    // The size is the one the floor reads, spread over the stall.
    const lights = (n) => n >= HOT_FLOOR && (n >= HOT_BIG || view.silence <= HOT_SMALL_WANT_MS);
    if (!lights(bestN)) view.hot = null;
    // Every map past the same floor wears swords; with none lit for the busiest, none is.
    if (view.hot) view.lit = pick.filter((type) => lights(sizes.get(type)));
    // True when the jump would light the swords were it not for the stall.
    view.jumpHeld = catching && !view.hot && lights(rawBest);
  }
  return view;
}

// The kills corner's looks (js/maps.js, paintKills), which the highlights read too. `isStale`: the score has not
// risen for HUD_STALE_MS. odd: the data stopped (the game's API behind, or the map frozen); old: no new kills past
// KILLS_QUIET_MS, or odd; unproven: old with no proof yet that the map is quiet rather than the API behind.
function killLook(view, isStale) {
  const odd = !!view.clock && (isStale || !!view.strange);
  const old = !!view.clock && (odd || view.silence > KILLS_QUIET_MS);
  return { odd, old, unproven: old && !odd && (!view.alive || view.silence <= KILLS_STEP_MS) };
}

// killView's pick and window, under the name the tab and the badge call.
function hotMapOf(match, types) {
  const view = killView(match, types);
  return { hot: view.hot, rates: view.rates, view };
}


// ---- what happened while the data was away -----------------------------
// A summary tops the maps' right-hand column after a "pause" (no new body for
// over MISSED_AWAY_MS while the page kept asking) or a "return" (tab hidden
// that long): the body before the gap against the first after it, as chips and
// kills (missedView). Every body passes through missedMatchOffered, called from
// keepNewestMatch in api.js.
const MISSED_SHOW_MS = 10 * 60 * 1000;      // the summary stays this long after the data came back
const MISSED_RING_MS = 7 * 1000;            // four pulses of the ring (css/maps.css)
const MISSED_ASLEEP_MS = 3 * 60 * 1000;     // no read for this long: the page was not asking (a laptop asleep)
// The corner's own window: an absence no longer than it is what the corner
// already counts, and a summary of it would read as a map without kills.
const MISSED_AWAY_MS = HOT_WANT_MS;
const MISSED_RETURN_WAIT_MS = 2 * 60 * 1000;
// On a return to the tab, the open map's first read that gets nothing asks once more this much later
// (js/maps.js, pullFresh): the poll alone would leave the corner and the summary a whole MAP_REFRESH_MS behind.
const RETURN_RETRY_MS = 5 * 1000;
const MISSED_CHANGES_MAX = 40;
const MISSED_CHIPS_WIDE = 4;   // per map
const MISSED_CHIPS_NARROW = 3;
const MISSED_NARROW = '(max-width: 480px)';
const MISSED_SHORT_NAME = Object.freeze({ 'Stonemist Castle': 'SM' });
const MISSED_MAP_TINT = Object.freeze({ RedHome: 'red', BlueHome: 'blue', GreenHome: 'green' });
const MISSED_NO_FLIP = new Set(['Ruins', 'Spawn']);

const missedLastOffer = new Map();   // match id -> ms of the last body offered
const missedNotes = new Map();       // match id -> the summary
const missedRings = new Map();       // match id -> { ids: Set, until }
let missedHidden = null;             // { at, bodies } while the tab is hidden
let missedReturn = null;             // { since, answered, bodies } until each match answers once
let returnRetryOwed = false;         // from the tab shown until a body ahead lands or the retry is taken
let missedOpen = null;               // { matchId, trigger } of the maps popover

const missedOwner = (s) => {
  const c = String(s || '').toLowerCase();
  return COLORS.includes(c) ? c : 'neutral';
};
const missedMaps = (m) => (m && Array.isArray(m.maps) ? m.maps : []);
const missedObjectives = (map) => (map && Array.isArray(map.objectives) ? map.objectives : []);
const missedKillTotal = (m) => missedMaps(m).reduce((n, map) => n + colorSum(map && map.kills), 0);

// The game stamps every objective of a map with the second the map opened, with
// no capture; that stamp is the map's oldest last_flipped, shared by at least this many.
const OPENING_STAMP_MIN = 3;
// The opening stamp of one map's objectives, or NaN.
function openingStamp(map) {
  let min = Infinity, n = 0;
  for (const o of missedObjectives(map)) {
    const at = Date.parse(o && o.last_flipped);
    if (!Number.isFinite(at)) continue;
    if (at < min) { min = at; n = 1; } else if (at === min) n++;
  }
  return n >= OPENING_STAMP_MIN ? min : NaN;
}

function missedMapOpenFor(matchId) {
  return !!missedOpen && missedOpen.matchId === matchId && activeTrigger === missedOpen.trigger
    && document.visibilityState === 'visible';
}

// Every objective whose owner differs between the two bodies, by map.
function missedOwnerChanges(before, after) {
  const was = new Map();
  for (const map of missedMaps(before)) for (const o of missedObjectives(map)) if (o) was.set(o.id, o);
  const out = [];
  for (const map of missedMaps(after)) {
    for (const o of missedObjectives(map)) {
      const p = o && was.get(o.id);
      if (!p || typeof o.id !== 'string' || MISSED_NO_FLIP.has(o.type)) continue;
      const from = missedOwner(p.owner);
      const to = missedOwner(o.owner);
      if (from !== to) out.push({ id: o.id, map: map.type, type: o.type, from, to, flipped: Date.parse(o.last_flipped) });
    }
  }
  return out;
}

// The kills moved, or an objective changed hands or was flipped back.
function missedBodyChanged(a, b) {
  if (missedKillTotal(a) !== missedKillTotal(b)) return true;
  const was = new Map();
  for (const map of missedMaps(a)) for (const o of missedObjectives(map)) if (o) was.set(o.id, o);
  for (const map of missedMaps(b)) {
    for (const o of missedObjectives(map)) {
      const p = o && was.get(o.id);
      if (p && (p.owner !== o.owner || p.last_flipped !== o.last_flipped)) return true;
    }
  }
  return false;
}

function missedRingFor(matchId, changes) {
  if (!changes.length || !missedMapOpenFor(matchId)) return;
  missedRings.set(matchId, { ids: new Set(changes.map((c) => c.id)), until: Date.now() + MISSED_RING_MS });
}

// The ring's end on an objective of an open map, or 0.
function missedRingUntil(matchId, objId) {
  const ring = missedRings.get(matchId);
  return ring && ring.until > Date.now() && ring.ids.has(objId) ? ring.until : 0;
}

// When the kills between two bodies were made, from the data and not from this
// page's clock: the start is when the history (the shared rows and this
// browser's log) first showed the total of the body before; the end, when it
// first showed the total of the body after, or `back` for a body the history
// has not seen. The body before happened between the reading just under its
// total and the one that reached it: the start is sure when that total is
// exact, the two readings are close, or the page's own time is close. Without
// a reading under it (the oldest there is) or with a wide gap and an old body,
// the start is only an upper bound: sure is false and the text says "since
// before". Never later than the page's own `since`.
// And never later than the oldest `last_flipped` among the objectives listed
// (`changes`): that is the game's own time for the flip, so a body that was old
// when the tab hid or the API stalled cannot leave a listed flip outside the
// period written. When that flip is older than what the history proves, the
// start is the flip itself and it is sure: the time is exact data, not a bound.
// A time that is not a number, or past `end`, says nothing and is skipped.
// The end is likewise never earlier than the newest of those flips.
// The history's rows bound when a total first showed: within this of the
// page's own reading, or this close to the row before it, the start is fixed.
const MISSED_BOUND_MS = 3 * 60 * 1000;

function missedPeriod(before, after, since, back, changes = [], prior = null) {
  const need = missedKillTotal(before);
  const got = missedKillTotal(after);
  const list = fightSamples(after);
  const total = (s) => sumKills(s.n);
  const i = list.findIndex((s) => total(s) >= need);
  let start = since;
  let sure = false;
  if (i >= 0) {
    start = Math.min(since, list[i].at);
    sure = i > 0 && (total(list[i]) === need || list[i].at - list[i - 1].at <= MISSED_BOUND_MS
      || list[i].at >= since - MISSED_BOUND_MS);
  }
  // A rebuild (`prior`: the period it replaces) reads a log that has aged: a start proven before stays, unless the
  // readings now show an earlier one.
  if (prior && prior.sure && prior.start <= start) { start = prior.start; sure = true; }
  let oldest = Infinity;
  let newest = -Infinity;
  for (const c of changes) {
    if (!Number.isFinite(c.flipped) || c.flipped > back) continue;
    oldest = Math.min(oldest, c.flipped);
    newest = Math.max(newest, c.flipped);
  }
  if (oldest < start) { start = oldest; sure = true; }
  let end = back;
  if (got > need) {
    const j = list.findIndex((s) => total(s) === got && s.at > start);
    if (j >= 0) end = Math.min(back, list[j].at);
  }
  // The history may show the new total before a listed flip happened (its
  // rows are 30 to 60 s apart): the end is never before the newest of them.
  return { start, end: Math.max(end, newest), sure };
}

// A summary over this long is born folded: a list of hours reads as the
// map as it stands, so it opens only when asked.
const MISSED_FOLD_MS = 2 * 60 * 60 * 1000;

// From the summary's start to the return: over this (exactly this still shows) there is no summary, only the map as it stands.
const MISSED_GONE_MS = 24 * 60 * 60 * 1000;

function missedMakeNote(before, after, since, back, kind, endAt = back, prior = null) {
  const all = missedOwnerChanges(before, after);
  const flippedAt = (c) => (Number.isFinite(c.flipped) ? c.flipped : -Infinity);
  const newest = new Set([...all].sort((a, b) => (flippedAt(b) - flippedAt(a)) || 0).slice(0, MISSED_CHANGES_MAX));
  const listed = all.filter((c) => newest.has(c));
  const name = (c) => {
    const id = COLORS.includes(c) ? matchTeamId(after, c) : null;
    return id ? getTeamName(id) : 'Neutral';
  };
  for (const c of listed) { c.toName = name(c.to); c.fromName = name(c.from); }
  // The start is fixed here: the readings that prove it can age out of this
  // browser's log moments later.
  const period = missedPeriod(before, after, since, endAt, listed, prior);
  if (back - period.start > MISSED_GONE_MS) { missedNotes.delete(after.id); return null; }
  const note = { kind, back, before, rawSince: since, after, endAt, listed, period,
    until: back + MISSED_SHOW_MS, open: false, wideOpen: true, moreMaps: new Set(),
    get since() { return missedView(note).since; },
    get end() { return missedView(note).end; },
    get sure() { return missedView(note).sure; },
    get changes() { return missedView(note).changes; },
    get kills() { return missedView(note).kills; },
    get perMap() { return missedView(note).perMap; } };
  missedNotes.set(after.id, note);
  const view = missedView(note);
  if (view.end - view.since > MISSED_FOLD_MS) note.wideOpen = false;
  if (endAt === back) missedRingFor(after.id, view.changes);
  return note;
}

// What the summary says now: the history moves under it without a new body.
// The end is the map corner's own (killView's clock and per-map highs), so the
// two count to the same point; only the start differs. The kills count from
// each map's higher of the body before and the readings at or before the start.
function missedView(note) {
  const { before, after, endAt, listed, period } = note;
  const kept = newestMatches.get(after.id);
  const body = kept && kept.match.start_time === after.start_time
    && missedKillTotal(kept.match) > missedKillTotal(after) ? kept.match : after;
  const corner = killView(body);
  const start = period.start;
  const end = Math.max(corner.clock, start,
    ...listed.map((c) => (c.flipped <= endAt ? c.flipped : -Infinity)));

  const list = fightSamples(after);
  const base = killHighs(fightTotals(before), list.filter((s) => s.at <= start));
  const high = { ...corner.high };   // a week that has just ended gives clock 0 and no high: no kills, the end at the start
  const order = Object.keys(MAP_TAB_NAME);
  const perMap = Object.keys(high)
    .map((type) => ({ type, n: Math.max(0, high[type] - (Number(base[type]) || 0)) }))
    .filter((m) => m.n > 0)
    .sort((a, b) => order.indexOf(a.type) - order.indexOf(b.type));
  const kills = perMap.reduce((n, m) => n + m.n, 0);
  return { since: start, end, sure: period.sure, changes: listed, perMap, kills };
}

// A newer body while the summary is up (the first answer after a gap may come
// from the server group that is behind): the same body before, against this
// one, so the kills and the end follow the newest data (a proven start stays). What the reader
// opened or folded stays, and so does the time it goes away.
function missedRefreshNote(match, now) {
  const note = missedNoteFor(match.id);
  if (!note || !note.before || !missedBodyChanged(note.after, match)) return false;
  const old = note;
  const fresh = missedMakeNote(old.before, match, old.rawSince, old.back, old.kind, now, old.period);
  if (!fresh) return true;
  Object.assign(fresh, { until: old.until, held: old.held, open: old.open, wideOpen: old.wideOpen, moreMaps: old.moreMaps });
  return true;
}

// Called by keepNewestMatch with every body offered and the one kept before it.
function missedMatchOffered(match, kept) {
  const now = steadyNow();   // the summary runs on the server's clock, like the bodies' `at`, the samples and the flips
  const keptAt = kept ? kept.at : 0;
  const lastOffer = missedLastOffer.get(match.id) || 0;
  missedLastOffer.set(match.id, now);
  // Only a body ahead of the one kept: our copy stuck with the game's read failing still owes the retry.
  if (!kept || matchIsBehind(kept.match, match)) returnRetryOwed = false;
  if (!kept || matchIsBehind(match, kept.match)) return;
  if (match.start_time !== kept.match.start_time || !matchIsLive(match)) return;
  // The wait counts from the first answer after the return: reads that fail meanwhile do not spend it.
  if (missedReturn && !missedReturn.answered) missedReturn.answered = now;
  if (missedReturn && now - missedReturn.answered > MISSED_RETURN_WAIT_MS) missedReturn = null;
  if (missedReturn && missedReturn.bodies.has(match.id)) {
    const before = missedReturn.bodies.get(match.id);
    missedReturn.bodies.delete(match.id);
    if (before.start_time === match.start_time && missedBodyChanged(before, match)) {
      missedMakeNote(before, match, missedReturn.since, now, 'return');
      return;
    }
  }
  if (now - keptAt > MISSED_AWAY_MS && lastOffer > keptAt && now - lastOffer < MISSED_ASLEEP_MS
      && missedBodyChanged(kept.match, match)) {
    missedMakeNote(kept.match, match, keptAt, now, 'pause');
    return;
  }
  if (missedRefreshNote(match, now)) return;
  // Any other update: the ring alone, on what changed hands under your eyes.
  missedRingFor(match.id, missedOwnerChanges(kept.match, match));
}

function missedOnVisibility() {
  if (document.visibilityState === 'hidden') {
    missedHidden = { at: steadyNow(), bodies: new Map([...newestMatches].map(([id, k]) => [id, k.match])) };
    return;
  }
  if (missedHidden && steadyNow() - missedHidden.at > MISSED_AWAY_MS) {
    missedReturn = { since: missedHidden.at, answered: 0, bodies: missedHidden.bodies };
  }
  missedHidden = null;
  returnRetryOwed = true;
}
document.addEventListener('visibilitychange', missedOnVisibility);

// True once per return, for the first read of it that got nothing (js/maps.js, pullFresh).
function returnRetryTake() {
  const owed = returnRetryOwed;
  returnRetryOwed = false;
  return owed;
}

// A click on an objective of the map folds the summary on every width, so the
// objective's tab has the room; it stays folded until the reader opens it.
function missedFold(matchId) {
  const note = missedNotes.get(matchId);
  if (note) { note.open = false; note.wideOpen = false; }
}

// `note.held` (set by each paint of the box): the reader has the mouse over it
// or the focus in it, so the ten minutes wait. A turned week never waits, its
// summary would be wrong, and neither does one whose week has ended (the next
// is not published yet). Every body offered asks too (missedRefreshNote), so
// the flag lives on the note, not in the caller.
function missedNoteFor(matchId) {
  const note = missedNotes.get(matchId);
  const kept = newestMatches.get(matchId);
  const turned = note && kept && kept.match.start_time !== note.after.start_time;
  const over = note && !matchIsLive(note.after);
  if (note && (turned || over || (!note.held && steadyNow() > note.until))) { missedNotes.delete(matchId); return null; }
  return note || null;
}

// ---- loading js/maps.js ---------------------------------------------------
// One request, shared by the start after the standings and a click. A download that fails
// is forgotten, so the next try asks again; a file that loaded is never
// inserted twice (its top-level declarations would throw).
const MAPS_SCRIPT = 'js/maps.js';
let mapsScriptLoad = null;

function loadMapsScript() {
  if (typeof fillTierMaps === 'function') return Promise.resolve();
  if (!mapsScriptLoad) {
    mapsScriptLoad = new Promise((resolve, reject) => {
      const s = document.createElement('script');
      s.src = MAPS_SCRIPT;
      s.onload = () => (typeof fillTierMaps === 'function' ? resolve() : reject(new Error('maps.js has no fillTierMaps')));
      s.onerror = () => {
        s.remove();
        mapsScriptLoad = null;
        reject(new Error('maps.js did not load'));
      };
      document.head.appendChild(s);
    });
  }
  return mapsScriptLoad;
}

function showMapsLoading(el) {
  const loading = hintLine('');
  loading.innerHTML = '<span class="spinner"></span>Loading maps…';
  el.appendChild(loading);
}

async function toggleTierMaps(match, regionName, tierNum, triggerEl) {
  const popover = openPopover(triggerEl, `${regionName} Tier ${tierNum} maps`, showMapsLoading, 'info-popover--maps');
  if (!popover) return; // it was already open; openPopover just closed it

  // Four maps and a detail panel do not fit in an anchored popover, so
  // this one opens the way the guild list looks once expanded.
  setPopoverExpanded(popover, triggerEl, true);
  await fillWhenLoaded(popover, match, regionName, tierNum, triggerEl);
}

// With maps.js already in, the opening goes on in the same click.
async function fillWhenLoaded(popover, match, regionName, tierNum, triggerEl) {
  if (typeof fillTierMaps !== 'function') {
    try {
      await loadMapsScript();
    } catch {
      if (activePopover !== popover) return;
      popover.textContent = '';
      const msg = hintLine("Couldn't load the maps right now. ");
      msg.appendChild(buildRetryButton((e) => {
        // Kept from the document's handler, which would take the detached
        // button for a click outside and close the popover.
        e.stopPropagation();
        popover.textContent = '';
        showMapsLoading(popover);
        fillWhenLoaded(popover, match, regionName, tierNum, triggerEl);
      }));
      popover.appendChild(msg);
      return;
    }
    // Closed while loading. The trigger is not enough: closed and opened
    // again, the same button holds a new popover, and this one is gone.
    if (activePopover !== popover) return;
  }
  await fillTierMaps(popover, match, regionName, tierNum, triggerEl);
}

// The match each tier button opens and paints its badge from: the one it
// was built with, until a score written into its card in place
// (patchStandingMatch) gives it the new one. A WeakMap: a board built again
// drops the old buttons.
const tierMapButtons = new WeakMap();
let mapBadgesAsked = false;

// The newest body the page holds for the match (keepNewestMatch). The badge
// and the open map's tabs both judge this one, or they part: the button's
// own body is up to five minutes older than the map's.
function newestBodyOf(match) {
  const kept = match && newestMatches.get(match.id);
  return kept ? kept.match : match;
}

function paintMapBadge(btn) {
  const info = tierMapButtons.get(btn);
  const { regionName, tierNum } = info;
  const match = newestBodyOf(info.match);
  const types = MAP_PANEL_ORDER.filter((t) => (match.maps || []).some((m) => m.type === t));
  const { hot } = hotMapOf(match, types);
  const had = btn.querySelector('.tier-map-badge');
  const name = hot ? (MAP_TAB_NAME[hot] || hot) : '';
  btn.setAttribute('aria-label', `Show the live map for ${regionName} Tier ${tierNum}` + (name ? ` \u2014 busiest: ${name}` : ''));
  btn.title = `Live map \u00b7 ${regionName} Tier ${tierNum}` + (name ? ` \u00b7 busiest: ${name}` : '');
  btn.classList.toggle('has-badge', !!hot);
  if (!hot) { if (had) had.remove(); return; }
  if (had) return;
  const badge = document.createElement('span');
  badge.className = 'tier-map-badge';
  const im = document.createElement('img');
  im.src = 'assets/icons/Event_Swords.webp';
  im.alt = '';
  im.width = 11;
  im.height = 11;
  badge.appendChild(im);
  btn.appendChild(badge);
}

// Every tier button on the page, or only those of one match (a server card
// carries one too).
function paintMapBadges(matchId) {
  for (const btn of document.querySelectorAll('.tier-map-btn')) {
    const info = tierMapButtons.get(btn);
    if (info && (!matchId || info.match.id === matchId)) paintMapBadge(btn);
  }
  if (!matchId && typeof paintHighlights === 'function') paintHighlights(); // js/highlights.js, once loaded
}

// Once, after the first standings: the badge needs the shared history.
// Then repainted every 30 s from what the page holds - the rate's window
// moves and the data ages without a new reading - with no request of its
// own; the history is kept up by keepMapBadges.
// Started here, so one timer however many times the table is rebuilt.
// Also where js/maps.js is first asked for: right away, not when the
// browser is idle, because the ember canvas keeps it from ever being idle
// and a click soon after the standings would wait on the whole download.
function primeMapBadges() {
  if (mapBadgesAsked) return;
  mapBadgesAsked = true;
  loadMapsScript().catch(() => { /* the click asks again */ });
  getKillSheet().then(() => {
    paintMapBadges();
    setInterval(() => paintMapBadges(), MAP_REFRESH_MS);
  });
}

// After each answer of the standings (js/standings.js): only then, so the history read dates the bodies just
// taken in (ageFromHistory); a read ahead of a return's bodies leaves them dated at the return. No standings
// load starts while a popover is open (refreshStandings), so an open map asks on its own terms (js/maps.js, pullFresh).
function keepMapBadges() {
  const read = keepKillSheet();
  if (read) read.then(() => paintMapBadges());
}

// The first map's terrain picture, asked for when the mouse reaches a map
// button or it takes focus, so it is in the cache by the click. The same URL
// fillTierMaps asks for, so the <image> finds it there. MAP_IMAGE lives in
// js/maps.js: if that is not in yet, the picture waits for it.
const mapPicturesAsked = new Set();

function askFirstMapPicture(btn) {
  const info = tierMapButtons.get(btn);
  if (!info) return;
  // The same connection test as the terrain warm-up in js/maps.js.
  const conn = navigator.connection;
  if (conn && (conn.saveData || /(^|-)2g$/.test(conn.effectiveType || ''))) return;
  const maps = newestBodyOf(info.match).maps || [];
  const type = MAP_PANEL_ORDER.find((t) => maps.some((m) => m.type === t));
  const first = maps.find((m) => m.type === type);
  if (!first) return;
  const ask = () => {
    const pic = MAP_IMAGE[first.id];
    if (!pic || mapPicturesAsked.has(pic.lite)) return;
    mapPicturesAsked.add(pic.lite);
    new Image().src = pic.lite;
  };
  if (typeof MAP_IMAGE !== 'undefined') ask();
  else loadMapsScript().then(ask, () => { /* the click asks again */ });
}

document.addEventListener('pointerover', (e) => {
  const btn = e.pointerType === 'mouse' && e.target.closest && e.target.closest('.tier-map-btn');
  if (btn) askFirstMapPicture(btn);
});
document.addEventListener('focusin', (e) => {
  const btn = e.target.closest && e.target.closest('.tier-map-btn');
  if (btn) askFirstMapPicture(btn);
});

function buildTierMapButton(match, regionName, tierNum) {
  const btn = document.createElement('button');
  btn.type = 'button';
  btn.className = 'icon-btn tier-map-btn tier-action';
  btn.setAttribute('aria-label', `Show the live map for ${regionName} Tier ${tierNum}`);
  btn.title = `Live map · ${regionName} Tier ${tierNum}`;
  markPopoverTrigger(btn);
  // The folded map. No miniature of the territory: four coloured patches
  // at this size read as a badge, not a map. The dot does the same job as
  // the zigzag: the zigzag says the sheet is folded, the dot says something
  // is drawn on it. Word first, glyph after, matching the server cards.
  btn.innerHTML = '<span class="tier-map-label">Maps</span>' +
    '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg">' +
    '<g stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">' +
    '<path d="M3 6.5 9 3l6 3.5 6-3.5v14.5l-6 3.5-6-3.5-6 3.5Z"/>' +
    '<path d="M9 3v14.5M15 6.5V21"/>' +
    '</g>' +
    '<circle cx="12" cy="9.2" r="1.6" fill="currentColor"/>' +
    '</svg>';
  btn.addEventListener('click', (e) => {
    e.stopPropagation();
    toggleTierMaps(tierMapButtons.get(btn).match, regionName, tierNum, btn);
  });
  tierMapButtons.set(btn, { match, regionName, tierNum });
  paintMapBadge(btn);
  return btn;
}
