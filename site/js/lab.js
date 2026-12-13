'use strict';
// LAB (never merged). The relink banner lab 152-0 (for card 151-1), round 2: six titles for the
// season's last week (relinkWeek, W4-W9), each with its effect or still, and the D9 shine of lab 151-0
// on the rebuild banner's Relink word, once or repeating. Hooks in js/relink.js: labTimes (simulated
// timestamps), labDecided (the simulated "resetting") and labBannerDrawn (restyles what
// updateRelinkBanner drew). "All banners" draws every simulated state through updateRelinkBanner
// itself and moves each drawing into a stack under the live banner. Everything shown goes through
// textContent; nothing here asks the network.

const LAB_KEY = 'wvw-lab-v1';
const LAB_VERSION = 9;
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

// The ready-made setups: one last-week title each; the rebuild is D9 everywhere, repeating every 12 s.
const LAB_SETUPS = {
  today: { week: 'today', tfx: 'on', fx: 'D9', rep: '12s' },
  E: { week: 'W4', tfx: 'on', fx: 'D9', rep: '12s' },
  F: { week: 'W5', tfx: 'on', fx: 'D9', rep: '12s' },
  G: { week: 'W6', tfx: 'on', fx: 'D9', rep: '12s' },
  H: { week: 'W7', tfx: 'on', fx: 'D9', rep: '12s' },
  I: { week: 'W8', tfx: 'off', fx: 'D9', rep: '12s' },
  J: { week: 'W9', tfx: 'on', fx: 'D9', rep: '12s' },
};

const LAB_ITEMS = [
  { type: 'section', label: 'Setup' },
  { type: 'radio', key: 'setup', label: 'Ready-made (each: rebuild D9, shine every 12 s)', value: 'E',
    options: {
      today: 'Today (main\'s last-week title)',
      E: 'E · W4 Clash: the busiest map\'s striking swords',
      F: 'F · W5 Pill: the title in a pill, a reflection every 6 s',
      G: 'G · W6 Team letters: the teams\' colours run the letters',
      H: 'H · W7 Comet: a light runs the border every 8 s',
      I: 'I · W8 Tiles: the times as score tiles, still',
      J: 'J · W9 Shine: the rebuild\'s shine on the title every 12 s',
      custom: 'Custom (fine-tune below)',
    } },
  { type: 'check', key: 'stack', label: 'All banners (stacked under the bar)', on: true },
  { type: 'button', label: 'Replay the shine', sim: 'replay', run: () => labReplay() },
  { type: 'section', label: 'Simulate' },
  ...Object.entries(LAB_SIMS).map(([key, s]) => ({ type: 'button', label: `Simulate: ${s.label}`, sim: key, run: () => labSimulate(key) })),
  { type: 'button', label: 'Live', sim: 'live', run: () => labSimulate(null) },
  { type: 'fold', label: 'Fine-tune' },
  { type: 'radio', key: 'week', label: 'Last week\'s title', value: 'W4', fine: true,
    options: { today: 'Today', W4: 'W4 · Clash', W5: 'W5 · Pill', W6: 'W6 · Team letters', W7: 'W7 · Comet', W8: 'W8 · Tiles', W9: 'W9 · Shine' } },
  { type: 'radio', key: 'tfx', label: 'Title effect', value: 'on', fine: true,
    options: { on: 'On', off: 'Off (the same title, still)' } },
  { type: 'radio', key: 'fx', label: 'Rebuild: the Relink word', value: 'D9', fine: true,
    options: { none: 'Today (no shine)', D9: 'D9 · the shine runs the lines and the word' } },
  { type: 'radio', key: 'rep', label: 'Rebuild shine repeats', value: '12s', fine: true,
    options: { once: 'Once, on entering the state', '12s': 'Every 12 s', '30s': 'Every 30 s' } },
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
  return LAB_SETUPS[labPrefs.setup] || { week: labPrefs.week, tfx: labPrefs.tfx, fx: labPrefs.fx, rep: labPrefs.rep };
}
function labChanged() {
  labSave();
  labPaintPanel();
  labShineReset();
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
  labShineReset();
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
const LAB_WEEKS = ['W4', 'W5', 'W6', 'W7', 'W8', 'W9'];
const LAB_CLASSES = ['lab-fx-D9', 'lab-tfx-on', 'lab-tfx-off', ...LAB_WEEKS.map((w) => `lab-wk-${w}`)];
let labCtx = 'live';
let labStackBusy = false;
const labReduced = () => typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
const labLiveCtx = () => `live:${labSim ? labSim.key : 'real'}`;

function labBannerDrawn(d) {
  if (!labLive) return;
  const banner = relinkBanner;
  banner.classList.remove(...LAB_CLASSES);
  if (labSim && labCtx === 'live') banner.appendChild(labEl('span', 'lab-simtag lab-banner-sim', 'simulated'));
  const look = labLook();
  const ctx = labCtx === 'live' ? labLiveCtx() : labCtx;
  const title = d.kind === 'bar' && d.relinkWeek ? banner.querySelector('.relink-week .relink-stat-title') : null;
  const week = title && LAB_WEEKS.includes(look.week) ? look.week : null;
  if (week) {
    banner.classList.add(`lab-wk-${week}`, `lab-tfx-${look.tfx}`);
    labDressTitle(banner, title, week);
  }
  if (!labWants(banner, 'title')) labShineStop(`${ctx}|title`);
  if (d.kind === 'rebuild' && look.fx === 'D9') banner.classList.add('lab-fx-D9');
  else labShineStop(`${ctx}|word`);
  if (labCtx !== 'live') return;
  labMove(banner, ctx);
  if (!labStackBusy) labDrawStack();
}

// Whether a bar moves: the rebuild's word (D9), or the week's title (on, and the amber lockout not up).
function labWants(bar, kind) {
  if (kind === 'word') return bar.classList.contains('lab-fx-D9');
  if (!bar.classList.contains('lab-tfx-on') || bar.classList.contains('is-lockout')) return false;
  return kind === 'title' ? bar.classList.contains('lab-wk-W9') : bar.classList.contains('lab-wk-W7');
}

// After the bar is in its place (the live one, or a bar of the stack): what is measured or timed.
function labMove(bar, ctx) {
  if (labWants(bar, 'word')) labShine(bar, `${ctx}|word`);
  if (labWants(bar, 'title')) labShine(bar, `${ctx}|title`);
  if (labWants(bar, 'comet')) labComet(bar);
}

function labDressTitle(banner, title, week) {
  // The title's text in a span of its own, so its letters can take a background; it reads the same.
  for (const n of [...title.childNodes]) {
    if (n.nodeType === 3 && n.textContent.trim()) n.replaceWith(labEl('span', 'lab-wk-text', n.textContent));
  }
  const swords = title.querySelector('.swords-icon');
  if (week === 'W4' && swords) {
    const slot = labEl('span', 'lab-clash-slot');
    slot.setAttribute('aria-hidden', 'true');
    slot.appendChild(labClash());
    swords.replaceWith(slot);
  }
  if (week === 'W7') {
    const comet = labEl('span', 'lab-comet');
    comet.setAttribute('aria-hidden', 'true');
    banner.appendChild(comet);
  }
  if (week === 'W8') labTiles(title.parentElement.querySelector('.relink-stat-value'));
}

// The markup of maps.js's strikeSwords, the busiest map tab's swords: css/maps.css (loaded with the
// page) holds its classes and keyframes, while maps.js itself loads only with the maps.
function labClash() {
  const box = labEl('span', 'wvw-clash');
  for (const [cls, file] of [['is-back', 'back'], ['is-up', 'up']]) {
    const im = labEl('img', `wvw-clash-sword ${cls}`);
    im.src = `assets/icons/Event_Swords_${file}.webp`;
    im.alt = '';
    im.width = 14;
    im.height = 14;
    box.appendChild(im);
  }
  box.append(labEl('span', 'wvw-clash-flash'), labEl('span', 'wvw-clash-shine'));
  for (let i = 0; i < 5; i++) box.appendChild(labEl('span', `wvw-clash-spark wvw-clash-spark-${i}`));
  return box;
}

// W8: each word of the times ("NA", "6d", "23h") in a tile of its own; the words and spaces read the same.
function labTiles(value) {
  if (!value) return;
  let i = 0;
  for (const span of [...value.querySelectorAll('.region, .time')]) {
    const text = span.textContent.trim();
    if (!text || text === '·') continue;
    span.textContent = '';
    text.split(' ').forEach((word, k) => {
      if (k) span.append(' ');
      const tile = labEl('span', 'lab-tile', word);
      tile.style.setProperty('--i', String(i++));
      span.append(tile);
    });
    if (span.classList.contains('region')) span.after(' ');
  }
}

// W7: a short light once round the bar's border, every 8 s. Transform and opacity only, so the
// compositor runs it: the path is measured once per drawing (the bar is redrawn every minute), and
// every comet keeps the same phase (startTime 0 on the document's timeline).
const LAB_COMET_MS = 8000;
const LAB_COMET_RUN = 0.4;
const LAB_COMET_LEN = 34;
function labComet(bar) {
  const dot = bar.querySelector(':scope > .lab-comet');
  if (!dot || typeof dot.animate !== 'function' || labReduced()) return;
  const anim = dot.animate(labCometFrames(bar.clientWidth, bar.clientHeight), { duration: LAB_COMET_MS, iterations: Infinity });
  anim.startTime = 0;
}

// The border's centre line, clockwise from the top-left corner: [x, y, heading in degrees].
function labCometPath(w, h) {
  const R = 9.5;
  const x0 = -0.5;
  const y0 = -0.5;
  const x1 = w + 0.5;
  const y1 = h + 0.5;
  const pts = [[x0 + R, y0, 0]];
  const line = (x, y, deg) => {
    const [px, py] = pts[pts.length - 1];
    const n = Math.max(1, Math.ceil(Math.hypot(x - px, y - py) / 16));
    for (let k = 1; k <= n; k++) pts.push([px + (x - px) * k / n, py + (y - py) * k / n, deg]);
  };
  const arc = (cx, cy, from) => {
    for (let k = 1; k <= 4; k++) {
      const phi = (from + k * 22.5) * Math.PI / 180;
      pts.push([cx + R * Math.cos(phi), cy + R * Math.sin(phi), from + 90 + k * 22.5]);
    }
  };
  line(x1 - R, y0, 0); arc(x1 - R, y0 + R, -90);
  line(x1, y1 - R, 90); arc(x1 - R, y1 - R, 0);
  line(x0 + R, y1, 180); arc(x0 + R, y1 - R, 90);
  line(x0, y0 + R, 270); arc(x0 + R, y0 + R, 180);
  return pts;
}

function labCometFrames(w, h) {
  const pts = labCometPath(w, h);
  const run = [0];
  for (let i = 1; i < pts.length; i++) run.push(run[i - 1] + Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]));
  const total = run[run.length - 1];
  const at = ([x, y, deg]) => `translate(${(x - LAB_COMET_LEN).toFixed(2)}px, ${(y - 1).toFixed(2)}px) rotate(${deg}deg)`;
  const frames = pts.map((p, i) => {
    const s = run[i] / total;
    return { offset: LAB_COMET_RUN * s, transform: at(p), opacity: Math.max(0, Math.min(1, s / 0.08, (1 - s) / 0.1)) };
  });
  frames.push({ offset: 1, transform: at(pts[pts.length - 1]), opacity: 0 });
  return frames;
}

// The D9 band: a layer of its own on each part, moved through the parts' joint span so they read as
// one movement. 'word': the rebuild's rules and Relink word (the rules light up while it runs);
// 'title': W9's swords and text. It plays on entering the state and, repeating, every period from
// that moment: the bar is rebuilt every minute and on every simulation, so a redraw inside a pass
// resumes it with a negative delay instead of starting over. A repeat is a loop, so with reduced
// motion only the first pass plays; with the tab hidden no pass plays.
const LAB_SWEEP_MS = 1900;
const LAB_BAND = { word: 72, title: 36 };
const LAB_TITLE_EVERY_MS = 12000;
const labShineAt = new Map();
const labShineTimers = new Map();

function labShineParts(bar, kind) {
  if (kind === 'word') {
    const word = bar.querySelector('.relink-word');
    return word ? [...word.children].filter((c) => !c.classList.contains('swords-icon')) : [];
  }
  const title = bar.querySelector('.relink-week .relink-stat-title');
  return title ? [...title.children].filter((c) => c.matches('.swords-icon, .lab-wk-text')) : [];
}

function labShinePeriod(kind) {
  if (labReduced()) return Infinity;
  if (kind === 'title') return LAB_TITLE_EVERY_MS;
  return { '12s': 12000, '30s': 30000 }[labLook().rep] || Infinity;
}

function labShine(bar, key) {
  const kind = key.slice(key.lastIndexOf('|') + 1);
  const parts = labShineParts(bar, kind);
  if (!parts.length || typeof parts[0].animate !== 'function') return;
  const now = performance.now();
  if (!labShineAt.has(key)) labShineAt.set(key, now);
  const gone = now - labShineAt.get(key);
  const period = labShinePeriod(kind);
  const phase = Number.isFinite(period) ? gone % period : gone;
  if (phase < LAB_SWEEP_MS && !document.hidden) labBand(parts, kind, phase);
  clearTimeout(labShineTimers.get(key));
  labShineTimers.delete(key);
  if (Number.isFinite(period)) labShineTimers.set(key, setTimeout(() => labShineAgain(key), period - phase));
}

function labShineAgain(key) {
  labShineTimers.delete(key);
  const ctx = key.slice(0, key.lastIndexOf('|'));
  const kind = key.slice(key.lastIndexOf('|') + 1);
  const item = ctx.startsWith('stack:') ? labStackItems.get(ctx.slice(6)) : null;
  const bar = item ? item.bar : ctx === labLiveCtx() ? relinkBanner : null;
  if (bar && labShineAt.has(key) && labWants(bar, kind)) labShine(bar, key);
  else labShineStop(key);
}

function labShineStop(key) {
  clearTimeout(labShineTimers.get(key));
  labShineTimers.delete(key);
  labShineAt.delete(key);
}

function labShineReset() {
  for (const t of labShineTimers.values()) clearTimeout(t);
  labShineTimers.clear();
  labShineAt.clear();
}

function labBand(parts, kind, phase) {
  const first = parts[0].getBoundingClientRect();
  const span = parts[parts.length - 1].getBoundingClientRect().right - first.left;
  const band = LAB_BAND[kind];
  const timing = { duration: LAB_SWEEP_MS, delay: -phase, easing: 'cubic-bezier(.45,.05,.55,.95)' };
  for (const part of parts) {
    const left = part.getBoundingClientRect().left - first.left;
    part.classList.add('lab-band');
    part.animate([
      { backgroundPosition: `${-band - left}px 0, 0 0` },
      { backgroundPosition: `${span - left}px 0, 0 0` },
    ], timing);
    if (part.classList.contains('relink-rule')) {
      part.animate([
        { filter: 'none' },
        { filter: 'brightness(1.6) drop-shadow(0 0 3px rgba(230,245,255,.85))', offset: 0.5 },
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
    labMove(bar, `stack:${key}`);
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
