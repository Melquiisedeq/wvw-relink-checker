// LAB (never merged). The map board's hover preview and the "this can be pressed" signals, side by
// side for the owner to choose. Loaded just before js/boot.js; js/maps.js hands the open popover's
// board to labBoardHook. Everything the page shows goes through textContent.

const LAB_KEY = 'wvw-lab-v1';
const LAB_VERSION = 1;          // bump when the defaults change: older saved choices are dropped
const LAB_SETUPS = {
  today: 'Today (no signals)',
  quiet: '1 · Quiet',
  once: '2 · Show once (recommended)',
  stuck: '3 · Only for who did not find it',
};
const LAB_ITEMS = [
  { type: 'section', label: 'Hover preview (mouse only)' },
  { type: 'check', key: 'preview', label: 'Pointing at the board previews the map', on: true },
  { type: 'radio', key: 'delay', label: 'Delay', options: { d0: '0 ms', d120: '120 ms' }, value: 'd0' },
  { type: 'radio', key: 'empty', label: 'None on this map', options: { dim: 'Dim all', skip: 'Show nothing' }, value: 'dim' },
  { type: 'check', key: 'bar', label: 'The score bar follows the preview', on: true },
  { type: 'section', label: 'Setup' },
  { type: 'radio', key: 'setup', label: 'Setup', options: LAB_SETUPS, value: 'once', block: true },
  { type: 'section', label: 'Fine tuning' },
  { type: 'check', key: 'tip', label: 'Line under the board (setups 2 and 3)', on: true },
  { type: 'radio', key: 'hint', label: 'Board hint', options: { self: 'Row picks itself', ghost: 'Ghost tap', ring: 'Ring' }, value: 'self' },
  { type: 'radio', key: 'cardSign', label: 'Card icons', options: { ring: 'Ring', pulse: 'Pulse 10%' }, value: 'ring' },
  { type: 'radio', key: 'scope', label: 'Once per', options: { device: 'Device', session: 'Session' }, value: 'device' },
  { type: 'button', label: 'Simulate first visit', run: () => labFirstVisit() },
];

const labEl = (tag, cls, text) => {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text !== undefined) e.textContent = text;
  return e;
};

function labReadPrefs() {
  const p = { open: false, seen: {} };
  for (const it of LAB_ITEMS) if ('key' in it) p[it.key] = it.type === 'check' ? !!it.on : it.value;
  try {
    const v = JSON.parse(localStorage.getItem(LAB_KEY) || 'null');
    if (!v || v.v !== LAB_VERSION) return p;
    if (typeof v.open === 'boolean') p.open = v.open;
    if (v.seen && typeof v.seen === 'object') p.seen = v.seen;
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

// ---- "seen" flags: played (the board hint played), used (the board was picked), cards (a card's
// pop-over was opened), hintBoard / hintCards (setup 3's timed hint, once per session always).
let labSessionSeen = {};
try { labSessionSeen = JSON.parse(sessionStorage.getItem(LAB_KEY) || '{}') || {}; } catch { /* fine */ }
function labSeen(name) {
  if (name.startsWith('hint') || labPrefs.scope === 'session') return !!labSessionSeen[name];
  return !!labPrefs.seen[name];
}
function labMark(name) {
  labSessionSeen[name] = true;
  try { sessionStorage.setItem(LAB_KEY, JSON.stringify(labSessionSeen)); } catch { /* fine */ }
  if (!name.startsWith('hint')) { labPrefs.seen[name] = true; labSave(); }
}
function labFirstVisit() {
  labPrefs.seen = {};
  labSessionSeen = {};
  try { sessionStorage.removeItem(LAB_KEY); } catch { /* fine */ }
  labSave();
  labCardsSeenNow.clear();
  labStatus('First visit: hints armed again.');
  labRepaint();
  if (labBoardNow) labBoardArm(labBoardNow);
  labCardsScan();
}

const labSet = () => labPrefs.setup;
const labHas = (...s) => s.includes(labSet());
const labMouse = typeof matchMedia === 'function' ? matchMedia('(hover:hover)') : { matches: false };

function labChanged() { labSave(); labPaintPanel(); labRepaint(); }
function labRepaint() {
  if (!document.documentElement || !document.documentElement.classList) return;
  const c = document.documentElement.classList;
  const quietOn = !labHas('today');
  c.toggle('lab-dots', quietOn);
  c.toggle('lab-press', quietOn);
  c.toggle('lab-hoveronly', quietOn);
  c.toggle('lab-bigicons', quietOn);
  if (labBoardNow) labTipPaint(labBoardNow);
}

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
      const fs = labEl('fieldset', it.block ? 'lab-radios lab-radios-col' : 'lab-radios lab-radios-block');
      fs.appendChild(labEl('legend', it.block ? 'lab-sr-legend' : null, it.label));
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
}

// ---- the board ---------------------------------------------------------------
// api: { board, popover, spotlight, pick(), map(), plot() } from js/maps.js.
let labBoardNow = null;
const labSpecOf = (el) => ({ color: el.dataset.focusColor || null, type: el.dataset.focusType || null });
const labKeyOf = (s) => `${s.color || ''}|${s.type || ''}`;

function labBoardHook(api) {
  if (!api || !api.board || typeof api.board.addEventListener !== 'function') return;
  labBoardNow = api;
  labHover(api);
  labBoardArm(api);
  // A board pick is the first use: the tip and every later hint go.
  api.board.addEventListener('click', (e) => {
    if (!e.target.closest || !e.target.closest('[data-focus-color], [data-focus-type]')) return;
    labDemoStop(api);
    if (!labSeen('used')) { labMark('used'); labTipPaint(api); }
  }, true);
  api.popover.addEventListener('pointerdown', () => labDemoStop(api), true);
  api.popover.addEventListener('keydown', () => labDemoStop(api), true);
  if (typeof MutationObserver === 'function') {
    // paintMapBoard empties the board on every refresh; the tip goes back at its end.
    new MutationObserver(() => labTipPaint(api)).observe(api.board, { childList: true });
  }
}

// The preview: what a click on the element under the mouse would pick, lit while it is there.
// spotlight() is the site's own path for a pointed-at chip; letting go puts the pick back.
function labHover(api) {
  let el = null;          // the board element previewed
  let key = '';
  let skip = '';          // the key just clicked: no preview on it until the mouse moves off it
  let timer = 0;
  const end = () => {
    clearTimeout(timer);
    if (el) api.spotlight(null, { el });
    el = null;
    key = '';
  };
  const show = (target, k) => {
    const spec = labSpecOf(target);
    el = target;
    key = k;
    api.spotlight(spec, { el: target });
    const plot = api.plot();
    if (!plot) return;
    if (labPrefs.empty === 'skip' && !plot.querySelector('.wvw-marker.is-lit')) { api.spotlight(null, { el: target }); return; }
    if (labPrefs.bar && spec.color) plot.dataset.focusTeam = spec.color;
  };
  api.board.addEventListener('pointermove', (e) => {
    if (!labPrefs.preview || !labMouse.matches || e.pointerType !== 'mouse') return;
    const t = e.target.closest && e.target.closest('[data-focus-color], [data-focus-type]');
    const k = t && api.board.contains(t) ? labKeyOf(labSpecOf(t)) : '';
    if (k !== skip) skip = '';
    if (k === key && (!el || el.isConnected)) return;
    end();
    if (!k || k === skip) return;
    const ms = labPrefs.delay === 'd120' ? 120 : 0;
    if (!ms) show(t, k);
    else { key = k; timer = setTimeout(() => { if (t.isConnected) show(t, k); }, ms); }
  });
  api.board.addEventListener('pointerleave', () => { skip = ''; end(); });
  api.board.addEventListener('click', (e) => {
    const t = e.target.closest && e.target.closest('[data-focus-color], [data-focus-type]');
    if (!t) return;
    clearTimeout(timer);
    el = null;
    skip = labKeyOf(labSpecOf(t));
    key = skip;
  }, true);
}

// ---- the tip under the board (setups 2 and 3) ------------------------------------
let labTipFor = null;   // the board whose setup-3 hint has fired: the tip shows with it
function labTipPaint(api) {
  const b = api.board;
  if (typeof b.querySelector !== 'function') return;
  const want = labPrefs.tip && !labSeen('used') && !b.hidden
    && (labHas('once') || (labHas('stuck') && labTipFor === b));
  const old = b.querySelector('.lab-tip');
  if (!want) { if (old) old.remove(); return; }
  if (old && old === b.lastElementChild) return;
  const p = old || labEl('p', 'lab-tip', `${labMouse.matches ? 'Click' : 'Tap'} a team or an icon to show it on the map`);
  b.appendChild(p);
}

// ---- the board hint ---------------------------------------------------------------
let labHintTimer = 0;
let labDemo = null;     // { row, timers } while a demonstration plays
function labBoardArm(api) {
  clearTimeout(labHintTimer);
  labTipFor = null;
  labTipPaint(api);
  if (labHas('once') && !labSeen('played')) labWhenReady(api, 400, () => { labMark('played'); labBoardHint(api); });
  if (labHas('stuck') && !labSeen('used') && !labSeen('hintBoard')) {
    // Nothing for 8 s; a board touched before that cancels it (the click marks "used").
    labWhenReady(api, 8000, () => {
      if (labSeen('used') || !labHas('stuck')) return;
      labMark('hintBoard');
      labTipFor = api.board;
      labTipPaint(api);
      labBoardHint(api);
    });
  }
}

// Waits for the board and the map to be on screen (the map's sectors arrive after the popover opens).
function labWhenReady(api, delay, run) {
  const t0 = Date.now();
  const tick = () => {
    if (!api.popover.isConnected) return;
    const row = api.board.querySelector('.wvw-board-row[data-focus-color]');
    if (api.plot() && row && !api.board.hidden && api.board.offsetParent !== null) {
      labHintTimer = setTimeout(() => { if (api.popover.isConnected && labBoardNow === api) run(); }, delay);
      return;
    }
    if (Date.now() - t0 < 15000) labHintTimer = setTimeout(tick, 250);
  };
  tick();
}

function labBoardHint(api) {
  const row = api.board.querySelector('.wvw-board-row[data-focus-color]');
  if (!row) return;
  if (labPrefs.hint === 'ring') {
    const cells = [...row.querySelectorAll('.wvw-board-cell:not(.is-none)')];
    cells.forEach((c, i) => setTimeout(() => labRing(c, 'lab-ring-board'), i * 90));
    return;
  }
  if (labPrefs.hint === 'ghost') {
    const name = row.querySelector('.wvw-board-team');
    if (name) labGhost(name);
    labDemo = { row, timers: [setTimeout(() => labDemoPlay(api, row), 420)] };
    return;
  }
  labDemoPlay(api, row);
}

// The first row picks itself for about a second and lets go: the colour, the bar, the map.
function labDemoPlay(api, row) {
  if (!row.isConnected || api.pick()) return;
  const spec = { color: row.dataset.focusColor, type: null };
  const timers = labDemo ? labDemo.timers : [];
  labDemo = { row, timers };
  row.classList.add('lab-selfpick');
  api.spotlight(spec, { el: row });
  const plot = api.plot();
  if (plot) plot.dataset.focusTeam = spec.color;
  timers.push(setTimeout(() => labDemoStop(api), 1100));
}
function labDemoStop(api) {
  if (!labDemo) return;
  const { row, timers } = labDemo;
  labDemo = null;
  for (const t of timers) clearTimeout(t);
  row.classList.remove('lab-selfpick');
  row.classList.add('lab-selfpick-out');
  setTimeout(() => row.classList.remove('lab-selfpick-out'), 400);
  api.spotlight(null, { el: row });
}

function labGhost(target) {
  const g = labEl('span', 'lab-ghost');
  g.setAttribute('aria-hidden', 'true');
  target.parentElement.classList.add('lab-ringhost');
  target.parentElement.appendChild(g);
  setTimeout(() => g.remove(), 1700);
}

// One cyan ring that grows out of el and fades, once.
function labRing(el, cls) {
  if (!el.isConnected) return;
  const r = labEl('span', `lab-ring ${cls}`);
  r.setAttribute('aria-hidden', 'true');
  el.classList.add('lab-ringhost');
  el.appendChild(r);
  setTimeout(() => r.remove(), 900);
}

// ---- the cards' icons (setups 2 and 3) ----------------------------------------------
const labCardsSeenNow = new Set();   // cards already signalled this page load
let labCardsIo = null;
let labCardsTimer = 0;
function labCardOf(btn) { return btn.closest('.standing-side') || btn.parentElement; }
function labCardsSign(btns) {
  btns.forEach((b, i) => setTimeout(() => {
    if (labPrefs.cardSign === 'pulse') {
      b.classList.remove('lab-pulse');
      void b.offsetWidth;
      b.classList.add('lab-pulse');
      setTimeout(() => b.classList.remove('lab-pulse'), 700);
    } else labRing(b, 'lab-ring-card');
  }, i * 110));
}
function labCardsScan() {
  if (typeof IntersectionObserver !== 'function' || typeof document.querySelectorAll !== 'function') return;
  if (!labCardsIo) {
    labCardsIo = new IntersectionObserver((entries) => {
      if (labSeen('cards')) return;
      const fresh = [];
      for (const en of entries) {
        if (!en.isIntersecting) continue;
        const card = labCardOf(en.target);
        if (labHas('once') && !labCardsSeenNow.has(card)) { labCardsSeenNow.add(card); fresh.push(card); }
        if (labHas('stuck') && !labSeen('hintCards') && !labCardsTimer) {
          // 8 s with cards on screen and none opened: the icons in view, once per session.
          labCardsTimer = setTimeout(() => {
            labCardsTimer = 0;
            if (labSeen('cards') || labSeen('hintCards') || !labHas('stuck')) return;
            labMark('hintCards');
            const inView = [...document.querySelectorAll('.standings-grid .icon-btn')].filter((b) => {
              const r = b.getBoundingClientRect();
              return r.bottom > 0 && r.top < innerHeight && r.width > 0;
            });
            labCardsSign(inView);
          }, 8000);
        }
      }
      for (const card of fresh) labCardsSign([...card.querySelectorAll('.icon-btn')]);
    }, { rootMargin: '0px 0px -35% 0px' });
  }
  if (typeof labCardsIo.disconnect !== 'function') return;
  labCardsIo.disconnect();
  for (const b of document.querySelectorAll('.standings-grid .icon-btn')) labCardsIo.observe(b);
}

if (typeof document.addEventListener === 'function') {
  document.addEventListener('click', (e) => {
    if (e.target.closest && e.target.closest('.standings-grid .icon-btn') && !labSeen('cards')) labMark('cards');
  }, true);
}
if (typeof MutationObserver === 'function' && typeof document.querySelectorAll === 'function') {
  // The standings repaint their cards; the new icons are observed again.
  let queued = false;
  new MutationObserver(() => {
    if (queued) return;
    queued = true;
    setTimeout(() => { queued = false; labCardsScan(); }, 200);
  }).observe(document.body, { childList: true, subtree: true });
}

if (typeof document.querySelector === 'function') {
  labPanel = labBuildPanel();
  labPaintPanel();
  labRepaint();
  labCardsScan();
}
