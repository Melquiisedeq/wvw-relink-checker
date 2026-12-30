'use strict';
// LAB (never merged).
const LAB_KEY = 'wvw-lab-v1';
const LAB_VERSION = 1;          // bump when the defaults change: older saved choices are dropped
// One entry per control, in order. check: a toggle; radio: one of a few; button: an
// action (a "Simulate…" so the owner sees what a rare event looks like); section: a title.
const LAB_ITEMS = [
  { type: 'section', label: 'Captures of each team' },
  { type: 'radio', key: 'cap', label: 'Where', options: {
    card: '1 · A 4th number on the card', key: '2 · A key on the top of the tier', act: '3 · Inside the Activity window', off: 'Today (none)' }, value: 'card' },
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

const labTaken = (m) => { const e = latestTakenFor(m); return e && e.taken; };
const labMatchOf = (side) => popoverMatches.get(side.querySelector('.map-kd-btn'));
const labNameOf = (m, c) => getTeamName(matchTeamId(m, c));
const labPer = (t, c) => (t.flips[c] ? String(Math.round(t.points[c] / t.flips[c])) : '–');
const labLeader = (o) => {
  const top = Math.max(...COLORS.map((c) => o[c]));
  const at = COLORS.filter((c) => o[c] === top);
  return top > 0 && at.length === 1 ? at[0] : null;
};
const LAB_COLOR_WORD = { red: 'Red', blue: 'Blue', green: 'Green' };
const LAB_MAP_IDS = { 38: 'Center', 95: 'GreenHome', 96: 'BlueHome', 1099: 'RedHome' };

// The three teams side by side, each with its count, its points and the points a capture gave it.
function labTeamsTable(box, match, taken, mine) {
  box.appendChild(popSection('This week', [popCell('pop-bar-value', 'Captures'), popCell('lab-cap-pts', 'Points'), popCell('lab-cap-per', 'Each')]));
  for (const c of COLORS.slice().sort((a, b) => taken.flips[b] - taken.flips[a])) {
    const row = labEl('div', 'pop-bar-row lab-cap-row');
    if (c === mine) row.classList.add('is-mine');
    const name = labEl('span', 'pop-bar-label lab-cap-name', labNameOf(match, c));
    row.append(labEl('span', `lab-cap-dot own-${c}`), name, popCell('pop-bar-value', withCommas(taken.flips[c])),
      popCell('lab-cap-pts', withCommas(taken.points[c])), popCell('lab-cap-per', labPer(taken, c)));
    box.appendChild(row);
  }
}

// The last 30 minutes, map by map: how many each team took.
function labLastHalfHour(box, taken) {
  const head = COLORS.map((c) => popCell(`lab-cap-n lab-ink-${c}`, LAB_COLOR_WORD[c]));
  box.appendChild(popSection('Last 30 min', head));
  for (const type of MAP_ORDER) {
    const id = Object.keys(LAB_MAP_IDS).find((k) => LAB_MAP_IDS[k] === type);
    const by = taken.by[id] || { red: 0, blue: 0, green: 0 };
    const all = COLORS.reduce((a, c) => a + by[c], 0);
    const row = labEl('div', 'pop-bar-row');
    row.appendChild(popBarLabel(MAP_LABELS[type], MAP_LABEL_CLASS[type]));
    const track = labEl('span', 'pop-bar-track lab-cap-stack');
    for (const c of COLORS) {
      const part = labEl('span', `pop-bar-fill own-${c}`);
      part.style.width = `${all ? (by[c] / all) * 100 : 0}%`;
      track.appendChild(part);
    }
    row.appendChild(track);
    for (const c of COLORS) row.appendChild(popCell('lab-cap-n', String(by[c])));
    box.appendChild(row);
  }
}

const LAB_CAP_NOTE = 'Camps, towers, keeps and castles taken. "Each" is the points one capture gave: higher means bigger objectives.';
const labNothing = (box) => box.appendChild(popNote('No captures counted yet this week.'));

function labOpenTeam(btn, color) {
  const name = labNameOf(popoverMatches.get(btn), color);
  openFollowed(btn, `${name} captures`, (popover, shown) => {
    popHeader(popover, `${name} · Captures`);
    return popBody(popover, shown, (box, match) => {
      const taken = labTaken(match);
      if (!taken) { labNothing(box); return; }
      labTeamsTable(box, match, taken, color);
      labLastHalfHour(box, taken);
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
      labTeamsTable(box, match, taken, null);
      labLastHalfHour(box, taken);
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
  labTeamsTable(part, match, taken, color);
  part.querySelector('.pop-section-title').textContent = 'Captures';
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
