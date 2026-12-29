// LAB (never merged). The skeleton of a lab's toggle panel: copy to site/js/lab.js on
// the lab branch, fill LAB_ITEMS and labRepaint(), and write the prototypes below it.
// Loaded just before js/boot.js (check-structure wants boot.js last). Everything the
// page shows goes through textContent. Earlier labs' reusable pieces are in
// .claude/tools/lab/pecas/ (README.md says what each has).

const LAB_KEY = 'wvw-lab-v1';
const LAB_VERSION = 1;          // bump when the defaults change: older saved choices are dropped
// One entry per control, in order. check: a toggle; radio: one of a few; button: an
// action (a "Simulate…" so the owner sees what a rare event looks like); section: a title.
const LAB_ITEMS = [
  { type: 'section', label: 'Where it opens' },
  { type: 'check', key: 'button', label: 'A · "VP race" beside Maps', on: true, cls: true },
  { type: 'check', key: 'number', label: 'B · the VP number itself', on: true, cls: true },
  { type: 'radio', key: 'chart', label: 'Chart', options: { gap: '1 · Gap', reach: '2 · Reach', end: '3 · Finish' }, value: 'gap' },
  { type: 'radio', key: 'when', label: 'Moment of the week (real past weeks)', value: 'live',
    options: { live: 'Live now', first: 'First hours', close: 'Day 2, close', far: 'Day 5, long shot', rare: 'Day 4, one far ahead', last: 'Last day, 1st decided' } },
  { type: 'section', label: 'My favorite guild · the card' },
  { type: 'radio', key: 'fav', label: 'Light', value: 'once',
    options: { today: '0 · As today', slow: '1 · One slow, faint light', once: '2 · One lap, then still', still: '3 · Always still' } },
];

// Called after any change: repaint whatever the prototypes draw.
function labRepaint() { if (labRedraw) labRedraw(); }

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
      const fs = labEl('fieldset', 'lab-radios lab-radios-block');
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
  for (const k of ['slow', 'once', 'still']) document.documentElement.classList.toggle(`lab-fav-${k}`, labPrefs.fav === k);
  for (const it of LAB_ITEMS) if (it.cls) document.documentElement.classList.toggle(`lab-${it.key}`, !!labPrefs[it.key]);
}

// ---- the VP race (221-0) ----
// n: skirmishes finished; vp: 1st, 2nd, 3rd. Read from past weeks of the board table (2-4 07/11 and others).
const LAB_WHEN = {
  first: { n: 5, share: true },
  close: { n: 24, vp: [563, 534, 413] },
  far: { n: 60, vp: [1378, 1279, 1173] },
  rare: { n: 48, vp: [1193, 964, 907] },
  last: { n: 76, vp: [1713, 1612, 1608] },
};
const LAB_SKIRMISHES = 84;
// Measured on 72 matches of eight past weeks: at no point did anyone come back from a gap above 43% of what was left to win back.
const LAB_FAR = 0.45;
// How far the pace missed a team's final VP, 8 in 10 times, after n skirmishes.
const LAB_MISS = [[12, 158], [24, 107], [36, 76], [48, 56], [60, 46], [72, 28], [78, 17], [84, 0]];
let labRedraw = null;

const labRow = (m, id) => {
  const hour = (Math.round(Date.parse(m.start_time) / 3600000) + 2 * (id - 1)) % 24;
  return SKIRMISH_VP[m.id.charAt(0)][hour / 2];
};
function labSum(m, from, to, take) {
  let s = 0;
  for (let id = from; id <= to; id++) s += take(labRow(m, id));
  return s;
}
function labMiss(n) {
  let [a, va] = LAB_MISS[0];
  for (const [b, vb] of LAB_MISS) {
    if (n <= b) return b === a ? vb : va + (vb - va) * (n - a) / (b - a);
    [a, va] = [b, vb];
  }
  return 0;
}
// The tier as the charts read it: the three sides from 1st to 3rd, each with the least and the most it can still end
// with and where this week's pace takes it. Null when the table does not give the week's VP.
function labRace(m) {
  if (typeof hlVpHolds !== 'function' || !hlVpHolds(m)) return null;
  const rank = rankMatchByVictoryPoints(m);
  const sides = [...COLORS].sort((a, b) => rank[a] - rank[b]);
  const sim = LAB_WHEN[labPrefs.when];
  const n = sim ? sim.n : m.skirmishes.length - 1;
  const first = labSum(m, 1, n, (r) => r[0]);
  const third = labSum(m, 1, n, (r) => r[2]);
  const most = labSum(m, n + 1, LAB_SKIRMISHES, (r) => r[0]);
  const least = labSum(m, n + 1, LAB_SKIRMISHES, (r) => r[2]);
  const teams = sides.map((color, i) => {
    let vp = Number(m.victory_points[color]) || 0;
    if (sim) vp = sim.vp ? sim.vp[i] : [first - 6, Math.round((first + third) / 2), third + 6][i];
    const share = first > third ? (vp - third) / (first - third) : 0.5;
    const id = matchTeamId(m, color);
    return { color, vp, name: id ? getTeamName(id) : color, low: vp + least, high: vp + most,
      pace: Math.round(vp + least + share * (most - least)) };
  });
  return { n, teams, left: most - least, early: n < 12, sim: !!sim };
}

// What a gap is worth against what is left: the words, and the tone of the line.
function labVerdict(gap, left) {
  if (gap > left) return ['out', 'is out of reach'];
  const f = left ? gap / left : 0;
  if (f > LAB_FAR) return ['rare', 'is almost out of reach'];
  if (f > 0.2) return ['long', 'is a long shot'];
  if (f > 0.1) return ['can', 'is still possible'];
  return ['close', 'is within reach'];
}
const labName = (t) => labEl('b', `lab-ink-${t.color}`, t.name);

function labGapChart(box, race) {
  for (const i of [0, 1]) {
    const ahead = race.teams[i];
    const behind = race.teams[i + 1];
    const gap = ahead.vp - behind.vp;
    const [tone, words] = labVerdict(gap, race.left);
    const part = labEl('div', `lab-pair lab-pair--${tone}`);
    const top = labEl('p', 'lab-line');
    top.append(labName(behind), gap ? ` is ${withCommas(gap)} VP behind ` : ' is level with ', labName(ahead));
    const track = labEl('div', 'lab-track');
    const fill = labEl('span', `lab-fill own-${behind.color}`);
    fill.style.width = `${race.left ? Math.min(100, Math.max(1.5, gap / race.left * 100)) : 100}%`;
    track.append(fill);
    if (gap <= race.left) {
      const mark = labEl('i', 'lab-mark');
      mark.style.left = `${LAB_FAR * 100}%`;
      track.append(mark);
    }
    const under = labEl('p', 'lab-under');
    const place = i === 0 ? '1st place' : '2nd place';
    under.append(labEl('b', null, `${place} ${words}`),
      labEl('span', null, gap > race.left ? `only ${withCommas(race.left)} left to win back` : `${withCommas(race.left)} left to win back`));
    part.append(top, track, under);
    box.append(part);
  }
  box.append(popNote('Full bar: all the VP a team can still win back before reset. White mark: no team came back from further than this in the last 8 weeks.'));
}

function labScale(race) {
  const lo = Math.min(...race.teams.map((t) => t.low));
  const hi = Math.max(...race.teams.map((t) => t.high));
  return (v) => `${(hi > lo ? (v - lo) / (hi - lo) : 0.5) * 100}%`;
}
function labReachChart(box, race) {
  const at = labScale(race);
  for (const t of race.teams) {
    const part = labEl('div', 'lab-reach');
    const head = labEl('p', 'lab-line');
    head.append(labName(t), labEl('span', 'lab-now', `${withCommas(t.vp)} now`));
    const lane = labEl('div', 'lab-lane');
    const line = labEl('span', `lab-thin own-${t.color}`);
    line.style.left = at(t.low);
    line.style.right = `calc(100% - ${at(t.high)})`;
    const dot = labEl('i', `lab-dot own-${t.color}`);
    dot.style.left = at(t.pace);
    lane.append(line, dot);
    const ends = labEl('p', 'lab-ends');
    ends.append(labEl('span', null, `worst ${withCommas(t.low)}`), labEl('b', null, `at this pace ${withCommas(t.pace)}`),
      labEl('span', null, `best ${withCommas(t.high)}`));
    part.append(head, lane, ends);
    box.append(part);
  }
  box.append(popNote('Worst: 3rd in every skirmish left. Best: 1st in every one.'));
}

function labEndChart(box, race) {
  const miss = Math.round(labMiss(race.n) / 5) * 5;
  const top = Math.max(...race.teams.map((t) => t.pace + miss)) || 1;
  const pct = (v) => `${v / top * 100}%`;
  for (const t of race.teams) {
    const part = labEl('div', 'lab-end');
    const head = labEl('p', 'lab-line');
    head.append(labName(t), labEl('span', 'lab-now', `${withCommas(t.vp)} now`), labEl('b', 'lab-total', `~${withCommas(t.pace)}`));
    const bar = labEl('div', 'lab-bar');
    const rest = labEl('span', `lab-rest own-${t.color}`);
    rest.style.width = pct(t.pace);
    const now = labEl('span', `lab-have own-${t.color}`);
    now.style.width = pct(t.vp);
    const err = labEl('i', 'lab-err');
    err.style.left = pct(t.pace - miss);
    err.style.width = pct(2 * miss);
    bar.append(rest, now, err);
    part.append(head, bar);
    box.append(part);
  }
  box.append(popNote(`Solid: VP so far. Faded: the rest of the week at this pace. In past weeks this was off by up to ${miss} VP per team, 8 times in 10.`));
}

const LAB_CHARTS = { gap: labGapChart, reach: labReachChart, end: labEndChart };
function labDraw(box, m) {
  const tabs = labEl('div', 'lab-tabs');
  for (const [k, text] of Object.entries(LAB_ITEMS.find((it) => it.key === 'chart').options)) {
    const b = labEl('button', k === labPrefs.chart ? 'is-on' : '', text);
    b.type = 'button';
    b.setAttribute('aria-pressed', String(k === labPrefs.chart));
    b.addEventListener('click', () => { labPrefs.chart = k; labChanged(); });
    tabs.append(b);
  }
  box.append(tabs);
  const race = labRace(m);
  if (!race) { box.append(popNote('No estimate for this week yet.')); return; }
  const left = LAB_SKIRMISHES - race.n;
  box.append(labEl('p', 'lab-left', `${left} skirmish${left === 1 ? '' : 'es'} left${race.sim ? ' · simulated' : ''}`));
  if (race.early) { box.append(popNote('Too early to tell: estimates start after the first 24 hours.')); return; }
  LAB_CHARTS[labPrefs.chart](box, race);
}

function labOpen(btn, tier) {
  openFollowed(btn, `Tier ${tier} VP race`, (popover, shown) => {
    popHeader(popover, `Tier ${tier} · VP race`);
    const draw = popBody(popover, shown, labDraw);
    let body = shown;
    labRedraw = () => { if (popover.isConnected) redrawInPlace(popover, btn, () => draw(body)); };
    return (next) => { body = next; draw(next); };
  });
}
function labTrigger(match, className) {
  const btn = labEl('button', className);
  const tier = match.id.split('-')[1];
  btn.type = 'button';
  btn.title = `VP race · Tier ${tier}`;
  markPopoverTrigger(btn);
  popoverMatches.set(btn, match);
  btn.addEventListener('click', (e) => { e.stopPropagation(); labOpen(btn, tier); });
  return btn;
}
function labTierButton(match) {
  const btn = labTrigger(match, 'icon-btn tier-action lab-race-btn');
  btn.setAttribute('aria-label', `Show the VP race of Tier ${match.id.split('-')[1]}`);
  btn.append(labEl('span', 'tier-map-label', 'VP race'));
  btn.insertAdjacentHTML('beforeend', '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" aria-hidden="true"><g stroke="currentColor" ' +
    'stroke-width="2.4" stroke-linecap="round"><path d="M3 6h17M3 12h11M3 18h6"/></g></svg>');
  return btn;
}
function labVpNumber(vpEl, match) {
  if (typeof vpEl.append !== 'function') return;
  const btn = labTrigger(match, 'lab-vp-hit');
  btn.setAttribute('aria-label', 'Show the VP race of this tier');
  vpEl.append(btn);
}
function labRebind(box, match) {
  if (typeof box.querySelectorAll !== 'function') return;
  for (const btn of box.querySelectorAll('.lab-race-btn,.lab-vp-hit')) rebindPopoverMatch(btn, match);
}

labPanel = labBuildPanel();
labPaintPanel();
labRepaint();
