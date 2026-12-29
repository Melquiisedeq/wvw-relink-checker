// LAB (never merged). The skeleton of a lab's toggle panel: copy to site/js/lab.js on
// the lab branch, fill LAB_ITEMS and labRepaint(), and write the prototypes below it.
// Loaded just before js/boot.js (check-structure wants boot.js last). Everything the
// page shows goes through textContent. Earlier labs' reusable pieces are in
// .claude/tools/lab/pecas/ (README.md says what each has).

const LAB_KEY = 'wvw-lab-v1';
const LAB_VERSION = 6;          // bump when the defaults change: older saved choices are dropped
// One entry per control, in order. check: a toggle; radio: one of a few; button: an
// action (a "Simulate…" so the owner sees what a rare event looks like); section: a title.
const LAB_ITEMS = [
  { type: 'section', label: 'Where it opens' },
  { type: 'radio', key: 'door', label: 'Button (1 to 5 on the tier, 6 to 14 at the VP)', value: 'mini', options: {
    word: '1 · Text and icon', mini: '2 · The real lines, tiny', track: '3 · A little track', state: '4 · How the fight for 1st is',
    gap: '5 · The gap between two cards',
    chip: '6 · VP: the box is a key', glyph: '7 · VP: a chart for the word VP', corner: '8 · VP: a badge on the corner',
    chev: '9 · VP: an arrow at the end of the box', arrow: '10 · VP: the arrow is a key', eta: '11 · VP: the likely finish under it',
    handle: '12 · VP: a small tab under it', gain: '13 · VP: the +VP below is the key', key: '14 · VP: a key like the other numbers have' } },
  { type: 'radio', key: 'chart', label: 'Screen', options: { path: 'Path', finish: 'Finish' }, value: 'path' },
  { type: 'radio', key: 'when', label: 'Moment of the week (real past weeks)', value: 'live',
    options: { live: 'Live now', first: 'First hours', close: 'Day 2, close', far: 'Day 5, long shot', rare: 'Day 4, one far ahead', last: 'Last day, 1st decided' } },
  { type: 'section', label: 'My favorite guild · the card' },
  { type: 'radio', key: 'fav', label: 'Border', value: 'glint',
    options: { today: '0 · As today', border: '1 · Lit border, nothing moves', breathe: '2 · Lit border, soft glow', glint: '3 · Lit border, one light always going round' } },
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
  for (const k of Object.keys(LAB_ITEMS.find((it) => it.key === 'door').options)) document.documentElement.classList.toggle(`lab-door-${k}`, labPrefs.door === k);
  document.documentElement.classList.toggle('lab-at-vp', !['word', 'mini', 'track', 'gap', 'state'].includes(labPrefs.door));
  for (const k of ['border', 'breathe', 'glint']) document.documentElement.classList.toggle(`lab-fav-${k}`, labPrefs.fav === k);
  for (const it of LAB_ITEMS) if (it.cls) document.documentElement.classList.toggle(`lab-${it.key}`, !!labPrefs[it.key]);
}

// ---- the VP race (221-0) ----
// Past weeks of the board table, a letter per skirmish: the places of red, blue and green, 9r + 3b + g from 'A'.
const LAB_WEEKS = {
  '2026-11-07 1-1': 'TVVPPPVTVTTTTVVVPPVFLLTLTTPPVVTLTTVTTVPVVPPVTTTTTTPVLPPFFLTLTVPPHPTTTTTLTVPVVTHTLTTL',
  '2026-11-13 2-3': 'VLLLFTHVFHTHLLLTHPHTFFTLPFHHHFFTVFHVLVHVFVLTHHPPHHPPHLHTTFHLVHHVPPHLHTPVFFPPHTTTPPPP',
  '2026-11-27 2-3': 'LFFLFHHFFHHHFTVTHHFFHHHHFFHPVHHTTHHHHFLTLLHFFFHHFFPTLTFFLFHFHPHLTFFFFFFHHFVTFTFFVFVH',
  '2026-11-27 2-4': 'TLTLFFHLPHLTLFFFFFHLPTLHVFLHFHHFTLLTTLVHHHHFPFHTTFFHHHHTVHPVLLTHFHHHTLHPLFFHHHFVPFHT',
};
const LAB_WHEN = {
  first: { week: '2026-11-07 1-1', n: 5 },
  close: { week: '2026-11-07 1-1', n: 24 },
  far: { week: '2026-11-27 2-4', n: 60 },
  rare: { week: '2026-11-27 2-3', n: 48 },
  last: { week: '2026-11-13 2-3', n: 76 },
};
const LAB_SKIRMISHES = 84;
// How far the pace missed a team's final VP, 8 times in 10, after n skirmishes; on the way there the miss grows by the
// power below (measured on the same 72 matches: 80% of the points fall inside).
const LAB_MISS = [[12, 158], [24, 107], [36, 76], [48, 56], [60, 46], [72, 28], [78, 17], [84, 0]];
const LAB_GROW = 0.75;
let labRedraw = null;

// The VP of each place in skirmish `id` of a week of `region` ('1' starts at 02:00 UTC, '2' at 18:00).
const labRow = (region, id) => SKIRMISH_VP[region][(((region === '1' ? 2 : 18) + 2 * (id - 1)) % 24) / 2];
function labMiss(n) {
  let [a, va] = LAB_MISS[0];
  for (const [b, vb] of LAB_MISS) {
    if (n <= b) return b === a ? vb : va + (vb - va) * (n - a) / (b - a);
    [a, va] = [b, vb];
  }
  return 0;
}
// The places of each finished skirmish, as { red, blue, green }: of the match, or of the past week chosen in the panel.
function labPlaces(m) {
  const sim = LAB_WHEN[labPrefs.when];
  if (!sim) {
    return { region: m.id.charAt(0), sim: false, places: m.skirmishes.slice(0, -1).map((sk) =>
      Object.fromEntries(COLORS.map((c) => [c, COLORS.filter((o) => sk.scores[o] > sk.scores[c]).length]))) };
  }
  return { region: sim.week.split(' ')[1].charAt(0), sim: true, places: [...LAB_WEEKS[sim.week].slice(0, sim.n)].map((ch) => {
    const k = ch.charCodeAt(0) - 65;
    return { red: Math.floor(k / 9), blue: Math.floor(k % 9 / 3), green: k % 3 };
  }) };
}
// The tier as the screens read it: the sides from 1st to 3rd, each with its VP after every skirmish (`past`) and where
// the week's pace takes it (`ahead`), and the two chases (2nd after 1st, 3rd after 2nd). Null when the table does not
// give the week's VP.
function labRace(m) {
  if (typeof hlVpHolds !== 'function' || !hlVpHolds(m)) return null;
  const { region, sim, places } = labPlaces(m);
  const n = places.length;
  const rest = LAB_SKIRMISHES - n;
  const all = COLORS.map((color) => {
    const past = [0];
    places.forEach((p, i) => past.push(past[i] + labRow(region, i + 1)[p[color]]));
    const id = matchTeamId(m, color);
    return { color, past, vp: past[n], name: id ? getTeamName(id) : color };
  });
  const rank = rankMatchByVictoryPoints(m);
  const teams = all.sort((a, b) => b.vp - a.vp || rank[a.color] - rank[b.color]);
  let first = 0;
  let third = 0;
  for (let id = 1; id <= n; id++) { first += labRow(region, id)[0]; third += labRow(region, id)[2]; }
  let left = 0;
  for (const t of teams) {
    const share = first > third ? (t.vp - third) / (first - third) : 0.5;
    t.ahead = [t.vp];
    left = 0;
    for (let id = n + 1; id <= LAB_SKIRMISHES; id++) {
      const [hi, , lo] = labRow(region, id);
      left += hi - lo;
      t.ahead.push(t.ahead[id - n - 1] + lo + share * (hi - lo));
    }
    t.end = Math.round(t.ahead[rest]);
  }
  const chases = [0, 1].map((i) => {
    const [ahead, behind] = [teams[i], teams[i + 1]];
    const gap = ahead.vp - behind.vp;
    const won = places.filter((p) => p[behind.color] < p[ahead.color]).length;
    // One place above in a skirmish is worth about half of 1st - 3rd: the share of the skirmishes left that wins the gap back.
    const share = left ? 0.5 + gap / left : 2;
    const of = Math.min(10, rest);
    return { ahead, behind, gap, of, need: Math.max(1, Math.ceil(share * of - 0.05)), had: Math.round(n ? won / n * 10 : 0), out: gap > left, share };
  });
  return { n, rest, teams, chases, early: n < 12, sim, start: Date.parse(m.start_time) };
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
function labAnswers(box, race) {
  for (const c of race.chases) {
    const line = labEl('div', 'lab-pair lab-pair--tight');
    line.append(labAsk(c), labReply(c));
    if (!c.out) {
      const why = labEl('p', 'lab-why');
      const need = Math.min(c.need, c.of);
      why.append('Must finish ahead in ', labEl('b', null, c.of < 10 ? `~${need} of the last ${c.of}` : `~${need} of 10`),
        ' skirmishes, so far ', labEl('b', null, c.of < 10 ? `${c.had} of 10` : String(c.had)));
      line.append(why);
    }
    box.append(line);
  }
}

// 1: the week as three lines, each team against the middle of the tier (raw VP climbs so alike that the lines would
// lie on each other): so far, then the likely path, in the shade of where it can end.
const labSvg = (tag, attrs, text) => {
  const e = document.createElementNS('http://www.w3.org/2000/svg', tag);
  for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v);
  if (text !== undefined) e.textContent = text;
  return e;
};
function labPathChart(box, race) {
  const W = 320;
  const H = 212;
  const [left, right, top, bottom] = [4, 32, 16, 22];
  const { n, rest, teams } = race;
  const mid = (list, i) => teams.reduce((s, t) => s + t[list][i], 0) / 3;
  const miss = labMiss(n);
  const wide = (k) => (rest ? miss * (k / rest) ** LAB_GROW : 0);
  const lines = teams.map((t) => ({ t, past: t.past.map((v, i) => v - mid('past', i)), ahead: t.ahead.map((v, i) => v - mid('ahead', i)) }));
  const ys = lines.flatMap((l) => [...l.past, ...l.ahead.map((v, k) => v + wide(k)), ...l.ahead.map((v, k) => v - wide(k))]);
  const [lo, hi] = [Math.min(...ys), Math.max(...ys)];
  const x = (i) => left + i / LAB_SKIRMISHES * (W - left - right);
  const y = (v) => top + (hi - v) / (hi - lo || 1) * (H - top - bottom);
  const at = (i, v) => `${x(i).toFixed(1)} ${y(v).toFixed(1)}`;
  const svg = labSvg('svg', { viewBox: `0 0 ${W} ${H}`, class: 'lab-path', role: 'img',
    'aria-label': `Likely finish: ${teams.map((t) => `${t.name} about ${withCommas(t.end)} VP`).join(', ')}` });
  svg.append(labSvg('rect', { x: x(n), y: top, width: x(LAB_SKIRMISHES) - x(n), height: H - top - bottom, class: 'lab-path-next' }));
  for (const mark of dayMarks(race.start, LAB_SKIRMISHES)) {
    if (x(LAB_SKIRMISHES) - x(mark.at) < 22) continue;
    svg.append(labSvg('line', { x1: x(mark.at), x2: x(mark.at), y1: top, y2: H - bottom, class: 'lab-path-day' }),
      labSvg('text', { x: x(mark.at) + 2, y: H - 8, class: 'lab-path-small' }, mark.name));
  }
  for (const { t, ahead } of lines) {
    const edge = [...ahead.map((v, k) => at(n + k, v + wide(k))), ...ahead.map((v, k) => at(n + k, v - wide(k))).reverse()];
    svg.append(labSvg('path', { d: `M${edge.join('L')}Z`, class: `lab-path-shade lab-path-${t.color}` }));
  }
  for (const { t, past, ahead } of lines) {
    svg.append(labSvg('path', { d: `M${past.map((v, i) => at(i, v)).join('L')}`, class: `lab-path-line lab-path-${t.color}` }),
      labSvg('path', { d: `M${ahead.map((v, k) => at(n + k, v)).join('L')}`, class: `lab-path-line lab-path-likely lab-path-${t.color}` }),
      labSvg('circle', { cx: x(n), cy: y(past[n]), r: 4, class: `lab-path-dot lab-path-${t.color}` }));
  }
  svg.append(labSvg('line', { x1: x(n), x2: x(n), y1: top, y2: H - bottom, class: 'lab-path-now' }),
    labSvg('text', { x: x(n), y: 11, class: 'lab-path-small lab-path-bright', 'text-anchor': x(n) > W - 90 ? 'end' : 'middle' }, 'now'),
    labSvg('text', { x: W - 2, y: 11, class: 'lab-path-small lab-path-bright', 'text-anchor': 'end' }, 'at reset'));
  // The three places at the right, kept a line apart; the VP is the other screen's.
  const spots = lines.map((l) => y(l.ahead[rest]));
  for (let i = 1; i < 3; i++) spots[i] = Math.max(spots[i], spots[i - 1] + 15);
  const over = Math.max(0, spots[2] - (H - bottom - 2));
  for (let i = 2; i >= 0; i--) spots[i] = Math.min(spots[i] - (i === 2 ? over : 0), i < 2 ? spots[i + 1] - 15 : Infinity);
  lines.forEach(({ t }, i) => svg.append(labSvg('text', { x: W - 2, y: spots[i] + 4, class: `lab-path-end lab-path-${t.color}`, 'text-anchor': 'end' },
    ['1st', '2nd', '3rd'][i])));
  box.append(svg);
  box.append(popNote('Dotted: the likely path. Shade: where it may still go.'));
  labAnswers(box, race);
}

// 2: the final VP if the pace holds.
function labFinishChart(box, race) {
  const top = race.teams.reduce((v, t) => Math.max(v, t.end), 1);
  box.append(labEl('p', 'lab-lead', 'If the week goes on like this:'));
  race.teams.forEach((t, i) => {
    const part = labEl('div', 'lab-end');
    const head = labEl('p', 'lab-line');
    head.append(labEl('span', `rank-badge rank-${i + 1}`, String(i + 1)), labName(t), labEl('b', 'lab-total', `~${withCommas(t.end)}`));
    const bar = labEl('div', 'lab-bar');
    const rest = labEl('span', `lab-rest own-${t.color}`);
    rest.style.width = `${t.end / top * 100}%`;
    const now = labEl('span', `lab-have own-${t.color}`, withCommas(t.vp));
    now.style.width = `${t.vp / top * 100}%`;
    bar.append(rest, now);
    part.append(head, bar);
    box.append(part);
  });
  box.append(popNote(`Bright: VP now. Faded: what is still to come. Give or take ${Math.round(labMiss(race.n) / 5) * 5} VP per team.`));
}

const LAB_CHARTS = { path: labPathChart, finish: labFinishChart };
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
    popover.classList.add('lab-race');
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
  btn.insertAdjacentHTML('beforeend', '<svg class="lab-door-icon" width="15" height="15" viewBox="0 0 24 24" fill="none" aria-hidden="true"><g stroke="currentColor" ' +
    'stroke-width="2.4" stroke-linecap="round"><path d="M3 6h17M3 12h11M3 18h6"/></g></svg>');
  btn.append(labEl('span', 'lab-door-live'));
  labDoor(btn, match);
  return btn;
}
// The week so far as one small line for each colour, against the middle of the tier, in a box of w by h.
function labLines(match, w, h) {
  const vp = { red: 0, blue: 0, green: 0 };
  const rows = match.skirmishes.slice(0, -1).map((sk) => {
    const got = hlSkirmishVp(match, sk, sk.scores);
    for (const c of COLORS) vp[c] += got[c];
    const mid = (vp.red + vp.blue + vp.green) / 3;
    return COLORS.map((c) => vp[c] - mid);
  });
  const all = rows.flat();
  const [lo, hi] = [Math.min(...all), Math.max(...all)];
  return Object.fromEntries(COLORS.map((c, k) => [c, `M${rows.map((row, i) =>
    `${(1 + i / (rows.length - 1) * (w - 2)).toFixed(1)} ${(2 + (hi - row[k]) / (hi - lo || 1) * (h - 4)).toFixed(1)}`).join('L')}`]));
}
// 6 to 14: what the VP box of each card carries, all of it there and shown by the choice in the panel.
const LAB_GLYPH = '<svg viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="M3 18 9 11l4 4 8-10" stroke="currentColor" stroke-width="3" ' +
  'stroke-linecap="round" stroke-linejoin="round"/></svg>';
function labDressVp(box, match) {
  if (typeof hlVpHolds !== 'function' || !hlVpHolds(match) || match.skirmishes.length < 5) return;
  const race = labRace(match);
  for (const color of COLORS) {
    const side = box.querySelector(`:scope > .standing-side.side-${color}`);
    const vpEl = side && side.querySelector('.standing-vp');
    const bar = side && side.querySelector('.skirmish-bar-row');
    if (!vpEl) continue;
    if (!vpEl.querySelector('.lab-vp-hit')) {
      const hit = labTrigger(match, 'lab-vp-hit');
      hit.setAttribute('aria-label', 'Show the VP race of this tier');
      const art = labEl('span', 'lab-vp-art');
      art.setAttribute('aria-hidden', 'true');
      art.insertAdjacentHTML('beforeend', `<span class="lab-vp-glyph">${LAB_GLYPH}</span><span class="lab-vp-corner">${LAB_GLYPH}</span>` +
        `<span class="lab-vp-key">${LAB_GLYPH}</span><span class="lab-vp-eta"></span><span class="lab-vp-chev">›</span>` +
        '<span class="lab-vp-handle"><svg viewBox="0 0 12 6" fill="none"><path d="m2 1.2 4 3.4 4-3.4" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg></span>');
      vpEl.append(art, hit);
    }
    if (bar && !bar.querySelector('.lab-gain-hit')) {
      const hit = labTrigger(match, 'lab-gain-hit');
      hit.setAttribute('aria-label', 'Show the VP race of this tier');
      bar.append(hit);
    }
    const team = race && !race.early && race.teams.find((t) => t.color === color);
    vpEl.querySelector('.lab-vp-eta').textContent = team ? `→ ~${withCommas(team.end)}` : '';
  }
  for (const hit of box.querySelectorAll('.lab-vp-hit,.lab-gain-hit')) rebindPopoverMatch(hit, match);
}
// The live picture in the button: the week's three lines (2) or the three teams by VP (3). js/highlights.js, with the
// table of VP, comes after the board: until then the button has its words alone.
function labDoor(btn, match) {
  const live = btn.querySelector && btn.querySelector('.lab-door-live');
  if (!live) return;
  live.textContent = '';
  const teams = [...COLORS].map((color) => ({ color, vp: Number(match.victory_points?.[color]) || 0 })).sort((a, b) => b.vp - a.vp);
  const track = labEl('span', 'lab-mini-track');
  const span = Math.max(teams[0].vp - teams[2].vp, 60);
  for (const t of [...teams].reverse()) {
    const dot = labEl('i', `lab-mini-dot lab-own-${t.color}`);
    dot.style.left = `${(1 - (teams[0].vp - t.vp) / span) * 100}%`;
    track.append(dot);
  }
  live.append(track);
  if (typeof hlVpHolds !== 'function' || !hlVpHolds(match) || match.skirmishes.length < 5) return;
  const race = labRace(match);
  if (race && !race.early) {
    const [tone] = labAnswer(race.chases[0]);
    const word = race.chases[0].out ? 'decided' : { yes: 'close', hard: 'hard', no: 'almost over' }[tone];
    live.append(labEl('span', `lab-fight lab-fight--${tone}`, word));
  }
  const lines = labLines(match, 34, 18);
  const svg = labSvg('svg', { viewBox: '0 0 34 18', width: 34, height: 18, class: 'lab-mini', 'aria-hidden': 'true' });
  for (const c of COLORS) svg.append(labSvg('path', { class: `lab-path-${c}`, d: lines[c] }));
  live.append(svg);
}
// 4: a key on the seam between two cards, with the VP between them.
function labGaps(box, match) {
  if (typeof box.querySelectorAll !== 'function' || typeof ResizeObserver !== 'function') return;
  const sides = [...box.children].filter((e) => e.classList.contains('standing-side'));
  if (sides.length !== 3) return;
  let gaps = [...box.querySelectorAll(':scope > .lab-gap')];
  if (!gaps.length) {
    gaps = [0, 1].map(() => labTrigger(match, 'lab-gap'));
    box.append(...gaps);
    new ResizeObserver(() => labPlaceGaps(box)).observe(box);
  }
  const vp = Object.values(match.victory_points || {}).map(Number).sort((a, b) => b - a);
  gaps.forEach((g, i) => {
    g.textContent = `${withCommas(vp[i] - vp[i + 1])} VP`;
    g.setAttribute('aria-label', `${withCommas(vp[i] - vp[i + 1])} VP between ${i ? '2nd and 3rd' : '1st and 2nd'}: show the VP race`);
    rebindPopoverMatch(g, match);
  });
  labPlaceGaps(box);
}
function labPlaceGaps(box) {
  const sides = [...box.children].filter((e) => e.classList.contains('standing-side')).sort((a, b) => a.offsetTop - b.offsetTop);
  box.querySelectorAll(':scope > .lab-gap').forEach((g, i) => {
    const [up, down] = [sides[i], sides[i + 1]];
    if (up && down) g.style.top = `${(up.offsetTop + up.offsetHeight + down.offsetTop) / 2}px`;
  });
}
function labRebind(box, match) {
  if (typeof box.querySelectorAll !== 'function') return;
  for (const btn of box.querySelectorAll('.lab-race-btn')) { rebindPopoverMatch(btn, match); labDoor(btn, match); }
  labGaps(box, match);
  labDressVp(box, match);
}
// The first drawing of a tier has no hook of its own, and the table of VP comes later still.
function labDoors() {
  for (const box of document.querySelectorAll('.standing-match')) {
    const btn = box.querySelector('.lab-race-btn');
    if (!btn) continue;
    const match = popoverMatches.get(btn);
    if (!box.querySelector('.lab-gap')) labGaps(box, match);
    if (!btn.querySelector('.lab-mini')) labDoor(btn, match);
    if (box.querySelectorAll('.lab-vp-hit').length < 3) labDressVp(box, match);
  }
}
if (typeof setInterval === 'function') setInterval(labDoors, 1000);

labPanel = labBuildPanel();
labPaintPanel();
labRepaint();
