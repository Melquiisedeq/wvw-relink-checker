'use strict';
// LAB (never merged). Who fights whom on each map, the skirmish's K/D and the zerg sign.

const LAB_KEY = 'wvw-lab-v1';
const LAB_VERSION = 1;          // bump when the defaults change: older saved choices are dropped
// One entry per control, in order. check: a toggle; radio: one of a few; button: an
// action (a "Simulate…" so the owner sees what a rare event looks like); section: a title.
const LAB_ITEMS = [
  { type: 'section', label: 'Who fights, and the K/D of the skirmish' },
  { type: 'radio', key: 'design', label: 'Design', options: {
    none: '0 · As it is today', table: '1 · Under the Board', face: '2 · Face to face', all: '3 · All four maps (tab "Fights")' }, value: 'all' },
  { type: 'check', key: 'chip', label: 'Also on the map, under the kills', on: true },
  { type: 'section', label: 'Zerg sign (borderlands only)' },
  { type: 'radio', key: 'zerg', label: 'Word', options: { none: 'None', zerg: 'Zerg', group: 'Big group' }, value: 'zerg' },
  { type: 'radio', key: 'limit', label: 'Kills + deaths of one team in 10 min', options: { 40: '40 or more', 60: '60 or more' }, value: '40' },
  { type: 'section', label: 'Moment (real fights, NA, Dec 30)' },
  { type: 'radio', key: 'moment', label: 'Numbers', options: {
    duel: 'Two zergs on Green BL', three: 'Three sides on Blue BL', calm: 'A calm moment', start: 'Skirmish just started' }, value: 'duel' },
  { type: 'section', label: 'The window of the K/D button' },
  { type: 'check', key: 'kdwin', label: 'With "This skirmish" beside the week', on: true },
];

// Called after any change: repaint whatever the prototypes draw.
function labRepaint() { if (labMap && labMap.pane.isConnected) labMap.refresh(); if (labKdAgain) labKdAgain(); }

const labEl = (tag, cls, text) => {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text !== undefined) e.textContent = text;
  return e;
};

function labReadPrefs() {
  const p = { open: false };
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
// over ten minutes, then kills and deaths since the skirmish began. The preview has no /api.
const LAB_SIDES = ['red', 'blue', 'green'];
const LAB_MOMENTS = {
  duel: {
    Center: [[71, 8, 37], [35, 7, 74], [231, 41, 138], [134, 82, 194]],
    RedHome: [[1, 3, 9], [3, 7, 4], [48, 3, 168], [161, 10, 53]],
    BlueHome: [[0, 2, 2], [0, 2, 2], [0, 22, 89], [9, 82, 22]],
    GreenHome: [[33, 5, 30], [27, 4, 38], [34, 7, 69], [59, 12, 42]],
  },
  three: {
    Center: [[24, 3, 9], [10, 8, 18], [622, 65, 231], [209, 181, 535]],
    RedHome: [[5, 6, 20], [22, 7, 5], [53, 16, 234], [192, 64, 63]],
    BlueHome: [[20, 78, 24], [69, 14, 39], [114, 275, 175], [195, 247, 128]],
    GreenHome: [[0, 28, 16], [11, 5, 29], [65, 60, 214], [175, 50, 123]],
  },
  calm: {
    Center: [[23, 4, 7], [10, 18, 6], [198, 399, 212], [352, 163, 306]],
    RedHome: [[5, 2, 1], [2, 5, 4], [15, 9, 8], [11, 16, 10]],
    BlueHome: [[0, 5, 0], [1, 1, 4], [22, 15, 16], [11, 27, 20]],
    GreenHome: [[0, 3, 22], [0, 22, 3], [4, 32, 33], [5, 37, 28]],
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

// One map as the prototypes read it.
function labRead(type) {
  const [kills, deaths, skKills, skDeaths] = LAB_MOMENTS[labPrefs.moment][type];
  const big = kills.map((k, i) => type !== 'Center' && labPrefs.zerg !== 'none' && k + deaths[i] >= Number(labPrefs.limit));
  return { type, kills, deaths, skKills, skDeaths, all: labSum(kills), fight: labFight(kills, deaths), big };
}
const labKd = (r, i) => (r.skKills[i] && !r.skDeaths[i] ? r.skKills[i].toFixed(2) : formatKd(r.skKills[i], r.skDeaths[i]));
const labKdTitle = (r, i) => `${r.skKills[i]} kills, ${r.skDeaths[i]} deaths on this map since the skirmish began`;
const LAB_COLOR_WORD = ['Red', 'Blue', 'Green'];
const labName = (i) => {
  const id = matchTeamId(labMap.match, LAB_SIDES[i]);
  return id ? getTeamName(id) : LAB_COLOR_WORD[i];
};
const labBigWord = () => (labPrefs.zerg === 'group' ? 'Big group' : 'Zerg');
const labBigTag = () => {
  const t = labEl('span', 'lab-zerg', labBigWord());
  t.title = 'Many kills and deaths of one team in 10 minutes: a big group is there';
  return t;
};

// "Red vs Green" in the sides' colours, "Three-way fight" or "Quiet".
function labWho(r, names) {
  const w = labEl('span', 'lab-who');
  if (!r.fight) { w.textContent = 'No big fight'; w.classList.add('is-quiet'); return w; }
  if (r.fight === 'three') { w.textContent = 'Three-way fight'; return w; }
  r.fight.forEach((i, n) => {
    if (n) w.append(labEl('span', 'lab-vs', 'vs'));
    w.append(labEl('span', `lab-side own-${LAB_SIDES[i]}`, names ? labName(i) : LAB_COLOR_WORD[i]));
  });
  return w;
}

// The sides in the order of the Board above: points per tick, then colour.
function labOrder() {
  const { by } = tallyMaps(labMap.match.maps, true);
  return [0, 1, 2].sort((a, b) => (by.get(LAB_SIDES[b]).ppt - by.get(LAB_SIDES[a]).ppt) || a - b);
}

// ---- design 1: this map, three rows under the Board --------------------------
function labTable(r) {
  const box = labEl('div', 'lab-box lab-table');
  const head = labEl('div', 'lab-row lab-head-row');
  head.append(labEl('span', 'lab-map', MAP_TAB_NAME[r.type]), labEl('span', 'lab-col', 'Kills · 10 min'), labEl('span', 'lab-col lab-num', 'Skirmish K/D'));
  const says = labEl('div', 'lab-says');
  says.append(labWho(r, true));
  box.append(head, says);
  const top = Math.max(...r.kills, 1);
  for (const i of labOrder()) {
    const row = labEl('div', `lab-row own-${LAB_SIDES[i]}`);
    const name = labEl('span', 'lab-team');
    name.append(labEl('span', 'lab-team-name', labName(i)));
    if (r.big[i]) name.append(labBigTag());
    const bar = labEl('span', 'lab-bar');
    const fill = labEl('span', 'lab-fill');
    fill.style.width = `${(r.kills[i] / top) * 100}%`;
    const track = labEl('span', 'lab-track');
    track.append(fill);
    bar.append(track, labEl('b', null, String(r.kills[i])));
    const kd = labEl('b', 'lab-kd lab-num', labKd(r, i));
    kd.title = labKdTitle(r, i);
    row.append(name, bar, kd);
    box.append(row);
  }
  return box;
}

// ---- design 2: this map, the fighting sides facing each other -----------------
function labFace(r) {
  const box = labEl('div', 'lab-box lab-face');
  const head = labEl('div', 'lab-face-head');
  const where = labEl('span', 'lab-face-where');
  where.append(labEl('span', 'lab-map', MAP_TAB_NAME[r.type]), labWho(r, false));
  head.append(where, labEl('span', 'lab-col', `${r.all} kills · 10 min`));
  box.append(head);
  const duo = Array.isArray(r.fight) ? r.fight : null;
  const order = duo ? [duo[0], 3 - duo[0] - duo[1], duo[1]] : labOrder();
  const cols = labEl('div', `lab-face-cols${duo ? ' is-duo' : ''}`);
  for (const i of order) {
    const out = duo && !duo.includes(i);
    const c = labEl('div', `lab-face-side own-${LAB_SIDES[i]}${out ? ' is-out' : ''}`);
    c.append(labEl('span', 'lab-team-name', labName(i)));
    const kd = labEl('b', 'lab-face-kd', labKd(r, i));
    kd.title = labKdTitle(r, i);
    c.append(kd, labEl('span', 'lab-col', out ? 'K/D' : 'Skirmish K/D'));
    if (r.type !== 'Center') {
      const tag = labEl('span', 'lab-face-tag');
      if (r.big[i]) tag.append(labBigTag());
      c.append(tag);
    }
    cols.append(c);
  }
  box.append(cols);
  const split = labEl('div', 'lab-split');
  for (const i of order) {
    if (!r.kills[i]) continue;
    const s = labEl('span', `lab-split-seg own-${LAB_SIDES[i]}`, r.kills[i] / r.all >= 0.09 ? String(r.kills[i]) : '');
    s.style.flexGrow = String(r.kills[i]);
    split.append(s);
  }
  box.append(split);
  return box;
}

// ---- design 3: the four maps, the sides as columns ----------------------------
function labAll() {
  const box = labEl('div', 'lab-box lab-all');
  const order = labOrder();
  const head = labEl('div', 'lab-all-row lab-all-head');
  const cap = labEl('span', 'lab-all-cap');
  cap.append(labEl('span', 'lab-col', 'Kills: 10 min'), labEl('span', 'lab-col', 'K/D: skirmish'));
  head.append(cap);
  for (const i of order) {
    const h = labEl('span', `lab-all-team own-${LAB_SIDES[i]}`, labName(i));
    h.title = labName(i);
    head.append(h);
  }
  box.append(head);
  for (const type of MAP_PANEL_ORDER) {
    const r = labRead(type);
    const row = labEl('button', `lab-all-row lab-all-map${type === labMap.current ? ' is-here' : ''}`);
    row.type = 'button';
    row.dataset.map = type;
    row.addEventListener('click', (e) => { e.stopPropagation(); labMap.show(type); labMap.refresh(); });
    const where = labEl('span', 'lab-all-where');
    const line = labEl('span', 'lab-all-line');
    line.append(labEl('span', 'lab-map', MAP_TAB_NAME[type]), labEl('span', 'lab-all-kills', `${r.all} kills`));
    where.append(line, labWho(r, false));
    row.append(where);
    for (const i of order) {
      const lit = r.fight === 'three' || (Array.isArray(r.fight) && r.fight.includes(i));
      const cell = labEl('span', `lab-all-cell own-${LAB_SIDES[i]}${lit ? ' is-lit' : ''}`);
      cell.append(labEl('b', 'lab-kd', labKd(r, i)));
      cell.title = labKdTitle(r, i);
      if (r.big[i]) cell.append(labBigTag());
      row.append(cell);
    }
    box.append(row);
  }
  return box;
}

// ---- where they go in the live map ---------------------------------------------
let labMap = null;       // the open live map, as js/maps.js hands it over
let labBox = null;
let labTab = null;
let labDrawn = '';

function labMount(map) {
  if (typeof MutationObserver !== 'function') return;
  labMap = map;
  labBox = null;
  labDrawn = '';
  labWas = '';
  labTab = labEl('button', 'wvw-subtab', 'Fights');
  labTab.type = 'button';
  labTab.dataset.pane = 'fights';
  labTab.title = 'Who fights whom on each map, and the K/D of this skirmish';
  labTab.addEventListener('click', (e) => { e.stopPropagation(); map.showPane('fights'); });
  map.paneTabs.insertBefore(labTab, map.paneTabs.children[1]);
  map.paneTab.set('fights', labTab);
}

// From paintPane, before the pane is measured: builds the design on show, only when what it says moved.
let labWas = '';
function labPane() {
  if (!labMap || !labMap.pane.isConnected) return;
  const { design } = labPrefs;
  labTab.hidden = design !== 'all';
  // Picking a design in the panel goes to where it is.
  if (design !== labWas) {
    const first = labWas === '';
    labWas = design;
    if (!first || design === 'all') labMap.setPane(design === 'all' ? 'fights' : 'board');
  } else if (design !== 'all' && labMap.paneOn === 'fights') labMap.setPane('board');
  const on = design === 'all' ? labMap.paneOn === 'fights' : design !== 'none' && labMap.paneOn === 'board';
  const key = JSON.stringify([design, labPrefs.moment, labPrefs.zerg, labPrefs.limit, labMap.current, labOrder(), labSides()]);
  if (key !== labDrawn || !labBox || !labBox.isConnected) {
    labDrawn = key;
    if (labBox) labBox.remove();
    labBox = design === 'none' ? null
      : design === 'all' ? labAll() : (design === 'face' ? labFace : labTable)(labRead(labMap.current));
    if (labBox) labMap.board.after(labBox);
  }
  if (labBox) labBox.classList.toggle('is-off', !on);
}
const labSides = () => [0, 1, 2].map(labName);

// What the stacked pane must hold beyond the Board.
function labRoom() {
  if (!labBox || labBox.classList.contains('is-off') || labPrefs.design === 'all') return 0;
  return Math.max(0, labBox.offsetHeight + 14 - PANE_ROOM);
}
const labPaneKey = () => `${labPrefs.design}`;

// The corner and the tabs' swords, from the same numbers as the prototypes.
function labHot(real, available) {
  if (!labMap || labPrefs.design === 'none') return real;
  const per = new Map(available.map((t) => [t, labRead(t).all]));
  const lit = available.filter((t) => per.get(t) >= HOT_FLOOR);
  const hot = lit.slice().sort((a, b) => per.get(b) - per.get(a))[0] || null;
  const rates = { per, span: 600000 };
  const view = { ...real.view, rates, hot, lit, clock: steadyNow() - 60000, silence: 60000, long: false, longOk: false,
    gap: null, stall: 0, strange: false, frozen: false, alive: true, still: false, jumpHeld: false };
  return { hot, rates, view };
}

function labCorner(corner, type) {
  const txt = corner.querySelector('.wvw-hud-btn');
  if (!txt || !txt.querySelector('.wvw-hud-txt')) return;
  const old = txt.querySelector('.lab-chip');
  const on = labPrefs.chip && labPrefs.design !== 'none' && !!type;
  const r = on ? labRead(type) : null;
  const key = on && r.fight ? JSON.stringify([r.fight, r.big, labPrefs.zerg]) : '';
  if (old && old.dataset.key === key) return;
  if (old) { old.remove(); txt.classList.remove('lab-has-chip'); }
  if (!key) return;
  const line = labEl('span', 'lab-chip');
  line.dataset.key = key;
  const who = labWho(r, false);
  if (r.fight === 'three') who.textContent = 'Three-way';
  line.append(who);
  if (r.big.some(Boolean)) line.append(labBigTag());
  txt.append(line);
  txt.classList.add('lab-has-chip');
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

labPanel = labBuildPanel();
labPaintPanel();
labRepaint();
