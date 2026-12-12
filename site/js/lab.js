// LAB (never merged). The 149-0 lab, round 2: a small seal of the crest in the answer card's
// corner instead of the big crest over it, once the trebuchet, its round, the break and the
// click shot are gone. Loaded just before js/boot.js. Everything the page shows goes through
// textContent; the seal is a clone of the crest already in index.html. No hook in the site's
// scripts: startCharge, playFinale and onPointerDown are globals (js/trebuchet.js) called by
// name at the moment they run (js/search.js, js/boot.js), so they are wrapped here.
// Each effect is started in one go (CSS classes and Web Animations, no timer between its
// steps), so the cenario skill's --congela can stop it at any instant.

const LAB_KEY = 'wvw-lab-v1';
const LAB_VERSION = 2;

const LAB_FX = {
  today: { label: 'Today', says: 'trebuchet, round and break, click shot' },
  check: { label: 'A · From Check', says: 'the crest flies from Check to the card\'s corner, 450 ms' },
  stamp: { label: 'B · Stamp', says: 'the seal stamps in, the card\'s edge lights once, 400 ms' },
  sheen: { label: 'C · Seal sheen', says: 'the seal appears, a sheen crosses it, 900 ms' },
  card: { label: 'D · Card only', says: 'the card rises, the seal is still, the edge lights once, 400 ms' },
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

// ---- the seal when the answer lands -------------------------------------------------------
// The seal lives inside the card, so it goes when the card closes or the next search clears
// it. Where it sits (css/lab.css): left of the close button, above the tier, the one corner
// free of text at every width.
const LAB_FLIGHT_MS = 450;
const LAB_FLIGHT_EASE = 'cubic-bezier(0.05,0.7,0.1,1)';
const LAB_FLIGHT_FROM_PX = 40;
let labFlyer = null;

function labCrestClone() {
  const src = typeof impactOverlay !== 'undefined' && impactOverlay && impactOverlay.querySelector && impactOverlay.querySelector('.crest-half--l .impact-crest');
  if (!src) return null;
  const svg = src.cloneNode(true);
  svg.setAttribute('class', 'lab-seal-crest');
  return svg;
}

function labSeal(mode) {
  const card = typeof searchAnswer !== 'undefined' && searchAnswer.querySelector && searchAnswer.querySelector('.search-card');
  if (labFlyer) { labFlyer.remove(); labFlyer = null; }
  if (!card) return false;
  for (const old of card.querySelectorAll('.lab-seal, .lab-card-ring')) old.remove();
  card.classList.remove('lab-fx-check', 'lab-fx-stamp', 'lab-fx-sheen', 'lab-fx-card');
  const crest = labCrestClone();
  if (!crest) return false;
  const seal = labEl('div', 'lab-seal');
  seal.setAttribute('aria-hidden', 'true');
  seal.append(crest, labEl('i', 'lab-seal-band'));
  const ring = labEl('div', 'lab-card-ring');
  ring.setAttribute('aria-hidden', 'true');
  card.append(ring, seal);
  void card.offsetWidth;
  card.classList.add(`lab-fx-${mode}`);
  if (mode === 'check') labFly(seal);
  return true;
}

// FLIP: the flyer sits where the seal ends and starts from Check, LAB_FLIGHT_FROM_PX wide.
// Outside the card, whose overflow:hidden would cut the flight.
function labFly(seal) {
  const to = seal.getBoundingClientRect();
  const from = typeof runBtn !== 'undefined' && runBtn.getBoundingClientRect();
  if (!from || !to.width || typeof seal.animate !== 'function') return;
  const flyer = labEl('div', 'lab-seal-flyer');
  flyer.setAttribute('aria-hidden', 'true');
  flyer.appendChild(labCrestClone());
  Object.assign(flyer.style, { left: `${to.left}px`, top: `${to.top}px`, width: `${to.width}px`, height: `${to.height}px` });
  document.body.appendChild(flyer);
  const s = LAB_FLIGHT_FROM_PX / to.width;
  const dx = from.left + from.width / 2 - (to.left + to.width / 2);
  const dy = from.top + from.height / 2 - (to.top + to.height / 2);
  flyer.animate([
    { transform: `translate(${dx}px, ${dy}px) scale(${s})`, opacity: 0 },
    { opacity: 1, offset: 0.15 },
    { transform: 'none', opacity: 1 },
  ], { duration: LAB_FLIGHT_MS, easing: LAB_FLIGHT_EASE, fill: 'forwards' });
  labFlyer = flyer;
  setTimeout(() => { if (labFlyer === flyer) { flyer.remove(); labFlyer = null; } }, LAB_FLIGHT_MS + 50);
}

const labOrig = {
  startCharge: typeof startCharge === 'function' ? startCharge : null,
  playFinale: typeof playFinale === 'function' ? playFinale : null,
  onPointerDown: typeof onPointerDown === 'function' ? onPointerDown : null,
};
if (labOrig.startCharge) startCharge = () => { if (labPrefs.fx === 'today') labOrig.startCharge(); };
if (labOrig.playFinale) playFinale = () => { if (labPrefs.fx === 'today') labOrig.playFinale(); else labSeal(labPrefs.fx); };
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
  labStatus(labSeal(labPrefs.fx) ? `Played: ${f.label} (${f.says}).` : 'Check a guild first: this replays the effect on its card.');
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
