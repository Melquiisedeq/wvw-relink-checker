// LAB (never merged). The 149-0 lab, round 3: the answer card's own effect, with the site's
// crest (the title's, cloned) inside it, large and behind the text, once the trebuchet, its
// round, the break and the click shot are gone. Loaded just before js/boot.js. Everything
// the page shows goes through textContent. No hook in the site's scripts: startCharge,
// playFinale and onPointerDown are globals (js/trebuchet.js) called by name at the moment
// they run (js/search.js, js/boot.js), so they are wrapped here.
// Each effect is started in one go (CSS classes and Web Animations, no timer between its
// steps), so the cenario skill's --congela can stop it at any instant.

const LAB_KEY = 'wvw-lab-v1';
const LAB_VERSION = 3;

const LAB_FX = {
  today: { label: 'Today', says: 'trebuchet, round and break, click shot' },
  mark: { label: 'A · Watermark', says: 'the crest shows behind the text, a sheen crosses the card, it stays faint; 1 s' },
  shield: { label: 'B · From the shield', says: 'the card opens out of the crest\'s shape, the crest stays faint; 0.9 s' },
  light: { label: 'C · Crest light', says: 'a light in the crest\'s rim colours runs the edge once, the crest lights and settles; 1.1 s' },
  rise: { label: 'D · Rise', says: 'the card rises and the crest behind it rises further, lit, then settles; 0.8 s' },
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
const LAB_SHIELD_MS = 600;
const LAB_FX_MODES = LAB_FX_NAMES.filter((k) => k !== 'today');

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

// The crest's outline (index.html's 160x190 path, sampled) and, point for point, the card's
// rectangle: two polygons with the same vertices, so one interpolates into the other.
const LAB_SHIELD_PTS = [[10, 10], [80, 10], [150, 10], [150, 95], [140, 130], [118, 158], [80, 188], [42, 158], [20, 130], [10, 95]];
const LAB_RECT_PTS = [[0, 0], [0.5, 0], [1, 0], [1, 0.5], [1, 0.8], [1, 1], [0.5, 1], [0, 1], [0, 0.8], [0, 0.5]];
function labOpenFromShield(card) {
  if (typeof card.animate !== 'function') return;
  const w = card.offsetWidth;
  const h = card.offsetHeight;
  const k = (h * 0.9) / 190;
  const x0 = w / 2 - 80 * k;
  const y0 = h / 2 - 95 * k;
  const poly = (pts) => `polygon(${pts.map(([x, y]) => `${x.toFixed(1)}px ${y.toFixed(1)}px`).join(', ')})`;
  const from = poly(LAB_SHIELD_PTS.map(([x, y]) => [x0 + x * k, y0 + y * k]));
  const to = poly(LAB_RECT_PTS.map(([x, y]) => [x * w, y * h]));
  card.animate([{ clipPath: from }, { clipPath: to }], { duration: LAB_SHIELD_MS, easing: 'cubic-bezier(0.05,0.7,0.1,1)' });
}

function labCardFx(mode) {
  const card = typeof searchAnswer !== 'undefined' && searchAnswer.querySelector && searchAnswer.querySelector('.search-card');
  if (!card) return false;
  for (const old of card.querySelectorAll('.lab-mark, .lab-card-band, .lab-card-run')) old.remove();
  card.classList.remove('lab-card', ...LAB_FX_MODES.map((m) => `lab-fx-${m}`));
  const crest = labCrestClone();
  if (!crest) return false;
  const mark = labEl('div', 'lab-mark');
  mark.setAttribute('aria-hidden', 'true');
  mark.appendChild(crest);
  const band = labEl('div', 'lab-card-band');
  band.setAttribute('aria-hidden', 'true');
  const run = labEl('div', 'lab-card-run');
  run.setAttribute('aria-hidden', 'true');
  run.appendChild(labEl('i'));
  card.prepend(mark);
  card.append(band, run);
  void card.offsetWidth;
  card.classList.add('lab-card', `lab-fx-${mode}`);
  if (mode === 'shield') labOpenFromShield(card);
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
