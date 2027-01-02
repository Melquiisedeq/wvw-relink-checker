// LAB (never merged): the points of each bar in the Captures window, three ways. The page runs on a recording of
// /api/latest (Jan 2 2027, 01:52 UTC), with its clock held there: the preview has no /api.

// ---- The recording ----------------------------------------------------
const LAB_TIMES = { real: 1, mid: 7, end: 15, none: 7 };
let labCopies = 0;              // how many newer copies "Simulate" has brought
const labRecord = (() => {
  if (typeof DecompressionStream !== 'function') return null; // the unit tests load every script without a browser
  const own = window.fetch.bind(window);
  const real = Date;
  const begin = 1798854760e3;
  const opened = performance.now();
  // Held after three minutes: the recorded skirmish and the NA week end at 02:00.
  const now = () => Math.round(begin + Math.min(performance.now() - opened, 180e3));
  window.Date = new Proxy(real, {
    construct: (T, a) => (a.length ? new T(...a) : new T(now())),
    apply: () => new real(now()).toString(),
    get: (T, k) => (k === 'now' ? now : T[k]),
  });
  const file = own('lab/captures.json.gz').then((r) => new Response(r.body.pipeThrough(new DecompressionStream('gzip'))).json());
  file.catch(() => {});
  // A week further along is the recorded one times LAB_TIMES, the points with it: what the estimate sets apart stays as it was.
  const grown = (t) => {
    if (!t.types) return t;
    const by = LAB_TIMES[labPrefs.numbers];
    const types = {};
    const tiers = {};
    const points = {};
    for (const c of COLORS) points[c] = t.points[c] * by + labCopies * 430;
    for (const type of Object.keys(t.types)) {
      types[type] = {};
      tiers[type] = {};
      for (const c of COLORS) {
        tiers[type][c] = t.tiers[type][c].map((n, i) => n * by + (labCopies * ((type === 'tower' && i === 2) || (type === 'camp' && i === 1) ? 2 : 0)));
        types[type][c] = tiers[type][c].reduce((a, n) => a + n, 0);
      }
    }
    return labPrefs.numbers === 'none' ? { ...t, points, types } : { ...t, points, types, tiers };
  };
  const copy = async () => {
    const d = (await file).latest;
    const at = Math.floor(now() / 1000) - 5;
    return { ...d, at, matches: d.matches.map((m) => ({ ...m, at, taken: grown(m.taken) })) };
  };
  const answer = (data, status = 200) => new Response(JSON.stringify(data), {
    status, headers: { 'content-type': 'application/json', date: new real(now()).toUTCString() } });
  async function whole(m) {
    const h = (await file)[m.id[0]].matches[m.id] || [];
    const first = m.body.skirmishes[0].id;
    return { ...m.body, skirmishes: [...h.filter((s) => s.id < first), ...m.body.skirmishes] };
  }
  window.fetch = async (input, init) => {
    const url = new URL(typeof input === 'string' ? input : input.url, location.href);
    if (url.hostname === 'api.guildwars2.com' && url.pathname === '/v2/wvw/matches') {
      const ids = url.searchParams.get('ids');
      const list = (await copy()).matches.filter((m) => !ids || ids === 'all' || ids.split(',').includes(m.id));
      const one = url.searchParams.get('id');
      if (!one) return answer(await Promise.all(list.map(whole)));
      const m = list.find((e) => e.id === one);
      return m ? answer(await whole(m)) : answer({ text: 'no such id' }, 404);
    }
    if (url.origin !== location.origin) return own(input, init);
    if (url.pathname === '/api/latest') return answer(await copy());
    if (url.pathname === '/api/latest/summary') {
      return answer(Object.fromEntries((await copy()).matches.map((m) => [m.id, { start: m.start, score: m.score, at: m.at, by: m.by }])));
    }
    if (url.pathname === '/api/kills') return answer({ rows: [] });
    if (url.pathname === '/api/history/1' || url.pathname === '/api/history/2') return answer((await file)[url.pathname.slice(-1)]);
    return own(input, init);
  };
  return { copy };
})();

// The recording, changed by the panel, over what the page has.
async function labServe() {
  const { matches } = await labRecord.copy();
  labServe.at = Math.max(Math.floor(Date.now() / 1000), (labServe.at || 0) + 1);
  for (const m of matches) latestTakenKeep({ ...m, at: labServe.at });
  paintTakenCounts();
}

// ---- The three ways ---------------------------------------------------
const LAB_TYPES = { camp: 'Camp', tower: 'Tower', keep: 'Keep', castle: 'Castle' };
const labPicks = new WeakMap(); // the tier bar of a window -> { points (way 2), bar (way 3: 'type colour'), switch }

// Called by js/captures.js once its tiles are drawn. What a bar is worth is its captures times the value of the tier picked,
// so there are points only with a tier picked: in "All" a bar mixes four values, and the window says to pick one.
function labCaptures({ head, tiles, order, tier, taken, name }) {
  const way = labPrefs.way;
  const pick = labPicks.get(head.bar) || { points: false, bar: null, switch: null };
  labPicks.set(head.bar, pick);
  for (const el of head.teams.querySelectorAll('.captures-team > i')) el.textContent = tier && way !== 'today' ? 'points this week' : 'points';
  labSwitch(head, pick, way === 'switch' && !!taken.tiers, tier);
  tiles.parentNode.querySelector('.lab-hint')?.remove();
  tiles.className = `captures-types lab-${way}`;
  if (way === 'today' || !taken.tiers) return;
  if (!tier) {
    tiles.after(captureEl('p', 'activity-note lab-hint', 'Pick a tier to see the points of each bar.'));
    return;
  }
  const worth = (type) => BAR_CAPTURE[LAB_TYPES[type]][tier - 1];
  const count = (type, c) => taken.tiers[type][c][tier - 1];
  const top = Math.max(1, ...TAKEN_TYPES.flatMap((type) => COLORS.map((c) => count(type, c) * worth(type))));
  TAKEN_TYPES.forEach((type, i) => {
    const tile = tiles.children[i];
    const title = tile.querySelector('.captures-title');
    title.lastChild.replaceWith(captureEl('span', 'lab-name', title.lastChild.textContent, captureEl('small', '', `${worth(type)} points each`)));
    const columns = [...tile.querySelectorAll('.captures-one')];
    columns.forEach((column, j) => {
      const c = order[j];
      const n = count(type, c);
      const points = withCommas(n * worth(type));
      const number = column.querySelector('b');
      const said = (text) => captureEl('span', 'sr-only', text);
      if (way === 'under') {
        number.after(said(' captures, '));
        // An empty bar shows one zero: a second one under it reads as a mistake.
        if (!n) column.append(captureEl('em', '', '\u00a0'), said('0 points'));
        else column.append(captureEl('em', '', points), said(' points'));
      }
      if (way === 'switch') {
        number.after(said(pick.points ? ' points' : ' captures'));
        if (pick.points) {
          number.textContent = points;
          column.querySelector('i').style.height = `${n ? Math.max(2, (n * worth(type) / top) * CAPTURE_BAR_PX) : 0}px`;
        }
      }
      if (way === 'tap') {
        const button = captureEl('button', column.className);
        button.type = 'button';
        button.dataset.bar = `${type} ${c}`;
        button.append(...column.childNodes);
        button.querySelector('b').after(said(` captures, ${points} points`));
        column.replaceWith(button);
      }
    });
    if (way === 'tap') labTap(tile, type, pick, (c) => [count(type, c), worth(type), name(c)]);
  });
}

function labSwitch(head, pick, shown, tier) {
  if (!pick.switch) {
    pick.switch = captureEl('div', 'captures-tiers lab-switch');
    pick.switch.setAttribute('role', 'group');
    pick.switch.setAttribute('aria-label', 'What the bars show');
    for (const points of [false, true]) {
      const button = captureEl('button', '', points ? 'Points' : 'Captures');
      button.type = 'button';
      button.addEventListener('click', () => { pick.points = points; head.draw(); });
      pick.switch.appendChild(button);
    }
    head.bar.after(pick.switch);
  }
  pick.switch.hidden = !shown;
  [...pick.switch.children].forEach((button, i) => {
    button.disabled = !tier && i === 1;
    button.setAttribute('aria-pressed', String(tier ? pick.points === !!i : !i));
  });
}

// The bar under the mouse, else the one tapped, says its sum at the foot of its tile.
function labTap(tile, type, pick, sum) {
  const foot = tile.appendChild(captureEl('div', 'lab-sum'));
  const buttons = [...tile.querySelectorAll('button')];
  let over = null;
  const show = () => {
    const bar = over || (pick.bar?.startsWith(`${type} `) ? pick.bar : null);
    for (const b of buttons) b.setAttribute('aria-pressed', String(b.dataset.bar === bar));
    foot.className = `lab-sum${bar ? ` captures-of-${bar.split(' ')[1]}` : ''}`;
    if (!bar) { foot.replaceChildren('Tap a bar'); return; }
    const [n, each] = sum(bar.split(' ')[1]);
    foot.replaceChildren(`${withCommas(n)} × ${each} = `, captureEl('b', '', withCommas(n * each)));
  };
  tile.labShow = show;
  for (const b of buttons) {
    b.addEventListener('click', () => {
      pick.bar = pick.bar === b.dataset.bar ? null : b.dataset.bar;
      over = null;
      for (const t of tile.parentNode.children) t.labShow();
    });
    b.addEventListener('pointerenter', (e) => { if (e.pointerType === 'mouse') { over = b.dataset.bar; show(); } });
    b.addEventListener('focus', () => { pick.focused = b.dataset.bar; });
    b.addEventListener('blur', () => setTimeout(() => { if (b.isConnected && document.activeElement !== b) pick.focused = null; }));
    b.addEventListener('pointerleave', () => { over = null; show(); });
  }
  show();
  // A new copy builds the tiles again: the focus stays on its bar.
  if (pick.focused && document.activeElement === document.body) buttons.find((b) => b.dataset.bar === pick.focused)?.focus({ preventScroll: true });
}

// Opens the window of a team of the recorded week's first tier, so there is something to judge at once.
async function labOpen() {
  for (let i = 0; i < 100; i++) {
    const btn = document.querySelector('#standingsGridEU .captures-btn');
    if (btn && typeof latestTakenFor === 'function' && latestTakenFor(popoverMatches.get(btn))) {
      btn.scrollIntoView({ block: 'center' });
      await new Promise((r) => setTimeout(r, 600));
      if (!activePopover) btn.click();
      return;
    }
    await new Promise((r) => setTimeout(r, 150));
  }
}

// ---- The panel --------------------------------------------------------
const LAB_KEY = 'wvw-lab-v1';
const LAB_VERSION = 2321;       // bump when the defaults change: older saved choices are dropped
const LAB_ITEMS = [
  { type: 'radio', key: 'way', label: 'Points of each bar', value: 'under',
    options: { today: '0 · As it is today', under: '1 · Always under each bar', switch: '2 · A switch: Captures | Points', tap: '3 · Tap a bar' } },
  { type: 'radio', key: 'numbers', label: 'Numbers', value: 'mid',
    options: { mid: 'Middle of the week (simulated)', end: 'End of the week (simulated)', real: 'With empty bars (as recorded)', none: 'Without the tiers' } },
  { type: 'button', label: 'Simulate: a new copy arrives', run: () => { labCopies++; labServe().then(() => labStatus('New copy: +2 T1 camps and +2 T2 towers each.')); } },
  { type: 'button', label: 'Open the window', run: () => { if (!activePopover) labOpen(); } },
];
// Called after any change.
function labRepaint() { labServe(); }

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
labPrefs.open = false;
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
  for (const it of LAB_ITEMS) if (it.cls) document.documentElement.classList.toggle(`lab-${it.key}`, !!labPrefs[it.key]);
}

labPanel = labBuildPanel();
labPaintPanel();
addEventListener('load', labOpen);
