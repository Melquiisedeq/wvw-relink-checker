// Where the map page draws each objective (objectiveAt, js/maps.js) against the catalogue
// (js/wvw-static.js): inside its own sector, and clear of every other marker.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { loadPage, matches } from './harness.mjs';

const page = loadPage(0);
const { objectives, sectors } = page.run('WVW_STATIC');
const skip = page.run('MAP_SKIP_TYPES');
const size = page.run('OBJ_SIZE');
page.ctx.__objectiveAt = (o) => page.run(`objectiveAt(${JSON.stringify(o)})`);
const drawn = objectives.filter((o) => !skip.has(o.type)).map((o) => ({ o, at: page.ctx.__objectiveAt(o) }));

function inside([x, y], poly) {
  let in_ = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, yi] = poly[i], [xj, yj] = poly[j];
    if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) in_ = !in_;
  }
  return in_;
}

test('every drawn objective sits inside its own sector (js/maps.js)', () => {
  const out = [];
  for (const { o, at } of drawn) {
    if (!o.sector_id) continue;
    const sec = (sectors[o.map_id] || []).find((s) => s.id === o.sector_id);
    if (!sec || !at || !inside(at, sec.bounds)) out.push(`${o.id} ${o.name} at ${at}`);
  }
  assert.deepEqual(out, [], `outside their own sector: ${out.join('; ')}`);
});

test('no two markers of a map overlap: the radii sum to less than the distance (OBJ_SIZE, js/maps.js)', () => {
  const bad = [];
  for (let i = 0; i < drawn.length; i++) {
    for (let j = i + 1; j < drawn.length; j++) {
      const a = drawn[i], b = drawn[j];
      if (a.o.map_id !== b.o.map_id) continue;
      const d = Math.hypot(a.at[0] - b.at[0], a.at[1] - b.at[1]);
      const r = (size[a.o.type] || 14) + (size[b.o.type] || 14);
      if (r >= d) bad.push(`${a.o.id} ${a.o.name} / ${b.o.id} ${b.o.name}: radii ${r}, distance ${d.toFixed(1)}`);
    }
  }
  assert.deepEqual(bad, [], `markers overlap: ${bad.join('; ')}`);
});

// The waypoint inside each spawn's sector, its id and place (/v2/continents/2/floors/3/regions/7/maps/<map>). The game
// says whose a spawn is (the recorded matches) and its sector (the catalogue), never where it stands.
const SPAWN_POINT = {
  '38-124': [1019, 10562.3, 13020.3], '38-130': [1018, 11889.6, 15719.6], '38-131': [1020, 9081.58, 15652.5],
  '95-103': [1246, 7810.08, 14728.8], '95-111': [1244, 6918.62, 12519], '95-112': [1242, 5982.5, 14787.3],
  '96-103': [1240, 14978.1, 14088.8], '96-111': [1238, 14086.6, 11879], '96-112': [1236, 13150.5, 14147.3],
  '1099-107': [2187, 12111.4, 11893.5], '1099-108': [2247, 9518.5, 11814.3], '1099-117': [2276, 10757.3, 9181.29],
};
test('each spawn waypoint sits on the game\'s own spot, in its team\'s spawn sector, clear of every marker (SPAWN_AT, js/maps.js)', () => {
  const spawns = page.run('SPAWN_AT');
  const r = page.run('SPAWN_REACH');
  const maps = matches.flatMap((m) => m.maps);
  for (const id of [38, 95, 96, 1099]) {
    const owners = maps.find((m) => m.id === id).objectives.filter((o) => o.type === 'Spawn');
    assert.equal(spawns[id].length, 3, `map ${id}`);
    for (const { id: spawn, owner } of owners) {
      const [, x, y, point] = spawns[id].find(([team]) => team === owner.toLowerCase());
      const [want, ...spot] = SPAWN_POINT[spawn];
      assert.equal(point, want, `${owner}'s point on map ${id}`);
      assert.ok(Math.hypot(x - spot[0], y - spot[1]) < 0.1, `${owner}'s on map ${id} off its spot`);
      const { sector_id } = objectives.find((o) => o.id === spawn);
      assert.ok(inside([x, y], sectors[id].find((s) => s.id === sector_id).bounds), `${owner}'s on map ${id} outside its sector`);
      const hit = drawn.filter(({ o, at }) => o.map_id === id && Math.hypot(at[0] - x, at[1] - y) <= r + size[o.type]);
      assert.equal(hit.map(({ o }) => o.id).join(), '', `under ${owner}'s spawn on map ${id}`);
    }
  }
});

const SEARED_MAPS = [1651, 1652, 1654];
page.ctx.btoa = btoa;

test('every Seared waypoint carries the chat link of its own point of interest id (WAYPOINT_AT, js/maps.js)', () => {
  const at = page.run('WAYPOINT_AT');
  const bad = [];
  for (const key of Object.keys(at).filter((k) => SEARED_MAPS.includes(Number(k.split('-')[0])))) {
    const id = at[key][2];
    const want = `[&${Buffer.from([4, id & 255, (id >> 8) & 255, (id >> 16) & 255, (id >> 24) & 255]).toString('base64')}]`;
    const got = page.run(`waypointChat(${id})`);
    if (got !== want) bad.push(`${key}: ${got} for ${id}, wanted ${want}`);
  }
  assert.deepEqual(bad, []);
  assert.equal(page.run('WAYPOINT_AT["1652-37"][2]'), 4182);
  assert.equal(page.run('waypointChat(WAYPOINT_AT["1652-37"][2])'), '[&BFYQAAA=]');
});

test('the Seared picture sits the same way round its map on all three (MAP_IMAGE, js/maps.js)', () => {
  const img = page.run('MAP_IMAGE');
  const at = page.run('WAYPOINT_AT');
  const margins = SEARED_MAPS.map((id) => {
    const r = img[id];
    const pts = (sectors[id] || []).flatMap((s) => s.bounds);
    for (const [k, v] of Object.entries(at)) if (k.startsWith(`${id}-`)) pts.push([v[0], v[1]]);
    assert.ok(pts.length > 0, `map ${id} has points`);
    const xs = pts.map((p) => p[0]), ys = pts.map((p) => p[1]);
    return [Math.min(...xs) - r.x, r.x + r.w - Math.max(...xs), Math.min(...ys) - r.y, r.y + r.h - Math.max(...ys)];
  });
  for (const m of margins) assert.ok(m.every((v) => v >= 0), `the picture covers its map: ${m}`);
  for (let i = 1; i < margins.length; i++) {
    margins[i].forEach((v, k) => assert.ok(Math.abs(v - margins[0][k]) < 1, `map ${SEARED_MAPS[i]} side ${k}: ${v} against ${margins[0][k]}`));
  }
});

// Pixel size from a WebP header: https://developers.google.com/speed/webp/docs/riff_container
function webpSize(file) {
  const b = fs.readFileSync(new URL(`../../../site/${file}`, import.meta.url));
  assert.equal(b.toString('latin1', 0, 4), 'RIFF', `${file} is RIFF`);
  assert.equal(b.toString('latin1', 8, 12), 'WEBP', `${file} is WebP`);
  const kind = b.toString('latin1', 12, 16);
  if (kind === 'VP8X') return [b.readUIntLE(24, 3) + 1, b.readUIntLE(27, 3) + 1];
  if (kind === 'VP8L') { const v = b.readUInt32LE(21); return [(v & 0x3fff) + 1, ((v >> 14) & 0x3fff) + 1]; }
  assert.equal(kind, 'VP8 ', `${file} chunk ${kind}`);
  return [b.readUInt16LE(26) & 0x3fff, b.readUInt16LE(28) & 0x3fff];
}

test('each map picture has a lite file of its own, and the sizes agree with MAP_IMAGE (js/maps.js)', () => {
  const img = page.run('MAP_IMAGE');
  const liteWidth = page.run('LITE_WIDTH');
  for (const [id, r] of Object.entries(img)) {
    assert.notEqual(r.lite, r.src, `map ${id}: lite is not src`);
    // The Seared render is one pixel to the unit; the others are scaled, so only their proportion is held.
    const [sw, sh] = webpSize(r.src);
    if (r.src.includes('seared')) assert.deepEqual([sw, sh], [r.w, r.h], `${r.src} (map ${id}) against MAP_IMAGE w and h`);
    else assert.ok(Math.abs(sh - (sw * r.h) / r.w) <= 1, `${r.src} (map ${id}) keeps the proportion of MAP_IMAGE: ${sw}x${sh}`);
    const [lw, lh] = webpSize(r.lite);
    assert.equal(lw, liteWidth, `${r.lite} width`);
    assert.ok(Math.abs(lh - (liteWidth * r.h) / r.w) <= 1, `${r.lite} keeps the proportion of ${r.src}: ${lw}x${lh}`);
  }
});
