// LAB (never merged). The skeleton of a lab's toggle panel: copy to site/js/lab.js on
// the lab branch, fill LAB_ITEMS and labRepaint(), and write the prototypes below it.
// Loaded just before js/boot.js (check-structure wants boot.js last). Everything the
// page shows goes through textContent. Earlier labs' reusable pieces are in
// .claude/tools/lab/pecas/ (README.md says what each has).

const LAB_KEY = 'wvw-lab-v1';
const LAB_VERSION = 1;          // bump when the defaults change: older saved choices are dropped
// One entry per control, in order. check: a toggle; radio: one of a few; button: an
// action (a "Simulate…" so the owner sees what a rare event looks like); section: a title.
// The history's four setups, one picker. today: the browser's <datalist> as on main;
// a: our list under the field (W3C APG combobox); b: a with a × per name; c: chips in a row.
const LAB_ITEMS = [
  { type: 'section', label: 'History' },
  { type: 'radio', key: 'hist', label: 'Setup', block: true,
    options: { today: 'Today · the browser\'s list', a: 'A · our list under the field', b: 'B · A with a × per name', c: 'C · names as buttons in a row' }, value: 'a' },
  { type: 'button', label: 'Simulate 8 guilds', sim: true, run: () => labHistSimulate() },
  { type: 'button', label: 'Clear history', run: () => labHistClear() },
];

// Only in a real browser: the unit tests' stand-in DOM answers every call with itself.
const labReal = typeof HTMLElement === 'function' && typeof document === 'object' && document.body instanceof HTMLElement;

// Called after any change: repaint whatever the prototypes draw.
function labRepaint() { if (labReal) labHistApply(); }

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
      if (it.sim) b.appendChild(labEl('span', 'lab-simtag', 'sim'));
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
      const fs = labEl('fieldset', it.block ? 'lab-radios lab-radios-col' : 'lab-radios');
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

// ---- the history ---------------------------------------------------
// The names come from the site's own key and format (js/search.js recentGuilds); a forgotten
// one is written back the same way, an array of strings, newest first.
const LAB_SIM_GUILDS = ['Ascalon Embers', 'Quaggan Defense Force', 'Shiverpeak Wardens', 'Black Lion Brokers',
  'Siege Rats Of Kryta', 'Dawnbreaker Company', 'Mists Vanguard', 'Lords Of The Fractal Rift'];
const labHist = { list: null, chips: null, open: false, active: -1, names: [] };

function labHistMode() { return labPrefs.hist; }
function labHistIsList() { return labHistMode() === 'a' || labHistMode() === 'b'; }

function labHistWrite(names) {
  try {
    if (names.length) localStorage.setItem(RECENT_GUILDS_KEY, JSON.stringify(names));
    else localStorage.removeItem(RECENT_GUILDS_KEY);
  } catch { /* storage off */ }
  // The site's own repaint: the datalist of "today", and labHistPaint through its hook.
  paintRecentGuilds();
}
function labHistSimulate() { labHistWrite(LAB_SIM_GUILDS.slice()); labStatus('8 invented guild names saved.'); }
function labHistClear() { labHistWrite([]); labStatus('History cleared.'); }

function labHistPick(name) {
  guildInput.value = name;
  labHistClose();
  run();
}

function labHistBuild() {
  const bar = guildInput.closest('.search-bar');
  const list = labEl('ul', 'lab-hist-list');
  list.id = 'labHistList';
  list.setAttribute('role', 'listbox');
  list.setAttribute('aria-label', 'Recent guilds');
  list.hidden = true;
  // The field keeps the focus (and the phone its keyboard) while a name or its × is pressed.
  list.addEventListener('mousedown', (e) => e.preventDefault());
  list.addEventListener('click', (e) => {
    const x = e.target.closest('.lab-hist-x');
    const opt = e.target.closest('[role=option]');
    if (!opt) return;
    const name = labHist.names[Number(opt.dataset.i)];
    if (name === undefined) return;
    if (x) { labHistForget(name); return; }
    labHistPick(name);
  });
  bar.appendChild(list);
  const chips = labEl('div', 'lab-hist-chips');
  chips.setAttribute('role', 'group');
  chips.setAttribute('aria-label', 'Recent guilds');
  chips.hidden = true;
  chips.addEventListener('click', (e) => {
    const b = e.target.closest('.lab-hist-chip');
    if (b) labHistPick(labHist.names[Number(b.dataset.i)]);
  });
  bar.after(chips);
  labHist.list = list;
  labHist.chips = chips;

  guildInput.addEventListener('focus', () => { if (labHistIsList()) labHistOpen(); });
  guildInput.addEventListener('pointerdown', () => { if (labHistIsList() && !labHist.open) labHistOpen(); });
  guildInput.addEventListener('blur', () => labHistClose());
  // Bound before js/boot.js's Enter, so a marked name is in the field when the search reads it.
  guildInput.addEventListener('keydown', (e) => {
    if (!labHistIsList()) return;
    const n = labHist.names.length;
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      if (!n) return;
      e.preventDefault();
      if (!labHist.open) labHistOpen();
      const down = e.key === 'ArrowDown';
      const a = labHist.active;
      labHistMark(a < 0 ? (down ? 0 : n - 1) : (a + (down ? 1 : n - 1)) % n);
    } else if (e.key === 'Escape') {
      if (labHist.open) { e.preventDefault(); labHistClose(); }
    } else if (e.key === 'Enter') {
      if (labHist.open && labHist.active >= 0) guildInput.value = labHist.names[labHist.active];
      labHistClose();
    }
  });
  document.addEventListener('pointerdown', (e) => {
    if (labHist.open && !e.target.closest('.search-bar')) labHistClose();
  }, { passive: true });
}

function labHistForget(name) {
  const keep = recentGuilds().filter((x) => x !== name);
  const at = labHist.active;
  labHistWrite(keep);
  if (keep.length) labHistMark(Math.min(at, keep.length - 1));
  else labHistClose();
}

function labHistMark(i) {
  labHist.active = i;
  const opts = labHist.list.children;
  for (let k = 0; k < opts.length; k++) opts[k].setAttribute('aria-selected', k === i ? 'true' : 'false');
  if (i >= 0 && opts[i]) {
    guildInput.setAttribute('aria-activedescendant', opts[i].id);
    opts[i].scrollIntoView({ block: 'nearest' });
  } else guildInput.removeAttribute('aria-activedescendant');
}

function labHistOpen() {
  if (!labHistIsList() || !labHist.names.length) return;
  labHist.open = true;
  labHist.list.hidden = false;
  guildInput.setAttribute('aria-expanded', 'true');
}
function labHistClose() {
  if (!labReal || !labHist.list) return;
  labHist.open = false;
  labHist.list.hidden = true;
  labHistMark(-1);
  if (labHistIsList()) guildInput.setAttribute('aria-expanded', 'false');
}

function labHistPaint() {
  if (!labReal || !labHist.list) return;
  labHist.names = recentGuilds();
  const mode = labHistMode();
  const list = labHist.list;
  list.textContent = '';
  labHist.names.forEach((name, i) => {
    const li = labEl('li', 'lab-hist-opt');
    li.id = `labHistOpt${i}`;
    li.dataset.i = String(i);
    li.setAttribute('role', 'option');
    li.setAttribute('aria-selected', 'false');
    li.appendChild(labEl('span', 'lab-hist-name', name));
    if (mode === 'b') {
      const x = labEl('button', 'lab-hist-x', '×');
      x.type = 'button';
      x.tabIndex = -1;
      x.setAttribute('aria-label', `Forget ${name}`);
      li.appendChild(x);
    }
    list.appendChild(li);
  });
  const chips = labHist.chips;
  chips.textContent = '';
  labHist.names.forEach((name, i) => {
    const b = labEl('button', 'lab-hist-chip', name);
    b.type = 'button';
    b.dataset.i = String(i);
    chips.appendChild(b);
  });
  chips.hidden = mode !== 'c' || !labHist.names.length;
  if (!labHist.names.length) labHistClose();
  else if (labHist.open) labHistMark(Math.min(labHist.active, labHist.names.length - 1));
}

function labHistApply() {
  if (!labHist.list) labHistBuild();
  const mode = labHistMode();
  document.documentElement.classList.toggle('lab-hist-on', mode !== 'today');
  if (mode === 'today') guildInput.setAttribute('list', 'recentGuilds');
  else guildInput.removeAttribute('list');
  if (labHistIsList()) {
    guildInput.setAttribute('role', 'combobox');
    guildInput.setAttribute('aria-autocomplete', 'none');
    guildInput.setAttribute('aria-controls', 'labHistList');
    guildInput.setAttribute('aria-expanded', 'false');
  } else {
    for (const a of ['role', 'aria-autocomplete', 'aria-controls', 'aria-expanded', 'aria-activedescendant']) guildInput.removeAttribute(a);
  }
  labHistClose();
  labHistPaint();
}

if (labReal) {
  labPanel = labBuildPanel();
  labPaintPanel();
  labRepaint();
}
