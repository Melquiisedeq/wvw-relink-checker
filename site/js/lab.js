'use strict';
// LAB (never merged). The relink banner lab (card 151-0): the season lockout drops to the
// plain style outside its last three days, and the next reset takes the primary style in
// the two hours before it and while it resets. Hooks in js/relink.js: labTimes (simulated
// timestamps), labDecided (the simulated "resetting") and labBannerDrawn (restyles what
// updateRelinkBanner drew). In the reset's window with the lockout calm, the lockout steps aside
// and the reset stands alone; D4 and D6-D9 are its typographies, each no taller than round
// 3's D. Everything the page shows goes through textContent.

const LAB_KEY = 'wvw-lab-v1';
const LAB_VERSION = 7;
// The fake DOM of the unit tests has no MutationObserver: the hooks leave early there.
const labLive = typeof MutationObserver === 'function' && typeof document.createElement === 'function';

const H = 3600000;
const D = 24 * H;
const M = 60000;
// Offsets from the click, so the simulated time runs on. naR/euR: the next weekly reset;
// naA/euA: the relink proper (more than a week away keeps the title on "Next Reset").
// resetting: the region the calendar would call resetting (regionResetting reads the real clock).
const LAB_SIMS = {
  normal: { label: 'Normal (lockout 23d)', naR: 2 * D + 5 * H, euR: D + 13 * H, lock: 23 * D + 7 * H, naA: 30 * D, euA: 29 * D },
  na2h: { label: 'NA reset in 1h 42m', naR: H + 42 * M, euR: 5 * D + 3 * H, lock: 23 * D + 7 * H, naA: 28 * D, euA: 27 * D },
  naResetting: { label: 'NA resetting', naR: -2 * M, euR: 5 * D + 3 * H, lock: 23 * D + 7 * H, naA: 28 * D, euA: 27 * D, resetting: 'NA' },
  naAnyMoment: { label: 'NA any moment now', naR: -2 * M, euR: 5 * D + 3 * H, lock: 23 * D + 7 * H, naA: 28 * D, euA: 27 * D },
  eu2h: { label: 'EU reset in 1h 42m', naR: 3 * D + 6 * H, euR: H + 42 * M, lock: 23 * D + 7 * H, naA: 28 * D, euA: 27 * D },
  lock2d: { label: 'Lockout in 2d 10h', naR: 5 * D + 2 * H, euR: 4 * D + 18 * H, lock: 2 * D + 10 * H, naA: 5 * D + 2 * H, euA: 4 * D + 18 * H },
  lock2dNa2h: { label: 'Lockout in 2d 10h + NA reset in 1h 42m', naR: H + 42 * M, euR: 6 * D + 18 * H, lock: 2 * D + 10 * H, naA: 7 * D + H + 42 * M, euA: 6 * D + 18 * H },
  lastWeek: { label: 'Last week of the season (Next Relink)', naR: 6 * D + 4 * H, euR: 5 * D + 20 * H, lock: 4 * D + 2 * H, naA: 6 * D + 4 * H, euA: 5 * D + 20 * H },
  rebuild: { label: 'Relink (teams being rebuilt)', naR: 20 * H, euR: 13 * H, lock: -2 * H, naA: 20 * H, euA: 13 * H },
};
let labSim = null;   // { key, at }: not saved, a reload is live again

const LAB_ITEMS = [
  { type: 'section', label: 'Setup' },
  { type: 'radio', key: 'setup', label: 'Ready-made', value: 'D8',
    options: {
      today: 'Today (main)', D4: 'D4 · Relink lines', D6: 'D6 · Lines + shine', D7: 'D7 · Shine runs the lines',
      D8: 'D8 · Serif + shine', D9: 'D9 · Serif, shine runs the lines',
    } },
  { type: 'section', label: 'Simulate' },
  ...Object.entries(LAB_SIMS).map(([key, s]) => ({ type: 'button', label: `Simulate: ${s.label}`, sim: key, run: () => labSimulate(key) })),
  { type: 'button', label: 'Live', sim: 'live', run: () => labSimulate(null) },
  { type: 'section', label: 'Fine-tune' },
  { type: 'radio', key: 'motion', label: 'Motion in the 2 h and while resetting', value: 'pulse',
    options: { pulse: 'Today\'s pulse', still: 'No pulse, only the glow' } },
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
function labChanged() { labSave(); labPaintPanel(); labRepaint(); }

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
  if (typeof MutationObserver === 'function') new MutationObserver(() => { if (root.inert) root.inert = false; })
    .observe(root, { attributes: true, attributeFilter: ['inert'] });
  const toggle = labEl('button', 'lab-toggle', 'Lab');
  toggle.type = 'button';
  toggle.setAttribute('aria-controls', 'lab-body');
  toggle.addEventListener('click', () => { labPrefs.open = !labPrefs.open; labChanged(); });
  const body = labEl('div', 'lab-body');
  body.id = 'lab-body';
  const head = labEl('div', 'lab-head');
  head.append(labEl('strong', null, 'Lab'), labEl('span', 'lab-muted', ' · relink banner, preview only'));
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
      fs.appendChild(labEl('legend', null, it.label));
      for (const [k, text] of Object.entries(it.options)) {
        const rl = labEl('label');
        const r = labEl('input');
        r.type = 'radio';
        r.name = `lab-${it.key}`;
        r.value = k;
        r.addEventListener('change', () => {
          if (!r.checked) return;
          labPrefs[it.key] = k;
          labChanged();
        });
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
  if (labLive) for (const c of root.querySelectorAll('button, input')) c.tabIndex = -1;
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
  for (const c of body.querySelectorAll('input[data-toggle]')) c.checked = !!labPrefs[c.dataset.toggle];
  for (const r of body.querySelectorAll('input[type=radio]')) r.checked = labPrefs[r.name.slice(4)] === r.value;
  for (const b of body.querySelectorAll('button[data-sim]')) {
    b.classList.toggle('is-on', labSim ? b.dataset.sim === labSim.key : b.dataset.sim === 'live');
  }
  for (const it of LAB_ITEMS) if (it.cls) document.documentElement.classList.toggle(`lab-${it.key}`, !!labPrefs[it.key]);
}

function labRepaint() {
  if (labLive && bannerMayDraw) updateRelinkBanner();
}


// ---- Simulation: the timestamps decideRelinkBar reads, never the page's globals ----
function labSimulate(key) {
  labShineFrom = null;
  labSim = key ? { key, at: Date.now() - steadyClockLead } : null;
  labStatus(key ? `Simulating: ${LAB_SIMS[key].label}. Numbers are made up; the time runs from the click.` : 'Live data.');
  labPaintPanel();
  if (labLive) updateRelinkBanner();
}

function labTimes(t) {
  if (!labSim) return;
  const s = LAB_SIMS[labSim.key];
  const at = labSim.at;
  t.relinkNA = at + s.naR;
  t.relinkEU = at + s.euR;
  t.assignNA = at + s.naA;
  t.assignEU = at + s.euA;
  // The week that is ending started a week before its end: well past the five minutes of an opening.
  t.resetNA = at + s.naR - 7 * D;
  t.resetEU = at + s.euR - 7 * D;
  t.lockoutTime = at + s.lock;
  t.timersLoaded = true;
}

// regionResetting reads the real calendar, so "resetting" is the one field set on the decision itself.
function labDecided(d) {
  if (!labSim || d.kind !== 'bar' || !LAB_SIMS[labSim.key].resetting) return;
  if (LAB_SIMS[labSim.key].resetting === 'NA') d.naResetting = true;
}

// ---- The banner, restyled after updateRelinkBanner drew it ----
// Every setup stays within the height today's banner has in the same state.
function labBannerDrawn(d) {
  if (!labLive) return;
  const banner = relinkBanner;
  banner.classList.remove('lab-on', 'lab-hot', 'lab-still', 'lab-solo', 'lab-type', ...LAB_TYPES.map((t) => `lab-${t}`));
  if (labSim) banner.appendChild(labEl('span', 'lab-simtag lab-banner-sim', 'simulated'));
  const setup = labPrefs.setup;
  let shining = false;
  try {
    if (setup === 'today') return;
    banner.classList.add('lab-on');
    const inner = banner.querySelector('.relink-inner');
    if (!inner) return;
    const stats = [...inner.querySelectorAll('.relink-stat')];
    const lock = stats.find((s) => s.classList.contains('relink-stat--primary'));
    const reset = stats.find((s) => !s.classList.contains('relink-stat--primary'));
    // Outside its last three days the lockout takes the plain style; inside them, today's.
    const calm = !!lock && d.lockoutLeft !== null && d.lockoutLeft > LOCKOUT_URGENT_MS;
    if (calm) {
      lock.classList.remove('relink-stat--primary');
      lock.classList.add('lab-lock-calm');
    }
    // relinkUrgent: the two hours before, the half hour past zero while the API catches up, and
    // the five minutes the new week's maps take to open (regionIsUrgent).
    if (!reset || !d.relinkUrgent) return;
    reset.classList.add('lab-reset-hot');
    banner.classList.add('lab-hot');
    if (labPrefs.motion === 'still') banner.classList.add('lab-still');
    const hot = labOnlyHot(reset, d);
    // With the amber lockout up the lockout keeps the stage in every D.
    if (!hot || !calm) return;
    lock.remove();
    const divider = inner.querySelector('.relink-divider');
    if (divider) divider.remove();
    banner.classList.add('lab-solo');
    if (!LAB_TYPES.includes(setup)) return;
    // Every setup: the region label steps back so the time leads; the gap replaces its trailing space.
    banner.classList.add('lab-type', `lab-${setup}`);
    hot.region.textContent = hot.region.textContent.trim();
    const title = reset.querySelector('.relink-stat-title');
    const text = labEl('span', 'lab-title-text', title.textContent);
    title.textContent = '';
    title.appendChild(text);
    title.prepend(labEl('span', 'relink-rule'));
    title.append(labEl('span', 'relink-rule is-right'));
    if (setup === 'D6' || setup === 'D8') shining = labShine(text);
    if (setup === 'D7' || setup === 'D9') shining = labSweep(title);
  } finally {
    if (!shining) labShineFrom = null;
  }
}
const LAB_TYPES = ['D4', 'D6', 'D7', 'D8', 'D9'];

// D6-D9: the reflection crosses once on entering the window. The banner is rebuilt every
// minute and on every simulation, so a redraw inside the sweep resumes it with a negative delay
// instead of starting over, and after it nothing plays again until the window is left.
const LAB_SHINE_MS = 1600;
const LAB_SWEEP_MS = 1900;
let labShineFrom = null;
function labShineGone() {
  const now = performance.now();
  if (labShineFrom === null) labShineFrom = now;
  return now - labShineFrom;
}
function labShine(text) {
  const gone = labShineGone();
  if (gone < LAB_SHINE_MS) {
    text.classList.add('lab-shine');
    text.style.animationDelay = `${-gone}ms`;
  }
  return true;
}

// D7, D9: one band from the left rule's outer end, through the letters, to the right rule's. Each part
// draws the band as its own background layer, placed in the title's coordinates, so the three
// read as one movement; the rules also light up while it runs.
const LAB_BAND_PX = 64;
function labSweep(title) {
  const gone = labShineGone();
  if (gone >= LAB_SWEEP_MS || typeof title.animate !== 'function') return true;
  const box = title.getBoundingClientRect();
  const timing = { duration: LAB_SWEEP_MS, delay: -gone, easing: 'cubic-bezier(.45,.05,.55,.95)' };
  for (const part of title.children) {
    const left = part.getBoundingClientRect().left - box.left;
    const from = `${-LAB_BAND_PX - left}px 0, 0 0`;
    const to = `${box.width - left}px 0, 0 0`;
    part.classList.add('lab-band');
    part.animate([{ backgroundPosition: from }, { backgroundPosition: to }], timing);
    if (part.classList.contains('relink-rule')) {
      part.animate([
        { filter: 'none' },
        { filter: 'brightness(1.6) drop-shadow(0 0 3px rgba(102,245,255,.8))', offset: .5 },
        { filter: 'none' },
      ], timing);
    }
  }
  return true;
}

// D: the value keeps only the region that resets; the other is days away.
function labOnlyHot(reset, d) {
  if (d.naUrgent && d.euUrgent) return null;
  const value = reset.querySelector('.relink-stat-value');
  const region = [...value.querySelectorAll('.region.is-now')][0];
  const time = region && region.nextElementSibling;
  if (!time || !time.classList.contains('time')) return null;
  value.textContent = '';
  value.append(region, time);
  value.classList.add('lab-one-region');
  return { region, time };
}

labPanel = labBuildPanel();
labPaintPanel();
labRepaint();
