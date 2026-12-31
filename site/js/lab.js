'use strict';
// LAB (never merged). Who fights whom on each map, the skirmish's K/D and the zerg sign.

const LAB_KEY = 'wvw-lab-v1';
const LAB_VERSION = 14;          // bump when the defaults change: older saved choices are dropped
// One entry per control, in order. check: a toggle; radio: one of a few; button: an
// action (a "Simulate…" so the owner sees what a rare event looks like); section: a title.
const LAB_ITEMS = [];
// Decided on the way here, no longer a choice.
const LAB_FIXED = { top: 'kills', under: 'cards', limit: '25', reset: 'foot', sign: 'rows', moment: 'one', state: 'live', kdwin: false, turn: 0 };

// Called after any change: repaint whatever the prototypes draw.
function labRepaint() { if (labMap && labMap.pane.isConnected) labMap.refresh(); if (labKdAgain) labKdAgain(); labReset(); }

const labEl = (tag, cls, text) => {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text !== undefined) e.textContent = text;
  return e;
};

function labReadPrefs() {
  const p = { open: false, ...LAB_FIXED };
  for (const it of LAB_ITEMS) if ('key' in it) p[it.key] = it.type === 'check' ? !!it.on : it.value;
  try {
    const v = JSON.parse(localStorage.getItem(LAB_KEY) || 'null');
    if (!v || v.v !== LAB_VERSION) return p;
    if (typeof v.open === 'boolean') p.open = v.open;
    for (const it of LAB_ITEMS) {
      if (it.type === 'check' && typeof v[it.key] === 'boolean') p[it.key] = v[it.key];
      if (it.type === 'radio' && Object.prototype.hasOwnProperty.call(it.options, v[it.key])) p[it.key] = v[it.key];
    }
  } catch { /* storage off or corrupt: the defaults */ }
  return p;
}
const labPrefs = labReadPrefs();
function labSave() {
  try { localStorage.setItem(LAB_KEY, JSON.stringify({ v: LAB_VERSION, ...labPrefs })); } catch { /* fine */ }
}
function labChanged() { labSave(); labPaintPanel(); labRepaint(); }

// ---- the numbers -----------------------------------------------------------
// Recorded from the game's API on the NA evening of Dec 30 2026, sides in red, blue, green. Per map: kills and deaths
// over ten minutes, kills and deaths since the skirmish began, then [killer, killed, kills] for the most one side
// surely killed of another inside one step of the game's count (about five minutes). The preview has no /api.
const LAB_SIDES = ['red', 'blue', 'green'];
const LAB_MOMENTS = {
  duel: {
    Center: [[71, 8, 37], [35, 7, 74], [231, 41, 138], [134, 82, 194], [[2, 0, 23, 31], [0, 2, 59, 66]]],
    RedHome: [[1, 3, 9], [3, 7, 4], [48, 3, 168], [161, 10, 53], []],
    BlueHome: [[0, 2, 2], [0, 2, 2], [0, 22, 89], [9, 82, 22], []],
    GreenHome: [[33, 5, 30], [27, 4, 38], [34, 7, 69], [59, 12, 42], [[0, 2, 26, 33], [2, 0, 26, 26]]],
  },
  one: {
    Center: [[32, 16, 9], [13, 36, 8], [582, 484, 1016], [528, 1068, 507], [[0, 1, 18, 27]]],
    RedHome: [[2, 54, 0], [54, 1, 1], [78, 122, 63], [160, 92, 36], [[1, 0, 27, 54]]],
    BlueHome: [[5, 1, 0], [0, 5, 1], [19, 74, 133], [34, 117, 83], []],
    GreenHome: [[0, 21, 40], [0, 40, 21], [27, 55, 138], [31, 135, 60], [[2, 1, 20, 40], [1, 2, 19, 21]]],
  },
  three: {
    Center: [[24, 3, 9], [10, 8, 18], [622, 65, 231], [209, 181, 535], []],
    RedHome: [[5, 6, 20], [22, 7, 5], [53, 16, 234], [192, 64, 63], [[2, 0, 17, 17]]],
    BlueHome: [[20, 78, 24], [69, 14, 39], [114, 275, 175], [195, 247, 128], [[1, 0, 28, 45], [1, 2, 20, 20]]],
    GreenHome: [[0, 28, 16], [11, 5, 29], [65, 60, 214], [175, 50, 123], [[1, 2, 15, 28]]],
  },
  big: {
    Center: [[29, 3, 22], [12, 36, 7], [189, 427, 322], [212, 374, 359], []],
    RedHome: [[8, 2, 1], [3, 4, 4], [92, 105, 7], [120, 67, 33], []],
    BlueHome: [[1, 3, 0], [3, 1, 0], [11, 30, 3], [23, 10, 13], []],
    GreenHome: [[6, 121, 54], [1, 59, 121], [63, 155, 89], [21, 119, 171], [[1, 2, 67, 120], [2, 1, 45, 54]]],
  },
  trio: {
    Center: [[67, 56, 47], [57, 110, 6], [67, 56, 47], [57, 110, 6], [[1, 0, 35, 50], [2, 1, 33, 41], [0, 1, 32, 62]]],
    RedHome: [[0, 56, 0], [58, 0, 0], [0, 56, 0], [58, 0, 0], [[1, 0, 36, 56]]],
    BlueHome: [[0, 0, 6], [0, 6, 0], [0, 0, 6], [0, 6, 0], []],
    GreenHome: [[1, 79, 7], [2, 5, 81], [1, 79, 7], [2, 5, 81], [[1, 2, 47, 79]]],
  },
  wide: {
    Center: [[105, 199, 444], [126, 440, 193], [105, 199, 444], [126, 440, 193], [[2, 1, 73, 89], [0, 2, 25, 25]]],
    RedHome: [[62, 41, 6], [48, 65, 3], [62, 41, 6], [48, 65, 3], []],
    BlueHome: [[1, 60, 88], [3, 87, 62], [1, 60, 88], [3, 87, 62], []],
    GreenHome: [[6, 15, 67], [10, 73, 8], [6, 15, 67], [10, 73, 8], []],
  },
  trioBl: {
    Center: [[67, 6, 21], [17, 22, 57], [514, 60, 211], [187, 165, 440], [[0, 2, 36, 52]]],
    RedHome: [[0, 0, 4], [4, 0, 0], [48, 7, 204], [167, 45, 57], []],
    BlueHome: [[22, 75, 10], [49, 31, 28], [74, 135, 136], [87, 202, 61], [[1, 0, 29, 47], [1, 2, 26, 26]]],
    GreenHome: [[3, 2, 28], [28, 2, 3], [61, 15, 164], [151, 23, 73], [[2, 0, 23, 26]]],
  },
  calm: {
    Center: [[23, 4, 7], [10, 18, 6], [198, 399, 212], [352, 163, 306], [[0, 1, 17]]],
    RedHome: [[5, 2, 1], [2, 5, 4], [15, 9, 8], [11, 16, 10], []],
    BlueHome: [[0, 5, 0], [1, 1, 4], [22, 15, 16], [11, 27, 20], []],
    GreenHome: [[0, 3, 22], [0, 22, 3], [4, 32, 33], [5, 37, 28], [[2, 1, 22]]],
  },
  start: {
    Center: [[24, 3, 9], [10, 8, 18], [4, 0, 2], [2, 1, 3]],
    RedHome: [[5, 6, 20], [22, 7, 5], [0, 0, 1], [1, 0, 0]],
    BlueHome: [[20, 78, 24], [69, 14, 39], [0, 0, 0], [0, 0, 0]],
    GreenHome: [[0, 28, 16], [11, 5, 29], [0, 2, 0], [0, 0, 2]],
  },
};
const LAB_FEW = 10;       // kills in ten minutes under which no fight is named
const LAB_CLEAR = 0.7;    // the share of the kills a pair needs to be called the fight
const labSum = (a) => a.reduce((x, y) => x + y, 0);

// The pair that surely made LAB_CLEAR of the kills, as two sides; 'three' when none did; null for a quiet map. Who
// killed whom is not published: kills and deaths leave one number free, and the pair is read at its lowest.
function labFight(kills, deaths) {
  const all = labSum(kills);
  if (all < LAB_FEW) return null;
  const f = all / Math.max(labSum(deaths), 1);
  const d = deaths.map((x) => x * f);
  let lo = Math.max(0, d[1] - kills[2], -(kills[1] - d[0] + kills[2] - d[1]));
  let hi = Math.min(kills[0], d[1], d[0] - kills[2] + d[1]);
  if (hi < lo) { const mid = (lo + hi) / 2; lo = mid; hi = mid; }
  // Red kills blue `a`; every other pair follows from it. A pair's two ways added is a line in `a`: its ends suffice.
  const pairs = (a) => [
    [[0, 1], a + (d[0] - kills[2] + d[1] - a)],
    [[0, 2], (kills[0] - a) + (kills[2] - d[1] + a)],
    [[1, 2], (kills[1] - d[0] + kills[2] - d[1] + a) + (d[1] - a)],
  ];
  const [one, two] = [pairs(lo), pairs(hi)];
  let best = null;
  one.forEach(([who, n], i) => {
    const share = Math.min(n, two[i][1]) / all;
    if (!best || share > best.share) best = { who, share };
  });
  if (best.share < LAB_CLEAR) return 'three';
  return best.who.slice().sort((a, b) => kills[b] - kills[a]);
}

// A skirmish turn the game's data slept through: the data stops 5 min before it and is back 25 min after it. `at` and
// `since` are minutes from the turn, `share` how much of the recorded skirmish the count holds, `few` a ten-minute count.
const LAB_LATE = 25;
const LAB_STEPS = [
  { at: -6, since: -120, share: 1, state: 'live', say: 'Before the turn, all normal' },
  { at: 17, since: -120, share: 1, state: 'stopped', say: 'Turned, but the game data stopped' },
  { at: LAB_LATE, since: LAB_LATE, share: 0, state: 'gap', say: 'The data is back: counts from here' },
  { at: LAB_LATE + 10, since: LAB_LATE, few: true, state: 'live', say: '10 min later' },
  { at: 118, since: LAB_LATE, share: 0.7, plus: true, state: 'live', say: 'The end of that skirmish' },
  { at: 130, since: 120, few: true, moment: 'duel', state: 'live', say: 'Next turn, on time: back to normal' },
];
const labStep = () => LAB_STEPS[labPrefs.turn] || LAB_STEPS[0];
// The latest turn whose whole story is already past, so no hour shown is ahead of the clock.
function labTurn() {
  const block = 2 * 60 * 60 * 1000;
  return Math.floor((Date.now() - 130 * 60000) / block) * block;
}
// The map's own hours, moved to the step's clock.
const labShift = (ms) => !labMap ? ms : ms - steadyNow() + labTurn() + labStep().at * 60000;
const labHour = (min) => hourText(labTurn() + min * 60000);

// One map as the prototypes read it.
function labRead(type) {
  const [kills, deaths, all, allDeaths, hits = []] = LAB_MOMENTS[labPrefs.moment][type];
  const step = labStep();
  const part = (list, add) => list.map((n, i) => Math.round(n * step.share) + (step.plus ? add[i] : 0));
  const [skKills, skDeaths] = step.few ? [kills, deaths] : [part(all, kills), part(allDeaths, deaths)];
  // Kills landing at once after a gap light nothing.
  const zerg = labPrefs.sign === 'off' || labPrefs.state === 'gap' ? [] : hits.filter((h) => h[2] >= Number(labPrefs.limit));
  const big = kills.map((k, i) => labPrefs.sign === 'tag' && zerg.some((h) => h[1] === i));
  return { type, kills, deaths, skKills, skDeaths, all: labSum(kills), fight: labFight(kills, deaths), big, zerg };
}
const labKd = (r, i) => (r.skKills[i] && !r.skDeaths[i] ? r.skKills[i].toFixed(2) : formatKd(r.skKills[i], r.skDeaths[i]));
const LAB_COLOR_WORD = ['Red', 'Blue', 'Green'];
const labName = (i) => {
  const id = matchTeamId(labMap.match, LAB_SIDES[i]);
  return id ? getTeamName(id) : LAB_COLOR_WORD[i];
};
// The sides in the fight, in the fixed order: the pair, all three, or one with a zerg of its own.
const labIn = (r) => [0, 1, 2].filter((i) => r.zerg.some((h) => h[0] === i || h[1] === i) || r.fight === 'three' || (Array.isArray(r.fight) && r.fight.includes(i)));

// The sides in the order of the Board above: points per tick, then colour.
function labOrder() {
  const { by } = tallyMaps(labMap.match.maps, true);
  return [0, 1, 2].sort((a, b) => (by.get(LAB_SIDES[b]).ppt - by.get(LAB_SIDES[a]).ppt) || a - b);
}
const labWord = (i) => labEl('span', `lab-side own-${LAB_SIDES[i]}`, LAB_COLOR_WORD[i]);
const labCount = (r, i) => labEl('b', 'lab-count', String(r.kills[i]));


const labGlyph = (cls, svg) => { const e = labEl('span', cls); e.innerHTML = svg; return e; };
// What killView answers in each of the corner's looks (killLook, js/maps-early.js); the site's own painter writes them.
function labView(view) {
  const { state } = labPrefs;
  if (!view || !view.rates || state === 'live') return view;
  const now = steadyNow();
  const min = 60000;
  if (state === 'stopped') return { ...view, clock: now - 22 * min, silence: 22 * min, strange: true, alive: false, still: false, long: false, longOk: false };
  if (state === 'quiet') return { ...view, clock: now - 12 * min, silence: 12 * min, strange: false, alive: true, still: false, long: false, longOk: false };
  const span = 29 * min;
  const per = new Map([...view.rates.per].map(([t, n]) => [t, (n * view.rates.span) / span]));
  return { ...view, clock: now - min, silence: min, strange: false, alive: true, still: false, long: true, longOk: true,
    gap: { from: now - 30 * min, to: now }, rates: { ...view.rates, span, per } };
}
const labRose = (rose) => (labPrefs.state === 'stopped' && rose ? steadyNow() - 22 * 60000 : rose);
// Not now: the numbers stay, the light goes out.
const labIsOld = () => labPrefs.state === 'stopped' || labPrefs.state === 'quiet';





// Every side of a lit pair, killer or killed, most kills first.
const labLit = (r) => [0, 1, 2].filter((i) => r.zerg.some((h) => h[0] === i || h[1] === i)).sort((x, y) => r.kills[y] - r.kills[x]);
// The lit pairs: a killed b; `both` when b did it to a too.
function labPairs(r) {
  const out = [];
  for (const [a, b] of r.zerg) {
    const back = out.find((p) => p.a === b && p.b === a);
    if (back) back.both = true; else out.push({ a, b, both: false });
  }
  return out;
}
const labCap = () => labEl('span', 'lab-cap', 'Zerg fight');
const labPart = (i, cls, ...kids) => {
  const e = labEl('span', `lab-part ${cls} own-${LAB_SIDES[i]}`);
  e.append(...kids);
  return e;
};
const labSeam = () => labGlyph('lab-seam', GLYPH_SWORD);

// The lines under the corner's kills, one per side in the fight.
function labCornerLines(r) {
  const box = labEl('span', 'lab-lines has-counts');
  const line = (i, cls = '') => {
    const e = labEl('span', `lab-line own-${LAB_SIDES[i]} ${cls}`);
    e.append(labCount(r, i), labWord(i));
    return e;
  };
  const lit = labPrefs.sign === 'rows' ? labLit(r) : [];
  if (lit.length) {
    // 1: the rows of the zerg's teams in their colour, in one frame, the swords clasping them.
    const tied = labEl('span', 'lab-tied');
    lit.forEach((i, at) => { if (at) tied.append(labSeam()); tied.append(line(i, 'is-lit')); });
    box.append(labCap(), tied);
  }
  for (const i of labIn(r)) if (!lit.includes(i)) box.append(line(i, lit.length ? 'is-apart' : ''));
  return box;
}

const LAB_SIGNS = {
  names(r) {
    const box = labEl('div', 'lab-names');
    const bar = labEl('span', 'lab-bar');
    labLit(r).forEach((i, at) => { if (at) bar.append(labSeam()); bar.append(labPart(i, '', LAB_COLOR_WORD[i])); });
    box.append(labCap(), bar);
    return box;
  },
  hang(r) { const box = LAB_SIGNS.names(r); box.classList.add('is-hung'); return box; },
  arrow(r) {
    const box = labEl('div', 'lab-names is-arrow');
    box.append(labCap());
    for (const { a, b, both } of labPairs(r)) {
      const bar = labEl('span', 'lab-bar');
      if (both) bar.append(labPart(a, '', LAB_COLOR_WORD[a]), labSeam(), labPart(b, '', LAB_COLOR_WORD[b]));
      else bar.append(labPart(a, 'is-tip', LAB_COLOR_WORD[a]), labPart(b, 'is-hit', labGlyph('lab-dead', GLYPH_SKULL), LAB_COLOR_WORD[b]));
      box.append(bar);
    }
    return box;
  },
  duel(r) {
    const box = labEl('div', 'lab-zfight');
    const says = labEl('span', 'lab-zduel');
    says.append(labWord(r.zerg[0][0]), labGlyph('lab-zsword', GLYPH_SWORD), labWord(r.zerg[0][1]));
    box.append(labEl('span', 'lab-zerg', 'Zerg fight'), says);
    return box;
  },
  // It takes the place of the lines: the numbers are its own.
  mini(r) {
    const box = labEl('div', 'lab-names is-mini');
    const bar = labEl('span', 'lab-bar');
    labLit(r).forEach((i, at) => { if (at) bar.append(labSeam()); bar.append(labPart(i, '', labEl('b', '', String(r.kills[i])), LAB_COLOR_WORD[i])); });
    box.append(labCap(), bar);
    for (const c of labIn(r).filter((i) => !labLit(r).includes(i))) box.append(labPart(c, 'is-also', labCount(r, c), labWord(c)));
    return box;
  },
};

function labCorner(corner, type) {
  const btn = corner.querySelector('.wvw-hud-btn');
  const wrap = corner.closest('.wvw-plot-wrap');
  if (!btn || !wrap || !type) return;
  const r = labRead(type);
  const key = JSON.stringify([type, r.kills, r.zerg, labPrefs.sign, labPrefs.state]);
  if (wrap.dataset.lab === key) return;
  wrap.dataset.lab = key;
  for (const e of wrap.querySelectorAll('.lab-lines, .lab-sign')) e.remove();
  wrap.classList.toggle('lab-old', labIsOld());
  const make = r.zerg.length ? LAB_SIGNS[labPrefs.sign] : null;
  const lines = labIn(r).length > 0 && !(make && labPrefs.sign === 'mini');
  btn.classList.toggle('lab-has-lines', lines);
  if (lines) btn.append(labCornerLines(r));
  if (!make) return;
  const sign = make(r);
  sign.classList.add('lab-sign');
  (labPrefs.sign === 'hang' ? wrap : corner).append(sign);
}

// ---- under the Board: only the skirmish, only this map ------------------------------
// Where the count on screen begins: the turn, or when the data came back.
function labSince() { return labHour(labStep().since); }
function labScope(r) {
  const head = labEl('div', 'lab-scope');
  head.dataset.type = r.type;
  const name = labEl('span', 'lab-scope-name', `${MAP_TAB_NAME[r.type]} only`);
  const what = labEl('span', 'lab-scope-what');
  what.append(labEl('span', 'lab-scope-kd', 'Skirmish K/D'), ` since ${labSince()}`);
  head.append(name, what);
  return head;
}
const labEmpty = (r) => !labSum(r.skKills) && !labSum(r.skDeaths);
function labUnder(r, design) {
  const box = labEl('div', `lab-under is-${design}`);
  box.append(labScope(r));
  const body = labEl('div', 'lab-under-body');
  box.append(body);
  if (labEmpty(r)) { body.append(labEl('p', 'lab-none', `No kills on ${MAP_TAB_NAME[r.type]} ${labStep().since === LAB_LATE ? `since ${labSince()}` : 'yet this skirmish'}.`)); return box; }
  const order = labOrder();
  const team = (i) => { const t = labEl('span', `lab-team-name own-${LAB_SIDES[i]}`, labName(i)); t.title = labName(i); return t; };
  // The K/D window's own sword and skull (js/stat-popovers.js), a fixed drawing.
  const raw = (glyph, n, word) => {
    const e = labEl('span', 'lab-n');
    e.innerHTML = glyph;
    e.append(withCommas(n));
    e.title = `${withCommas(n)} ${word}`;
    return e;
  };
  for (const i of order) {
    const c = labEl('div', `lab-c own-${LAB_SIDES[i]}`);
    c.append(team(i), labEl('b', 'lab-kd', labKd(r, i)));
    if (design === 'old') c.append(labEl('span', 'lab-raw', `${r.skKills[i]} / ${r.skDeaths[i]}`));
    else {
      const both = labEl('span', 'lab-both');
      both.append(raw(GLYPH_SWORD, r.skKills[i], 'kills'), raw(GLYPH_SKULL, r.skDeaths[i], 'deaths'));
      c.append(both);
    }
    body.append(c);
  }
  if (design === 'old') box.append(labEl('p', 'lab-foot', 'kills / deaths'));
  return box;
}

// ---- where they go in the live map ---------------------------------------------
let labMap = null;       // the open live map, as js/maps.js hands it over
let labBox = null;
let labDrawn = '';

function labMount(map) {
  if (typeof MutationObserver !== 'function') return;
  labMap = map;
  labBox = null;
  labDrawn = '';
}

// The Board adds every map up: it says so while this map's block is there.
function labAllMaps() {
  return labPrefs.under !== 'none';
}

// From paintPane, before the pane is measured: rebuilt only when what it says moved.
function labPane() {
  if (!labMap || !labMap.pane.isConnected) return;
  const { under } = labPrefs;
  const label = labMap.board.querySelector('.wvw-board-head .wvw-board-team');
  // The switch in the panel: heldWords (js/maps.js) picks the words, so nothing writes the others in between.
  if (label && !label.children.length && label.textContent !== heldWords()) label.textContent = heldWords();
  const key = JSON.stringify([under, labPrefs.turn, labPrefs.moment, labMap.current, labOrder(), labSides(), labSince()]);
  if (key !== labDrawn || (labBox && !labBox.isConnected)) {
    labDrawn = key;
    if (labBox) labBox.remove();
    labBox = under === 'none' ? null : labUnder(labRead(labMap.current), under);
    if (labBox) labMap.board.before(labBox);
  }
  if (labBox) labBox.classList.toggle('is-off', labMap.paneOn !== 'board');
}
const labSides = () => [0, 1, 2].map(labName);

// What the stacked pane must hold beyond the Board.
function labRoom() {
  if (!labBox || labBox.classList.contains('is-off')) return 0;
  return Math.max(0, labBox.offsetHeight + 6 - PANE_ROOM);
}
const labPaneKey = () => `${labPrefs.under} ${labPrefs.top}`;

// The corner and the tabs' swords, from the same numbers as the prototypes.
function labHot(real, available) {
  if (!labMap) return real;
  const per = new Map(available.map((t) => [t, labRead(t).all]));
  const lit = available.filter((t) => per.get(t) >= HOT_FLOOR);
  const hot = lit.slice().sort((a, b) => per.get(b) - per.get(a))[0] || null;
  const rates = { per, span: 600000 };
  const view = { ...real.view, rates, hot, lit, clock: steadyNow() - 60000, silence: 60000, long: false, longOk: false,
    gap: null, stall: 0, strange: false, frozen: false, alive: true, still: false, jumpHeld: false };
  return { hot, rates, view };
}


// ---- the K/D button's window ------------------------------------------------------
let labKdOn = 'week';
let labKdAgain = null;
// The two tabs on top of the window, and the match its rows are read from.
function labKdMatch(box, match, color, draw) {
  labKdAgain = null;
  if (typeof MutationObserver !== 'function') return match;
  const again = (focus) => {
    if (!box.isConnected) { labKdAgain = null; return; }
    box.textContent = '';
    draw(box, match, color);
    if (focus) { const b = box.querySelector('.pop-tab.is-on'); if (b) b.focus({ preventScroll: true }); }
  };
  labKdAgain = again;
  if (!labPrefs.kdwin) return match;
  const row = labEl('div', 'pop-tabs-row');
  const list = labEl('div', 'pop-tabs');
  for (const [key, text] of [['week', 'Week'], ['skirmish', 'This skirmish']]) {
    const b = labEl('button', `pop-tab${labKdOn === key ? ' is-on' : ''}`, text);
    b.type = 'button';
    b.setAttribute('aria-pressed', labKdOn === key ? 'true' : 'false');
    b.addEventListener('click', (e) => { e.stopPropagation(); labKdOn = key; again(true); });
    list.append(b);
  }
  row.append(list);
  box.append(row);
  if (labKdOn === 'week') return match;
  queueMicrotask(() => {
    for (const p of box.querySelectorAll('p, .pop-note, [title]')) {
      if (p.title) p.title = p.title.replace(/this side's week/, "this side's skirmish");
      if (!p.children.length) p.textContent = p.textContent.replace(/this week([’'])s/, 'this skirmish$1s');
    }
  });
  const now = LAB_MOMENTS[labPrefs.moment];
  const by = (a) => Object.fromEntries(LAB_SIDES.map((c, i) => [c, a[i]]));
  return { ...match, maps: (match.maps || []).map((m) => (now[m.type] ? { ...m, kills: by(now[m.type][2]), deaths: by(now[m.type][3]) } : m)) };
}

let labPanel = null;
function labStatus(text) {
  const s = labPanel && labPanel.querySelector('.lab-status');
  if (s) s.textContent = text;
}

function labBuildPanel() {
  const root = labEl('div', 'lab-panel');
  root.addEventListener('click', (e) => e.stopPropagation());
  // The site's map pop-over marks every other child of <body> inert while it is open, the
  // panel included: a press then falls through to the backdrop and closes the pop-over.
  if (typeof MutationObserver === 'function') new MutationObserver(() => { if (root.inert) root.inert = false; })
    .observe(root, { attributes: true, attributeFilter: ['inert'] });
  const toggle = labEl('button', 'lab-toggle', 'Lab');
  toggle.type = 'button';
  toggle.setAttribute('aria-controls', 'lab-body');
  toggle.addEventListener('click', () => { labPrefs.open = !labPrefs.open; labChanged(); });
  const body = labEl('div', 'lab-body');
  body.id = 'lab-body';
  const head = labEl('div', 'lab-head');
  head.append(labEl('strong', null, 'Lab'), labEl('span', 'lab-muted', ' · prototypes, preview only'));
  body.appendChild(head);
  for (const it of LAB_ITEMS) {
    if (it.type === 'section') body.appendChild(labEl('div', 'lab-section', it.label));
    if (it.type === 'button') {
      const b = labEl('button', 'lab-btn', it.label);
      b.type = 'button';
      b.addEventListener('click', it.run);
      body.appendChild(b);
    }
    if (it.type === 'check') {
      const l = labEl('label', 'lab-check');
      const c = labEl('input');
      c.type = 'checkbox';
      c.dataset.toggle = it.key;
      c.addEventListener('change', () => { labPrefs[it.key] = c.checked; labChanged(); });
      l.append(c, ` ${it.label}`);
      body.appendChild(l);
    }
    if (it.type === 'radio') {
      const fs = labEl('fieldset', 'lab-radios lab-radios-block');
      fs.appendChild(labEl('legend', null, it.label));
      for (const [k, text] of Object.entries(it.options)) {
        const rl = labEl('label');
        const r = labEl('input');
        r.type = 'radio';
        r.name = `lab-${it.key}`;
        r.value = k;
        r.addEventListener('change', () => { if (r.checked) { labPrefs[it.key] = k; labChanged(); } });
        rl.append(r, ` ${text}`);
        fs.appendChild(rl);
      }
      body.appendChild(fs);
    }
  }
  const status = labEl('p', 'lab-status');
  status.setAttribute('role', 'status');
  body.appendChild(status);
  root.append(body, toggle);
  // Out of the Tab order: un-inerted, the panel would be a way out of the map window's focus trap (map-keys.spec).
  if (typeof root.querySelectorAll === 'function') for (const c of root.querySelectorAll('button, input')) c.tabIndex = -1;
  document.body.appendChild(root);
  return root;
}

function labPaintPanel() {
  if (!labPanel) return;
  const body = labPanel.querySelector('.lab-body');
  const toggle = labPanel.querySelector('.lab-toggle');
  body.hidden = !labPrefs.open;
  toggle.setAttribute('aria-expanded', labPrefs.open ? 'true' : 'false');
  toggle.textContent = labPrefs.open ? 'Lab ×' : 'Lab';
  for (const c of body.querySelectorAll('input[data-toggle]')) c.checked = !!labPrefs[c.dataset.toggle];
  for (const r of body.querySelectorAll('input[type=radio]')) r.checked = labPrefs[r.name.slice(4)] === r.value;
  for (const it of LAB_ITEMS) if (it.cls) document.documentElement.classList.toggle(`lab-${it.key}`, !!labPrefs[it.key]);
}

// The reset block of index.html, closed or moved. Its text stays in the page either way, which is what a search reads.
let labResetHome = null;
function labReset() {
  const box = document.querySelector('.reset-times');
  const foot = document.querySelector('.gw2-band');
  if (!box || !foot) return;
  if (!labResetHome) { labResetHome = document.createComment('reset'); box.before(labResetHome); }
  for (const e of document.querySelectorAll('.lab-reset-link, .lab-reset-slim')) e.remove();
  const old = document.querySelector('details.lab-reset');
  labResetHome.after(box);
  if (old) old.remove();
  const how = labPrefs.reset;
  box.hidden = how === 'slim' || how === 'foot';
  box.classList.toggle('is-foot', how === 'foot');
  box.classList.toggle('is-row', how === 'row');
  if (how === 'row') {
    const d = labEl('details', 'lab-reset frame-a');
    d.append(labEl('summary', '', 'WvW reset times'));
    labResetHome.after(d);
    d.append(box);
  }
  if (how === 'foot') {
    const b = labEl('button', 'lab-reset-link', 'WvW reset times');
    b.type = 'button';
    b.setAttribute('aria-expanded', 'false');
    b.addEventListener('click', () => {
      box.hidden = !box.hidden;
      b.setAttribute('aria-expanded', String(!box.hidden));
      if (!box.hidden) box.scrollIntoView({ block: 'nearest' });
    });
    foot.querySelector('.gw2-band-links').prepend(b);
    foot.querySelector('.gw2-band-inner').after(box);
  }
  if (how === 'slim') {
    const now = Date.now();
    const p = labEl('p', 'lab-reset-slim');
    p.append('Reset: ');
    regionOrder().forEach((r, i) => {
      if (i) p.append(' \u00b7 ');
      p.append(labEl('b', '', r), ` ${dayHourText(nextResetOf(r, now))}`);
    });
    p.append(' ', labEl('span', 'lab-nowrap', 'your time'));
    foot.querySelector('.gw2-band-inner').after(p);
  }
}

// The steps, in a strip at the foot of the screen: the only control of this round.
function labStrip() {
  const root = labEl('div', 'lab-strip');
  root.setAttribute('role', 'group');
  root.setAttribute('aria-label', 'Lab: skirmish turn with the game data stopped');
  root.addEventListener('click', (e) => e.stopPropagation());
  // The map pop-over marks the rest of <body> inert while it is open.
  new MutationObserver(() => { if (root.inert) root.inert = false; }).observe(root, { attributes: true, attributeFilter: ['inert'] });
  const say = labEl('p', 'lab-strip-say');
  say.setAttribute('role', 'status');
  const paint = () => {
    const n = labPrefs.turn;
    labPrefs.state = labStep().state;
    labPrefs.moment = labStep().moment || 'one';
    say.replaceChildren(labEl('b', '', `${n + 1}/${LAB_STEPS.length} · ${labHour(labStep().at)}`), labEl('span', '', labStep().say));
    back.disabled = n === 0;
    next.disabled = n === LAB_STEPS.length - 1;
    labRepaint();
  };
  const key = (text, name, by) => {
    const b = labEl('button', 'lab-strip-key', text);
    b.type = 'button';
    b.tabIndex = -1;
    b.setAttribute('aria-label', name);
    b.addEventListener('click', () => { labPrefs.turn = Math.min(LAB_STEPS.length - 1, Math.max(0, labPrefs.turn + by)); paint(); });
    return b;
  };
  const back = key('\u2039', 'Previous step', -1);
  const next = key('\u203a', 'Next step', 1);
  root.append(back, say, next);
  document.body.append(root);
  paint();
}
if (typeof MutationObserver === 'function') labStrip();
