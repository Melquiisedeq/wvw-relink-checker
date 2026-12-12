// LAB (never merged). The 149-0 lab, round 3: the answer card's own effect, with the site's
// crest (the title's, cloned) inside it, large and behind the text, once the trebuchet, its
// round, the break and the click shot are gone. Loaded just before js/boot.js. Everything
// the page shows goes through textContent. No hook in the site's scripts: startCharge,
// playFinale and onPointerDown are globals (js/trebuchet.js) called by name at the moment
// they run (js/search.js, js/boot.js), so they are wrapped here.
// Each effect is started in one go (CSS classes and Web Animations, no timer between its
// steps), so the cenario skill's --congela can stop it at any instant.

const LAB_KEY = 'wvw-lab-v1';
const LAB_VERSION = 4;

// C (round 3's Crest light) and, beside it, C plus one thing each.
const LAB_FX = {
  today: { label: 'Today', says: 'trebuchet, round and break, click shot' },
  c: { label: 'C · Crest light', says: 'the light runs the edge once, the crest lights and settles; 1.1 s' },
  c1: { label: 'C1 · + shield rim', says: 'C, and the crest\'s own rim lights with the run; 1.1 s' },
  c2: { label: 'C2 · + sparks', says: 'C, and a few sparks off the crest as the lap closes; 1.7 s' },
  c3: { label: 'C3 · + sheen', says: 'C, then a sheen across the card through the crest; 1.8 s' },
  c4: { label: 'C4 · + glow', says: 'C, then the edge stays softly lit for a second and dims; 2 s' },
  c5: { label: 'C5 · + lock', says: 'C, and the whole edge flashes once as the lap closes, the crest with it; 1.5 s' },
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

// ---- the card when the answer lands -------------------------------------------------------
// Everything is inside the card, so it goes when the card closes or the next search clears it.
const LAB_FX_MODES = LAB_FX_NAMES.filter((k) => k !== 'today');
const LAB_SHIELD_PATH = 'M10,10 H150 V95 C150,145 112,172 80,188 C48,172 10,145 10,95 Z';

// The title's crest, without its <defs>: the gradients it names stay the title's (ids are
// document-wide), and a second copy would repeat the ids.
function labCrestClone() {
  const src = document.querySelector('.title-row > svg');
  if (!src) return null;
  const svg = src.cloneNode(true);
  for (const d of svg.querySelectorAll('defs')) d.remove();
  svg.removeAttribute('width');
  svg.removeAttribute('height');
  svg.setAttribute('class', 'lab-mark-crest');
  return svg;
}

// C1: the crest's outline alone, stroked with the title's rim gradient, over the faint crest.
function labRimSvg() {
  const ns = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(ns, 'svg');
  svg.setAttribute('viewBox', '0 0 160 190');
  svg.setAttribute('class', 'lab-mark-rim');
  svg.setAttribute('aria-hidden', 'true');
  const path = document.createElementNS(ns, 'path');
  path.setAttribute('d', LAB_SHIELD_PATH);
  path.setAttribute('fill', 'none');
  path.setAttribute('stroke', 'url(#crestrim)');
  path.setAttribute('stroke-width', '8');
  svg.appendChild(path);
  return svg;
}

// C2: the site's sparksFrom off the crest's top edge, as the lap closes. Its own sparks are
// removed by its 900 ms timer, before a 1 s delay is over: copies are kept instead, hidden
// until their flight starts (the fill is `forwards`), and taken away here.
const LAB_SPARKS_AT_S = 0.95;
const LAB_SPARKS_KEPT = 7;
function labLapSparks(mark) {
  if (typeof sparksFrom !== 'function') return;
  const r = mark.getBoundingClientRect();
  const before = new Set(document.querySelectorAll('.btn-spark'));
  sparksFrom({ getBoundingClientRect: () => ({ left: r.left + r.width * 0.25, top: r.top + 2, width: r.width * 0.5, height: 8 }) });
  let kept = 0;
  for (const spark of document.querySelectorAll('.btn-spark')) {
    if (before.has(spark)) continue;
    if (kept++ < LAB_SPARKS_KEPT) {
      const copy = spark.cloneNode(false);
      copy.style.opacity = '0';
      copy.style.animationDelay = `${((parseFloat(spark.style.animationDelay) || 0) + LAB_SPARKS_AT_S).toFixed(2)}s`;
      document.body.appendChild(copy);
      setTimeout(() => copy.remove(), 2000);
    }
    spark.remove();
  }
}

function labCardFx(mode) {
  const card = typeof searchAnswer !== 'undefined' && searchAnswer.querySelector && searchAnswer.querySelector('.search-card');
  if (!card) return false;
  for (const old of card.querySelectorAll('.lab-mark, .lab-mark-rim, .lab-card-band, .lab-card-run, .lab-card-glow')) old.remove();
  card.classList.remove('lab-card', 'lab-fx-light', ...LAB_FX_MODES.map((m) => `lab-v-${m}`));
  const crest = labCrestClone();
  if (!crest) return false;
  const mark = labEl('div', 'lab-mark');
  mark.setAttribute('aria-hidden', 'true');
  mark.appendChild(crest);
  const parts = [mark];
  if (mode === 'c1') parts.push(labRimSvg());
  card.prepend(...parts);
  for (const cls of ['lab-card-band', 'lab-card-run', 'lab-card-glow']) {
    const e = labEl('div', cls);
    e.setAttribute('aria-hidden', 'true');
    if (cls === 'lab-card-run') e.appendChild(labEl('i'));
    card.appendChild(e);
  }
  void card.offsetWidth;
  card.classList.add('lab-card', 'lab-fx-light', `lab-v-${mode}`);
  if (mode === 'c2') labLapSparks(mark);
  return true;
}

const labOrig = {
  startCharge: typeof startCharge === 'function' ? startCharge : null,
  playFinale: typeof playFinale === 'function' ? playFinale : null,
  onPointerDown: typeof onPointerDown === 'function' ? onPointerDown : null,
};
if (labOrig.startCharge) startCharge = () => { if (labPrefs.fx === 'today') labOrig.startCharge(); };
if (labOrig.playFinale) playFinale = () => { if (labPrefs.fx === 'today') labOrig.playFinale(); else labCardFx(labPrefs.fx); };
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
    labStatus(`Played: ${LAB_FX.today.label} (${LAB_FX.today.says}).`);
    return;
  }
  const f = LAB_FX[labPrefs.fx];
  labStatus(labCardFx(labPrefs.fx) ? `Played: ${f.label} (${f.says}).` : 'Check a guild first: this replays the effect on its card.');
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
