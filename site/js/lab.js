'use strict';
// LAB (never merged). The relink banner lab 152-0 (for card 151-1): the title of the season's last
// week (relinkWeek) without its spaced letters and its red-blue-green line, and the one-time shine of
// lab 151-0 (D8, D9) on the rebuild banner's Relink word. Hooks in js/relink.js: labTimes (simulated
// timestamps), labDecided (the simulated "resetting") and labBannerDrawn (restyles what
// updateRelinkBanner drew). "All banners" draws every simulated state through updateRelinkBanner
// itself and moves each drawing into a stack under the live banner. Everything shown goes through
// textContent; nothing here asks the network.

const LAB_KEY = 'wvw-lab-v1';
const LAB_VERSION = 8;
// The fake DOM of the unit tests has no MutationObserver: the hooks leave early there.
const labLive = typeof MutationObserver === 'function' && typeof document.createElement === 'function';

const H = 3600000;
const D = 24 * H;
const M = 60000;
// Offsets from the click, so the simulated time runs on. naR/euR: the next weekly reset; naA/euA:
// the relink proper (null: the timers have no assignment); lock: the season lockout. Measured on
// 13/12: the lockout closes 3d18h before NA's assignment and 3d10h before EU's (EU 8 h before NA).
const LAB_SIMS = {
  normal: { label: 'Normal', naR: 2 * D + 5 * H, euR: D + 21 * H, lock: 19 * D + 11 * H, naA: 23 * D + 5 * H, euA: 22 * D + 21 * H },
  na2h: { label: 'NA reset in 1h 42m (reset alone)', naR: H + 42 * M, euR: 6 * D + 17 * H + 42 * M, lock: 10 * D + 7 * H + 42 * M, naA: 14 * D + H + 42 * M, euA: 13 * D + 17 * H + 42 * M },
  naResetting: { label: 'NA resetting', naR: -2 * M, euR: 6 * D + 15 * H + 58 * M, lock: 10 * D + 5 * H + 58 * M, naA: 14 * D - 2 * M, euA: 13 * D + 15 * H + 58 * M, resetting: 'NA' },
  lock2dNa2h: { label: 'Lockout in 2d 10h + NA reset in 1h 42m', naR: H + 42 * M, euR: 6 * D + 17 * H + 42 * M, lock: 2 * D + 10 * H, naA: 7 * D + H + 42 * M, euA: 6 * D + 17 * H + 42 * M },
  lastCalm: { label: 'Last week, lockout calm (NA 3 min after reset)', naR: 6 * D + 23 * H + 57 * M, euR: 6 * D + 15 * H + 57 * M, lock: 3 * D + 5 * H + 57 * M, naA: 6 * D + 23 * H + 57 * M, euA: 6 * D + 15 * H + 57 * M },
  last3d: { label: 'Last week, lockout in 1d 6h', naR: 5 * D, euR: 4 * D + 16 * H, lock: D + 6 * H, naA: 5 * D, euA: 4 * D + 16 * H },
  // With the assignment ahead and the lockout past, decideRelinkBar says rebuild: "Locked until relink"
  // shows only while the timers have no assignment, and then the title is Next Reset.
  locked: { label: 'Lockout closed, assignment unknown (Locked until relink)', naR: 2 * D, euR: D + 16 * H, lock: -D - 18 * H, naA: null, euA: null },
  rebuild: { label: 'Relink (teams being rebuilt)', naR: 20 * H, euR: 12 * H, lock: -2 * D - 22 * H, naA: 20 * H, euA: 12 * H },
};
let labSim = null;   // { key, at }: not saved, a reload is live again

// The ready-made setups: the last week's title x the rebuild's effect.
const LAB_SETUPS = {
  today: { week: 'today', fx: 'none', tint: 'white' },
  A: { week: 'W1', fx: 'D8', tint: 'white' },
  B: { week: 'W2', fx: 'D9', tint: 'white' },
  C: { week: 'W3', fx: 'D8', tint: 'teams' },
  D: { week: 'W1', fx: 'D9', tint: 'teams' },
};

const LAB_ITEMS = [
  { type: 'section', label: 'Setup' },
  { type: 'radio', key: 'setup', label: 'Ready-made', value: 'A',
    options: {
      today: 'Today (main)',
      A: 'A · W1 swords both sides × D8 shine on the word',
      B: 'B · W2 accent title × D9 shine runs the lines',
      C: 'C · W3 team pips × D8 in the teams\' colours',
      D: 'D · W1 swords both sides × D9 in the teams\' colours',
      custom: 'Custom (fine-tune below)',
    } },
  { type: 'check', key: 'stack', label: 'All banners (stacked under the bar)', on: true },
  { type: 'button', label: 'Replay the shine', sim: 'replay', run: () => labReplay() },
  { type: 'section', label: 'Simulate' },
  ...Object.entries(LAB_SIMS).map(([key, s]) => ({ type: 'button', label: `Simulate: ${s.label}`, sim: key, run: () => labSimulate(key) })),
  { type: 'button', label: 'Live', sim: 'live', run: () => labSimulate(null) },
  { type: 'fold', label: 'Fine-tune' },
  { type: 'radio', key: 'week', label: 'Last week\'s title', value: 'W1', fine: true,
    options: { today: 'Today', W1: 'W1 · plain title, swords both sides', W2: 'W2 · accent title, one sword, primary time', W3: 'W3 · plain title, three team pips' } },
  { type: 'radio', key: 'fx', label: 'Rebuild: the Relink word', value: 'D8', fine: true,
    options: { none: 'Today (no shine)', D8: 'D8 · one shine on the word', D9: 'D9 · the shine runs the lines and the word' } },
  { type: 'radio', key: 'tint', label: 'Shine colour', value: 'white', fine: true,
    options: { white: 'White on a cyan word (as in 151-0)', teams: 'The teams\' colours on a white word' } },
];

const labEl = (tag, cls, text) => {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text !== undefined) e.textContent = text;
  return e;
};

function labReadPrefs() {
  const p = { open: false, fine: false };
  for (const it of LAB_ITEMS) if ('key' in it) p[it.key] = 'on' in it ? !!it.on : it.value;
  try {
    const v = JSON.parse(localStorage.getItem(LAB_KEY) || 'null');
    if (!v || v.v !== LAB_VERSION) return p;
    if (typeof v.open === 'boolean') p.open = v.open;
    if (typeof v.fine === 'boolean') p.fine = v.fine;
    for (const it of LAB_ITEMS) {
      if (!('key' in it)) continue;
      if ('on' in it && typeof v[it.key] === 'boolean') p[it.key] = v[it.key];
      if (it.options && Object.prototype.hasOwnProperty.call(it.options, v[it.key])) p[it.key] = v[it.key];
    }
  } catch { /* storage off or corrupt: the defaults */ }
  return p;
}
const labPrefs = labReadPrefs();
function labSave() {
  try { localStorage.setItem(LAB_KEY, JSON.stringify({ v: LAB_VERSION, ...labPrefs })); } catch { /* fine */ }
}
// What is drawn: the ready-made setup's, or the loose choices under "Custom".
function labLook() {
  return LAB_SETUPS[labPrefs.setup] || { week: labPrefs.week, fx: labPrefs.fx, tint: labPrefs.tint };
}
function labChanged() {
  labSave();
  labPaintPanel();
  labShineAt.clear();
  labRepaint();
}

let labPanel = null;
function labStatus(text) {
  const s = labPanel && typeof labPanel.querySelector === 'function' && labPanel.querySelector('.lab-status');
  if (s) s.textContent = text;
}

function labBuildPanel() {
  const root = labEl('div', 'lab-panel');
  root.addEventListener('click', (e) => e.stopPropagation());
  // The map pop-over marks every other child of <body> inert while it is open, the panel
  // included: a press then falls through to the backdrop and closes the pop-over.
  new MutationObserver(() => { if (root.inert) root.inert = false; })
    .observe(root, { attributes: true, attributeFilter: ['inert'] });
  const toggle = labEl('button', 'lab-toggle', 'Lab');
  toggle.type = 'button';
  toggle.setAttribute('aria-controls', 'lab-body');
  toggle.addEventListener('click', () => { labPrefs.open = !labPrefs.open; labSave(); labPaintPanel(); });
  const body = labEl('div', 'lab-body');
  body.id = 'lab-body';
  const head = labEl('div', 'lab-head');
  head.append(labEl('strong', null, 'Lab'), labEl('span', 'lab-muted', ' · relink banners, preview only'));
  body.appendChild(head);
  let into = body;
  for (const it of LAB_ITEMS) {
    if (it.type === 'section') into.appendChild(labEl('div', 'lab-section', it.label));
    if (it.type === 'fold') {
      const fb = labEl('button', 'lab-fold', it.label);
      fb.type = 'button';
      fb.addEventListener('click', () => { labPrefs.fine = !labPrefs.fine; labSave(); labPaintPanel(); });
      body.appendChild(fb);
      into = labEl('div', 'lab-fine');
      body.appendChild(into);
    }
    if (it.type === 'button') {
      const b = labEl('button', 'lab-btn', it.label);
      b.type = 'button';
      b.dataset.sim = it.sim;
      b.addEventListener('click', it.run);
      into.appendChild(b);
    }
    if (it.type === 'check') {
      const l = labEl('label', 'lab-check');
      const c = labEl('input');
      c.type = 'checkbox';
      c.dataset.toggle = it.key;
      c.addEventListener('change', () => { labPrefs[it.key] = c.checked; labChanged(); });
      l.append(c, ` ${it.label}`);
      into.appendChild(l);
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
        r.addEventListener('change', () => {
          if (!r.checked) return;
          // A ready-made setup fills the fine-tune; a fine-tune pick makes the setup Custom.
          if (it.key === 'setup' && LAB_SETUPS[k]) Object.assign(labPrefs, LAB_SETUPS[k]);
          if (it.fine) {
            if (LAB_SETUPS[labPrefs.setup]) Object.assign(labPrefs, LAB_SETUPS[labPrefs.setup]);
            labPrefs.setup = 'custom';
          }
          labPrefs[it.key] = k;
          labChanged();
        });
        rl.append(r, ` ${text}`);
        fs.appendChild(rl);
      }
      into.appendChild(fs);
    }
  }
  const status = labEl('p', 'lab-status');
  status.setAttribute('role', 'status');
  body.appendChild(status);
  root.append(body, toggle);
  // Out of the Tab order: un-inerted, the panel would be a way out of the map window's focus trap (map-keys.spec).
  for (const c of root.querySelectorAll('button, input')) c.tabIndex = -1;
  document.body.appendChild(root);
  return root;
}

function labPaintPanel() {
  if (!labPanel || !labLive) return;
  const body = labPanel.querySelector('.lab-body');
  const toggle = labPanel.querySelector('.lab-toggle');
  body.hidden = !labPrefs.open;
  toggle.setAttribute('aria-expanded', labPrefs.open ? 'true' : 'false');
  toggle.textContent = labPrefs.open ? 'Lab ×' : 'Lab';
  const fine = body.querySelector('.lab-fine');
  fine.hidden = !labPrefs.fine;
  body.querySelector('.lab-fold').textContent = `${labPrefs.fine ? '▾' : '▸'} Fine-tune`;
  const look = labLook();
  for (const c of body.querySelectorAll('input[data-toggle]')) c.checked = !!labPrefs[c.dataset.toggle];
  for (const r of body.querySelectorAll('input[type=radio]')) {
    const key = r.name.slice(4);
    r.checked = (key === 'setup' ? labPrefs.setup : look[key]) === r.value;
  }
  for (const b of body.querySelectorAll('button[data-sim]')) {
    if (b.dataset.sim === 'replay') continue;
    b.classList.toggle('is-on', labSim ? b.dataset.sim === labSim.key : b.dataset.sim === 'live');
  }
}

function labRepaint() {
  if (labLive && bannerMayDraw) updateRelinkBanner();
  if (labLive && !labPrefs.stack && labStackEl) { labStackEl.remove(); labStackEl = null; labStackItems.clear(); }
}

function labReplay() {
  labShineAt.clear();
  labStackAt = null;
  labRepaint();
  labStatus('The shine plays once more, on the live bar and in the stack.');
}

// ---- Simulation: the timestamps decideRelinkBar reads, never the page's globals ----
function labSimulate(key) {
  labSim = key ? { key, at: Date.now() - steadyClockLead } : null;
  labStatus(key ? `Simulating: ${LAB_SIMS[key].label}. Numbers are made up; the time runs from the click.` : 'Live data.');
  labPaintPanel();
  labRepaint();
}

function labTimes(t) {
  if (!labSim) return;
  const s = LAB_SIMS[labSim.key];
  const at = labSim.at;
  t.relinkNA = at + s.naR;
  t.relinkEU = at + s.euR;
  t.assignNA = s.naA === null ? null : at + s.naA;
  t.assignEU = s.euA === null ? null : at + s.euA;
  // The week that is ending started a week before its end.
  t.resetNA = at + s.naR - 7 * D;
  t.resetEU = at + s.euR - 7 * D;
  t.lockoutTime = at + s.lock;
  t.timersLoaded = true;
}

// regionResetting reads the real calendar, so "resetting" is set on the decision itself.
function labDecided(d) {
  if (!labSim || d.kind !== 'bar' || !LAB_SIMS[labSim.key].resetting) return;
  if (LAB_SIMS[labSim.key].resetting === 'NA') d.naResetting = true;
}

// The teams notice reads the real assignNA and asks /api/relink: never for a simulated rebuild.
if (labLive && typeof updateTeamsNotice === 'function') {
  const labRealNotice = updateTeamsNotice;
  updateTeamsNotice = (rebuilding) => labRealNotice(rebuilding && !labSim);
}

// ---- The banner, restyled after updateRelinkBanner drew it ----
const LAB_WEEKS = ['W1', 'W2', 'W3'];
const LAB_FX = ['D8', 'D9'];
let labCtx = 'live';
let labStackBusy = false;

function labBannerDrawn(d) {
  if (!labLive) return;
  const banner = relinkBanner;
  banner.classList.remove('lab-tint-teams', ...LAB_WEEKS.map((w) => `lab-wk-${w}`), ...LAB_FX.map((f) => `lab-fx-${f}`));
  if (labSim && labCtx === 'live') banner.appendChild(labEl('span', 'lab-simtag lab-banner-sim', 'simulated'));
  const look = labLook();
  const week = d.kind === 'bar' && d.relinkWeek ? banner.querySelector('.relink-week .relink-stat-title') : null;
  if (week && LAB_WEEKS.includes(look.week)) {
    banner.classList.add(`lab-wk-${look.week}`);
    if (look.week === 'W1') week.append(swordsIcon());
    if (look.week === 'W3') {
      const pips = labEl('span', 'lab-pips');
      pips.setAttribute('aria-hidden', 'true');
      pips.append(labEl('i', 'is-red'), labEl('i', 'is-blue'), labEl('i', 'is-green'));
      week.append(pips);
    }
  }
  const shineKey = labCtx === 'live' ? `live:${labSim ? labSim.key : 'real'}` : labCtx;
  if (d.kind === 'rebuild' && LAB_FX.includes(look.fx)) {
    banner.classList.add(`lab-fx-${look.fx}`);
    if (look.tint === 'teams') banner.classList.add('lab-tint-teams');
  } else {
    labShineAt.delete(shineKey);
  }
  if (labCtx !== 'live') return;
  labShine(banner, shineKey);
  if (!labStackBusy) labDrawStack();
}

// D8, D9: the shine crosses once on entering the rebuild. The banner is rebuilt every minute and
// on every simulation, so a redraw inside the crossing resumes it with a negative delay instead of
// starting over, and after it nothing plays again until the state is left (or "Replay").
const LAB_SHINE_MS = 1600;
const LAB_SWEEP_MS = 1900;
const LAB_BAND_PX = 72;
const labShineAt = new Map();
function labShine(banner, key) {
  const fx = LAB_FX.find((f) => banner.classList.contains(`lab-fx-${f}`));
  if (!fx) return;
  const now = performance.now();
  if (!labShineAt.has(key)) labShineAt.set(key, now);
  const gone = now - labShineAt.get(key);
  const word = banner.querySelector('.relink-word');
  const text = word && word.querySelector('.relink-word-text');
  if (!text) return;
  if (fx === 'D8') {
    if (gone < LAB_SHINE_MS) {
      text.classList.add('lab-shine');
      text.style.animationDelay = `${-gone}ms`;
    }
    return;
  }
  // D9: one band from the left rule's outer end, through the letters, to the right rule's. Each
  // part draws the band as its own background layer, placed in the rules' span, so the three read
  // as one movement; the rules also light up while it runs.
  if (gone >= LAB_SWEEP_MS || typeof text.animate !== 'function') return;
  const parts = [...word.children].filter((c) => !c.classList.contains('swords-icon'));
  const first = parts[0].getBoundingClientRect();
  const last = parts[parts.length - 1].getBoundingClientRect();
  const span = last.right - first.left;
  const timing = { duration: LAB_SWEEP_MS, delay: -gone, easing: 'cubic-bezier(.45,.05,.55,.95)' };
  for (const part of parts) {
    const left = part.getBoundingClientRect().left - first.left;
    part.classList.add('lab-band');
    part.animate([
      { backgroundPosition: `${-LAB_BAND_PX - left}px 0, 0 0` },
      { backgroundPosition: `${span - left}px 0, 0 0` },
    ], timing);
    if (part.classList.contains('relink-rule')) {
      part.animate([
        { filter: 'none' },
        { filter: 'brightness(1.6) drop-shadow(0 0 3px rgba(230,245,255,.85))', offset: .5 },
        { filter: 'none' },
      ], timing);
    }
  }
}

// ---- All banners: every simulated state drawn by updateRelinkBanner, moved into a stack ----
let labStackEl = null;
let labStackAt = null;
const labStackItems = new Map();

function labStackItem(key) {
  if (labStackItems.has(key)) return labStackItems.get(key);
  const item = labEl('div', 'lab-stack-item');
  item.appendChild(labEl('div', 'lab-stack-label', LAB_SIMS[key].label));
  const bar = labEl('div', 'relink-banner lab-stack-bar');
  item.appendChild(bar);
  labStackEl.appendChild(item);
  const entry = { item, bar };
  labStackItems.set(key, entry);
  return entry;
}

function labDrawStack() {
  if (!labPrefs.stack) return;
  if (!labStackEl) {
    labStackEl = labEl('div', 'lab-stack');
    labStackEl.setAttribute('aria-label', 'Lab: every banner state, simulated');
    labStackEl.appendChild(labEl('div', 'lab-stack-head', 'All banners · simulated, drawn by the page'));
    relinkBanner.after(labStackEl);
  }
  if (labStackAt === null) labStackAt = Date.now() - steadyClockLead;
  const saved = labSim;
  const drawn = [];
  labStackBusy = true;
  try {
    for (const key of Object.keys(LAB_SIMS)) {
      labSim = { key, at: labStackAt };
      labCtx = `stack:${key}`;
      updateRelinkBanner();
      const { bar } = labStackItem(key);
      // The same class list keeps the bar's own pulse (::before) running across the minute's redraw.
      bar.className = `${relinkBanner.className} lab-stack-bar`;
      bar.textContent = '';
      bar.append(...relinkBanner.childNodes);
      drawn.push([key, bar]);
    }
  } finally {
    labSim = saved;
    labCtx = 'live';
    updateRelinkBanner();
    labStackBusy = false;
  }
  // After the live bar is back: a layout read in between would restart its pulse.
  for (const [key, bar] of drawn) {
    labShine(bar, `stack:${key}`);
    labBeat(bar);
  }
}

// The rebuild's green beat sits on .relink-inner, new on every redraw: put it back in step with
// the red one on the bar (keepBeatInStep does this for the live bar).
function labBeat(bar) {
  if (!bar.classList.contains('is-rebuild') || !document.getAnimations) return;
  const inner = bar.querySelector('.relink-inner');
  let red = null;
  let green = null;
  for (const a of document.getAnimations()) {
    if (a.animationName !== 'rebuild-beat') continue;
    if (a.effect.target === bar && a.effect.pseudoElement === '::before') red = a;
    else if (a.effect.target === inner) green = a;
  }
  if (red && green && red.currentTime !== null) green.currentTime = red.currentTime;
}

if (labLive) {
  labPanel = labBuildPanel();
  labPaintPanel();
  labRepaint();
}
