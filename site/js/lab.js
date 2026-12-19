// LAB (never merged). The 111-2 lab, round 2 (card 177-0): the team rows and the tier header
// redrawn from today's card up, nine designs beside today's, a text size like a phone's larger
// font, placeholder buttons for the tier header, and the rare cases on invented numbers.
// Round 3 (card 179-0): four choices that hold for all nine designs, each a class on <html>
// (lab-gap-*, lab-btn-*, lab-lead-*, lab-flash-*), never with Today; the CSS ends css/lab.css.
// No hook in the site's scripts: after every paint of the standings a MutationObserver marks
// classes and moves the site's own nodes (never recreates or clones one); the lab's own nodes
// are the marks and decorations in each row, the column header and the action strip.
// Each design is CSS only, in css/lab-dN.css; the structure it can use is mapped atop css/lab.css.
// Loaded just before js/boot.js. Everything the page shows goes through textContent.

const LAB_KEY = 'wvw-lab-v1';
const LAB_VERSION = 2;

const LAB_DESIGNS = {
  today: 'Today', d1: '1 · Polished', d2: '2 · Faction sweep', d3: '3 · Score plate', d4: '4 · Two bands',
  d5: '5 · War standard', d6: '6 · Forged', d7: '7 · Tactical', d8: '8 · Tiles', d9: '9 · Gauge',
};
// Placeholder buttons for the tier header: a word and a 16-unit glyph (paths only, fixed here).
const LAB_FUTURE = [
  ['Charts', 'M2 14V8h3v6zM6.5 14V3h3v11zM11 14V6h3v8z'],
  ['History', 'M8 2a6 6 0 1 1-6 6h2a4 4 0 1 0 4-4zM7 5h2v3.4l2.2 1.3-1 1.7L7 9.6z'],
  ['Matchup', 'M2 3h5v4H2zM9 9h5v4H9zM5 9v3h3v1.5H3.5V9zM11 7V4H8V2.5h4.5V7z'],
  ['Stats', 'M2 3h12v2H2zM2 7h8v2H2zM2 11h10v2H2z'],
  ['Timeline', 'M2 7.2h12v1.6H2zM4 5h2v6H4zM10 4h2v8h-2z'],
];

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
  { type: 'section', label: 'Buttons and details (all 9)' },
  { type: 'radio', key: 'gap', label: 'Distance from number to button', value: 'column', options: {
    edge: 'Round 2 (at the edge)', close: 'Close (right after the number)', column: 'Aligned column',
  } },
  { type: 'radio', key: 'btn', label: 'Button style', value: 'tonal', options: {
    design: "Each design's own", tonal: 'A · Soft fill', outline: 'B · Thin outline', icon: 'C · Icon only',
    dashed: 'D · Dashed number',
  } },
  { type: 'radio', key: 'lead', label: 'The number that leads the tier', value: 'mark', options: {
    today: 'Cyan underline (today)', weight: 'Bolder', glow: 'Soft glow', mark: 'Small marker',
  } },
  { type: 'radio', key: 'flash', label: 'When a number changes', value: 'today', options: {
    today: 'Today (cyan wash 1.5 s)', cell: 'Cell flash (0.6 s)',
  } },
  { type: 'button', label: 'Simulate a change', run: () => labSimulateChange() },
];
const LAB_PER_DESIGN = ['gap', 'btn', 'lead', 'flash'];

const labEl = (tag, cls, text) => {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text !== undefined) e.textContent = text;
  return e;
};
const labHide = (e) => { e.setAttribute('aria-hidden', 'true'); return e; };

// ---- the structure the designs draw on --------------------------------------------------------
const labGrids = () => [typeof standingsGridNA === 'object' ? standingsGridNA : null,
  typeof standingsGridEU === 'object' ? standingsGridEU : null].filter((g) => g && typeof g.querySelectorAll === 'function');

// Which stat a value is, by the site's own button inside it.
function labStatType(value) {
  const btn = value && value.querySelector('button');
  if (!btn) return 'other';
  if (btn.classList.contains('map-kd-btn')) return 'kd';
  if (btn.classList.contains('activity-btn')) return 'skirmish';
  return 'activity';
}

// Label and value of each stat in one cell, still inside .standing-side-stats (patchStandingSide
// finds the values by descendant). Today shows the cell as display:contents.
function labWrapStats(stats) {
  if (stats.querySelector(':scope > .lab-cell')) return;
  for (const label of [...stats.querySelectorAll(':scope > .stat-label')]) {
    const value = label.nextElementSibling;
    if (!value || !value.classList.contains('stat-value')) continue;
    const cell = labEl('span', `lab-cell lab-cell-${labStatType(value)}`);
    stats.insertBefore(cell, label);
    cell.append(label, value);
  }
}

// The row's marks: data-rank, --lab-pct (0-100, from the percentage the site wrote beside the
// skirmish bar; absent with no bar), and the lab's empty nodes, first in the row.
function labMarkSide(side) {
  const badge = side.querySelector('.rank-badge');
  const rank = badge ? badge.textContent.trim() : '';
  if (side.getAttribute('data-rank') !== rank) side.setAttribute('data-rank', rank);
  const pctEl = side.querySelector('.skirmish-bar-pct');
  const m = pctEl ? /(\d+(?:\.\d+)?)/.exec(pctEl.textContent) : null;
  const pct = m ? String(Math.min(100, Math.max(0, Number(m[1])))) : '';
  if (side.style.getPropertyValue('--lab-pct') !== pct) {
    if (pct) side.style.setProperty('--lab-pct', pct); else side.style.removeProperty('--lab-pct');
  }
  let mark = side.querySelector(':scope > .lab-mark');
  if (!mark) {
    mark = labHide(labEl('span', 'lab-mark'));
    side.prepend(labHide(labEl('span', 'lab-deco lab-deco-a')), labHide(labEl('span', 'lab-deco lab-deco-b')),
      labHide(labEl('span', 'lab-deco lab-deco-c')), mark);
  }
  if (mark.textContent !== rank) mark.textContent = rank;
}

function labPaintTier(box) {
  const title = box.querySelector(':scope > .standing-match-title');
  if (!title) return;
  const mapBtn = title.querySelector('.tier-map-btn');
  const sides = [...box.querySelectorAll(':scope > .standing-side')];
  for (const s of sides) {
    const stats = s.querySelector('.standing-side-stats');
    if (stats) labWrapStats(stats);
    labMarkSide(s);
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
    const [word, d] = LAB_FUTURE[i];
    const b = labEl('button', 'lab-fbtn');
    b.type = 'button';
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    svg.setAttribute('viewBox', '0 0 16 16');
    svg.setAttribute('aria-hidden', 'true');
    const path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
    path.setAttribute('d', d);
    path.setAttribute('fill', 'currentColor');
    svg.appendChild(path);
    b.append(svg, labEl('span', 'lab-fbtn-label', word));
    b.title = 'Lab: placeholder';
    b.addEventListener('click', (e) => { e.stopPropagation(); labToast('Lab: placeholder, does nothing yet'); });
    actions.appendChild(b);
  }
  for (let i = have.length - 1; i >= want; i--) have[i].remove();

  // One column header per tier, hidden unless a design shows it: the first row's own labels
  // (two when the skirmish has no score yet), then VP. The rows keep theirs.
  const firstStats = sides[0] && sides[0].querySelector('.standing-side-stats');
  const words = firstStats ? [...firstStats.querySelectorAll('.lab-cell')].map((c) => {
    const l = c.querySelector('.stat-label');
    return [l ? l.textContent.trim() : '', c.className.replace(/.*lab-cell-(\w+).*/, '$1')];
  }) : [];
  words.push(['VP', 'vp']);
  let cols = title.querySelector(':scope > .lab-cols');
  if (!cols) { cols = labHide(labEl('div', 'lab-cols')); title.appendChild(cols); }
  if (cols.textContent !== words.map((w) => w[0]).join('')) {
    cols.textContent = '';
    for (const [w, t] of words) cols.appendChild(labEl('span', `lab-col lab-col-${t}`, w));
  }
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
  for (const it of LAB_ITEMS) {
    if (!LAB_PER_DESIGN.includes(it.key)) continue;
    for (const k of Object.keys(it.options)) {
      html.classList.toggle(`lab-${it.key}-${k}`, labPrefs.design !== 'today' && labPrefs[it.key] === k);
    }
  }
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

// A change on three numbers of NA tier 1, through the site's own flashChanges (the class
// .value-changed, the card's pulse, the rising delta), the same path a live refresh takes.
function labSimulateChange() {
  labPrefs.open = false;
  labChanged();
  const box = labSimBox();
  if (!box || typeof flashChanges !== 'function') return;
  box.scrollIntoView({ block: 'center', behavior: 'instant' });
  const sides = [...box.querySelectorAll(':scope > .standing-side')];
  const pick = [[0, '.lab-cell-skirmish .stat-value', 120], [1, '.lab-cell-activity .stat-value', 3],
    [2, '.standing-vp .stat-value', 1]];
  for (const [i, sel, delta] of pick) {
    const v = sides[i] && sides[i].querySelector(sel);
    if (v) pendingFlashes.push([v, delta]);
  }
  flashChanges();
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
      const block = it.key === 'design' || LAB_PER_DESIGN.includes(it.key);
      const fs = labEl('fieldset', `lab-radios${block ? ' lab-radios-block' : ''}`);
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
