// LAB (never merged). "My team": the bookmark on the standings cards and on the search's answer, three setups to compare.
// Loaded just before js/boot.js (check-structure wants boot.js last). Everything shown goes through textContent.

const LAB_KEY = 'wvw-lab-v1';
const LAB_VERSION = 1;          // bump when the defaults change: older saved choices are dropped
const LAB_ITEMS = [
  { type: 'radio', key: 'setup', label: 'Setup', value: 'a',
    options: { a: 'A \u00b7 Bookmark for the dot', b: 'B \u00b7 Ribbon from the top edge', c: 'C \u00b7 Lit left edge' } },
  { type: 'check', key: 'first', label: 'My tier first', on: false },
  { type: 'section', label: 'Simulate the relink' },
  { type: 'button', label: 'Saved from a guild search', run: () => labSimulate(true) },
  { type: 'button', label: 'Saved on a tier', run: () => labSimulate(false) },
  { type: 'section', label: 'Start over' },
  { type: 'button', label: 'Reset', run: () => labReset() },
];

// Called after any change of the panel's controls.
let labFirstDrawn = false;
function labRepaint() {
  document.documentElement.dataset.labSetup = labPrefs.setup;
  labPaintMarks(document);
  if (labFirstDrawn !== labPrefs.first) { labFirstDrawn = labPrefs.first; labDrawBoards(); }
}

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
// { team, region, guild }: null once taken off, undefined until the first board is drawn (labTierOrder picks one).
function labReadMark() {
  try {
    const v = JSON.parse(localStorage.getItem(LAB_KEY) || 'null');
    if (!v || v.v !== LAB_VERSION || !('mark' in v)) return undefined;
    const m = v.mark;
    return m && typeof m.team === 'string' ? { team: m.team, region: String(m.region), guild: typeof m.guild === 'string' ? m.guild : '' } : null;
  } catch { return undefined; }
}
let labMark = labReadMark();
let labSim = null;              // { mark, timers }: while a simulation runs its mark stands in for labMark
const labShown = () => (labSim ? labSim.mark : labMark);
const labPrefs = labReadPrefs();
function labSave() {
  try { localStorage.setItem(LAB_KEY, JSON.stringify({ v: LAB_VERSION, ...labPrefs, mark: labMark })); } catch { /* fine */ }
}
function labChanged() { labSave(); labPaintPanel(); labRepaint(); }
// A choice made in the panel: the saved team's card comes into the part of the screen the panel leaves free.
function labChose() { labStopSim(); labChanged(); labShow(); }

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
      c.addEventListener('change', () => { labPrefs[it.key] = c.checked; labChose(); });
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
        r.addEventListener('change', () => { if (r.checked) { labPrefs[it.key] = k; labChose(); } });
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
}

// ---- the mark ----------------------------------------------------------------------------------

function labMarkButton(team, region, guild) {
  const b = labEl('button', 'lab-mark');
  b.type = 'button';
  b.dataset.team = team;
  b.append(icon('lab-mark-glyph', '0 0 12 16', ['M2.6 1.2h6.8a1 1 0 0 1 1 1V14.4L6 11 1.6 14.4V2.2a1 1 0 0 1 1-1z']),
    icon('lab-mark-ribbon', '0 0 10 12', ['M.8-1V11L5 8 9.2 11V-1']));
  b.addEventListener('click', () => labToggle(b, team, region, guild));
  return b;
}

function labToggle(b, team, region, guild) {
  const on = labShown()?.team === team;
  labStopSim();
  labMark = on ? null : { team, region, guild };
  labSave();
  labPaintMarks(document);
  if (!labPrefs.first) return;
  // The boards are built again in the new order: the keyboard stays on the same team's bookmark.
  const side = b.closest('.standing-side');
  labDrawBoards();
  if (!side) return;
  const now = cardOfTeam(team);
  if (!now) return;
  now.querySelector('.lab-mark')?.focus({ preventScroll: true });
  now.closest('.standing-match').scrollIntoView({ behavior: 'smooth', block: 'nearest' });
}

// The button's place in the DOM is its place on the card: Tab follows it.
function labPlaceMark(side) {
  let b = side.querySelector('.lab-mark');
  const name = side.querySelector('.standing-side-name').textContent;
  if (!b) {
    const [region] = side.closest('.standing-match').dataset.matchId.split('-');
    b = labMarkButton(name, REGION_NAMES[region], '');
  }
  const top = side.querySelector('.standing-side-top');
  const parent = labPrefs.setup === 'c' ? side : top;
  if (b.parentNode === parent) return;
  if (parent === side) side.append(b);
  else top.insertBefore(b, top.querySelector('.dot'));
}

function labPaintMarks(root) {
  if (typeof root.querySelectorAll !== 'function') return;
  for (const side of root.querySelectorAll('.standing-side')) labPlaceMark(side);
  const mine = labShown()?.team;
  for (const b of root.querySelectorAll('.lab-mark')) {
    const on = b.dataset.team === mine;
    b.setAttribute('aria-pressed', String(on));
    b.setAttribute('aria-label', on ? `Remove ${b.dataset.team} as my team` : `Save ${b.dataset.team} as my team`);
    b.closest('.standing-side, .search-card').classList.toggle('lab-mine', on);
  }
}

// The search's answer: saved from here, the mark holds the guild too and follows it to a new team.
function labAnswerMark(card, o) {
  if (typeof card.closest !== 'function') return;   // the unit tests' DOM
  if (labMark && labMark.guild && labMark.guild === o.guild && labMark.team !== o.team) {
    labMark = { team: o.team, region: o.region, guild: o.guild };
    labSave();
    labPaintMarks(document);
  }
  card.insertBefore(labMarkButton(o.team, o.region, o.guild), card.querySelector('.search-close'));
  labPaintMarks({ querySelectorAll: (q) => (q === '.lab-mark' ? card.querySelectorAll(q) : []) });
}

// ---- my tier first -----------------------------------------------------------------------------

// The board's list itself changes order, not the boxes: patchStandingsRegion matches one to the other by place.
function labTierOrder(sorted) {
  const live = sorted.filter((m) => !m.waitingId && !m.lineupOnly && matchIsLive(m));
  if (labMark === undefined && live.length) {
    const ranks = rankMatchByVictoryPoints(live[0]);
    const id = matchTeamId(live[0], COLORS.find((c) => ranks[c] === 2) || 'red');
    if (id) labMark = { team: getTeamName(id), region: REGION_NAMES[live[0].id.split('-')[0]], guild: '' };
  }
  const mine = labPrefs.first && labShown()?.team;
  if (!mine) return;
  const i = sorted.findIndex((m) => live.includes(m) && COLORS.some((c) => getTeamName(matchTeamId(m, c)) === mine));
  if (i > 0) sorted.unshift(...sorted.splice(i, 1));
}

function labDrawBoards() {
  for (const [label, { gridEl, matches }] of [...liveBoards]) {
    keepingPopover(gridEl, () => drawRegion(gridEl, matches.map((m) => matchDataCache.get(m.id) || m), label));
  }
}

function labShow() {
  const card = labShown() && cardOfTeam(labShown().team);
  if (!card || document.querySelector('.info-popover')) return;
  const tier = card.closest('.standing-match');
  const r = tier.getBoundingClientRect();
  const floor = innerWidth < 700 && labPrefs.open ? labPanel.getBoundingClientRect().top : innerHeight;
  // The notice stays over the top of the page while it shows.
  const roof = document.getElementById('teamsNotice')?.offsetHeight || 0;
  if (r.top >= roof && r.bottom <= floor) return;
  scrollTo({ top: scrollY + r.top - roof - 12, behavior: 'smooth' });
}

// ---- the relink, simulated ---------------------------------------------------------------------

const LAB_GUILD = 'Example Guild';
let labSay = null;
function labCaption(text) {
  if (!labSay) {
    labSay = labEl('p', 'lab-caption');
    labSay.setAttribute('role', 'status');
    document.body.appendChild(labSay);
  }
  labSay.textContent = text;
  labSay.classList.toggle('is-on', !!text);
}

function labSetSim(mark) {
  labSim.mark = mark;
  labPaintMarks(document);
  if (labPrefs.first) labDrawBoards();
}

function labStopSim() {
  if (!labSim) return;
  labSim.timers.forEach(clearTimeout);
  labSim = null;
  labCaption('');
  labPaintMarks(document);
  if (labPrefs.first) labDrawBoards();
}

const labTierOf = (card) => card.closest('.standing-match').dataset.matchId;
function labBring(card) {
  card.closest('.standing-match').scrollIntoView({ behavior: 'smooth', block: 'center' });
}

function labSimulate(withGuild) {
  labStopSim();
  closePopover();
  const cards = [...document.querySelectorAll('.standing-side')];
  const card = (labMark && cardOfTeam(labMark.team)) || cards[1];
  if (!card) { labStatus('The standings are not in yet.'); return; }
  const team = card.querySelector('.standing-side-name').textContent;
  const [region, tier] = labTierOf(card).split('-');
  const others = cards.filter((c) => labTierOf(c).startsWith(`${region}-`) && labTierOf(c) !== labTierOf(card));
  // The nearest other tier: the eye follows the scroll.
  others.sort((a, b) => Math.abs(labTierOf(a).split('-')[1] - tier) - Math.abs(labTierOf(b).split('-')[1] - tier));
  const next = others[1] || others[0];
  if (withGuild && !next) { labStatus('No other tier to move to.'); return; }
  const guild = (labMark && labMark.guild) || LAB_GUILD;
  const nextTeam = next && next.querySelector('.standing-side-name').textContent;
  const nextTier = next && labTierOf(next).split('-')[1];

  labPrefs.open = false;
  labSave();
  labPaintPanel();
  const at = (ms, run) => labSim.timers.push(setTimeout(run, ms));
  labSim = { timers: [], mark: { team, region: REGION_NAMES[region], guild: withGuild ? guild : '' } };
  labSetSim(labSim.mark);
  labBring(cardOfTeam(team));
  labCaption(withGuild ? `Simulated \u00b7 ${team}, saved with ${guild}` : `Simulated \u00b7 ${team}, saved on its tier`);
  at(2200, () => {
    labSetSim(null);
    labCaption(withGuild ? 'Relink \u00b7 the new teams are not out yet' : 'Relink \u00b7 no guild to follow, so the mark is gone');
  });
  if (withGuild) at(5000, () => {
    labSetSim({ team: nextTeam, region: REGION_NAMES[region], guild });
    labBring(cardOfTeam(nextTeam));
    labCaption(`Teams are out \u00b7 ${guild} is on ${nextTeam}, Tier ${nextTier}`);
  });
  at(withGuild ? 11000 : 6500, () => {
    labStopSim();
    labCaption('Simulation over \u00b7 your own mark is back');
    setTimeout(() => { if (!labSim) labCaption(''); }, 2500);
  });
}

function labReset() {
  labStopSim();
  for (const it of LAB_ITEMS) if ('key' in it) labPrefs[it.key] = it.type === 'check' ? !!it.on : it.value;
  labMark = undefined;
  labPrefs.first = false;
  labDrawBoards();
  labChanged();
  labShow();
  labStatus('Back to the start.');
}

labPanel = labBuildPanel();
labPaintPanel();
labRepaint();
