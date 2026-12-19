// LAB (never merged). The 111-2 lab: the team rows and the tier header redrawn from today's card up.
// Round 4 (card 181-0): two designs beside today's (2 and 7), each choice a class on <html>,
// lab-<key>-<value>, never with Today and never for a "Round 3" (r3) value; the "2 only" and
// "7 only" keys only with their design. A text size like a phone's larger font, placeholder
// buttons for the tier header, and the rare cases and a change on invented numbers.
// No hook in the site's scripts: after every paint of the standings a MutationObserver marks
// classes and moves the site's own nodes (never recreates or clones one); the lab's own nodes
// are the marks and decorations in each row, the column header and the action strip.
// Each design is CSS only, in css/lab-dN.css; the structure it can use is mapped atop css/lab.css.
// Loaded just before js/boot.js. Everything the page shows goes through textContent.

const LAB_KEY = 'wvw-lab-v1';
const LAB_VERSION = 3;

const LAB_DESIGNS = { today: 'Today', d2: '2 · Faction sweep', d7: '7 · Tactical' };
// Placeholder buttons for the tier header: a word and a 16-unit glyph (paths only, fixed here).
const LAB_FUTURE = [
  ['Charts', 'M2 14V8h3v6zM6.5 14V3h3v11zM11 14V6h3v8z'],
  ['History', 'M8 2a6 6 0 1 1-6 6h2a4 4 0 1 0 4-4zM7 5h2v3.4l2.2 1.3-1 1.7L7 9.6z'],
  ['Matchup', 'M2 3h5v4H2zM9 9h5v4H9zM5 9v3h3v1.5H3.5V9zM11 7V4H8V2.5h4.5V7z'],
  ['Stats', 'M2 3h12v2H2zM2 7h8v2H2zM2 11h10v2H2z'],
  ['Timeline', 'M2 7.2h12v1.6H2zM4 5h2v6H4zM10 4h2v8h-2z'],
];

const LAB_R3 = 'Round 3';
const LAB_BACKGROUNDS = {
  f1: 'F1 · Fine grid', f2: 'F2 · Dots', f3: 'F3 · Plain, a light from the top corner',
  f4: 'F4 · Thin horizontal lines', f5: 'F5 · Carbon weave',
};
const labRadio = (key, label, value, options, only) => ({ type: 'radio', key, label, value, options, only });
const LAB_ITEMS = [
  { type: 'section', label: 'Team cards' },
  labRadio('design', 'Design', 'd2', LAB_DESIGNS),
  labRadio('text', 'Text size (a phone set to larger text)', '100', { 100: '100 %', 110: '110 %', 130: '130 %' }),
  labRadio('future', 'Future buttons beside Live maps (placeholders)', '3', { 0: 'None', 3: '3', 5: '5' }),
  { type: 'button', id: 'sim', label: 'Simulate rare cases (invented numbers)', run: () => labSimulate() },
  { type: 'button', label: 'Simulate a change', run: () => labSimulateChange() },
  { type: 'section', label: 'Both designs' },
  labRadio('values', 'Values (labels and numbers)', 'v1', {
    r3: LAB_R3, v1: 'V1 · Labeled columns', v2: 'V2 · Bigger VP', v3: 'V3 · Short labels', v4: 'V4 · One line, no labels',
  }),
  labRadio('kdplate', 'K/D', 'r3', { r3: LAB_R3, dark: 'K/D on a dark plate' }),
  labRadio('keys', 'Keys (number buttons, guilds shield)', 't2', {
    r3: "Each design's own", t1: 'T1 · Smaller', t2: 'T2 · Shallower', t3: "T3 · In the design's shape",
    t4: 'T4 · Number and icon in one pill',
  }),
  labRadio('lead', 'The number that leads its column', 'l1', {
    r3: 'Small marker', l1: 'L1 · Pill in the team colour', l2: 'L2 · The others dimmed', l3: 'L3 · A shine passes once',
    l4: 'L4 · Underline in the team colour', l5: 'L5 · Better marker', l6: 'L6 · Short bar under the number',
  }),
  { type: 'button', label: 'Replay the shine', run: () => labShine(), show: () => labPrefs.lead === 'l3' },
  labRadio('maps', 'Live maps and the buttons beside it', 'm1', {
    r3: LAB_R3, m1: 'M1 · Like the site', m2: 'M2 · Round 3 pill, swords on the map', m3: 'M3 · Like the number keys',
    m4: "M4 · In the design's shape",
  }),
  labRadio('swords', 'Swords on the busiest map', 'r3', { r3: LAB_R3, big: 'Bigger swords' }),
  { type: 'section', label: '2 only', only: 'd2' },
  labRadio('bg2', 'Card background', 'r3', { r3: LAB_R3, ...LAB_BACKGROUNDS }, 'd2'),
  labRadio('d2dot', 'Colour dot', 'off', { r3: LAB_R3, off: 'No colour dot' }, 'd2'),
  labRadio('d2top', 'Top edge', 'line', { r3: LAB_R3, line: 'Light line on top' }, 'd2'),
  labRadio('d2bar', 'Skirmish bar', 'bright', { r3: LAB_R3, bright: 'Thicker bar, bright tip' }, 'd2'),
  labRadio('d2medal', 'Medal', 'r3', { r3: LAB_R3, wide: 'Wider, lighter medal band' }, 'd2'),
  labRadio('d2vp', 'VP', 'r3', { r3: LAB_R3, box: "The 7's VP box" }, 'd2'),
  { type: 'section', label: '7 only', only: 'd7' },
  labRadio('bg7', 'Card background', 'f1', { r3: 'Round 3 (diagonal lines)', ...LAB_BACKGROUNDS }, 'd7'),
  labRadio('plates', 'Plates under the numbers', 'p1', {
    r3: LAB_R3, p1: 'P1 · Less dark', p2: 'P2 · Team colour', p3: 'P3 · Glass', p4: 'P4 · No plate',
  }, 'd7'),
  labRadio('d7brk', 'Brackets', 'vp', { r3: LAB_R3, vp: 'Brackets on the VP only' }, 'd7'),
  labRadio('d7bar', 'Skirmish bar', 'block', { r3: LAB_R3, block: 'Flat bar, a block at the tip' }, 'd7'),
  labRadio('d7plate', 'Plate shape', 'r3', { r3: LAB_R3, cut: 'Cut corner' }, 'd7'),
  labRadio('d7medal', 'Medal', 'r3', { r3: LAB_R3, frame: "The 2's medal frame" }, 'd7'),
];
// The keys that are classes on <html>; design, text and future work otherwise.
const LAB_CLASSED = LAB_ITEMS.filter((it) => it.type === 'radio' && !['design', 'text', 'future'].includes(it.key));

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
  labWatchLeaders();
  if (labObserver) {
    for (const g of labGrids()) labObserver.observe(g, { childList: true, subtree: true, characterData: true });
  }
}

// ---- L3: a shine passes once over the leading number -----------------------------------------
// Played on picking the option, on "Replay the shine" and when a column's leader changes team.
// A run-once effect: it plays with prefers-reduced-motion too.
const labLeaders = new Map(); // grid + match + column -> the leading team's colour
function labWatchLeaders() {
  const changed = [];
  for (const g of labGrids()) {
    for (const box of g.querySelectorAll(':scope > .standing-match')) {
      const id = `${g.id}|${box.getAttribute('data-match-id') || ''}`;
      for (const v of box.querySelectorAll('.lab-cell > .stat-leader')) {
        const m = /lab-cell-(\w+)/.exec(v.parentNode.className);
        const side = v.closest('.standing-side');
        const who = side ? (/side-(red|blue|green)/.exec(side.className) || [])[1] : '';
        const key = `${id}|${m ? m[1] : ''}`;
        if (labLeaders.has(key) && labLeaders.get(key) !== who) changed.push(v);
        labLeaders.set(key, who);
      }
    }
  }
  if (changed.length) labShine(changed);
}

function labShine(list) {
  if (labPrefs.lead !== 'l3' || labPrefs.design === 'today') return;
  const els = list || labGrids().flatMap((g) => [...g.querySelectorAll('.lab-cell > .stat-leader')]);
  for (const v of els) {
    v.classList.remove('lab-shine');
    void v.offsetWidth; // a new animation, not the one already ended
    v.classList.add('lab-shine');
    clearTimeout(v.labShineT);
    v.labShineT = setTimeout(() => v.classList.remove('lab-shine'), 800);
  }
}

function labRepaint() {
  const html = document.documentElement;
  if (!html || !html.classList || typeof html.classList.toggle !== 'function') return;
  const d = labPrefs.design;
  for (const k of Object.keys(LAB_DESIGNS)) html.classList.toggle(`lab-${k}`, d === k);
  html.classList.toggle('lab-new', d !== 'today');
  for (const it of LAB_CLASSED) {
    const on = d !== 'today' && (!it.only || it.only === d);
    for (const k of Object.keys(it.options)) html.classList.toggle(`lab-${it.key}-${k}`, on && k !== 'r3' && labPrefs[it.key] === k);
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
const labShown = []; // [panel node, item]: shown only with its design, or while its test holds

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
    let node = null;
    if (it.type === 'section') node = labEl('div', 'lab-section', it.label);
    if (it.type === 'button') {
      node = labEl('button', 'lab-btn', it.label);
      node.type = 'button';
      if (it.id) node.dataset.lab = it.id;
      node.addEventListener('click', it.run);
    }
    if (it.type === 'radio') {
      const block = Object.keys(it.options).length > 3 || it.key === 'design';
      node = labEl('fieldset', `lab-radios${block ? ' lab-radios-block' : ''}`);
      node.appendChild(labEl('legend', null, it.label));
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
          if (it.key === 'lead' || it.key === 'design') labShine();
        });
        rl.append(r, ` ${text}`);
        node.appendChild(rl);
      }
    }
    if (!node) continue;
    if (it.only || it.show) labShown.push([node, it]);
    body.appendChild(node);
  }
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
  for (const [node, it] of labShown) node.hidden = (it.only && it.only !== labPrefs.design) || (it.show && !it.show());
  const sim = body.querySelector('[data-lab="sim"]');
  if (sim) sim.textContent = labSim ? 'Back to live numbers (now invented)' : 'Simulate rare cases (invented numbers)';
}

if (typeof document.querySelector === 'function' && document.body) {
  labPanel = labBuildPanel();
  if (typeof MutationObserver === 'function') labObserver = new MutationObserver(labPaintAll);
  labPaintPanel();
  labRepaint();
}
