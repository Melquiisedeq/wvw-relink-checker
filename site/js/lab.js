// LAB (never merged). The 111-2 lab (card 176-0): the team rows and the tier header redrawn,
// eight designs beside today's, a text size like a phone's larger font, placeholder buttons
// for the tier header, and the rare cases on invented numbers.
// No hook in the site's scripts: after every paint of the standings a MutationObserver marks
// classes and moves the site's own nodes (never recreates or clones one); the lab's own nodes
// are the column header, the action strip, the tug bar and the placeholder buttons.
// Loaded just before js/boot.js. Everything the page shows goes through textContent.

const LAB_KEY = 'wvw-lab-v1';
const LAB_VERSION = 1;

const LAB_DESIGNS = {
  today: 'Today', d1: '1 · Scoreboard', d2: '2 · Tiles', d3: '3 · War banner', d4: '4 · Fight card',
  d5: '5 · Stat panel', d6: '6 · Tug of war', d7: '7 · Compact ladder', d8: '8 · Raid frame',
};
// The designs whose rows drop the repeated labels for one column header per tier.
const LAB_WITH_COLS = new Set(['d1', 'd4', 'd6', 'd7']);
const LAB_FUTURE = ['Charts', 'History', 'Matchup', 'Stats', 'Timeline'];

const LAB_ITEMS = [
  { type: 'section', label: 'Team cards' },
  { type: 'radio', key: 'design', label: 'Design', value: 'd1', options: LAB_DESIGNS },
  { type: 'radio', key: 'text', label: 'Text size (a phone set to larger text)', value: '100', options: {
    100: '100 %', 110: '110 %', 130: '130 %',
  } },
  { type: 'radio', key: 'future', label: 'Future buttons beside Live maps (placeholders)', value: '3', options: {
    0: 'None', 3: '3', 5: '5',
  } },
  { type: 'button', label: 'Simulate rare cases (invented numbers)', run: () => labSimulate() },
];

const labEl = (tag, cls, text) => {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text !== undefined) e.textContent = text;
  return e;
};

// ---- the designs ----------------------------------------------------------------------------
const labGrids = () => [typeof standingsGridNA === 'object' ? standingsGridNA : null,
  typeof standingsGridEU === 'object' ? standingsGridEU : null].filter((g) => g && typeof g.querySelectorAll === 'function');

// Label and value of each stat in one cell, still inside .standing-side-stats (patchStandingSide
// finds the values by descendant). Today shows the cell as display:contents.
function labWrapStats(stats) {
  if (stats.querySelector(':scope > .lab-cell')) return;
  for (const label of [...stats.querySelectorAll(':scope > .stat-label')]) {
    const value = label.nextElementSibling;
    if (!value || !value.classList.contains('stat-value')) continue;
    const cell = labEl('span', 'lab-cell');
    const btn = value.querySelector('button');
    if (btn) cell.classList.add(btn.classList.contains('map-kd-btn') ? 'lab-cell-kd'
      : btn.classList.contains('activity-btn') ? 'lab-cell-skirmish' : 'lab-cell-activity');
    stats.insertBefore(cell, label);
    cell.append(label, value);
  }
}

// The number a stat value shows (its first text node: "6.2k", "1,816", "0.91").
function labNumber(el) {
  const t = el && el.firstChild && el.firstChild.nodeType === 3 ? el.firstChild.nodeValue : '';
  const m = /^([\d.,]+)\s*([kKmM]?)/.exec(t.trim());
  if (!m) return null;
  const n = Number(m[1].replace(/,/g, ''));
  return m[2] ? n * (/k/i.test(m[2]) ? 1e3 : 1e6) : n;
}

function labPaintTier(box) {
  const title = box.querySelector(':scope > .standing-match-title');
  if (!title) return;
  const mapBtn = title.querySelector('.tier-map-btn');
  const sides = [...box.querySelectorAll(':scope > .standing-side')];
  for (const s of sides) {
    const stats = s.querySelector('.standing-side-stats');
    if (stats) labWrapStats(stats);
  }
  if (!mapBtn) return;

  // The action strip: Live maps first, then the placeholders. The map button moves into it and
  // stays inside the title (panels.js finds it by `.standing-match-title .tier-map-btn`).
  let actions = title.querySelector(':scope > .lab-actions');
  if (!actions) { actions = labEl('div', 'lab-actions'); title.appendChild(actions); }
  if (mapBtn.parentNode !== actions) actions.prepend(mapBtn);
  const want = Number(labPrefs.future) || 0;
  const have = actions.querySelectorAll('.lab-fbtn');
  for (let i = have.length; i < want; i++) {
    const b = labEl('button', 'lab-fbtn');
    b.type = 'button';
    b.append(labEl('span', 'lab-fbtn-label', LAB_FUTURE[i]));
    b.title = 'Lab: placeholder';
    b.addEventListener('click', (e) => { e.stopPropagation(); labToast('Lab: placeholder, does nothing yet'); });
    actions.appendChild(b);
  }
  for (let i = have.length - 1; i >= want; i--) have[i].remove();

  // One column header per tier, its words read from the first row's own labels (two when the
  // skirmish has no score yet). The rows keep their labels, clipped, for a screen reader.
  const firstStats = sides[0] && sides[0].querySelector('.standing-side-stats');
  const words = firstStats ? [...firstStats.querySelectorAll('.stat-label')].map((l) => l.textContent.trim()) : [];
  let cols = title.querySelector(':scope > .lab-cols');
  if (!cols) { cols = labEl('div', 'lab-cols'); cols.setAttribute('aria-hidden', 'true'); title.appendChild(cols); }
  if (cols.textContent !== words.join('')) {
    cols.textContent = '';
    for (const w of words) cols.appendChild(labEl('span', 'lab-col', w));
  }

  // Tug of war: one bar split by each team's part of the skirmish (of the VP before a skirmish
  // has a score), in the rows' order, the numbers read from what the page painted.
  let tug = title.querySelector(':scope > .lab-tug');
  if (!tug) {
    tug = labEl('div', 'lab-tug');
    tug.setAttribute('aria-hidden', 'true');
    tug.append(labEl('span', 'lab-tug-what'), labEl('div', 'lab-tug-bar'), labEl('div', 'lab-tug-nums'));
    title.appendChild(tug);
  }
  const bySkirmish = sides.every((s) => s.querySelector('.activity-btn'));
  const parts = sides.map((s) => {
    const color = ['red', 'blue', 'green'].find((c) => s.classList.contains(`side-${c}`)) || 'blue';
    const el = bySkirmish ? s.querySelector('.standing-side-stats .stat-value') : s.querySelector('.standing-vp .stat-value');
    return { color, n: labNumber(el) || 0, text: el && el.firstChild ? el.firstChild.nodeValue : '' };
  });
  const total = parts.reduce((a, p) => a + p.n, 0) || 1;
  const what = bySkirmish ? 'Skirmish' : 'VP';
  const whatEl = tug.querySelector('.lab-tug-what');
  if (whatEl.textContent !== what) whatEl.textContent = what;
  const bar = tug.querySelector('.lab-tug-bar');
  const nums = tug.querySelector('.lab-tug-nums');
  while (bar.children.length < parts.length) { bar.appendChild(labEl('span', 'lab-tug-seg')); nums.appendChild(labEl('span', 'lab-tug-num')); }
  while (bar.children.length > parts.length) { bar.lastChild.remove(); nums.lastChild.remove(); }
  parts.forEach((p, i) => {
    const seg = bar.children[i];
    const num = nums.children[i];
    const cls = `lab-tug-seg lab-tug-${p.color}`;
    if (seg.className !== cls) seg.className = cls;
    const grow = String(Math.max(0.04, p.n / total));
    if (seg.style.flexGrow !== grow) seg.style.flexGrow = grow;
    const ncls = `lab-tug-num lab-tug-${p.color}`;
    if (num.className !== ncls) num.className = ncls;
    if (num.textContent !== p.text) num.textContent = p.text;
  });
}

let labObserver = null;
function labPaintAll() {
  if (labObserver) labObserver.disconnect();
  for (const g of labGrids()) for (const box of g.querySelectorAll(':scope > .standing-match')) labPaintTier(box);
  if (labSim) labApplySim(false);
  if (labObserver) {
    for (const g of labGrids()) labObserver.observe(g, { childList: true, subtree: true, characterData: true });
  }
}

function labRepaint() {
  const html = document.documentElement;
  if (!html || !html.classList || typeof html.classList.toggle !== 'function') return;
  for (const k of Object.keys(LAB_DESIGNS)) html.classList.toggle(`lab-${k}`, labPrefs.design === k);
  html.classList.toggle('lab-new', labPrefs.design !== 'today');
  html.classList.toggle('lab-colhead', LAB_WITH_COLS.has(labPrefs.design));
  if (html.style) html.style.zoom = labPrefs.text === '100' ? '' : String(Number(labPrefs.text) / 100);
  if (typeof document.querySelector === 'function') labPaintAll();
}

let labToastEl = null;
function labToast(text) {
  if (!labToastEl) { labToastEl = labEl('div', 'lab-toast'); labToastEl.setAttribute('role', 'status'); document.body.appendChild(labToastEl); }
  labToastEl.textContent = text;
  labToastEl.classList.add('is-on');
  clearTimeout(labToast.t);
  labToast.t = setTimeout(() => labToastEl.classList.remove('is-on'), 1600);
}

// ---- the rare cases, invented, on NA tier 1 ---------------------------------------------------
// A long name, a K/D with no deaths, the three level on VP, the guild-found strip and the pulse
// of a new number. Re-applied after every repaint while on; the site's own text comes back on undo.
let labSim = false;
const labSaved = new Map(); // text node or element -> what the site had written there

function labSetText(node, text) {
  if (!node || node.nodeValue === text) return;
  labSaved.set(node, node.nodeValue);
  node.nodeValue = text;
}

function labSimBox() {
  return typeof standingsGridNA === 'object' && standingsGridNA
    ? standingsGridNA.querySelector(':scope > .standing-match[data-match-id="1-1"]') : null;
}

function labApplySim(fresh) {
  const box = labSimBox();
  if (!box) return;
  const sides = [...box.querySelectorAll(':scope > .standing-side')];
  if (sides.length < 3) return;
  const vp = sides.map((s) => s.querySelector('.standing-vp .stat-value'));
  const tied = vp[0].firstChild.nodeValue;
  for (const v of vp) labSetText(v.firstChild, tied);
  labSetText(sides[1].querySelector('.standing-side-name').firstChild, 'Lutgardis Conservatory');
  const kdValues = sides[2].querySelectorAll('.standing-side-stats .stat-value');
  const kd = kdValues[kdValues.length - 1];
  if (kd) {
    if (kd.classList.contains('kd-good') || kd.classList.contains('kd-bad')) {
      labSaved.set(kd, kd.className);
      kd.classList.remove('kd-good', 'kd-bad');
    }
    labSetText(kd.firstChild, '\u2013');
  }
  if (fresh) {
    if (typeof paintGuildFound === 'function') {
      guildFound = { teamName: sides[0].querySelector('.standing-side-name').textContent, guildName: 'Invented Guild Name [LAB]', until: Date.now() + 10 * 60000 };
      paintGuildFound(box, true);
    }
    if (typeof flashChanges === 'function') {
      pendingFlashes.push([vp[0], 7]);
      const sk = sides[0].querySelector('.standing-side-stats .stat-value');
      if (sk) pendingFlashes.push([sk, 120]);
      flashChanges();
    }
  }
}

function labUndoSim() {
  for (const [node, was] of labSaved) {
    if (!node.isConnected) continue;
    if (node.nodeType === 3) node.nodeValue = was;
    else node.className = was;
  }
  labSaved.clear();
  if (typeof guildFound !== 'undefined' && guildFound && guildFound.guildName === 'Invented Guild Name [LAB]') {
    guildFound = null;
    for (const s of document.querySelectorAll('.guild-found-strip')) s.remove();
  }
}

function labSimulate() {
  labPrefs.open = false;
  if (labObserver) labObserver.disconnect();
  labSim = !labSim;
  if (labSim) labApplySim(true); else labUndoSim();
  labChanged();
  const box = labSimBox();
  if (box) {
    box.scrollIntoView({ block: 'start', behavior: 'instant' });
    // The teams notice stays pinned on top: the tier lands just under it.
    const n = document.getElementById('teamsNotice');
    const r = n ? n.getBoundingClientRect() : null;
    if (r && r.height > 0 && r.top <= 1 && /fixed|sticky/.test(getComputedStyle(n).position)) window.scrollBy(0, -(r.bottom + 8));
  }
  labToast(labSim ? 'Simulated: invented numbers on NA Tier 1. Tap again to go back to live.' : 'Back to the live numbers.');
}

// ---- the panel ---------------------------------------------------------------------------------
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
    if (it.type === 'radio') {
      const fs = labEl('fieldset', `lab-radios${it.key === 'design' ? ' lab-radios-block' : ''}`);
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
  for (const r of body.querySelectorAll('input[type=radio]')) r.checked = labPrefs[r.name.slice(4)] === r.value;
  const sim = body.querySelector('.lab-btn');
  if (sim) sim.textContent = labSim ? 'Back to live numbers (now invented)' : 'Simulate rare cases (invented numbers)';
}

if (typeof document.querySelector === 'function' && document.body) {
  labPanel = labBuildPanel();
  if (typeof MutationObserver === 'function') labObserver = new MutationObserver(labPaintAll);
  labPaintPanel();
  labRepaint();
}
