'use strict';
// GW2 API: every request to api.guildwars2.com goes through fetchJson (timeout, retry on 429) and the caches that keep a run from asking twice.

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

// Retry-After may be seconds or an HTTP date; the wait is capped, the next refresh retries.
const RETRY_AFTER_FALLBACK_MS = 1500;
const RETRY_AFTER_MAX_MS = 30000;

function retryAfterMs(header) {
  if (!header) return RETRY_AFTER_FALLBACK_MS;
  const seconds = Number(header);
  const ms = Number.isFinite(seconds) ? seconds * 1000 : Date.parse(header) - Date.now();
  if (!Number.isFinite(ms) || ms <= 0) return RETRY_AFTER_FALLBACK_MS;
  return Math.min(ms, RETRY_AFTER_MAX_MS);
}

// `read(res)` runs under the deadline too: the timer is cleared only when it settles, so a stalled body aborts.
async function fetchWithTimeout(url, options, ms, read) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), ms);
  try {
    return await read(await fetch(url, { ...options, signal: controller.signal }));
  } finally {
    clearTimeout(timer);
  }
}

/**
 * 429, 5xx and network failures are tried again; any other 4xx is not, since a retry gives the same. The API does not
 * expose Retry-After across origins, so in a browser a 429 waits RETRY_AFTER_FALLBACK_MS.
 */
async function fetchJson(url, attempt = 0, cacheMode = 'no-store', timeoutMs = REQUEST_TIMEOUT_MS, onHeaders = null) {
  let waitMs = null;   // set when the answer asks for another try
  try {
    const body = await fetchWithTimeout(url, { cache: cacheMode }, timeoutMs, async (res) => {
      if (res.status === 429 && attempt < MAX_RETRIES) { waitMs = retryAfterMs(res.headers.get('Retry-After')); return null; }
      if (res.status >= 500 && attempt < MAX_RETRIES) { waitMs = 500 * (attempt + 1); return null; }
      if (!res.ok) {
        const err = new Error(`API request failed (HTTP ${res.status})`);
        err.status = res.status;   // so a caller can tell 404 from 503
        throw err;
      }
      if (onHeaders) onHeaders(res.headers);   // the answer that is used, not one that is retried
      return await res.json();
    });
    if (waitMs === null) return body;
  } catch (err) {
    if (err instanceof TypeError) {
      if (attempt < MAX_RETRIES) {
        await sleep(500 * (attempt + 1));
        return fetchJson(url, attempt + 1, cacheMode, timeoutMs, onHeaders);
      }
      err.network = true;
    }
    throw err;
  }
  await sleep(waitMs);
  return fetchJson(url, attempt + 1, cacheMode, timeoutMs, onHeaders);
}

// wvwrelink.com/api reads. One try, no retry (the caller's fallback is the sheet); throws on anything but a 200 with JSON.
// `cache`: 'no-store' where the browser must not answer a repeat from its cache. A 'no-store'
// answer sets ownClockLead: this clock minus the answer's Date header (up to 1 s over), 0 with no Date.
// `raw`: the answer's text, unparsed.
let ownClockLead = 0;
// What the countdowns, the ages and matchIsLive subtract: ownClockLead moves by up to a second with every answer and
// would make them skip. It follows a reading only past CLOCK_BAND_MS from the kept value; a right clock keeps it 0.
// The newest `at` the server gave also caps it (floorClock).
let steadyClockLead = 0;
let clockMeasured = false;   // a reading with a trip of up to CLOCK_TRIP_MAX_MS has been accepted
// The server's time, as the page reads it.
const steadyNow = () => Date.now() - steadyClockLead;
// Bodies stamped before the first accepted reading took this page's clock (`at` still equal to `clockAt`) move with the lead;
// `measured` is that reading: it ends the wait, so they are moved once.
function moveClock(lead, measured) {
  const was = steadyClockLead;
  steadyClockLead = lead;
  for (const k of newestMatches.values()) {
    if (k.at === k.clockAt) {
      k.at += was - lead;
      if (!measured) k.clockAt = k.at;
    }
    if (measured) delete k.clockAt;
    if (k.killsOnOwnClock) {
      k.killsAt += was - lead;
      k.killsOnOwnClock = !measured;
    }
  }
  moveFightSamples(was - lead, measured);
}
// The page's "now" never falls before the newest `at` the server gave: a lead past it (one the refused readings left stale) drops to it.
function floorClock(at = latestHeldAt) {
  const floor = Date.now() - at * 1000;
  if (floor < steadyClockLead - CLOCK_BAND_MS) moveClock(floor, false);
}
// 'no-cache' by default. A tab restored with the browser (or discarded and shown again) answers any read made
// before its load event from the HTTP cache, however old the copy, a 'no-cache' one too if the answer is cacheable:
// so the Worker answers what is read 'no-cache' with 'no-store'. 'default' only where a stale answer is read again (latestJoin).
async function fetchOwnApi(url, cache = 'no-cache', raw = false) {
  const sentAt = Date.now();
  return fetchWithTimeout(url, { cache }, OWN_API_TIMEOUT_MS, async (res) => {
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    if (cache === 'no-store') {
      const lead = Date.now() - Date.parse(res.headers.get('Date'));
      ownClockLead = Number.isFinite(lead) ? lead : 0;
      // No Date header gives NaN: the reading is dropped.
      const accepted = Date.now() - sentAt <= CLOCK_TRIP_MAX_MS && Number.isFinite(lead);
      if (accepted) {
        clockMeasured = true;
        const next = Math.abs(lead - steadyClockLead) > CLOCK_BAND_MS ? (Math.abs(lead) > CLOCK_BAND_MS ? lead : 0) : steadyClockLead;
        moveClock(next, true);
      }
    }
    return raw ? res.text() : res.json();
  });
}

// Static catalogues go through 'default' so the browser cache answers; live match data keeps 'no-store'.
const fetchJsonCached = (url) => fetchJson(url, 0, 'default');

// A table asked for before the teams notice went up (teamsNoticeUpAt, js/relink.js) is the old month's, whatever its age;
// `since` asks for one no older than that. Whoever asks while a table that serves is on its way shares it.
async function getWvwMaps(since = 0) {
  const from = Math.max(since, teamsNoticeUpAt);
  if (wvwMapCache && wvwMapCachedAt >= from
    && Date.now() - wvwMapCachedAt < WVW_MAP_TTL_MS) return wvwMapCache;
  if (wvwMapAsk && wvwMapAsk.askedAt >= from) return wvwMapAsk.tables;
  const ask = { askedAt: Date.now() };
  ask.tables = askWvwMaps(ask.askedAt);
  wvwMapAsk = ask;
  try { return await ask.tables; } finally { if (wvwMapAsk === ask) wvwMapAsk = null; }
}

async function askWvwMaps(askedAt) {
  const [na, eu] = await Promise.all([
    fetchJson(`${API_BASE}/wvw/guilds/na`, 0, 'no-store', SLOW_REQUEST_TIMEOUT_MS),
    fetchJson(`${API_BASE}/wvw/guilds/eu`, 0, 'no-store', SLOW_REQUEST_TIMEOUT_MS)
  ]);

  if (typeof na !== 'object' || typeof eu !== 'object' || na === null || eu === null) {
    throw new Error('Unexpected API response shape for wvw/guilds');
  }

  const maps = { na, eu, askedAt };   // when it was asked: a notice raised mid-flight outdates it
  if (askedAt >= wvwMapCachedAt) {
    wvwMapCache = maps;
    wvwMapCachedAt = askedAt;
  }
  return maps;
}

async function resolveGuildId(rawName) {
  const name = rawName.trim();
  if (GUID_RE.test(name)) return name.toUpperCase(); // a pasted GUID; the keys of wvw/guilds are capitals

  const url = `${API_BASE}/guild/search?name=${encodeURIComponent(name)}`;
  const ids = await fetchJson(url); // array of GUIDs (usually 0 or 1)

  if (!Array.isArray(ids) || ids.length === 0) {
    const missing = new Error('Guild not found (name must match exactly)');
    missing.notFound = true;
    throw missing;
  }
  return ids[0];
}

// Guild name, tag and emblem, kept between visits; the browser's own cache keeps none of them.
const GUILD_STORE_KEY = 'wvw-guilds-v1';
const GUILD_STORE_TTL_MS = 30 * 24 * 60 * 60 * 1000;
// Enough for a season of WvW without unbounded growth: past it the trim below drops the ones read longest ago.
const GUILD_STORE_MAX = 400;

let guildStore = null;
let guildStoreTimer = null;

function guildStoreRead() {
  if (guildStore) return guildStore;
  guildStore = new Map();
  try {
    const cut = Date.now() - GUILD_STORE_TTL_MS;
    for (const [id, v] of Object.entries(JSON.parse(localStorage.getItem(GUILD_STORE_KEY)) || {})) {
      // Shape-checked: storage may hold what an older version, or anything else on this origin, wrote.
      if (v && typeof v.n === 'string' && typeof v.t === 'string'
        && typeof v.at === 'number' && v.at > cut) guildStore.set(id, v);
    }
  } catch { /* off, full, or corrupt - an empty store is the right answer */ }
  return guildStore;
}

// One write per burst, not one per guild: each write serialises the whole store.
function guildStoreFlush() {
  if (guildStoreTimer) return;
  guildStoreTimer = setTimeout(() => {
    guildStoreTimer = null;
    try {
      // Newest read first, so a trim drops the ones read longest ago.
      const rows = [...guildStore.entries()].sort((a, b) => b[1].at - a[1].at);
      localStorage.setItem(GUILD_STORE_KEY,
        JSON.stringify(Object.fromEntries(rows.slice(0, GUILD_STORE_MAX))));
    } catch { /* storage off or full; the session cache still answers */ }
  }, 2000);
}

async function getGuildInfo(guildId, allowStored = false) {
  if (guildNameCache.has(guildId)) {
    const cached = guildNameCache.get(guildId);
    if (cached.ok) return cached.data;
    const again = new Error(cached.error);
    again.notFound = true;   // only a 404 is cached
    throw again;
  }

  // Only for callers that said so: the maps, which want the emblem. Never the relink checker: a renamed guild would
  // show its old name. A hit here deliberately does not fill guildNameCache.
  if (allowStored) {
    const kept = guildStoreRead().get(guildId);
    if (kept) return { name: kept.n, tag: kept.t, emblem: kept.e || null };
  }

  try {
    const info = await fetchJson(`${API_BASE}/guild/${encodeURIComponent(guildId)}`);
    if (!info || typeof info.tag !== 'string' || typeof info.name !== 'string') {
      throw new Error('Unexpected guild data from API');
    }
    // The emblem comes along: the WvW maps draw it on claimed objectives.
    const result = { name: info.name, tag: info.tag, emblem: info.emblem || null };
    guildNameCache.set(guildId, { ok: true, data: result });
    guildStoreRead().set(guildId,
      { n: result.name, t: result.tag, e: result.emblem, at: Date.now() });
    guildStoreFlush();
    return result;
  } catch (err) {
    // Only a definite answer is remembered: a timeout, a dropped connection or a 429 says nothing about the guild,
    // and caching it would replay the error until reload.
    if (err.status === 404) {
      err.notFound = true;
      guildNameCache.set(guildId, { ok: false, error: err.message || 'Guild lookup failed' });
    }
    throw err;
  }
}

// hasOwnProperty: see getTeamName (js/config.js).
function findLink(guildId, maps) {
  if (Object.prototype.hasOwnProperty.call(maps.na, guildId)) {
    return { region: 'NA', teamId: maps.na[guildId] };
  }
  if (Object.prototype.hasOwnProperty.call(maps.eu, guildId)) {
    return { region: 'EU', teamId: maps.eu[guildId] };
  }
  return null;
}

// ---- The newest body per match ---------------------------------------
// The API can serve a body older than one already seen, and re-reads may repeat it: every reader of a match goes
// through fetchMatches, which never hands out a body behind one already seen.
// matchId -> { match, at }; `at` is when the match's score last went up, as this page saw it or as our copy dates its
// body. The time of an answer says nothing about the data's age.
// `killsAt` is when a body first brought its kills (`killTotal`, all maps): the score rises without them, so `at` moves past it.
const newestMatches = new Map();
// Every date that moves a kept body back goes through here. `withKills`: the kills are as old as the score, so they go too;
// kills that came later with no rise in the score keep their time.
function dateKeptBack(kept, at, withKills = kept.killsAt <= kept.at) {
  if (withKills && at < kept.killsAt) {
    kept.killsAt = at;
    kept.killsOnOwnClock = false;
  }
  kept.at = at;
}
// Body from /api/latest -> when our readers saw its score go up (ms), which can be before the moment it wins here.
const latestBodyAt = new WeakMap();
// "match id:start" (ms) -> { at, taken }: the newest count our copy served for that week, as of `at` (ms, 0 unreadable).
// `taken`: {points, flips} by colour, `maps` {map id: objectives taken in the 30 min up to `at`} and `by`,
// {map id: those of them by colour}, when it came, and `types`, the week's captures of each type by colour, only when
// the copy has them whole; with them `tiers`, each of those numbers split into [T0, T1, T2, T3], under the same terms.
// Kept by the match and its week, not by the body: a body the game gives later, further along, has no count of its own
// (latestTakenFor), and a new week's count can come while the body of the last one is on show. `taken` null: the copy's
// entry had no count. `fights`: see latestFightsOf; `skirmish`: latestSkirmishOf; `level`, `seen`:
// latestSkirmishFor; `past`: skirmishAhead.
const latestTaken = new Map();
let latestTakenMoved = false;   // a count changed since the last offer (offerLatest)
const TAKEN_MAPS_MAX = 12;
const TAKEN_TYPES = ['camp', 'tower', 'keep', 'castle'];
function latestTakenOf(t) {
  const count = (o, max) => !!o && typeof o === 'object' && COLORS.every((c) => Number.isSafeInteger(o[c]) && o[c] >= 0 && o[c] <= max);
  const isMaps = (o) => !!o && typeof o === 'object' && !Array.isArray(o);
  if (!t || !count(t.points, 1e9) || !count(t.flips, 1e9) || !isMaps(t.maps)) return null;
  const maps = Object.create(null);
  for (const [id, n] of Object.entries(t.maps).slice(0, TAKEN_MAPS_MAX)) {
    if (/^\d{1,5}$/.test(id) && Number.isSafeInteger(n) && n > 0 && n <= 1e4) maps[id] = n;
  }
  const by = Object.create(null);
  if (isMaps(t.by)) {
    for (const [id, o] of Object.entries(t.by).slice(0, TAKEN_MAPS_MAX)) {
      if (/^\d{1,5}$/.test(id) && count(o, 1e4)) by[id] = { red: o.red, blue: o.blue, green: o.green };
    }
  }
  const taken = { points: t.points, flips: t.flips, maps, by };
  if (isMaps(t.types) && TAKEN_TYPES.every((type) => count(t.types[type], 1e9))) {
    taken.types = t.types;
    const split = (n, total) => Array.isArray(n) && n.length === 4 && n.every((x) => Number.isSafeInteger(x) && x >= 0)
      && n[0] + n[1] + n[2] + n[3] === total;
    if (TAKEN_TYPES.every((type) => COLORS.every((c) => split(t.tiers?.[type]?.[c], t.types[type][c])))) taken.tiers = t.tiers;
  }
  return taken;
}
// The last half hour's readings of each team's kills and deaths, oldest first, one for each time a count rose: [epoch s,
// 24 counts since the week began], the maps in KILLS_MAP_ORDER, each its kills by COLORS, then its
// deaths. Null when one of them is off.
const FIGHT_READS_MAX = 40;
function latestFightsOf(f) {
  const reads = f && f.reads;
  if (!Array.isArray(reads) || !reads.length || reads.length > FIGHT_READS_MAX) return null;
  const count = (n) => Number.isSafeInteger(n) && n >= 0 && n <= 1e9;
  const sane = reads.every((r, i) => {
    if (!Array.isArray(r) || !Number.isSafeInteger(r[0]) || r[0] < 0 || !Array.isArray(r[1]) || r[1].length !== 24 || !r[1].every(count)) return false;
    return !i || (r[0] >= reads[i - 1][0] && r[1].every((n, j) => n >= reads[i - 1][1][j]));
  });
  return sane ? reads : null;
}
const SKIRMISH_MS = 2 * 60 * 60 * 1000;
// Where the running skirmish's count begins, { since (ms), start (the 24 counts then) }, for the week begun at `week`
// (ms). Null when off, the readings being good all the same: the map's corner needs only those.
function latestSkirmishOf(f, reads, week) {
  if (!reads || !Number.isSafeInteger(f.since) || !Array.isArray(f.start) || f.start.length !== 24) return null;
  const since = f.since * 1000;
  // The game turns a skirmish up to a minute early, and the turn's own hour is what comes: a little ahead is no fault.
  if (since < week || since >= week + WEEK_SKIRMISHES * SKIRMISH_MS || since > steadyNow() + 5 * 60 * 1000) return null;
  const last = reads[reads.length - 1][1];
  return f.start.every((n, i) => Number.isSafeInteger(n) && n >= 0 && n <= last[i]) ? { since, start: f.start } : null;
}
// `e`: a copy's entry, its id and start already checked.
function latestTakenKeep(e) {
  const key = e.id + ':' + e.start;
  const had = latestTaken.get(key) || { at: 0, taken: null };
  const at = Number.isFinite(e.at) && e.at > 0 ? e.at * 1000 : 0;
  if (at < had.at) return;
  const taken = latestTakenOf(e.taken);
  const fights = latestFightsOf(e.fights);
  const skirmish = latestSkirmishOf(e.fights, fights, e.start);
  const same = JSON.stringify(skirmish) === JSON.stringify(had.skirmish);
  latestTaken.set(key, { start: e.start, at, taken, fights, skirmish, level: had.level || 0,
    seen: same ? had.seen : null, past: same ? had.past : 0 });
  if (JSON.stringify(taken) !== JSON.stringify(had.taken)) latestTakenMoved = true;
}
// The count kept for `m`'s match in `m`'s week, with its `at`; null when there is none: never another week's.
function latestTakenFor(m) {
  const e = m && latestTaken.get(m.id + ':' + Date.parse(m.start_time));
  return e && e.taken ? e : null;
}
// The readings kept for `m`'s match in `m`'s week, or null. A body the game gave further along than the copy's closes the
// list with its own counts, at Infinity: no one knows how long they took.
function latestFightsFor(m) {
  const e = m && latestTaken.get(m.id + ':' + Date.parse(m.start_time));
  if (!e || !e.fights) return null;
  const own = KILLS_MAP_ORDER.flatMap((type) => {
    const map = m.maps.find((x) => x.type === type) || {};
    return ['kills', 'deaths'].flatMap((what) => COLORS.map((c) => Number(map[what] && map[what][c])));
  });
  const last = e.fights[e.fights.length - 1][1];
  const ahead = own.every((n, i) => n >= last[i]) && own.some((n, i) => n > last[i]);
  return ahead ? [...e.fights, [Infinity, own]] : e.fights;
}
// The skirmish our copy last told of, and when it ends (ms).
const SKIRMISH_LATE_MS = 5 * 60 * 1000;
function skirmishTold(e) {
  const n = Math.floor((e.skirmish.since - e.start) / SKIRMISH_MS) + 1;
  return { n, ends: e.start + n * SKIRMISH_MS };
}
const skirmishOf = (m) => m.skirmishes?.[m.skirmishes.length - 1]?.id;
// Each team's kills and deaths since the skirmish our copy last told of began, as 24 counts, and since when (ms);
// `whole`: from its start, and it still runs; `late`: begun over SKIRMISH_LATE_MS into it, the fights before left out.
// A body can be a skirmish ahead of the copy: its counts are then not this skirmish's, the last ones seen in it stand
// (`seen`: the copy's own can be older), and past SKIRMISH_LATE_MS: null.
function latestSkirmishFor(m) {
  const reads = latestFightsFor(m);
  const e = reads && latestTaken.get(m.id + ':' + Date.parse(m.start_time));
  if (!e || !e.skirmish) return null;
  const { since, start } = e.skirmish;
  const { n, ends } = skirmishTold(e);
  const now = steadyNow();
  const body = skirmishOf(m) ?? n;
  if (body <= n) e.level = now;
  else if (now > Math.max(e.level, ends) + SKIRMISH_LATE_MS) return null;
  const fromTurn = since < ends - SKIRMISH_MS + 60 * 1000;
  let last = (body === n ? reads : e.fights).at(-1)[1];
  if (body === n) e.seen = last;
  else if (body > n && e.seen) last = last.map((c, i) => Math.max(c, e.seen[i]));
  const late = since > ends - SKIRMISH_MS + SKIRMISH_LATE_MS;
  return { since, whole: fromTurn && now < ends, late, counts: last.map((c, i) => c - start[i]) };
}
// True when `m` is in a skirmish our copy had not told of when last read, and the summary has a newer one. After
// SKIRMISH_LATE_MS of that (`past`: since when), only as often: a copy whose fights stopped moves its `at` on without
// ever turning.
function skirmishAhead(m) {
  const week = Date.parse(m.start_time);
  const e = latestTaken.get(m.id + ':' + week);
  const told = latestSummary.get(m.id);
  if (!e || !e.skirmish || !told || told.start !== week || !(told.at > e.at)) return false;
  if (!(skirmishOf(m) > skirmishTold(e).n)) return false;
  const now = Date.now();
  e.past ||= now;
  return now - e.past < SKIRMISH_LATE_MS || now - latestAskedAt >= SKIRMISH_LATE_MS;
}
// When this page last got an answer for each match, any body, a frozen repeat
// included (newestMatches keeps only when the score rose).
const matchAnsweredAt = new Map();
// The same for the game's own answers only, our copy's left out: the map's "checked".
const gameAnsweredAt = new Map();
// Longer without an answer is a gap; answers closer than the burst are one read.
const MATCH_GAP_MS = 2 * STANDINGS_REFRESH_MS;
const GAP_BURST_MS = 5000;

const colorSum = (obj) => COLORS.reduce((n, c) => n + (Number(obj && obj[c]) || 0), 0);
const matchActivity = (m) => colorSum(m.kills) + colorSum(m.deaths);

// True only when `fresh` is certainly behind `kept`. A later start_time is a new week and wins with every counter at
// zero; an earlier one is last week's, frozen. Inside one week kills+deaths and the scores only grow, but for a map the
// game zeroes. An unreadable start_time cannot be judged, so the fresh body is taken: guessing wrong the other way
// would freeze the match for good.
function matchIsBehind(fresh, kept) {
  const a = Date.parse(fresh.start_time);
  const b = Date.parse(kept.start_time);
  if (!Number.isFinite(a) || !Number.isFinite(b)) return false;
  if (a !== b) return a < b;
  let actA = matchActivity(fresh);
  let actB = matchActivity(kept);
  const scoreA = colorSum(fresh.scores);
  const scoreB = colorSum(kept.scores);
  // Disagreeing, a map the game zeroed (killRestarts) leaves the comparison.
  if (actA !== actB && scoreA !== scoreB && (actA < actB) !== (scoreA < scoreB)) {
    const gone = actA < actB ? killRestartedMaps(fresh, kept) : killRestartedMaps(kept, fresh);
    if (gone.length && Array.isArray(fresh.maps) && Array.isArray(kept.maps)) {
      const left = (m) => m.maps.reduce((n, map) => (!map || gone.includes(map.type) ? n
        : n + colorSum(map.kills) + colorSum(map.deaths)), 0);
      actA = left(fresh);
      actB = left(kept);
    }
  }
  if (actA !== actB) return actA < actB;
  return scoreA < scoreB;
}

// Offers one body; returns the one kept for its match. Anything that is not a match passes through.
function keepNewestMatch(match) {
  if (!match || typeof match.id !== 'string') return match;
  const answeredBefore = matchAnsweredAt.get(match.id);
  matchAnsweredAt.set(match.id, Date.now());
  if (!latestBodyAt.has(match)) gameAnsweredAt.set(match.id, Date.now());
  const kept = newestMatches.get(match.id);
  // Every offer, a frozen repeat included, with the body it would replace: the maps' "What happened" summary
  // (js/maps-early.js, loaded after this file). A fault there must not cost the page its data.
  try { missedMatchOffered(match, kept); } catch { /* the summary only */ }
  // An answer that does not move the data still ends a gap - a read asked
  // before a sleep can land after it - so the rise after it in the same burst
  // happened inside the gap too: it keeps `gapFrom` (tests/unit/page/api.test.mjs).
  const gapped = !(Date.now() - answeredBefore <= MATCH_GAP_MS);
  if (kept && matchIsBehind(match, kept.match)) {
    if (gapped) kept.gapFrom = answeredBefore;
    // Fewer kills under a higher score may be the game's zero: only our readers' rows confirm it, and an open map
    // reads them again only after a gap.
    if (matchActivity(match) < matchActivity(kept.match) && colorSum(match.scores) > colorSum(kept.match.scores)) keepKillSheet();
    return kept.match;
  }
  const moved = !kept || match.start_time !== kept.match.start_time
    || colorSum(match.scores) > colorSum(kept.match.scores);
  // `rose`: this page watched the score go up, or our readers saw it within KILLS_ALIVE_MS (below). False while `at` is
  // only the time of the first sight, which the kill history may know to be older. A rise after a gap (a sleep, a hidden
  // tab) happened somewhere in it, not now: it is a first sight again, and `gapFrom` lets a history line from inside the
  // gap date it (ageBehindHistory). Bodies of the same burst (the game's answer, /api/latest, a re-read) share the gap.
  const same = !!kept && match.start_time === kept.match.start_time;
  const risen = same && colorSum(match.scores) > colorSum(kept.match.scores);
  const now = Date.now();
  const served = now - steadyClockLead;
  const burst = !!kept && kept.gapFrom !== undefined && now - answeredBefore <= GAP_BURST_MS;
  let gapFrom;
  let rose = same && kept.rose;
  if (risen) {
    gapFrom = burst ? kept.gapFrom : (gapped ? answeredBefore : undefined);
    rose = !burst && !gapped;
  } else if (same && !moved) {
    gapFrom = gapped ? answeredBefore : kept.gapFrom;
  }
  // `at` is on the server's time, like the dates a copy and the history give.
  let at = moved ? served : kept.at;
  // While `at` is only a first sight, a copy with the same score dates it, or else its summary.
  const copyAt = moved || (same && !kept.rose) ? (latestBodyAt.get(match) ?? summaryDate(match)) : undefined;
  if (copyAt !== undefined && (moved || copyAt < at)) {
    // Our copy dates its body, a gap or not; "rose" only as recent as the
    // quiet-map claim needs (KILLS_ALIVE_MS, js/maps-early.js).
    at = Math.min(served, copyAt);
    rose = served - at <= KILLS_ALIVE_MS;
    if (!moved) dateKeptBack(kept, at);
  }
  const clockAt = clockMeasured ? undefined : (at === served ? served : (kept && at === kept.at ? kept.clockAt : undefined));
  const killTotal = (Array.isArray(match.maps) ? match.maps : []).reduce((n, m) => n + colorSum(m && m.kills), 0);
  const sameKills = same && killTotal === kept.killTotal;
  // Kills that come with no rise in the score have only this answer's time.
  const killsAt = sameKills ? kept.killsAt : (moved ? at : served);
  const killsOnOwnClock = sameKills ? kept.killsOnOwnClock : !clockMeasured && killsAt === served;
  newestMatches.set(match.id, { match, at, rose, gapFrom, clockAt, killTotal, killsAt, killsOnOwnClock });
  weekStoreOffer(match);
  return match;
}

// ---- The week's line-up between loads --------------------------------
// On a relink night the API can serve last week's body after the new one; a reload would forget the new one.
// Kept per match: start, end, the three team ids, when written - not the body.
// Only team ids in TEAM_NAMES are kept, and it supplies the names; nothing stored becomes text.
const WEEK_STORE_KEY = 'wvw-weeks-v1';
// The memory overrules the API only this long after its week began, and only over a body of an earlier week.
// 2 h covers the hour or so the API serves last week's body again.
const WEEK_HOLD_MS = 2 * 60 * 60 * 1000;
const WEEK_MAX_MS = 8 * 24 * 60 * 60 * 1000;
const WEEK_CLOCK_SLACK_MS = 5 * 60 * 1000;
const WEEK_AHEAD_MS = 60 * 60 * 1000;    // a clock that far behind still keeps a memory
const WEEK_STORE_MAX = 12;           // NA 4 + EU 5, with room
const WEEK_STORE_MAX_CHARS = 4096;   // twelve entries are under 1.2 KB
const WEEK_ID_RE = /^[12]-[1-9]$/;

let weekStore = null;   // matchId -> { s, e, t: { red, blue, green }, v }

const weekTime = (n) => Number.isSafeInteger(n) && n > 0;
const weekTeam = (n) => Number.isInteger(n) && n > 0 && n < 100000
  && Object.prototype.hasOwnProperty.call(TEAM_NAMES, String(n));

// The exact shape or nothing. A start past WEEK_AHEAD_MS would hold for longer than WEEK_HOLD_MS, and past year 275760
// it is no date at all. `v`, when written, may be at most `writtenSlack` after now: the entry carries the server's time, and the
// read allows an hour until the page's clock is measured.
function weekEntryOk(v, now, writtenSlack = WEEK_CLOCK_SLACK_MS) {
  if (!v || typeof v !== 'object' || !v.t || typeof v.t !== 'object') return false;
  if (!weekTime(v.s) || !weekTime(v.e) || !weekTime(v.v)) return false;
  if (v.s > now + WEEK_AHEAD_MS) return false;
  if (v.e <= v.s || v.e - v.s > WEEK_MAX_MS || v.e <= now || v.v > now + writtenSlack) return false;
  const teams = COLORS.map((c) => v.t[c]);
  return teams.every(weekTeam) && new Set(teams).size === COLORS.length;
}

function weekStoreRead() {
  if (weekStore) return weekStore;
  weekStore = new Map();
  try {
    const text = localStorage.getItem(WEEK_STORE_KEY);
    if (!text || text.length > WEEK_STORE_MAX_CHARS) return weekStore;
    const all = JSON.parse(text);
    if (!all || typeof all !== 'object' || Array.isArray(all)) return weekStore;
    const now = steadyNow();
    for (const [id, v] of Object.entries(all)) {
      if (weekStore.size >= WEEK_STORE_MAX) break;
      if (!WEEK_ID_RE.test(id) || !weekEntryOk(v, now, clockMeasured ? WEEK_CLOCK_SLACK_MS : WEEK_AHEAD_MS)) continue;
      weekStore.set(id, { s: v.s, e: v.e, t: { red: v.t.red, blue: v.t.blue, green: v.t.green }, v: v.v });
    }
  } catch { /* off, full, or corrupt - an empty memory is the right answer */ }
  return weekStore;
}

function weekStoreSave() {
  const now = steadyNow();
  for (const [id, v] of weekStore) if (v.e <= now) weekStore.delete(id);
  try {
    localStorage.setItem(WEEK_STORE_KEY, JSON.stringify(Object.fromEntries(
      [...weekStore].sort((a, b) => b[1].s - a[1].s).slice(0, WEEK_STORE_MAX))));
  } catch { /* storage off or full; the page works without it */ }
}

// A live body as an entry, or null when anything about it is off.
function weekEntryOf(m, now) {
  if (!isMatchBody(m) || !WEEK_ID_RE.test(m.id) || !matchIsLive(m)) return null;
  const t = {};
  for (const c of COLORS) t[c] = Number(matchTeamId(m, c));
  const entry = { s: Date.parse(m.start_time), e: Date.parse(m.end_time), t, v: now };
  return weekEntryOk(entry, now) ? entry : null;
}

const sameWeek = (a, b) => a.s === b.s && a.e === b.e && COLORS.every((c) => a.t[c] === b.t[c]);

// Every live body kept goes in, unless the memory holds a later week for the
// match that may still overrule it. The same start with other teams is the
// API correcting itself: it goes in.
function weekStoreOffer(m) {
  const now = steadyNow();
  const entry = weekEntryOf(m, now);
  if (!entry) return;
  const store = weekStoreRead();
  const had = store.get(m.id);
  if (had && (sameWeek(had, entry) || (entry.s < had.s && now < had.s + WEEK_HOLD_MS))) return;
  store.set(m.id, entry);
  weekStoreSave();
}

// A whole region in one answer - every tier from 1 up, every one this page
// knows, all live and on one week - is the line-up, even where the memory
// disagrees: the region's entries are written from it alone.
function weekStoreRegion(region, list) {
  const mine = list.filter((m) => isMatchBody(m) && m.id.startsWith(`${region}-`));
  if (mine.length === 0) return;
  const now = steadyNow();
  const entries = mine.map((m) => [m.id, weekEntryOf(m, now)]);
  if (entries.some(([, e]) => !e) || new Set(entries.map(([, e]) => e.s)).size !== 1) return;
  const ids = new Set(mine.map((m) => m.id));
  for (let t = 1; t <= ids.size; t++) if (!ids.has(`${region}-${t}`)) return;
  const known = [...matchDataCache.keys(), ...weekHeldIds(region)];
  if (known.some((id) => id.startsWith(`${region}-`) && !ids.has(id))) return;
  const store = weekStoreRead();
  const regionIds = [...store.keys()].filter((id) => id.startsWith(`${region}-`));
  if (regionIds.length === ids.size && entries.every(([id, e]) => store.has(id) && sameWeek(store.get(id), e))) return;
  for (const id of regionIds) store.delete(id);
  for (const [id, e] of entries) store.set(id, e);
  weekStoreSave();
}

// The entry for a match while it may still overrule the API, or null.
function weekHeld(id) {
  const v = weekStoreRead().get(id);
  return v && steadyNow() < v.s + WEEK_HOLD_MS ? v : null;
}

function weekHeldIds(region) {
  return [...weekStoreRead().keys()].filter((id) => id.startsWith(`${region}-`) && weekHeld(id));
}

// True when this browser saw a later week of the match than `body`. An
// unreadable start_time cannot be judged, and the body is taken.
function weekAhead(body) {
  const v = weekHeld(body.id);
  const start = v ? Date.parse(body.start_time) : NaN;
  return Number.isFinite(start) && start < v.s;
}

// The remembered line-up in the shape the painters read: names only, never a
// score. Never put in newestMatches or matchDataCache - nothing that reads a
// score or a map may get it - and recognised by `fromMemory`.
function weekLineup(id) {
  const v = weekHeld(id);
  if (!v) return null;
  return {
    id, fromMemory: true, lineupOnly: true,
    start_time: new Date(v.s).toISOString(), end_time: new Date(v.e).toISOString(),
    all_worlds: { red: [v.t.red], blue: [v.t.blue], green: [v.t.green] },
  };
}

// The held entry that has the team in its line-up, the latest week first.
function weekLineupOfTeam(teamId) {
  let best = null;
  for (const id of weekStoreRead().keys()) {
    const v = weekHeld(id);
    if (v && COLORS.some((c) => String(v.t[c]) === String(teamId)) && (!best || v.s > best.v.s)) best = { id, v };
  }
  return best ? weekLineup(best.id) : null;
}

// Backdates `at` for matches whose `at` is only a first sight, using the newest line the shared history holds for them
// (the script writes a line when a score rose). Never over a rise this page saw, never from a line older than the
// match's own week, never for a body with more kills on a map than the line: its rise is one no reader of ours wrote
// down (one dropped the match), not the game's API behind. `byMatch`: Map matchId -> samples [{at, n}] oldest first.
function ageFirstSightFromHistory(byMatch, staleMs, totalsOf) {
  const now = steadyNow();
  for (const [id, kept] of newestMatches) {
    if (kept.rose) continue;
    const list = byMatch.get(id);
    const last = list && list.length ? list[list.length - 1] : null;
    if (!last || !Number.isFinite(last.at)) continue;
    if (now - last.at <= staleMs || last.at >= kept.at) continue;
    const week = Date.parse(kept.match.start_time);
    if (Number.isFinite(week) && last.at < week) continue;
    const totals = totalsOf(kept.match);
    if (Object.keys(totals).some((t) => totals[t] > (Number(last.n && last.n[t]) || 0))) continue;
    dateKeptBack(kept, last.at);
  }
}

// A first-sight body with fewer kills on some map than a line of the history is older than that line (kills only rise
// in a week), so its `at` goes back to the oldest line of its week that is ahead of it: the lines ahead are a suffix of
// the list, and a newer one would date old data as recent. Needs no live history, unlike the above: the line proves it
// on its own. `totalsOf(match)`: kills per map type, the keys of the lines' `n`.
function ageBehindHistory(byMatch, totalsOf) {
  for (const [id, kept] of newestMatches) {
    if (kept.rose) continue;
    const list = byMatch.get(id);
    const last = list && list.length ? list[list.length - 1] : null;
    if (!last || !Number.isFinite(last.at) || last.at >= kept.at) continue;
    const week = Date.parse(kept.match.start_time);
    if (!Number.isFinite(week) || last.at < week) continue;
    const now = totalsOf(kept.match);
    const isAhead = (line) => Object.keys(now).some((t) => now[t] < (Number(line.n && line.n[t]) || 0));
    const firstAhead = isAhead(last)
      ? list.find((line) => line.at >= week && isAhead(line))
      : null;
    if (firstAhead) {
      dateKeptBack(kept, firstAhead.at);
      continue;
    }
    // The score rose inside a gap this page did not watch: a line written
    // since its last answer is the rise's own, unless a map is ahead of it.
    const ahead = Object.keys(now).some((t) => now[t] > (Number(last.n && last.n[t]) || 0));
    if (!(kept.gapFrom && last.at > kept.gapFrom - steadyClockLead && !ahead)) continue;
    dateKeptBack(kept, last.at);
  }
}

// When the match's score last went up, as this page or our copy saw it; 0 if never.
function matchScoreRoseAt(matchId) {
  const kept = newestMatches.get(matchId);
  return kept ? kept.at : 0;
}

// fetchJson for any wvw/matches URL that returns match bodies, one or a list, same shape back. Reads again, in
// parallel, only what the reset's window can change (matchesToReread); a body behind within its week is the visitor's
// group repeating it, pinned to their IP, so /api/latest is asked instead (see "The newest body per match").
const MATCH_REREADS = 2;

const isMatchBody = (m) => !!m && typeof m.id === 'string';
const byId = (a, b) => {
  const [ra, ta] = a.split('-').map(Number);
  const [rb, tb] = b.split('-').map(Number);
  return ra - rb || ta - tb;
};

const asList = (v) => (Array.isArray(v) ? v : [v]);
const rereadSettled = (url, timeoutMs, times = MATCH_REREADS) => Promise.allSettled(
  Array.from({ length: times }, () => fetchJson(url, 0, 'no-store', timeoutMs)));
const rereadMatches = async (url, timeoutMs, times) => (await rereadSettled(url, timeoutMs, times))
  .flatMap((r) => (r.status !== 'fulfilled' ? [] : asList(r.value)));

// The time of this browser's fight log reading a body is behind (js/maps-early.js,
// loaded after this file), else 0. A fault there costs only the check.
function loggedAheadAt(match) {
  try { return fightLogAheadAt(match) || 0; } catch { return 0; }
}

// A first-sight body still behind the fight log after /api/latest, when it was asked, is from
// before the log's reading, so "Updated" starts there, never later. Only
// the `ids` matchesToReread named for the log: a body this visit watched rise
// keeps its own time.
function ageBehindLog(ids) {
  for (const id of ids) {
    const kept = newestMatches.get(id);
    if (!kept || kept.rose) continue;
    const at = loggedAheadAt(kept.match);
    if (at && at < kept.at) dateKeptBack(kept, at);
  }
}

const sameStart = (a, b) => Date.parse(a.start_time) === Date.parse(b.start_time);

// Which ids of a list answer to read again: a body behind the kept one from an earlier week, a body whose week is over,
// a body behind the week this browser remembers. `regions` ('1' NA, '2' EU) says the URL lists whole regions, and then
// also a tier this page holds that the answer left out, and a gap in the tiers (1-2 and 1-3 without 1-1): relink nights
// serve partial lists and tiers from both weeks. `holes`: tiers that certainly exist. Not read again, but the cases for
// /api/latest: `behind`, bodies behind the kept one in the same week, and `logged`, first sights behind this browser's
// fight log (what a reload forgot).
function matchesToReread(list, regions) {
  const got = new Set(list.filter(isMatchBody).map((m) => m.id));
  const need = new Set();
  const holes = [];
  const logged = [];
  const behind = [];
  for (const m of list) {
    if (!isMatchBody(m)) continue;
    const kept = newestMatches.get(m.id);
    if (!kept && loggedAheadAt(m)) logged.push(m.id);
    if (kept && matchIsBehind(m, kept.match)) {
      if (sameStart(m, kept.match)) behind.push(m.id);
      else need.add(m.id);
    }
    if (!matchIsLive(m) || weekAhead(m)) need.add(m.id);
  }
  for (const region of regions) {
    for (const id of matchDataCache.keys()) {
      if (id.startsWith(`${region}-`) && !got.has(id)) need.add(id);
    }
    // A tier this browser saw this week certainly exists.
    for (const id of weekHeldIds(region)) {
      if (!got.has(id)) { need.add(id); holes.push(id); }
    }
    const tiers = [...got].filter((id) => id.startsWith(`${region}-`))
      .map((id) => Number(id.split('-')[1])).filter(Number.isInteger);
    for (let t = 1; t < Math.max(0, ...tiers); t++) {
      if (!got.has(`${region}-${t}`)) { need.add(`${region}-${t}`); holes.push(`${region}-${t}`); }
    }
  }
  return { need: [...need].sort(byId), holes, logged, behind };
}

// The ids of a region's last list that this page put there itself, the game having left them out.
const filledIn = new Set();

// A single body behind the kept one from an earlier week: the URL is read MATCH_REREADS times more at once and the
// furthest along wins. A list: only the ids matchesToReread names are read again, and the answer is the union by id,
// the newest body of each, in id order; a gap still missing gets the last body seen, if any.
// /api/latest is asked for a first sight behind the fight log if it was not in the last LATEST_GAP_MS, for a body
// behind if latestWanted says so.
async function fetchMatches(url, timeoutMs = REQUEST_TIMEOUT_MS, regions = []) {
  // The first read of a visit, the first after the tab was hidden, and a single match gone quiet with no summary read
  // lately ask /api/latest beside the game: quiet is judged on the body from before this read, as a rise after a sleep
  // is not news. With a summary, a single body asks after the game's answer is kept: as far along as the summary, it
  // saves the copy.
  const one = new URL(url).searchParams.get('id');
  const early = regions.length ? (latestAsked && !latestMissed ? null : startLatest())
    : (one && !latestTold(Date.now()) && latestWanted([one]) ? startLatest() : null);
  const latestGap = () => (latestGapOver(Date.now()) ? startLatest() : null);
  let raw;
  try {
    raw = await fetchJson(url, 0, 'no-store', timeoutMs);
  } catch (err) {
    return latestInstead(one, early, err);
  }
  if (!Array.isArray(raw)) {
    const known = isMatchBody(raw) && newestMatches.has(raw.id);
    const logged = isMatchBody(raw) && !known && loggedAheadAt(raw) > 0;
    const keptRaw = known && newestMatches.get(raw.id).match;
    const behind = known && matchIsBehind(raw, keptRaw) && sameStart(raw, keptRaw);
    if (known && matchIsBehind(raw, keptRaw) && !sameStart(raw, keptRaw)) {
      for (const m of await rereadMatches(url, timeoutMs)) keepNewestMatch(m);
    }
    let kept = keepNewestMatch(raw);
    const reading = early || (logged ? latestGap()
      : isMatchBody(kept) && latestWanted([kept.id], behind) ? startLatest() : null);
    if (reading && !isMatchBody(kept)) reading.then(offerLate);
    else if (reading) kept = (await mergeLatest([kept], reading))[0];
    // A newer body can land while mergeLatest waits: a map reopened by the
    // same button takes this answer of the closed one as its own.
    const newest = isMatchBody(kept) && newestMatches.get(kept.id);
    if (newest && matchIsBehind(kept, newest.match)) kept = newest.match;
    if (logged) ageBehindLog([raw.id]);
    return kept;
  }
  const { need, holes, logged, behind } = matchesToReread(raw, regions);
  for (const id of [...filledIn]) if (regions.includes(id[0])) filledIn.delete(id);
  const reading = early || (logged.length ? latestGap()
    : behind.length && latestWanted(behind, true) ? startLatest() : null);
  let list;
  if (need.length === 0) list = raw.map(keepNewestMatch);
  else {
    // Of a region the whole list left out, known short (js/standings.js), one read says whether the ids answer.
    const gone = (id) => regionShort(id[0] === '1' ? 'NA' : 'EU') && !raw.some((m) => isMatchBody(m) && m.id[0] === id[0]);
    const again = await rereadMatches(
      `${API_BASE}/wvw/matches?ids=${need.map(encodeURIComponent).join(',')}`, timeoutMs, need.every(gone) ? 1 : undefined);
    const out = new Map();
    for (const m of [...raw, ...again]) if (isMatchBody(m)) out.set(m.id, keepNewestMatch(m));
    for (const id of holes) {
      if (out.has(id) || !newestMatches.has(id)) continue;
      out.set(id, newestMatches.get(id).match);
      filledIn.add(id);
    }
    list = [...out.values()].sort((a, b) => byId(a.id, b.id));
  }
  if (regions.length || reading) list = await mergeLatest(list, reading);
  // A newer body can land while mergeLatest waits (see the one-match path).
  list = list.map((m) => {
    const newest = newestMatches.get(m.id);
    return newest && matchIsBehind(m, newest.match) ? newest.match : m;
  });
  ageBehindLog(logged);
  for (const region of regions) weekStoreRegion(region, list);
  return list;
}

// The game's read failed (the visitor's server group down, or the IP refused) while our readers, on both groups, may go
// on: for one match this visit already read, our copy stands in when it is further along, dated by its own `at`.
// Otherwise `err` is thrown, and a copy asked beside is offered for the next paint (offerLate).
async function latestInstead(one, early, err) {
  const was = one && newestMatches.get(one);
  if (!was) {
    if (early) early.then(offerLate);
    throw err;
  }
  const reading = early || (latestWanted([one], true) ? startLatest() : null);
  if (reading) await mergeLatest([was.match], reading);
  const kept = newestMatches.get(one).match;
  if (!matchIsBehind(was.match, kept)) throw err;
  return kept;
}

// ---- /api/latest: a second read of the matches ------------------------
// The game's own answer can lag the match. /api/latest holds match bodies as the game gave them, taken by our own
// scripts: format 2 `body`, the match with only its running skirmish, its finished ones at /api/history (latestJoin).
// Asked on the visit's first read, on the first after the tab was hidden, and then, at most once per LATEST_GAP_MS,
// when a live match read is behind what our copy holds, or past its skirmish (skirmishAhead): by the summary the
// peek read (js/standings.js), while it is LATEST_SUMMARY_FRESH_MS old or less; without one, when the game gave a
// body behind the kept one, or the match has not risen here for LATEST_QUIET_MS (any one match, not all nine: one of
// nine almost always rises). A push (below) brings its version's matches or reads /api/latest?v=<at>.<tag> instead,
// outside that gap. Only ids the game already gave this visit are taken. Each body goes through keepNewestMatch, so
// it wins only by being further along; its id and start must match the entry's, and each part's size is capped
// (LATEST_BODY_MAX). Any failure is silence: the page is as it was without this read.
const LATEST_URL = '/api/latest';
const LATEST_SUMMARY_URL = '/api/latest/summary';
const LATEST_QUIET_MS = 90 * 1000;
const LATEST_GAP_MS = 30 * 1000;
// The peek reads the summary every 40 s with a map open; past this, the quiet rule
// above judges instead, and the five-minute refresh reads the game (copyHolds): all of
// it, or only the matches whose own `at` is older than this.
const LATEST_SUMMARY_FRESH_MS = 90 * 1000;
const LATEST_WAIT_MS = 1200;           // how long a read holds the paint; a late body waits for the next one
const LATEST_BODY_MAX = 256 * 1024;    // per part: characters
const LATEST_MATCHES_MAX = 20;
const WEEK_SKIRMISHES = 84;
const LATEST_HISTORY_URL = { 1: '/api/history/1?v=', 2: '/api/history/2?v=' };
// A version that lacked a match is asked again after this (the Worker keeps a partial one 60 s).
const LATEST_HISTORY_RETRY_MS = 60 * 1000;
// region:start:n -> { at, lists }: the finished skirmishes 1 to n of the matches the
// answer held (id -> list), for the versions each region's last bodies needed.
let latestHistory = new Map();
let latestAsked = false;
let latestAskedAt = 0;
let latestHeldAt = 0;   // s: the newest `at` of a copy read, or of a push's matches taken over one (pushTake)
// The read of /api/latest by no version still in the air: `held` resolves once latestHeldAt has its `at`
// or it failed, `bodies` as latestRead does.
let latestPlain = null;
// The bodies of the last whole copy read. A match whose week is over comes without its finished skirmishes, enough for
// its line-up (fillAfterReset, js/standings.js).
let latestWhole = [];
// The last summary read: id -> { start, score, at } (ms, the score sum, ms), and when.
let latestSummary = new Map();
let latestSummaryAt = 0;
// Set while the tab is hidden, from the start in a tab opened in the background, until a read of /api/latest with it
// shown, or a push's matches that make the version whole (pushTake). The peek (js/standings.js) watched nothing
// meanwhile, and the read the tab's return brings sees every match risen since it left, so latestWanted asks nothing: a
// server group behind would be painted until the next peek.
let latestMissed = document.visibilityState === 'hidden';
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'hidden') latestMissed = true;
});

// A whole answer within LATEST_BODY_MAX holds no part over it; past it, each is measured.
const latestOver = (text, part) => text.length > LATEST_BODY_MAX && JSON.stringify(part).length > LATEST_BODY_MAX;

// The answer's text and data, its `at` kept in latestHeldAt.
async function latestFetch(url) {
  const text = await fetchOwnApi(url, 'no-store', true);
  const data = JSON.parse(text);
  if (data && Number.isSafeInteger(data.at) && data.at > latestHeldAt) latestHeldAt = data.at;
  return { text, data };
}

// Resolves, never rejects, to the bodies that passed every check.
function latestRead(url = LATEST_URL) {
  const answer = latestFetch(url);
  const ended = [];
  const bodies = latestBodies(answer, ended).then((list) => {
    latestWhole = [...list, ...ended];
    return list;
  });
  if (url === LATEST_URL) {
    const own = { bodies, held: answer.then(() => {}, () => {}) };
    latestPlain = own;
    bodies.then(() => { if (latestPlain === own) latestPlain = null; });
  }
  return bodies;
}

// `ended`: filled with the bodies whose week is over, which latestJoin leaves out.
async function latestBodies(answer, ended = []) {
  try {
    const { text, data } = await answer;
    floorClock();
    const list = data && Array.isArray(data.matches) ? data.matches.slice(0, LATEST_MATCHES_MAX) : [];
    const out = [];
    for (const e of list) {
      try {
        if (!e || typeof e.id !== 'string' || !WEEK_ID_RE.test(e.id)) continue;
        const body = e.v === 2 && !latestOver(text, e.body) ? e.body : null;
        if (!body || body.id !== e.id || typeof body.all_worlds !== 'object' || !body.all_worlds
          || typeof body.scores !== 'object' || !body.scores || !Array.isArray(body.maps)) continue;
        if (!Number.isFinite(e.start) || Date.parse(body.start_time) !== e.start) continue;
        if (Number.isFinite(e.at) && e.at > 0) latestBodyAt.set(body, e.at * 1000);
        latestTakenKeep(e);
        out.push(body);
      } catch { /* this match has no data */ }
    }
    ended.push(...out.filter((b) => !matchIsLive(b)));
    return await latestJoin(out);
  } catch {
    return [];
  }
}

// The version of the history a body needs: its skirmishes from n + 1 on, n > 0, or
// null when it holds them all from the first. `old`: the match began before the region's
// last reset less RESET_ARRIVAL_MS (the slack regionResetting allows), whose history the
// Worker, counting the week by the clock, never serves.
function latestNeeds(body) {
  const first = Array.isArray(body.skirmishes) ? body.skirmishes[0] : null;
  const n = first && Number.isInteger(first.id) ? first.id - 1 : 0;
  if (!(n > 0 && n < WEEK_SKIRMISHES)) return null;
  const start = Date.parse(body.start_time);
  return { region: body.id[0], start, n, old: start < lastResetOf(REGION_NAMES[body.id[0]], steadyNow()) - RESET_ARRIVAL_MS };
}

// Puts each body's finished skirmishes back in front of its own, from the history
// read once per version; a body whose history is not there is left out.
async function latestJoin(bodies) {
  const want = new Map();
  const needs = new Map(bodies.map((b) => [b, latestNeeds(b)]));
  for (const b of bodies) {
    const v = needs.get(b);
    if (!v || v.old) continue;
    const key = v.region + ':' + v.start + ':' + v.n;
    if (!want.has(key)) want.set(key, { ...v, ids: [] });
    want.get(key).ids.push(b.id);
  }
  const kept = new Map();
  await Promise.all([...want].map(async ([key, v]) => {
    let h = latestHistory.get(key);
    if (!h || (v.ids.some((id) => !h.lists.has(id)) && Date.now() - h.at >= LATEST_HISTORY_RETRY_MS)) {
      h = { at: Date.now(), lists: await latestHistoryRead(v) };
    }
    kept.set(key, h);
  }));
  // A push brings only the matches it moved: the region it does not name keeps its history.
  for (const [key, h] of latestHistory) if (!bodies.some((b) => b.id[0] === key[0])) kept.set(key, h);
  latestHistory = kept;
  return bodies.filter((b) => {
    const v = needs.get(b);
    if (!v) return true;
    if (v.old) return false;
    const list = kept.get(v.region + ':' + v.start + ':' + v.n).lists.get(b.id);
    if (list) b.skirmishes = list.concat(b.skirmishes);
    return !!list;
  });
}

// id -> skirmishes 1 to n, for each match of the region's answer at that version
// whose list is that; empty on any failure.
async function latestHistoryRead(v) {
  const out = new Map();
  try {
    const text = await fetchOwnApi(LATEST_HISTORY_URL[v.region] + v.n, 'default', true);
    const data = JSON.parse(text);
    if (!data || data.v !== v.n || data.start !== v.start || !data.matches || typeof data.matches !== 'object') return out;
    for (const [id, list] of Object.entries(data.matches).slice(0, LATEST_MATCHES_MAX)) {
      if (!WEEK_ID_RE.test(id) || id[0] !== v.region || !Array.isArray(list) || list.length !== v.n
        || !list.every((s, i) => s && typeof s === 'object' && s.id === i + 1) || latestOver(text, list)) continue;
      out.set(id, list);
    }
  } catch { /* no history: the bodies that need it are left out */ }
  return out;
}

function startLatest(url) {
  latestAsked = true;
  latestAskedAt = Date.now();
  if (document.visibilityState !== 'hidden') latestMissed = false;
  return latestRead(url);
}

// The slack: a map's reads are MAP_REFRESH_MS (= LATEST_GAP_MS) apart, each
// asking after its own game answer, so the next can come a few ms short.
const latestGapOver = (now) => now - latestAskedAt >= LATEST_GAP_MS - 1000;

const latestTold = (now) => now - latestSummaryAt <= LATEST_SUMMARY_FRESH_MS;

// Keeps what a summary of /api/latest says of each match. `merge`: a push names only the matches it moved.
function latestSummaryLearn(sum, merge = false) {
  const out = merge ? new Map(latestSummary) : new Map();
  for (const [id, e] of Object.entries(sum).slice(0, LATEST_MATCHES_MAX)) {
    if (!WEEK_ID_RE.test(id) || !e || typeof e !== 'object') continue;
    if (Number.isFinite(e.start) && Number.isFinite(e.score)) {
      out.set(id, { start: e.start, score: e.score, at: Number.isFinite(e.at) && e.at > 0 ? e.at * 1000 : undefined });
    }
  }
  latestSummary = out;
  latestSummaryAt = Date.now();
  // A body kept before the summary came: a first sight is redated, as keepNewestMatch does.
  for (const k of newestMatches.values()) {
    const at = summaryDate(k.match);
    if (at < k.at && !k.rose) { dateKeptBack(k, at); k.rose = steadyNow() - at <= KILLS_ALIVE_MS; }
  }
}

// The summary's `at` (ms) for `m`'s week and score; undefined otherwise.
function summaryDate(m) {
  const e = latestSummary.get(m.id);
  return e && e.start === Date.parse(m.start_time) && e.score === colorSum(m.scores) ? e.at : undefined;
}

// True when the summary holds `m`'s week with a higher score than `m`.
function summaryAhead(m) {
  const e = latestSummary.get(m.id);
  return !!e && e.start === Date.parse(m.start_time) && e.score > colorSum(m.scores);
}

// The ids of `shown` the copy holds with a new read, or null when it cannot answer the five-minute cycle at all. It can
// when its summary holds every match in `shown` for the week drawn and the newest `at`, on the servers' clock, is within
// LATEST_SUMMARY_FRESH_MS; a week it does not know (a reset, a tier added) is the game's to tell. A match whose own `at`
// is older (or missing) stood still for the readers: the copy would keep its old body, so the cycle reads it from the game.
function copyHolds(shown) {
  const now = Date.now() - ownClockLead;
  let newest = 0;
  const held = [];
  for (const m of shown) {
    const e = latestSummary.get(m.id);
    if (!e || e.start !== Date.parse(m.start_time)) return null;
    newest = Math.max(newest, e.at || 0);
    if (e.at > 0 && now - e.at <= LATEST_SUMMARY_FRESH_MS) held.push(m.id);
  }
  // A tier the board lacks, on a week it shows of that region.
  for (const [id, e] of latestSummary) {
    if (!shown.some((m) => m.id === id) && shown.some((m) => m.id[0] === id[0] && e.start === Date.parse(m.start_time))) return null;
  }
  return newest > 0 && now - newest <= LATEST_SUMMARY_FRESH_MS ? held : null;
}

// True when one of `ids` is a live match behind what our copy holds, or past its skirmish, and the
// last ask is LATEST_GAP_MS old. `behind`: the game just gave a body behind
// the kept one.
function latestWanted(ids, behind = false) {
  const now = Date.now();
  // A push read is due: the copy is on its way.
  if (!latestGapOver(now) || pushReadTimer) return false;
  const told = latestTold(now);
  return ids.some((id) => {
    const k = newestMatches.get(id);
    if (!k || !matchIsLive(k.match)) return false;
    return told ? summaryAhead(k.match) || skirmishAhead(k.match) : behind || now - steadyClockLead - k.at >= LATEST_QUIET_MS;
  });
}

// Offers the bodies of ids this visit already read from the game, but a new week inside the reset
// window that copyWeekHeldBack (js/standings.js) holds back; returns id -> the body kept. A count that changed is
// painted here: it can come with no body further along, and then no load draws it.
function offerLatest(bodies) {
  const out = new Map();
  const offered = bodies.filter((b) => newestMatches.has(b.id) && !copyWeekHeldBack(b, bodies));
  for (const body of offered) out.set(body.id, keepNewestMatch(body));
  if (latestTakenMoved) {
    latestTakenMoved = false;
    queueMicrotask(paintTakenCounts); // js/standings.js
  }
  return out;
}

// A read that answered after its paint: an open map whose match it moved
// reads again (mapAhead, js/popover.js), which paints the body kept. That read
// asks no copy: the body kept is the copy's, no longer behind what the
// summary or the push told.
function offerLate(bodies) {
  const was = new Map(bodies.map((b) => [b.id, newestMatches.get(b.id)]));
  const kept = offerLatest(bodies);
  const won = new Set(bodies.filter((b) => kept.get(b.id) === b && was.get(b.id)
    && matchIsBehind(was.get(b.id).match, b)).map((b) => b.id));
  if (won.size && mapAhead) mapAhead(won);
}

// `early`: a read already in the air. Waits only a moment
// for it: a hung /api must not slow the page, and what comes late is offered
// all the same, for the next paint.
async function mergeLatest(list, early) {
  let reading = early;
  if (!reading && latestWanted(list.map((m) => m.id))) reading = startLatest();
  if (!reading) return list;
  const timedOut = Symbol('late');
  const got = await Promise.race([reading, sleep(LATEST_WAIT_MS).then(() => timedOut)]);
  if (got === timedOut) {
    reading.then(offerLate);
    return list;
  }
  const kept = offerLatest(got);
  return list.map((m) => kept.get(m.id) || m);
}

// ---- The push: wss://wvwrelink.com/api/ws -------------------------------
// Only on wvwrelink.com (the Worker refuses any other Origin), while the tab is visible: a socket brings each newer
// copy's {matches: [{id, start, score, at}], version} (Live, worker/index.mjs), the matches learned as the summary is;
// that version, /api/latest?v=<at>.<tag>, is then read and offered like any other copy. Every tab hears a push at once,
// and a version's copy, final once written, is read from the database by the first ask in each data centre and from its
// cache after: so the read waits a random part of PUSH_SPREAD_MS, for the asks of the other tabs to find it there. Where
// the browser can open gzip the socket is asked as ?v=2, and behind each message comes a binary with the matches it
// moved (pushTake), which takes that read's place. The page sends only 'ping'; anything else closes the socket.
// Closed, it comes back after a random part of a doubling wait; refused (the Worker's ceilings) or PUSH_TRIES times in a
// row without a 'pong' or a version read, after PUSH_REST_MS: each try is a request on the day's quota. Showing the tab
// or the network back ('online') ends any wait, a rest no sooner than PUSH_SHOWN_MS after the last try.
const PUSH_URL = location.origin === 'https://wvwrelink.com' ? 'wss://wvwrelink.com/api/ws' : null;
const PUSH_SPREAD_MS = 3 * 1000;
const PUSH_RETRY_MS = 1000;            // the first wait's ceiling, doubled per failure
const PUSH_TRIES = 5;
const PUSH_REST_MS = 10 * 60 * 1000;   // half of it to half as much again
const PUSH_REFUSED = [4013, 1013];
const PUSH_SHOWN_MS = 60 * 1000;
const PUSH_PING_MS = 30 * 1000;        // plus a random part of as much again
const PUSH_PONG_MS = 10 * 1000;
const PUSH_MESSAGE_MAX = 8 * 1024;
const PUSH_DATA_MAX = 64 * 1024;       // bytes, as they come
const PUSH_DATA_OPEN_MAX = 512 * 1024; // bytes, open
// The least a version's read waits on a socket asked as ?v=2: the binary that takes its place is on its way.
const PUSH_DATA_WAIT_MS = 1000;
// A version further past the server clock than this is no one's (the Worker writes none
// over 60 s ahead, LATEST_AHEAD_S in worker/index.mjs).
const PUSH_AHEAD_MS = 70 * 1000;
// "<at>.<tag>", as the Worker names a version; only this goes into the URL.
const PUSH_VERSION_RE = /^([1-9]\d{9})\.[0-9a-f]{32}$/;
// A summary whose newest `at` is more than this past the newest version heard by
// the push or read (by its ?v= or a plain /api/latest) shows one the push missed:
// each write is pushed at once.
const PUSH_LATE_MS = 30 * 1000;
let pushSocket = null;
let pushFails = 0;   // sockets opened since the last 'pong' or version read
let pushTried = 0;
let pushRetryTimer = null;
let pushPingTimer = null;
let pushPongTimer = null;
let pushReadTimer = null;
let pushHeard = 0;   // s: the `at` of the newest version a message named, read or being read
// On this socket the last version read came by a push and nothing says one was missed since.
let pushOk = false;
// The binaries, opened one at a time in the order they came: each follows the one before.
let pushTaking = Promise.resolve();

const pushLive = () => pushOk && !!pushSocket && pushSocket.readyState === 1;

function startPush() {
  if (!PUSH_URL || typeof WebSocket !== 'function') return;
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') pushClose();
    else pushShown();
  });
  addEventListener('online', pushShown);
  pushOpen();
}

function pushShown() {
  const wait = pushFails < PUSH_TRIES ? 0 : pushTried + PUSH_SHOWN_MS - Date.now();
  if (wait <= 0) { pushOpen(); return; }
  clearTimeout(pushRetryTimer);   // the rest's, up to 15 min
  pushRetryTimer = setTimeout(() => { pushRetryTimer = null; pushOpen(); }, wait);
}

function pushOpen() {
  if (pushSocket || document.visibilityState === 'hidden') return;
  clearTimeout(pushRetryTimer);
  pushRetryTimer = null;
  pushTried = Date.now();
  pushFails = Math.min(pushFails + 1, PUSH_TRIES);
  let ws;
  const packed = typeof DecompressionStream === 'function';
  try { ws = new WebSocket(PUSH_URL + (packed ? '?v=2' : '')); } catch { pushRetry(); return; }
  if (packed) ws.binaryType = 'arraybuffer';
  pushSocket = ws;
  ws.onopen = () => pushPing(ws);
  ws.onmessage = (e) => pushMessage(ws, e.data);
  ws.onclose = (e) => pushGone(ws, e.code);
}

function pushClose() {
  clearTimeout(pushRetryTimer);
  pushRetryTimer = null;
  // A read given up: the next socket's first message names that version again.
  if (pushReadTimer) pushHeard = 0;
  clearTimeout(pushReadTimer);
  pushReadTimer = null;
  const ws = pushSocket;
  pushDrop();
  // A healthy socket closed by hiding the tab is not a failed try.
  if (ws && ws.readyState === 1) pushFails = Math.max(0, pushFails - 1);
  if (ws) ws.close();
}

function pushDrop() {
  pushSocket = null;
  pushOk = false;
  clearTimeout(pushPingTimer);
  clearTimeout(pushPongTimer);
}

// The socket closed, failed, or stopped answering.
function pushGone(ws, code) {
  if (pushSocket !== ws) return;
  const was = pushOk;
  pushDrop();
  if (PUSH_REFUSED.includes(code)) pushFails = PUSH_TRIES;
  pushRetry();
  if (was) pushDropped();
}

function pushRetry() {
  if (pushRetryTimer || document.visibilityState === 'hidden') return;
  const wait = pushFails < PUSH_TRIES ? Math.random() * PUSH_RETRY_MS * 2 ** pushFails
    : PUSH_REST_MS * (0.5 + Math.random());
  pushRetryTimer = setTimeout(() => { pushRetryTimer = null; pushOpen(); }, wait);
}

function pushPing(ws) {
  clearTimeout(pushPingTimer);
  pushPingTimer = setTimeout(() => {
    if (pushSocket !== ws) return;
    try { ws.send('ping'); } catch { /* closing: onclose follows */ }
    clearTimeout(pushPongTimer);
    pushPongTimer = setTimeout(() => {
      if (pushSocket !== ws) return;
      // A dead link can hold the close handshake for long: gone now.
      pushGone(ws);
      ws.close();
    }, PUSH_PONG_MS);
  }, PUSH_PING_MS * (1 + Math.random()));
}

// The wait before a retry starts again from its first only once a socket has
// lasted: a 'pong', or a version read through it.
function pushMessage(ws, data) {
  if (pushSocket !== ws) return;
  if (data === 'pong') {
    pushFails = 0;
    clearTimeout(pushPongTimer);
    pushPing(ws);
    return;
  }
  if (typeof data !== 'string') {
    pushTaking = pushTaking.then(() => pushTake(ws, data)).catch(() => { /* the version's read is due */ });
    return;
  }
  let list, version;
  try {
    if (data.length > PUSH_MESSAGE_MAX) return;
    const msg = JSON.parse(data);
    list = msg && Array.isArray(msg.matches) ? msg.matches.slice(0, LATEST_MATCHES_MAX) : [];
    version = msg && typeof msg.version === 'string' ? PUSH_VERSION_RE.exec(msg.version) : null;
  } catch { return; }
  const sum = {};
  let newest = 0;
  const ahead = (Date.now() - ownClockLead + PUSH_AHEAD_MS) / 1000;
  for (const m of list) {
    if (!m || typeof m.id !== 'string' || !WEEK_ID_RE.test(m.id)
      || ![m.start, m.score, m.at].every(Number.isSafeInteger) || m.at <= 0 || m.at > ahead) continue;
    sum[m.id] = { start: m.start, score: m.score, at: m.at };
    newest = Math.max(newest, m.at);
  }
  if (!newest) return;
  latestSummaryLearn(sum, true);
  // Without a version (no VERSION_KEY on the Worker) nothing can be read: the peek stays.
  const at = version ? Number(version[1]) : 0;
  if (at > Math.max(pushHeard, latestHeldAt) && at <= ahead) {
    pushHeard = at;
    clearTimeout(pushReadTimer);
    pushReadTimer = setTimeout(() => pushRead(at, version[0]),
      (ws.binaryType === 'arraybuffer' ? PUSH_DATA_WAIT_MS : 0) + Math.random() * PUSH_SPREAD_MS);
  }
}

// The text of a binary; rejects past PUSH_DATA_OPEN_MAX, counted as it opens: a small message can hold a huge one.
function pushUnpack(data) {
  let size = 0;
  const counted = new TransformStream({
    transform(part, out) {
      size += part.byteLength;
      if (size > PUSH_DATA_OPEN_MAX) throw new Error('too large');
      out.enqueue(part);
    }
  });
  return new Response(new Blob([data]).stream().pipeThrough(new DecompressionStream('gzip')).pipeThrough(counted)).text();
}

// {version, prev, matches}: the entries of /api/latest that version wrote (Live.sendMatches, worker/index.mjs).
// Over a copy held up to `prev` they make that version's whole, and its read is given up. Anything else, a
// throw too, leaves the bodies in hand as they are, and the read the notice set brings the whole copy.
async function pushTake(ws, data) {
  if (!(data.byteLength <= PUSH_DATA_MAX)) return;
  const text = await pushUnpack(data);
  const msg = JSON.parse(text);
  const at = Number((PUSH_VERSION_RE.exec(msg.version) || [])[1]);
  // The notice came first and passed the clock's check: a version it did not name is no one's.
  if (!(at > latestHeldAt && at <= pushHeard)) return;
  if (!Number.isSafeInteger(msg.prev) || msg.prev < 0 || msg.prev > latestHeldAt) return;
  // offerLatest drops a match this page has not read, and whether a week may turn is judged by the newest body of the
  // copy (copyTurnsTier): both take the whole copy.
  if (!msg.matches.length || !msg.matches.every((e) => newestMatches.has(e.id))) return;
  if (['NA', 'EU'].some((region) => regionResetting(region, steadyNow()))) return;
  const bodies = await latestBodies({ text, data: msg });
  // Hiding the tab lets the socket go too.
  if (bodies.length !== msg.matches.length || pushSocket !== ws) return;
  floorClock(at);
  offerLate(bodies);
  // A match an earlier copy had to leave out, or a new week the reset held back (copyWeekHeldBack), comes only with a
  // whole copy: until then this version is not held.
  const behind = [...newestMatches.values()].some(({ match }) => {
    const told = latestSummary.get(match.id);
    if (!told || told.at > at * 1000) return false;
    return told.start > Date.parse(match.start_time) || (matchIsLive(match) && summaryAhead(match));
  });
  if (!behind) {
    latestHeldAt = Math.max(latestHeldAt, at);
    latestMissed = false;
    pushConfirm();
    pushOk = true;
    pushFails = 0;
    if (at >= pushHeard) {
      clearTimeout(pushReadTimer);
      pushReadTimer = null;
    }
  }
  pushLanded();
}

// The bodies in hand offered again, as a whole copy offers the matches its version did not move: how long each went
// without an answer (matchAnsweredAt, missedLastOffer in js/maps-early.js) dates its next move. Each with a copy's mark,
// or it would count as the game's own answer (gameAnsweredAt); one of another score than the copy's keeps its own mark.
function pushConfirm() {
  for (const { match: m } of [...newestMatches.values()]) {
    if (!latestSummary.has(m.id)) continue;
    const at = summaryDate(m);
    const again = { ...m };
    latestBodyAt.set(again, at);
    keepNewestMatch(again);
    if (at === undefined) newestMatches.get(m.id).match = m;
  }
}

async function pushRead(at, version) {
  if (document.visibilityState === 'hidden') return;
  const ws = pushSocket;
  // pushReadTimer stays set through the waits, so pushClose gives this read up too;
  // a newer version or that close changes it.
  const due = pushReadTimer;
  let bodies = [];
  // The read in the air may bring this version: its `at` tells first, its bodies come after.
  const air = latestPlain;
  if (air) {
    await air.held;
    if (pushReadTimer !== due) return;
    if (at <= latestHeldAt) {
      bodies = await air.bodies;
      if (pushReadTimer !== due) return;
    }
  }
  pushReadTimer = null;
  const lasted = () => { if (ws && ws === pushSocket) { pushOk = true; pushFails = 0; } };
  // Another read brought that version first, its bodies maybe after the paint: the push named it all the same.
  if (!air && at <= latestHeldAt) { lasted(); pushLanded(); return; }
  if (!bodies.length) bodies = await startLatest(LATEST_URL + '?v=' + version);
  if (bodies.length) {
    lasted();
    offerLate(bodies);
    pushLanded();
  } else if (at === pushHeard && pushLive()) {
    pushOk = false;
    pushDropped();
  }
}

// From the peek (js/standings.js): `newest` (ms) is the summary's newest `at`.
function pushMissed(newest) {
  if (!pushLive() || newest - Math.max(pushHeard, latestHeldAt) * 1000 <= PUSH_LATE_MS) return;
  pushOk = false;
  pushDropped();
}

// True when `offered` should take the place of `kept` as a team's match:
// never an earlier week over a later one; the same week, the live body over
// an ended one. An unreadable start_time falls to the same-week rule.
function matchReplaces(offered, kept) {
  const a = Date.parse(offered.start_time);
  const b = Date.parse(kept.start_time);
  if (Number.isFinite(a) && Number.isFinite(b) && a !== b) return a > b;
  return !(matchIsLive(kept) && !matchIsLive(offered));
}

const matchHasTeam = (m, teamId) => !!m && typeof m.id === 'string'
  && !!m.all_worlds && typeof m.all_worlds === 'object' && colorForTeam(m, teamId) !== null;

// The newest-week body already in hand that holds the team, or null.
function keptMatchWithTeam(teamId) {
  let best = null;
  const bodies = [...matchDataCache.values(), ...[...newestMatches.values()].map((k) => k.match)];
  for (const m of bodies) {
    if (matchHasTeam(m, teamId) && (!best || matchReplaces(m, best))) best = m;
  }
  return best;
}

const NEXT_WEEK_TIMEOUT_MS = 4000;

// The current match for a team ID, cached by team and match ID so guilds sharing a team never trigger duplicate
// requests. Only a match that holds the team is returned or remembered: ?world= has answered with another team's match
// during a relink. Order: the cached pair, bodies already in hand, then ?world= (read again, in parallel, when the first
// answer lacks the team). A body behind the week this browser remembers for the team does not count; when nothing else
// does, the remembered line-up is returned, uncached (weekLineup). Otherwise it throws and keeps nothing.
// A body in hand whose week is over gives way to the game's new one, and neither is kept: one would put two weeks on the
// board, the other last week back on a board that turned during the read.
async function getMatchForTeam(teamId) {
  let match = null;
  if (teamToMatchId.has(teamId)) {
    const cached = matchDataCache.get(teamToMatchId.get(teamId));
    if (matchHasTeam(cached, teamId)) match = cached;
    else teamToMatchId.delete(teamId);
  }
  if (!match) match = keptMatchWithTeam(teamId);

  const line = weekLineupOfTeam(teamId);
  const lineStart = line ? Date.parse(line.start_time) : NaN;
  const fits = (m) => matchHasTeam(m, teamId) && !(Date.parse(m.start_time) < lineStart);
  const url = `${API_BASE}/wvw/matches?world=${encodeURIComponent(teamId)}`;
  if (match && fits(match)) {
    if (!matchIsLive(match)) {
      // MAX_RETRIES as the attempt: a refused read is not asked again.
      const nextWeek = async () => {
        const next = asList(await fetchJson(url, MAX_RETRIES, 'no-store', NEXT_WEEK_TIMEOUT_MS)).find((m) => fits(m) && matchIsLive(m));
        return next || Promise.reject(new Error('Still the old week'));
      };
      return Promise.any(Array.from({ length: MATCH_REREADS }, nextWeek)).catch(() => keptMatchWithTeam(teamId) || match);
    }
  } else {
    match = null;
    const firstWith = (raw) => asList(raw).find(fits);
    try {
      match = firstWith(await fetchMatches(url));
      if (!match) {
        for (const r of await rereadSettled(url)) {
          if (r.status !== 'fulfilled') continue;
          const kept = firstWith(asList(r.value).map(keepNewestMatch));
          if (kept) { match = kept; break; }
        }
      }
    } catch { /* no answer: the line-up below, or the throw */ }
  }

  if (!match && line) return line;
  if (!match) throw new Error('No match holds this team yet');
  teamToMatchId.set(teamId, match.id);
  matchDataCache.set(match.id, match);
  return match;
}

function colorForTeam(match, teamId) {
  return COLORS.find((c) => matchTeamId(match, c) === String(teamId)) || null;
}

// Runs `fn` on an interval while the tab is visible, and at once when it is shown again if enough time has
// passed. Skips a run if the previous one is still in flight. An fn that returns false skipped its work, so
// the run does not count and the next tick or show tries again. Returns the run, for a caller that owes one
// (the same guards apply).
function schedulePeriodicRefresh(fn, intervalMs) {
  let inFlight = false;
  // Seeded with "now": callers load right before scheduling, and without it a quick
  // tab away and back would duplicate that refresh.
  // Two clocks, either enough: performance.now() stands still while some devices sleep,
  // and Date.now() jumps back when the device clock is set back.
  let lastRun = performance.now();
  let lastDate = Date.now();

  const run = async () => {
    if (inFlight || document.visibilityState === 'hidden') return;
    // The slack: a tick that ran a few ms late leaves the next one a few ms short
    // of the interval, and the guard would drop it.
    const need = intervalMs - 1000;
    if (performance.now() - lastRun < need && Date.now() - lastDate < need) return;
    inFlight = true;
    // Stamped before the work, not after: setInterval fires on exact multiples of
    // intervalMs, so stamping at the end puts the next tick just under the guard
    // above and drops every other one.
    const before = lastRun, beforeDate = lastDate;
    lastRun = performance.now();
    lastDate = Date.now();
    try {
      if (await fn() === false) { lastRun = before; lastDate = beforeDate; }
    } catch {
      // fn() handles its own errors; this only keeps a future mistake from leaving an unhandled rejection.
    } finally {
      inFlight = false;
    }
  };

  setInterval(run, intervalMs);
  document.addEventListener('visibilitychange', run);
  return run;
}
