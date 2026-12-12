// LAB (never merged). The 111-2 lab: the team cards redrawn for a phone, the icons as
// buttons, the red K/D's ink, and the crest's effect without the trebuchet's round.
// Loaded just before js/boot.js. Everything the page shows goes through textContent.
// No hook in the site's scripts: startCharge, playFinale and onPointerDown are globals
// (js/trebuchet.js) called by name at the moment they run, so they are wrapped here.

const LAB_KEY = 'wvw-lab-v1';
const LAB_VERSION = 1;

const LAB_ITEMS = [
  { type: 'section', label: 'a · Team cards' },
  { type: 'radio', key: 'cards', label: 'Layout', value: 'today', options: {
    today: 'Today', grid: '1 · Three cells', icons: '2 · Icons and values', ladder: '3 · Today when wide, 1 when narrow',
  } },
  { type: 'radio', key: 'text', label: 'Text size (a phone set to larger text)', value: '100', options: {
    100: '100 %', 115: '115 %', 130: '130 %',
  } },
  { type: 'section', label: 'b · Icons' },
  { type: 'check', key: 'press', label: 'Icons look like buttons you press', on: false },
  { type: 'section', label: 'c · Red K/D' },
  { type: 'radio', key: 'kd', label: 'Ink (contrast on the brightest pixel behind it, any card)', value: 'today', options: {
    today: 'Today #fb6a68 · 3.4:1', a: '#fc9492 · 4.5:1', b: '#fda3a1 · 5.1:1',
  } },
  { type: 'section', label: 'd · Search answer effect' },
  { type: 'radio', key: 'fx', label: 'When the answer lands', value: 'today', options: {
    today: 'Today (round and break)', light: 'Lights up', sheen: 'Sheen', rim: 'Rim pulse',
  } },
  { type: 'check', key: 'shot', label: 'Click shot (mouse only; keeps the trebuchet on screen)', on: true },
  { type: 'button', label: 'Simulate search answer', run: () => labSimulateAnswer() },
];

function labRepaint() {
  const html = document.documentElement;
  if (!html || !html.classList || typeof html.classList.toggle !== 'function') return;
  for (const k of ['grid', 'icons', 'ladder']) html.classList.toggle(`lab-cards-${k}`, labPrefs.cards === k);
  for (const k of ['a', 'b']) html.classList.toggle(`lab-kd-${k}`, labPrefs.kd === k);
  html.classList.toggle('lab-press', !!labPrefs.press);
  // Outside Today the trebuchet goes, unless the click shot still needs its sling.
  html.classList.toggle('lab-no-treb', labPrefs.fx !== 'today' && !labPrefs.shot);
  if (html.style) html.style.fontSize = labPrefs.text === '100' ? '' : `${labPrefs.text}%`;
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

// ---- d: the crest without the round ------------------------------------------------------
const LAB_FX_MS = { light: 1900, sheen: 1900, rim: 1900 };
let labFxTimer = 0;
let labFxParts = null;

// The shield's outline from index.html's crest (160×190 viewBox), for the sheen's clip and the rim.
const LAB_SHIELD = 'M10,10 H150 V95 C150,145 112,172 80,188 C48,172 10,145 10,95 Z';
function labFxBuild() {
  if (labFxParts || typeof impactOverlay === 'undefined' || !impactOverlay.querySelector) return labFxParts;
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

function labCrest(mode) {
  if (typeof impactOverlay === 'undefined' || !impactOverlay.classList) return;
  labFxBuild();
  if (typeof paintCrestGlow === 'function') while (paintCrestGlow());
  if (typeof finaleTarget === 'function') finaleTarget();
  clearTimeout(labFxTimer);
  impactOverlay.classList.remove('play', 'broken', 'lab-fx', 'lab-fx-light', 'lab-fx-sheen', 'lab-fx-rim');
  void impactOverlay.offsetWidth;
  impactOverlay.classList.add('lab-fx', `lab-fx-${mode}`);
  const card = typeof searchAnswer !== 'undefined' && searchAnswer.querySelector && searchAnswer.querySelector('.search-card');
  if (card && mode === 'rim') {
    card.classList.remove('lab-card-sheen');
    void card.offsetWidth;
    card.classList.add('lab-card-sheen');
  }
  labFxTimer = setTimeout(() => {
    impactOverlay.classList.remove('lab-fx', `lab-fx-${mode}`);
    if (card) card.classList.remove('lab-card-sheen');
  }, LAB_FX_MS[mode]);
}

const labOrig = {
  startCharge: typeof startCharge === 'function' ? startCharge : null,
  playFinale: typeof playFinale === 'function' ? playFinale : null,
  onPointerDown: typeof onPointerDown === 'function' ? onPointerDown : null,
};
if (labOrig.startCharge) startCharge = () => { if (labPrefs.fx === 'today') labOrig.startCharge(); };
if (labOrig.playFinale) playFinale = () => { if (labPrefs.fx === 'today') labOrig.playFinale(); else labCrest(labPrefs.fx); };
if (labOrig.onPointerDown) onPointerDown = (e) => { if (labPrefs.shot && !(e.target && e.target.closest && e.target.closest('.lab-panel'))) labOrig.onPointerDown(e); };

function labSimulateAnswer() {
  if (labPrefs.fx === 'today') {
    startCharge();
    setTimeout(() => playFinale(), 600);
  } else labCrest(labPrefs.fx);
  labStatus(`Played: ${LAB_ITEMS.find((i) => i.key === 'fx').options[labPrefs.fx]}.`);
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
  if (!labPanel || typeof labPanel.querySelector !== 'function') return;
  const body = labPanel.querySelector('.lab-body');
  const toggle = labPanel.querySelector('.lab-toggle');
  if (!body || !toggle) return;
  body.hidden = !labPrefs.open;
  toggle.setAttribute('aria-expanded', labPrefs.open ? 'true' : 'false');
  toggle.textContent = labPrefs.open ? 'Lab ×' : 'Lab';
  for (const c of body.querySelectorAll('input[data-toggle]')) c.checked = !!labPrefs[c.dataset.toggle];
  for (const r of body.querySelectorAll('input[type=radio]')) r.checked = labPrefs[r.name.slice(4)] === r.value;
}

labPanel = labBuildPanel();
labPaintPanel();
labRepaint();
