// Where the board's pick lands and what its note says (js/maps.js countFocusByMap, focusMoveTarget, focusNoteParts),
// and where Tab to a marker takes the zoomed view (focusViewTarget), run in Node over the e2e recording. What the
// popover shows of them (the tab that opens, the note's button, the darkening, the view on Tab) is
// tests/e2e/map-focus.spec.mjs and map-keys.spec.mjs.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';
import { fresh, clone, openMatch } from './harness.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', '..');
const recording = JSON.parse(zlib.gunzipSync(fs.readFileSync(path.join(root, 'tests/e2e/data/recordings.json.gz'))));
const objectives = JSON.parse(recording.entries['https://api.guildwars2.com/v2/wvw/objectives?ids=all'][2]);

// The four maps in the order of the popover's tabs.
const AVAILABLE = ['Center', 'RedHome', 'BlueHome', 'GreenHome'];
const plain = (x) => JSON.parse(JSON.stringify(x));

// countFocusByMap as the popover calls it: the open match, its maps by type, the objectives' catalogue by id.
function counts(p, spec, match = openMatch, available = AVAILABLE) {
  const byType = new Map(match.maps.map((m) => [m.type, m]));
  const catalogue = new Map(objectives.map((o) => [o.id, o]));
  return Object.fromEntries(p.call('countFocusByMap', spec, available, match, byType, catalogue));
}
// The same count, by hand from the catalogue: the objectives of each map, Spawn left out, by owner and type.
function tally(match, spec) {
  return Object.fromEntries(AVAILABLE.map((type) => {
    const m = match.maps.find((x) => x.type === type);
    const owner = new Map(m.objectives.map((o) => [o.id, String(o.owner || 'neutral').toLowerCase()]));
    return [type, objectives.filter((o) => o.map_id === m.id && o.type !== 'Spawn'
      && (!spec.color || (owner.get(o.id) || 'neutral') === spec.color) && (!spec.type || o.type === spec.type)).length];
  }));
}

test('countFocusByMap: each map\'s objectives the pick lights, by owner and type, Spawn never', () => {
  const p = fresh();
  const specs = [{ color: 'red' }, { color: 'blue' }, { color: 'green' }, { type: 'Camp' }, { type: 'Tower' }, { type: 'Keep' },
    { type: 'Castle' }, { color: 'red', type: 'Tower' }, { color: 'green', type: 'Keep' }, { color: 'blue', type: 'Castle' }];
  for (const spec of specs) assert.deepEqual(counts(p, spec), tally(openMatch, spec), JSON.stringify(spec));
  assert.ok(Object.values(counts(p, { color: 'red' })).some((n) => n > 0), 'red holds something in the recording');
  assert.equal(counts(p, { type: 'Spawn' }).Center, 0, 'spawns are not objectives on the board');
  const ids = openMatch.maps[1].objectives.slice(0, 3).map((o) => o.id);
  const byIds = counts(p, { ids });
  assert.equal(byIds[openMatch.maps[1].type], 3, 'a chip\'s ids light on their map');
  assert.equal(Object.values(byIds).reduce((a, b) => a + b), 3, 'and nowhere else');
});

test('countFocusByMap: an owner moved counts for the new side; a week over holds nothing, a type still counts', () => {
  const p = fresh();
  const m = clone(openMatch);
  const o = m.maps[0].objectives.find((x) => ['Camp', 'Tower', 'Keep'].includes(x.type) && x.owner !== 'Blue');
  const before = counts(p, { color: 'blue' }, m)[m.maps[0].type];
  o.owner = 'Blue';
  assert.equal(counts(p, { color: 'blue' }, m)[m.maps[0].type], before + 1);
  const over = clone(openMatch);
  over.end_time = new Date(p.clock.now - 1000).toISOString();
  for (const c of ['red', 'blue', 'green']) assert.deepEqual(Object.values(counts(p, { color: c }, over)), [0, 0, 0, 0], c);
  assert.deepEqual(counts(p, { type: 'Tower' }, over), tally(openMatch, { type: 'Tower' }));
});

test('countFocusByMap: a map missing from the newest body is read from the one the popover opened with', () => {
  const p = fresh();
  const newest = clone(openMatch);
  const gone = newest.maps.splice(2, 1)[0];
  const byType = new Map(openMatch.maps.map((m) => [m.type, m]));
  const catalogue = new Map(objectives.map((o) => [o.id, o]));
  const n = Object.fromEntries(p.call('countFocusByMap', { color: 'red' }, AVAILABLE, newest, byType, catalogue));
  assert.equal(n[gone.type], tally(openMatch, { color: 'red' })[gone.type]);
  const bare = Object.fromEntries(p.call('countFocusByMap', { color: 'red' }, AVAILABLE, newest, new Map(), catalogue));
  assert.equal(bare[gone.type], 0, 'nowhere to read it: none');
});

// The four rules, each over counts of [Center, RedHome, BlueHome, GreenHome] with the view on `current`.
const move = (p, n, current) => plain(p.call('focusMoveTarget', new Map(AVAILABLE.map((t, i) => [t, n[i]])), current, AVAILABLE));
const note = (p, n, also, current) => plain(p.call('focusNoteParts', new Map(AVAILABLE.map((t, i) => [t, n[i]])), also, current, AVAILABLE));

test('rule 1: the map in view holds some, the view stays and no note', () => {
  const p = fresh();
  assert.deepEqual(move(p, [2, 5, 0, 1], 'Center'), { moveTo: null, also: false });
  assert.deepEqual(move(p, [0, 0, 0, 1], 'GreenHome'), { moveTo: null, also: false });
  assert.equal(note(p, [2, 5, 0, 1], false, 'Center'), null);
});

test('rule 2: one other map holds some, the view goes there and no note', () => {
  const p = fresh();
  assert.deepEqual(move(p, [0, 0, 3, 0], 'Center'), { moveTo: 'BlueHome', also: false });
  assert.equal(note(p, [0, 0, 3, 0], false, 'BlueHome'), null);
});

test('rule 3: several hold some, the view goes to the most (a tie: tab order), the note names the rest', () => {
  const p = fresh();
  assert.deepEqual(move(p, [0, 2, 4, 1], 'Center'), { moveTo: 'BlueHome', also: true });
  assert.deepEqual(note(p, [0, 2, 4, 1], true, 'BlueHome'), [['RedHome', 2], ['GreenHome', 1]]);
  assert.deepEqual(move(p, [0, 3, 1, 3], 'Center'), { moveTo: 'RedHome', also: true }, 'a tie: the first tab');
  assert.deepEqual(move(p, [3, 0, 1, 3], 'RedHome'), { moveTo: 'Center', also: true }, 'a tie: the first tab, Center');
  // The note's button took the view to RedHome: the note names the others, never the map in view.
  assert.deepEqual(note(p, [0, 2, 4, 1], true, 'RedHome'), [['BlueHome', 4], ['GreenHome', 1]]);
  assert.equal(note(p, [0, 2, 0, 0], true, 'RedHome'), null, 'nothing left elsewhere: no note');
});

test('rule 4: no map holds any, the view stays and the note says so', () => {
  const p = fresh();
  assert.deepEqual(move(p, [0, 0, 0, 0], 'Center'), { moveTo: null, also: false });
  assert.deepEqual(note(p, [0, 0, 0, 0], false, 'Center'), ['None on any map right now']);
  assert.deepEqual(note(p, [0, 0, 0, 0], true, 'RedHome'), ['None on any map right now']);
});

// ---- Tab to a marker on the zoomed map (focusViewTarget) -------------------------------------------------------------
// A view of 400 by 200 at (1000, 1000) on a map 4000 wide: the edge zone is FOCUS_EDGE of the width (40) on every side,
// and a marker's box is drawn scaled by (400 / 4000) ** MARKER_FOLLOW around its point.
test('focusViewTarget: a marker whole inside the edge zone keeps the view; cut by it on any side, the view centres on it', () => {
  const p = fresh();
  assert.equal(p.run('FOCUS_EDGE'), 0.1);
  const view = { x: 1000, y: 1000, w: 400, h: 200 };
  const k = Math.pow(400 / 4000, p.run('MARKER_FOLLOW'));
  const box = { x: -10, y: -10, width: 20, height: 20 };
  const to = (x, y) => plain(p.call('focusViewTarget', { x, y }, box, view, 4000));
  const r = 10 * k;   // half the drawn box
  assert.equal(to(1200, 1100), null, 'in the middle');
  assert.equal(to(1040 + r, 1100), null, 'its left side on the zone\'s edge');
  assert.deepEqual(to(1040 + r - 0.01, 1100), { x: 1040 + r - 0.01 - 200, y: 1000 }, 'a hair past it, on the left');
  assert.equal(to(1360 - r, 1100), null, 'its right side on the zone\'s edge');
  assert.ok(to(1360 - r + 0.01, 1100), 'past it, on the right');
  // The zone is the width's tenth above and below too (40, not the height's 20).
  assert.equal(to(1200, 1040 + r), null, 'its top on the zone\'s edge');
  assert.deepEqual(to(1200, 1040 + r - 0.01), { x: 1000, y: 1040 + r - 0.01 - 100 }, 'past it, at the top');
  assert.ok(to(1200, 1030 + r), 'inside the height\'s tenth, outside the width\'s');
  assert.equal(to(1200, 1160 - r), null, 'its bottom on the zone\'s edge');
  assert.ok(to(1200, 1160 - r + 0.01), 'past it, at the bottom');
  assert.ok(to(900, 1100), 'out of sight');
  // Unzoomed the box is drawn whole size: the same point near the edge is cut.
  const full = { x: 0, y: 0, w: 4000, h: 2000 };
  assert.equal(plain(p.call('focusViewTarget', { x: 2000, y: 1000 }, box, full, 4000)), null);
  assert.ok(p.call('focusViewTarget', { x: 405, y: 1000 }, box, full, 4000), 'within 400 + 10 of the left');
  assert.equal(plain(p.call('focusViewTarget', { x: 410, y: 1000 }, box, full, 4000)), null);
});
