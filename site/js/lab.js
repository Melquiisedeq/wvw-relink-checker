'use strict';
// LAB (never merged).
const LAB_KEY = 'wvw-lab-v1';
const LAB_VERSION = 7;          // bump when the defaults change: older saved choices are dropped
// One entry per control, in order. check: a toggle; radio: one of a few; button: an
// action (a "Simulate…" so the owner sees what a rare event looks like); section: a title.
const LAB_ITEMS = [
  { type: 'section', label: 'Captures: the window' },
  { type: 'radio', key: 'win', label: 'Design', options: {
    cols: '1 · Columns', cards: '2 · Team cards', tiles: '3 · By objective' }, value: 'tiles' },
  { type: 'section', label: 'Where it opens' },
  { type: 'radio', key: 'cap', label: 'Place', options: { key: 'A · A key on the top of the tier', card: 'B · On each card, the points' }, value: 'card' },
  { type: 'section', label: 'The four numbers on the card' },
  { type: 'radio', key: 'air', label: 'Look', options: { tight: 'As it was', space: '1 · More space', line: '2 · One line, the number is the button' }, value: 'line' },
  { type: 'section', label: 'Day of the week (example numbers)' },
  { type: 'radio', key: 'day', label: 'Numbers', options: { first: 'First day', today: 'Today', last: 'Last day' }, value: 'last' },
];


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

// ---- 222-1: the captures of each team -----------------------------
const LAB_FLAG = '<svg aria-hidden="true" width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" '
  + 'stroke-width="2" stroke-linecap="round" stroke-linejoin="round" xmlns="http://www.w3.org/2000/svg">'
  + '<path d="M5 22V3"/><path d="M5 4h13l-3.5 4.5L18 13H5z" fill="currentColor" fill-opacity=".35"/></svg>';

// A preview has no /api, so the numbers travel with the lab: the real count of 30 December, and the same scaled by the
// time the week had run to stand for its first and its last day.
const LAB_REAL = {'1-1':{'f':[2330,2331,2475],'p':[65831,52930,55099],'by':{'38':[10,3,6],'95':[5,2,7],'96':[1,13,5],'1099':[5,7,9]}},'1-2':{'f':[2626,2321,2240],'p':[63579,72033,54927],'by':{'38':[6,5,8],'95':[8,6,7],'96':[4,8,2],'1099':[7,7,1]}},'1-3':{'f':[2184,2564,2212],'p':[55505,73500,56823],'by':{'38':[6,5,5],'95':[6,5,7],'96':[6,4,3],'1099':[3,5,3]}},'1-4':{'f':[1904,2350,2256],'p':[46294,53183,51619],'by':{'38':[2,1,4],'95':[2,4,2],'96':[2,1,6],'1099':[5,3,1]}},'2-1':{'f':[2862,2828,3010],'p':[57995,71572,76162],'by':{'38':[10,8,3],'95':[3,3,6],'96':[4,0,2],'1099':[1,0,1]}},'2-2':{'f':[2936,2855,3053],'p':[79347,72932,61165],'by':{'38':[5,4,11],'95':[4,1,0],'96':[6,3,4],'1099':[4,4,1]}},'2-3':{'f':[3061,3544,3179],'p':[82643,80249,75050],'by':{'38':[4,10,7],'95':[7,3,5],'96':[3,7,1],'1099':[3,3,1]}},'2-4':{'f':[2741,2745,2460],'p':[75946,78242,65125],'by':{'38':[3,4,8],'95':[4,1,0],'96':[2,3,1],'1099':[0,5,1]}},'2-5':{'f':[2714,3079,2802],'p':[62061,81145,68948],'by':{'38':[3,2,3],'95':[6,1,2],'96':[1,4,6],'1099':[1,1,0]}}};
const LAB_DAY = { first: { 1: 0.18, 2: 0.17 }, today: { 1: 1, 2: 1 }, last: { 1: 1.776, 2: 1.637 } };
const labSided = (list, times) => Object.fromEntries(['red', 'blue', 'green'].map((c, i) => [c, Math.round(list[i] * times)]));
function labTaken(m) {
  const real = LAB_REAL[m.id];
  if (!real) return null;
  const times = LAB_DAY[labPrefs.day][m.id.charAt(0)];
  return { flips: labSided(real.f, times), points: labSided(real.p, times),
    by: Object.fromEntries(Object.entries(real.by).map(([id, n]) => [id, labSided(n, 1)])) };
}
const labMatchOf = (side) => popoverMatches.get(side.querySelector('.map-kd-btn'));
const labNameOf = (m, c) => getTeamName(matchTeamId(m, c));
const labLeader = (o) => {
  const top = Math.max(...COLORS.map((c) => o[c]));
  const at = COLORS.filter((c) => o[c] === top);
  return top > 0 && at.length === 1 ? at[0] : null;
};

const labRanked = (o) => COLORS.slice().sort((a, b) => o[b] - o[a]);

// Our server does not count the week by type yet: this split is an example that adds up to the real captures and points.
const LAB_TYPES = ['Camp', 'Tower', 'Keep', 'Castle'];
const LAB_WORTH = { Camp: 4, Tower: 45, Keep: 130, Castle: 210 };
const LAB_SHARE = { Tower: 0.27, Keep: 0.09, Castle: 0.02 };
function labByType(taken, c) {
  const all = taken.flips[c];
  const lean = Math.max(0, Math.min(2, (taken.points[c] / (all || 1) - 4) / 26.5));
  const n = {};
  for (const t of ['Tower', 'Keep', 'Castle']) n[t] = Math.round(all * LAB_SHARE[t] * lean);
  n.Camp = all - n.Tower - n.Keep - n.Castle;
  const sum = LAB_TYPES.reduce((a, t) => a + n[t] * LAB_WORTH[t], 0) || 1;
  return { n, share: Object.fromEntries(LAB_TYPES.map((t) => [t, (n[t] * LAB_WORTH[t]) / sum])) };
}
function labIcon(type, c) {
  const img = labEl('img', 'lab-ico');
  img.src = `assets/icons/Event_${type}${c ? `_${c}` : ''}.webp`;
  img.alt = type;
  img.title = type;
  return img;
}

const LAB_PLURAL = { Camp: 'Camps', Tower: 'Towers', Keep: 'Keeps', Castle: 'Castle' };
const labCount = (cls, type, c, n) => {
  const e = labEl('span', cls);
  e.append(labIcon(type, c), labEl('b', null, withCommas(n)));
  return e;
};

// 1: three columns as tall as the points, what gave them inside, the name at the foot.
function labCols(box, match, taken, mine) {
  const top = Math.max(...COLORS.map((c) => taken.points[c])) || 1;
  const row = labEl('div', 'lab-c-row');
  for (const c of labRanked(taken.points)) {
    const { n } = labByType(taken, c);
    const one = labEl('div', `lab-c lab-of-${c}${c === mine ? ' is-mine' : ''}`);
    const track = labEl('div', 'lab-c-track');
    const fill = labEl('div', 'lab-c-fill');
    fill.style.height = `${(taken.points[c] / top) * 100}%`;
    const list = labEl('div', 'lab-c-list');
    for (const t of LAB_TYPES.slice().reverse()) list.appendChild(labCount('lab-c-n', t, null, n[t]));
    const num = labEl('b', 'lab-c-num', withCommas(taken.points[c]));
    num.style.bottom = `max(${(taken.points[c] / top) * 100}%, 136px)`;
    track.append(fill, list, num);
    one.append(track, labEl('span', 'lab-c-name', labNameOf(match, c)));
    row.appendChild(one);
  }
  box.appendChild(row);
}

// 2: a card a team, filled with its colour, the first one bigger.
function labCards(box, match, taken, mine) {
  labRanked(taken.points).forEach((c, i) => {
    const { n } = labByType(taken, c);
    const card = labEl('div', `lab-k lab-of-${c}${i === 0 ? ' is-first' : ''}${c === mine ? ' is-mine' : ''}`);
    const head = labEl('div', 'lab-k-head');
    const pts = labEl('span', 'lab-k-pts');
    pts.append(labEl('b', null, withCommas(taken.points[c])), labEl('i', null, 'points'));
    head.append(labEl('span', `rank-badge rank-${i + 1}`, String(i + 1)), labEl('span', 'lab-k-name', labNameOf(match, c)), pts);
    const list = labEl('div', 'lab-k-list');
    for (const t of LAB_TYPES) list.appendChild(labCount('lab-k-n', t, null, n[t]));
    card.append(head, list);
    box.appendChild(card);
  });
}

// 3: the points of the three on top, then a tile an objective with the three side by side.
function labTiles(box, match, taken, mine) {
  const order = labRanked(taken.points);
  const of = Object.fromEntries(COLORS.map((c) => [c, labByType(taken, c).n]));
  const head = labEl('div', 'lab-o-head');
  for (const c of order) {
    const cell = labEl('div', `lab-o-team lab-of-${c}${c === mine ? ' is-mine' : ''}`);
    cell.append(labEl('span', 'lab-o-name', labNameOf(match, c)), labEl('b', null, withCommas(taken.points[c])), labEl('i', null, 'points'));
    head.appendChild(cell);
  }
  const grid = labEl('div', 'lab-o-grid');
  for (const t of LAB_TYPES) {
    const tile = labEl('div', 'lab-o');
    const title = labEl('div', 'lab-o-title');
    title.append(labIcon(t), LAB_PLURAL[t]);
    const bars = labEl('div', 'lab-o-bars');
    const top = Math.max(...COLORS.map((c) => of[c][t])) || 1;
    const lead = labLeader(Object.fromEntries(COLORS.map((c) => [c, of[c][t]])));
    for (const c of order) {
      const one = labEl('div', `lab-o-one lab-of-${c}${lead === c ? ' is-top' : ''}`);
      const bar = labEl('i');
      bar.style.height = `${(of[c][t] / top) * 46}px`;
      one.append(labEl('b', null, withCommas(of[c][t])), bar);
      bars.appendChild(one);
    }
    tile.append(title, bars);
    grid.appendChild(tile);
  }
  box.append(head, grid);
}
const labView = (box, match, taken, mine) => ({ cols: labCols, cards: labCards, tiles: labTiles })[labPrefs.win](box, match, taken, mine);

const LAB_CAP_NOTE = 'Points from captures this week. A keep gives far more than a camp.';
const labNothing = (box) => box.appendChild(popNote('No captures counted yet this week.'));

function labOpenTeam(btn, color) {
  const name = labNameOf(popoverMatches.get(btn), color);
  openFollowed(btn, `${name} captures`, (popover, shown) => {
    popHeader(popover, `${name} · Captures`);
    return popBody(popover, shown, (box, match) => {
      const taken = labTaken(match);
      if (!taken) { labNothing(box); return; }
      labView(box, match, taken, color);
      box.appendChild(popNote(LAB_CAP_NOTE));
    });
  });
}

function labOpenTier(btn, tierNum) {
  openFollowed(btn, `Tier ${tierNum} captures`, (popover, shown) => {
    popHeader(popover, `Tier ${tierNum} · Captures`);
    return popBody(popover, shown, (box, match) => {
      const taken = labTaken(match);
      if (!taken) { labNothing(box); return; }
      labView(box, match, taken, null);
      box.appendChild(popNote(LAB_CAP_NOTE));
    });
  });
}

function labButton(cls, label, match, open) {
  const btn = labEl('button', `icon-btn ${cls}`);
  btn.type = 'button';
  btn.setAttribute('aria-label', label);
  btn.title = label;
  markPopoverTrigger(btn);
  btn.innerHTML = LAB_FLAG;
  popoverMatches.set(btn, match);
  btn.addEventListener('click', (e) => { e.stopPropagation(); open(btn); });
  return btn;
}

// From 100k on, no decimal: "116.9k" does not fit a phone's cell.
const labShort = (n) => (n >= 99950 ? `${Math.round(n / 1000)}k` : formatCompact(n));
// The number on the card, after the skirmish.
function labCard(side, match, color, taken) {
  const stats = side.querySelector('.standing-side-stats');
  let cell = stats.querySelector('.lab-cap-cell');
  if (labPrefs.cap !== 'card') { if (cell) cell.remove(); stats.classList.remove('lab-four'); return; }
  if (!cell) {
    cell = buildStatsLine([['Captures', '–']]).firstChild;
    cell.classList.add('lab-cap-cell');
    appendStatKey(cell.querySelector('.stat-value'),
      labButton('lab-cap-btn', `Show captures of ${labNameOf(match, color)}`, match, (btn) => labOpenTeam(btn, color)));
    // Skirmish, Captures, Activity, K/D.
    stats.insertBefore(cell, side.querySelector('.activity-info-btn').closest('.stat-cell'));
    stats.classList.add('lab-four');
  }
  const value = cell.querySelector('.stat-value');
  const text = taken ? labShort(taken.points[color]) : '–';
  if (value.firstChild.data !== text) value.firstChild.data = text;
  value.classList.toggle('stat-leader', !!taken && labLeader(taken.points) === color);
  popoverMatches.set(cell.querySelector('.lab-cap-btn'), match);
}

// 2: a key beside "VP race".
function labTierKey(box, match) {
  const keys = box.querySelector('.tier-keys');
  if (!keys) return;
  const had = keys.querySelector('.lab-cap-key');
  if (labPrefs.cap !== 'key') { if (had) had.remove(); return; }
  if (had) { popoverMatches.set(had, match); return; }
  const tierNum = match.id.split('-')[1];
  const btn = labButton('tier-action lab-cap-key', `Show the captures of Tier ${tierNum}`, match, (b) => labOpenTier(b, tierNum));
  btn.prepend(labEl('span', 'tier-map-label', 'Captures'));
  keys.insertBefore(btn, keys.lastElementChild);
}

// 3: under the activity of the open window (called by its hook in js/stat-popovers.js).
function labActivity(box, match, color) {
  const taken = false && labTaken(match);
  if (!taken) return;
  const part = labEl('div', 'lab-cap-part');
  box.insertBefore(part, box.querySelector('.activity-note'));
  labView(part, match, taken, color);
}

function labRepaint() {
  if (typeof document.querySelectorAll !== 'function') return;
  for (const k of ['space', 'line']) document.documentElement.classList.toggle(`lab-air-${k}`, labPrefs.cap === 'card' && labPrefs.air === k);
  for (const box of document.querySelectorAll('.standing-match')) {
    let last = null;
    for (const side of box.querySelectorAll(':scope > .standing-side')) {
      const color = sideColorOf(side);
      const match = side.querySelector('.map-kd-btn') && labMatchOf(side);
      if (!match || !color) continue;
      last = match;
      labCard(side, match, color, labTaken(match));
    }
    if (last) labTierKey(box, last);
  }
}
if (typeof setInterval === 'function') setInterval(() => { if (!activeTrigger) labRepaint(); }, 1000);

labPanel = labBuildPanel();
labPaintPanel();
labRepaint();
