// The page's rules in js/maps.js, fed bodies from the e2e recording.
import test from 'node:test';
import assert from 'node:assert/strict';
import { matches, MIN, fresh, openMatch, clone, stubDom, stubEl, cornerPage, paintCorners } from './harness.mjs';
import { OLD_TICK, WAR_CAPTURE } from '../../e2e/support/gw2.mjs';

const SEC = 1000;

test('missedSpan: a suffix shared by both times is written once, different ones twice, none in 24 h (js/maps.js)', () => {
  // The clock face is the test's: the time is the number of minutes, written
  // the way each locale writes it, so the machine's locale decides nothing.
  const face = (kind) => {
    const page = fresh();
    page.run(`Intl.DateTimeFormat = class { format(d) {
      const m = Math.floor(d.getTime() / 60000) % 1440, h = Math.floor(m / 60), mm = String(m % 60).padStart(2, '0');
      const day = String(h).padStart(2, '0') + ':' + mm;
      if (${JSON.stringify(kind)} === '24') return day;
      if (${JSON.stringify(kind)} === 'fa') return day.replace(/[0-9]/g, (n) => String.fromCharCode(0x6F0 + Number(n)));
      return String(h % 12 || 12).padStart(2, '0') + ':' + mm + (h < 12 ? ' AM' : ' PM');
    } }`);
    return (a, b) => page.call('missedSpan', a, b);
  };
  const at = (h, m) => (h * 60 + m) * MIN;
  const span = face('12');
  assert.equal(span(at(17, 3), at(17, 33)), '05:03–05:33 PM', 'both PM');
  assert.equal(span(at(9, 3), at(9, 33)), '09:03–09:33 AM', 'both AM');
  assert.equal(span(at(11, 50), at(12, 10)), '11:50 AM–12:10 PM', 'AM to PM');
  assert.equal(span(at(23, 50), at(0, 10)), '11:50 PM–12:10 AM', 'PM to AM');
  assert.equal(face('24')(at(17, 3), at(17, 33)), '17:03–17:33', '24 h, no suffix');
  assert.equal(face('fa')(at(14, 3), at(15, 3)), '۱۴:۰۳–۱۵:۰۳', 'equal minutes in Persian digits are not a suffix');
});

test('hourText: one formatter is kept until the offset from UTC changes with the page open; no date is no hour (js/dom.js)', () => {
  const page = fresh();
  page.run(`var built = 0, zone = 0;
    Date.prototype.getTimezoneOffset = () => zone;
    Intl.DateTimeFormat = class { constructor() { built++; this.zone = zone; } format() { return 'zone ' + this.zone; } };`);
  const hours = () => [page.call('hourText', 0), page.call('hourText', 60000)];
  assert.deepEqual([...hours(), page.run('built')], ['zone 0', 'zone 0', 1]);
  page.run('zone = 60');
  assert.deepEqual([...hours(), page.run('built')], ['zone 60', 'zone 60', 2]);
  assert.equal(page.call('hourText', NaN), 'Invalid Date');
});

test('missedSpan: the start after "yesterday" keeps both suffixes, and within a day they merge (js/maps.js)', () => {
  const page = fresh();
  // The calendar is UTC and the clock face the test's, so the machine's zone and locale decide nothing.
  page.run(`Object.assign(Date.prototype, {
    getFullYear() { return this.getUTCFullYear(); }, getMonth() { return this.getUTCMonth(); }, getDate() { return this.getUTCDate(); } });
    Intl.DateTimeFormat = class { format(d) {
      const h = d.getUTCHours(), mm = String(d.getUTCMinutes()).padStart(2, '0');
      return String(h % 12 || 12).padStart(2, '0') + ':' + mm + (h < 12 ? ' AM' : ' PM');
    } }`);
  const span = (a, b) => page.call('missedSpan', Date.parse(a), Date.parse(b));
  assert.equal(span('2026-12-06T15:00:00Z', '2026-12-07T12:00:00Z'), '03:00 PM yesterday\u201312:00 PM');
  assert.equal(span('2026-12-06T11:00:00Z', '2026-12-06T14:00:00Z'), '11:00 AM\u201302:00 PM');
  assert.equal(span('2026-12-06T23:30:00Z', '2026-12-07T00:30:00Z'), '11:30 PM yesterday\u201312:30 AM');
  assert.equal(span('2026-12-06T15:00:00Z', '2026-12-06T17:30:00Z'), '03:00\u201305:30 PM');
});

test('missedShortName: the chip name of an objective (js/maps.js)', () => {
  const page = fresh();
  const named = (name) => {
    page.set('objectiveCatalogue', new Map([['1-1', { name }]]));
    return page.call('missedShortName', '1-1');
  };
  assert.equal(named('Stonemist Castle'), 'SM');
  assert.equal(named('Overgrown Fairground Bay'), 'Bay');
  assert.equal(named("Wildcreek Hills"), 'Hills');
  assert.equal(named('Garrison'), 'Garrison');
  assert.equal(named('Short Name'), 'Short Name', 'twelve characters or fewer stay whole');
  assert.equal(named('Temple of Lost Prayers'), 'Temple of', 'Temple keeps two words');
  assert.equal(named('The Godsword Fortress Keep'), 'The Godsword', 'The keeps two words');
  assert.equal(named('Rampart Bridgehead Outpost'), 'Rampart', 'otherwise the first word');
  page.set('objectiveCatalogue', new Map());
  assert.equal(page.call('missedShortName', '9-9'), '9-9', 'an id the catalogue lacks stands for itself');
});

test('hasWaypoint: a keep held by its spawn team has one at tier 0; any other needs the upgrade (js/maps.js)', () => {
  const p = fresh();
  const keep = (id, owner) => ({ id, type: 'Keep', owner });
  const built = { tier: 3, tiers: [{ upgrades: [] }, { upgrades: [{ name: 'Build Waypoint' }] }, { upgrades: [] }] };
  const bare = { tier: 0, tiers: [] };
  const has = (ob, info) => p.call('hasWaypoint', ob, info);
  assert.equal(has(keep('1099-106', 'Green'), bare), true);
  assert.equal(has(keep('95-33', 'Green'), bare), false);
  assert.equal(has(keep('95-32', 'Green'), bare), false);
  assert.equal(has(keep('95-37', 'Green'), bare), true);
  assert.equal(has(keep('96-33', 'Blue'), built), true);
  assert.equal(has(keep('96-33', 'Blue'), bare), false);
  assert.equal(has(keep('38-9', 'Red'), bare), false);
  // Seared Borderlands: each map's garrison to its home team, the side keeps to the invaders.
  assert.equal(has(keep('1652-37', 'Red'), bare), true);
  assert.equal(has(keep('1652-33', 'Green'), bare), true);
  assert.equal(has(keep('1652-32', 'Blue'), bare), true);
  assert.equal(has(keep('1652-32', 'Green'), bare), false);
  assert.equal(has(keep('1654-37', 'Blue'), bare), true);
  assert.equal(has(keep('1654-33', 'Red'), bare), true);
  assert.equal(has(keep('1654-32', 'Green'), bare), true);
  assert.equal(has(keep('1651-37', 'Green'), bare), true);
  assert.equal(has(keep('1651-33', 'Blue'), bare), true);
  assert.equal(has(keep('1651-32', 'Red'), bare), true);
  assert.equal(has(keep('1651-32', 'Blue'), bare), false);
});

test('KEEP_SPAWN_TEAM: every borderland and EBG keep of the recording has an entry (js/maps.js)', () => {
  const p = fresh();
  const table = p.run('KEEP_SPAWN_TEAM');
  const missing = new Set();
  for (const m of matches) {
    for (const mp of m.maps) {
      for (const o of mp.objectives) {
        if (o.type === 'Keep' && !(o.id in table)) missing.add(o.id);
      }
    }
  }
  assert.deepEqual([...missing], []);
});

// The Captures list (js/maps.js) names "yesterday" and redraws when the day turns on the server's time, with the visitor's clock off by minutes.
for (const lead of [5 * MIN, -5 * MIN]) {
  const ahead = lead > 0;
  const captures = () => {
    const p = fresh();
    p.set('steadyClockLead', lead);
    const midnight = new Date(2026, 10, 10).getTime();
    const whens = [];
    p.set('missedEl', (tag, cls, text) => { if (tag === 'time') whens.push(text); return { dataset: {}, appendChild() {}, setAttribute() {}, addEventListener() {} }; });
    p.set('markerIcon', () => null);
    p.set('missedShortName', () => 'x');
    p.set('missedFullName', () => 'x');
    p.set('matchTeamId', () => 0);
    const view = { box: { dataset: {}, textContent: '', appendChild() {} }, match: {} };
    const paint = (server, items) => { p.clock.now = server + lead; p.call('paintCapturesNow', view, items); };
    return { p, view, whens, paint, midnight };
  };

  test(`clock ${ahead ? 'ahead' : 'behind'} by 5 min: the Captures list says "yesterday" by the server's day`, () => {
    // Ahead: server 30 s before midnight, the visitor already past it; behind: 30 s after, the visitor still before it.
    const c = captures();
    const server = c.midnight + (ahead ? -30 * SEC : 30 * SEC);
    c.paint(server, [{ id: 'o', map: 'Center', type: 'Camp', owner: 'red', at: server - 60 * SEC }]);
    const yesterday = /yesterday/.test(c.whens[0]);
    assert.equal(yesterday, !ahead, `"${c.whens[0]}"`);
  });

  test(`clock ${ahead ? 'ahead' : 'behind'} by 5 min: the Captures list redraws when the server's day turns`, () => {
    const c = captures();
    const items = [{ id: 'o', map: 'Center', type: 'Camp', owner: 'red', at: c.midnight - 3600000 }];
    c.paint(c.midnight - 30 * SEC, items);
    const before = c.view.box.dataset.key;
    c.paint(c.midnight + 30 * SEC, items);
    assert.notEqual(c.view.box.dataset.key, before);
  });
}

// ---- The waypoint's chat link to the clipboard (js/maps.js copyChatLink, legacyCopy) ----------------------
// writeText fine, refused or absent; execCommand('copy') copying, declining or throwing. What the old way was
// asked to copy is the text of the field it selected, read when it runs; the field leaves the page after.
const CODE = '[&BAEAAAA=]';
async function copied(write, exec) {
  const p = fresh();
  const doc = stubDom(p);
  const tried = { exec: 0, text: null, written: [] };
  doc.execCommand = (cmd) => {
    if (cmd !== 'copy') return false;
    tried.exec++;
    tried.text = doc.body.kids.at(-1).value;
    if (exec === 'throw') throw new Error('refused');
    return exec === 'ok';
  };
  const clip = { ok: { writeText: (t) => { tried.written.push(t); return Promise.resolve(); } },
    reject: { writeText: () => Promise.reject(new Error('NotAllowedError')) }, absent: undefined }[write];
  p.ctx.navigator = { ...p.ctx.navigator, clipboard: clip };
  const ok = await p.call('copyChatLink', CODE);
  return { ok, ...tried, left: doc.body.kids.every((k) => k.removed) };
}

test('copyChatLink: the clipboard first, the old way behind it, false only when both fail (js/maps.js)', async () => {
  const fine = await copied('ok', 'ok');
  assert.deepEqual([fine.ok, fine.written, fine.exec], [true, [CODE], 0], 'writeText takes it: the old way is not tried');
  for (const [write, exec, ok] of [
    ['reject', 'ok', true], ['absent', 'ok', true],
    ['reject', 'no', false], ['absent', 'no', false], ['reject', 'throw', false], ['absent', 'throw', false],
  ]) {
    const c = await copied(write, exec);
    const how = `writeText ${write}, execCommand ${exec}`;
    assert.equal(c.ok, ok, `${how}: copied`);
    assert.equal(c.exec, 1, `${how}: times the old way was tried`);
    assert.equal(c.text, CODE, `${how}: the text the old way was asked to copy`);
    assert.equal(c.left, true, `${how}: the field it copied from left the page`);
  }
});

// ---- The Captures tab (js/maps.js recentCaptures, paintCapturesNow) -------------------------------------
// A body of four maps, every objective flipped long ago unless a test says so; `of(mi, type)`: the objectives of
// that type on map `mi`; `flip(o, ago, owner = 'Red')`: objective `o` taken by `owner`, `ago` ms before the page's now.
function capturesBody(p) {
  const m = clone(openMatch);
  const now = p.clock.now;
  // Long ago, each on its own second, so no map carries an opening stamp unless a test puts one.
  m.maps.forEach((map, i) => map.objectives.forEach((o, j) => { o.last_flipped = new Date(now - 9 * 3600e3 - (i * 100 + j) * 1000).toISOString(); }));
  const of = (mi, type) => m.maps[mi].objectives.filter((o) => o.type === type);
  const flip = (o, ago, owner = 'Red') => { o.last_flipped = new Date(now - ago).toISOString(); o.owner = owner; return o; };
  const list = () => [...p.call('recentCaptures', m)].map((c) => ({ ...c }));
  return { m, now, of, flip, list };
}

test('recentCaptures: camps to castles held by a side, in the 30 min up to the newest flip, newest first (js/maps.js)', () => {
  const p = fresh();
  const b = capturesBody(p);
  const [c0, c1, c2] = b.of(0, 'Camp');
  const [t0] = b.of(1, 'Tower');
  const [k0] = b.of(2, 'Keep');
  b.flip(c0, 60e3);
  // Exactly 30 min before the newest: still in; a millisecond more: out.
  b.flip(t0, 60e3 + 30 * MIN);
  b.flip(k0, 60e3 + 30 * MIN + 1);
  // Two on one instant: by id.
  b.flip(c1, 5 * MIN, 'Blue');
  b.flip(c2, 5 * MIN, 'Green');
  const tie = [c1, c2].sort((x, y) => x.id.localeCompare(y.id)).map((o) => o.id);
  const got = b.list();
  assert.deepEqual(got.map((c) => c.id), [c0.id, ...tie, t0.id]);
  assert.deepEqual(got[0], { at: b.now - 60e3, id: c0.id, type: 'Camp', owner: 'red', map: b.m.maps[0].type }, 'one line');
  // Neutral, and the types the game does not count as a capture, never listed.
  const ruins = b.m.maps[1].objectives.find((o) => !['Camp', 'Tower', 'Keep', 'Castle'].includes(o.type));
  b.flip(ruins, 2 * MIN);
  b.flip(b.of(1, 'Camp')[0], 3 * MIN, 'Neutral');
  assert.deepEqual(b.list().map((c) => c.id), [c0.id, ...tie, t0.id], 'a neutral camp and a non-capture type');
  // A flip stamped past the page's minute ahead sets no window and is not listed; within it, it is.
  b.flip(b.of(3, 'Camp')[0], -2 * MIN);
  assert.deepEqual(b.list().map((c) => c.id), [c0.id, ...tie, t0.id], 'two minutes ahead of the page');
  const soon = b.flip(b.of(3, 'Camp')[1], -30e3);
  assert.deepEqual(b.list().map((c) => c.id), [soon.id, c0.id, ...tie], 'half a minute ahead: the newest, and the window moves with it');
});

test('recentCaptures: the opening stamp the game puts on a whole map is no capture; an empty body lists none (js/maps.js)', () => {
  const p = fresh();
  const b = capturesBody(p);
  // Map 0: every objective on one second, the newest of all: the opening, nothing listed, no window set by it.
  for (const o of b.m.maps[0].objectives) b.flip(o, MIN);
  const [r1, r2] = b.of(1, 'Camp');
  b.flip(r1, 2 * 3600e3);
  b.flip(r2, 2 * 3600e3 + 20e3);
  assert.deepEqual(b.list().map((c) => c.id), [r1.id, r2.id], 'map 0 opening: the window is the real captures\'');
  // Map 2: two captures on its oldest second are no stamp (it takes three); the rest of the map, neutral, after them.
  const [a, z] = b.of(2, 'Tower');
  for (const [j, o] of b.m.maps[2].objectives.entries()) b.flip(o, 2 * 3600e3 + 10 * MIN - (j + 1) * 1000, 'Neutral');
  b.flip(a, 2 * 3600e3 + 10 * MIN);
  b.flip(z, 2 * 3600e3 + 10 * MIN);
  assert.deepEqual(b.list().map((c) => c.id).sort(), [r1.id, r2.id, a.id, z.id].sort(), 'two on the oldest second');
  // Map 3: three captures on one second newer than the map's stamp are captures; the stamp's own are not.
  const caps = b.of(3, 'Camp').slice(0, 3);
  for (const o of b.m.maps[3].objectives) b.flip(o, 2 * 3600e3 + 20 * MIN, o.owner);
  const stamped = b.of(3, 'Tower')[0];
  for (const o of caps) b.flip(o, 2 * 3600e3 + 9 * MIN);
  const ids = b.list().map((c) => c.id);
  for (const o of caps) assert.ok(ids.includes(o.id), `three on a second past the stamp: ${o.id}`);
  assert.ok(!ids.includes(stamped.id), 'the stamp is no capture');
  for (const map of b.m.maps) map.objectives = [];
  assert.deepEqual(b.list(), [], 'no objectives yet');
  assert.deepEqual([...p.call('recentCaptures', null)], [], 'no body');
});

// The list as paintCapturesNow draws it into the stand-in DOM: its rows, and the line under them.
function capturesPane(over = false) {
  const p = fresh();
  stubDom(p);
  for (const [name, f] of [['markerIcon', () => null], ['missedShortName', () => 'x'], ['missedFullName', () => 'x'],
    ['matchTeamId', () => 0], ['watchCaptureFit', () => {}]]) p.set(name, f);
  const view = { box: stubEl('div'), match: {}, over, goTo() {}, spot() {} };
  const items = (n) => Array.from({ length: n }, (_, i) => ({ id: `o${i}`, map: 'Center', type: 'Camp', owner: 'red', at: p.clock.now - i * 30e3 }));
  const paint = (list) => {
    p.call('paintCapturesNow', view, list);
    const kids = view.box.kids;
    return { rows: kids.filter((k) => k.className === 'wvw-cap').map((k) => k.dataset.obj),
      lines: kids.filter((k) => k.className !== 'wvw-cap').map((k) => [k.className, k.textContent]), kids };
  };
  return { p, view, items, paint };
}

test('paintCapturesNow: forty rows at most, then how many older ones it leaves out; the empty list says why (js/maps.js)', () => {
  const c = capturesPane();
  for (const [n, line] of [[40, null], [43, '3 older captures not listed.'], [41, '1 older capture not listed.'], [1, null]]) {
    const got = c.paint(c.items(n));
    assert.deepEqual(got.rows, c.items(Math.min(n, 40)).map((x) => x.id), `${n} captures: the rows, in the order given`);
    assert.deepEqual(got.lines, line ? [['wvw-caps-none wvw-caps-more', line]] : [], `${n} captures: the last line`);
  }
  assert.deepEqual(c.paint([]).lines, [['wvw-caps-none', 'No recent captures.']], 'none in a live week');
  const ended = capturesPane(true);
  assert.deepEqual(ended.paint([]).lines, [['wvw-caps-none', 'No captures yet this week.']], 'none, the week over');
  // The same list again keeps its rows; the week ending redraws it.
  const same = c.paint(c.items(3)).kids[0];
  assert.equal(c.paint(c.items(3)).kids[0], same, 'nothing moved: the rows stay');
  c.view.over = true;
  assert.notEqual(c.paint(c.items(3)).kids[0], same, 'the week over: drawn again');
});

// ---- What a map's objectives are worth (js/maps.js buildScoreBar, tallyMaps, renderObjectiveDetail) --------
const ob = (id, type, owner, extra = {}) => ({ id, type, owner, points_tick: 0, points_capture: 0, ...extra });

test('the score bar\'s tick and capture tables are the factory\'s (js/maps.js)', () => {
  const p = fresh();
  assert.deepEqual(clone(p.run('BAR_TICK')), clone(OLD_TICK));
  assert.deepEqual(clone(p.run('BAR_CAPTURE')), clone(WAR_CAPTURE));
});

test('buildScoreBar: each side as wide as its share of what its objectives paid before the War Score; a side on zero is not drawn (js/maps.js)', () => {
  const p = fresh();
  stubDom(p);
  // Red: a camp at T3 (capture 25, tick 5) and a keep at T0 (capture 100, tick 8) = 13. Blue: a tower at T3
  // (capture 250, tick 10) and a castle whose capture is outside the table, read as T0 (tick 12) = 22. Green: a
  // ruin and a neutral camp, nothing.
  const map = { objectives: [ob('a', 'Camp', 'Red', { points_capture: 25 }), ob('b', 'Keep', 'Red', { points_capture: 100 }),
    ob('c', 'Tower', 'Blue', { points_capture: 250 }), ob('d', 'Castle', 'Blue', { points_capture: 999 }),
    ob('e', 'Ruins', 'Green'), ob('f', 'Camp', 'Neutral', { points_capture: 25 })] };
  const bar = p.call('buildScoreBar', map, true);
  assert.deepEqual(bar.kids.map((s) => [s.className, s.style.width]),
    [['wvw-scorebar-seg own-red', `${(13 / 35) * 100}%`], ['wvw-scorebar-seg own-blue', `${(22 / 35) * 100}%`]]);
  assert.equal(p.call('buildScoreBar', map, false), null, 'a week over draws no bar');
  assert.equal(p.call('buildScoreBar', { objectives: [ob('f', 'Camp', 'Neutral')] }, true), null, 'nothing held');
});

test('tallyMaps: what each side holds across the maps, by type, and its points per tick (js/maps.js)', () => {
  const p = fresh();
  const maps = [
    { objectives: [ob('a', 'Camp', 'Red', { points_tick: 2 }), ob('b', 'Camp', 'Red', { points_tick: 2 }), ob('c', 'Keep', 'Blue', { points_tick: 10 }),
      ob('d', 'Ruins', 'Green', { points_tick: 1 }), ob('e', 'Tower', 'Neutral')] },
    { objectives: [ob('f', 'Camp', 'Red', { points_tick: 2 }), ob('g', 'Tower', 'Green', { points_tick: 6 })] },
  ];
  const t = p.call('tallyMaps', maps, true);
  const side = (c) => { const r = t.by.get(c); return { ppt: r.ppt, counts: Object.fromEntries(r.counts) }; };
  assert.deepEqual(side('red'), { ppt: 6, counts: { Camp: 3 } });
  assert.deepEqual(side('blue'), { ppt: 10, counts: { Keep: 1 } });
  assert.deepEqual(side('green'), { ppt: 7, counts: { Tower: 1 } }, 'a ruin ticks but is not counted');
  assert.deepEqual([...t.types], ['Camp', 'Tower', 'Keep'], 'the types in play, in the game\'s order; no castle on these maps');
  const over = p.call('tallyMaps', maps, false);
  assert.deepEqual([[...over.types], over.by.get('red').ppt], [[], 0], 'a week over counts nothing');
});

test('renderObjectiveDetail: "Per tick" only where it ticks, "On capture" always (js/maps.js)', () => {
  const p = fresh();
  stubDom(p);
  p.set('markerIcon', () => null);
  const rows = (o) => {
    const panel = stubEl('div');
    p.call('renderObjectiveDetail', panel, { ob: o, meta: { name: 'Somewhere' } }, clone(openMatch));
    const dl = panel.kids.find((k) => k.tagName === 'dl');
    return Object.fromEntries(dl.kids.filter((k) => k.kids.length === 2).map((k) => [k.kids[0].textContent, k.kids[1].textContent]));
  };
  const keep = rows(ob('1-1', 'Keep', 'Red', { points_tick: 10, points_capture: 500 }));
  assert.deepEqual([keep['Per tick'], keep['On capture']], ['+10', '500'], 'a keep at T3');
  const camp = rows(ob('1-2', 'Camp', 'Red', { points_capture: 2 }));
  assert.deepEqual(['Per tick' in camp, camp['On capture']], [false, '2'], 'a camp at T0');
  const taken = rows(ob('1-3', 'Keep', 'Blue', { points_capture: 100 }));
  assert.deepEqual(['Per tick' in taken, taken['On capture']], [false, '100'], 'a keep just taken, back at T0');
});

// ---- Righteous Indignation (js/maps.js riValid, riClock) ------------------------------------------------
test('riValid: a remainder above zero and at most five minutes and the margin; anything else is a wrong clock (js/maps.js)', () => {
  const p = fresh();
  const RI = 5 * MIN, SLACK = 10e3;
  for (const [left, ok] of [[-1, false], [0, false], [1, true], [RI, true], [RI + SLACK, true], [RI + SLACK + 1, false], [2 * 24 * 60 * MIN, false]]) {
    assert.equal(p.call('riValid', left), ok, `${left} ms left`);
  }
});

test('riClock: minutes and seconds, rounded up, never past 5:00 (js/maps.js)', () => {
  const p = fresh();
  for (const [ms, text] of [[1, '0:01'], [1000, '0:01'], [59001, '1:00'], [61000, '1:01'], [5 * MIN, '5:00'], [5 * MIN + 9000, '5:00']]) {
    assert.equal(p.call('riClock', ms), text, `${ms} ms`);
  }
});

// ---- The catalogues a failure must not blank for the session (js/maps.js) --------------------------------
// The reads under fetchJsonCached answer by `net.up` (the list for that URL, or a failed read), each one counted.
function catalogues(lists) {
  const p = fresh();
  const asked = [];
  const net = { up: false };
  p.set('fetchJson', (url) => {
    asked.push(url);
    const hit = Object.keys(lists).find((k) => url.includes(k));
    return net.up ? Promise.resolve(clone(lists[hit])) : Promise.reject(new Error('down'));
  });
  return { p, asked, net };
}

test('getUpgradeCatalogue: a failure is not kept, the next ask reads again; a success is kept (js/maps.js)', async () => {
  const c = catalogues({ '/wvw/upgrades': [{ id: 7, tiers: [] }] });
  assert.equal((await c.p.call('getUpgradeCatalogue')).size, 0, 'down: the map draws without upgrades');
  c.net.up = true;
  assert.deepEqual([...(await c.p.call('getUpgradeCatalogue')).keys()], [7], 'asked again, it comes');
  await c.p.call('getUpgradeCatalogue');
  assert.equal(c.asked.length, 2, 'once it came, never asked again');
});

test('guildEmblem: an emblem asked while the catalogue was down is drawn on the next ask; the catalogue is read once it came (js/maps.js)', async () => {
  const c = catalogues({ '/emblem/backgrounds': [{ id: 1, layers: ['b.png'] }], '/emblem/foregrounds': [{ id: 2, layers: ['f0.png', 'f1.png'] }] });
  const emblem = { background: { id: 1, colors: [1] }, foreground: { id: 2, colors: [1, 1] }, flags: [] };
  c.p.set('getGuildInfo', (id) => Promise.resolve({ id, name: 'Emblem Guild', tag: 'EMB', emblem }));
  const layers = async (id) => (await c.p.call('guildEmblem', id)).layers.length;
  assert.equal(await layers('G'), 0, 'layers while the catalogue is down');
  c.net.up = true;
  assert.equal(await layers('G'), 2, 'the same guild once the catalogue is back');
  const reads = c.asked.length;
  assert.equal(await layers('H'), 2, 'another guild');
  assert.equal(c.asked.length, reads, 'the catalogue that came is not read again');
});

// ---- The age corner turns stale past 6 min, not at it (js/maps.js buildMapCorners) ----------------------------------
test('corners: the score exactly 6 min old is not yet stale; a millisecond more is (js/maps.js)', () => {
  assert.equal(paintCorners(cornerPage({ rose: 6 * MIN })).stale, false, '6 min');
  const late = paintCorners(cornerPage({ rose: 6 * MIN + 1 }));
  assert.equal(late.stale, true, '6 min and 1 ms');
  assert.match(late.right, /^⚠ data from /, 'past the limit the sign says it');
});

// ---- A read older than what is painted (js/maps.js readMayPaint, over latestBodyAt and matchIsBehind of js/api.js) ----
// The body of our copy is taken by the page's own latestRead (it fills latestBodyAt); the answer is the test's.
async function copyBody(p, body, at) {
  const entry = { id: body.id, start: Date.parse(body.start_time), score: 0, at, by: 'check-page', v: 2, body };
  p.ctx.__text = JSON.stringify({ at, matches: [entry] });
  p.run('fetchOwnApi = async () => __text');
  const [got] = await p.run('latestRead()');
  p.ctx.__got = got;
  assert.equal(p.run('latestBodyAt.has(__got)'), true, 'latestRead marked the body as the copy\'s');
  return got;
}

test('fillTierMaps: a map opened from a body the page has since bettered paints from the newest one (js/maps.js)', async () => {
  const p = fresh();
  stubDom(p);
  const old = clone(openMatch);
  const newer = clone(openMatch);
  newer.scores.red += 500;
  p.call('keepNewestMatch', old);
  p.call('keepNewestMatch', newer);
  const painted = [];
  p.set('renderTierMapsContent', (popover, m) => { painted.push(m); });
  for (const f of ['getObjectiveCatalogue', 'getUpgradeCatalogue', 'getEmblemPieces', 'getKillSheet', 'getTacticCatalogue', 'getSectors']) p.set(f, async () => []);
  p.ctx.Image = class {};
  const popover = stubEl();
  p.set('activePopover', popover);
  await p.call('fillTierMaps', popover, old, 'NA', '1', stubEl());
  assert.equal(painted.length, 1);
  assert.equal(painted[0].scores.red, newer.scores.red, 'not the body the button was built with');
});

test('fillWhenLoaded: a map that breaks as it is drawn says to reload and leaves no timer running (js/maps-early.js)', async () => {
  const p = fresh();
  const doc = stubDom(p);
  const make = (tag) => Object.defineProperty(stubEl(tag), 'children', { get() { return this.kids; } });
  doc.createElement = make;
  doc.createElementNS = (ns, tag) => make(tag);
  for (const f of ['getObjectiveCatalogue', 'getUpgradeCatalogue', 'getEmblemPieces', 'getKillSheet', 'getTacticCatalogue']) p.set(f, async () => []);
  p.set('getSectors', async () => [{}]);
  p.ctx.Image = class {};
  const running = new Set();
  let armed = 0;
  p.ctx.setInterval = () => { running.add(++armed); return armed; };
  p.ctx.clearInterval = (id) => running.delete(id);
  const reported = [];
  p.ctx.reportError = (e) => reported.push(e.message);
  p.set('buildMapStage', () => { throw new Error('a page from before it'); });
  const open = async (popover, btn) => {
    p.set('activePopover', popover);
    p.set('activeTrigger', btn);
    await p.call('fillWhenLoaded', popover, clone(openMatch), 'NA', '1', btn);
  };
  const popover = make('div');
  await open(popover, make('button'));
  assert.deepEqual(reported, ['a page from before it']);
  assert.equal(popover.textContent, "Part of the page didn't load. Reload to fix it.");
  assert.equal(armed, 2, 'the poll and the tick had started');
  assert.equal(running.size, 0);

  const closed = make('div');
  p.set('fillTierMaps', async () => { p.set('activePopover', popover); p.set('mapTickTimer', 7); throw new Error('late'); });
  await open(closed, make('button'));
  assert.equal(p.run('mapTickTimer'), 7, 'one already closed does not stop the popover open now');
  assert.equal(closed.textContent, '');
});

test('readMayPaint: an older read paints only with a copy body that is further along than the match on screen (js/maps.js)', async () => {
  const p = fresh();
  const bump = (n) => { const m = clone(openMatch); m.scores.red += n; return m; };
  const painted = 2;
  const may = (seq, body, live) => p.call('readMayPaint', seq, painted, body, live);
  const ahead = bump(5000);
  const aheadByGame = clone(ahead);
  const aheadByCopy = await copyBody(p, ahead, 1);
  // seq < paintedSeq alone: the read is in order, the body neither the copy's nor ahead.
  assert.equal(may(3, clone(openMatch), bump(9000)), true, 'a newer read paints, the body behind and not the copy\'s');
  assert.equal(may(2, clone(openMatch), bump(9000)), true, 'the read that painted last paints again');
  // latestBodyAt alone: older read, the body ahead of the screen, but the game's own.
  assert.equal(may(1, aheadByGame, clone(openMatch)), false, 'an older read ahead of the screen but not from the copy');
  // matchIsBehind alone: older read, from the copy, but not ahead of the screen.
  assert.equal(may(1, aheadByCopy, bump(9000)), false, 'an older read from the copy behind the screen');
  assert.equal(may(1, aheadByCopy, clone(ahead)), false, 'an older read from the copy level with the screen');
  // all three: it paints.
  assert.equal(may(1, aheadByCopy, clone(openMatch)), true, 'an older read from the copy ahead of the screen');
});

test('wheelZoom: a notch of the wheel is 1.18 in pixels or in lines and never more, a touchpad\'s small step zooms little, a turn sideways nothing (js/maps.js)', () => {
  const page = fresh();
  const zoom = (deltaY, more) => page.call('wheelZoom', { deltaY, deltaMode: 0, ctrlKey: false, ...more });
  assert.equal(zoom(100), 1.18);
  assert.equal(zoom(-100), 1 / 1.18);
  assert.equal(zoom(3, { deltaMode: 1 }), 1.18, 'Firefox, in lines');
  assert.equal(zoom(1, { deltaMode: 2 }), 1.18, 'a wheel set to a page a notch');
  assert.equal(zoom(1000), 1.18, 'a fast turn');
  assert.equal(zoom(0), 1);
  // 25 steps of 4 px are one notch; before, they were 25.
  assert.ok(Math.abs(zoom(4) ** 25 - 1.18) < 1e-9);
  assert.ok(zoom(4, { ctrlKey: true }) > zoom(4) && zoom(4, { ctrlKey: true }) < 1.18, 'a pinch goes faster than a scroll');
});
