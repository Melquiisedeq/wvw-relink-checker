// LAB (never merged): when the Matchup window starts to speak, and a line on next week. The page runs on the NA week of
// Dec 26 2026, its four tiers recorded whole, with the clock held at the moment picked: the preview has no /api.

// ---- The choices ------------------------------------------------------
const LAB_KEY = 'wvw-lab-v1';
const LAB_VERSION = 2242;       // bump when the defaults change: older saved choices are dropped
const LAB_ITEMS = [
  { type: 'radio', key: 'moment', label: 'Moment of the week', value: 'end', reload: true,
    options: { start: 'Start (6)', day: 'Day 1 (12)', mid: 'Middle (42)', end: 'End (83)' } },
  { type: 'radio', key: 'from', label: 'Show from', value: '12',
    options: { 12: '12 (1 day)', 24: '24 (2 days)', 36: '36 (3 days)', split: 'Charts on day 1, sentences on day 3 (recommended)' } },
  { type: 'check', key: 'next', label: 'Next week line', on: false },
  { type: 'button', label: 'Open the window', run: () => { if (!activePopover) labOpen(); } },
];

function labReadPrefs() {
  const p = { open: false, tier: '1' };
  for (const it of LAB_ITEMS) if ('key' in it) p[it.key] = it.type === 'check' ? !!it.on : it.value;
  try {
    const v = JSON.parse(localStorage.getItem(LAB_KEY) || 'null');
    if (!v || v.v !== LAB_VERSION) return p;
    if (/^[1-4]$/.test(v.tier)) p.tier = v.tier;
    p.open = v.again === true;      // a moment picked reads the page again: the panel is still open
    for (const it of LAB_ITEMS) {
      if (it.type === 'check' && typeof v[it.key] === 'boolean') p[it.key] = v[it.key];
      if (it.type === 'radio' && Object.prototype.hasOwnProperty.call(it.options, v[it.key])) p[it.key] = v[it.key];
    }
  } catch { /* storage off or corrupt: the defaults */ }
  return p;
}
const labPrefs = labReadPrefs();
function labSave(more) {
  try { localStorage.setItem(LAB_KEY, JSON.stringify({ v: LAB_VERSION, ...labPrefs, ...more })); } catch { /* fine */ }
}
function labChanged(item) {
  const btn = activePopover && activeTrigger?.closest('.standing-match');
  if (btn) labPrefs.tier = btn.dataset.matchId.slice(2);
  labSave({ again: Boolean(item?.reload) });
  if (item?.reload) { location.reload(); return; }
  labPaintPanel();
  activePopover?.drawAgain?.();
}


// ---- The recording ----------------------------------------------------
const LAB_HOUR = 3600e3;
const LAB_START = Date.UTC(2026, 11, 26, 2);
// Finished skirmishes; the one after them is being played. The 84th never finishes on the page: its end is the reset.
const LAB_MOMENTS = { start: 6, day: 12, mid: 42, end: 83 };
const labRecord = (() => {
  if (typeof DecompressionStream !== 'function') return null; // the unit tests load every script without a browser
  const own = window.fetch.bind(window);
  const real = Date;
  const done = LAB_MOMENTS[labPrefs.moment];
  // The skirmish being played carries its last recorded points, so the clock stands at its last minutes.
  const begin = LAB_START + (done * 2 + 1) * LAB_HOUR + 52 * 60e3;
  const opened = performance.now();
  const now = () => Math.round(begin + Math.min(performance.now() - opened, 180e3));
  window.Date = new Proxy(real, {
    construct: (T, a) => (a.length ? new T(...a) : new T(now())),
    apply: () => new real(now()).toString(),
    get: (T, k) => (k === 'now' ? now : T[k]),
  });
  const file = own('lab/week.json.gz').then((r) => new Response(r.body.pipeThrough(new DecompressionStream('gzip'))).json());
  file.catch(() => {});
  const none = () => ({ red: 0, blue: 0, green: 0 });
  const sum = (list) => list.reduce((all, s) => { for (const c of COLORS) all[c] += s?.[c] || 0; return all; }, none());
  const back = LAB_START + 168 * LAB_HOUR - 8 * 60e3 - begin;
  const earlier = (at) => (at ? new real(Math.max(LAB_START, real.parse(at) - back)).toISOString() : at);
  // The week as it was at that moment. Who holds each objective is the end's, its hours moved back: it is not in the history.
  // No kills or deaths: only the end's were recorded.
  const cut = (m) => {
    const skirmishes = m.skirmishes.slice(0, done + 1);
    return {
      ...m,
      skirmishes,
      scores: sum(skirmishes.map((s) => s.scores)),
      victory_points: sum(skirmishes.slice(0, -1).map((s) => s.vp)),
      kills: none(),
      deaths: none(),
      maps: m.maps.map((map) => ({
        ...map,
        scores: sum(skirmishes.map((s) => s.map_scores.find((e) => e.type === map.type)?.scores)),
        objectives: map.objectives.map((o) => ({ ...o, last_flipped: earlier(o.last_flipped), claimed_at: earlier(o.claimed_at) })),
      })),
    };
  };
  const answer = (data, status = 200) => new Response(JSON.stringify(data), {
    status, headers: { 'content-type': 'application/json', date: new real(now()).toUTCString() } });
  window.fetch = async (input, init) => {
    const url = new URL(typeof input === 'string' ? input : input.url, location.href);
    if (url.hostname === 'api.guildwars2.com' && url.pathname === '/v2/wvw/matches') {
      const ids = url.searchParams.get('ids');
      const list = (await file).filter((m) => !ids || ids === 'all' || ids.split(',').includes(m.id)).map(cut);
      const one = url.searchParams.get('id');
      if (!one) return answer(url.search ? list : list.map((m) => m.id));
      const m = list.find((e) => e.id === one);
      return m ? answer(m) : answer({ text: 'no such id' }, 404);
    }
    // Our own API has the week of today, never that of the recording.
    if (url.origin === location.origin && url.pathname.startsWith('/api/')) return new Response('', { status: 404 });
    return own(input, init);
  };
  return true;
})();

// ---- What js/matchup.js asks ------------------------------------------
// The finished skirmishes the window waits for.
function labFrom() { return Number(labPrefs.from) || 12; }
function labEarly() {
  const days = { 12: 'the first day', 24: 'two days', 36: 'three days' };
  return `Too early to tell. Come back after ${days[labFrom()]}.`;
}
// "split": the drawings from the first day, the sentences from the third; until then, one line in their place.
function labSays(of, i) {
  return labPrefs.from === 'split' && of.played < 36 ? [] : matchupSays(of, i);
}
function labSaysPart(of, part) {
  if (labPrefs.from !== 'split' || of.played >= 36) return part;
  const note = matchupEl('p', 'lab-wait', 'Too early to tell what each team does best. Come back after three days.');
  if (labPrefs.next) part.prepend(note);
  else part.replaceChildren(note);
  return part;
}

// Where each team of the match would play next week, by the places of now: one line under its sentences.
function labNext(match, color) {
  if (!labPrefs.next) return [];
  const region = match.id.charAt(0);
  const last = getMaxTierForRegion(region);
  const move = { up: -1, stay: 0, down: 1 };
  const all = [];
  for (let tier = 1; tier <= last; tier++) {
    const id = `${region}-${tier}`;
    const m = id === match.id ? match : newestMatches.get(id)?.match || matchDataCache.get(id);
    if (!m) return [];
    const ranks = rankMatchByVictoryPoints(m);
    for (const c of [...COLORS].sort((a, b) => ranks[a] - ranks[b])) {
      const { dir } = getRelinkMovement(ranks[c], tier, last);
      if (!(dir in move)) return [];
      all.push({ id, color: c, dir, to: tier + move[dir], name: getTeamName(matchTeamId(m, c)) });
    }
  }
  const own = all.find((t) => t.id === match.id && t.color === color);
  const rivals = all.filter((t) => t !== own && t.to === own.to).map((t) => t.name);
  const sign = matchupEl('i', `lab-${own.dir}`, { up: '\u25b2', stay: '\u25cf', down: '\u25bc' }[own.dir]);
  sign.setAttribute('aria-hidden', 'true');
  return [matchupEl('p', 'lab-next', sign, matchupEl('span', '', `If the week ended now: Tier ${own.to} vs ${rivals.join(' and ')}`))];
}

// Opens the window of the tier last seen, so there is something to judge at once.
async function labOpen() {
  for (let i = 0; i < 100; i++) {
    const btn = document.querySelector(`.standing-match[data-match-id="1-${labPrefs.tier}"] .matchup-btn`);
    if (btn && typeof hlVpHolds === 'function') {
      btn.scrollIntoView({ block: 'center' });
      await new Promise((r) => setTimeout(r, 600));
      if (!activePopover) document.querySelector(`.standing-match[data-match-id="1-${labPrefs.tier}"] .matchup-btn`)?.click();
      return;
    }
    await new Promise((r) => setTimeout(r, 150));
  }
}

// ---- The panel --------------------------------------------------------
const labEl = (tag, cls, text) => {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text !== undefined) e.textContent = text;
  return e;
};

let labPanel = null;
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
  toggle.addEventListener('click', () => { labPrefs.open = !labPrefs.open; labPaintPanel(); });
  const body = labEl('div', 'lab-body');
  body.id = 'lab-body';
  for (const it of LAB_ITEMS) {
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
      c.addEventListener('change', () => { labPrefs[it.key] = c.checked; labChanged(it); });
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
        r.addEventListener('change', () => { if (r.checked) { labPrefs[it.key] = k; labChanged(it); } });
        rl.append(r, ` ${text}`);
        fs.appendChild(rl);
      }
      body.appendChild(fs);
    }
  }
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
  // The room the window leaves it on a phone (css/lab.css).
  if (labPanel.offsetHeight) document.documentElement.style.setProperty('--lab-h', `${labPanel.offsetHeight}px`);
}

labPanel = labBuildPanel();
labPaintPanel();
addEventListener('load', () => { labPaintPanel(); labOpen(); });
