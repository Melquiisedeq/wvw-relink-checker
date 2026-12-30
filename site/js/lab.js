'use strict';
// LAB (never merged).
const LAB_KEY = 'wvw-lab-v1';
const LAB_VERSION = 2;          // bump when the defaults change: older saved choices are dropped
// One entry per control, in order. check: a toggle; radio: one of a few; button: an
// action (a "Simulate…" so the owner sees what a rare event looks like); section: a title.
const LAB_ITEMS = [
  { type: 'section', label: 'Captures: the window' },
  { type: 'radio', key: 'win', label: 'Design', options: {
    score: '1 · Scoreboard', bars: '2 · Big bars', maps: '3 · Map by map' }, value: 'score' },
  { type: 'section', label: 'Where it opens' },
  { type: 'radio', key: 'cap', label: 'Place', options: {
    key: 'A · A key on the top of the tier', card: 'B · A 4th number on the card', act: 'C · Inside the Activity window' }, value: 'key' },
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
const LAB_MAP_IDS = { 38: 'Center', 95: 'GreenHome', 96: 'BlueHome', 1099: 'RedHome' };

const labRanked = (o) => COLORS.slice().sort((a, b) => o[b] - o[a]);
const labRecent = (taken) => Object.fromEntries(COLORS.map((c) => [c, Object.values(taken.by).reduce((a, by) => a + by[c], 0)]));
function labGap(o, c) {
  const top = Math.max(...COLORS.map((x) => o[x]));
  if (o[c] < top) return `${withCommas(top - o[c])} behind`;
  return top === 0 ? '–' : labLeader(o) === c ? 'Most' : 'Tied';
}
const labTitle = (box, text) => box.appendChild(labEl('div', 'lab-w-title', text));

// 1: three columns, a team each, the same three all the way down.
function labScoreboard(box, match, taken, mine) {
  const order = labRanked(taken.flips);
  const recent = labRecent(taken);
  const row = labEl('div', 'lab-sb');
  for (const c of order) {
    const col = labEl('div', `lab-sb-col lab-of-${c}${c === mine ? ' is-mine' : ''}`);
    col.append(labEl('span', 'lab-sb-name', labNameOf(match, c)), labEl('b', 'lab-sb-num', withCommas(taken.flips[c])),
      labEl('span', `lab-sb-gap${labLeader(taken.flips) === c ? ' is-top' : ''}`, labGap(taken.flips, c)));
    row.appendChild(col);
  }
  box.appendChild(row);
  const line = (title, o, sign) => {
    labTitle(box, title);
    const r = labEl('div', 'lab-sb lab-sb--line');
    for (const c of order) r.appendChild(labEl('b', `lab-sb-small lab-of-${c}${labLeader(o) === c ? ' is-top' : ''}`, sign + withCommas(o[c])));
    box.appendChild(r);
  };
  line('Points from them', taken.points, '');
  line('Captures in the last 30 min', recent, '+');
}

// 2: one question at a time, three thick bars from zero, as the VP race's "Finish".
let labTab = 'flips';
function labBars(box, match, taken, mine) {
  const tabs = labEl('div', 'pop-tabs lab-tabs');
  const body = labEl('div');
  const draw = () => {
    const o = labTab === 'flips' ? taken.flips : labTab === 'points' ? taken.points : labRecent(taken);
    const top = Math.max(...COLORS.map((c) => o[c])) || 1;
    for (const b of tabs.children) { b.classList.toggle('is-on', b.dataset.tab === labTab); b.setAttribute('aria-pressed', String(b.dataset.tab === labTab)); }
    body.textContent = '';
    for (const c of labRanked(o)) {
      const one = labEl('div', `lab-b lab-of-${c}${c === mine ? ' is-mine' : ''}`);
      const head = labEl('div', 'lab-b-head');
      head.append(labEl('span', 'lab-b-name', labNameOf(match, c)), labEl('span', `lab-b-gap${labLeader(o) === c ? ' is-top' : ''}`, labGap(o, c)));
      const track = labEl('div', 'lab-b-track');
      const fill = labEl('div', 'lab-b-fill');
      fill.style.width = `${(o[c] / top) * 100}%`;
      track.append(fill, labEl('b', 'lab-b-num', withCommas(o[c])));
      one.append(head, track);
      body.appendChild(one);
    }
  };
  for (const [k, text] of [['flips', 'Captures'], ['points', 'Points'], ['recent', 'Last 30 min']]) {
    const b = labEl('button', 'pop-tab', text);
    b.type = 'button';
    b.dataset.tab = k;
    b.addEventListener('click', () => { labTab = k; draw(); });
    tabs.appendChild(b);
  }
  box.append(tabs, body);
  draw();
}

// 3: the maps first, each in the colour of who took most there; the week in three lines under them.
function labMaps(box, match, taken, mine) {
  labTitle(box, 'Who took most in the last 30 min');
  const grid = labEl('div', 'lab-m-grid');
  for (const type of MAP_ORDER) {
    const by = taken.by[Object.keys(LAB_MAP_IDS).find((k) => LAB_MAP_IDS[k] === type)] || { red: 0, blue: 0, green: 0 };
    const all = COLORS.reduce((a, c) => a + by[c], 0);
    const lead = labLeader(by);
    const cell = labEl('div', `lab-m${lead ? ` lab-of-${lead}` : ''}`);
    cell.append(labEl('span', 'lab-m-map', LAB_MAP_WORDS[type]), labEl('b', 'lab-m-num', String(Math.max(...COLORS.map((c) => by[c])))),
      labEl('span', 'lab-m-who', lead ? `of ${all} · ${labNameOf(match, lead)}` : all ? `of ${all} · tied` : 'No captures'));
    grid.appendChild(cell);
  }
  box.appendChild(grid);
  labTitle(box, 'This week');
  for (const c of labRanked(taken.flips)) {
    const row = labEl('div', `lab-m-row lab-of-${c}${c === mine ? ' is-mine' : ''}`);
    row.append(labEl('i', 'lab-m-dot'), labEl('span', 'lab-m-name', labNameOf(match, c)), labEl('b', 'lab-m-week', withCommas(taken.flips[c])),
      labEl('span', 'lab-m-pts', `${withCommas(taken.points[c])} pts`));
    box.appendChild(row);
  }
}
const LAB_MAP_WORDS = { Center: 'EBG', GreenHome: 'Green BL', BlueHome: 'Blue BL', RedHome: 'Red BL' };
const labView = (box, match, taken, mine) => ({ score: labScoreboard, bars: labBars, maps: labMaps })[labPrefs.win](box, match, taken, mine);

const LAB_CAP_NOTE = 'Camps, towers, keeps and castles taken.';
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

// 1: the 4th number, after the K/D.
function labCard(side, match, color, taken) {
  const stats = side.querySelector('.standing-side-stats');
  let cell = stats.querySelector('.lab-cap-cell');
  if (labPrefs.cap !== 'card') { if (cell) cell.remove(); stats.classList.remove('lab-four'); return; }
  if (!cell) {
    cell = buildStatsLine([['Captures', '–']]).firstChild;
    cell.classList.add('lab-cap-cell');
    appendStatKey(cell.querySelector('.stat-value'),
      labButton('lab-cap-btn', `Show captures of ${labNameOf(match, color)}`, match, (btn) => labOpenTeam(btn, color)));
    stats.appendChild(cell);
    stats.classList.add('lab-four');
  }
  const value = cell.querySelector('.stat-value');
  const text = taken ? formatCompact(taken.flips[color]) : '–';
  if (value.firstChild.data !== text) value.firstChild.data = text;
  value.classList.toggle('stat-leader', !!taken && labLeader(taken.flips) === color);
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
  const taken = labPrefs.cap === 'act' && labTaken(match);
  if (!taken) return;
  const part = labEl('div', 'lab-cap-part');
  box.insertBefore(part, box.querySelector('.activity-note'));
  labTitle(part, 'Captures');
  labView(part, match, taken, color);
}

function labRepaint() {
  if (typeof document.querySelectorAll !== 'function') return;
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
