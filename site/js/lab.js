// LAB (never merged). The 149-0 lab: what the crest does when a search answer lands, once
// the trebuchet, its round, the break and the click shot are gone. Loaded just before
// js/boot.js. Everything the page shows goes through textContent. No hook in the site's
// scripts: startCharge, playFinale and onPointerDown are globals (js/trebuchet.js) called by
// name at the moment they run (js/search.js, js/boot.js), so they are wrapped here.
// Every effect but Today is CSS started in one go (no timers between its steps), so the
// cenario skill's --congela can stop it at any instant.

const LAB_KEY = 'wvw-lab-v1';
const LAB_VERSION = 1;

const LAB_FX = {
  today: { label: 'Today', ms: 0, says: 'trebuchet, round and break, click shot' },
  light: { label: 'Lights up', ms: 1900, says: 'the glow rises and fades, 1.9 s' },
  sheen: { label: 'Sheen', ms: 1900, says: 'one band of light across the crest, 1.9 s' },
  rim: { label: 'Rim pulse', ms: 1900, says: 'the rim lights twice, the card shines, 1.9 s' },
  settle: { label: 'Settle', ms: 2000, says: 'the crest sets down with sparks, holds 1 s, 2 s' },
  glint: { label: 'Glint', ms: 2100, says: 'the band crosses, the rim answers once, 2.1 s' },
};
const LAB_FX_NAMES = Object.keys(LAB_FX);
const labFxOptions = {};
for (const k of LAB_FX_NAMES) labFxOptions[k] = LAB_FX[k].label;

const LAB_ITEMS = [
  { type: 'section', label: 'Search answer' },
  { type: 'radio', key: 'fx', label: 'When the answer lands', value: 'today', options: labFxOptions },
  { type: 'button', label: 'Simulate search answer', sim: true, run: () => labSimulateAnswer() },
];

function labRepaint() {
  const html = typeof document !== 'undefined' && document.documentElement;
  if (!html || !html.classList || typeof html.classList.toggle !== 'function') return;
  html.classList.toggle('lab-no-treb', labPrefs.fx !== 'today');
}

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

// ---- the crest when the answer lands ------------------------------------------------------
let labFxTimer = 0;
let labFxParts = null;

// The shield's outline from index.html's crest (160×190 viewBox), for the rim.
const LAB_SHIELD = 'M10,10 H150 V95 C150,145 112,172 80,188 C48,172 10,145 10,95 Z';
function labFxBuild() {
  if (labFxParts || typeof impactOverlay === 'undefined' || !impactOverlay || !impactOverlay.querySelector) return labFxParts;
  const stack = impactOverlay.querySelector('.impact-stack');
  if (!stack) return null;
  const sheen = labEl('div', 'lab-crest-sheen');
  sheen.appendChild(labEl('i'));
  const ns = 'http://www.w3.org/2000/svg';
  const rim = document.createElementNS(ns, 'svg');
  rim.setAttribute('class', 'lab-crest-rim');
  rim.setAttribute('viewBox', '0 0 160 190');
  const path = document.createElementNS(ns, 'path');
  path.setAttribute('d', LAB_SHIELD);
  rim.appendChild(path);
  stack.append(sheen, rim);
  labFxParts = { sheen, rim };
  return labFxParts;
}

// Settle's sparks: the site's sparksFrom, given the crest's top edge, held back 120 ms more
// so they leave as the stack touches down (8 % of 2 s). Hidden until their flight starts:
// a spark's fill is `forwards`, so during the delay it would sit still at its start.
const LAB_SETTLE_SPARK_DELAY_S = 0.12;
function labSettleSparks(at) {
  if (typeof sparksFrom !== 'function') return;
  const s = parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--aim-s')) || 1;
  const w = 120 * s;
  const top = at.y - 89 * s;
  const before = new Set(document.querySelectorAll('.btn-spark'));
  sparksFrom({ getBoundingClientRect: () => ({ left: at.x - w / 2, top, width: w, height: 14 * s }) });
  for (const spark of document.querySelectorAll('.btn-spark')) {
    if (before.has(spark)) continue;
    spark.style.opacity = '0';
    spark.style.animationDelay = `${((parseFloat(spark.style.animationDelay) || 0) + LAB_SETTLE_SPARK_DELAY_S).toFixed(2)}s`;
  }
}

const LAB_FX_CLASSES = LAB_FX_NAMES.filter((k) => k !== 'today').map((k) => `lab-fx-${k}`);
function labCrest(mode) {
  if (typeof impactOverlay === 'undefined' || !impactOverlay || !impactOverlay.classList) return;
  labFxBuild();
  if (typeof paintCrestGlow === 'function') while (paintCrestGlow());
  const at = (typeof finaleTarget === 'function' && finaleTarget()) || { x: window.innerWidth / 2, y: window.innerHeight / 2 };
  clearTimeout(labFxTimer);
  impactOverlay.classList.remove('play', 'broken', 'lab-fx', ...LAB_FX_CLASSES);
  void impactOverlay.offsetWidth;
  impactOverlay.classList.add('lab-fx', `lab-fx-${mode}`);
  const card = typeof searchAnswer !== 'undefined' && searchAnswer.querySelector && searchAnswer.querySelector('.search-card');
  const cardShines = mode === 'rim' || mode === 'settle' || mode === 'glint';
  if (card) {
    card.classList.remove('lab-card-sheen', 'lab-card-sheen-late');
    void card.offsetWidth;
    if (cardShines) card.classList.add(mode === 'glint' ? 'lab-card-sheen-late' : 'lab-card-sheen');
  }
  if (mode === 'settle') labSettleSparks(at);
  labFxTimer = setTimeout(() => {
    impactOverlay.classList.remove('lab-fx', `lab-fx-${mode}`);
    if (card) card.classList.remove('lab-card-sheen', 'lab-card-sheen-late');
  }, LAB_FX[mode].ms);
}

const labOrig = {
  startCharge: typeof startCharge === 'function' ? startCharge : null,
  playFinale: typeof playFinale === 'function' ? playFinale : null,
  onPointerDown: typeof onPointerDown === 'function' ? onPointerDown : null,
};
if (labOrig.startCharge) startCharge = () => { if (labPrefs.fx === 'today') labOrig.startCharge(); };
if (labOrig.playFinale) playFinale = () => { if (labPrefs.fx === 'today') labOrig.playFinale(); else labCrest(labPrefs.fx); };
// The click shot is part of Today; a press on the panel never throws one.
if (labOrig.onPointerDown) {
  onPointerDown = (e) => {
    if (labPrefs.fx !== 'today') return;
    if (e.target && e.target.closest && e.target.closest('.lab-panel')) return;
    labOrig.onPointerDown(e);
  };
}

function labSimulateAnswer() {
  if (labPrefs.fx === 'today') {
    startCharge();
    setTimeout(() => playFinale(), 600);
  } else labCrest(labPrefs.fx);
  const f = LAB_FX[labPrefs.fx];
  labStatus(`Played: ${f.label} (${f.says}).`);
}

// ---- the panel ---------------------------------------------------------------------------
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
      if (it.sim) b.appendChild(labEl('span', 'lab-simtag', 'sim'));
      b.addEventListener('click', it.run);
      body.appendChild(b);
    }
    if (it.type === 'radio') {
      const fs = labEl('fieldset', 'lab-radios lab-radios-fx');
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
  for (const r of body.querySelectorAll('input[type=radio]')) r.checked = labPrefs[r.name.slice(4)] === r.value;
}

// The unit tests' fake DOM has no querySelector: the panel is the real page's only.
if (typeof document !== 'undefined' && document.body && typeof document.body.querySelector === 'function') {
  labPanel = labBuildPanel();
  labPaintPanel();
}
labRepaint();
