// LAB (never merged). The skirmish fight, seen as it stands now: designs for the Closest
// match's bar and for the tier's rows, and five prepared states (invented skirmish scores),
// for the owner to pick from on the preview.
// Loaded just before js/boot.js. Everything the page shows goes through textContent.

const LAB_KEY = 'wvw-lab-v1';
const LAB_VERSION = 4;          // bump when the defaults change: older saved choices are dropped
// One entry per control, in order. radio: one of a few; section: a title.
// keep: false is never saved (a simulation never starts on a reload).
const LAB_STATES = { live: 'Live (real)', tight2: 'Tight for 2nd', close3: 'All three close', comfy: 'Comfortable', ending: 'Skirmish ending' };
const LAB_ITEMS = [
  { type: 'section', label: 'Closest match · bar' },
  { type: 'radio', key: 'closest', label: 'Closest', options: { today: 'Today', zoom: 'Zoomed tug' }, value: 'zoom', block: true },
  { type: 'radio', key: 'barH', label: 'Bar height', options: { 6: '6 px (main)', 8: '8 px' }, value: '8' },
  { type: 'check', key: 'midMark', label: 'Middle mark (the 50 % line)', on: true, cls: true },
  { type: 'section', label: 'Tier · team rows' },
  { type: 'radio', key: 'tier', label: 'Tier', options: { today: 'Today', c: 'C · Skirmish fight' }, value: 'c', block: true },
  { type: 'radio', key: 'tone', label: 'Tone · the "+N VP"', options: { neutral: 'Neutral', team: 'Team tint' }, value: 'team' },
  { type: 'radio', key: 'mark', label: 'C · the mark', options: { word: 'Word', icon: 'Icon', under: 'Under' }, value: 'word' },
  { type: 'radio', key: 'markCol', label: 'C · mark colour', options: { grey: 'Grey', team: 'Team' }, value: 'grey' },
  { type: 'radio', key: 'thr', label: 'C · a fight within', options: { 3: '3 %', 5: '5 %', 10: '10 %' }, value: '5' },
  { type: 'section', label: 'State', simTag: true },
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
    if (it.type === 'section') {
      const s = labEl('div', 'lab-section', it.label);
      if (it.simTag) s.appendChild(labEl('span', 'lab-simtag lab-sim-mark', 'Simulated'));
      body.appendChild(s);
    }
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
  if (!labPanel) return;
  const body = labPanel.querySelector('.lab-body');
  const toggle = labPanel.querySelector('.lab-toggle');
  body.hidden = !labPrefs.open;
  toggle.setAttribute('aria-expanded', labPrefs.open ? 'true' : 'false');
  toggle.textContent = labPrefs.open ? 'Lab ×' : 'Lab';
  for (const c of body.querySelectorAll('input[data-toggle]')) c.checked = !!labPrefs[c.dataset.toggle];
  for (const r of body.querySelectorAll('input[type=radio]')) r.checked = labPrefs[r.name.slice(4)] === r.value;
  for (const it of LAB_ITEMS) if (it.cls) document.documentElement.classList.toggle(`lab-${it.key}`, !!labPrefs[it.key]);
  const sim = labPanel.querySelector('.lab-sim-mark');
  if (sim) sim.hidden = labPrefs.state === 'live';
}

// ---- the page's real DOM only: the unit tests load this file with a stand-in DOM ----
const LAB_DOM = typeof MutationObserver === 'function';

// ---- the states: the last skirmish's scores rewritten from the real leader; week and VP untouched ----
// Each value is a share of the leader's score, by the team's place in the week's VP (0 = 1st).
const LAB_SHARES = {
  tight2: [0.788, 1, 0.8],     // the week's 2nd leads the skirmish easily; 3rd and 1st 1.5 % apart
  close3: [0.96, 0.98, 1],     // the three about 2 % apart, the week's order upside down
  comfy: [1, 0.7, 0.45],
  ending: [0.8, 1, 0.985],     // the week's 2nd and 3rd 1.5 % apart for the skirmish's 1st: the Closest's pair tight at the end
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

// ---- Tier: the VP the place takes now, at the end of each bar ----
let labWaitTable = false;
function labGainEl(n, color) {
  const e = labEl('span', `lab-gain lab-gain-${color}`);
  e.append(labEl('span', 'lab-gain-n', `+${n}`), labEl('span', 'lab-gain-u', ' VP'));
  e.title = 'VP this skirmish gives the team in its place now';
  return e;
}
const labGrids = () => [standingsGridNA, standingsGridEU];
function labAfterStandings(grid) {
  if (!LAB_DOM || !grid || typeof grid.querySelectorAll !== 'function') return;
  for (const box of grid.querySelectorAll(':scope > .standing-match')) {
    for (const e of box.querySelectorAll('.lab-gain, .lab-step, .lab-c-mark')) e.remove();
    const real = matchDataCache.get(box.dataset.matchId);
    const m = real && labMatch(real);
    if (labPrefs.tier === 'c' && m && matchIsLive(m) && box.querySelector(':scope > .standing-side')) {
      const sk = labSk(m);
      if (sk) labPaintC(box, m, sk);
    }
  }
}

// ---- Tier · C · Skirmish fight: today's bars and their %, the "+N VP" (with no table, the place)
// at their end; each row in a close fight for a skirmish place gets its own mark, two neighbours
// in the skirmish's order being close when within the threshold of the larger of the two.
const LAB_ORD = ['1st', '2nd', '3rd'];
// The skirmish under way: scores, the order by them (a tie by the week's place), the VP each place takes.
function labSk(m) {
  const sk = m.skirmishes && m.skirmishes[m.skirmishes.length - 1];
  if (!sk) return null;
  const sc = {};
  for (const c of COLORS) {
    const v = getSkirmishScore(m, c);
    if (v === null) return null;
    sc[c] = v;
  }
  const rank = rankMatchByVictoryPoints(m);
  const order = [...COLORS].sort((a, b) => sc[b] - sc[a] || rank[a] - rank[b]);
  const lead = sc[order[0]];
  const place = Object.fromEntries(COLORS.map((c) => [c, COLORS.filter((o) => sc[o] > sc[c]).length]));
  let vp = null;
  if (typeof hlSkirmishVp === 'function' && typeof hlVpHolds === 'function') vp = hlVpHolds(m) ? hlSkirmishVp(m, sk, sc) : null;
  else labWaitTable = true;
  const step = (c) => LAB_ORD[place[c]];
  const pct = (c) => (lead > 0 ? (sc[c] / lead) * 100 : 0);
  return { id: sk.id, sc, order, place, step, pct, gain: vp };
}
// The rows are in the week's order; the fight is for a place in the skirmish, so every mark says so.
const LAB_FIGHT = {
  top: { word: 'Skirmish 1st', under: 'Close for 1st this skirmish', said: 'Close race for 1st place in this skirmish' },
  low: { word: 'Skirmish 2nd', under: 'Close for 2nd this skirmish', said: 'Close race for 2nd place in this skirmish' },
  all: { word: 'Skirmish 1st–3rd', under: 'All three close this skirmish', said: 'Close race between all three teams in this skirmish' },
};
function labMarkEl(f, kind, color) {
  const e = labEl(kind === 'under' ? 'div' : 'span', `lab-c-mark lab-c-${kind} lab-c-mark-${color}`);
  e.title = f.said;
  if (kind === 'under') { e.textContent = f.under; return e; }
  if (kind === 'icon') {
    const i = labEl('span', 'swords-icon');
    i.setAttribute('aria-hidden', 'true');
    e.appendChild(i);
  }
  const seen = labEl('span', null, f.word);
  seen.setAttribute('aria-hidden', 'true');
  e.append(seen, labEl('span', 'sr-only', f.said));
  return e;
}
function labPaintC(box, m, s) {
  const sides = {};
  for (const e of box.querySelectorAll(':scope > .standing-side')) sides[sideColorOf(e)] = e;
  for (const c of COLORS) {
    const row = sides[c] && sides[c].querySelector('.skirmish-bar-row');
    if (row) row.appendChild(s.gain ? labGainEl(s.gain[c], c) : labEl('span', 'lab-step', s.step(c)));
  }
  const thr = Number(labPrefs.thr) || 5;
  const near = (a, b) => { const hi = Math.max(s.sc[a], s.sc[b]); return hi > 0 && ((hi - Math.min(s.sc[a], s.sc[b])) / hi) * 100 <= thr; };
  const [p1, p2, p3] = s.order;
  const top = near(p1, p2);
  const low = near(p2, p3);
  if (!top && !low) return;
  const who = top && low ? [p1, p2, p3] : top ? [p1, p2] : [p2, p3];
  const f = LAB_FIGHT[top && low ? 'all' : top ? 'top' : 'low'];
  const kind = labPrefs.mark;
  for (const c of COLORS) {
    const row = sides[c] && sides[c].querySelector('.skirmish-bar-row');
    if (!row) continue;
    if (kind === 'under') {
      if (who.includes(c)) row.after(labMarkEl(f, kind, c));
      continue;
    }
    // Word and icon: the mark's room is kept in a row out of the fight, so the three bars stay on one scale.
    const mk = labMarkEl(f, kind, c);
    if (!who.includes(c)) mk.classList.add('lab-c-room');
    row.insertBefore(mk, row.querySelector('.lab-gain, .lab-step'));
  }
}

// ---- Closest: the bar of the pair only (hlSkBar), the rest of the tile as on main ----
// Zoomed tug: the split's distance from the middle times LAB_ZOOM, held inside LAB_ZOOM_CAP
// of the middle so neither colour ever fills the bar. At 10, the 5,055 × 5,030 case (a 0.25-point
// share off the middle) moves the split 2.5 % of the bar; the cap is reached at a 59 × 41 split.
const LAB_ZOOM = 10;
const LAB_ZOOM_CAP = 0.45;
function labEnds(c) {
  const top = labEl('span', 'hl-gain-ends');
  for (const x of [c.a, c.b]) top.appendChild(labEl('span', `hl-gain side-${x.color}`, `+${c.sk.vp[x.color]} VP`));
  return top;
}
function labSplit(c, shareA) {
  const box = labEl('span', `lab-split lab-split-zoom lab-bh-${labPrefs.barH}`);
  const bar = labEl('span', 'hl-split');
  for (const [x, share] of [[c.a, shareA], [c.b, 1 - shareA]]) {
    const seg = labEl('span', `hl-seg hl-dot-${x.color}${c.lead && c.lead !== x ? ' hl-seg-dim' : ''}`);
    seg.style.flexGrow = String(share);
    bar.appendChild(seg);
  }
  box.append(bar, labEl('span', 'lab-mid'));
  return box;
}
function labSkBar(c) {
  const d = labPrefs.closest;
  if (d === 'today' || !c.sk) return null;
  const sa = c.sk.sc[c.a.color];
  const sb = c.sk.sc[c.b.color];
  const share = sa + sb ? sa / (sa + sb) : 0.5;
  const wrap = labEl('span', `hl-gain-bar lab-cl lab-cl-${d}`);
  if (c.sk.vp) wrap.appendChild(labEnds(c));
  const off = Math.max(-LAB_ZOOM_CAP, Math.min(LAB_ZOOM_CAP, (share - 0.5) * LAB_ZOOM));
  wrap.appendChild(labSplit(c, 0.5 + off));
  const under = labEl('span', 'lab-under');
  for (const x of [c.a, c.b]) under.appendChild(labEl('span', `lab-under-n side-${x.color}`, hlNum(c.sk.sc[x.color])));
  wrap.appendChild(under);
  return wrap;
}
// Before the tile is built: the ending state's minutes; and the tier, drawn before js/highlights.js
// had the VP table, is drawn again now that it has it.
function labClosestTile(c) {
  if (labWaitTable) { labWaitTable = false; setTimeout(labPaintAll, 0); }
  if (c.sk && labPrefs.state === 'ending') c.sk.left = 2;
  return null;
}

// ---- after a change in the panel ----
function labPaintAll() {
  for (const g of labGrids()) labAfterStandings(g);
  // paintHighlights skips a panel whose words have not changed; a new bar alone changes none.
  if (typeof paintHighlights === 'function') { hlSaid = ''; paintHighlights(); }
}
// A new state draws the board again, through the page's own render.
function labRerender() {
  for (const [grid, prefix] of [[standingsGridNA, '1-'], [standingsGridEU, '2-']]) {
    const ms = [...matchDataCache.values()].filter((m) => m && typeof m.id === 'string' && m.id.startsWith(prefix));
    if (!ms.length) continue;
    renderStandingsRegion(grid, ms);
    paintGuildFound(grid, false);
  }
  labPaintAll();
}
let labDrawnState = 'live';
function labRepaint() {
  if (!LAB_DOM) return;
  const html = document.documentElement;
  html.classList.toggle('lab-t-c', labPrefs.tier === 'c');
  for (const key of ['tone', 'markCol']) {
    for (const k of Object.keys(LAB_ITEMS.find((it) => it.key === key).options)) html.classList.toggle(`lab-${key}-${k}`, labPrefs[key] === k);
  }
  if (labPrefs.state !== labDrawnState) {
    labDrawnState = labPrefs.state;
    labRerender();
    labStatus(labPrefs.state === 'live' ? 'Real scores back.' : 'Simulated: invented skirmish scores in every live match; the week and its VP are real.');
  } else labPaintAll();
}

labPanel = labBuildPanel();
labPaintPanel();
labRepaint();
