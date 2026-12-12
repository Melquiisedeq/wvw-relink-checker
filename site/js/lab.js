// LAB (never merged). The 149-0 lab, round 5: the site's crest (the title's, cloned) appears
// on the answer card, the light runs the card's edge once, and the crest leaves, as the close
// of the search: the options differ in how it leaves. The card ends clean: every part the
// effect added is taken away once its animations are over. Loaded just before js/boot.js.
// Everything the page shows goes through textContent. No hook in the site's scripts:
// startCharge, playFinale and onPointerDown are globals (js/trebuchet.js) called by name at
// the moment they run (js/search.js, js/boot.js), so they are wrapped here.
// Each effect is started in one go (CSS classes, no timer between its steps), so the cenario
// skill's --congela can stop it at any instant.

const LAB_KEY = 'wvw-lab-v1';
const LAB_VERSION = 5;

// The crest appears (0.25 s), the light runs the edge (the lap closes near 1 s), and then:
const LAB_FX = {
  today: { label: 'Today', says: 'trebuchet, round and break, click shot' },
  fade: { label: 'Fade', says: 'the crest fades where it stands as the lap closes; 1.4 s' },
  rise: { label: 'Rise', says: 'the crest drifts up as it fades; 1.6 s' },
  glint: { label: 'Glint', says: 'the crest shrinks to its centre and goes out in a glint; 1.6 s' },
  sheen: { label: 'Sheen', says: 'a sheen crosses the card and takes the crest with it; 1.8 s' },
  edge: { label: 'Into the edge', says: 'the crest opens out and fades as the whole edge lights once; 1.6 s' },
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
// Everything is inside the card, so it also goes when the card closes or the next search clears it.
const LAB_FX_MODES = LAB_FX_NAMES.filter((k) => k !== 'today');
const LAB_PARTS = ['lab-card-run', 'lab-card-glow'];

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

function labCardClean(card) {
  for (const old of card.querySelectorAll('.lab-part')) old.remove();
  card.classList.remove('lab-card', 'lab-fx-light', ...LAB_FX_MODES.map((m) => `lab-v-${m}`));
}

// The crest never sits behind a line of text: the zone it lives in is masked with a hole
// round each line box, so the card's text keeps today's contrast while the crest is up. A
// hole is two soft-edged bands, one feathered across and one up and down, joined: the line
// itself is cut whole and the cut fades out round it. The mask is fixed on the zone; only the
// crest inside it moves.
const LAB_HOLE_CORE = 2;
const LAB_HOLE_FADE_X = 8;
const LAB_HOLE_FADE_Y = 5;
function labMaskText(zone, card) {
  const box = card.getBoundingClientRect();
  const layers = [['linear-gradient(#000 0 0)', '100% 100%', '0 0']];
  const px = (v) => `${v.toFixed(1)}px`;
  const walk = document.createTreeWalker(card, NodeFilter.SHOW_TEXT);
  for (let n; (n = walk.nextNode());) {
    if (!n.textContent.trim() || (n.parentElement && n.parentElement.closest('.lab-part'))) continue;
    const r = document.createRange();
    r.selectNodeContents(n);
    for (const b of r.getClientRects()) {
      if (!b.width || !b.height) continue;
      const x = b.left - box.left - LAB_HOLE_CORE, y = b.top - box.top - LAB_HOLE_CORE;
      const w = b.width + 2 * LAB_HOLE_CORE, h = b.height + 2 * LAB_HOLE_CORE;
      const fx = LAB_HOLE_FADE_X, fy = LAB_HOLE_FADE_Y;
      layers.push([`linear-gradient(90deg,transparent,#000 ${fx}px,#000 calc(100% - ${fx}px),transparent)`, `${px(w + 2 * fx)} ${px(h)}`, `${px(x - fx)} ${px(y)}`]);
      layers.push([`linear-gradient(180deg,transparent,#000 ${fy}px,#000 calc(100% - ${fy}px),transparent)`, `${px(w)} ${px(h + 2 * fy)}`, `${px(x)} ${px(y - fy)}`]);
    }
  }
  if (layers.length < 2) return;
  zone.style.setProperty('mask-image', layers.map((l) => l[0]).join(','));
  zone.style.setProperty('mask-size', layers.map((l) => l[1]).join(','));
  zone.style.setProperty('mask-position', layers.map((l) => l[2]).join(','));
  zone.style.setProperty('mask-repeat', 'no-repeat');
  // The full layer on top, cut by the union of the holes below it.
  zone.style.setProperty('mask-composite', layers.map((l, i) => (i ? 'add' : 'exclude')).join(','));
}

function labCardFx(mode) {
  const card = typeof searchAnswer !== 'undefined' && searchAnswer.querySelector && searchAnswer.querySelector('.search-card');
  if (!card) return false;
  labCardClean(card);
  const crest = labCrestClone();
  if (!crest) return false;
  const zone = labEl('div', 'lab-part lab-crest-zone');
  zone.setAttribute('aria-hidden', 'true');
  const mark = labEl('div', 'lab-mark');
  mark.appendChild(crest);
  zone.appendChild(mark);
  if (mode === 'glint') zone.appendChild(labEl('div', 'lab-card-glint'));
  if (mode === 'sheen') zone.appendChild(labEl('div', 'lab-card-band'));
  labMaskText(zone, card);
  card.prepend(zone);
  for (const cls of LAB_PARTS) {
    const e = labEl('div', `lab-part ${cls}`);
    e.setAttribute('aria-hidden', 'true');
    if (cls === 'lab-card-run') e.appendChild(labEl('i'));
    card.appendChild(e);
  }
  void card.offsetWidth;
  card.classList.add('lab-card', 'lab-fx-light', `lab-v-${mode}`);
  // The close: once every animation of the parts is over, the card is as the site left it.
  if (typeof card.getAnimations === 'function') {
    const runs = card.getAnimations({ subtree: true })
      .filter((a) => a.effect && a.effect.target && a.effect.target.closest && a.effect.target.closest('.lab-part'));
    Promise.all(runs.map((a) => a.finished)).then(() => { if (mark.isConnected) labCardClean(card); }, () => {});
  }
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
