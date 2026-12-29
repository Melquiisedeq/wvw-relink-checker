// LAB (never merged). The skeleton of a lab's toggle panel: copy to site/js/lab.js on
// the lab branch, fill LAB_ITEMS and labRepaint(), and write the prototypes below it.
// Loaded just before js/boot.js (check-structure wants boot.js last). Everything the
// page shows goes through textContent. Earlier labs' reusable pieces are in
// .claude/tools/lab/pecas/ (README.md says what each has).

const LAB_KEY = 'wvw-lab-v1';
const LAB_VERSION = 2;          // bump when the defaults change: older saved choices are dropped
// One entry per control, in order. check: a toggle; radio: one of a few; button: an
// action (a "Simulate…" so the owner sees what a rare event looks like); section: a title.
const LAB_ITEMS = [
  { type: 'section', label: 'Where it opens' },
  { type: 'check', key: 'button', label: 'A · "VP race" beside Maps', on: true, cls: true },
  { type: 'check', key: 'number', label: 'B · the VP number itself', on: true, cls: true },
  { type: 'radio', key: 'chart', label: 'Chart', options: { need: '1 · Squares', track: '2 · Track', words: '3 · Words' }, value: 'need' },
  { type: 'radio', key: 'when', label: 'Moment of the week (real past weeks)', value: 'live',
    options: { live: 'Live now', first: 'First hours', close: 'Day 2, close', far: 'Day 5, long shot', rare: 'Day 4, one far ahead', last: 'Last day, 1st decided' } },
  { type: 'section', label: 'My favorite guild · the card' },
  { type: 'radio', key: 'fav', label: 'Border', value: 'breathe',
    options: { today: '0 · As today', border: '1 · Lit border, nothing moves', breathe: '2 · Lit border, soft glow', glint: '3 · Lit border, a light now and then' } },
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
  for (const k of ['border', 'breathe', 'glint']) document.documentElement.classList.toggle(`lab-fav-${k}`, labPrefs.fav === k);
  for (const it of LAB_ITEMS) if (it.cls) document.documentElement.classList.toggle(`lab-${it.key}`, !!labPrefs[it.key]);
}

// ---- the VP race (221-0) ----
// n: skirmishes finished; vp: 1st, 2nd, 3rd; won: how many of them the 2nd ended above the 1st, and the 3rd above the 2nd.
// From past weeks of the board table (1-1 07/11, 2-4 27/11, 2-3 27/11, 2-3 13/11).
const LAB_WHEN = {
  first: { n: 5, vp: [90, 80, 70], won: [2, 2] },
  close: { n: 24, vp: [563, 534, 413], won: [13, 4] }, far: { n: 60, vp: [1378, 1279, 1173], won: [35, 18] }, rare: { n: 48, vp: [1193, 964, 907], won: [12, 24] }, last: { n: 76, vp: [1713, 1612, 1608], won: [31, 34] },
};
const LAB_SKIRMISHES = 84;
let labRedraw = null;

const labRow = (m, id) => {
  const hour = (Math.round(Date.parse(m.start_time) / 3600000) + 2 * (id - 1)) % 24;
  return SKIRMISH_VP[m.id.charAt(0)][hour / 2];
};
// The tier as the charts read it: the sides from 1st to 3rd, and the two chases (2nd after 1st, 3rd after 2nd).
// Null when the table does not give the week's VP.
function labRace(m) {
  if (typeof hlVpHolds !== 'function' || !hlVpHolds(m)) return null;
  const rank = rankMatchByVictoryPoints(m);
  const colors = [...COLORS].sort((a, b) => rank[a] - rank[b]);
  const sim = LAB_WHEN[labPrefs.when];
  const n = sim ? sim.n : m.skirmishes.length - 1;
  // What a chaser wins back at most: 1st against 3rd in every skirmish left.
  let left = 0;
  for (let id = n + 1; id <= LAB_SKIRMISHES; id++) left += labRow(m, id)[0] - labRow(m, id)[2];
  const teams = colors.map((color, i) => {
    const id = matchTeamId(m, color);
    return { color, vp: sim ? sim.vp[i] : Number(m.victory_points[color]) || 0, name: id ? getTeamName(id) : color };
  });
  const rest = LAB_SKIRMISHES - n;
  const chases = [0, 1].map((i) => {
    const [ahead, behind] = [teams[i], teams[i + 1]];
    const gap = ahead.vp - behind.vp;
    const won = sim ? sim.won[i]
      : m.skirmishes.slice(0, n).filter((sk) => sk.scores[behind.color] > sk.scores[ahead.color]).length;
    // One place above in a skirmish is worth about half of 1st - 3rd: the share of the skirmishes left that wins the gap back.
    const share = left ? 0.5 + gap / left : 2;
    const of = Math.min(10, rest);
    return { ahead, behind, gap, place: i ? '2nd' : '1st', of, need: Math.max(1, Math.ceil(share * of - 0.05)),
      had: Math.round(n ? won / n * 10 : 0), out: gap > left, share };
  });
  return { n, rest, left, teams, chases, early: n < 12, sim: !!sim };
}

// The answer in words. On 72 matches of eight past weeks, by the share needed: up to 6 in 10, 173 of 640 came back; 7, 26 of
// 314; 8 or 9, 15 of 296; more, 0 of 478.
function labAnswer(c) {
  if (c.out) return ['no', 'No, it is decided'];
  if (c.share > 0.9) return ['no', 'Almost impossible'];
  if (c.share > 0.7) return ['hard', 'Very hard'];
  if (c.share > 0.6) return ['hard', 'Yes, but it is hard'];
  return ['yes', 'Yes, it is close'];
}
const labName = (t) => labEl('b', `lab-ink-${t.color}`, t.name);
function labAsk(c) {
  const p = labEl('p', 'lab-line');
  p.append('Can ', labName(c.behind), ' pass ', labName(c.ahead), '?');
  return p;
}
function labReply(c) {
  const [tone, words] = labAnswer(c);
  return labEl('p', `lab-answer lab-answer--${tone}`, words);
}
const labBehind = (c) => (c.gap ? `${withCommas(c.gap)} VP behind` : 'Level on VP');

// 1: how often the chaser has to beat the team ahead, over how often it did.
function labSquares(label, on, of, color, text) {
  const row = labEl('div', 'lab-tens');
  const cells = labEl('span', 'lab-cells');
  cells.setAttribute('aria-hidden', 'true');
  for (let k = 0; k < of; k++) cells.append(labEl('i', k < on ? `own-${color}` : ''));
  row.append(labEl('span', 'lab-tens-label', label), cells, labEl('b', null, text));
  return row;
}
function labNeedChart(box, race) {
  for (const c of race.chases) {
    const part = labEl('div', 'lab-pair');
    part.append(labAsk(c), labReply(c));
    if (!c.out) {
      const need = Math.min(c.need, c.of);
      part.append(labSquares('Needs to finish ahead in about', need, c.of, c.behind.color, `${need} of ${c.of < 10 ? `the last ${c.of}` : 10}`),
        labSquares('So far, finished ahead in', c.had, 10, c.behind.color, `${c.had} of 10`));
    }
    part.append(labEl('p', 'lab-under', labBehind(c)));
    box.append(part);
  }
}

// 2: the three teams on one track, by VP. The striped end is too far back to pass the leader.
function labTrackChart(box, race) {
  const top = race.teams[0];
  const span = Math.max(race.left, top.vp - race.teams[2].vp) || 1;
  const track = labEl('div', 'lab-road');
  const far = labEl('span', 'lab-road-far');
  far.style.width = `${Math.max(0, 1 - 0.45 * race.left / span) * 100}%`;
  track.append(far);
  race.teams.forEach((t, i) => {
    const gap = top.vp - t.vp;
    const lane = labEl('div', 'lab-road-lane');
    const at = (1 - gap / span) * 100;
    const runner = labEl('i', `lab-runner own-${t.color}`, String(i + 1));
    runner.style.left = `clamp(11px, ${at}%, calc(100% - 11px))`;
    const tag = labEl('span', 'lab-road-tag');
    tag.append(labName(t), i ? ` ${withCommas(gap)} VP behind` : ' leads');
    lane.append(runner, tag);
    track.append(lane);
  });
  const ends = labEl('p', 'lab-ends');
  ends.append(labEl('span', null, 'Too far to catch 1st'), labEl('span', null, '1st place'));
  box.append(track, ends);
  for (const c of race.chases) {
    const line = labEl('div', 'lab-pair lab-pair--tight');
    line.append(labAsk(c), labReply(c));
    box.append(line);
  }
}

// 3: the answer and what it takes, no drawing.
function labWordsChart(box, race) {
  for (const c of race.chases) {
    const part = labEl('div', `lab-card side-${c.behind.color}`);
    part.append(labEl('p', 'lab-card-title', `${c.place} place`), labAsk(c), labReply(c));
    if (!c.out) {
      const need = Math.min(c.need, c.of);
      const say = labEl('p', 'lab-say');
      say.append('Needs to finish ahead in about ', labEl('b', null, c.of < 10 ? `${need} of the last ${c.of}` : `${need} of every 10`),
        ' skirmishes. So far: ', labEl('b', null, `${c.had} of every 10`), '.');
      part.append(say);
    }
    box.append(part);
  }
}

const LAB_CHARTS = { need: labNeedChart, track: labTrackChart, words: labWordsChart };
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
  box.append(labEl('p', 'lab-left', `${race.rest} skirmish${race.rest === 1 ? '' : 'es'} left${race.sim ? ' · simulated' : ''}`));
  if (race.early) { box.append(popNote('Too early to tell. Come back after the first day.')); return; }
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
