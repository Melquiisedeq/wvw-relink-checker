// The kills and deaths of each team on each map: the readings of the last half hour and the one the running skirmish
// began with, carried in the `fights` column of the match's `latest` row; and their sums in a skirmish that ended, a row
// of `fought`. A reading is 24 whole numbers since the week began: the maps in MAPS' order, each one its kills by team,
// then its deaths.

const MAPS = ['Center', 'RedHome', 'BlueHome', 'GreenHome'];
const COLORS = ['red', 'blue', 'green'];
// Far past what one map sees in a week.
const MAX_COUNT = 10e6;
const SKIRMISH_S = 2 * 3600;
const SKIRMISHES = 84;
const WINDOW_S = 30 * 60;
const MAX_READS = 40;
// Above the longest text MAX_READS readings of MAX_COUNT make.
const MAX_BYTES = 12 * 1024;
// A skirmish begins with the last body of the one before only when that came at most this far from the turn, on either
// side: much older it leaves out kills of the skirmish before, much later it holds kills of this one.
const NEAR_S = 7 * 60;
// The most a team kills, or loses, on one map between two bodies: about twice what the game shows at once after
// standing still, and more for the minutes between them. A rise above it is a count coming back, not a fight.
const MAX_RISE = 600;
const MAX_RISE_MIN = 10;
// How far ahead of the Worker's clock a week, or a skirmish, may already have begun.
const MAX_SKEW_S = 300;

// How the text fightsNext writes begins: its week and its skirmish.
const HEAD = /^\{"s":(\d+),"k":\d+,/;

const isCount = (n) => Number.isInteger(n) && n >= 0 && n <= MAX_COUNT;
const isSkirmish = (k) => Number.isInteger(k) && k >= 1 && k <= SKIRMISHES;
const sum = (list) => list.reduce((a, b) => a + b, 0);
const isCounts = (list) => Array.isArray(list) && list.length === 24 && list.every(isCount);

// The column's text after `body`, a match of the week begun at `start` (ms) that came at `now` (epoch s), or null:
// {s: start, k: the skirmish, a: when the last body came, t: the team ids by color, since and start: when the skirmish
// began and with what counts, reads: [[when, counts], ...]}, and what restarts adds. A body it cannot read leaves the
// week's text as it was. It must not throw, whatever the text and whatever is in the body's `maps`, a list: that would
// keep the match's copy out.
export function fightsNext(text, body, start, now) {
  const old = stored(text, start, now);
  const counts = countsOf(body);
  const id = skirmishOf(body, start, now);
  if (!counts || !id) return old && text;
  // Two messages handled at once can come with the later clock first.
  const at = old ? Math.max(now, old.a) : now;
  const k = old ? Math.max(id, old.k) : id;
  const turn = start / 1000 + (k - 1) * SKIRMISH_S;
  // `since` is never before the turn: a skirmish can show a little ahead of the clock.
  const next = { s: start, k, a: at, t: teamsOf(body), since: Math.max(turn, at), start: counts, reads: [[at, counts]] };
  if (!old) {
    // The week itself begins with nothing.
    if (k === 1) Object.assign(next, { since: turn, start: Array(24).fill(0) });
    return JSON.stringify(next);
  }
  const last = old.reads.at(-1)[1];
  Object.assign(next, restarts(old, counts, k, at));
  const off = Math.abs(turn - old.a);
  // A count that went down is another count: it starts over here.
  if (counts.some((n, i) => n < last[i])) return JSON.stringify(next);
  if (k === old.k) Object.assign(next, { since: old.since, start: old.start });
  // `last` is what the body at `old.a` showed, whenever it was first seen.
  else if (off <= NEAR_S && off < at - turn) Object.assign(next, { since: turn, start: last });
  const reads = counts.some((n, i) => n > last[i]) ? [...old.reads, next.reads[0]] : old.reads;
  // The window counts from the newest one before it.
  const base = reads.findLastIndex((r) => r[0] <= at - WINDOW_S);
  next.reads = reads.slice(Math.max(0, base)).slice(-MAX_READS);
  return JSON.stringify(next);
}

// What of the text says a map's count is not one count all along. The game can zero a map and, minutes or skirmishes
// later, show its old counts again: that rise is the week's, not the skirmish's. `h`: the 24 counts from before each
// fall, 0 on a map without one or back at them. `d`: 1 when skirmish `k` had a fall or a return, and then it gets no row.
// A return passes unseen only when no count rises above MAX_RISE and `h` does not give it away: a zero from before the
// text, a second one, a return short of half.
function restarts(old, counts, k, at) {
  const last = old.reads.at(-1)[1];
  const most = MAX_RISE + MAX_RISE_MIN * (at - old.a) / 60;
  const h = isCounts(old.h) ? [...old.h] : Array(24).fill(0);
  let hit = (k === old.k && old.d === 1) || counts.some((n, i) => n - last[i] > most);
  for (let m = 0; m < 24; m += 6) {
    const [was, is, high] = [last, counts, h].map((list) => list.slice(m, m + 6));
    if (is.some((n, i) => n < was[i])) {
      hit = true;
      was.forEach((n, i) => { h[m + i] = Math.max(high[i], n); });
    } else if (high.some(Boolean)) {
      const back = is.every((n, i) => n >= high[i]);
      // The old counts can come back from a server behind, short of `high`.
      hit ||= back || sum(is) - sum(was) >= sum(high) / 2;
      if (back) h.fill(0, m, m + 6);
    }
  }
  return { ...(h.some(Boolean) && { h }), ...(hit && { d: 1 }) };
}

// The row of `fought`, without its match and its clock, of the skirmish that ended between a row's text and `next`, the
// one fightsNext made of it with a body of the week begun at `start`; or null: [week, skirmish, team ids, kills, deaths,
// each red, blue, green, since, until]. It is right only when `next` replaces `text`: else
// the skirmish can still run there.
export function fightsEnded(text, next, start) {
  const head = HEAD.exec(text);
  // Every message but the one at the turn ends here, with nothing parsed.
  if (!head || HEAD.exec(next)?.[0] === head[0]) return null;
  const week = Number(head[1]);
  const old = stored(text, week, Infinity);
  const now = week === start ? stored(next, start, Infinity) : null;
  if (!old || (!now && week >= start)) return null;
  // A fall or a return at the turn can be of either side: `now` has it too, and neither gets a row.
  if (old.d || now?.d) return null;
  let [until, end] = [old.a, old.reads.at(-1)[1]];
  // It ends with the counts the next one begins with when those are of the turn, so nothing falls between the two rows.
  if (now && now.since - start / 1000 - old.k * SKIRMISH_S <= NEAR_S) {
    [until, end] = [now.since, now.start];
  }
  const sums = Array(6).fill(0);
  end.forEach((n, i) => { sums[i % 6] += n - old.start[i]; });
  return [week, old.k, ...(old.t || [null, null, null]), ...sums, old.since, until];
}

// What the copy and the push serve of a row's text, for the week the row is of.
export function fightsOf(text, start) {
  const x = stored(text, start, Infinity);
  return x ? { since: x.since, start: x.start, reads: x.reads } : undefined;
}

// The text's value, or null when it is of another week or not as fightsNext writes it.
function stored(text, start, now) {
  if (typeof text !== 'string' || text.length > MAX_BYTES) return null;
  let x;
  try {
    x = JSON.parse(text);
  } catch {
    return null;
  }
  if (!x || x.s !== start || !isSkirmish(x.k) || !isCounts(x.start) || !Array.isArray(x.reads) || !x.reads.length) return null;
  if (!x.reads.every((r) => Array.isArray(r) && r.length === 2 && isCounts(r[1]))) return null;
  const times = [...x.reads.map((r) => r[0]), x.a];
  if (!times.every((t, i) => Number.isInteger(t) && t >= (i ? times[i - 1] : start / 1000 - MAX_SKEW_S))) return null;
  // A time ahead of the clock would hold every later one there.
  if (x.a > now + MAX_SKEW_S) return null;
  return Number.isInteger(x.since) && x.since >= start / 1000 && x.since <= x.a + MAX_SKEW_S ? x : null;
}

function countsOf(body) {
  const out = [];
  for (const type of MAPS) {
    const map = body.maps.find((m) => m && m.type === type);
    for (const what of ['kills', 'deaths']) for (const color of COLORS) out.push(map?.[what]?.[color]);
  }
  return isCounts(out) ? out : null;
}

// The team ids of red, blue and green: all_worlds holds the worlds' ids too, all under 10000.
// Null for the one missing.
function teamsOf(body) {
  return COLORS.map((color) => {
    const list = body.all_worlds?.[color];
    return (Array.isArray(list) && list.find((n) => Number.isInteger(n) && n >= 10000 && n < 100000)) || null;
  });
}

// The skirmish running in `body`, 1 to 84, or 0 when it names none that can have begun.
function skirmishOf(body, start, now) {
  const id = Array.isArray(body.skirmishes) ? body.skirmishes.at(-1)?.id : 0;
  return isSkirmish(id) && id <= Math.floor((now - start / 1000 + MAX_SKEW_S) / SKIRMISH_S) + 1 ? id : 0;
}
