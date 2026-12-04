// The map's two corners (js/maps.js buildMapCorners, its paint) over killView's answer (js/maps-early.js), run in
// Node: the corners are built on a small stand-in DOM that keeps text, classes and titles, so each state's lines,
// balloon and swords are read back as the visitor gets them. The browser keeps the time zone, the room on a phone
// and the page's own log (map-corners.spec.mjs).
import test from 'node:test';
import assert from 'node:assert/strict';
import { matches, MIN, clone, fresh } from './harness.mjs';
import { signHeaders, postSigned } from '../../worker-fakes/signed.mjs';
import { fakeD1 } from '../../worker-fakes/fake-d1.mjs';
import worker from '../../../worker/index.mjs';

const TYPES = ['Center', 'RedHome', 'BlueHome', 'GreenHome'];
const ID = '1-1';

// An element that keeps what the corners write: its text or children, classes, attributes, title, listeners.
function el(tag) {
  const set = new Set();
  const n = {
    tagName: tag, kids: [], own: null, className: '', hidden: false, title: '', attrs: {}, on: {}, isConnected: false,
    classList: {
      toggle(c, on) { if (on === undefined ? !set.has(c) : on) set.add(c); else set.delete(c); },
      add(c) { set.add(c); }, remove(c) { set.delete(c); }, contains(c) { return set.has(c); },
    },
    append(...xs) { for (const x of xs) n.kids.push(typeof x === 'string' ? { textContent: x, kids: [] } : x); n.own = null; },
    appendChild(x) { n.append(x); return x; },
    setAttribute(k, v) { n.attrs[k] = String(v); }, getAttribute(k) { return n.attrs[k] ?? null; }, removeAttribute(k) { delete n.attrs[k]; },
    addEventListener(t, f) { n.on[t] = f; },
    querySelector: () => null,
    // Only the class selectors the corners ask of their wrap.
    querySelectorAll: (sel) => n.kids.flatMap((k) => [...(k.classList && k.className.split(' ').includes(sel.slice(1)) ? [k] : []),
      ...(k.querySelectorAll ? k.querySelectorAll(sel) : [])]),
  };
  Object.defineProperty(n, 'textContent', {
    get: () => (n.own !== null ? n.own : n.kids.map((k) => k.textContent).join('')),
    set: (v) => { n.own = String(v); n.kids = []; },
  });
  return n;
}
// The text a wide screen shows: the short "m" is the phone's (css/maps.css).
const shown = (n) => (n.className === 'wvw-hud-short' || n.hidden ? '' : n.kids.length ? n.kids.map(shown).join('') : n.textContent);

// A page whose board saw match 1-1 first, then its score one point up `rose` ms ago; the kill history `rows`
// of [ms before now, kills on top of the body's on Center]; `startAgo`: the week begun that long ago.
function page({ rose = 0, rows = [], startAgo = 0 } = {}) {
  const p = fresh();
  const now = p.clock.now;
  p.ctx.document = { createElement: el };
  p.ctx.matchMedia = () => ({ matches: true, addEventListener() {} });
  const base = clone(matches.find((m) => m.id === ID));
  if (startAgo) base.start_time = new Date(now - startAgo).toISOString();
  p.clock.now = now - rose - MIN;
  p.call('keepNewestMatch', clone(base));
  const m = clone(base);
  m.scores.red += 1;
  p.clock.now = now - rose;
  p.call('keepNewestMatch', m);
  p.clock.now = now;
  const T = TYPES.map((t) => { const k = m.maps.find((x) => x.type === t).kills; return k.red + k.blue + k.green; });
  p.set('killSheet', new Map(rows.length ? [[ID, rows.map(([age, add]) => ({
    at: now - age, n: Object.fromEntries(TYPES.map((t, i) => [t, i ? T[i] : T[i] + add])) }))]] : []));
  p.run(`gameAnsweredAt.set('${ID}', ${now - 20000})`);
  return { p, now, m, hh: (ago) => p.call('missedHhmm', now - ago) };
}

// The corners as the open map paints them on Center (js/maps.js, paintCorners): what each line, balloon and tab says.
function paint({ p, m }, wrap = el('div'), corners = p.call('buildMapCorners', wrap, ID)) {
  const view = p.call('hotMapOf', p.call('newestBodyOf', m), TYPES).view;
  corners.paint(view, 'Center', p.call('matchScoreRoseAt', ID));
  const [left, right] = wrap.kids;
  const btn = left.kids[0];
  const [line1, line2] = btn.kids[1].kids;
  const rbtn = right.kids[0];
  return {
    read: {
      big: shown(line1.kids[0]), small: shown(line1.kids[1]), line2: line2.hidden ? '' : shown(line2),
      dim: left.classList.contains('is-dim'), swords: view.lit.includes('Center'),
    },
    tip: btn.title, right: shown(rbtn), rightTip: rbtn.title, live: shown(right.kids[1]),
    stale: rbtn.kids[0].classList.contains('is-stale'), view, wrap, corners, btn,
  };
}

// The scenarios of the corners by the data clock, in ms before now: `top`, when the kills reached their newest
// total (+`add` on Center); `base`, how far before that the other reading is; `still`, a reading between the two
// with the older total; `rows`, [minutes before `top`, kills added]; `rose`, how long ago the score last rose.
function at(sc) {
  const rows = [];
  if (sc.rows) for (const [mins, add] of sc.rows) rows.push([sc.top + mins * MIN, add]);
  else if (!sc.none) {
    rows.push([sc.top + sc.base, 0]);
    if (sc.still) rows.push([sc.top + sc.still, 0]);
    rows.push([sc.top, sc.add]);
  }
  return page({ rose: sc.rose || 0, rows, startAgo: sc.startAgo });
}

test('corners: a reading 9 min back counts on one line, with swords; the right corner and its balloon say the score time (js/maps.js)', () => {
  const s = at({ top: 20e3, base: 9 * MIN, add: 70 });
  const c = paint(s);
  assert.deepEqual(c.read, { big: '70', small: 'kills · 9 min', line2: '', dim: false, swords: true });
  assert.equal(c.right, `data from ${s.hh(0)}`);
  assert.equal(c.stale, false);
  assert.equal(c.rightTip, `Score last changed at ${s.hh(0)}. This page checks the game every 30 s; last answer 20 s ago. The game's data runs about 40 s behind play.`);
  assert.equal(c.tip, 'Player kills on this map in the last 9 minutes. Orange swords mark each map past 50; with several, the busiest one strikes.');
});

test('corners: no reading 8 to 15 min back takes the newest one 10 min back or more: the real span on two lines, no swords past 20 min (js/maps.js)', () => {
  const cases = {
    stall25: [{ top: 20e3, rows: [[25, 0], [7, 540], [0, 750]] }, 25, 'data up to', false],
    gap: [{ top: 20e3, base: 65 * MIN, add: 700 }, 65, 'data up to', false],
    gapLate: [{ top: 40 * MIN, base: 65 * MIN, add: 700, rose: 40 * MIN }, 65, '⚠ data up to', true],
    gapQuiet: [{ top: 10 * MIN, base: 65 * MIN, add: 30 }, 65, 'no new kills since', false],
    gapStep: [{ top: 8 * MIN, base: 65 * MIN, add: 30 }, 65, 'data up to', false],
  };
  for (const [name, [sc, mins, lead, dim]] of Object.entries(cases)) {
    const s = at(sc);
    const c = paint(s);
    const base = name === 'stall25' ? sc.top + 25 * MIN : sc.top + sc.base;
    assert.equal(c.read.small, `kills in ${mins} min`, name);
    assert.match(c.read.big, /^\d+$/, name);
    assert.equal(c.read.line2, `${lead} ${s.hh(sc.top)}`, name);
    assert.equal(c.read.dim, dim, name);
    assert.equal(c.read.swords, false, `${name}: a window over 20 min lights no swords`);
    assert.ok(c.tip.includes(` No kill data reached us between ${s.hh(base)} and ${s.hh(name === 'stall25' ? sc.top + 7 * MIN : sc.top)}.`), `${name}: ${c.tip}`);
  }
  // The texts of the long window's balloon, by what kept the data old.
  const late = paint(at(cases.gapLate[0]));
  assert.match(late.tip, /\. The game's API has been behind since \S+ \S+, so this is not now\.$/);
  assert.match(paint(at(cases.gapQuiet[0])).tip, /\. No new kills since \S+ \S+, as on a quiet map\.$/);
  const stopped = at({ top: 8 * MIN, base: 65 * MIN, add: 30, rose: 5 * MIN });
  const gs = paint(stopped);
  assert.deepEqual([gs.read.small, gs.read.line2, gs.read.dim], ['kills in 65 min', `data up to ${stopped.hh(8 * MIN)}`, false], 'gapStopped');
  assert.match(gs.tip, new RegExp(` No newer data from the game's API since ${stopped.hh(8 * MIN)} yet\\.$`));
});

test('corners: up to 20 min a gap in the data keeps the swords by the pace per 10 min and names the gap (js/maps.js)', () => {
  for (const [sc, mins] of [[{ top: 20e3, base: 20 * MIN, add: 200 }, 20], [{ top: 20e3, rows: [[19, 0], [7, 360], [0, 570]] }, 19]]) {
    const s = at(sc);
    const c = paint(s);
    const to = sc.rows ? 7 * MIN + sc.top : sc.top;
    assert.deepEqual(c.read, { big: c.read.big, small: `kills in ${mins} min`, line2: `data gap ${s.hh(sc.top + mins * MIN)}–${s.hh(to)}`, dim: false, swords: true }, `${mins} min`);
    assert.match(c.read.big, /^\d+$/);
    assert.equal(c.tip, `${c.read.big} kills in the ${mins} min up to ${s.hh(sc.top)}. No kill data reached us between ${s.hh(sc.top + mins * MIN)} and ${s.hh(to)}. The swords count the pace per 10 minutes.`);
  }
});

test('corners: old kills take two lines, "data up to" when the API is behind or unproven, "no new kills since" on a quiet map (js/maps.js)', () => {
  const late = at({ top: 40 * MIN, base: 10 * MIN, add: 70, rose: 40 * MIN });
  const l = paint(late);
  assert.deepEqual(l.read, { big: '70', small: 'kills in 10 min', line2: `⚠ data up to ${late.hh(40 * MIN)}`, dim: true, swords: false });
  assert.equal(l.right, `⚠ data from ${late.hh(40 * MIN)}`, 'the right corner warns past 6 min');
  assert.equal(l.stale, true);

  const quiet = at({ top: 10 * MIN, base: 10 * MIN, add: 30 });
  const q = paint(quiet);
  assert.deepEqual(q.read, { big: '30', small: 'kills in 10 min', line2: `no new kills since ${quiet.hh(10 * MIN)}`, dim: false, swords: false });
  assert.equal(q.right, `data from ${quiet.hh(0)}`, 'a fresh score does not warn on the right');
  assert.equal(q.tip, `No new kills since ${quiet.hh(10 * MIN)}, as on a quiet map. 30 kills in the 10 min up to then.`);

  // Silent 8 min with the score rising: still within one of the API's steps.
  const step = at({ top: 8 * MIN, base: 10 * MIN, add: 30 });
  const st = paint(step);
  assert.deepEqual(st.read, { big: '30', small: 'kills in 10 min', line2: `data up to ${step.hh(8 * MIN)}`, dim: false, swords: false });
  assert.equal(st.tip, `30 kills in the 10 min up to ${step.hh(8 * MIN)}. No newer data from the game's API yet: a quiet map or the API behind, too soon to tell.`);

  // The score stopped 7 min ago, the kills 6 min before it: "up to" the kills' clock, "behind since" the score's.
  const behind = at({ top: 13 * MIN, base: 10 * MIN, add: 70, rose: 7 * MIN });
  const b = paint(behind);
  assert.notEqual(behind.hh(13 * MIN), behind.hh(7 * MIN), 'the state: the two clocks in different minutes');
  assert.deepEqual(b.read, { big: '70', small: 'kills in 10 min', line2: `⚠ data up to ${behind.hh(13 * MIN)}`, dim: true, swords: false });
  assert.equal(b.tip, `70 kills in the 10 min up to ${behind.hh(13 * MIN)}. The game's API has been behind since ${behind.hh(7 * MIN)}, so this is not now.`);

  // Kills still 6 min, the score 5: not yet a warning.
  const stopped = at({ top: 6 * MIN, base: 10 * MIN, add: 56, rose: 5 * MIN });
  const so = paint(stopped);
  assert.deepEqual([so.read.big, so.read.small, so.read.line2, so.read.dim], ['56', 'kills in 10 min', `data up to ${stopped.hh(6 * MIN)}`, false]);
  assert.equal(so.right, `data from ${stopped.hh(5 * MIN)}`, 'a score 5 min old does not warn on the right');
  assert.equal(so.tip, `56 kills in the 10 min up to ${stopped.hh(6 * MIN)}. No newer data from the game's API yet: a quiet map or the API behind, too soon to tell.`);
});

test('corners: a jump after a stall lights the swords only spread over a stall of 20 min or less, and the tail names the stall only when it alone kept them off (js/maps.js)', () => {
  const plain = (c) => `Player kills on this map in the last ${c.read.small.match(/\d+/)[0]} minutes. Orange swords mark each map past 50; with several, the busiest one strikes.`;
  const on = paint(at({ top: 20e3, base: 15 * MIN, add: 155, still: 5 * MIN }));
  assert.equal(on.read.swords, true, '155 after a 15 min stall');
  assert.match(on.read.big, /^\d+$/);
  const held = paint(at({ top: 20e3, base: 25 * MIN, add: 155, still: 10 * MIN }));
  assert.equal(held.read.swords, false);
  assert.equal(held.tip, `${plain(held)} No swords: the last jump came after 25 min without new kill data.`);
  const small = paint(at({ top: 20e3, base: 12 * MIN, add: 30, still: 5 * MIN }));
  assert.equal(small.read.swords, false, '30 kills after 12 min');
  assert.equal(small.tip, plain(small), 'no stall to blame: no tail');
  const long = at({ top: 20e3, base: 25 * MIN, add: 155, still: 5 * MIN });
  const lg = paint(long);
  assert.equal(lg.read.swords, false);
  assert.equal(lg.tip, `${lg.read.big} kills in the 25 min up to ${long.hh(20e3)}. No kill data reached us between ${long.hh(25 * MIN + 20e3)} and ${long.hh(5 * MIN + 20e3)}.`);
});

test('corners: no reading gives a dash and "kills", never 0; the balloon says why (js/maps.js)', () => {
  const reset = paint(at({ none: true, startAgo: 12 * MIN }));
  assert.deepEqual(reset.read, { big: '–', small: 'kills', line2: '', dim: false, swords: false });
  assert.equal(reset.tip, 'Counting starts about 10 minutes after the reset: there is nothing earlier this week to compare with.');
  const mid = at({ none: true });
  const nd = paint(mid);
  assert.deepEqual(nd.read, { big: '–', small: 'kills', line2: '', dim: false, swords: false });
  assert.equal(nd.tip, `Counting since ${mid.hh(0)}, ready about ${mid.hh(-10 * MIN)}: the kill history does not reach 10 minutes back yet.`);
  // Ready passed and still nothing to count: the plain reason.
  mid.p.clock.now += 11 * MIN;
  assert.equal(paint(mid).tip, 'Not enough kill data to count 10 minutes.');
});

test('corners: the same body past 6 min turns the right corner amber and says so once; a higher score brings it back (js/maps.js)', () => {
  const s = at({ top: 20e3, base: 10 * MIN, add: 70 });
  const first = paint(s);
  assert.equal(first.live, '', 'the opening says nothing');
  assert.equal(first.stale, false);
  s.p.clock.now += 400e3;
  const frozen = paint(s, first.wrap, first.corners);
  assert.equal(frozen.right, `⚠ data from ${s.hh(0)}`);
  assert.equal(frozen.stale, true);
  assert.equal(frozen.live, 'No new map data for 6 min');
  // Stale data claims no fight: a dash with only "kills", or the last count dimmed over "⚠ data up to HH:MM".
  assert.equal(frozen.read.swords, false, 'swords on stale data');
  const dash = frozen.read.big === '–' && frozen.read.small === 'kills' && !frozen.read.dim;
  const dimmed = /^\d+$/.test(frozen.read.big) && frozen.read.small === 'kills in 10 min'
    && /^⚠ data up to \S+ \S+$/.test(frozen.read.line2) && frozen.read.dim;
  assert.ok(dash || dimmed, JSON.stringify(frozen.read));
  // The score one point up now: plain "data from" again, spoken.
  const up = clone(s.m);
  up.scores.red += 1;
  s.p.call('keepNewestMatch', up);
  s.m = up;
  const back = paint(s, first.wrap, first.corners);
  assert.equal(back.right, `data from ${s.p.call('missedHhmm', s.p.clock.now)}`);
  assert.equal(back.stale, false);
  assert.equal(back.live, 'New map data again');
});

test('corners: the balloon opens on a tap with the corner\'s own text and closes on the next (js/maps.js)', () => {
  const s = at({ top: 10 * MIN, base: 10 * MIN, add: 30 });
  const c = paint(s);
  const note = c.wrap.kids[2];
  const tap = () => c.btn.on.click({ stopPropagation() {} });
  tap();
  assert.equal(note.hidden, false);
  assert.equal(note.textContent, c.tip);
  assert.equal(c.btn.getAttribute('aria-expanded'), 'true');
  tap();
  assert.equal(note.hidden, true);
  assert.equal(c.btn.getAttribute('aria-expanded'), 'false');
});

// ---- the history as the Worker serves it -----------------------------------------------------------------
// The rows go into the real Worker over a SQLite table, the newest through its signed entrance, and its
// /api/kills answer is what the page reads (js/maps-early.js, readOwnKills). `ages`: the rows before the newest,
// in ms before now; `fewer(ago)`: how many kills fewer than the kept body's a row has on Center.
const KEY = 'k'.repeat(128);
async function workerKills(now, ages, kills, newest) {
  const { sql, DB } = fakeD1();
  const env = { DB, INGEST_KILLS: KEY, INGEST_RELINK: 'r'.repeat(128) };
  // The entrance takes only a week begun on its region's reset: the newest one a day or more back.
  const [day, hour] = ID[0] === '1' ? [6, 2] : [5, 18];
  const from = new Date(now - 86400e3);
  let week = Date.UTC(from.getUTCFullYear(), from.getUTCMonth(), from.getUTCDate(), hour) - ((from.getUTCDay() - day + 7) % 7) * 86400e3;
  if (week > from.getTime()) week -= 7 * 86400e3;
  const ins = sql.prepare('INSERT INTO kills (match, at, center, red, blue, green, start) VALUES (?,?,?,?,?,?,?)');
  for (const ago of ages) ins.run(ID, now - ago, ...kills(ago), week);
  const real = Date.now, log = console.log;
  Date.now = () => now;
  console.log = () => {};
  try {
    const body = JSON.stringify({ rows: [[now - newest, ID, ...kills(newest), week, 1]] });
    const t = Math.floor(now / 1000);
    const path = '/api/ingest/kills';
    const sent = await postSigned(env, now, path, body, signHeaders(KEY, t, path, body));
    assert.equal(sent.status, 200, 'the Worker took the newest row');
    return await (await worker.fetch(new Request('https://wvwrelink.com/api/kills'), env)).json();
  } finally {
    Date.now = real;
    console.log = log;
  }
}
async function served(ages, fewer, rose = 0) {
  const s = page({ rose });
  const T = TYPES.map((t) => { const k = s.m.maps.find((x) => x.type === t).kills; return k.red + k.blue + k.green; });
  const data = await workerKills(s.now, ages, (ago) => T.map((n, i) => (i ? n : n - fewer(ago))), rose);
  s.p.set('fetchOwnApi', async () => data);
  await s.p.run('killSheet = null; killSheetAt = 0; getKillSheet()');
  return s;
}

test('corners, from the Worker: still for 40 min after a slow map, a row a minute: the quiet corner with the last kill\'s time (js/maps.js)', async () => {
  const s = await served(Array.from({ length: 70 }, (_, i) => (i + 1) * MIN), (ago) => Math.ceil(0.3 * Math.max(0, Math.round(ago / MIN) - 40)));
  const c = paint(s);
  const last = s.hh(40 * MIN);
  assert.deepEqual(c.read, { big: '3', small: 'kills in 10 min', line2: `no new kills since ${last}`, dim: false, swords: false });
  assert.equal(c.tip, `No new kills since ${last}, as on a quiet map. 3 kills in the 10 min up to then.`);
});

test('corners, from the Worker: still for over 3 h: none in 10 min, "since before" the oldest row it sends (js/maps.js)', async () => {
  const s = await served(Array.from({ length: 48 }, (_, i) => (i * 5 + 2) * MIN), () => 0);
  const c = paint(s);
  const oldest = s.hh(147 * MIN);
  assert.deepEqual(c.read, { big: '0', small: 'kills in 10 min', line2: `no new kills since before ${oldest}`, dim: false, swords: false });
  assert.equal(c.tip, `No new kills since before ${oldest}, as on an empty map: the kill history goes back to ${oldest} and the count has not moved in it. 0 kills in the last 10 min.`);
});

test('corners, from the Worker: still for over 3 h with the score stuck 5 or 10 min: "data up to" the newest reading, amber only past 6 min (js/maps.js)', async () => {
  for (const [stuck, dim] of [[5, false], [10, true]]) {
    const s = await served(Array.from({ length: 46 }, (_, i) => (i * 5 + stuck + 2) * MIN), () => 0, stuck * MIN);
    const c = paint(s);
    const upTo = s.hh(stuck * MIN);
    assert.deepEqual(c.read, { big: '0', small: 'kills in 10 min', line2: `${dim ? '⚠ ' : ''}data up to ${upTo}`, dim, swords: false }, `${stuck} min`);
    assert.equal(c.tip, `The kill count has not moved from ${s.hh(147 * MIN)}, the oldest reading, to ${upTo}. `
      + (dim ? `The game's API has been behind since ${upTo}, so this is not now.` : "No newer data from the game's API yet: an empty map or the API behind, too soon to tell."), `${stuck} min`);
  }
});

// ---- the corner and the Hottest fight read one pace -----------------------------------------------------
// The corner rounds the stall's span to whole minutes; the pace per 10 min uses it exact.
test('fightCount: a step spread over a stall reads its kills over the span rounded to whole minutes (js/maps.js)', () => {
  for (const [secs, kills, mins] of [[826, 168, 14], [840, 168, 14], [852, 168, 14], [870, 168, 15], [1440, 72, 24]]) {
    const p = fresh();
    p.ctx.__r = { per: new Map([['Center', kills * 600000 / (secs * 1000)]]), span: secs * 1000 };
    assert.deepEqual({ ...p.run("fightCount(__r, 'Center')") }, { kills, mins }, `${secs} s`);
  }
});
