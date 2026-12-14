'use strict';
// LAB (never merged). Lab 161-0 (card 144-5b): the explanations that today live only in a `title` (the
// banner's Next Reset / Next Relink and Season Lockout blocks, the tier arrows on the standings) opened by a
// tap or the keyboard, and the colour of the banner's region label ("NA ·"). Setups: Today (main), A "Tap the
// text", B "Info icon", C "Legend". Hooks: js/relink.js (labTimes, labDecided: the simulated states, from lab
// 152-0; labBannerCleared, labBannerDrawn: the banner was redrawn) and js/panels.js (labArrow: a tier arrow was
// built). Everything shown goes through textContent; nothing here asks the network.

const LAB_KEY = 'wvw-lab-v1';
const LAB_VERSION = 13;
// The fake DOM of the unit tests has no MutationObserver: the hooks leave early there.
const labLive = typeof MutationObserver === 'function' && typeof document.createElement === 'function'
  && typeof document.querySelector === 'function';

const H = 3600000;
const D = 24 * H;
const M = 60000;
// Offsets from the click, so the simulated time runs on (lab 152-0). naR/euR: the next weekly reset; naA/euA:
// the relink proper (null: the timers have no assignment); lock: the season lockout.
const LAB_SIMS = {
  normal: { label: 'Normal (lockout in 19 days)', naR: 2 * D + 5 * H, euR: D + 21 * H, lock: 19 * D + 11 * H, naA: 23 * D + 5 * H, euA: 22 * D + 21 * H },
  calm: { label: 'Lockout calm (4d 6h)', naR: 2 * D + 5 * H, euR: D + 21 * H, lock: 4 * D + 6 * H, naA: 8 * D + 5 * H, euA: 7 * D + 21 * H },
  lock3d: { label: 'Lockout in its last 3 days (2d 10h)', naR: 2 * D + 5 * H, euR: D + 21 * H, lock: 2 * D + 10 * H, naA: 6 * D + 5 * H, euA: 5 * D + 21 * H },
  na2h: { label: 'NA reset in 1h 42m (reset alone)', naR: H + 42 * M, euR: 6 * D + 17 * H + 42 * M, lock: 10 * D + 7 * H + 42 * M, naA: 14 * D + H + 42 * M, euA: 13 * D + 17 * H + 42 * M },
  lock3dNa2h: { label: 'Lockout in 2d 10h + NA reset in 1h 42m', naR: H + 42 * M, euR: 6 * D + 17 * H + 42 * M, lock: 2 * D + 10 * H, naA: 7 * D + H + 42 * M, euA: 6 * D + 17 * H + 42 * M },
  last3d: { label: 'Last week, lockout in 1d 6h', naR: 5 * D, euR: 4 * D + 16 * H, lock: D + 6 * H, naA: 5 * D, euA: 4 * D + 16 * H },
  lastCalm: { label: 'Last week, lockout calm', naR: 6 * D + 23 * H + 57 * M, euR: 6 * D + 15 * H + 57 * M, lock: 3 * D + 5 * H + 57 * M, naA: 6 * D + 23 * H + 57 * M, euA: 6 * D + 15 * H + 57 * M },
  locked: { label: 'Lockout closed (Locked until relink)', naR: 2 * D, euR: D + 16 * H, lock: -D - 18 * H, naA: null, euA: null },
  rebuild: { label: 'Relink (teams being rebuilt)', naR: 20 * H, euR: 12 * H, lock: -2 * D - 22 * H, naA: 20 * H, euA: 12 * H },
};
let labSim = null;   // { key, at }: not saved, a reload is live again

// The darkest grey on #8d97a6's hue that keeps 4.5:1 on the banner's lightest pixel behind the region
// labels and the titles both, so "Titles too" passes with it.
const LAB_NEEDED = '#98a1ae';
const LAB_COLOURS = { today: '#8d97a6', labels: '#a3adbb', needed: LAB_NEEDED };

const LAB_ITEMS = [
  { type: 'section', label: 'Setup' },
  { type: 'radio', key: 'setup', label: 'How the explanations open', value: 'A',
    options: {
      today: 'Today (main: mouse hover only)',
      A: 'A · Tap the text (no new mark)',
      B: 'B · Info icon beside the banner titles',
      C: 'C · Legend line under the standings',
    } },
  { type: 'section', label: 'Region label colour ("NA ·")' },
  { type: 'radio', key: 'colour', label: 'Colour', value: 'today',
    options: {
      today: `Today ${LAB_COLOURS.today}`,
      labels: `Score labels' grey ${LAB_COLOURS.labels}`,
      needed: `Lightest needed ${LAB_COLOURS.needed}`,
    } },
  { type: 'check', key: 'titles', label: 'Titles too ("Next Reset", "Season Lockout")', on: false },
  { type: 'section', label: 'Simulate' },
  ...Object.entries(LAB_SIMS).map(([key, s]) => ({ type: 'button', label: `Simulate: ${s.label}`, sim: key, run: () => labSimulate(key) })),
  { type: 'button', label: 'Back to live', sim: 'live', run: () => labSimulate(null) },
];

const labEl = (tag, cls, text) => {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text !== undefined) e.textContent = text;
  return e;
};

function labReadPrefs() {
  const p = { open: false };
  for (const it of LAB_ITEMS) if ('key' in it) p[it.key] = 'on' in it ? !!it.on : it.value;
  try {
    const v = JSON.parse(localStorage.getItem(LAB_KEY) || 'null');
    if (!v || v.v !== LAB_VERSION) return p;
    if (typeof v.open === 'boolean') p.open = v.open;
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
function labChanged() {
  labSave();
  labPaintPanel();
  labRepaint();
}

let labPanel = null;
function labStatus(text) {
  const s = labPanel && labPanel.querySelector('.lab-status');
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
  head.append(labEl('strong', null, 'Lab'), labEl('span', 'lab-muted', ' · tap explanations, preview only'));
  body.appendChild(head);
  for (const it of LAB_ITEMS) {
    if (it.type === 'section') body.appendChild(labEl('div', 'lab-section', it.label));
    if (it.type === 'button') {
      const b = labEl('button', 'lab-btn', it.label);
      b.type = 'button';
      b.dataset.sim = it.sim;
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
      fs.appendChild(labEl('legend', 'lab-sr-legend', it.label));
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
  // Out of the Tab order: un-inerted, the panel would be a way out of the map window's focus trap.
  for (const c of root.querySelectorAll('button, input')) c.tabIndex = -1;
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
  for (const b of body.querySelectorAll('button[data-sim]')) {
    b.classList.toggle('is-on', labSim ? b.dataset.sim === labSim.key : b.dataset.sim === 'live');
  }
  const html = document.documentElement;
  for (const s of ['today', 'A', 'B', 'C']) html.classList.toggle(`lab-set-${s}`, labPrefs.setup === s);
  for (const c of Object.keys(LAB_COLOURS)) html.classList.toggle(`lab-rc-${c}`, labPrefs.colour === c);
  html.classList.toggle('lab-titles', !!labPrefs.titles);
}

function labRepaint() {
  if (!labLive) return;
  labTipClose();
  for (const el of document.querySelectorAll('.movement-indicator')) labArrow(el);
  labLegend();
  if (bannerMayDraw) updateRelinkBanner();
}

// ---- Simulation: the timestamps decideRelinkBar reads, never the page's globals (lab 152-0) ----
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
  t.resetNA = at + s.naR - 7 * D;
  t.resetEU = at + s.euR - 7 * D;
  t.lockoutTime = at + s.lock;
  t.timersLoaded = true;
}

function labDecided() { /* no simulated "resetting" in this lab */ }

// The teams notice reads the real assignNA and asks /api/relink: never for a simulated rebuild.
if (labLive && typeof updateTeamsNotice === 'function') {
  const labRealNotice = updateTeamsNotice;
  updateTeamsNotice = (rebuilding) => labRealNotice(rebuilding && !labSim);
}

// ---- The toggletip ----
// One bubble for the page, opened by a tap, a click or Enter/Space on a target, closed by Esc, a press
// outside, the target losing focus, a second press, or the target leaving the page (the banner is redrawn
// every minute, a tier arrow when its standing changes). Read out through role="status", filled after the press.
// Positioned through the CSSOM (the CSP refuses style attributes and <style>, not el.style), over the page.
let labTipLive = null;
let labTipAnchor = null;

function labTipSetup() { return labPrefs.setup === 'today' ? null : labPrefs.setup; }

function labTipEnsure() {
  if (labTipLive) return labTipLive;
  labTipLive = labEl('div', 'lab-tip-live');
  labTipLive.setAttribute('role', 'status');
  document.body.appendChild(labTipLive);
  return labTipLive;
}

function labTipText(anchor) {
  const holder = anchor.classList.contains('lab-info') ? anchor.closest('.relink-stat') : anchor;
  return holder ? holder.title : '';
}

function labTipOpen(anchor) {
  const text = labTipText(anchor);
  if (!text) return;
  labTipClose();
  const live = labTipEnsure();
  const tip = labEl('div', 'lab-tip', text);
  live.appendChild(tip);
  labTipAnchor = anchor;
  anchor.setAttribute('aria-expanded', 'true');
  labTipPlace();
}

function labTipClose() {
  if (labTipAnchor) labTipAnchor.setAttribute('aria-expanded', 'false');
  labTipAnchor = null;
  if (labTipLive) labTipLive.textContent = '';
}

// Under the target (over it if there is no room below), centred on it, held 8 px inside the window.
function labTipPlace() {
  if (!labTipAnchor || !labTipLive) return;
  if (!labTipAnchor.isConnected) { labTipClose(); return; }
  const tip = labTipLive.firstChild;
  if (!tip) return;
  const box = labTipAnchor.getBoundingClientRect();
  const vw = document.documentElement.clientWidth;
  const vh = window.innerHeight;
  const w = tip.offsetWidth;
  const h = tip.offsetHeight;
  // Under the whole block, so the "i"'s bubble leaves the countdown in sight.
  const anchorBox = (labTipAnchor.closest('.relink-stat') || labTipAnchor).getBoundingClientRect();
  let left = box.left + box.width / 2 - w / 2;
  left = Math.max(8, Math.min(left, vw - w - 8));
  let top = anchorBox.bottom + 8;
  if (top + h > vh - 8 && anchorBox.top - h - 8 >= 8) top = anchorBox.top - h - 8;
  tip.style.left = `${Math.round(left)}px`;
  tip.style.top = `${Math.round(top)}px`;
}

function labTarget(node) {
  const setup = labTipSetup();
  if (!setup || !node || typeof node.closest !== 'function') return null;
  const t = node.closest('.lab-tip-target');
  return t && !t.closest('.lab-panel') ? t : null;
}

if (labLive) {
  document.addEventListener('click', (e) => {
    const t = labTarget(e.target);
    if (!t) return;
    if (labTipAnchor === t) labTipClose();
    else labTipOpen(t);
  });
  // Enter and Space on the targets that are not real buttons; a <button> makes its own click.
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') { if (labTipAnchor) { const a = labTipAnchor; labTipClose(); a.focus(); } return; }
    const t = labTarget(e.target);
    if (!t || t.tagName === 'BUTTON' || e.target !== t) return;
    if (e.key === 'Enter') { e.preventDefault(); t.click(); }
    if (e.key === ' ') e.preventDefault();
  });
  document.addEventListener('keyup', (e) => {
    const t = labTarget(e.target);
    if (t && t.tagName !== 'BUTTON' && e.target === t && e.key === ' ') t.click();
  });
  // A press anywhere else closes it; in capture, so a handler that stops propagation does not keep it open.
  document.addEventListener('pointerdown', (e) => {
    if (!labTipAnchor) return;
    if (labTipAnchor.contains(e.target) || (labTipLive && labTipLive.contains(e.target))) return;
    labTipClose();
  }, true);
  document.addEventListener('focusout', (e) => {
    if (!labTipAnchor || e.target !== labTipAnchor) return;
    if (e.relatedTarget && labTipLive && labTipLive.contains(e.relatedTarget)) return;
    labTipClose();
  });
  let labTipFrame = 0;
  const follow = () => {
    if (!labTipAnchor || labTipFrame) return;
    labTipFrame = requestAnimationFrame(() => { labTipFrame = 0; labTipPlace(); });
  };
  window.addEventListener('scroll', follow, { passive: true });
  window.addEventListener('resize', follow);
}

// ---- The targets ----
function labMakeTarget(el, on) {
  el.classList.toggle('lab-tip-target', on);
  if (on) {
    el.setAttribute('role', 'button');
    el.tabIndex = 0;
    el.setAttribute('aria-expanded', 'false');
  } else {
    el.removeAttribute('role');
    el.removeAttribute('tabindex');
    el.removeAttribute('aria-expanded');
  }
}

// A tier arrow, from js/panels.js: a target in A and B; C explains it in a line under the standings.
function labArrow(el) {
  if (!labLive) return;
  const on = (labPrefs.setup === 'A' || labPrefs.setup === 'B') && !!el.title;
  labMakeTarget(el, on);
  // A replaced arrow takes its bubble with it.
  queueMicrotask(() => { if (labTipAnchor && !labTipAnchor.isConnected) labTipClose(); });
}

function labBannerCleared() {
  if (labLive && labTipAnchor && relinkBanner.contains(labTipAnchor)) labTipClose();
}

function labBannerDrawn() {
  if (!labLive) return;
  if (labSim) relinkBanner.appendChild(labEl('span', 'lab-simtag lab-banner-sim', 'simulated'));
  const setup = labTipSetup();
  for (const stat of relinkBanner.querySelectorAll('.relink-stat[title]')) {
    labMakeTarget(stat, setup === 'A' || setup === 'C');
    if (setup !== 'B') continue;
    const title = stat.querySelector('.relink-stat-title');
    if (!title) continue;
    const name = stat.querySelector('.relink-week-text, .relink-stat-title-text');
    const label = (name || title).textContent.trim();
    const i = labEl('button', 'lab-info lab-tip-target');
    i.type = 'button';
    i.setAttribute('aria-label', `What is ${label.charAt(0)}${label.slice(1).toLowerCase()}?`);
    i.setAttribute('aria-expanded', 'false');
    (name || title).appendChild(i);
  }
}

// ---- C: one line under each region's standings ----
function labLegend() {
  for (const old of document.querySelectorAll('.lab-legend')) old.remove();
  if (labPrefs.setup !== 'C') return;
  for (const grid of document.querySelectorAll('#standingsGridNA, #standingsGridEU')) {
    const p = labEl('p', 'lab-legend');
    p.append(labEl('span', 'lab-legend-up', '▲'), ' moves up · ',
      labEl('span', 'lab-legend-down', '▼'), ' moves down at the next reset');
    grid.after(p);
  }
}

if (labLive) {
  labPanel = labBuildPanel();
  labPaintPanel();
  labRepaint();
}
