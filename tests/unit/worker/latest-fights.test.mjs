// The kills and deaths of each team on each map (worker/fights.mjs): the last half hour's readings and the one the
// running skirmish began with, carried in the latest row, served with the copy.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fightsNext, fightsOf } from '../../../worker/fights.mjs';
import { NA_WEEK, setup, SUPA_ENV, pushV2, liveOf } from './harness.mjs';

const WEEK_S = NA_WEEK / 1000;
// setup()'s clock is this very turn: skirmish 54 begins.
const TURN = WEEK_S + 53 * 7200;
const MIN = 60;

// 24 counts, no two alike: a map, a team or a kind in another's place shows.
const counts = (n) => Array.from({ length: 24 }, (_, i) => n + 100 * i);
const TYPES = ['Center', 'RedHome', 'BlueHome', 'GreenHome'];

// The part of a body the rule reads, with the maps in another order than the counts.
function fought(list, id = 54) {
  const team = (i) => ({ red: list[i], blue: list[i + 1], green: list[i + 2] });
  const maps = TYPES.map((type, i) => ({ type, objectives: [], kills: team(i * 6), deaths: team(i * 6 + 3) })).reverse();
  return { maps, skirmishes: [{ id: id - 1 }, { id }] };
}

// The column after each [epoch s, counts, skirmish] in turn.
const after = (...bodies) => bodies.reduce((text, [at, list, id]) => fightsNext(text, fought(list, id), NA_WEEK, at), null);
const read = (text) => fightsOf(text, NA_WEEK);

const push = (w, rise, extra, source = 'latest-supa-us') => {
  const scores = [1000 + rise, 2000, 3000];
  return pushV2(w, source, [{ id: '1-1', scores, live: { ...liveOf('1-1', NA_WEEK, scores), ...extra } }]);
};
const served = async (w) => JSON.parse((await w.get('/api/latest')).body).matches[0];

test('the copy serves the readings in which a count moved, and the one the skirmish began with', async () => {
  const w = setup({ env: SUPA_ENV });
  w.advance(20e3);
  const t = TURN + 20;
  assert.equal(await push(w, 0, fought(counts(5))), 200);
  assert.deepEqual((await served(w)).fights, { since: t, start: counts(5), reads: [[t, counts(5)]] });
  w.advance(60e3);
  await push(w, 10, fought(counts(5)));
  w.advance(60e3);
  // One count of the 24, the last.
  const moved = [...counts(5).slice(0, 23), 2306];
  await push(w, 20, fought(moved));
  const m = await served(w);
  assert.deepEqual(m.fights, { since: t, start: counts(5), reads: [[t, counts(5)], [t + 120, moved]] });
  assert.deepEqual(Object.keys(m), ['id', 'start', 'score', 'at', 'by', 'v', 'fights', 'body']);
});

test('a reading that lost its race to another reader does not drop the one that won', async () => {
  const w = setup({ env: SUPA_ENV });
  await push(w, 0, fought(counts(0)));
  w.advance(10e3);
  // The US message reads the row, the EU one goes in whole, then the US one writes.
  const real = w.env.DB;
  w.env.DB = {
    prepare(q) {
      const st = real.prepare(q);
      if (!q.startsWith('INSERT INTO latest')) return st;
      w.env.DB = real;
      const all = st.all.bind(st);
      st.all = async () => {
        assert.equal(await push(w, 10, fought(counts(1)), 'latest-supa-eu'), 200);
        return all();
      };
      return st;
    }
  };
  await push(w, 20, fought(counts(2)));
  w.advance(10e3);
  await push(w, 30, fought(counts(3)));
  assert.deepEqual((await served(w)).fights.reads, [[TURN, counts(0)], [TURN + 10, counts(1)], [TURN + 20, counts(3)]]);
});

test('a body whose counts or skirmish cannot be read goes in all the same, and leaves the readings as they were', async () => {
  const w = setup({ env: SUPA_ENV });
  const ok = fought(counts(7));
  const more = fought(counts(8));
  const center = (change) => ({ maps: ok.maps.map((m) => (m.type === 'Center' ? { ...m, ...change } : m)) });
  const odd = {
    'no maps': { maps: [] },
    'a map missing': { maps: ok.maps.slice(1) },
    'maps that are not maps': { maps: [null, 3, 'x', ...ok.maps.slice(1)] },
    'no deaths': center({ deaths: null }),
    'a team missing': center({ kills: { red: 1, blue: 2 } }),
    'a count that is text': center({ kills: { red: '700', blue: 800, green: 900 } }),
    'a fraction': center({ kills: { red: 700.5, blue: 800, green: 900 } }),
    'below zero': center({ kills: { red: -1, blue: 800, green: 900 } }),
    'past any week': center({ kills: { red: 10e6 + 1, blue: 800, green: 900 } }),
    'no skirmishes': { ...more, skirmishes: undefined },
    'skirmishes that are not a list': { ...more, skirmishes: { length: 1 } },
    'an empty list': { ...more, skirmishes: [] },
    'no skirmish in it': { ...more, skirmishes: [null] },
    'a skirmish below 1': fought(counts(8), -1),
    'a skirmish that is text': { ...more, skirmishes: [{ id: '54' }] },
    'a skirmish that has not begun': fought(counts(8), 55)
  };
  let rise = 0;
  const all = async (check) => {
    for (const [name, extra] of Object.entries(odd)) {
      w.advance(1e3);
      rise += 1;
      assert.equal(await push(w, rise, extra), 200, name);
      const m = await served(w);
      assert.equal(m.score, 6000 + rise, name + ': the copy moved');
      check(m, name);
    }
  };
  await all((m, name) => assert.equal('fights' in m, false, name + ': nothing kept yet'));
  await push(w, rise += 1, ok);
  const { fights } = await served(w);
  assert.equal(fights.reads.length, 1);
  await all((m, name) => assert.deepEqual(m.fights, fights, name));
});

test('a skirmish past the week\'s 84 is not one, whatever the clock', () => {
  const end = WEEK_S + 84 * 7200;
  assert.equal(fightsNext(null, fought(counts(0), 85), NA_WEEK, end), null);
  assert.ok(fightsNext(null, fought(counts(0), 84), NA_WEEK, end));
});

test('the window: 30 minutes of readings and the newest before them, at most 40', () => {
  const t = TURN + 40 * MIN;
  const list = [[t, counts(0), 54], [t + 5 * MIN, counts(1), 54], [t + 10 * MIN, counts(2), 54]];
  const times = (...more) => read(after(...list, ...more)).reads.map((r) => (r[0] - t) / MIN);
  // The one of exactly 30 minutes before is the base; one second less and it is inside.
  assert.deepEqual(times([t + 35 * MIN, counts(3), 54]), [5, 10, 35]);
  assert.deepEqual(times([t + 35 * MIN - 1, counts(3), 54]).slice(0, 3), [0, 5, 10]);
  // A body with nothing new moves the window too.
  assert.deepEqual(times([t + 45 * MIN, counts(2), 54]), [10]);
  const many = Array.from({ length: 50 }, (_, i) => [t + i, counts(i), 54]);
  const { reads } = read(after(...many));
  assert.deepEqual([reads.length, reads[0], reads.at(-1)], [40, [t + 10, counts(10)], [t + 49, counts(49)]]);
});

test('a skirmish begins with the last body of the one before when that is near the turn, and nearer than its own first', () => {
  // The turn into 55. `last` and `first`: when the last body of 54 and the first of 55 came, from the turn.
  const next = TURN + 7200;
  const begun = (last, first) => {
    const { since, start } = read(after([next - 20 * MIN, counts(0), 54], [next + last, counts(1), 54], [next + first, counts(2), 55]));
    return [since - next, start[0]];
  };
  assert.deepEqual(begun(-7 * MIN, 50 * MIN), [0, 1], 'the numbers before the turn, at the turn');
  assert.deepEqual(begun(-7 * MIN - 1, 50 * MIN), [50 * MIN, 2], 'too old: the first after it, when it came');
  assert.deepEqual(begun(-20, 10), [10, 2], 'the first after it is the nearer');
  assert.deepEqual(begun(-10, 10), [10, 2], 'as near: the one of the skirmish itself');
  assert.deepEqual(begun(30, 40), [0, 1], 'a body still of 54 after the turn');
  assert.deepEqual(begun(7 * MIN, 50 * MIN), [0, 1], 'as far after the turn as before it');
  assert.deepEqual(begun(7 * MIN + 1, 50 * MIN), [50 * MIN, 2], 'too late: its numbers hold kills of 55');
  assert.deepEqual(begun(30, 30), [30, 2], 'as near, both after it');
  assert.deepEqual(begun(-200, -100), [0, 2], 'a skirmish that shows ahead of the clock begins at its turn');
});

test('the last body before a turn counts, moved or not, and a skirmish skipped whole does not', () => {
  const next = TURN + 7200;
  // Its counts are an older reading's: nobody fought since.
  const quiet = read(after([next - 30 * MIN, counts(1), 54], [next - 2 * MIN, counts(1), 54], [next + 20 * MIN, counts(2), 55]));
  assert.deepEqual([quiet.since, quiet.start], [next, counts(1)]);
  const skipped = read(after([next - 2 * MIN, counts(1), 54], [next + 7200 + 20 * MIN, counts(2), 56]));
  assert.deepEqual([skipped.since, skipped.start], [next + 7200 + 20 * MIN, counts(2)]);
});

test('a body still of the skirmish before does not begin it, nor the next one, again', () => {
  const next = TURN + 7200;
  const bodies = [[next - MIN, counts(1), 54], [next + 2 * MIN, counts(2), 55], [next + 3 * MIN, counts(3), 54], [next + 4 * MIN, counts(4), 55]];
  const { since, start, reads } = read(after(...bodies));
  assert.deepEqual([since, start, reads.length], [next, counts(1), 4]);
});

test('the week begins with nothing: its first skirmish counts from zeros, one first seen later from that reading', () => {
  const old = after([TURN, counts(900), 54]);
  const week = NA_WEEK + 7 * 86400e3;
  const at = (min) => week / 1000 + min * MIN;
  const first = fightsOf(fightsNext(old, fought(counts(3), 1), week, at(48)), week);
  assert.deepEqual(first, { since: at(0), start: Array(24).fill(0), reads: [[at(48), counts(3)]] });
  assert.equal(read(after([WEEK_S + 5, counts(3), 1], [WEEK_S + 65, counts(4), 1])).start[0], 0, 'and stays there');
  const second = fightsOf(fightsNext(old, fought(counts(3), 2), week, at(130)), week);
  assert.deepEqual(second, { since: at(130), start: counts(3), reads: [[at(130), counts(3)]] });
  // A body with no counts must not carry last week's into this one.
  assert.equal(fightsNext(old, { maps: [] }, week, at(1)), null);
  assert.equal(fightsOf(old, week), undefined, 'nor does the copy serve them');
  // Last week's bodies go on for minutes past the reset, so one of them can be first seen in this week's time.
  const late = after([at(1), counts(900), 84]);
  assert.deepEqual(fightsOf(fightsNext(late, fought(counts(3), 1), week, at(48)), week), first);
});

test('a count that goes down starts the readings and the skirmish over, also at a turn', () => {
  const next = TURN + 7200;
  // One of the 24 below, the others above.
  const fell = [...counts(9).slice(0, 23), 2299];
  const over = (at, id) => read(after([next - 10 * MIN, counts(0), 54], [next - MIN, counts(1), 54], [at, fell, id]));
  assert.deepEqual(over(next - 5, 54), { since: next - 5, start: fell, reads: [[next - 5, fell]] });
  assert.deepEqual(over(next + 90, 55), { since: next + 90, start: fell, reads: [[next + 90, fell]] });
});

test('two messages with their clocks crossed keep the readings in order', () => {
  const text = after([TURN + 60, counts(1), 54], [TURN + 58, counts(2), 54], [TURN + 70, counts(3), 54]);
  assert.deepEqual(read(text).reads.map((r) => r[0] - TURN), [60, 60, 70]);
});

test('a column not as written is not served, and the next reading starts it over', () => {
  const t = TURN + 60;
  const good = JSON.parse(after([t, counts(1), 54], [t + 5, counts(2), 54]));
  const bad = {
    'not JSON': '{"s":',
    'JSON null': 'null',
    'a number': 7,
    'too long': JSON.stringify(good) + ' '.repeat(12 * 1024),
    'no skirmish': { k: null },
    'a skirmish that is a fraction': { k: 53.5 },
    'a skirmish below 1': { k: 0 },
    'a skirmish past the 84': { k: 85 },
    'a short start': { start: counts(1).slice(1) },
    'a start that is no list': { start: { length: 24 } },
    'text for a count': { start: ['0', ...counts(1).slice(1)] },
    'no readings': { reads: [] },
    'readings that are no list': { reads: { length: 1 } },
    'a reading that is no list': { reads: [null] },
    'a long reading': { reads: [[t, [...counts(1), 1]]] },
    'a reading with more than its two': { reads: [[t, counts(1), 1]] },
    'a time that is text': { reads: [[String(t), counts(1)]] },
    'readings out of order': { reads: [[t + 5, counts(1)], [t, counts(2)]] },
    'a reading after the last body': { a: t + 4 },
    'a reading of before the week': { reads: [[WEEK_S - 301, counts(1)]] },
    'a start of before the week': { since: WEEK_S - 1 },
    'a start after the last body': { since: t + 5 + 301 },
    'a start time that is text': { since: String(t) }
  };
  const later = t + 60;
  const fresh = { since: later, start: counts(3), reads: [[later, counts(3)]] };
  const text = (x) => (typeof x === 'object' ? JSON.stringify({ ...good, ...x }) : x);
  assert.ok(read(text({})), 'as written it is');
  for (const [name, x] of Object.entries(bad)) {
    assert.equal(read(text(x)), undefined, name);
    assert.deepEqual(read(fightsNext(text(x), fought(counts(3)), NA_WEEK, later)), fresh, name);
  }
  // Ahead of the clock it would hold every later reading at its time.
  const ahead = text({ a: later + 301 });
  assert.deepEqual(read(fightsNext(ahead, fought(counts(3)), NA_WEEK, later)), fresh);
});

test('the longest text it writes is one it reads', () => {
  const top = (i) => Array(24).fill(10e6 - 50 + i);
  const text = after(...Array.from({ length: 45 }, (_, i) => [TURN + i, top(i), 54]));
  assert.equal(read(text).reads.length, 40);
});
