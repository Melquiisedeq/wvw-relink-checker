// LAB (never merged). The skirmish fight, seen as it stands now: designs for the Closest
// match's bar and for the tier's rows, and five prepared states (invented skirmish scores),
// for the owner to pick from on the preview.
// Loaded just before js/boot.js. Everything the page shows goes through textContent.

const LAB_KEY = 'wvw-lab-v1';
const LAB_VERSION = 2;          // bump when the defaults change: older saved choices are dropped
// One entry per control, in order. radio: one of a few; section: a title.
// keep: false is never saved (a simulation never starts on a reload).
const LAB_STATES = { live: 'Live (real)', tight2: 'Tight for 2nd', close3: 'All three close', comfy: 'Comfortable', ending: 'Skirmish ending' };
const LAB_ITEMS = [
  { type: 'section', label: 'Closest match · bar' },
  { type: 'radio', key: 'closest', label: 'Closest', options: { today: 'Today', wide: '1 · Wide split', zoom: '2 · Zoomed tug', lanes: '3 · Two lanes' }, value: 'wide', block: true },
  { type: 'section', label: 'Tier · team rows' },
  { type: 'radio', key: 'tier', label: 'Tier', options: { today: 'Today', short: 'Short bar + VP gain', c: 'C · Battle mark' }, value: 'short', block: true },
  { type: 'radio', key: 'gainFmt', label: 'Short bar · the "+14 VP"', options: { a: '(a) amber tag', b: '(b) bold, no fill' }, value: 'a' },
  { type: 'radio', key: 'pctPos', label: '% position', options: { beside: 'beside', above: 'above', inside: 'inside' }, value: 'beside' },
  { type: 'radio', key: 'thr', label: 'C · a battle within', options: { 3: '3 %', 5: '5 %', 10: '10 %' }, value: '5' },
  { type: 'section', label: 'State', simTag: true },
  { type: 'radio', key: 'state', label: 'State', options: LAB_STATES, value: 'live', block: true, keep: false },
];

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
      if (it.type === 'radio' && it.keep !== false && Object.prototype.hasOwnProperty.call(it.options, v[it.key])) p[it.key] = v[it.key];
    }
  } catch { /* storage off or corrupt: the defaults */ }
  return p;
}
const labPrefs = labReadPrefs();
function labSave() {
  const kept = { ...labPrefs };
  for (const it of LAB_ITEMS) if (it.keep === false) delete kept[it.key];
  try { localStorage.setItem(LAB_KEY, JSON.stringify({ v: LAB_VERSION, ...kept })); } catch { /* fine */ }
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
    if (it.type === 'section') {
      const s = labEl('div', 'lab-section', it.label);
      if (it.simTag) s.appendChild(labEl('span', 'lab-simtag lab-sim-mark', 'Simulated'));
      body.appendChild(s);
    }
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
      const fs = labEl('fieldset', `lab-radios${it.block ? ' lab-radios-col' : ''}`);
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
  for (const c of body.querySelectorAll('input[data-toggle]')) c.checked = !!labPrefs[c.dataset.toggle];
  for (const r of body.querySelectorAll('input[type=radio]')) r.checked = labPrefs[r.name.slice(4)] === r.value;
  for (const it of LAB_ITEMS) if (it.cls) document.documentElement.classList.toggle(`lab-${it.key}`, !!labPrefs[it.key]);
  const sim = labPanel.querySelector('.lab-sim-mark');
  if (sim) sim.hidden = labPrefs.state === 'live';
}

// ---- the page's real DOM only: the unit tests load this file with a stand-in DOM ----
const LAB_DOM = typeof MutationObserver === 'function';

// ---- the states: the last skirmish's scores rewritten from the real leader; week and VP untouched ----
// Each value is a share of the leader's score, by the team's place in the week's VP (0 = 1st).
const LAB_SHARES = {
  tight2: [0.788, 1, 0.8],     // the week's 2nd leads the skirmish easily; 3rd and 1st 1.5 % apart
  close3: [0.96, 0.98, 1],     // the three about 2 % apart, the week's order upside down
  comfy: [1, 0.7, 0.45],
  ending: [0.8, 1, 0.985],     // the week's 2nd and 3rd 1.5 % apart for the skirmish's 1st: the Closest's pair tight at the end
};
const labSimCache = new WeakMap();
function labMatch(m) {
  const st = labPrefs.state;
  const shares = LAB_SHARES[st];
  if (!shares || !m || typeof m !== 'object' || !Array.isArray(m.skirmishes) || !m.skirmishes.length
    || !m.victory_points || !matchIsLive(m)) return m;
  const hit = labSimCache.get(m);
  if (hit && hit.st === st) return hit.m;
  const sks = m.skirmishes.slice();
  const last = sks[sks.length - 1];
  if (!last || !last.scores) return m;
  const lead = Math.max(1000, ...COLORS.map((c) => Number(last.scores[c]) || 0));
  const rank = rankMatchByVictoryPoints(m);
  const byWeek = [...COLORS].sort((a, b) => rank[a] - rank[b]);
  const scores = {};
  byWeek.forEach((c, i) => { scores[c] = Math.round(lead * shares[i]); });
  sks[sks.length - 1] = { ...last, scores };
  const sim = { ...m, skirmishes: sks };
  labSimCache.set(m, { st, m: sim });
  return sim;
}

// ---- Tier: a shorter bar, today's %, and the VP the place takes now ----
let labWaitTable = false;
// Each colour's VP from the running skirmish if it ended now; null with no table that holds.
function labGain(m) {
  if (typeof hlSkirmishVp !== 'function' || typeof hlVpHolds !== 'function') { labWaitTable = true; return null; }
  const sk = m.skirmishes && m.skirmishes[m.skirmishes.length - 1];
  if (!sk || !hlVpHolds(m)) return null;
  const sc = {};
  for (const c of COLORS) {
    const v = getSkirmishScore(m, c);
    if (v === null) return null;
    sc[c] = v;
  }
  return hlSkirmishVp(m, sk, sc);
}
function labGainEl(n) {
  const e = labEl('span', 'lab-gain');
  e.append(labEl('span', 'lab-gain-n', `+${n}`), labEl('span', 'lab-gain-u', ' VP'));
  e.title = 'VP this skirmish gives the team in its place now';
  return e;
}
// "above" and "inside": the bar and its % in one box (.lab-tw) that CSS lays out; "beside" and
// Today take them out again. The page finds both by class wherever they are (patchStandingSide).
function labPctPlace(row) {
  const want = labPrefs.tier !== 'today' && labPrefs.pctPos !== 'beside';
  const tw = row.querySelector(':scope > .lab-tw');
  const track = row.querySelector('.skirmish-bar-track');
  const pct = row.querySelector('.skirmish-bar-pct');
  if (!track || !pct) return;
  if (want && !tw) {
    const box = labEl('span', 'lab-tw');
    row.insertBefore(box, track);
    box.append(track, pct);
  } else if (!want && tw) {
    row.insertBefore(track, tw);
    row.insertBefore(pct, tw);
    tw.remove();
  }
}
const labGrids = () => [standingsGridNA, standingsGridEU];
function labAfterStandings(grid) {
  if (!LAB_DOM || !grid || typeof grid.querySelectorAll !== 'function') return;
  for (const box of grid.querySelectorAll(':scope > .standing-match')) {
    for (const e of box.querySelectorAll('.lab-gain, .lab-c-bracket, .lab-step, .lab-c-tag')) e.remove();
    for (const row of box.querySelectorAll('.skirmish-bar-row')) labPctPlace(row);
    const real = matchDataCache.get(box.dataset.matchId);
    const m = real && labMatch(real);
    if (labPrefs.tier === 'c' && m && matchIsLive(m) && box.querySelector(':scope > .standing-side')) {
      const sk = labSk(m);
      if (sk) labPaintC(box, m, sk);
    }
    if (labPrefs.tier !== 'short') continue;
    const vp = m && matchIsLive(m) && labGain(m);
    if (!vp) continue;
    for (const side of box.querySelectorAll(':scope > .standing-side')) {
      const row = side.querySelector('.skirmish-bar-row');
      const c = sideColorOf(side);
      if (row && c) row.appendChild(labGainEl(vp[c]));
    }
  }
}

// ---- Tier · C · Battle mark: today's bars and their %, the "+N VP" (with no table, the place)
// at their end; a bracket on the side ties two neighbours in the skirmish when they are within
// the threshold of the larger of the two.
const LAB_ORD = ['1st', '2nd', '3rd'];
// The skirmish under way: scores, the order by them (a tie by the week's place), the VP each place takes.
function labSk(m) {
  const sk = m.skirmishes && m.skirmishes[m.skirmishes.length - 1];
  if (!sk) return null;
  const sc = {};
  for (const c of COLORS) {
    const v = getSkirmishScore(m, c);
    if (v === null) return null;
    sc[c] = v;
  }
  const rank = rankMatchByVictoryPoints(m);
  const order = [...COLORS].sort((a, b) => sc[b] - sc[a] || rank[a] - rank[b]);
  const lead = sc[order[0]];
  const place = Object.fromEntries(COLORS.map((c) => [c, COLORS.filter((o) => sc[o] > sc[c]).length]));
  let vp = null;
  if (typeof hlSkirmishVp === 'function' && typeof hlVpHolds === 'function') vp = hlVpHolds(m) ? hlSkirmishVp(m, sk, sc) : null;
  else labWaitTable = true;
  const step = (c) => LAB_ORD[place[c]];
  const pct = (c) => (lead > 0 ? (sc[c] / lead) * 100 : 0);
  return { id: sk.id, sc, order, place, step, pct, gain: vp };
}
const labSeen = new WeakSet();
const labResize = typeof ResizeObserver === 'function'
  ? new ResizeObserver((entries) => { for (const e of entries) labPlaceC(e.target); }) : null;
function labPaintC(box, m, s) {
  const sides = {};
  for (const e of box.querySelectorAll(':scope > .standing-side')) sides[sideColorOf(e)] = e;
  for (const c of COLORS) {
    const row = sides[c] && sides[c].querySelector('.skirmish-bar-row');
    if (row) row.appendChild(s.gain ? labGainEl(s.gain[c]) : labEl('span', 'lab-step', s.step(c)));
  }
  const thr = Number(labPrefs.thr) || 5;
  const near = (a, b) => { const hi = Math.max(s.sc[a], s.sc[b]); return hi > 0 && ((hi - Math.min(s.sc[a], s.sc[b])) / hi) * 100 <= thr; };
  const [p1, p2, p3] = s.order;
  const top = near(p1, p2);
  const low = near(p2, p3);
  if (!top && !low) return;
  const who = top && low ? [p1, p2, p3] : top ? [p1, p2] : [p2, p3];
  const text = top && low ? 'Battle for 1st–3rd' : top ? 'Battle for 1st' : 'Battle for 2nd';
  const cards = who.map((c) => sides[c]).filter(Boolean)
    .sort((a, b) => (a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING ? -1 : 1));
  if (cards.length < 2) return;
  // The tag's room is kept in all three rows, so the three bars stay on one scale.
  for (const c of COLORS) {
    const row = sides[c] && sides[c].querySelector('.skirmish-bar-row');
    const tag = labEl('span', 'lab-c-tag', text);
    if (sides[c] !== cards[0]) tag.classList.add('lab-c-room');
    if (row) row.insertBefore(tag, row.querySelector('.lab-gain, .lab-step'));
  }
  const br = labEl('span', 'lab-c-bracket');
  br.setAttribute('aria-hidden', 'true');
  br.dataset.colors = cards.map(sideColorOf).join(' ');
  box.appendChild(br);
  labPlaceC(box);
  if (!labSeen.has(box)) { labSeen.add(box); labResize.observe(box); }
}
// The bar's middle, from the tier box's top (offsets: the slide's transforms are left out).
function labBarY(box, card) {
  const track = card.querySelector('.skirmish-bar-track');
  if (!track) return null;
  let y = track.offsetHeight / 2;
  for (let e = track; e && e !== box; e = e.offsetParent) y += e.offsetTop;
  return y;
}
// The bracket's side, solid where it ties two cards, dashed across a card it passes by;
// a tick at each card in the battle.
function labPlaceC(box) {
  const br = box.querySelector(':scope > .lab-c-bracket');
  if (!br) return;
  const linked = br.dataset.colors.split(' ').map((c) => box.querySelector(`:scope > .standing-side.side-${c}`));
  const ys = linked.map((card) => card && labBarY(box, card));
  if (ys.some((y) => y === null || y === undefined)) return;
  const top = Math.round(ys[0]);
  const bottom = Math.round(ys[ys.length - 1]);
  const segs = [];
  let from = top;
  for (const card of box.querySelectorAll(':scope > .standing-side')) {
    if (linked.includes(card)) continue;
    const y0 = card.offsetTop;
    const y1 = y0 + card.offsetHeight;
    if (y1 <= top || y0 >= bottom) continue;
    segs.push([from, y0, false], [y0, y1, true]);
    from = y1;
  }
  segs.push([from, bottom, false]);
  const parts = [...segs.map(([a, b, dash]) => ['lab-c-seg' + (dash ? ' lab-c-dash' : ''), a, b - a]),
    ...ys.map((y) => ['lab-c-tick', Math.round(y) - 1, 2])];
  br.replaceChildren(...parts.map(([cls, y, h]) => {
    const e = labEl('span', cls);
    e.style.top = `${y - top}px`;
    e.style.height = `${h}px`;
    return e;
  }));
  br.style.top = `${top}px`;
  br.style.height = `${bottom - top}px`;
}

// ---- Closest: the bar of the pair only (hlSkBar), the rest of the tile as on main ----
// 2 · Zoomed tug: the split's distance from the middle times LAB_ZOOM, held inside LAB_ZOOM_CAP
// of the middle so neither colour ever fills the bar. At 10, the 5,055 × 5,030 case (a 0.25-point
// share off the middle) moves the split 2.5 % of the bar; the cap is reached at a 59 × 41 split.
const LAB_ZOOM = 10;
const LAB_ZOOM_CAP = 0.45;
function labEnds(c) {
  const top = labEl('span', 'hl-gain-ends');
  for (const x of [c.a, c.b]) top.appendChild(labEl('span', `hl-gain side-${x.color}`, `+${c.sk.vp[x.color]} VP`));
  return top;
}
function labSplit(c, shareA, cls) {
  const box = labEl('span', `lab-split ${cls}`);
  const bar = labEl('span', 'hl-split');
  for (const [x, share] of [[c.a, shareA], [c.b, 1 - shareA]]) {
    const seg = labEl('span', `hl-seg hl-dot-${x.color}${c.lead && c.lead !== x ? ' hl-seg-dim' : ''}`);
    seg.style.flexGrow = String(share);
    bar.appendChild(seg);
  }
  box.append(bar, labEl('span', 'lab-mid'));
  return box;
}
function labSkBar(c) {
  const d = labPrefs.closest;
  if (d === 'today' || !c.sk) return null;
  const sa = c.sk.sc[c.a.color];
  const sb = c.sk.sc[c.b.color];
  const share = sa + sb ? sa / (sa + sb) : 0.5;
  const wrap = labEl('span', `hl-gain-bar lab-cl lab-cl-${d}`);
  if (d === 'wide' || d === 'zoom') {
    if (c.sk.vp) wrap.appendChild(labEnds(c));
    if (d === 'wide') wrap.appendChild(labSplit(c, share, 'lab-split-wide'));
    else {
      const off = Math.max(-LAB_ZOOM_CAP, Math.min(LAB_ZOOM_CAP, (share - 0.5) * LAB_ZOOM));
      wrap.appendChild(labSplit(c, 0.5 + off, 'lab-split-zoom'));
      const under = labEl('span', 'lab-under');
      for (const x of [c.a, c.b]) under.appendChild(labEl('span', `lab-under-n side-${x.color}`, hlNum(c.sk.sc[x.color])));
      wrap.appendChild(under);
    }
    return wrap;
  }
  // 3 · Two lanes: one bar per team, 0 to the larger of the two, its VP at its end.
  const top = Math.max(sa, sb);
  for (const x of [c.a, c.b]) {
    const lane = labEl('span', 'lab-lane');
    const track = labEl('span', 'lab-lane-track');
    const fill = labEl('span', `lab-lane-fill hl-dot-${x.color}${c.lead && c.lead !== x ? ' hl-seg-dim' : ''}`);
    fill.style.width = `${top > 0 ? Math.max(2, (c.sk.sc[x.color] / top) * 100) : 2}%`;
    track.appendChild(fill);
    lane.appendChild(track);
    lane.appendChild(labEl('span', `hl-gain lab-lane-vp side-${x.color}`, c.sk.vp ? `+${c.sk.vp[x.color]} VP` : ''));
    wrap.appendChild(lane);
  }
  return wrap;
}
// Before the tile is built: the ending state's minutes; and the tier, drawn before js/highlights.js
// had the VP table, is drawn again now that it has it.
function labClosestTile(c) {
  if (labWaitTable) { labWaitTable = false; setTimeout(labPaintAll, 0); }
  if (c.sk && labPrefs.state === 'ending') c.sk.left = 2;
  return null;
}

// ---- after a change in the panel ----
function labPaintAll() {
  for (const g of labGrids()) labAfterStandings(g);
  // paintHighlights skips a panel whose words have not changed; a new bar alone changes none.
  if (typeof paintHighlights === 'function') { hlSaid = ''; paintHighlights(); }
}
// A new state draws the board again, through the page's own render.
function labRerender() {
  for (const [grid, prefix] of [[standingsGridNA, '1-'], [standingsGridEU, '2-']]) {
    const ms = [...matchDataCache.values()].filter((m) => m && typeof m.id === 'string' && m.id.startsWith(prefix));
    if (!ms.length) continue;
    renderStandingsRegion(grid, ms);
    paintGuildFound(grid, false);
  }
  labPaintAll();
}
let labDrawnState = 'live';
function labRepaint() {
  if (!LAB_DOM) return;
  const html = document.documentElement;
  html.classList.toggle('lab-t-short', labPrefs.tier === 'short');
  html.classList.toggle('lab-t-c', labPrefs.tier === 'c');
  for (const k of ['above', 'inside']) html.classList.toggle(`lab-p-${k}`, labPrefs.pctPos === k);
  html.classList.toggle('lab-g-a', labPrefs.gainFmt === 'a');
  html.classList.toggle('lab-g-b', labPrefs.gainFmt === 'b');
  if (labPrefs.state !== labDrawnState) {
    labDrawnState = labPrefs.state;
    labRerender();
    labStatus(labPrefs.state === 'live' ? 'Real scores back.' : 'Simulated: invented skirmish scores in every live match; the week and its VP are real.');
  } else labPaintAll();
}

labPanel = labBuildPanel();
labPaintPanel();
labRepaint();
