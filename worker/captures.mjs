// The captures a stall of the game's API hides. While its answers stand still an objective can be taken and retaken,
// and the reading after shows only who has it now and since when. This fills in what most likely went on between two
// readings, from those two alone: the last take of each objective is certain, the ones before it are an average over
// every way there from the owner before the stall, minute by minute.
// The two tables are measured; the commit that wrote them says how.

const TYPES = ['Camp', 'Tower', 'Keep', 'Castle'];
const NOBODY = -1;

// The chance a minute that an objective is taken, by how long its owner has had it. The first five minutes are the
// game's own protection (Righteous Indignation), and no take falls in them.
const AGE_FROM = [0, 5, 8, 12, 24, 36, 60, 120];
const CHANCE = [
  [0, 0.20782, 0.10366, 0.07111, 0.0516, 0.03358, 0.02638, 0.02105],
  [0, 0.03602, 0.01316, 0.02377, 0.01716, 0.00909, 0.00598, 0.00571],
  [0, 0.01332, 0.02616, 0.02316, 0.01141, 0.01353, 0.0065, 0.00233],
  [0, 0.0411, 0.01801, 0.03468, 0.02846, 0.03738, 0.0147, 0.00389]
];
// Past the last minute the chance stays as it is there.
const AGES = 125;

// What a capture pays, by the minutes the objective had been in the same hands.
const HELD = [5, 15, 25, 37.5, 52.5, 70, 90, 115, 150, 195, 260, 350, 500, 750];
const WORTH = [
  [2, 2.1, 3.3, 5.7, 8.7, 11.5, 12.1, 18.2, 23.7, 23.7, 23.7, 23.7, 23.7, 23.7],
  [25, 25, 26.5, 31.6, 44.1, 58.5, 65.9, 100.8, 121.7, 168.3, 180.6, 204, 221.8, 245.7],
  [100, 100, 100, 101.8, 103.8, 125, 148.9, 193.3, 230.1, 304.4, 374.6, 403.7, 483.4, 500],
  [200, 200, 200, 200, 200, 200, 200, 200, 200, 250, 266.7, 266.7, 300, 400]
];
const LOWEST = [2, 25, 100, 200];
const HIGHEST = [25, 250, 500, 500];
// What a capture pays at each tier, T0 to T3: the same numbers as BAR_CAPTURE in site/js/maps.js.
const TIERS = [[2, 10, 15, 25], [25, 125, 200, 250], [100, 200, 400, 500], [200, 250, 300, 400]];

// The tier of an objective whose capture pays `points`; T0 for a value that is no tier's.
export const tierOf = (type, points) => Math.max(0, TIERS[type].indexOf(points));

// How far back the owners' ages say how busy the match was, and how much the average weighs against each objective's own.
const LOOK_BACK_MIN = 120;
const WEIGHT_ALL = 15;
const WEIGHT_TYPE = 30;

// CHANCE minute by minute, and its running sum.
const BY_MINUTE = CHANCE.map((row) => {
  const chance = Float64Array.from({ length: AGES }, (_, age) => row[AGE_FROM.findLastIndex((from) => age >= from)]);
  // The first minute past the protection is only part of one.
  chance[5] *= 0.8;
  const sum = new Float64Array(AGES + 1);
  for (let i = 0; i < AGES; i++) sum[i + 1] = sum[i] + chance[i];
  return { chance, sum };
});

// before, after: the same match's two readings, a Map of id -> {team, points, flipped} and [{id, map, type, team, points,
// flipped}]. type and team are indexes (camp, tower, keep, castle; red, blue, green, -1 none), points what a capture of it
// pays, flipped when it was last taken, epoch s (null in `before`: not known, and the objective is left out). from, to:
// when each reading came, epoch s.
//
// Gives what to add to the plain count (one take and `points` of before to each new owner): {flips, points, tiers}, flips
// by type and team (type * 3 + team), points by team, tiers by type, team and the tier the objective was taken at
// ((type * 3 + team) * 4 + tier), adding up to flips. The first take is at the tier of before and each after it at T0:
// with all of them at T0 the towers taken at T1 and up go missing. A team's points can go down: the first of several
// takes is the one that paid the objective's full value, and the plain count gives that value to the last.
export function hiddenCaptures(before, after, from, to) {
  const flips = new Float64Array(12);
  const points = new Float64Array(3);
  const tiers = new Float64Array(48);
  const list = [];
  for (const o of after) {
    const was = before.get(o.id);
    // A date ahead of the clock would stretch the stall past its end.
    if (was && was.flipped !== null) list.push({ now: { ...o, flipped: Math.min(o.flipped, to) }, was });
  }
  const taken = list.filter((x) => x.now.flipped > x.was.flipped && x.now.team !== NOBODY);
  if (!taken.length) return { flips, points, tiers };
  weigh(list, from, to);
  for (const x of taken) {
    const { type, team } = x.now;
    const value = x.was.points;
    const age = Math.max(0, (from - x.was.flipped) / 60);
    const span = Math.max(0, (x.now.flipped - from) / 60);
    const counted = x.was.team !== team;
    const { times, first } = takesBetween(x, Math.floor(age), Math.round(span));
    const any = first[0] + first[1] + first[2];
    const n = times[0] + times[1] + times[2];
    // What the last take paid with none before it; and, with some, what the first paid (early in the span) and each after it.
    const alone = worth(type, value, age, age + span);
    const early = worth(type, value, age, age + span / 3);
    const again = worth(type, LOWEST[type], 0, any > 0 ? span / (n / any + 1) : 0);
    if (!counted) flips[type * 3 + team] += 1;
    const tier = tierOf(type, value);
    const own = (type * 3 + team) * 4;
    tiers[own + tier] += (counted ? 0 : 1) - any;
    tiers[own] += any;
    points[team] += (1 - any) * alone + any * again - (counted ? value : 0);
    for (let c = 0; c < 3; c++) {
      flips[type * 3 + c] += times[c];
      tiers[(type * 3 + c) * 4 + tier] += first[c];
      tiers[(type * 3 + c) * 4] += times[c] - first[c];
      points[c] += first[c] * early + (times[c] - first[c]) * again;
    }
  }
  return { flips, points, tiers };
}

// `value` at age `from`, grown as WORTH usually does by age `to`; never less than it was.
function worth(type, value, from, to) {
  const grown = value + Math.max(0, worthAt(type, to) - worthAt(type, from));
  return Math.max(value, Math.min(HIGHEST[type], grown));
}

function worthAt(type, age) {
  const y = WORTH[type];
  const k = HELD.findIndex((x) => age < x);
  if (k === 0) return y[0];
  if (k < 0) return y[y.length - 1];
  return y[k - 1] + (y[k] - y[k - 1]) * (age - HELD[k - 1]) / (HELD[k] - HELD[k - 1]);
}

// CHANCE summed over an owner's first `age` minutes.
function expected(type, age) {
  const { chance, sum } = BY_MINUTE[type];
  if (age <= 0) return 0;
  const k = Math.floor(age);
  return k >= AGES - 1 ? sum[AGES] + (age - AGES) * chance[AGES - 1] : sum[k] + (age - k) * chance[k];
}

// Gives each objective its `pace`, how much more or less often than CHANCE it is taken, and `share`, how much of the
// taking there is each team's: from the takes its two dates show against the ones CHANCE expected over the same time.
function weigh(list, from, to) {
  const all = [1, 1, 1];
  const maps = new Map();
  const types = TYPES.map(() => ({ seen: 0, due: 0 }));
  let seen = 0;
  let due = 0;
  for (const x of list) {
    const { type, map } = x.now;
    const min = (t) => (t - x.was.flipped) / 60;
    x.seen = 0;
    x.due = 0;
    x.took = [0, 0, 0];
    const count = (team) => {
      x.seen++;
      if (team !== NOBODY) x.took[team]++;
    };
    if (x.now.flipped > x.was.flipped) {
      count(x.now.team);
      x.due += expected(type, (to - x.now.flipped) / 60);
    } else x.due += expected(type, min(to)) - expected(type, min(from));
    x.due += expected(type, min(from)) - expected(type, min(from) - LOOK_BACK_MIN);
    if (min(from) <= LOOK_BACK_MIN) count(x.was.team);
    types[type].seen += x.seen;
    types[type].due += x.due;
    seen += x.seen;
    due += x.due;
    if (!maps.has(map)) maps.set(map, [0, 0, 0]);
    for (let c = 0; c < 3; c++) {
      all[c] += x.took[c];
      maps.get(map)[c] += x.took[c];
    }
  }
  const part = (three) => three.map((n) => n / (three[0] + three[1] + three[2]));
  const pace = (seen + WEIGHT_ALL) / (due + WEIGHT_ALL);
  const everywhere = part(all);
  for (const x of list) {
    const t = types[x.now.type];
    const usual = (t.seen + WEIGHT_ALL * pace) / (t.due + WEIGHT_ALL);
    x.pace = (x.seen + WEIGHT_TYPE * usual) / (x.due + WEIGHT_TYPE);
    const here = part(maps.get(x.now.map).map((n, c) => n + everywhere[c]));
    x.share = part(x.took.map((n, c) => n + here[c]));
  }
}

// The takes hidden before the last one, `span` minutes into the stall, of an objective its owner had for `age` minutes
// by then: {times, first} by team, how many each made on average and how likely the first was theirs. Every way there
// is weighed at once: who has it, and since which minute, with the takes made on the way.
function takesBetween(x, age, span) {
  const { chance } = BY_MINUTE[x.now.type];
  const q = chance.map((c) => 1 - Math.exp(-c * x.pace));
  const at = (a) => q[Math.min(a, AGES - 1)];
  const end = x.now.team;
  // With no owner before, any other than the last one's.
  const own = x.was.team === NOBODY ? (end + 1) % 3 : x.was.team;
  // Who takes it from whom.
  const next = (o, c) => (o === c ? 0 : x.share[c] / (1 - x.share[o]));
  // By owner and the minute they took it: how likely, and the takes and the first take, by team, times that.
  const mass = new Float64Array(3 * span);
  const times = new Float64Array(9 * span);
  const first = new Float64Array(9 * span);
  // Not taken yet.
  let still = 1;
  for (let t = 0; t < span; t++) {
    const lost = [0, 0, 0];
    const lostTimes = new Float64Array(9);
    const lostFirst = new Float64Array(9);
    const start = still * at(age + t);
    still -= start;
    for (let o = 0; o < 3; o++) {
      for (let b = 0; b < t; b++) {
        const i = o * span + b;
        const p = at(t - 1 - b);
        if (p === 0) continue;
        lost[o] += mass[i] * p;
        mass[i] *= 1 - p;
        for (let k = 0; k < 3; k++) {
          lostTimes[o * 3 + k] += times[i * 3 + k] * p;
          times[i * 3 + k] *= 1 - p;
          lostFirst[o * 3 + k] += first[i * 3 + k] * p;
          first[i * 3 + k] *= 1 - p;
        }
      }
    }
    for (let c = 0; c < 3; c++) {
      const i = c * span + t;
      const begun = start * next(own, c);
      mass[i] = begun;
      first[i * 3 + c] = begun;
      for (let o = 0; o < 3; o++) {
        const to = next(o, c);
        mass[i] += lost[o] * to;
        for (let k = 0; k < 3; k++) {
          times[i * 3 + k] += lostTimes[o * 3 + k] * to;
          first[i * 3 + k] += lostFirst[o * 3 + k] * to;
        }
      }
      times[i * 3 + c] += mass[i];
    }
  }
  // Only the ways that end as seen: the last owner taking it in the minute after the span.
  let ways = still * next(own, end) * at(age + span);
  const out = { times: [0, 0, 0], first: [0, 0, 0] };
  for (let o = 0; o < 3; o++) {
    for (let b = 0; b < span; b++) {
      const i = o * span + b;
      const p = next(o, end) * at(span - 1 - b);
      ways += mass[i] * p;
      for (let k = 0; k < 3; k++) {
        out.times[k] += times[i * 3 + k] * p;
        out.first[k] += first[i * 3 + k] * p;
      }
    }
  }
  if (ways > 1e-12) {
    for (let k = 0; k < 3; k++) {
      out.times[k] /= ways;
      out.first[k] /= ways;
    }
    return out;
  }
  // No way fits. Taken back by the team that had it, another took it at least once; else nothing is added.
  const other = [0, 1, 2].map((c) => (own === end ? next(end, c) : 0));
  return { times: other, first: other };
}
