// LAB (never merged). The skirmish race on the tier's rows: neighbours in the skirmish under way
// within 5 % of the tier's highest skirmish score get a mark on their bar's row only (A chips,
// B spark, C swords, D none), and five prepared states (invented skirmish scores) to judge them by.
// Loaded just before js/boot.js. Everything the page shows goes through textContent.

const LAB_KEY = 'wvw-lab-v1';
const LAB_VERSION = 7;          // bump when the defaults change: older saved choices are dropped
// One entry per control, in order. radio: one of a few; section: a title.
// keep: false is never saved (a simulation never starts on a reload).
const LAB_STATES = { live: 'Live (real)', tight2: 'Tight for 2nd', tight1: 'Tight for 1st', close3: 'All three close', comfy: 'Comfortable', ending: 'Skirmish ending' };
const LAB_MARKS = { a: 'A · Chips', b: 'B · Spark', c: 'C · Swords', d: 'D · None (today)' };
const LAB_ITEMS = [
  { type: 'section', label: 'Race mark' },
  { type: 'radio', key: 'mark', label: 'On the bar of the teams in a close race', options: LAB_MARKS, value: 'a', block: true },
  { type: 'section', label: 'Skirmish state', simTag: true },
  { type: 'radio', key: 'state', label: 'State', options: LAB_STATES, value: 'live', block: true, keep: false },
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
      if (it.type === 'radio' && it.keep !== false && Object.prototype.hasOwnProperty.call(it.options, v[it.key])) p[it.key] = v[it.key];
    }
  } catch { /* storage off or corrupt: the defaults */ }
  return p;
}
const labPrefs = labReadPrefs();
function labSave() {
  const kept = { ...labPrefs };
  for (const it of LAB_ITEMS) if (it.keep === false) delete kept[it.key];
  try { localStorage.setItem(LAB_KEY, JSON.stringify({ v: LAB_VERSION, ...kept })); } catch { /* fine */ }
}
function labChanged() { labSave(); labPaintPanel(); labRepaint(); }

let labPanel = null;
function labStatus(text) {
  const s = labPanel && typeof labPanel.querySelector === 'function' && labPanel.querySelector('.lab-status');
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
    if (it.type === 'section') {
      const s = labEl('div', 'lab-section', it.label);
      if (it.simTag) s.appendChild(labEl('span', 'lab-simtag lab-sim-mark', 'simulated'));
      body.appendChild(s);
    }
    if (it.type === 'radio') {
      const fs = labEl('fieldset', `lab-radios${it.block ? ' lab-radios-col' : ''}`);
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
  if (!labPanel || typeof labPanel.querySelector !== 'function') return;
  const body = labPanel.querySelector('.lab-body');
  const toggle = labPanel.querySelector('.lab-toggle');
  body.hidden = !labPrefs.open;
  toggle.setAttribute('aria-expanded', labPrefs.open ? 'true' : 'false');
  toggle.textContent = labPrefs.open ? 'Lab ×' : 'Lab';
  for (const r of body.querySelectorAll('input[type=radio]')) r.checked = labPrefs[r.name.slice(4)] === r.value;
  const sim = labPanel.querySelector('.lab-sim-mark');
  if (sim) sim.hidden = labPrefs.state === 'live';
}

// ---- the page's real DOM only: the unit tests load this file with a stand-in DOM ----
const LAB_DOM = typeof MutationObserver === 'function';

// ---- the states: the last skirmish's scores rewritten from the real leader; week and VP untouched ----
// Each value is a share of the leader's score, by the team's place in the week's VP (0 = 1st).
const LAB_SHARES = {
  tight2: [0.788, 1, 0.8],     // the week's 2nd leads the skirmish easily; 3rd and 1st 1.2 % apart
  tight1: [0.972, 1, 0.74],    // the week's 1st and 2nd 2.8 % apart for the skirmish's 1st
  close3: [0.96, 0.98, 1],     // the three about 2 % apart, the week's order upside down
  comfy: [1, 0.7, 0.45],
  ending: [0.8, 1, 0.985],     // the week's 2nd and 3rd 1.5 % apart for the skirmish's 1st, minutes from its end
};
const labSimCache = new WeakMap();
function labMatch(m) {
  const st = labPrefs.state;
  const shares = LAB_SHARES[st];
  if (!shares || !m || typeof m !== 'object' || !Array.isArray(m.skirmishes) || !m.skirmishes.length
    || !m.victory_points || !matchIsLive(m)) return m;
  const hit = labSimCache.get(m);
  if (hit && hit.st === st) return hit.m;
  const sks = m.skirmishes.slice();
  const last = sks[sks.length - 1];
  if (!last || !last.scores) return m;
  const lead = Math.max(1000, ...COLORS.map((c) => Number(last.scores[c]) || 0));
  const rank = rankMatchByVictoryPoints(m);
  const byWeek = [...COLORS].sort((a, b) => rank[a] - rank[b]);
  const scores = {};
  byWeek.forEach((c, i) => { scores[c] = Math.round(lead * shares[i]); });
  sks[sks.length - 1] = { ...last, scores };
  const sim = { ...m, skirmishes: sks };
  labSimCache.set(m, { st, m: sim });
  return sim;
}

// ---- the race: neighbours in the skirmish within LAB_RACE_PCT of the tier's highest score ----
// The bars' % are of that same score, so a race is two bars whose % are at most 5 apart.
const LAB_RACE_PCT = 5;
const LAB_ORD = ['1st', '2nd', '3rd'];
// { colors, said } of the race in this match's skirmish under way, or null.
function labRace(m) {
  const sc = {};
  for (const c of COLORS) {
    const v = getSkirmishScore(m, c);
    if (v === null) return null;
    sc[c] = v;
  }
  const rank = rankMatchByVictoryPoints(m);
  const order = [...COLORS].sort((a, b) => sc[b] - sc[a] || rank[a] - rank[b]);
  const lead = sc[order[0]];
  if (!(lead > 0)) return null;
  const near = (a, b) => ((sc[a] - sc[b]) / lead) * 100 <= LAB_RACE_PCT;
  const [p1, p2, p3] = order;
  const top = near(p1, p2);
  const low = near(p2, p3);
  if (!top && !low) return null;
  if (top && low) return { colors: [p1, p2, p3], said: 'Close race between all three teams in this skirmish' };
  // A tie shares the higher place (js/highlights.js, hlSkirmishVp): the race is for that place.
  const a = top ? p1 : p2;
  const place = COLORS.filter((o) => sc[o] > sc[a]).length;
  return { colors: top ? [p1, p2] : [p2, p3], said: `Close race for ${LAB_ORD[place]} place in this skirmish` };
}

// ---- the marks, on .skirmish-bar-row only; kept from one paint to the next so a pulse is not started over ----
const LAB_MARK_PARTS = '.lab-race-said, .lab-spark, .lab-swords';
function labSpark() {
  const s = labEl('span', 'lab-spark');
  s.setAttribute('aria-hidden', 'true');
  s.appendChild(labEl('span', 'lab-spark-flash'));
  for (let i = 0; i < 4; i++) s.appendChild(labEl('span', `lab-spark-bit lab-spark-bit-${i}`));
  return s;
}
function labSwords() {
  const im = labEl('img', 'lab-swords');
  im.src = 'assets/icons/Event_Swords.webp';
  im.alt = '';
  im.width = 10;
  im.height = 10;
  return im;
}
function labMarkRow(row, said) {
  const mark = said ? labPrefs.mark : 'd';
  row.classList.toggle('lab-race', mark !== 'd');
  for (const k of Object.keys(LAB_MARKS)) row.classList.toggle(`lab-race-${k}`, mark === k);
  const fill = row.querySelector('.skirmish-bar-fill');
  const keep = new Set();
  if (mark !== 'd') {
    let sr = row.querySelector(':scope > .lab-race-said');
    if (!sr) { sr = labEl('span', 'sr-only lab-race-said'); row.appendChild(sr); }
    if (sr.textContent !== said) sr.textContent = said;
    keep.add(sr);
  }
  if (mark === 'b' && fill) {
    let sp = fill.querySelector(':scope > .lab-spark');
    if (!sp) { sp = labSpark(); fill.appendChild(sp); }
    keep.add(sp);
  }
  if (mark === 'c') {
    let sw = row.querySelector(':scope > .lab-swords');
    if (!sw) { sw = labSwords(); row.insertBefore(sw, row.querySelector(':scope > .skirmish-gain')); }
    keep.add(sw);
  }
  for (const e of row.querySelectorAll(LAB_MARK_PARTS)) if (!keep.has(e)) e.remove();
}
// Every mark's loop on one clock: a new one takes the oldest's time (the embers' loop moves them all on
// together after that, js/boot.js), so the two or three in a race pulse as one.
function labInStep() {
  if (!document.getAnimations) return;
  const ours = document.getAnimations().filter((a) => a.effect && a.effect.target
    && typeof a.animationName === 'string' && a.animationName.startsWith('lab-'));
  const t = Math.max(0, ...ours.map((a) => Number(a.currentTime) || 0));
  for (const a of ours) if (a.currentTime !== null && a.currentTime !== t) a.currentTime = t;
}
let labStepQueued = false;
// Hooked at the end of js/panels.js's paintSkirmishGainsOf: every render and patch of a live tier.
function labRaceMark(box, m) {
  if (!LAB_DOM || !box || typeof box.querySelectorAll !== 'function' || !m) return;
  const race = labRace(m);
  for (const side of box.querySelectorAll(':scope > .standing-side')) {
    const row = side.querySelector('.skirmish-bar-row');
    if (!row) continue;
    const c = sideColorOf(side);
    labMarkRow(row, race && race.colors.includes(c) ? race.said : '');
  }
  if (!labStepQueued) {
    labStepQueued = true;
    requestAnimationFrame(() => { labStepQueued = false; labInStep(); });
  }
}

// ---- after a change in the panel ----
// A new state draws the board again, through the page's own render; a new mark repaints the rows.
function labRerender() {
  for (const [grid, prefix] of [[standingsGridNA, '1-'], [standingsGridEU, '2-']]) {
    const ms = [...matchDataCache.values()].filter((m) => m && typeof m.id === 'string' && m.id.startsWith(prefix));
    if (!ms.length) continue;
    renderStandingsRegion(grid, ms);
    paintGuildFound(grid, false);
  }
  // paintHighlights skips a panel whose words have not changed.
  if (typeof paintHighlights === 'function') { hlSaid = ''; paintHighlights(); }
}
let labDrawnState = 'live';
function labRepaint() {
  if (!LAB_DOM) return;
  if (labPrefs.state !== labDrawnState) {
    labDrawnState = labPrefs.state;
    labRerender();
    labStatus(labPrefs.state === 'live' ? 'Real scores back.' : 'Simulated: invented skirmish scores in every live match; the week and its VP are real.');
  } else paintSkirmishGains();
}

labPanel = labBuildPanel();
labPaintPanel();
labRepaint();
