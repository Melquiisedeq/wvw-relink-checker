// wvwrelink.com/api. What it accepts, and what is worth reporting: SECURITY.md.
//
//   POST /api/ingest/kills    the kills script, after a tick that moved a match, or one that still owes rows
//                              an earlier push did not land
//   POST /api/ingest/relink   the teams notice script, after every tick
//   POST /api/ingest/latest-supa-us, latest-supa-eu
//                              the outside readers of the game API: the newest match bodies, each match's finished
//                              skirmishes into history, and its last finished one (the week's 84th while it runs)
//                              into board, kept for good
//   GET  /api/health            when each last reported; nothing else
//   GET  /api/captures-trial    each match's captures by type, counted and estimated, and how the estimate does on
//                              stretches the Worker saw whole (trialNext); for a script, the page does not read it
//   GET  /api/kills            the last 30 minutes of kills, each match's newest older row (up to 3 h back) and its kills' last move, for the map corner and swords
//   GET  /api/relink           relink!A1 as numbers, for the teams notice
//   GET  /api/latest            each match's newest body, what each team took this week, by type and tier once the week is whole (takenOf),
//                              and the last half hour's kills and deaths of each team on each map (fights.mjs)
//   GET  /api/latest/summary     the same without the bodies: id, start, score, at, by, hist
//   GET  /api/latest?v=<at>.<tag>  the same, for the version a push named (tag: VERSION_KEY); 404 for any other
//   GET  /api/history/<1|2>?v=<n>  a region's finished skirmishes, n of them, this week
//   GET  /api/ws               a WebSocket that carries nothing in: each newer copy the ingest
//                              stores, as {matches: [{id, start, score, at}], version: "<at>.<tag>"}
//                              (the Live object; no version without VERSION_KEY)
//   GET  /api/ws?v=2           the same, and behind each version the matches it moved, as /api/latest
//                              serves them, in one gzip binary (Live.sendMatches)
//   POST /api/ingest/notes     the notes script, the wiki's update notes, every 6 hours
//   GET  /api/notes            the WvW lines of the game's update notes, with when the wiki was last read
//   daily, on a schedule       kills older than KEEP_DAYS are deleted
//
// A message is signed by its script with a secret of its own:
//   x-wvw-time  epoch seconds
//   x-wvw-sig   hex HMAC-SHA256 of  time + "\n" + path + "\n" + body
// The path is signed so a message cannot be replayed against another source.
//
// The latest entrance decides by the signed summary and the match's score, never by a reader's clock;
// a body is checked against its summary, and its objectives' owners are counted (takenNext).

import { hiddenCaptures, tierOf } from './captures.mjs';
import { fightsNext, fightsOf } from './fights.mjs';
import { acceptNotes, servedNotes } from './notes.mjs';

const MAX_BYTES = 64 * 1024;
// The Worker's HMAC, and the object's hash of each part and parse, run over the whole message,
// each inside its request's CPU limit: a reader sends more than this in several messages.
const MAX_BYTES_LATEST = 256 * 1024;
const MAX_SKEW_S = 300;
// Plain JSON: a match's body without its finished skirmishes, and those apart.
const MAX_LIVE = 64 * 1024;
const MAX_HIST = 64 * 1024;
const SOURCES = {
  kills: 'INGEST_KILLS', relink: 'INGEST_RELINK',
  'latest-supa-us': 'INGEST_LATEST_SUPA_US', 'latest-supa-eu': 'INGEST_LATEST_SUPA_EU',
  notes: 'INGEST_NOTES'
};
// When a region's weekly match starts, UTC (day 0 = Sunday).
const RESET = { 1: { day: 6, hour: 2 }, 2: { day: 5, hour: 18 } };
// Past this a match has had no update and its tier is gone; /api/latest drops it.
const LATEST_KEEP_S = 2 * 3600;
// The newest body older than this and /api/latest answers 503.
const STALE_LATEST_S = 10 * 60;
// A match's score, its three teams together, cannot rise faster than this a minute on average
// (the war score's busiest skirmish stays far below); one minute can pass it, and SCORE_SLACK
// is the room for that. A message past both is a damaged read or a stolen secret.
const MAX_SCORE_PER_MIN = 1000;
const SCORE_SLACK = 2000;
// A week is 84 skirmishes of 2 hours.
const SKIRMISH_MS = 2 * 3600e3;
const SKIRMISHES = 84;
const MAX_VP_PER_SKIRMISH = 60;
const LATEST_KEY = 'https://wvwrelink.com/api/latest';
const SUMMARY_KEY = 'https://wvwrelink.com/api/latest/summary';
// The max-age of each read, both in its answer and on a copy served from the cache.
const LATEST_MAX_AGE = 5;
const SUMMARY_MAX_AGE = 5;
// A version is the `at` of the ingest that wrote it, unique and rising (latestUpsertSql), so
// its copy never changes once written and is kept from the first read.
const LATEST_VERSION_MAX_AGE = 60;
// A version is asked as <at>.<tag> (versionTag), so only one the ingest minted reaches D1.
// A VERSION_KEY under MIN_SECRET characters counts as none, with nothing logged.
const VERSION_DOMAIN = 'latest-version:';
// How far past the clock an ingest's `at` may run (latestUpsertSql); past it the message is
// not written. The score-rise rule compares `at` with the clock, and far ahead it would hold
// the match still.
const LATEST_AHEAD_S = 60;
// The objectives a capture pays for; the others (spawns, ruins, mercenary camps) are not counted.
const TAKEN_TYPES = ['Camp', 'Tower', 'Keep', 'Castle'];
const TEAMS = ['Red', 'Blue', 'Green'];
// An objective's capture value past this counts this much: a body cannot add more per objective
// than the game pays for a keep at its top tier.
const MAX_CAPTURE = 500;
// The flips each map keeps, for the busiest map: those of the last 30 minutes.
const FLIPS_WINDOW_S = 30 * 60;
// The objectives and maps counted of a body, the rest ignored, and the flips each map keeps. A match has 4 maps and
// about 90 objectives; 300 flips is far more than a whole match takes in the 30 minutes, all on one map. They bound what a
// stolen reader secret adds a message, and the stored lists every message parses.
const MAX_OBJECTIVES = 120;
const MAX_MAPS = 8;
const MAX_MAP_FLIPS = 300;
// Between two bodies further apart than this an objective can be taken twice, and the captures not seen are estimated
// (captures.mjs); past the second, nothing is: the estimate was never measured near it, and its work grows with the gap.
// Above 5 minutes, what the score of a match with nobody in it takes to move.
const STALL_S = 330;
const MAX_STALL_S = 3 * 3600;
// The stretches the trial hides, in turn.
const TRIAL_MIN = [10, 20, 30, 45];
const TRIAL_KEY = 'https://wvwrelink.com/api/captures-trial';
const TRIAL_MAX_AGE = 60;
// Past this, or not the shape takenNext writes, the stored flips start over.
const MAX_FLIP_TIMES_BYTES = 32 * 1024;
const HISTORY_KEY = 'https://wvwrelink.com/api/history/';
// A version whose every match is in: it never changes. One with a match missing or behind: a minute.
const HISTORY_MAX_AGE = 4 * 3600;
const HISTORY_PARTIAL_MAX_AGE = 60;
// What a version that is not the current one, or not there yet, answers.
const HISTORY_MISS_MAX_AGE = 10;
// The scripts make 128 hex characters; a short secret fails loudly rather than work weakly.
const MIN_SECRET = 64;
const NOTES_KEY = 'https://wvwrelink.com/api/notes';
// The notes change a few times a month: the read is kept a few minutes.
const NOTES_MAX_AGE = 300;
// The daily cleanup deletes kills older than this: two weeks keeps the running match and the one before it.
const KEEP_DAYS = 14;
// What GET /api/kills carries in full: the page wants a reading at least ten minutes old, and the
// rest is room for a late tick. kills.gs writes a match only when its score rose, so a frozen
// match also carries its newest older row, up to BASE_MS back.
const RECENT_MS = 30 * 60e3;
const BASE_MS = 3 * 3600e3;
// The page's kills window: it counts from a reading this much older than the
// match's clock, so a stopped match also needs one that far behind its newest.
const KILLS_WINDOW_MS = 10 * 60e3;
// How far back the kills' last move is sent: under the page's FIGHT_STALE_MS in js/maps-early.js,
// less the base's lead and the body's age.
const MOVE_MS = 2.5 * 3600e3;
// A kills message that lets in no line skips the rebuild while the body is younger than this. Older, it rebuilds: this
// bounds how much sooner /api/kills's 503 can come than with every message rebuilding.
const KILLS_SKIP_MS = 60e3;
// Past these a source counts as stopped, and the reads answer 503 so the page goes to the sheet.
const STALE_KILLS_S = 20 * 60;
const STALE_RELINK_S = 45 * 60;
// Every match id the entrance accepts, so the rebuild and the cleanup read the kills table by its key.
const MATCHES = [];
for (const r of [1, 2]) for (let t = 1; t <= 9; t++) MATCHES.push(r + '-' + t);

export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);
    if (url.pathname === '/api/ws') return openSocket(request, env);
    const m = /^\/api\/ingest\/([a-z]+(?:-[a-z]+)*)$/.exec(url.pathname);
    if (m) {
      if (request.method !== 'POST') return text(405, 'method');
      return accept(request, env, ctx, m[1], url.pathname);
    }
    if (url.pathname === '/api/latest' && url.search.startsWith('?v=')) {
      if (request.method !== 'GET') return text(405, 'method');
      try {
        return await readLatestVersion(env, ctx, url);
      } catch (e) {
        console.log(JSON.stringify({ read: 'latest version', failed: String(e) }));
        return text(503, 'unavailable');
      }
    }
    if (url.pathname === '/api/notes') {
      if (request.method !== 'GET') return text(405, 'method');
      try {
        return await readNotes(env, ctx, url);
      } catch (e) {
        console.log(JSON.stringify({ read: 'notes', failed: String(e) }));
        return text(503, 'unavailable');
      }
    }
    if (url.pathname.startsWith('/api/history/')) {
      if (request.method !== 'GET') return text(405, 'method');
      try {
        return await readHistory(env, ctx, url);
      } catch (e) {
        console.log(JSON.stringify({ read: 'history', failed: String(e) }));
        return text(503, 'unavailable');
      }
    }
    // hasOwn: only a route named below is a read, never something inherited.
    if (Object.hasOwn(READS, url.pathname)) {
      if (request.method !== 'GET') return text(405, 'method');
      // Any failure is a 503: the page falls back the same on any of them, so a 500 would say nothing more.
      try {
        return await READS[url.pathname](env, ctx);
      } catch (e) {
        console.log(JSON.stringify({ read: url.pathname, failed: String(e) }));
        return text(503, 'unavailable');
      }
    }
    return text(404, 'not found');
  },

  async scheduled(event, env) {
    const r = await env.DB.prepare(cleanupSql)
      .bind(Date.now() - KEEP_DAYS * 86400e3, ...MATCHES).run();
    console.log(JSON.stringify({ cleanup: true, deleted: r.meta && r.meta.changes }));
    // Only a cleanup that ran to here moves the mark; check-worker.mjs reads it.
    await env.DB.prepare(
      "INSERT INTO source (name, t, received) VALUES ('cleanup', 0, ?1) " +
      'ON CONFLICT (name) DO UPDATE SET received = ?1'
    ).bind(nowS()).run();
  }
};

async function accept(request, env, ctx, source, path) {
  const secret = Object.hasOwn(SOURCES, source) && env[SOURCES[source]];
  if (!secret) return refuse(404, source, 'unknown source or no secret');
  if (secret.length < MIN_SECRET) return refuse(404, source, 'secret too short');

  // Nothing up to the signature touches the database.
  const t = request.headers.get('x-wvw-time') || '';
  const sig = request.headers.get('x-wvw-sig') || '';
  if (!/^\d{10}$/.test(t) || !/^[0-9a-f]{64}$/.test(sig)) return refuse(401, source, 'no signature');
  const now = Math.floor(Date.now() / 1000);
  if (Math.abs(now - Number(t)) > MAX_SKEW_S) return refuse(401, source, 'time skew ' + (now - Number(t)));
  const max = source.startsWith('latest-') ? MAX_BYTES_LATEST : MAX_BYTES;
  if (Number(request.headers.get('content-length') || 0) > max) return refuse(413, source, 'declared size');
  const body = await readCapped(request, max);
  if (!body) return refuse(413, source, 'size');

  const key = await verifyKey(secret);
  const head = ENC.encode(t + '\n' + path + '\n');
  const signed = new Uint8Array(head.length + body.length);
  signed.set(head, 0);
  signed.set(body, head.length);
  // verify() compares in constant time.
  if (!await crypto.subtle.verify('HMAC', key, fromHex(sig), signed)) {
    return refuse(401, source, 'bad signature');
  }

  if (source.startsWith('latest-')) return relay(env, source, body, t);

  // Signed from here on, so a failure below is our bug or Google's; it is still never written.
  let data;
  try {
    data = JSON.parse(new TextDecoder().decode(body));
  } catch {
    return refuse(400, source, 'not JSON');
  }
  if (source === 'notes') {
    const done = await acceptNotes(env.DB, data, Date.now(), () => claimTime(env.DB, source, Number(t), now));
    if (typeof done === 'string') return refuse(422, source, done);
    if (!done) return refuse(409, source, 'replay or out of order');
    console.log(JSON.stringify({ source, ok: true, ...done }));
    return text(200, 'ok');
  }
  const statement = source === 'kills'
    ? killsStatement(env.DB, data, Number(t), Date.now())
    : relinkStatement(env.DB, data, Number(t));
  if (typeof statement === 'string') return refuse(422, source, statement);

  // Replay guard, alone and first: only a message signed after the last one
  // accepted gets through, and it claims its place before writing anything.
  if (!await claimTime(env.DB, source, Number(t), now)) return refuse(409, source, 'replay or out of order');

  const entered = (await statement.run()).meta.changes;
  console.log(JSON.stringify(source === 'kills' ? { source, ok: true, entered } : { source, ok: true }));
  // Apart from the insert, and after it: the rows are kept even if this
  // fails, and the next message that lets in a line, or comes KILLS_SKIP_MS on, rebuilds it.
  if (source === 'kills') {
    try {
      await rebuildRecent(env.DB, now, false, !entered);
    } catch (e) {
      console.log(JSON.stringify({ source, recent: 'failed', why: String(e) }));
    }
  }
  return text(200, 'ok');
}

// ?1: the message's n matches as [id, start, score, sha, raw, ...TAKEN_COLS]; ?2: the clock; ?3: the reader; from ?5, in
// the order of ?1: each match's live part, the `gz` text, a parameter of its own so it is not escaped again inside ?1. D1
// binds at most 100 parameters a query (developers.cloudflare.com/d1/platform/limits/); checkSummary lets in at most 18
// matches. Every row it writes gets one `at`: the clock, or one past the newest stored when that is not under it, so each
// ingest that applies anything is a version of its own, even two in one second; none, past LATEST_AHEAD_S. SQLite runs a
// SELECT that reads the table it inserts into to the end before writing, so the newest is the one from before this message.
//
// ?4, {id: at}: the stored rows the TAKEN_COLS were carried from; a match is written only if that row is still the
// stored one. A match with no stored row has no `at` there, so a row another message wrote meanwhile stays.
const TAKEN_COLS = ['taken_red', 'taken_blue', 'taken_green', 'flips_red', 'flips_blue', 'flips_green', 'flip_times', 'owners', 'taken_types', 'fights'];

const upserts = new Map();
function latestUpsertSql(n) {
  if (!upserts.has(n)) upserts.set(n, upsertSql(n));
  return upserts.get(n);
}

function upsertSql(n) {
  const cols = ['id', 'start', 'score', 'at', 'reader', 'gz', 'sha', 'raw', ...TAKEN_COLS];
  const pick = (i) => "json_extract(j.value, '$[" + i + "]')";
  const gz = 'CASE j.key ' + Array.from({ length: n }, (_, i) => 'WHEN ' + i + ' THEN ?' + (5 + i)).join(' ') + ' END';
  const values = cols.map((c, k) => (c === 'at' ? 'v.at' : c === 'reader' ? '?3' : c === 'gz' ? gz : pick(k < 3 ? k : k - 3)));
  const set = cols.filter((c) => c !== 'id').map((c) => c + ' = excluded.' + c).join(', ');
  return 'INSERT INTO latest (' + cols.join(', ') + ') ' +
    'SELECT ' + values.join(', ') + ' ' +
    'FROM json_each(?1) j, (SELECT MAX(?2, COALESCE(MAX(at), 0) + 1) AS at FROM latest) v WHERE v.at <= ?2 + ' + LATEST_AHEAD_S + ' ' +
    'ON CONFLICT (id) DO UPDATE SET ' + set + ' ' +
    'WHERE latest.at = json_extract(?4, \'$."\' || latest.id || \'"\') AND ' +
    '(excluded.start > latest.start OR (excluded.start = latest.start AND excluded.score > latest.score ' +
    'AND excluded.score <= latest.score + ' + MAX_SCORE_PER_MIN + ' * ((?2 - latest.at) / 60.0) + ' + SCORE_SLACK + ')) ' +
    'RETURNING id, at';
}

// Each row of `rows` gets its TAKEN_COLS: what its teams took this week, counted against the body stored before it,
// and its fights (fights.mjs); returns {id: at} of the stored rows read, the lock of latestUpsertSql. A failure
// throws: a row stored without its counts would carry last week's into a new one.
async function takenRows(db, ms, rows, now) {
  const { results } = await db.prepare('SELECT id, start, at, ' + TAKEN_COLS.join(', ') +
    ' FROM latest WHERE id IN (SELECT value FROM json_each(?1))').bind(JSON.stringify(rows.map((r) => r[0]))).all();
  const read = {};
  for (const row of rows) {
    const m = ms.find((x) => x.id === row[0]);
    const prev = results.find((r) => r.id === m.id);
    if (prev) read[m.id] = prev.at;
    row.push(...takenNext(prev, m, now), fightsNext(prev && prev.fights, m.stored.value, m.start, now));
  }
  return read;
}

// The counts after this body: [points of red, blue, green, flips of red, blue, green, flip
// times, owners, types (typesNext)]. Each objective whose owner changed since the stored body gives its new owner
// one flip and the capture value it had in the stored body, not the one it has now: right after
// a flip the game shows the objective at its lowest tier. Whether the game pays that value is
// not checked. A new week, or no stored body, starts from nothing.
function takenNext(prev, m, now) {
  const counts = [0, 0, 0, 0, 0, 0];
  const own = ownersText(m.stored.value);
  // A row with no `owners` (cleared by hand in the console) is a first reading too.
  if (!prev || prev.start !== m.start || typeof prev.owners !== 'string') {
    const { r } = storedTypes(prev && prev.taken_types);
    return [...counts, '{}', own, JSON.stringify({ ...noTypes(), r, s: m.start, f: 0 })];
  }
  TAKEN_COLS.slice(0, 6).forEach((c, i) => { counts[i] = prev[c] || 0; });
  // No owner changed, the common case: the counts and the stored flips as they are. Flips past
  // the window stay stored until the next flip prunes them; takenOf counts by the row's `at`.
  if (prev.owners === own) return [...counts, typeof prev.flip_times === 'string' ? prev.flip_times : '{}', own, typesNext(prev, m, counts, now)];
  const owners = objectivesOf(m.stored.value);
  const times = storedTimes(prev.flip_times);
  const before = storedOwners(prev.owners);
  for (const o of owners) {
    const was = before.get(o.id);
    if (!was || was.team === o.team || o.team < 0) continue;
    counts[o.team] += was.points;
    counts[3 + o.team] += 1;
    if (!times.has(o.map)) times.set(o.map, [[], [], []]);
    times.get(o.map)[o.team].push(takenAt(o.flipped, now));
  }
  const kept = [];
  for (const [map, lists] of times) {
    // The map's newest MAX_MAP_FLIPS whatever the team, back in their lists.
    const recent = lists.flatMap((list, team) => list.filter((t) => t > now - FLIPS_WINDOW_S).map((t) => [t, team]))
      .sort((a, b) => a[0] - b[0]).slice(-MAX_MAP_FLIPS);
    if (!recent.length) continue;
    const out = [[], [], []];
    for (const [t, team] of recent) out[team].push(t);
    kept.push(JSON.stringify(map) + ':' + JSON.stringify(out));
  }
  return [...counts, '{' + kept.join(',') + '}', own, typesNext(prev, m, counts, now)];
}

// The text of `taken_types` after this body: {n: the flips counted by type and team (type * 3 + team), e and p: what
// hiddenCaptures adds to the flips by type and team and to the points by team, in hundredths, q: n and e together by the
// tier each was taken at ((type * 3 + team) * 4 + tier), in hundredths, t and r: the trial, s and f: the week and the
// row's flips it was written with}. `counts` are takenNext's, this body in.
//
// A version of the Worker from before the column moves the row and leaves the text as it was. Back on this one, s tells
// a text of another week, which starts over, and f one that missed flips, whose trial stretch is dropped.
function typesNext(prev, m, counts, now) {
  const total = (list) => list.reduce((a, b) => a + b, 0);
  let types = storedTypes(prev.taken_types);
  if (types.s !== m.start) types = { ...noTypes(), r: types.r };
  if (types.f !== total([prev.flips_red, prev.flips_blue, prev.flips_green])) types.t = null;
  const owners = objectivesOf(m.stored.value);
  const before = storedOwners(prev.owners);
  const seen = plainCount(before, owners);
  types.n = types.n.map((n, i) => n + seen.flips[i]);
  types.q = types.q.map((n, i) => n + seen.tiers[i] * 100);
  const gap = now - prev.at;
  if (gap > STALL_S && gap <= MAX_STALL_S) {
    const hidden = hiddenCaptures(before, owners, prev.at, now);
    types.e = types.e.map((n, i) => n + Math.round(hidden.flips[i] * 100));
    types.p = types.p.map((n, i) => n + Math.round(hidden.points[i] * 100));
    types.q = wholeTiers(hidden.tiers, hidden.flips, (n) => Math.round(n * 100)).map((n, i) => types.q[i] + n);
  }
  trialNext(types, owners, counts, gap, now);
  return JSON.stringify({ ...types, s: m.start, f: total(counts.slice(3)) });
}

// The trial of the estimate, read at /api/captures-trial alone. It keeps a body, counts as always for TRIAL_MIN
// minutes, then asks for the estimate as if nothing had come between, and adds up in `r`, by stretch: [stretches, then for
// each type and for the points the true count, the estimated one, how far off it was summed over the teams, the plain
// one, how far off that was], all but the first in hundredths. A stretch with a stall in it, or left long past its end by
// a version that did not know it, is dropped: its true count is not known, and the work of the estimate grows with it.
function trialNext(types, owners, counts, gap, now) {
  const { t, n } = types;
  const points = counts.slice(0, 3);
  let k = 0;
  if (t) {
    k = t.k;
    const long = now - t.at - TRIAL_MIN[k] * 60;
    if (gap <= STALL_S && long < 0) return;
    if (gap <= STALL_S && long <= STALL_S) {
      const before = ownersOf(t.o);
      const plain = plainCount(before, owners);
      const hidden = hiddenCaptures(before, owners, t.at, now);
      const sums = types.r[k];
      sums[0]++;
      for (let what = 0; what < 5; what++) {
        for (let team = 0; team < 3; team++) {
          const i = what * 3 + team;
          const real = what < 4 ? n[i] - t.n[i] : points[team] - t.p[team];
          const least = what < 4 ? plain.flips[i] : plain.points[team];
          const guess = least + (what < 4 ? hidden.flips[i] : hidden.points[team]);
          [real, guess, Math.abs(guess - real), least, Math.abs(least - real)].forEach((x, j) => { sums[1 + what * 5 + j] += Math.round(x * 100); });
        }
      }
    }
    k = (k + 1) % TRIAL_MIN.length;
  }
  types.t = { k, at: now, n, p: points, o: owners.map((o) => [o.id, o.team, o.points, o.flipped]) };
}

// `tiers` ((type * 3 + team) * 4 + tier) made whole by `round`, the four of each type and team adding up to its `flips`
// made whole by it: rounded one by one they would not.
function wholeTiers(tiers, flips, round) {
  return flips.reduce((out, all, i) => {
    const [, t1, t2, t3] = tiers.slice(i * 4, i * 4 + 4);
    const [from0, from1, from2, from3] = [all, t1 + t2 + t3, t2 + t3, t3].map(round);
    return out.concat(from0 - from1, from1 - from2, from2 - from3, from3);
  }, []);
}

// What two readings alone show was taken: a flip and the value before it to each new owner, by type and team and by
// team, and the flips by the tier before them too ((type * 3 + team) * 4 + tier).
function plainCount(before, owners) {
  const flips = Array(12).fill(0);
  const points = [0, 0, 0];
  const tiers = Array(48).fill(0);
  for (const o of owners) {
    const b = before.get(o.id);
    if (!b || b.team === o.team || o.team < 0) continue;
    flips[o.type * 3 + o.team]++;
    points[o.team] += b.points;
    tiers[(o.type * 3 + o.team) * 4 + tierOf(o.type, b.points)]++;
  }
  return { flips, points, tiers };
}

const noTypes = () => ({ n: Array(12).fill(0), e: Array(12).fill(0), p: [0, 0, 0], q: Array(48).fill(0), t: null, s: 0, f: 0, r: TRIAL_MIN.map(() => Array(26).fill(0)) });

// The stored types, each part from nothing when it is missing or not as written.
function storedTypes(text) {
  const out = noTypes();
  let x;
  try {
    x = JSON.parse(text);
  } catch {
    return out;
  }
  if (!x || typeof x !== 'object') return out;
  if (['n', 'e', 'p'].every((k) => isInts(x[k], out[k].length))) Object.assign(out, { n: x.n, e: x.e, p: x.p });
  if (isInts(x.q, 48)) out.q = x.q;
  if (Array.isArray(x.r) && x.r.length === TRIAL_MIN.length && x.r.every((l) => isInts(l, 26))) out.r = x.r;
  if (isInt(x.s) && isInt(x.f)) Object.assign(out, { s: x.s, f: x.f });
  const { t } = x;
  if (t && Object.hasOwn(TRIAL_MIN, t.k) && isInt(t.at) && isInts(t.n, 12) && isInts(t.p, 3) && Array.isArray(t.o)) out.t = t;
  return out;
}

const isInts = (list, n) => Array.isArray(list) && list.length === n && list.every(isInt);

// When an objective was taken, epoch s: the game's own date, since after the game's API stood still one reading brings
// flips of up to an hour before it. The clock when that is not a date (0), or is ahead of it.
const takenAt = (flipped, now) => (flipped > 0 && flipped <= now ? flipped : now);

// The stored flip times as a Map of map id -> [red, blue, green] lists of times, or an empty one
// when they are too long or not the shape written: a bad row must not stop the writes that would
// replace it.
function storedTimes(text) {
  const out = new Map();
  if (typeof text !== 'string' || text.length > MAX_FLIP_TIMES_BYTES) return out;
  let x;
  try {
    x = JSON.parse(text);
  } catch {
    return out;
  }
  if (!x || typeof x !== 'object' || Array.isArray(x)) return out;
  for (const [map, list] of Object.entries(x).slice(0, MAX_MAPS)) {
    if (Array.isArray(list) && list.length === 3 && list.every((l) => Array.isArray(l) && l.every(isInt))) out.set(map, list);
  }
  return out;
}

// The stored reading's objectives, from `owners`, as a Map of id -> {team, points, flipped}; empty when it is not what
// was written. `flipped` is null in a row written without it.
function storedOwners(text) {
  try {
    return ownersOf(JSON.parse(text));
  } catch {
    return new Map();
  }
}

function ownersOf(list) {
  if (!Array.isArray(list)) return new Map();
  return new Map(list.slice(0, MAX_OBJECTIVES).filter((e) => Array.isArray(e) && typeof e[0] === 'string' && isInt(e[1]) && isInt(e[2]))
    .map(([id, team, points, flipped]) => [id, { team, points, flipped: isInt(flipped) ? flipped : null }]));
}

// A body's objectives that a capture pays for: [{id, type (TAKEN_TYPES), team (TEAMS, -1 for none), points, map,
// flipped (the game's `last_flipped`, epoch s, 0 when it is not a date)}], each id once and on its own map ("<map id>-<n>"), at most MAX_OBJECTIVES on MAX_MAPS maps.
// Anything out of shape is skipped: the body is the readers', checked only for its id, week and scores.
function objectivesOf(body) {
  const out = [];
  eachObjective(body, (id, team, points, flipped, type, map) => out.push({ id, team, points, flipped, type, map }));
  return out;
}

// What JSON.stringify(objectivesOf(body).map((o) => [o.id, o.team, o.points, o.flipped])) gives, built straight from the
// walk: the id is digits and one dash, the rest integers, so nothing needs escaping and no object is made.
function ownersText(body) {
  let s = '[';
  eachObjective(body, (id, team, points, flipped) => {
    s += (s.length > 1 ? ',["' : '["') + id + '",' + team + ',' + points + ',' + flipped + ']';
  });
  return s + ']';
}

const OBJECTIVE_ID = /^\d{1,5}-\d{1,5}$/;
function eachObjective(body, visit) {
  const seen = new Set();
  let n = 0;
  const maps = body && Array.isArray(body.maps) ? body.maps.slice(0, MAX_MAPS) : [];
  for (const map of maps) {
    if (!map || !isInt(map.id) || !Array.isArray(map.objectives)) continue;
    const prefix = map.id + '-';
    for (const o of map.objectives) {
      if (!o || typeof o.id !== 'string' || !OBJECTIVE_ID.test(o.id) || !o.id.startsWith(prefix)) continue;
      const type = TAKEN_TYPES.indexOf(o.type);
      if (type < 0 || seen.has(o.id)) continue;
      if (n === MAX_OBJECTIVES) return;
      seen.add(o.id);
      n++;
      const points = isInt(o.points_capture) && o.points_capture > 0 ? Math.min(o.points_capture, MAX_CAPTURE) : 0;
      const flipped = typeof o.last_flipped === 'string' ? Math.floor(Date.parse(o.last_flipped) / 1000) : 0;
      visit(o.id, TEAMS.indexOf(o.owner), points, flipped > 0 ? flipped : 0, type, String(map.id));
    }
  }
}

async function claimTime(db, source, t, now) {
  const claim = await db.prepare(
    'UPDATE source SET t = ?1, received = ?2 WHERE name = ?3 AND t < ?1'
  ).bind(t, now, source).run();
  return !!claim.meta && claim.meta.changes === 1;
}

// What `write` gives, or null with a line: it never rejects.
async function orLogged(source, what, write) {
  try {
    return await write();
  } catch (e) {
    console.log(JSON.stringify({ source, [what]: 'failed', why: String(e) }));
    return null;
  }
}

// The latest entrance: <summary JSON, one line> "\n" <the parts, in the summary's order>.
// Per match the live part (the body with only its running skirmish) when the
// entry has `live`, then its finished skirmishes when it has `hist`; both plain JSON. Each part
// is checked alone, and one that fails is left out with the reason logged, the others kept.
async function acceptLatest(env, source, body, now, claim, tell, hold) {
  const nl = body.indexOf(10);
  if (nl < 0) return refuse(400, source, 'no summary line');
  let summary;
  try {
    summary = JSON.parse(new TextDecoder().decode(body.subarray(0, nl)));
  } catch {
    return refuse(400, source, 'summary not JSON');
  }
  const ms = checkSummary(summary, Date.now(), body.length - nl - 1);
  if (typeof ms === 'string') return refuse(422, source, ms);
  let at = nl + 1;
  const cut = (n) => body.subarray(at, at += n);
  const left = [];
  for (const m of ms) {
    if (m.live) {
      const live = await partOf(cut(m.live.bytes), m.live.sha256, (x, text) => liveShape(x, text, m));
      if (live.why) left.push(m.id + ' live ' + live.why);
      else m.stored = { text: live.text, value: live.value, sha256: m.live.sha256, raw: m.live.bytes };
    }
    if (!m.hist) continue;
    const hist = await partOf(cut(m.hist.bytes), m.hist.sha256, (x) => histShape(x, m.hist.n));
    if (hist.why) left.push(m.id + ' history ' + hist.why);
    else m.hist.text = hist.text;
  }
  if (left.length) console.log(JSON.stringify({ source, parts: 'left out', why: left }));
  if (ms.every((m) => !m.stored && !(m.hist && m.hist.text))) return refuse(422, source, 'no part');

  const claimed = await claim();
  if (!claimed) return refuse(409, source, 'replay or out of order');

  // One statement for the whole message, atomic in SQLite: two readers at once cannot make a match go back. A first
  // write enters (checkSummary bounded its score); after that a newer week wins, and in the same week a higher score, within
  // what it can rise by our clock, not the reader's (upsertSql).
  const stored = ms.filter((m) => m.stored);
  const rows = stored.map((m) => [m.id, m.start, m.score, m.stored.sha256, m.stored.raw]);
  const texts = stored.map((m) => m.stored.text);
  const applied = [];
  const lost = [];
  let version = now;

  // Every match of the message, applied or not: the other reader may have the
  // same score and the same skirmish. Neither write waits for the upsert, and each
  // one's failure only logs: without schema-005 or schema-006 the message still goes in.
  const off = ms.filter((m) => typeof m.board === 'string');
  if (off.length) console.log(JSON.stringify({ source, board: 'left out', why: off.map((m) => m.id + ' ' + m.board) }));
  const board = orLogged(source, 'board', () => boardInsert(env.DB, ms, Date.now()));
  const history = orLogged(source, 'history', () => historyInsert(env.DB, ms, now));
  try {
    if (rows.length) {
      const taken = await takenRows(env.DB, ms, rows, now);
      let { results, meta } = await env.DB.prepare(latestUpsertSql(rows.length))
        .bind(JSON.stringify(rows), now, source, JSON.stringify(taken), ...texts).all();
      // https://developers.cloudflare.com/d1/worker-api/prepared-statements/ says a write's
      // `results` are empty: if RETURNING gave none and rows changed, this message's are the
      // reader's newest (supabase/reader.mjs sends its messages one at a time).
      if (!results.length && meta && meta.changes > 0) {
        ({ results } = await env.DB.prepare(
          'SELECT id, at FROM latest WHERE reader = ?1 AND at = (SELECT MAX(at) FROM latest WHERE reader = ?1)'
        ).bind(source).all());
      }
      const won = new Set(results.map((r) => r.id));
      for (const m of ms) if (m.stored) (won.has(m.id) ? applied : lost).push(m);
      if (results.length) version = results[0].at;
    }
  } catch (e) {
    // No write is left in flight behind the 503.
    await Promise.all([board, history, claimed.copied]);
    throw e;
  }
  // The kills lines of the matches that moved, through the same rule as the
  // sheet's. Stamped by our clock: a reader's runs up to 5 min off, and
  // a line in its future would keep out every source's lines until then.
  // Sent before the answer goes, so before the same reader's next message.
  let entered = null;
  if (applied.length) {
    const at = Date.now();
    const lines = applied.map((m) => [m.id, at, ...m.kills, m.start, m.score]);
    entered = orLogged(source, 'kills', async () => (await killsInsert(env.DB, lines, true).run()).meta.changes);
  }
  const jumps = lost.length ? orLogged(source, 'jumps', () => logJumps(env.DB, source, lost, now)) : null;
  await history;
  // Never rejects: it may run past the answer.
  const rest = (async () => {
    if (await entered) await orLogged(source, 'recent', () => rebuildRecent(env.DB, now, true));
    await jumps;
    await claimed.copied;
    console.log(JSON.stringify({ source, ok: true, applied: applied.length, lost: lost.length, board: await board, history: await history }));
  })();
  const held = hold(rest);
  // What the tabs read first on the notice, latest and history, must already be in D1.
  if (applied.length) {
    // The rows just written, as /api/latest reads them back.
    const entries = () => applied.map((m) => {
      const taken = rows.find((r) => r[0] === m.id).slice(-TAKEN_COLS.length);
      return latestEntry({ id: m.id, start: m.start, score: m.score, at: version, reader: source, gz: m.stored.text,
        ...Object.fromEntries(TAKEN_COLS.map((c, i) => [c, taken[i]])) });
    });
    await tell(applied.map((m) => ({ id: m.id, start: m.start, score: m.score, at: version })), await versionName(env, version), entries);
  }
  await held;
  return new Response(JSON.stringify({ applied: applied.map((m) => m.id) }) + '\n', {
    headers: { 'content-type': 'application/json', 'cache-control': 'no-store', 'x-content-type-options': 'nosniff' }
  });
}

const UTF8 = new TextDecoder('utf-8', { fatal: true });
async function sha256(bytes) {
  return toHex(await crypto.subtle.digest('SHA-256', bytes));
}

// A part: {text}, or {why} it is left out. The text is kept as it came,
// so it must parse whole and pass `shape`.
async function partOf(bytes, sha, shape) {
  if (await sha256(bytes) !== sha) return { why: 'sha256' };
  let value;
  let text;
  try {
    text = UTF8.decode(bytes);
    value = JSON.parse(text);
  } catch {
    return { why: 'not JSON' };
  }
  const why = shape(value, text);
  return why ? { why } : { text, value };
}

// The live part is the match the summary describes: its id, week and scores.
function liveShape(x, text, m) {
  if (text[0] !== '{' || !x || typeof x !== 'object' || Array.isArray(x)) return 'not an object';
  if (x.id !== m.id || typeof x.start_time !== 'string' || Date.parse(x.start_time) !== m.start) return 'not this match';
  const s = x.scores;
  if (!s || typeof s !== 'object' || !isIntList([s.red, s.blue, s.green], 3) || s.red + s.blue + s.green !== m.score) return 'scores';
  if (!Array.isArray(x.maps)) return 'maps';
  return null;
}

// The finished skirmishes 1 to n, in order.
function histShape(x, n) {
  if (!Array.isArray(x) || x.length !== n) return 'length';
  if (!x.every((s, i) => s && typeof s === 'object' && s.id === i + 1)) return 'ids';
  return null;
}

// One statement for every history of the message. A row moves only to a newer
// week, or the same week and more finished skirmishes; only that version is kept.
// The parts go in as JSON values, not strings, so nothing is escaped twice.
async function historyInsert(db, ms, at) {
  const parts = ms.filter((m) => m.hist && m.hist.text);
  if (!parts.length) return null;
  const list = '[' + parts.map((m) => '[' + JSON.stringify(m.id) + ',' + m.start + ',' + m.hist.n + ',' + m.hist.text + ']').join(',') + ']';
  const r = await db.prepare(
    'INSERT INTO history (match, start, n, at, body) SELECT ' +
    "json_extract(value, '$[0]'), json_extract(value, '$[1]'), json_extract(value, '$[2]'), ?2, json_extract(value, '$[3]') " +
    'FROM json_each(?1) WHERE true ' +
    'ON CONFLICT (match) DO UPDATE SET start = excluded.start, n = excluded.n, at = excluded.at, body = excluded.body ' +
    'WHERE excluded.start > history.start OR (excluded.start = history.start AND excluded.n > history.n)'
  ).bind(list, at).run();
  return { changes: r.meta.changes };
}

// A score above what the stored one allows is the sign worth a log line; a plain older or equal reading is the
// ordinary way to lose.
async function logJumps(db, source, lost, now) {
  const { results } = await db.prepare('SELECT id, start, score, at FROM latest').all();
  for (const m of lost) {
    const o = results.find((r) => r.id === m.id);
    if (o && o.start === m.start && m.score > o.score + MAX_SCORE_PER_MIN * ((now - o.at) / 60) + SCORE_SLACK) {
      console.log(JSON.stringify({ source, jump: m.id, score: m.score, had: o.score, seconds: now - o.at }));
    }
  }
}

// Whole summary or nothing. Returns the checked matches, or the reason.
function checkSummary(s, nowMs, rest) {
  if (!s || typeof s !== 'object' || s.v !== 2) return 'version';
  const list = s.matches;
  if (!Array.isArray(list) || !list.length || list.length > 18) return 'matches';
  const seen = new Set();
  const out = [];
  let total = 0;
  for (const m of list) {
    if (!m || typeof m !== 'object') return 'match shape';
    if (typeof m.id !== 'string' || !/^[12]-[1-9]$/.test(m.id) || seen.has(m.id)) return 'match id';
    seen.add(m.id);
    if (!isInt(m.start) || m.start > nowMs + 300e3 || m.start < nowMs - 8 * 86400e3) return 'start';
    if (!isReset(m.id, m.start)) return 'start not a reset';
    const e = { id: m.id, start: m.start, board: null };
    // A history-only entry carries no counts: it changes neither latest, nor kills, nor board.
    if (m.live !== undefined) {
      if (!isIntList(m.scores, 3) || !isIntList(m.kills, 4)) return 'counts';
      e.score = m.scores[0] + m.scores[1] + m.scores[2];
      if (pastWeek(e.score, m.start, nowMs)) return 'score for the week';
      e.kills = m.kills.slice();
      // A board field out of shape leaves only the board out (the reason, a string, is logged).
      e.board = checkBoard(m, nowMs);
    }
    const live = m.live;
    if (live !== undefined) {
      if (!live || !isInt(live.bytes) || live.bytes < 2 || live.bytes > MAX_LIVE || !isSha(live.sha256)) return 'live';
      e.live = { bytes: live.bytes, sha256: live.sha256 };
      total += live.bytes;
    } else if (m.hist === undefined) {
      return 'no part';
    }
    if (m.hist !== undefined) {
      const h = m.hist;
      // Finished ones only: the running skirmish is n + 1, begun by the Worker's clock with the signature's room.
      if (!h || !isInt(h.n) || h.n < 1 || h.n >= SKIRMISHES + 1
        || h.n > Math.floor((nowMs - m.start + MAX_SKEW_S * 1000) / SKIRMISH_MS)) return 'hist';
      if (!isInt(h.bytes) || h.bytes < 2 || h.bytes > MAX_HIST || !isSha(h.sha256)) return 'hist';
      e.hist = { n: h.n, bytes: h.bytes, sha256: h.sha256 };
      total += h.bytes;
    }
    out.push(e);
  }
  if (total !== rest) return 'bytes do not add up';
  return out;
}

function isReset(id, start) {
  const d = new Date(start);
  const r = RESET[id[0]];
  return d.getUTCDay() === r.day && d.getUTCHours() === r.hour && !d.getUTCMinutes() && !d.getUTCSeconds() && !d.getUTCMilliseconds();
}

// Independent of what is stored: a week that has just begun cannot hold a big score.
function pastWeek(score, start, nowMs) {
  return score > MAX_SCORE_PER_MIN * Math.max(0, (nowMs - start) / 60e3) + SCORE_SLACK;
}

const isSha = (x) => typeof x === 'string' && /^[0-9a-f]{64}$/.test(x);

// vp [red, blue, green] and skirmishes [[id, red, blue, green], ...], both or neither (the reader
// leaves them out when they fail these limits). The last of skirmishes is the running one, the one
// before it the last finished. Returns the rows to keep, null, or the reason they are not kept.
function checkBoard(m, nowMs) {
  if (m.vp === undefined && m.skirmishes === undefined) return null;
  if (!isIntList(m.vp, 3)) return 'vp';
  const s = m.skirmishes;
  if (!Array.isArray(s) || !s.length || s.length > 2 || !s.every((x) => isIntList(x, 4))) return 'skirmishes';
  const id = s[s.length - 1][0];
  // Not one that has not begun by the Worker's clock, with the signature's 5 minutes of room.
  if (id < 1 || id > SKIRMISHES || id > Math.floor((nowMs - m.start + MAX_SKEW_S * 1000) / SKIRMISH_MS) + 1) return 'skirmish';
  if (s.length !== Math.min(2, id) || (s.length === 2 && s[0][0] !== id - 1)) return 'skirmish order';
  if (s.some((x) => x[1] + x[2] + x[3] > MAX_SCORE_PER_MIN * SKIRMISH_MS / 60e3 + SCORE_SLACK)) return 'skirmish score';
  // A row only rises, so a VP no week can reach would stay: a skirmish gives a team far less than this.
  if (m.vp.some((v) => v > MAX_VP_PER_SKIRMISH * id)) return 'vp for the week';
  const rows = s.length === 2 ? [s[0].slice()] : [];
  // The week's last may never be shown finished: it is kept while it runs.
  if (id === SKIRMISHES) rows.push(s[1].slice());
  return { vp: m.vp.slice(), rows };
}

// One statement for the whole message. A row changes only when its score or VP rose
// and neither fell, so a repeat from either reader changes nothing. Returns the run's meta, for the log.
async function boardInsert(db, ms, at) {
  const rows = [];
  for (const m of ms) if (m.board && typeof m.board === 'object') for (const s of m.board.rows) rows.push([m.id, m.start, ...s, ...m.board.vp]);
  if (!rows.length) return null;
  const sum = (t, p) => t + '.' + p + 'red + ' + t + '.' + p + 'blue + ' + t + '.' + p + 'green';
  const r = await db.prepare(
    'INSERT INTO board (match, start, skirmish, red, blue, green, vp_red, vp_blue, vp_green, at) SELECT ' +
    [0, 1, 2, 3, 4, 5, 6, 7, 8].map((i) => "json_extract(value, '$[" + i + "]')").join(', ') +
    ', ?2 FROM json_each(?1) WHERE true ' +
    'ON CONFLICT (match, start, skirmish) DO UPDATE SET red = excluded.red, blue = excluded.blue, ' +
    'green = excluded.green, vp_red = excluded.vp_red, vp_blue = excluded.vp_blue, vp_green = excluded.vp_green, ' +
    'at = excluded.at WHERE ' + sum('excluded', '') + ' >= ' + sum('board', '') + ' AND ' +
    sum('excluded', 'vp_') + ' >= ' + sum('board', 'vp_') + ' AND (' + sum('excluded', '') + ' > ' + sum('board', '') +
    ' OR ' + sum('excluded', 'vp_') + ' > ' + sum('board', 'vp_') + ')'
  ).bind(JSON.stringify(rows), at).run();
  return { changes: r.meta.changes, rows_written: r.meta.rows_written };
}

function isIntList(a, n) {
  return Array.isArray(a) && a.length === n && a.every((x) => isInt(x) && x >= 0 && x <= 1e7);
}

const HEX = Array.from({ length: 256 }, (_, i) => i.toString(16).padStart(2, '0'));
function toHex(buf) {
  const b = new Uint8Array(buf);
  let s = '';
  for (let i = 0; i < b.length; i++) s += HEX[b[i]];
  return s;
}
const ENC = new TextEncoder();
const keys = new Map();
const signKeys = new Map();
function verifyKey(secret) {
  if (!keys.has(secret)) keys.set(secret, crypto.subtle.importKey('raw', ENC.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['verify']));
  return keys.get(secret);
}
function signKey(secret) {
  if (!signKeys.has(secret)) signKeys.set(secret, crypto.subtle.importKey('raw', ENC.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']));
  return signKeys.get(secret);
}

const KILLS_LINE_MS = 55e3;

// The readers' rebuilds go on from the last body within one slot of this
// length; the first of the next slot is the full read, so an error does not last.
const FULL_EVERY_MS = 10 * 60e3;

// The one row GET /api/kills reads, so a read costs one D1 row. Per match, of its newest week: the last RECENT_MS; the
// newest row before that (at most BASE_MS back), so a frozen match keeps a base; and the kills' last move: the first row
// with the newest total, the row before it, and the newest at least KILLS_WINDOW_MS before the move. When the row before
// the move is past MOVE_MS, the first row within MOVE_MS instead.
// The move is carried forward from the last body, because the walk back over a still stretch (walkSql) reads every row of
// it. The walk runs only when there is no last body, it does not join up with this one (a gap of over RECENT_MS), it
// holds no move where kills shows one, or a late batch reached behind this window. Every query reads kills by its key,
// `at` bounded as well as the match; a test checks their plans.
//
// With `incremental` (the readers' entrance) the window is the last body's rows since the cut plus the lines newer than
// its newest of each match. That holds only because killsInsert lets in nothing behind a match's newest line, kills.gs
// included. The full read runs instead (its reason logged) when the last body cannot carry it, in each new slot, or when
// another rebuild overtook the write. kills.gs never asks for `incremental`: its batches reach behind the window.
// tests/unit/worker/kills.test.mjs checks the body equals the full read's.
async function rebuildRecent(db, now, incremental = false, idle = false) {
  const started = Date.now();
  const nowMs = now * 1000;
  const cut = nowMs - RECENT_MS;
  const floor = cut - BASE_MS;
  const reach = nowMs - MOVE_MS;
  const last = await db.prepare('SELECT at, rows FROM recent WHERE id = 1').first();
  if (idle && last && started - last.at < KILLS_SKIP_MS) return;
  // The last body joins up when its window reaches this one's. A late row (kills.gs sends
  // batches up to 45 minutes back, killsStatement) older than this window means the newest
  // row before the window is one the last body did not hold: then the match is walked.
  // A row of the week before is dropped from the body by design, so it is no sign of one.
  const carried = last && last.at >= cut ? JSON.parse(last.rows) : null;
  const held = new Set(carried ? carried.map((r) => r[1] + ' ' + r[0]) : []);
  let why = !last ? 'no body' : !carried ? 'body does not join up' : nowMs < last.at ? 'clock behind the body'
    : Math.floor(last.at / FULL_EVERY_MS) !== Math.floor(started / FULL_EVERY_MS) ? 'new slot' : null;
  const fast = incremental && !why ? await incrementalWindow(db, carried, cut, floor) : null;
  if (incremental && !why && !fast) why = 'line missing';
  if (incremental && why) console.log(JSON.stringify({ recent: 'full', why }));
  const results = fast || (await db.prepare(windowSql).bind(cut, floor, ...MATCHES).all()).results;
  const plan = new Map();
  for (const m of MATCHES) {
    const own = results.filter((r) => r.match === m);
    if (!own.length) continue;
    const top = own[own.length - 1];
    // The base must be of the week of the match's newest row; the window is taken whole.
    const rows = own.filter((r) => r.at > cut || r.start === top.start).map(rowOf);
    const p = { m, st: top.start, tot: sum(top), top: top.at, rows, move: null, before: null, base: null, first: false };
    // A row of another week is no reading of this one: at the week's start or after.
    const seen = new Map(p.rows.map((r) => [r[0], r]));
    if (carried) {
      for (const r of carried) if (r[1] === m && r[0] >= p.st && r[0] > floor && !seen.has(r[0])) seen.set(r[0], r);
    }
    p.known = [...seen.values()].sort((a, b) => a[0] - b[0]);
    p.bat = own.find((r) => r.at <= cut) || null;
    p.late = !!p.bat && p.bat.start === p.st && !held.has(m + ' ' + p.bat.at);
    plan.set(m, p);
  }

  const walk = [], lookBase = [];
  for (const p of plan.values()) {
    if (!carried || p.late) { walk.push(p); continue; }
    const before = p.known.findLast((r) => sum(r) < p.tot);
    const move = before && p.known.find((r) => r[0] > before[0]);
    if (move && before[0] > reach) {
      p.before = before;
      p.move = move;
      // A move new since the last body whose base lies behind the newest row
      // before this window: the rows there were dropped, so it is looked up.
      if (!held.has(p.m + ' ' + move[0]) && p.bat && move[0] - KILLS_WINDOW_MS < p.bat.at) lookBase.push(p);
      else p.base = p.known.findLast((r) => r[0] <= move[0] - KILLS_WINDOW_MS) || null;
    } else {
      p.first = true;
    }
  }
  const looked = await rowsAt(db, lookBase.map((p) => [p.m, p.move[0] - KILLS_WINDOW_MS, 'le']), floor);
  for (const p of lookBase) p.base = looked.get(p.m) || null;
  // Still since before MOVE_MS (or the move not known): the first row within it.
  await firstWithin(db, [...plan.values()].filter((p) => p.first), reach, walk);

  if (walk.length) {
    const { results: walked } = await db.prepare(walkSql).bind(JSON.stringify(walk.map((p) => [p.m, p.st, p.tot, p.top])), reach).all();
    const back = new Map(walked.map((w) => [w.m, w.pat]));
    const before = await rowsAt(db, walk.filter((p) => back.get(p.m) != null).map((p) => [p.m, back.get(p.m), 'le']), floor);
    const moves = await rowsAt(db, walk.map((p) => [p.m, back.get(p.m) ?? Math.max(reach, p.st - 1), 'gt']), floor);
    for (const p of walk) {
      p.before = before.get(p.m) || null;
      p.move = moves.get(p.m) || null;
      if (p.move && sum(p.move) !== p.tot) p.move = null;
    }
    const bases = await rowsAt(db, walk.filter((p) => p.before && p.move).map((p) => [p.m, p.move[0] - KILLS_WINDOW_MS, 'le']), floor);
    for (const p of walk) p.base = bases.get(p.m) || null;
  }

  const out = [];
  for (const p of plan.values()) {
    const add = new Map(p.rows.map((r) => [r[0], r]));
    for (const r of [p.base, p.before, p.move]) {
      if (r && r[0] >= p.st && !add.has(r[0])) add.set(r[0], r);
    }
    out.push(...add.values());
  }
  out.sort((a, b) => a[0] - b[0]);
  if (fast) {
    const w = await db.prepare('UPDATE recent SET at = ?1, rows = ?2 WHERE id = 1 AND at = ?3')
      .bind(started, JSON.stringify(out), last.at).run();
    if (w.meta && w.meta.changes === 1) return;
    console.log(JSON.stringify({ recent: 'full', why: 'write overtaken' }));
    return rebuildRecent(db, now);
  }
  // `at` is the start in milliseconds: two readers push in the same second, and
  // the one that began earlier writes nothing over the one that began later.
  await db.prepare(
    'INSERT INTO recent (id, at, rows) VALUES (1, ?1, ?2) ' +
    'ON CONFLICT (id) DO UPDATE SET at = excluded.at, rows = excluded.rows WHERE excluded.at >= recent.at'
  ).bind(started, JSON.stringify(out)).run();
}

// What windowSql gives, from the last body: per match its rows after the cut,
// the newest at or before it (after the floor), and the lines of the table
// newer than the body's newest of the match. The week (`start`) is read only
// for the two rows that need it. null: a row to read is not there.
async function incrementalWindow(db, carried, cut, floor) {
  const newest = new Map();
  for (const r of carried) newest.set(r[1], r[0]);
  const { results: fresh } = await db.prepare(newSql)
    .bind(JSON.stringify(MATCHES.map((m) => [m, newest.get(m) ?? floor]))).all();
  const have = new Map(MATCHES.map((m) => [m, []]));
  for (const r of carried) have.get(r[1]).push({ at: r[0], match: r[1], center: r[2], red: r[3], blue: r[4], green: r[5] });
  for (const r of fresh) have.get(r.match).push(r);
  const out = [], asks = [];
  for (const rows of have.values()) {
    rows.sort((a, b) => a.at - b.at);
    const inside = rows.filter((r) => r.at > cut);
    const bat = rows.findLast((r) => r.at <= cut && r.at > floor);
    const own = bat ? [bat, ...inside] : inside;
    for (const r of [bat, own[own.length - 1]]) if (r && r.start === undefined) asks.push([r.match, r.at]);
    out.push(...own);
  }
  if (asks.length) {
    const { results } = await db.prepare(startSql).bind(JSON.stringify(asks)).all();
    const weeks = new Map(results.map((r) => [r.match + ' ' + r.at, r.start]));
    for (const [m, at] of asks) if (!weeks.has(m + ' ' + at)) return null;
    for (const r of out) if (r.start === undefined && weeks.has(r.match + ' ' + r.at)) r.start = weeks.get(r.match + ' ' + r.at);
  }
  return out.sort((a, b) => a.at - b.at);
}

function sum(r) {
  return Array.isArray(r) ? r[2] + r[3] + r[4] + r[5] : r.center + r.red + r.blue + r.green;
}

function rowOf(r) {
  return [r.at, r.match, r.center, r.red, r.blue, r.green];
}

// p.first: the first row of the week within MOVE_MS. If it is below the newest
// total, the kills moved inside MOVE_MS and the last body did not say where:
// the match goes to the walk.
async function firstWithin(db, list, reach, walk) {
  if (!list.length) return;
  const got = await rowsAt(db, list.map((p) => [p.m, Math.max(reach, p.st - 1), 'gt']), reach);
  for (const p of list) {
    const r = got.get(p.m);
    if (r && sum(r) < p.tot) walk.push(p);
    else if (r && sum(r) === p.tot) p.move = r;
  }
}

// One row per ask [match, at, 'le' | 'gt']: the newest at or before `at` (and
// after `floor`), or the first after it.
async function rowsAt(db, asks, floor) {
  const got = new Map();
  if (!asks.length) return got;
  const { results } = await db.prepare(rowsAtSql).bind(JSON.stringify(asks), floor).all();
  for (const r of results) got.set(r.match, rowOf(r));
  return got;
}

const cleanupSql = 'DELETE FROM kills WHERE at < ?1 AND match IN (' + MATCHES.map((_, i) => '?' + (i + 2)).join(', ') + ')';

// The window, and each match's newest row before it.
const windowSql = 'WITH ids(m) AS (VALUES ' + MATCHES.map((_, i) => '(?' + (i + 3) + ')').join(', ') + ') ' +
  'SELECT at, match, center, red, blue, green, start FROM (' +
    'SELECT k.* FROM kills k WHERE k.match IN (' + MATCHES.map((_, i) => '?' + (i + 3)).join(', ') + ') AND k.at > ?1 ' +
    'UNION ALL ' +
    'SELECT k.* FROM ids JOIN kills k ON k.match = ids.m AND k.at = ' +
      '(SELECT at FROM kills WHERE match = ids.m AND at <= ?1 AND at > ?2 ORDER BY at DESC LIMIT 1)' +
  ') ORDER BY at';

// Per [match, at]: that match's lines after `at`.
const newSql = 'WITH a(m, t) AS (SELECT json_extract(j.value, \'$[0]\'), json_extract(j.value, \'$[1]\') FROM json_each(?1) j) ' +
  'SELECT k.at, k.match, k.center, k.red, k.blue, k.green, k.start FROM a JOIN kills k ON k.match = a.m AND k.at > a.t';

// Per [match, at]: the week of that line.
const startSql = 'SELECT k.at, k.match, k.start FROM json_each(?1) j JOIN kills k ' +
  "ON k.match = json_extract(j.value, '$[0]') AND k.at = json_extract(j.value, '$[1]')";

const ask = (i) => "json_extract(j.value, '$[" + i + "]')";
const rowsAtSql = 'WITH a(m, t, op) AS (SELECT ' + ask(0) + ', ' + ask(1) + ', ' + ask(2) + ' FROM json_each(?1) j), ' +
  'p(m, at) AS (SELECT m, CASE op WHEN \'le\' THEN ' +
    '(SELECT at FROM kills WHERE match = a.m AND at <= a.t AND at > ?2 ORDER BY at DESC LIMIT 1) ELSE ' +
    '(SELECT at FROM kills WHERE match = a.m AND at > a.t ORDER BY at LIMIT 1) END FROM a) ' +
  'SELECT k.at, k.match, k.center, k.red, k.blue, k.green FROM p JOIN kills k ON k.match = p.m AND k.at = p.at';

// Per [match, start, newest total, newest at]: the newest row of the week
// within MOVE_MS below that total, the row before the move. It reads every row
// of the still stretch, so only when nothing can be carried.
const walkSql = 'SELECT ' + ask(0) + ' AS m, ' +
  '(SELECT at FROM kills WHERE match = ' + ask(0) + ' AND at < ' + ask(3) + ' AND at > ?2 AND start = ' + ask(1) + ' ' +
    'AND center + red + blue + green < ' + ask(2) + ' ORDER BY at DESC LIMIT 1) AS pat FROM json_each(?1) j';

// Reads at most max bytes and gives up past that, so a chunked body with no
// content-length cannot make the Worker hold a hundred megabytes. null = over.
async function readCapped(request, max) {
  if (!request.body) return new Uint8Array(0);
  const reader = request.body.getReader();
  const parts = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > max) {
      await reader.cancel();
      return null;
    }
    parts.push(value);
  }
  const out = new Uint8Array(size);
  let at = 0;
  for (const p of parts) {
    out.set(p, at);
    at += p.byteLength;
  }
  return out;
}

// Rows as the sheet has them: [at, match, center, red, blue, green, start, score].
// Anything off refuses the whole message, so a change of shape on the Google side is seen at once.
// The week and the score pass the readers' rules (checkSummary): killsInsert lets the row furthest
// along win, so one ahead of the truth would keep every honest row of its match out.
// One statement for all of them, through json_each: one INSERT per row could pass
// the per-invocation query limit after an outage and then fail on every retry.
function killsStatement(db, data, t, nowMs) {
  const rows = data && data.rows;
  if (!Array.isArray(rows) || !rows.length || rows.length > 300) return 'rows';
  const tms = t * 1000;
  const out = [];
  for (const r of rows) {
    if (!Array.isArray(r) || r.length !== 8) return 'row shape';
    const [at, match, c, red, blue, green, start, score] = r;
    if (!isInt(at) || at > tms + 60e3 || at < tms - 45 * 60e3) return 'row time';
    if (typeof match !== 'string' || !/^[12]-[1-9]$/.test(match)) return 'match id';
    for (const n of [c, red, blue, green]) if (!isInt(n) || n < 0 || n > 1e7) return 'count';
    if (!isInt(start) || start > at || start < at - 8 * 86400e3) return 'start';
    if (!isReset(match, start)) return 'start not a reset';
    if (!isInt(score) || score < 0) return 'score';
    if (pastWeek(score, start, nowMs)) return 'score for the week';
    // Rebuilt from the checked values, so nothing unchecked reaches SQL.
    out.push([match, at, c, red, blue, green, start, score]);
  }
  return killsInsert(db, out);
}

// Rows [match, at, center, red, blue, green, start, score], one statement.
// A row enters only if it is newer than the match's newest stored row and not
// of an older week, and in the same week its score rose (a stored row with no
// score keeps no newer row of its week out): a stale body cannot put old
// numbers above newer ones. SQLite reads the whole SELECT before the first
// insert (a test checks two rows of one match in one batch). `thin` (the
// readers' lines) also keeps out a row whose four kills equal the newest's and
// which is under KILLS_LINE_MS after it.
function killsInsert(db, rows, thin = false) {
  return db.prepare(
    'INSERT OR IGNORE INTO kills (match, at, center, red, blue, green, start, score) ' +
    'WITH n AS (SELECT ' +
    "json_extract(value, '$[0]') AS m, json_extract(value, '$[1]') AS at, json_extract(value, '$[2]') AS c, " +
    "json_extract(value, '$[3]') AS r, json_extract(value, '$[4]') AS b, json_extract(value, '$[5]') AS g, " +
    "json_extract(value, '$[6]') AS st, json_extract(value, '$[7]') AS sc FROM json_each(?1)) " +
    'SELECT m, at, c, r, b, g, st, sc FROM n WHERE NOT EXISTS (' +
      'SELECT 1 FROM kills o WHERE o.match = n.m ' +
      'AND o.at = (SELECT at FROM kills WHERE match = n.m ORDER BY at DESC LIMIT 1) ' +
      'AND (NOT (n.at > o.at AND (n.st > o.start OR (n.st = o.start AND ' +
        'n.sc > o.score))) ' +
      'OR (?2 = 1 AND n.at - o.at < ' + KILLS_LINE_MS + ' AND n.st = o.start AND ' +
        'n.c = o.center AND n.r = o.red AND n.b = o.blue AND n.g = o.green)))'
  ).bind(JSON.stringify(rows), thin ? 1 : 0);
}

// { beat, window, published, fails }; window and published are null together
// when relink!A1 does not parse, which the page would refuse too.
function relinkStatement(db, d, t) {
  if (!d || typeof d !== 'object') return 'shape';
  if (!isInt(d.beat) || d.beat > t + 60 || d.beat < t - 3600) return 'beat';
  if (!isInt(d.fails) || d.fails < 0 || d.fails > 1e6) return 'fails';
  const none = d.window === null && d.published === null;
  if (!none) {
    if (!isInt(d.window) || d.window < 1.7e9 || d.window > 4.1e9) return 'window';
    if (!isInt(d.published) || d.published < 0 || d.published > t + 60) return 'published';
  }
  return db.prepare(
    'INSERT INTO relink (id, beat, window_at, published, fails) VALUES (1, ?1, ?2, ?3, ?4) ' +
    'ON CONFLICT (id) DO UPDATE SET beat = ?1, window_at = ?2, published = ?3, fails = ?4'
  ).bind(d.beat, none ? null : d.window, none ? null : d.published, d.fails);
}

// Each read touches a fixed set of D1 rows, whatever anyone asks, and takes
// nothing from the request - no parameter reaches a query.
const READS = {
  '/api/health': async (env) => {
    const { results } = await env.DB.prepare('SELECT name, received FROM source').all();
    const out = {};
    for (const r of results) out[r.name] = r.received;
    return json(JSON.stringify(out), 30);
  },

  '/api/kills': async (env) => {
    const r = await env.DB.prepare('SELECT at, rows FROM recent WHERE id = 1').first();
    if (!r || Date.now() - r.at > STALE_KILLS_S * 1000 || r.rows === '[]') return text(503, 'stale');
    // Built by rebuildRecent from rows the entrance checked, as JSON by SQLite.
    return json('{"rows":' + r.rows + '}', 0);
  },

  '/api/relink': async (env) => {
    const r = await env.DB.prepare('SELECT beat, window_at, published FROM relink WHERE id = 1').first();
    // A1 not parsing is refused here as the page refuses it from the sheet.
    if (!r || nowS() - r.beat > STALE_RELINK_S || r.window_at === null) return text(503, 'stale');
    return json(JSON.stringify({ window: r.window_at, published: r.published }), 0);
  },

  // One query, kept by Cloudflare's cache under a fixed key, so a query string cannot make a request of its own: a
  // visitor costs D1 nothing while the copy lives. Each entry is latestEntry's.
  '/api/latest': (env, ctx) => cached(ctx, LATEST_KEY, async () => {
    const copy = await latestCopy(env);
    return copy ? json(copy.body, LATEST_MAX_AGE) : text(503, 'stale');
  }),

  // Always 200, {} when empty: the readers need it to begin. `hist`: the finished
  // skirmishes the history table holds for that match and week, when it holds them.
  '/api/latest/summary': (env, ctx) => cached(ctx, SUMMARY_KEY, async () => {
    let results;
    try {
      ({ results } = await env.DB.prepare('SELECT l.id, l.start, l.score, l.at, l.reader, h.n AS hist FROM latest l ' +
        'LEFT JOIN history h ON h.match = l.id AND h.start = l.start').all());
    } catch (e) {
      // The summary must answer without `hist` when the history table is missing: the readers cannot begin without it.
      console.log(JSON.stringify({ read: '/api/latest/summary', history: 'failed', why: String(e) }));
      ({ results } = await env.DB.prepare('SELECT id, start, score, at, reader FROM latest').all());
    }
    const out = {};
    for (const r of results) {
      if (nowS() - r.at > LATEST_KEEP_S) continue;
      out[r.id] = { start: r.start, score: r.score, at: r.at, by: r.reader };
      if (Number.isInteger(r.hist)) out[r.id].hist = r.hist;
    }
    return json(JSON.stringify(out), SUMMARY_MAX_AGE);
  }),

  // What typesNext keeps, whole but for the body the trial holds. The types count only when n adds up to `flips`: the
  // week they began in is short.
  '/api/captures-trial': (env, ctx) => cached(ctx, TRIAL_KEY, async () => {
    const { results } = await env.DB.prepare('SELECT id, start, at, ' + TAKEN_COLS.slice(0, 6).join(', ') + ', taken_types FROM latest').all();
    const matches = results.map((r) => {
      const { n, e, p, t, r: trial } = storedTypes(r.taken_types);
      return { id: r.id, start: r.start, at: r.at, points: [r.taken_red, r.taken_blue, r.taken_green], flips: [r.flips_red, r.flips_blue, r.flips_green],
        n, e, p, hiding: t && { min: TRIAL_MIN[t.k], since: t.at }, trial };
    });
    return json(JSON.stringify({ minutes: TRIAL_MIN, matches }), TRIAL_MAX_AGE);
  })
};

// The copy /api/latest serves, and its newest `at`; null when it is stale.
async function latestCopy(env) {
  // What takenOf and fightsOf read; `owners` is the next message's.
  const taken = ', ' + TAKEN_COLS.filter((c) => c !== 'owners').join(', ');
  const { results } = await env.DB.prepare('SELECT id, start, score, at, reader, gz' + taken + ' FROM latest').all();
  const live = results.filter((r) => nowS() - r.at <= LATEST_KEEP_S);
  const newest = Math.max(0, ...live.map((r) => r.at));
  if (!live.length || nowS() - newest > STALE_LATEST_S) return null;
  return { newest, body: '{"at":' + newest + ',"matches":[' + live.map(latestEntry).join(',') + ']}' };
}

// A row of `latest` as the copy and the push serve it. The text was parsed whole by the entrance, so it
// goes in as it is.
function latestEntry(r) {
  const head = JSON.stringify({ id: r.id, start: r.start, score: r.score, at: r.at, by: r.reader, v: 2, taken: takenOf(r), fights: fightsOf(r.fights, r.start) }).slice(0, -1);
  return head + ',"body":' + r.gz + '}';
}

// What the teams took this week, once one of them took something: {points, flips} by team, `types` when they add up
// (typesOf), {camp, tower, keep, castle} by team, the estimate then in them and in the points; `tiers`, each number of
// `types` as [T0, T1, T2, T3], the tier it was taken at, when they add up to it; and in the
// 30 minutes up to the row's `at` {map id: flips} and `by`, {map id: {red, blue, green}}. Not up to now: a
// version's copy never changes. Counted here, since the stored flips keep older ones until a flip prunes them.
function takenOf(r) {
  const flips = [r.flips_red, r.flips_blue, r.flips_green];
  if (!flips.some((n) => n > 0)) return undefined;
  const team = (list) => ({ red: list[0], blue: list[1], green: list[2] });
  const maps = Object.create(null);
  const by = Object.create(null);
  for (const [map, lists] of storedTimes(r.flip_times)) {
    const n = lists.map((list) => list.filter((t) => t > r.at - FLIPS_WINDOW_S).length);
    const all = n[0] + n[1] + n[2];
    if (!all) continue;
    maps[map] = all;
    by[map] = team(n);
  }
  const points = [r.taken_red, r.taken_blue, r.taken_green];
  const more = typesOf(r, flips);
  if (!more) return { points: team(points), flips: team(flips), maps, by };
  const byType = (of) => Object.fromEntries(TAKEN_TYPES.map((t, i) => [t.toLowerCase(), team([0, 1, 2].map((c) => of(i * 3 + c)))]));
  return { points: team(points.map((n, i) => n + more.p[i])), flips: team(flips), maps, by,
    types: byType((i) => more.n[i]), tiers: more.q && byType((i) => more.q.slice(i * 4, i * 4 + 4)) };
}

// The week's flips by type and team, the estimate in them, and what the estimate adds to each team's points. Null when the
// types do not add up to the flips counted: some of the week's were never sorted by type. `q`, the same flips by tier, is
// left out alone when some were never sorted by tier: in the week it began, or after a version of the Worker without it.
function typesOf(r, flips) {
  const { n, e, p, q, s } = storedTypes(r.taken_types);
  if (s !== r.start || !flips.every((f, i) => n[i] + n[i + 3] + n[i + 6] + n[i + 9] === f)) return null;
  const whole = (hundredths) => Math.round(hundredths / 100);
  const all = n.map((c, i) => c * 100 + e[i]);
  const sorted = all.every((c, i) => c === q[i * 4] + q[i * 4 + 1] + q[i * 4 + 2] + q[i * 4 + 3]);
  return { n: n.map((c, i) => c + whole(e[i])), p: p.map(whole), q: sorted ? wholeTiers(q, all, whole) : undefined };
}

// GET /api/notes: {wiki, notes}, the published lines and when the wiki was last read. Any query is a 404
// before D1.
async function readNotes(env, ctx, url) {
  if (url.search !== '') return text(404, 'not found');
  return cached(ctx, NOTES_KEY, async () => {
    const f = await servedNotes(env.DB);
    return json('{"wiki":' + f.wiki + ',"notes":' + f.body + '}', NOTES_MAX_AGE);
  });
}

// GET /api/latest?v=<at>.<tag>: the copy whose newest `at` is that, kept under the version's
// key. The tag is checked first, with no D1, object or cache (none passes without
// VERSION_KEY); a minted version is read from D1 until its copy is in the data centre's
// cache, one since passed over kept as a miss. Its copy never changes once written.
async function readLatestVersion(env, ctx, url) {
  const v = /^\?v=([1-9]\d{9})\.([0-9a-f]{32})$/.exec(url.search);
  if (!v || !hasVersionKey(env)) return miss(SUMMARY_MAX_AGE);
  const want = Number(v[1]);
  if (!sameBytes(await versionTag(env, want), fromHex(v[2]))) return miss(SUMMARY_MAX_AGE);
  // The ingest never mints one this far ahead: whoever did holds VERSION_KEY.
  if (want - nowS() > LATEST_AHEAD_S) {
    console.log(JSON.stringify({ read: 'latest version', refused: 'ahead', seconds: want - nowS() }));
    return miss(SUMMARY_MAX_AGE);
  }
  // Older than any copy /api/latest still serves: nothing to read.
  const now = nowS();
  if (now - want > STALE_LATEST_S) return miss(LATEST_VERSION_MAX_AGE);
  return cached(ctx, LATEST_KEY + '?v=' + want, async () => {
    const copy = await latestCopy(env);
    if (!copy || copy.newest < want) return text(503, 'stale');
    // Passed over: a 404 until it leaves STALE_LATEST_S, timed from before the read.
    if (copy.newest !== want) return miss(STALE_LATEST_S - (now - want));
    return json(copy.body, LATEST_VERSION_MAX_AGE);
  });
}

// The first 16 bytes of the HMAC-SHA-256 under VERSION_KEY of VERSION_DOMAIN + at.
async function versionTag(env, at) {
  const key = await signKey(env.VERSION_KEY);
  return new Uint8Array(await crypto.subtle.sign('HMAC', key, ENC.encode(VERSION_DOMAIN + at))).slice(0, 16);
}

// "<at>.<tag>", or null without VERSION_KEY: the tabs are then told no version to read.
async function versionName(env, at) {
  return hasVersionKey(env) ? at + '.' + toHex(await versionTag(env, at)) : null;
}

function hasVersionKey(env) {
  return typeof env.VERSION_KEY === 'string' && env.VERSION_KEY.length >= MIN_SECRET;
}

// Equal bytes (two tags, 16 each), in a time that does not depend on where they differ.
function sameBytes(a, b) {
  let d = 0;
  for (let i = 0; i < a.length; i++) d |= a[i] ^ b[i];
  return d === 0;
}

// GET /api/history/<region>?v=<n>: the region's finished skirmishes of this week. n is how
// many have finished by the clock, or one fewer (a reader sends them a little after the
// turn), up to the version the ingest takes (the game turns a skirmish before the hour);
// anything else is a 404 before D1 is read, so a parameter costs no row. A valid version D1
// does not hold yet is a 200 with no matches, for the short miss time.
// {v, start, matches: {id: [skirmish 1, ..., skirmish n]}}, only the matches at n.
async function readHistory(env, ctx, url) {
  const region = /^\/api\/history\/([12])$/.exec(url.pathname);
  const v = /^\?v=([1-9]\d?)$/.exec(url.search);
  if (!region || !v) return miss();
  const nowMs = Date.now();
  const start = weekStart(region[1], nowMs);
  const n = Math.floor((nowMs - start) / SKIRMISH_MS);
  const want = Number(v[1]);
  const ceiling = Math.floor((nowMs - start + MAX_SKEW_S * 1000) / SKIRMISH_MS);
  if (want < n - 1 || want > ceiling) return miss();
  const ids = MATCHES.filter((id) => id[0] === region[1]);
  const key = HISTORY_KEY + region[1] + '?v=' + want + '&start=' + start;
  // Every answer is kept for as long as it says: a stranger repeating a valid version costs
  // D1 one read per key and max-age, whatever it found.
  return cached(ctx, key, async () => {
    // The matches of this week in latest, and the history each holds at this version.
    const { results } = await env.DB.prepare(
      'SELECT l.id AS match, CASE WHEN h.start = ?1 AND h.n = ?2 THEN h.body END AS body FROM latest l ' +
      'LEFT JOIN history h ON h.match = l.id WHERE l.start = ?1 AND l.id IN (' + ids.map((_, i) => '?' + (i + 3)).join(', ') + ')'
    ).bind(start, want, ...ids).all();
    const at = results.filter((r) => r.body !== null).sort((a, b) => (a.match < b.match ? -1 : 1));
    const whole = at.length === results.length;
    const body = '{"v":' + want + ',"start":' + start + ',"matches":{' +
      at.map((r) => JSON.stringify(r.match) + ':' + r.body).join(',') + '}}';
    return json(body, !at.length ? HISTORY_MISS_MAX_AGE : whole ? HISTORY_MAX_AGE : HISTORY_PARTIAL_MAX_AGE);
  });
}

// The start of the region's week that holds nowMs, epoch ms.
function weekStart(region, nowMs) {
  const r = RESET[region];
  const d = new Date(nowMs);
  const s = Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate(), r.hour) - ((d.getUTCDay() - r.day + 7) % 7) * 86400e3;
  return s > nowMs ? s - 7 * 86400e3 : s;
}

function miss(maxAge = HISTORY_MISS_MAX_AGE) {
  return new Response('not found\n', {
    status: 404,
    headers: { 'content-type': 'text/plain', 'cache-control': 'public, max-age=' + maxAge, 'x-content-type-options': 'nosniff' }
  });
}

// An answer that says `public, max-age=N` is kept N seconds (a 503 says no-store). No Cache API
// outside Cloudflare (Node, the tests).
async function cached(ctx, key, make) {
  const cache = typeof caches !== 'undefined' ? caches.default : null;
  if (cache) {
    const hit = await cache.match(key);
    if (hit) {
      // The answer's own max-age is put back from x-max-age: a cached copy can carry another one.
      const out = new Response(hit.body, { status: hit.status, statusText: hit.statusText, headers: hit.headers });
      out.headers.set('cache-control', 'public, max-age=' + (out.headers.get('x-max-age') || '5'));
      out.headers.delete('x-max-age');
      return out;
    }
  }
  const res = await make();
  const age = /^public, max-age=(\d+)$/.exec(res.headers.get('cache-control') || '');
  if (cache && age) {
    const kept = res.clone();
    kept.headers.set('x-max-age', age[1]);
    const put = cache.put(key, kept).catch(() => {});
    if (ctx && ctx.waitUntil) ctx.waitUntil(put);
    else await put;
  }
  return res;
}

function nowS() {
  return Math.floor(Date.now() / 1000);
}

// A max-age of 0 is no-store: a tab restored with the browser reads even a revalidating fetch from its cache.
function json(body, maxAge) {
  return new Response(body, {
    headers: {
      'content-type': 'application/json',
      'cache-control': maxAge === 0 ? 'no-store' : 'public, max-age=' + maxAge,
      'x-content-type-options': 'nosniff'
    }
  });
}

function isInt(n) {
  return Number.isSafeInteger(n);
}

function fromHex(s) {
  const out = new Uint8Array(s.length / 2);
  for (let i = 0; i < out.length; i++) out[i] = parseInt(s.slice(i * 2, i * 2 + 2), 16);
  return out;
}

// Outsiders get a status and one word; the reason goes to Workers Logs.
function refuse(status, source, why) {
  console.log(JSON.stringify({ source, refused: status, why }));
  return text(status, 'refused');
}

function text(status, body) {
  return new Response(body + '\n', {
    status, headers: { 'content-type': 'text/plain', 'cache-control': 'no-store', 'x-content-type-options': 'nosniff' }
  });
}

// The push. Anyone can open /api/ws, so in this order: only a WebSocket upgrade reaches the
// object (426 before it is touched), only from the site's own pages (a browser cannot forge
// Origin; a script can, and gets no more than a tab), and the object refuses past
// MAX_PER_ADDRESS from one address and past MAX_SOCKETS in all. The object takes nothing in: a
// message closes its socket, and the request it is handed is built here, so no header of the
// visitor's reaches it; the address it counts by is the PEER_HEADER set below, from
// CF-Connecting-IP alone. All the visitor chooses is `?v=2`, and only that exact query.
const SITE_ORIGIN = 'https://wvwrelink.com';
// Bounds the CPU of one broadcast, which goes to every socket in one event, and the object's
// memory; not the quota: a refused socket was already a request.
const MAX_SOCKETS = 300;
// Without it one address fills MAX_SOCKETS for every tab; the two pull against each other.
const MAX_PER_ADDRESS = 20;
const PEER_HEADER = 'x-live-peer';
const PEER_RE = /^[0-9a-f]{16}$/;
// Set to '2' for a socket asked as ?v=2, which the object tags with PACKED beside its address.
const FORMAT_HEADER = 'x-live-format';
const PACKED = 'v2';
// Bytes, closed and open: the page refuses more (PUSH_DATA_MAX and PUSH_DATA_OPEN_MAX, js/api.js).
const MAX_PACKED = 64 * 1024;
const MAX_PACKED_OPEN = 512 * 1024;
// 4013: past MAX_SOCKETS; 1013: one address past MAX_PER_ADDRESS; the page rests on either.
const CLOSE_FULL = 4013;
const CLOSE_ADDRESS = 1013;
const LIVE_NAME = 'live';
const VERSION_RE = /^[1-9]\d{9}\.[0-9a-f]{32}$/;

async function openSocket(request, env) {
  if (request.method !== 'GET' || (request.headers.get('upgrade') || '').toLowerCase() !== 'websocket') {
    return new Response('websocket only\n', {
      status: 426,
      headers: { upgrade: 'websocket', 'content-type': 'text/plain', 'cache-control': 'no-store', 'x-content-type-options': 'nosniff' }
    });
  }
  if (request.headers.get('origin') !== SITE_ORIGIN) return text(403, 'refused');
  if (!env.LIVE) return text(503, 'unavailable');
  const peer = await peerTag(request.headers.get('cf-connecting-ip') || '');
  const packed = new URL(request.url).search === '?v=2' ? { [FORMAT_HEADER]: '2' } : {};
  return env.LIVE.get(env.LIVE.idFromName(LIVE_NAME)).fetch('https://live/ws', { headers: { upgrade: 'websocket', [PEER_HEADER]: peer, ...packed } });
}

// One holder of an IPv6 /64 has all of it, so the /64 is the address; an IPv4 is whole. The
// tag is a truncated hash, never the address itself. With no address (only off Cloudflare)
// every socket shares one tag.
async function peerTag(ip) {
  return (await sha256(new TextEncoder().encode(addressKey(ip)))).slice(0, 16);
}

function addressKey(ip) {
  if (!ip.includes(':')) return ip;
  const halves = ip.toLowerCase().split('::');
  const dotted = (g) => g.split('.').map((n) => parseInt(n, 10) || 0);
  const groups = (part) => (part ? part.split(':').flatMap((g) => {
    if (!g.includes('.')) return [g];
    const [a, b, c, d] = dotted(g);
    return [((a << 8) | b).toString(16), ((c << 8) | d).toString(16)];
  }) : []);
  const head = groups(halves[0]);
  const tail = halves.length > 1 ? groups(halves[1]) : [];
  const full = [...head, ...Array(Math.max(0, 8 - head.length - tail.length)).fill('0'), ...tail]
    .map((g) => parseInt(g, 16) || 0);
  // An IPv4 written as IPv6 (::ffff:a.b.c.d) is that IPv4, not one /64 shared by all of them.
  if (full.slice(0, 5).every((g) => g === 0) && full[5] === 0xffff) {
    return [full[6] >> 8, full[6] & 255, full[7] >> 8, full[7] & 255].join('.');
  }
  return full.slice(0, 4).map((g) => g.toString(16)).join(':') + '::/64';
}

// A reader's message, signed and fresh, goes whole to the object, which writes it and tells its
// sockets; its answer goes back as it comes. Live.ingest takes the source and the time from these
// two headers, set only here, on a request built from scratch. The object down or overloaded is
// not retried: the reader stops on any status but 200 and its next run signs anew (supabase/reader.mjs).
const RELAY_SOURCE = 'x-relay-source';
const RELAY_TIME = 'x-relay-time';

async function relay(env, source, body, t) {
  try {
    return await env.LIVE.get(env.LIVE.idFromName(LIVE_NAME)).fetch('https://live/ingest', {
      method: 'POST', headers: { [RELAY_SOURCE]: source, [RELAY_TIME]: t }, body
    });
  } catch (e) {
    // With no binding too. The error's text is the runtime's; only its two flags are logged.
    console.log(JSON.stringify({ source, relay: 'failed', retryable: Boolean(e && e.retryable), overloaded: Boolean(e && e.overloaded) }));
    return text(503, 'unavailable');
  }
}

// Bytes a socket may already have waiting for its tab and still be sent more. Unread messages stay in the object's
// memory, so without a ceiling a few tabs that never read would fill it. A tab passed over for a binary reads the
// version on its notice, so the notice gets the more room; one passed over for that too is left to its peek. Where the
// runtime gives no bufferedAmount nobody is passed over.
const MAX_QUEUED = 64 * 1024;
const MAX_QUEUED_NOTICE = 2 * MAX_QUEUED;

// getWebSockets also returns the ones still closing.
const openOnes = (list) => list.filter((ws) => ws.readyState === 1);
// What the ceilings count: a closing one still holds the memory of what it was not read.
const heldOnes = (list) => list.filter((ws) => ws.readyState === 1 || ws.bufferedAmount > 0);
// How long one that left with a queue is counted: the runtime no longer lists it, keeps sending it the queue, and a
// send that fails leaves bufferedAmount as it was, so nothing else would end the count.
const LEFT_KEEP_MS = 10 * 60e3;

function sendAll(sockets, msg, queued) {
  for (const ws of sockets) {
    if (ws.bufferedAmount > queued) continue;
    try {
      ws.send(msg);
    } catch {
      // A socket that closed as this ran throws; the rest are still sent to.
    }
  }
}

// The replay guard's rows in the object's storage, and how old D1's copy of one gets before it is written again.
const CLAIM_KEY = 'claim:';
const CLAIM_COPY_S = 10 * 60;

// One object, idFromName(LIVE_NAME), holds every tab's socket through the hibernation API:
// acceptWebSocket, never ws.accept(), or it pays duration while the sockets sit open. Its
// fields are lost when it hibernates; what a new socket is sent, and the readers' replay guard, live in its storage.
export class Live {
  constructor(state, env) {
    this.state = state;
    this.env = env;
    // {ws, tag, until} of the sockets that left with a queue (LEFT_KEEP_MS). Such a socket keeps the object from hibernating.
    this.left = [];
    // Answered by the runtime without waking the object; it never reaches webSocketMessage.
    state.setWebSocketAutoResponse(new WebSocketRequestResponsePair('ping', 'pong'));
  }

  async fetch(request) {
    if (request.headers.get('upgrade') === 'websocket') return this.open(request.headers.get(PEER_HEADER), request.headers.get(FORMAT_HEADER) === '2');
    if (request.method === 'POST' && new URL(request.url).pathname === '/ingest') return this.ingest(request);
    return text(404, 'not found');
  }

  // What relay() sends. The signature was checked there and is not checked again; a source that is
  // not a reader's would write under another's name.
  async ingest(request) {
    const source = request.headers.get(RELAY_SOURCE) || '';
    const t = request.headers.get(RELAY_TIME) || '';
    if (!source.startsWith('latest-') || !Object.hasOwn(SOURCES, source) || !/^\d{10}$/.test(t)) {
      return refuse(400, source, 'not a relayed message');
    }
    const body = new Uint8Array(await request.arrayBuffer());
    // Outside the answer when the runtime offers it (waitUntil keeps the object until it settles).
    const hold = (p) => this.state.waitUntil ? this.state.waitUntil(p) : p;
    const now = nowS();
    return acceptLatest(this.env, source, body, now, () => this.claim(source, Number(t), now), (matches, version, entries) => {
      // The message is taken whether the notice works or not.
      let done = this.tell(version ? { matches, version } : { matches });
      if (version && openOnes(this.state.getWebSockets(PACKED)).length) done = done.then(() => this.sendMatches(version, entries));
      return hold(done);
    }, hold);
  }

  // The readers' replay guard, one row each here: a message passes only if signed after the last one accepted.
  // null refuses it; `copied` settles when D1's row, if due, was written. That row (`source`) is what /api/health
  // reads and what this starts from with no row here, or with one too old to refuse anything the clock lets in: D1's
  // may be ahead then, claimed by a version of the Worker that guards there. D1 not answering throws: never let in
  // unguarded. Not blockConcurrencyWhile: a throw inside it resets the object.
  async claim(source, t, now) {
    const { kv } = this.state.storage;
    const key = CLAIM_KEY + source;
    let last = kv.get(key);
    if (!last || last.t < now - MAX_SKEW_S) {
      const row = await this.env.DB.prepare('SELECT t, received FROM source WHERE name = ?1').bind(source).first();
      // Again: another message may have claimed while D1 answered.
      last = kv.get(key);
      if (row && (!last || row.t > last.t)) last = { t: row.t, copied: row.received };
    }
    // No await from the read above to the put, or two messages at once would both pass.
    // The clock was checked at the headers, and a body held back can outlast it.
    if (!last || t <= last.t || t < now - MAX_SKEW_S) return null;
    const due = now - last.copied >= CLAIM_COPY_S;
    kv.put(key, { t, copied: due ? now : last.copied });
    return { copied: due ? orLogged(source, 'claimCopy', () => claimTime(this.env.DB, source, t, now)) : null };
  }

  async tell(body) {
    try {
      const res = await this.notify(body);
      if (!res.ok) console.log(JSON.stringify({ push: 'failed', status: res.status }));
    } catch (e) {
      console.log(JSON.stringify({ push: 'failed', why: String(e) }));
    }
  }

  // Behind the notice, to the sockets asked as ?v=2: gzip of {"version", "prev", "matches"}, `matches` the
  // entries of /api/latest this version wrote. `prev`: the newest `at` of the rows it did not write, so a tab
  // holding the copy up to there holds this version's whole with them. Read from D1 after the write:
  // two messages interleave between their queries, and the object's fields go when it hibernates; a `prev` read
  // before could leave out a version written between, and no tab would ask for it. A row a newer version wrote
  // meanwhile is that version's to bring. Any failure sends nothing: the notice's read is due in each tab.
  async sendMatches(version, entries) {
    try {
      const { prev } = await this.env.DB.prepare('SELECT COALESCE(MAX(at), 0) AS prev FROM latest WHERE at < ?1').bind(parseInt(version, 10)).first();
      const open = new TextEncoder().encode('{"version":"' + version + '","prev":' + prev + ',"matches":[' + entries().join(',') + ']}');
      if (open.length > MAX_PACKED_OPEN) throw new Error('open: ' + open.length + ' bytes');
      // Once, for every socket: one per tab would multiply the broadcast's CPU.
      const packed = await new Response(new Blob([open]).stream().pipeThrough(new CompressionStream('gzip'))).arrayBuffer();
      if (packed.byteLength > MAX_PACKED) throw new Error('closed: ' + packed.byteLength + ' bytes');
      sendAll(this.state.getWebSockets(PACKED), packed, MAX_QUEUED);
    } catch (e) {
      console.log(JSON.stringify({ push: 'no matches', why: String(e) }));
    }
  }

  async open(peer, packed) {
    const [client, server] = Object.values(new WebSocketPair());
    const tag = PEER_RE.test(peer || '') ? peer : 'unknown';
    this.left = this.left.filter((l) => l.ws.bufferedAmount > 0 && Date.now() < l.until);
    const refuse = heldOnes(this.state.getWebSockets()).length + this.left.length >= MAX_SOCKETS ? CLOSE_FULL
      : heldOnes(this.state.getWebSockets(tag)).length + this.left.filter((l) => l.tag === tag).length >= MAX_PER_ADDRESS ? CLOSE_ADDRESS : 0;
    if (refuse) {
      server.accept();
      server.close(refuse, 'try again later');
    } else {
      this.state.acceptWebSocket(server, packed ? [tag, PACKED] : [tag]);
      const known = Object.values(await this.state.storage.get('matches') || {}).filter((m) => nowS() - m.at <= LATEST_KEEP_S);
      const version = await this.state.storage.get('version');
      if (known.length) server.send(JSON.stringify(version ? { matches: known, version } : { matches: known }));
    }
    return new Response(null, { status: 101, webSocket: client });
  }

  // Only numbers and the fixed match ids go out, whoever reads them.
  async notify(body) {
    const nowSec = nowS();
    const fresh = (Array.isArray(body && body.matches) ? body.matches : []).filter((m) =>
      MATCHES.includes(m.id) && isInt(m.start) && isInt(m.score) && isInt(m.at))
      .map((m) => ({ id: m.id, start: m.start, score: m.score, at: m.at }));
    if (!fresh.length) return text(400, 'refused');
    // Two notices can cross: of a match and of the version only the newer is kept, and a
    // notice with no newer match sends nothing (a new socket still gets the newer version).
    const known = await this.state.storage.get('matches') || {};
    const won = fresh.filter((m) => !known[m.id] || m.at > known[m.id].at);
    for (const m of won) known[m.id] = m;
    const gone = Object.keys(known).filter((id) => nowSec - known[id].at > LATEST_KEEP_S);
    for (const id of gone) delete known[id];
    if (won.length || gone.length) await this.state.storage.put('matches', known);
    // The newest version minted, as the ingest named it; anything else is left out.
    const named = typeof body.version === 'string' && VERSION_RE.test(body.version) ? body.version : null;
    const had = await this.state.storage.get('version');
    const version = named && had && parseInt(had, 10) > parseInt(named, 10) ? had : named;
    if (version && version !== had) await this.state.storage.put('version', version);
    if (!won.length) return text(200, 'ok');
    const msg = JSON.stringify(version ? { matches: won, version } : { matches: won });
    sendAll(this.state.getWebSockets(), msg, MAX_QUEUED_NOTICE);
    return text(200, 'ok');
  }

  // The page sends nothing: anything that arrives is a misuse, and costs the quota.
  webSocketMessage(ws) {
    ws.close(1008, 'policy violation');
  }

  // The runtime may leave the tab's close unanswered; answering ends it at once. 1005 and 1006
  // say no code came, and cannot be sent back.
  webSocketClose(ws, code) {
    if (ws.bufferedAmount > 0) this.left.push({ ws, tag: this.state.getTags(ws)[0], until: Date.now() + LEFT_KEEP_MS });
    try {
      ws.close(code === 1005 || code === 1006 ? 1000 : code, 'closed');
    } catch {
      // Already closed by the runtime, or a code close() refuses: nothing left to answer.
    }
  }
}
