// LAB (never merged). The skirmish fight, seen as it stands now: four designs and five
// prepared states (invented skirmish scores) for the owner to pick from on the preview.
// Loaded just before js/boot.js. Everything the page shows goes through textContent.

const LAB_KEY = 'wvw-lab-v1';
const LAB_VERSION = 1;          // bump when the defaults change: older saved choices are dropped
// One entry per control, in order. radio: one of a few; section: a title.
// keep: false is never saved (a simulation never starts on a reload).
const LAB_DESIGNS = { today: 'Today', a: 'A · Steps', b: 'B · Track', c: 'C · Battle mark', d: 'D · Closest, all three' };
const LAB_STATES = { live: 'Live (real)', tight2: 'Tight for 2nd', close3: 'All three close', comfy: 'Comfortable', ending: 'Skirmish ending' };
const LAB_ITEMS = [
  { type: 'section', label: 'Skirmish fight · design' },
  { type: 'radio', key: 'design', label: 'Design', options: LAB_DESIGNS, value: 'a', block: true },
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
const LAB_DOM = typeof MutationObserver === 'function' && typeof ResizeObserver === 'function';
const LAB_SK_MS = 2 * 60 * 60 * 1000;
const LAB_ORD = ['1st', '2nd', '3rd'];

// ---- the states: the last skirmish's scores rewritten from the real leader; week and VP untouched ----
// Each value is a share of the leader's score, by the team's place in the week's VP (0 = 1st).
const LAB_SHARES = {
  tight2: [0.788, 1, 0.8],     // the week's 2nd leads the skirmish easily; 3rd and 1st 1.5 % apart
  close3: [0.96, 0.98, 1],     // the three about 2 % apart, the week's order upside down
  comfy: [1, 0.7, 0.45],
  ending: [0.788, 1, 0.8],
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

// ---- what every design reads ----
function labLeftMin(m, sk) {
  if (labPrefs.state === 'ending') return 2;
  const end = Date.parse(m.start_time) + LAB_SK_MS * sk.id;
  const left = Math.ceil((end - (Date.now() - ownClockLead)) / 60000);
  return Number.isFinite(left) ? Math.min(120, Math.max(0, left)) : null;
}
const labLeftText = (n) => (n === null ? '' : n >= 60 ? `${Math.floor(n / 60)} h ${n % 60} min left` : n > 0 ? `${n} min left` : 'ending now');
let labWaitTable = false;
// The skirmish under way: scores, the order by them (a tie by the week's place), the place's step.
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
  const step = (c) => (vp ? `${vp[c]} VP` : LAB_ORD[place[c]]);
  const short = (c) => (vp ? String(vp[c]) : LAB_ORD[place[c]]);
  const pct = (c) => (lead > 0 ? (sc[c] / lead) * 100 : 0);
  return { id: sk.id, sc, order, place, step, short, pct, left: labLeftMin(m, sk) };
}
function labHead(s) {
  const head = labEl('span', 'lab-sk-head');
  head.append(labEl('span', 'lab-sk-title', `Skirmish ${s.id}`));
  const left = labLeftText(s.left);
  if (left) head.append(labEl('span', 'lab-sk-left', ` · ${left}`));
  return head;
}
const labName = (m, c) => getTeamName(matchTeamId(m, c));
// One line: dot, name (cut), bar from 0 to the leader, the step at its end.
function labRow(m, s, c, extra) {
  const row = labEl('span', `lab-sk-row side-${c}${extra ? ` ${extra}` : ''}`);
  const name = labEl('span', 'lab-sk-name');
  name.append(labEl('span', `lab-dot lab-dot-${c}`), labEl('span', 'lab-sk-nm', labName(m, c)));
  const track = labEl('span', 'lab-sk-track');
  const fill = labEl('span', `lab-sk-fill lab-bg-${c}`);
  fill.style.width = `${Math.max(3, s.pct(c))}%`;
  track.appendChild(fill);
  track.setAttribute('aria-hidden', 'true');
  row.append(name, track, labEl('span', 'lab-step', s.step(c)));
  return row;
}

// ---- the tier boxes ----
const labGrids = () => [standingsGridNA, standingsGridEU];
function labAfterStandings(grid) {
  if (!LAB_DOM || !grid || typeof grid.querySelectorAll !== 'function') return;
  for (const box of grid.querySelectorAll(':scope > .standing-match')) labPaintTier(box);
}
function labPaintTier(box) {
  for (const e of box.querySelectorAll('.lab-sk, .lab-c-bracket, .lab-step, .lab-c-tag')) e.remove();
  const real = matchDataCache.get(box.dataset.matchId);
  const m = real && labMatch(real);
  if (!m || !matchIsLive(m) || !box.querySelector(':scope > .standing-side')) return;
  const s = labSk(m);
  if (!s) return;
  const d = labPrefs.design;
  if (d === 'a') labPaintA(box, m, s);
  if (d === 'b') labPaintB(box, m, s);
  if (d === 'c') labPaintC(box, m, s);
}

function labPaintA(box, m, s) {
  const blk = labEl('div', 'lab-sk lab-sk-a');
  blk.setAttribute('role', 'group');
  blk.setAttribute('aria-label', `Skirmish ${s.id}, ${labLeftText(s.left)}`);
  blk.appendChild(labHead(s));
  for (const c of s.order) blk.appendChild(labRow(m, s, c));
  box.appendChild(blk);
}

// B: one rail, the three marks on it; a badge over each, stacked in lanes when two would touch.
const labSeen = new WeakSet();
const labResize = LAB_DOM ? new ResizeObserver((entries) => {
  for (const e of entries) {
    if (e.target.classList.contains('lab-b-rail')) labPlaceB(e.target.closest('.lab-sk-b'));
    else if (e.target.classList.contains('standing-match')) labPlaceC(e.target);
  }
}) : null;
function labPaintB(box, m, s) {
  const blk = labEl('div', 'lab-sk lab-sk-b');
  blk.setAttribute('role', 'group');
  blk.setAttribute('aria-label', `Skirmish ${s.id}, ${labLeftText(s.left)}`);
  blk.appendChild(labHead(s));
  const rail = labEl('div', 'lab-b-rail');
  rail.appendChild(labEl('span', 'lab-b-line'));
  const names = labEl('div', 'lab-b-names');
  for (const c of s.order) {
    const mark = labEl('span', `lab-b-mark side-${c}`);
    mark.dataset.pct = String(Math.min(100, Math.max(0, s.pct(c))));
    mark.append(labEl('span', `lab-b-tick lab-bg-${c}`), labEl('span', `lab-b-dot lab-bg-${c}`), labEl('span', `lab-b-badge lab-bd-${c}`, s.short(c)));
    rail.appendChild(mark);
    const nm = labEl('span', `lab-b-name lab-tx-${c}`, labName(m, c));
    nm.dataset.color = c;
    names.appendChild(nm);
  }
  // Said whole for a screen reader; the rail is a picture of it.
  const said = labEl('span', 'sr-only', s.order.map((c) => `${labName(m, c)} ${LAB_ORD[s.place[c]]}, ${s.step(c)}`).join('; '));
  rail.setAttribute('aria-hidden', 'true');
  names.setAttribute('aria-hidden', 'true');
  blk.append(rail, names, said);
  box.appendChild(blk);
  labPlaceB(blk);
  if (!labSeen.has(rail)) { labSeen.add(rail); labResize.observe(rail); }
}
const LAB_B_LANE = 18;
function labPlaceB(blk) {
  if (!blk) return;
  const rail = blk.querySelector('.lab-b-rail');
  const w = rail.clientWidth;
  if (!w) return;
  // Each badge's centre kept inside the rail; two closer than their widths go to different lanes.
  const marks = [...rail.querySelectorAll('.lab-b-mark')].map((e) => {
    const badge = e.querySelector('.lab-b-badge');
    const x = (Number(e.dataset.pct) / 100) * w;
    const bw = badge.offsetWidth;
    return { e, badge, x, bw, bx: Math.min(w - bw / 2, Math.max(bw / 2, x)) };
  }).sort((a, b) => b.x - a.x);
  const lanes = [];
  for (const k of marks) {
    let l = 0;
    while ((lanes[l] || []).some((o) => Math.abs(o.bx - k.bx) < (o.bw + k.bw) / 2 + 3)) l++;
    (lanes[l] = lanes[l] || []).push(k);
    k.lane = l;
  }
  for (const k of marks) {
    k.e.style.left = `${k.x}px`;
    k.badge.style.left = `${k.bx - k.x}px`;
    k.badge.style.bottom = `${12 + k.lane * LAB_B_LANE}px`;
    k.e.querySelector('.lab-b-tick').style.height = `${8 + k.lane * LAB_B_LANE}px`;
  }
  const h = `${12 + lanes.length * LAB_B_LANE}px`;
  if (rail.style.height !== h) rail.style.height = h;
  // The names under the rail only if all three fit apart; else the colour says it.
  const names = blk.querySelector('.lab-b-names');
  names.hidden = false;
  const at = Object.fromEntries(marks.map((k) => [k.e.className.match(/side-(\w+)/)[1], k.x]));
  const list = [...names.children].map((n) => ({ n, w: n.offsetWidth, x: at[n.dataset.color] }))
    .map((k) => ({ ...k, l: Math.min(w - k.w, Math.max(0, k.x - k.w / 2)) })).sort((a, b) => a.l - b.l);
  const fit = list.every((k, i) => i === 0 || k.l >= list[i - 1].l + list[i - 1].w + 6);
  names.hidden = !fit;
  if (fit) for (const k of list) k.n.style.left = `${k.l}px`;
}

// C: today's bars, without the %, the step at their end; a bracket on the side ties two
// neighbours in the skirmish when they are within the threshold of the larger of the two.
function labPaintC(box, m, s) {
  const sides = {};
  for (const e of box.querySelectorAll(':scope > .standing-side')) sides[sideColorOf(e)] = e;
  for (const c of COLORS) {
    const row = sides[c] && sides[c].querySelector('.skirmish-bar-row');
    if (row) row.appendChild(labEl('span', 'lab-step', s.step(c)));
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
    const tag = labEl('span', 'lab-c-tag', sides[c] === cards[0] ? text : '');
    if (sides[c] !== cards[0]) tag.classList.add('lab-c-room');
    if (row) row.insertBefore(tag, row.querySelector('.lab-step'));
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

// ---- D: the Closest match with the three teams of its skirmish ----
function labClosestTile(c) {
  if (labWaitTable) { labWaitTable = false; setTimeout(labPaintAll, 0); }
  if (c.sk && labPrefs.state === 'ending') c.sk.left = 2;
  if (labPrefs.design !== 'd' || !c.sk || c.fresh) return null;
  const s = labSk(c.m);
  if (!s) return null;
  const rows = labEl('span', 'lab-sk lab-sk-d');
  for (const x of s.order) rows.appendChild(labRow(c.m, s, x, x === c.a.color || x === c.b.color ? 'lab-pair' : 'lab-third'));
  const f = hlFav(c);
  const body = [hlBig(hlNum(c.gap), 'VP apart'), rows, hlWeekRows(c), hlFavFoot(c)];
  return hlTile({ key: 'close', cls: 'hl-close', icon: hlScales(f.tied ? 0 : f.x === c.b ? 1 : -1), label: 'Closest match', chip: hlChip(c.m.id),
    body, go: () => goToTier(getTeamName(matchTeamId(c.m, c.a.color)), undefined, c.m.id,
      [c.a, c.b].map((x) => [getTeamName(matchTeamId(c.m, x.color)), x.color])), aria: hlClosestSaid(c) });
}

// ---- after a change in the panel ----
function labPaintAll() {
  for (const g of labGrids()) labAfterStandings(g);
  if (typeof paintHighlights === 'function') paintHighlights();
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
  for (const k of Object.keys(LAB_DESIGNS)) document.documentElement.classList.toggle(`lab-d-${k}`, labPrefs.design === k);
  if (labPrefs.state !== labDrawnState) {
    labDrawnState = labPrefs.state;
    labRerender();
    labStatus(labPrefs.state === 'live' ? 'Real scores back.' : 'Simulated: invented skirmish scores in every live match; the week and its VP are real.');
  } else labPaintAll();
}

labPanel = labBuildPanel();
labPaintPanel();
labRepaint();
