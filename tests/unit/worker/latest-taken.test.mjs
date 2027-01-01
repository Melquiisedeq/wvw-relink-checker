// What each team took this week (worker/index.mjs, takenNext): counted by the Worker from the
// readers' bodies, carried in the latest row, served with the copy.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { NA_WEEK, setup, SUPA_ENV, pushV2, quiet } from './harness.mjs';
import { prng } from '../prng.mjs';

// Match 1-1 as the game answered the tests' page (tests/e2e/data), cut to its live part as the
// reader sends it. Its week is NA_WEEK. Tower 38-20 is Red's at a capture value of 40, camp
// 38-10 Green's at 2, camp 1099-116 Red's (the test below says which).
const RECORDED = (() => {
  const rec = JSON.parse(gunzipSync(readFileSync(new URL('../../e2e/data/recordings.json.gz', import.meta.url))));
  const m = JSON.parse(rec.entries['https://api.guildwars2.com/v2/wvw/matches?ids=all'][2]).find((x) => x.id === '1-1');
  return { ...m, skirmishes: m.skirmishes.slice(-1) };
})();

const objective = (body, id) => body.maps.flatMap((m) => m.objectives).find((o) => o.id === id);

// A reading: the recorded body with each objective's fields changed as `edits` says, and the
// scores summing to 6000 + rise (each reading must rise for the copy to take it).
function reading(rise, edits = {}, start = NA_WEEK) {
  const body = structuredClone(RECORDED);
  body.start_time = new Date(start).toISOString().replace('.000Z', 'Z');
  body.scores = { red: 1000 + rise, blue: 2000, green: 3000 };
  for (const [id, change] of Object.entries(edits)) Object.assign(objective(body, id), change);
  const dated = Object.keys(edits).filter((id) => edits[id].owner && !Object.hasOwn(edits[id], 'last_flipped'));
  return { id: '1-1', start, scores: [1000 + rise, 2000, 3000], live: body, dated };
}

const stamp = (ms) => new Date(ms).toISOString().replace('.000Z', 'Z');

// As the game dates them: an objective a reading gives an owner, and no stamp, was taken at the clock of the first
// push that showed it theirs.
const dates = new WeakMap();
function push(w, r, source = 'latest-supa-us') {
  if (!dates.has(w)) dates.set(w, new Map());
  const seen = dates.get(w);
  for (const id of r.dated || []) {
    const o = objective(r.live, id);
    if (!seen.has(id) || seen.get(id).owner !== o.owner) seen.set(id, { owner: o.owner, at: stamp(w.now) });
    o.last_flipped = seen.get(id).at;
  }
  return pushV2(w, source, [r]);
}
const row = (w) => ({ ...w.sql.prepare("SELECT taken_red r, taken_blue b, taken_green g, flips_red fr, flips_blue fb, flips_green fg, flip_times t FROM latest WHERE id = '1-1'").get() });
// A week's captures as served by type, from [camps of red, blue, green, towers, keeps, castles].
const typed = (n) => Object.fromEntries(['camp', 'tower', 'keep', 'castle'].map((t, i) => [t, { red: n[i * 3], blue: n[i * 3 + 1], green: n[i * 3 + 2] }]));
// The same by tier: {type * 3 + team: [T0, T1, T2, T3]}, the rest zeros.
const tiersOf = (some) => Array.from({ length: 12 }, (_, i) => some[i] || [0, 0, 0, 0]);
const served = async (w) => JSON.parse((await w.get('/api/latest')).body).matches.find((m) => m.id === '1-1');

// The objectives the Worker counts in the recorded body: every id is "<its map>-<n>".
const COUNTED = RECORDED.maps.flatMap((m) => m.objectives.filter((o) => ['Camp', 'Tower', 'Keep', 'Castle'].includes(o.type)));

test('the recorded body holds what these tests flip', () => {
  assert.ok(RECORDED.maps.every((m) => m.objectives.every((o) => o.id.startsWith(m.id + '-'))));
  assert.equal(RECORDED.maps.length, 4);
  assert.ok(COUNTED.length < 120, String(COUNTED.length));
  assert.deepEqual([objective(RECORDED, '38-20').owner, objective(RECORDED, '38-20').points_capture], ['Red', 40]);
  assert.deepEqual([objective(RECORDED, '38-10').owner, objective(RECORDED, '38-10').points_capture], ['Green', 2]);
});

test('a flip gives the new owner a flip and the value it was taken at, not the lowest tier it shows after', async () => {
  const w = setup({ env: SUPA_ENV });
  assert.equal(await push(w, reading(0)), 200);
  assert.deepEqual(row(w), { r: 0, b: 0, g: 0, fr: 0, fb: 0, fg: 0, t: '{}' }, 'the first reading only starts the count');
  assert.equal((await served(w)).taken, undefined, 'nothing taken yet: no field');
  w.advance(10e3);
  assert.equal(await push(w, reading(10, { '38-20': { owner: 'Blue', points_capture: 4 } })), 200);
  const t = Math.floor(w.now / 1000);
  assert.deepEqual(row(w), { r: 0, b: 40, g: 0, fr: 0, fb: 1, fg: 0, t: '{"38":[[],[' + t + '],[]]}' });
  const m = await served(w);
  assert.deepEqual(m.taken, { points: { red: 0, blue: 40, green: 0 }, flips: { red: 0, blue: 1, green: 0 }, maps: { 38: 1 },
    by: { 38: { red: 0, blue: 1, green: 0 } }, types: typed([0, 0, 0, 0, 1, 0, 0, 0, 0, 0, 0, 0]),
    tiers: typed(tiersOf({ 4: [1, 0, 0, 0] })) });
  assert.deepEqual(Object.keys(m), ['id', 'start', 'score', 'at', 'by', 'v', 'taken', 'body']);
});

test('an upgrade without a flip adds nothing, and the value a flip pays is the upgraded one', async () => {
  const w = setup({ env: SUPA_ENV });
  await push(w, reading(0));
  w.advance(10e3);
  // The camp upgraded: same owner, a higher value.
  await push(w, reading(10, { '38-10': { points_capture: 5 } }));
  assert.deepEqual(row(w), { r: 0, b: 0, g: 0, fr: 0, fb: 0, fg: 0, t: '{}' });
  w.advance(10e3);
  await push(w, reading(20, { '38-10': { owner: 'Red', points_capture: 2 } }));
  assert.equal(row(w).r, 5, 'the value of the reading before the flip');
  assert.equal(row(w).fr, 1);
});

test('back at the lowest tier after a flip, the next readings add nothing until it flips again', async () => {
  const w = setup({ env: SUPA_ENV });
  await push(w, reading(0));
  w.advance(10e3);
  await push(w, reading(10, { '38-20': { owner: 'Blue', points_capture: 4 } }));
  w.advance(10e3);
  await push(w, reading(20, { '38-20': { owner: 'Blue', points_capture: 4 } }));
  w.advance(10e3);
  await push(w, reading(30, { '38-20': { owner: 'Blue', points_capture: 12 } }));
  assert.deepEqual([row(w).b, row(w).fb, row(w).r, row(w).fr], [40, 1, 0, 0]);
  w.advance(10e3);
  await push(w, reading(40, { '38-20': { owner: 'Red', points_capture: 4 } }));
  assert.deepEqual([row(w).b, row(w).fb, row(w).r, row(w).fr], [40, 1, 12, 1]);
});

test('a new week starts from nothing, whatever the owners did across the turn', async () => {
  const w = setup({ env: SUPA_ENV });
  await push(w, reading(0));
  w.advance(10e3);
  await push(w, reading(10, { '38-20': { owner: 'Blue', points_capture: 4 } }));
  assert.equal(row(w).b, 40);
  // The next reset, five minutes past it.
  const next = NA_WEEK + 7 * 86400e3;
  w.advance(next + 5 * 60e3 - w.now);
  await push(w, reading(-990, { '38-20': { owner: 'Green', points_capture: 4 } }, next));
  assert.deepEqual(row(w), { r: 0, b: 0, g: 0, fr: 0, fb: 0, fg: 0, t: '{}' });
  w.advance(10e3);
  await push(w, reading(-980, { '38-20': { owner: 'Red', points_capture: 4 } }, next));
  assert.deepEqual([row(w).r, row(w).fr, row(w).b, row(w).g], [4, 1, 0, 0]);
});

test('a reading that lost its race to another reader does not write counts made from the row it read', async () => {
  const w = setup({ env: SUPA_ENV });
  await push(w, reading(0));
  w.advance(10e3);
  // The US reader's message reads the row, then the EU reader's whole message goes in before
  // the US one writes. The EU reading shows the tower flipped; the US one, later and higher,
  // shows it Red again: written over the EU row it would erase the flip the EU one counted.
  const real = w.env.DB;
  let held = false;
  w.env.DB = {
    prepare(q) {
      const st = real.prepare(q);
      if (held || !q.startsWith('INSERT INTO latest') || !q.includes('taken_red')) return st;
      held = true;
      w.env.DB = real;
      const all = st.all.bind(st);
      st.all = async () => {
        assert.equal(await push(w, reading(10, { '38-20': { owner: 'Blue', points_capture: 4 } }), 'latest-supa-eu'), 200);
        return all();
      };
      return st;
    }
  };
  assert.equal(await push(w, reading(20)), 200);
  assert.ok(held);
  assert.deepEqual([row(w).b, row(w).fb, row(w).fr], [40, 1, 0]);
  assert.equal(w.sql.prepare("SELECT reader FROM latest WHERE id = '1-1'").get().reader, 'latest-supa-eu');
  // The next US reading goes in against the EU row, and counts the flip back.
  w.advance(10e3);
  await push(w, reading(30));
  assert.deepEqual([row(w).b, row(w).fb, row(w).r, row(w).fr], [40, 1, 4, 1]);
});

test('the busiest map: each map serves the flips of the 30 minutes up to the row, and keeps no older', async () => {
  const w = setup({ env: SUPA_ENV });
  await push(w, reading(0));
  w.advance(10e3);
  await push(w, reading(10, { '38-20': { owner: 'Blue', points_capture: 4 }, '38-10': { owner: 'Red' } }));
  w.advance(2 * 60e3);
  await push(w, reading(20, { '38-20': { owner: 'Blue', points_capture: 4 }, '38-10': { owner: 'Red' }, '1099-116': { owner: 'Green' } }));
  const second = Math.floor(w.now / 1000);
  assert.deepEqual((await served(w)).taken.maps, { 38: 2, 1099: 1 });
  assert.deepEqual((await served(w)).taken.by, { 38: { red: 1, blue: 1, green: 0 }, 1099: { red: 0, blue: 0, green: 1 } });
  // A reading with one more flip, 31 minutes after the first two and 29 after Green's: those two leave the
  // window and the row, Green's stays.
  w.advance(29 * 60e3);
  await push(w, reading(30, { '38-20': { owner: 'Blue', points_capture: 4 }, '38-10': { owner: 'Red' }, '1099-116': { owner: 'Blue' } }));
  const third = Math.floor(w.now / 1000);
  assert.equal(row(w).t, '{"1099":[[],[' + third + '],[' + second + ']]}');
  assert.deepEqual((await served(w)).taken.maps, { 1099: 2 });
  assert.deepEqual((await served(w)).taken.by, { 1099: { red: 0, blue: 1, green: 1 } });
  // The week's counts keep every flip.
  assert.equal(row(w).fr + row(w).fb + row(w).fg, 4);
});

// Readings with no flip carry the stored flips as they are: the copy alone leaves the old ones out.
test('the copy counts a flip of 29 minutes before the row, not one of 31', async () => {
  const w = setup({ env: SUPA_ENV });
  await push(w, reading(0));
  w.advance(10e3);
  await push(w, reading(10, { '38-20': { owner: 'Blue', points_capture: 4 } }));
  w.advance(2 * 60e3);
  await push(w, reading(20, { '38-20': { owner: 'Blue', points_capture: 4 }, '38-10': { owner: 'Red' } }));
  // 31 minutes after Blue's flip and 29 after Red's, on the same map.
  w.advance(29 * 60e3);
  await push(w, reading(30, { '38-20': { owner: 'Blue', points_capture: 4 }, '38-10': { owner: 'Red' } }));
  let m = (await served(w)).taken;
  assert.deepEqual([m.maps, m.by], [{ 38: 1 }, { 38: { red: 1, blue: 0, green: 0 } }]);
  w.advance(2 * 60e3);
  await push(w, reading(40, { '38-20': { owner: 'Blue', points_capture: 4 }, '38-10': { owner: 'Red' } }));
  m = (await served(w)).taken;
  assert.deepEqual([m.maps, m.by, m.flips], [{}, {}, { red: 1, blue: 1, green: 0 }]);
});

// The game's API stands still for up to an hour, then answers with everything taken meanwhile at once.
test('a flip is dated by the game, not by when the reading came: one of 40 minutes ago is not in the last 30', async () => {
  const w = setup({ env: SUPA_ENV });
  await push(w, reading(0));
  w.advance(45 * 60e3);
  await push(w, reading(10, {
    '38-20': { owner: 'Blue', points_capture: 4, last_flipped: stamp(w.now - 40 * 60e3) },
    '38-10': { owner: 'Red', last_flipped: stamp(w.now - 10 * 60e3) }
  }));
  const m = (await served(w)).taken;
  assert.deepEqual([m.maps, m.by], [{ 38: 1 }, { 38: { red: 1, blue: 0, green: 0 } }]);
  assert.deepEqual([m.flips, m.points], [{ red: 1, blue: 1, green: 0 }, { red: 2, blue: 40, green: 0 }], 'the week counts both');
  assert.equal(row(w).t, '{"38":[[' + (w.now / 1000 - 600) + '],[],[]]}');
  // 21 minutes on, Red's flip of 10 minutes before that reading has left the window too.
  w.advance(21 * 60e3);
  await push(w, reading(20, {
    '38-20': { owner: 'Blue', points_capture: 4, last_flipped: stamp(w.now - 61 * 60e3) },
    '38-10': { owner: 'Red', last_flipped: stamp(w.now - 31 * 60e3) }
  }));
  assert.deepEqual((await served(w)).taken.maps, {});
});

test('a flip whose date is missing, unreadable or ahead of the clock is dated by the clock; a fraction of a second is dropped', async () => {
  const now = Date.parse('2026-09-30T12:00:10Z') / 1000;
  for (const [date, t] of [[null, now], [undefined, now], ['', now], ['yesterday', now], [1790769600, now], [{}, now],
    [stamp((now + 1) * 1000), now], ['2026-09-30T11:59:58.900Z', now - 12]]) {
    const w = setup({ env: SUPA_ENV });
    await push(w, reading(0));
    w.advance(10e3);
    await push(w, reading(10, { '38-20': { owner: 'Blue', points_capture: 4, last_flipped: date } }));
    assert.equal(row(w).t, '{"38":[[],[' + t + '],[]]}', String(date));
  }
});

test('a version is served the same whatever the clock: the window ends at the row, not at now', async () => {
  const w = setup({ env: SUPA_ENV });
  await push(w, reading(0));
  w.advance(10e3);
  await push(w, reading(10, { '38-20': { owner: 'Blue', points_capture: 4 } }));
  w.advance(25 * 60e3);
  await push(w, reading(20, { '38-20': { owner: 'Blue', points_capture: 4 } }));
  const before = (await served(w)).taken;
  assert.deepEqual(before.maps, { 38: 1 });
  // Past 30 minutes since the flip by the clock, not by the row: the copy still says the same.
  w.advance(9 * 60e3);
  assert.deepEqual((await served(w)).taken, before);
});

test('what counts: only objectives a capture pays for, each at most a top-tier keep, and a flip to no team is none', async () => {
  const w = setup({ env: SUPA_ENV });
  const all = RECORDED.maps.flatMap((m) => m.objectives);
  const spawn = all.find((o) => o.type === 'Spawn');
  const ruins = all.find((o) => o.type === 'Ruins');
  const merc = all.find((o) => o.type === 'Mercenary');
  assert.ok(spawn && ruins && merc);
  await push(w, reading(0, { '38-10': { points_capture: 100000 } }));
  w.advance(10e3);
  await push(w, reading(10, {
    '38-10': { owner: 'Blue', points_capture: 2 },
    '38-20': { owner: 'Neutral' },
    [spawn.id]: { owner: spawn.owner === 'Red' ? 'Blue' : 'Red' },
    [ruins.id]: { owner: ruins.owner === 'Red' ? 'Blue' : 'Red' },
    [merc.id]: { owner: merc.owner === 'Red' ? 'Blue' : 'Red', points_capture: 10 }
  }));
  assert.deepEqual(row(w), { r: 0, b: 500, g: 0, fr: 0, fb: 1, fg: 0, t: '{"38":[[],[' + Math.floor(w.now / 1000) + '],[]]}' });
});

test('a row without owners, from before the column or after the undo, starts the count over', async () => {
  const w = setup({ env: SUPA_ENV });
  await push(w, reading(0));
  w.advance(10e3);
  await push(w, reading(10, { '38-20': { owner: 'Blue', points_capture: 4 } }));
  assert.equal(row(w).b, 40);
  w.sql.exec("UPDATE latest SET owners = NULL WHERE id = '1-1'");
  w.advance(10e3);
  // The tower back to Red: a first reading counts nothing, and keeps nothing carried.
  await push(w, reading(20));
  assert.deepEqual(row(w), { r: 0, b: 0, g: 0, fr: 0, fb: 0, fg: 0, t: '{}' });
  assert.ok(w.sql.prepare("SELECT owners FROM latest WHERE id = '1-1'").get().owners.includes('["38-20",0,40,'));
  w.advance(10e3);
  await push(w, reading(30, { '38-20': { owner: 'Green', points_capture: 4 } }));
  assert.deepEqual([row(w).g, row(w).fg, row(w).b], [40, 1, 0]);
});

// What a stolen reader secret could list in a body: the bounds of objectivesOf.
test('an objective counts once, only on its own map, and a body counts at most 120', async () => {
  const w = setup({ env: SUPA_ENV });
  const fake = (owner) => ({ id: 5000, type: 'Center', objectives: Array.from({ length: 200 }, (_, i) => ({ id: '5000-' + i, type: 'Camp', owner, points_capture: 25 })) });
  const r0 = reading(0);
  r0.live.maps.push(fake('Red'));
  await push(w, r0);
  w.advance(10e3);
  const r1 = reading(10, { '38-20': { owner: 'Blue', points_capture: 4 } });
  const center = r1.live.maps[0].objectives;
  // The same id fifty times more, and another map's camp, both turned over.
  for (let i = 0; i < 50; i++) center.push({ ...objective(r1.live, '38-20') });
  center.unshift({ ...objective(r1.live, '1099-116'), owner: 'Green' });
  r1.live.maps.push(fake('Blue'));
  await push(w, r1);
  const fake_flips = 120 - COUNTED.length;
  assert.deepEqual([row(w).fb, row(w).b, row(w).fg], [1 + fake_flips, 40 + 25 * fake_flips, 0]);
  assert.equal(JSON.parse(w.sql.prepare("SELECT owners FROM latest WHERE id = '1-1'").get().owners).length, 120, 'what the next message parses');
});

test('a map keeps its newest 300 flips, whatever their team', async () => {
  const w = setup({ env: SUPA_ENV });
  await push(w, reading(0));
  const t = Math.floor(w.now / 1000);
  // Green's oldest, Red's newest before the flip: the one dropped is Green's, though it is the last list.
  const green = Array.from({ length: 150 }, (_, i) => t - 300 + i);
  const red = Array.from({ length: 150 }, (_, i) => t - 150 + i);
  w.sql.exec("UPDATE latest SET flip_times = '" + JSON.stringify({ 38: [red, [], green] }) + "' WHERE id = '1-1'");
  w.advance(10e3);
  await push(w, reading(10, { '38-20': { owner: 'Blue', points_capture: 4 } }));
  assert.deepEqual(JSON.parse(row(w).t)['38'], [red, [t + 10], green.slice(1)]);
  assert.deepEqual((await served(w)).taken.maps, { 38: 300 });
});

// Every map a body can hold (MAX_MAPS) at its newest 300 flips, with the longest map id the
// body can bring, read back whole: under the 32 KiB past which the stored flips start over.
test('the longest flips the Worker writes are read back, not started over', async () => {
  const w = setup({ env: SUPA_ENV });
  await push(w, reading(0));
  w.advance(10e3);
  await push(w, reading(10, { '38-20': { owner: 'Blue', points_capture: 4 } }));
  const t = Math.floor(w.now / 1000);
  const lists = [Array(100).fill(t), Array(100).fill(t), Array(100).fill(t)];
  const text = JSON.stringify(Object.fromEntries(Array.from({ length: 8 }, (_, i) => [String(-9007199254740991 + i), lists])));
  assert.ok(text.length < 32 * 1024, String(text.length));
  w.sql.prepare("UPDATE latest SET flip_times = ?1 WHERE id = '1-1'").run(text);
  const m = (await served(w)).taken;
  assert.equal(Object.keys(m.maps).length, 8);
  assert.ok(Object.values(m.maps).every((n) => n === 300));
});

test('stored flips or owners not as written, or too long, start over and never stop the write', async () => {
  // Recent flips, past the bytes the Worker reads: dropped whole, not cut to the newest.
  const big = JSON.stringify({ 38: [Array(3300).fill(Date.parse('2026-09-30T12:00:00Z') / 1000 - 100), [], []] });
  assert.ok(big.length > 32 * 1024);
  for (const [times, owners] of [['{"38":[1,', null], [big, null], ['null', null], [null, '{"x":'], [null, '[["38-20","x",5]]']]) {
    const w = setup({ env: SUPA_ENV });
    await push(w, reading(0));
    w.sql.prepare("UPDATE latest SET flip_times = ?1, owners = COALESCE(?2, owners) WHERE id = '1-1'").run(times, owners);
    w.advance(10e3);
    const { r } = await quiet(() => push(w, reading(10, { '38-20': { owner: 'Blue', points_capture: 4 } })));
    assert.equal(r, 200);
    assert.equal(w.sql.prepare("SELECT score FROM latest WHERE id = '1-1'").get().score, 6010, 'written: ' + (times || owners));
    const now = Math.floor(w.now / 1000);
    if (owners) assert.deepEqual([row(w).fb, row(w).t], [0, '{}'], 'owners not as written count nothing: ' + owners);
    else assert.deepEqual([row(w).fb, row(w).t], [1, '{"38":[[],[' + now + '],[]]}'], 'the flips start over: ' + times.slice(0, 20));
  }
});

// takenNext skips the comparison when no owner changed: the same result as comparing.
test('a reading with no flip keeps the counts and flips as they were, and the copy still windows them', async () => {
  const w = setup({ env: SUPA_ENV });
  await push(w, reading(0));
  w.advance(10e3);
  await push(w, reading(10, { '38-20': { owner: 'Blue', points_capture: 4 } }));
  const flipped = row(w);
  const seen = (await served(w)).taken;
  w.advance(10e3);
  // No owner changed, one value did: the stored owners move, the counts do not.
  await push(w, reading(20, { '38-20': { owner: 'Blue', points_capture: 12 } }));
  assert.deepEqual(row(w), flipped);
  assert.deepEqual((await served(w)).taken, seen);
  // Past the window with no flip: the copy leaves the old flip out, though the row still holds it.
  w.advance(7200e3);
  await push(w, reading(30, { '38-20': { owner: 'Blue', points_capture: 12 } }));
  assert.equal(row(w).t, flipped.t);
  assert.deepEqual((await served(w)).taken.maps, {});
  // The next flip after it prunes the stored list, and counts against the upgraded value.
  w.advance(10e3);
  await push(w, reading(40, { '38-20': { owner: 'Red', points_capture: 4 } }));
  assert.equal(row(w).t, '{"38":[[' + Math.floor(w.now / 1000) + '],[],[]]}');
  assert.deepEqual([row(w).r, row(w).fr, row(w).b], [12, 1, 40]);
});

test('stored flips not as written, carried by a reading with no flip, do not break the copy', async () => {
  const w = setup({ env: SUPA_ENV });
  await push(w, reading(0));
  w.advance(10e3);
  await push(w, reading(10, { '38-20': { owner: 'Blue', points_capture: 4 } }));
  w.sql.exec("UPDATE latest SET flip_times = '{\"38\":[1,' WHERE id = '1-1'");
  w.advance(10e3);
  await push(w, reading(20, { '38-20': { owner: 'Blue', points_capture: 4 } }));
  const r = await w.get('/api/latest');
  assert.equal(r.status, 200);
  assert.deepEqual(JSON.parse(r.body).matches.find((m) => m.id === '1-1').taken.maps, {});
});

// taken_types: what the site's window by objective is made of, served once it adds up to the flips.
const trial = async (w) => JSON.parse((await w.get('/api/captures-trial')).body).matches.find((m) => m.id === '1-1');
const zeros = (n) => Array(n).fill(0);
const ofType = (type) => COUNTED.find((o) => o.type === type && o.owner !== 'Blue' && o.id !== '38-10').id;
// The clock just past the recorded body's own dates, which these read.
function setupLater() {
  const w = setup({ env: SUPA_ENV });
  w.advance(Date.parse('2026-10-02T16:00:00Z') - w.now);
  return w;
}

test('each flip is counted under its type, adding up to the flips; a new week starts the types over', async () => {
  const w = setupLater();
  await push(w, reading(0));
  assert.deepEqual((await trial(w)).n, zeros(12));
  w.advance(10e3);
  const blue = Object.fromEntries(['Camp', 'Tower', 'Keep', 'Castle'].map((t) => [ofType(t), { owner: 'Blue' }]));
  await push(w, reading(10, { ...blue, '38-10': { owner: 'Red' } }));
  let t = await trial(w);
  // Red, blue, green of the camps, the towers, the keeps and the castle.
  assert.deepEqual(t.n, [1, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0]);
  assert.equal(t.n.reduce((a, b) => a + b), t.flips.reduce((a, b) => a + b));
  assert.deepEqual([t.e, t.p], [zeros(12), zeros(3)], 'seen as they happened: nothing to estimate');
  const next = NA_WEEK + 7 * 86400e3;
  w.advance(next + 5 * 60e3 - w.now);
  await push(w, reading(-990, {}, next));
  t = await trial(w);
  assert.deepEqual([t.n, t.flips], [zeros(12), zeros(3)]);
});

test('past 5 minutes with no body the flips not seen are estimated, apart from the count, which stays as it was', async () => {
  for (const [min, estimated] of [[5.4, false], [40, true], [181, false]]) {
    const w = setupLater();
    await push(w, reading(0));
    w.advance(min * 60e3);
    // Red's tower to Blue; Green's camp lost and taken back, which the owners alone do not show.
    await push(w, reading(10, { '38-20': { owner: 'Blue', points_capture: 4 }, '38-10': { last_flipped: stamp(w.now - 60e3) } }));
    const t = await trial(w);
    assert.deepEqual([t.n, t.flips, t.points], [[0, 0, 0, 0, 1, 0, 0, 0, 0, 0, 0, 0], [0, 1, 0], [0, 40, 0]], min + ' min');
    assert.equal(t.e[2] >= 100 && t.e[0] + t.e[1] >= 100, estimated, min + ' min');
    assert.equal(t.p.some((x) => x !== 0), estimated, min + ' min');
    const { taken } = await served(w);
    const whole = (hundredths) => Math.round(hundredths / 100);
    assert.deepEqual(taken.types, typed(t.n.map((n, i) => n + whole(t.e[i]))), min + ' min: the types served');
    assert.deepEqual(Object.values(taken.points), t.points.map((n, i) => n + whole(t.p[i])), min + ' min: the points served');
    assert.deepEqual([Object.values(taken.flips), taken.maps], [[0, 1, 0], { 38: 1 }], min + ' min: the flips as counted');
  }
});

test('each take is of the tier the objective was at before it, a value that is no tier of its type being T0', async () => {
  const values = { Camp: [2, 10, 15, 25], Tower: [25, 125, 200, 250], Keep: [100, 200, 400, 500], Castle: [200, 250, 300, 400] };
  for (const [i, [type, paid]] of Object.entries(values).entries()) {
    const id = ofType(type);
    const w = setupLater();
    // 125 is a tower's T1, and no tier of the other types; 40 is none's.
    const all = [...paid, 40, ...(type === 'Tower' ? [] : [125])];
    for (const [k, points] of all.entries()) {
      await push(w, reading(k * 20, { [id]: { owner: k % 2 ? 'Blue' : 'Red', points_capture: points } }));
      w.advance(10e3);
      // Just taken it shows its lowest value, which is not what this take counts as.
      await push(w, reading(k * 20 + 10, { [id]: { owner: k % 2 ? 'Red' : 'Blue', points_capture: paid[0] } }));
      w.advance(10e3);
    }
    const { taken } = await served(w);
    const odd = all.length - 4;
    const sum = ['red', 'blue', 'green'].reduce((out, c) => taken.tiers[type.toLowerCase()][c].map((n, t) => n + out[t]), zeros(4));
    assert.deepEqual(sum, [1 + odd, 1, 1, 1], type);
    assert.deepEqual(taken.tiers[type.toLowerCase()].blue.slice(1), [0, 1, 0], type + ': T2 was Red\'s, taken by Blue');
    assert.equal(Object.values(taken.types)[i].blue, taken.tiers[type.toLowerCase()].blue.reduce((a, b) => a + b));
  }
});

test('the four tiers add up to each number of the types, whole, after any run of stalls and plain flips', async () => {
  const w = setupLater();
  const rnd = prng(2212);
  await push(w, reading(0));
  let over = 0;
  for (let i = 1; i <= 40; i++) {
    const min = rnd() < 0.7 ? 6 + rnd.int(40) : 1;
    w.advance(min * 60e3);
    await push(w, reading(i * 10, Object.fromEntries(COUNTED.filter(() => rnd() < 0.3).map((o) => [o.id, { owner: ['Red', 'Blue', 'Green'][rnd.int(3)],
      points_capture: [2, 10, 125, 200, 250, 400][rnd.int(6)], last_flipped: stamp(w.now - rnd.int(min * 60) * 1e3) }]))));
    const { types, tiers } = (await served(w)).taken;
    for (const [type, by] of Object.entries(types)) {
      for (const [team, n] of Object.entries(by)) {
        const four = tiers[type][team];
        assert.ok(four.length === 4 && four.every((x) => Number.isInteger(x) && x >= 0), type + ' ' + team + ' ' + four);
        assert.equal(four.reduce((a, b) => a + b), n, type + ' ' + team);
        if (four[1] + four[2] + four[3] > 0) over++;
      }
    }
  }
  assert.ok(over > 100, 'control: tiers over T0 among them');
});

// The week the Worker that sorts by tier came in, or came back after another ran.
test('tiers short of the types are left out alone, and a new week starts them over', async () => {
  const w = setupLater();
  await push(w, reading(0));
  w.advance(40 * 60e3);
  await push(w, reading(10, { '38-20': { owner: 'Blue', points_capture: 25 } }));
  const set = (q) => w.sql.prepare("UPDATE latest SET taken_types = json_set(taken_types, '$.q', json(?1))").run(JSON.stringify(q));
  const { tiers, ...rest } = (await served(w)).taken;
  assert.equal(tiers.tower.blue.reduce((a, b) => a + b), rest.types.tower.blue, 'control: served');
  const q = JSON.parse(w.sql.prepare('SELECT taken_types t FROM latest').get().t).q;
  const another = [...q];
  another[4 * 4] -= 100;
  another[5 * 4] += 100;
  const keep = [...q];
  keep[4 * 4] -= 100;
  keep[7 * 4] += 100;
  for (const [what, list] of Object.entries({ 'none by tier': zeros(48), 'another team': another, 'another type': keep, 'too long': [...q, 0], 'not numbers': q.map(String) })) {
    set(list);
    w.advance(11e3);
    assert.equal(JSON.stringify((await served(w)).taken), JSON.stringify(rest), what);
  }
  // As a version from before it writes the text.
  w.sql.exec("UPDATE latest SET taken_types = json_remove(taken_types, '$.q')");
  w.advance(11e3);
  assert.equal(JSON.stringify((await served(w)).taken), JSON.stringify(rest), 'no tiers in the text');
  await push(w, reading(20, { '38-20': { owner: 'Red', points_capture: 25 } }));
  const after = (await served(w)).taken;
  assert.ok(after.types && !('tiers' in after), 'the rest of that week');

  const next = NA_WEEK + 7 * 86400e3;
  w.advance(next + 5 * 60e3 - w.now);
  await push(w, reading(-990, { '38-20': { owner: 'Red', points_capture: 250 } }, next));
  w.advance(10e3);
  await push(w, reading(-980, { '38-20': { owner: 'Blue', points_capture: 25 } }, next));
  assert.deepEqual((await served(w)).taken.tiers, typed(tiersOf({ 4: [0, 0, 0, 1] })));
});

test('types that are not every flip counted, or not as written, leave the copy with the points counted and nothing else', async () => {
  const w = setupLater();
  await push(w, reading(0));
  w.advance(40 * 60e3);
  await push(w, reading(10, { '38-20': { owner: 'Blue', points_capture: 4 }, '38-10': { owner: 'Red' } }));
  const { taken } = await served(w);
  assert.ok(taken.types && taken.points.blue > 40, 'control: the types and the estimate served');
  const plain = { points: { red: 2, blue: 40, green: 0 }, flips: { red: 1, blue: 1, green: 0 }, maps: { 38: 2 }, by: { 38: { red: 1, blue: 1, green: 0 } } };
  const { t: whole } = w.sql.prepare("SELECT taken_types t FROM latest WHERE id = '1-1'").get();
  const edited = (change) => JSON.stringify(Object.assign(JSON.parse(whole), change));
  const texts = {
    'no text': null, 'not JSON': '{"n":', 'not an object': '7',
    'a week that began before the types': edited({ n: [0, 0, 0, 0, 1, 0, 0, 0, 0, 0, 0, 0] }),
    'the same total, another team': edited({ n: [0, 1, 0, 0, 1, 0, 0, 0, 0, 0, 0, 0] }),
    'more than the flips': edited({ n: [1, 0, 0, 0, 1, 0, 0, 0, 0, 0, 0, 1] }),
    'a list too short': edited({ e: [0] }), 'a count that is not a number': edited({ p: [0, '9', 0] }),
    'another week': edited({ s: NA_WEEK - 7 * 86400e3 }),
  };
  for (const [what, text] of Object.entries(texts)) {
    w.sql.prepare("UPDATE latest SET taken_types = ?1 WHERE id = '1-1'").run(text);
    w.advance(11e3);
    const got = (await served(w)).taken;
    assert.equal(JSON.stringify(got), JSON.stringify(plain), what);
  }
});

test('the trial: a stretch seen whole is compared once with the estimate made from its ends, one with a stall is dropped', async () => {
  const w = setupLater();
  await push(w, reading(0));
  let rise = 0;
  const step = (edits) => { w.advance(4 * 60e3); return push(w, reading(rise += 10, edits)); };
  // The first reading starts the week, the next one the stretch.
  await step({});
  assert.equal((await trial(w)).hiding.min, 10);
  const camp = (owner) => ({ '38-10': { owner } });
  await step(camp('Red'));
  assert.equal((await trial(w)).trial[0][0], 0, 'not before its 10 minutes');
  await step(camp('Red'));
  await step(camp('Blue'));
  let t = await trial(w);
  const [n, real, guess, off, plain, offPlain] = t.trial[0];
  assert.deepEqual([n, real, plain, offPlain], [1, 200, 100, 100], 'two takes, one seen from the ends');
  assert.ok(guess > 100 && off > 0, String([guess, off]));
  assert.deepEqual(t.trial[0].slice(6, 21), zeros(15), 'no tower, keep or castle');
  // Green's camp of 2 to Red, then of 2 to Blue: the ends alone give Blue 2 and Red none.
  assert.deepEqual([21, 24, 25].map((i) => t.trial[0][i]), [400, 200, 200], 'the points');
  assert.equal(t.hiding.min, 20, 'the next stretch begins');
  w.advance(6 * 60e3);
  await push(w, reading(rise += 10, camp('Blue')));
  t = await trial(w);
  assert.deepEqual([t.trial[1][0], t.hiding.min, t.hiding.since], [0, 30, w.now / 1000]);
  // The sums outlive a part of the text that is not as written, and the week.
  w.sql.exec("UPDATE latest SET taken_types = json_set(taken_types, '$.n', 'x', '$.t', 5) WHERE id = '1-1'");
  await step(camp('Blue'));
  assert.deepEqual([(await trial(w)).n, (await trial(w)).trial[0][0]], [zeros(12), 1]);
  const next = NA_WEEK + 7 * 86400e3;
  w.advance(next + 5 * 60e3 - w.now);
  await push(w, reading(-990, {}, next));
  assert.equal((await trial(w)).trial[0][0], 1);
});

test('the first body after the column came: the row has no dates and no types, and a stall before it estimates nothing', async () => {
  const w = setupLater();
  await push(w, reading(0));
  const { owners } = w.sql.prepare("SELECT owners FROM latest WHERE id = '1-1'").get();
  w.sql.prepare("UPDATE latest SET owners = ?1, taken_types = NULL WHERE id = '1-1'").run(JSON.stringify(JSON.parse(owners).map((o) => o.slice(0, 3))));
  w.advance(40 * 60e3);
  await push(w, reading(10, { '38-20': { owner: 'Blue', points_capture: 4 } }));
  const t = await trial(w);
  assert.deepEqual([t.n, t.e, t.p, t.flips], [[0, 0, 0, 0, 1, 0, 0, 0, 0, 0, 0, 0], zeros(12), zeros(3), [0, 1, 0]]);
});

// A rollback of the Worker: the version before the column moves the row and leaves the text as it was.
test('a text left behind by an older version of the Worker: its trial stretch is dropped, and one of another week starts over', async () => {
  const text = (w) => w.sql.prepare("SELECT taken_types t FROM latest WHERE id = '1-1'").get().t;
  const leave = (w, t) => w.sql.prepare("UPDATE latest SET taken_types = ?1 WHERE id = '1-1'").run(t);
  const begun = async () => {
    const w = setupLater();
    await push(w, reading(0));
    w.advance(60e3);
    await push(w, reading(10, { '38-10': { owner: 'Red' } }));
    return { w, old: text(w) };
  };
  const dropped = async (w, what) => {
    const t = await trial(w);
    assert.deepEqual([t.trial.map((l) => l[0]), t.hiding.since], [zeros(4), w.now / 1000], what);
  };

  // It missed a flip, and the stretch is due.
  let { w, old } = await begun();
  w.advance(5 * 60e3);
  await push(w, reading(20, { '38-10': { owner: 'Blue' } }));
  leave(w, old);
  w.advance(5 * 60e3);
  await push(w, reading(30, { '38-10': { owner: 'Blue' } }));
  await dropped(w, 'a flip missed');

  // It missed none, for hours.
  ({ w, old } = await begun());
  w.advance(4 * 3600e3);
  await push(w, reading(20, { '38-10': { owner: 'Red' } }));
  leave(w, old);
  w.advance(60e3);
  await push(w, reading(30, { '38-10': { owner: 'Red' } }));
  await dropped(w, 'long past its end');

  // It turned the week.
  ({ w, old } = await begun());
  const next = NA_WEEK + 7 * 86400e3;
  w.advance(next + 5 * 60e3 - w.now);
  await push(w, reading(-990, {}, next));
  leave(w, old);
  w.advance(60e3);
  await push(w, reading(-980, { '38-20': { owner: 'Blue' } }, next));
  assert.deepEqual((await trial(w)).n, [0, 0, 0, 0, 1, 0, 0, 0, 0, 0, 0, 0]);
});
