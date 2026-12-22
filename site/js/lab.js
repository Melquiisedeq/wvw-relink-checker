// LAB (never merged): the score of each skirmish on each of the four maps, three designs of it, and the
// panel that switches them. What a design would ship is between BY-MAP and END BY-MAP.

const LAB_KEY = 'wvw-lab-v1';
const LAB_VERSION = 1973;
const LAB_ITEMS = [
  { type: 'section', label: 'Design' },
  { type: 'radio', key: 'design', label: 'Score by map', value: 'lines',
    options: { lines: '1 · Lines', stack: '2 · Stacked', lanes: '3 · One lane per team' } },
  { type: 'section', label: 'Where it opens from' },
  { type: 'radio', key: 'door', label: 'Button', value: 'chart',
    options: { chart: 'Skirmish pop-over, under its chart', corner: 'Skirmish pop-over, corner', maps: 'Live map window' } },
  { type: 'section', label: 'Try a state' },
  { type: 'radio', key: 'state', label: 'Data', value: 'real',
    options: { real: 'Real', first: 'First block', second: 'Second block', full: 'Full week', zero: 'Zeros' } },
  { type: 'button', label: 'Simulate a new score', run: () => { labBump += 1; labByMapPaint(); labStatus('Scores of the block in play went up.'); } },
];

let labBump = 0;
// Called after any change in the panel.
function labRepaint() {
  if (typeof labByMap === 'undefined' || !labByMap) return;
  if (labByMap.state !== labPrefs.state) { labBump = 0; labByMap.pick = null; }
  labByMapBuild();
}

// The body with a state the week is not in right now, from the real blocks. Never asks the network.
function labShape(match) {
  if (labPrefs.state === 'real' && !labBump) return match;
  const real = Array.isArray(match.skirmishes) ? match.skirmishes : [];
  if (!real.length) return match;
  const m = { ...match, skirmishes: structuredClone(real) };
  const want = { first: [1, 35], second: [2, 70], full: [84, 70] }[labPrefs.state];
  if (want) {
    const whole = real.length > 1 ? real.slice(0, -1) : real;
    const [n, minute] = want;
    m.skirmishes = Array.from({ length: n }, (_, i) => ({ ...structuredClone(whole[i % whole.length]), id: i + 1 }));
    const start = Date.now() - ownClockLead - ((n - 1) * 120 + minute) * 60000;
    m.start_time = new Date(start).toISOString();
    m.end_time = new Date(start + 168 * 3600000).toISOString();
    for (const x of m.skirmishes[n - 1].map_scores || []) for (const c of COLORS) x.scores[c] = Math.round(x.scores[c] * minute / 120);
  }
  if (labPrefs.state === 'zero') {
    m.skirmishes.forEach((s, i) => (s.map_scores || []).forEach((x) => {
      if (x.type !== 'Center') x.scores.blue = 0;
      if (i >= m.skirmishes.length - 5) for (const c of COLORS) x.scores[c] = 0;
    }));
  }
  if (labBump) {
    (m.skirmishes[m.skirmishes.length - 1].map_scores || []).forEach((x, i) => COLORS.forEach((c, k) => {
      x.scores[c] += labBump * (90 + 40 * ((i + k) % 3));
    }));
  }
  return m;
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
  for (const it of LAB_ITEMS) if (it.cls) document.documentElement.classList.toggle(`lab-${it.key}`, !!labPrefs[it.key]);
}


// ---- BY-MAP ----------------------------------------------------------
const BYMAP_WEEK = 84;
const BYMAP_NAMES = { lines: 'lines', stack: 'stacked', lanes: 'lanes' };
let labByMap = null;   // what is open: { popover, trigger, id, color, pick, state, ... }

// The week by map: { start, blocks: [{ id, at: Map(type -> scores) }], live, minute }.
function byMapWeek(match) {
  const blocks = [];
  for (const s of Array.isArray(match.skirmishes) ? match.skirmishes : []) {
    if (!s || !Array.isArray(s.map_scores) || !(s.id >= 1 && s.id <= BYMAP_WEEK)) continue;
    blocks.push({ id: s.id, at: new Map(s.map_scores.map((x) => [x.type, x.scores || {}])) });
  }
  const last = blocks.length ? blocks[blocks.length - 1].id : 0;
  const p = skirmishProgress(match);
  const live = !!p && p.index === last && p.fraction > 0;
  // The axis opens with the week, or its first blocks would be a sliver.
  const span = [12, 24, 48, BYMAP_WEEK].find((n) => n >= last);
  return { start: Date.parse(match.start_time), blocks, last, live, span, minute: live ? Math.round(p.fraction * 120) : 0 };
}
const byMapScore = (block, type, color) => Math.max(0, Number(block.at.get(type)?.[color] ?? 0) || 0);

// The first round number at or above the week's highest value: the four maps' one scale.
function byMapTop(max) {
  const unit = 10 ** Math.floor(Math.log10(Math.max(max, 100)));
  return [1, 1.5, 2, 3, 4, 5, 6, 8, 10].find((k) => k * unit >= max) * unit;
}

const byMapSvg = (tag, cls) => {
  const e = document.createElementNS('http://www.w3.org/2000/svg', tag);
  if (cls) e.setAttribute('class', cls);
  return e;
};
const byMapAttr = (e, k, v) => { if (e.getAttribute(k) !== v) e.setAttribute(k, v); };

// Bars from a base to a height, one per block; `from` and `to` in chart units (0 top, 100 floor).
const byMapBars = (blocks, from, to) => blocks.map((b) => {
  const y = to(b);
  const h = from(b) - y;
  return h > 0 ? `M${b.id - 1} ${y.toFixed(2)}h1v${h.toFixed(2)}h-1z` : '';
}).join('');

// Each design: `max` of a block on a map, and `paint`, one map's paths ([class, d]).
const BYMAP_DESIGNS = {
  /* design:lines */
  lines: {
    max: (b, type) => Math.max(...COLORS.map((c) => byMapScore(b, type, c))),
    paint(w, type, order, top) {
      const y = (b, c) => (100 - (byMapScore(b, type, c) / top) * 100).toFixed(2);
      const done = w.live ? w.blocks.slice(0, -1) : w.blocks;
      const out = [];
      // The team the card is about is drawn last, over the others.
      for (const c of [...order].reverse()) {
        let d = '';
        done.forEach((b, i) => { d += `${i && done[i - 1].id === b.id - 1 ? 'L' : 'M'}${b.id - 0.5} ${y(b, c)}`; });
        // A lone block has no line yet: a dash as wide as the block.
        if (done.length === 1) d = `M${done[0].id - 1} ${y(done[0], c)}h1`;
        out.push([`bymap-line is-${c}`, d]);
        const run = w.live ? w.blocks[w.blocks.length - 1] : null;
        const before = done[done.length - 1];
        out.push([`bymap-line is-live${before ? '' : ' is-lone'} is-${c}`, !run ? '' : before
          ? `M${before.id - 0.5} ${y(before, c)}L${run.id - 0.5} ${y(run, c)}` : `M${run.id - 1} ${y(run, c)}h1`]);
      }
      return out;
    },
  },
  /* end design */
  /* design:stack */
  stack: {
    max: (b, type) => COLORS.reduce((n, c) => n + byMapScore(b, type, c), 0),
    paint(w, type, order, top) {
      const out = [];
      const done = w.live ? w.blocks.slice(0, -1) : w.blocks;
      const run = w.live ? w.blocks.slice(-1) : [];
      order.forEach((c, i) => {
        const upTo = (n) => (b) => 100 - (order.slice(0, n).reduce((s, k) => s + byMapScore(b, type, k), 0) / top) * 100;
        out.push([`bymap-bar is-${c}`, byMapBars(done, upTo(i), upTo(i + 1))]);
        out.push([`bymap-bar is-live is-${c}`, byMapBars(run, upTo(i), upTo(i + 1))]);
      });
      return out;
    },
  },
  /* end design */
  /* design:lanes */
  lanes: {
    max: (b, type) => Math.max(...COLORS.map((c) => byMapScore(b, type, c))),
    split: true,
    key: 'Bright: top score on that map',
    paint(w, type, order, top) {
      const y = (c) => (b) => 100 - (byMapScore(b, type, c) / top) * 100;
      const done = w.live ? w.blocks.slice(0, -1) : w.blocks;
      // Full colour where the team had the map's highest score, dimmed where it did not.
      const led = (c) => (b) => byMapScore(b, type, c) >= Math.max(...COLORS.map((k) => byMapScore(b, type, k)));
      const bars = (list, c) => byMapBars(list, () => 100, y(c));
      return order.flatMap((c) => [[`bymap-bar is-${c}`, bars(done.filter(led(c)), c)],
        [`bymap-bar is-behind is-${c}`, bars(done.filter((b) => !led(c)(b)), c)],
        [`bymap-bar is-live is-${c}`, bars(w.live ? w.blocks.slice(-1) : [], c)]]);
    },
  },
  /* end design */
};

function openByMap(trigger, match, color) {
  closePopover();
  const [region, tier] = String(match.id).split('-');
  const title = `${REGION_NAMES[region]} Tier ${tier} · Score by map`;
  const popover = openPopover(trigger, title, (p) => {
    labByMap = { popover: p, trigger, id: match.id, match, color, title, pick: null };
    labByMapBuild();
  }, 'info-popover--bymap');
  if (popover) setPopoverExpanded(popover, trigger, true);
  // The close button's corner says how to get back to where it was opened.
  const back = popover && popover.querySelector('.info-popover-expand');
  if (back) back.title = back.ariaLabel = labByMap.backTo;
}

function labByMapBuild() {
  const o = labByMap;
  if (!o || !o.popover.isConnected) return;
  const { popover } = o;
  const held = popover.contains(document.activeElement) ? document.activeElement.className : null;
  o.state = labPrefs.state;
  o.order = o.color ? [o.color, ...COLORS.filter((c) => c !== o.color)] : [...COLORS];
  o.design = BYMAP_DESIGNS[labPrefs.design];
  popover.textContent = '';
  const back = labEl('button', 'info-popover-expand bymap-back');
  back.type = 'button';
  back.innerHTML = EXPAND_ICON_COLLAPSE;
  o.backTo = o.color ? 'Back to Skirmish score' : 'Back to the live map';
  back.title = back.ariaLabel = o.backTo;
  back.addEventListener('click', (e) => { e.stopPropagation(); const t = o.trigger; closePopover(); t.click(); });
  popHeader(popover, o.title, [back]);

  const legend = labEl('div', 'bymap-legend');
  for (const c of o.order) {
    const item = labEl('span', `bymap-team${c === o.color ? ' is-mine' : ''}`);
    const id = matchTeamId(o.match, c);
    item.append(labEl('i', `bymap-key is-${c}`), id ? getTeamName(id) : c);
    legend.appendChild(item);
  }
  if (o.design.key) legend.appendChild(labEl('span', 'bymap-keynote', o.design.key));
  popover.appendChild(legend);

  o.when = labEl('div', 'bymap-when');
  popover.appendChild(o.when);

  const grid = labEl('div', `bymap-grid bymap--${BYMAP_NAMES[labPrefs.design]}`);
  o.maps = MAP_ORDER.map((type) => byMapCard(o, grid, type));
  popover.appendChild(grid);

  o.range = labEl('input', 'bymap-range');
  o.range.type = 'range';
  o.range.min = '1';
  o.range.step = '1';
  o.range.setAttribute('aria-label', 'Block to read');
  o.range.addEventListener('input', () => byMapPick(Number(o.range.value)));
  const rail = labEl('div', 'bymap-rail');
  rail.appendChild(o.range);
  popover.appendChild(rail);
  labByMapPaint();
  if (held && !popover.contains(document.activeElement)) {
    (popover.querySelector(`.${held.trim().split(/\s+/).join('.')}`) || popover).focus({ preventScroll: true });
  }
}

function byMapCard(o, grid, type) {
  const card = labEl('section', 'bymap-map');
  const head = labEl('div', 'bymap-head');
  const name = labEl('span', `bymap-name ${MAP_LABEL_CLASS[type]}`, type === 'Center' ? 'EBG' : `${type.replace('Home', '')} BL`);
  const nums = labEl('span', 'bymap-nums');
  const values = {};
  for (const c of o.order) {
    const v = labEl('span', `bymap-num is-${c}`);
    const team = matchTeamId(o.match, c);
    v.append(labEl('span', 'bymap-sr', `${team ? getTeamName(team) : c}: `), labEl('b'));
    values[c] = v.lastChild;
    nums.appendChild(v);
  }
  head.append(name, nums);
  const row = labEl('div', 'bymap-row');
  const scale = labEl('div', 'bymap-scale');
  scale.setAttribute('aria-hidden', 'true');
  const plot = labEl('div', 'bymap-plot');
  const days = labEl('div', 'bymap-days');
  days.setAttribute('aria-hidden', 'true');
  const liveCol = labEl('div', 'bymap-livecol');
  const cursor = labEl('div', 'bymap-cursor');
  const layers = (o.design.split ? o.order : ['all']).map(() => {
    const svg = byMapSvg('svg', 'bymap-svg');
    svg.setAttribute('preserveAspectRatio', 'none');
    svg.setAttribute('aria-hidden', 'true');
    plot.appendChild(svg);
    return svg;
  });
  plot.prepend(liveCol);
  plot.append(cursor);
  row.append(scale, plot);
  card.append(head, row, days);
  grid.appendChild(card);

  // A press or a drag picks the block on all four; a mouse only has to pass over them.
  const pickAt = (e) => {
    const r = plot.getBoundingClientRect();
    return Math.ceil(((e.clientX - r.left) / r.width) * o.week.span) || 1;
  };
  plot.addEventListener('pointerdown', (e) => { o.down = true; o.kept = undefined; plot.setPointerCapture(e.pointerId); byMapPick(pickAt(e)); });
  plot.addEventListener('pointermove', (e) => {
    if (o.down) { byMapPick(pickAt(e)); return; }
    if (e.pointerType !== 'mouse') return;
    if (o.kept === undefined) o.kept = o.pick;
    byMapPick(pickAt(e));
  });
  const up = () => { o.down = false; };
  plot.addEventListener('pointerup', up);
  plot.addEventListener('pointercancel', up);
  plot.addEventListener('pointerleave', () => { if (o.kept !== undefined) { o.pick = o.kept; o.kept = undefined; byMapRead(); } });
  return { type, scale, days, liveCol, cursor, layers, values, plot, paths: [] };
}

// The last block is followed as it changes; any other stays picked when a new one starts.
function byMapPick(id) {
  const o = labByMap;
  const n = Math.max(1, Math.min(id, o.week.last));
  o.pick = n >= o.week.last ? null : n;
  byMapRead();
}

function labByMapPaint() {
  const o = labByMap;
  if (!o || !o.popover.isConnected) return;
  const match = labShape(o.match);
  const w = byMapWeek(match);
  o.week = w;
  let max = 0;
  for (const b of w.blocks) for (const t of MAP_ORDER) max = Math.max(max, o.design.max(b, t));
  const top = byMapTop(max);
  const left = (n) => `${(n / w.span) * 100}%`;
  const short = (n) => (n >= 1000 ? `${n / 1000}k` : String(n));
  for (const m of o.maps) {
    m.plot.style.setProperty('--col', `${100 / w.span}%`);
    for (const svg of m.layers) byMapAttr(svg, 'viewBox', `0 0 ${w.span} 100`);
    const parts = o.design.paint(w, m.type, o.order, top);
    parts.forEach(([cls, d], i) => {
      if (!m.paths[i]) {
        m.paths[i] = byMapSvg('path', cls + (o.color && cls.endsWith(`is-${o.color}`) ? ' is-mine' : ''));
        m.layers[o.design.split ? Math.floor(i / 3) : 0].appendChild(m.paths[i]);
      }
      byMapAttr(m.paths[i], 'd', d);
      if (cls.includes('is-live')) m.paths[i].classList.toggle('is-lone', cls.includes('is-lone'));
    });
    const ticks = o.design.split ? [short(top), '0'] : [short(top), short(top / 2), '0'];
    if (m.ticks !== ticks.join()) { m.ticks = ticks.join(); m.scale.replaceChildren(...ticks.map((t) => labEl('span', null, t))); }
    m.liveCol.hidden = !w.live;
    if (w.live) m.liveCol.style.left = left(w.last - 1);
    byMapDays(m, w, left);
  }
  o.range.max = String(Math.max(1, w.last));
  o.range.disabled = w.last < 2;
  o.range.parentNode.hidden = w.last < 2;
  o.range.style.width = `max(${left(w.last)}, 40px)`;
  byMapRead();
}

// A mark at each midnight here, the day's name after it.
function byMapDays(m, w, left) {
  const key = `${w.start}/${w.span}`;
  if (m.dayKey === key || !Number.isFinite(w.start)) return;
  m.dayKey = key;
  for (const e of m.plot.querySelectorAll('.bymap-day')) e.remove();
  m.days.textContent = '';
  const day = new Date(w.start);
  day.setHours(24, 0, 0, 0);
  let first = null;
  const name = (at, d) => {
    const e = labEl('span', null, d.toLocaleDateString('en', { weekday: 'short' }));
    e.style.left = left(at);
    m.days.appendChild(e);
  };
  for (; ; day.setDate(day.getDate() + 1)) {
    const at = (day.getTime() - w.start) / 7200000;
    if (first === null) {
      first = at;
      // The day of the reset itself, where its name has room.
      if (at / w.span > 0.12) name(0, new Date(w.start));
    }
    if (at >= w.span) break;
    const mark = labEl('div', 'bymap-day');
    mark.style.left = left(at);
    m.plot.prepend(mark);
    if (1 - at / w.span > 0.08) name(at, day);
  }
}

// The picked block's words and numbers.
function byMapRead() {
  const o = labByMap;
  const w = o.week;
  const id = o.pick || w.last;
  const block = w.blocks.find((b) => b.id === id);
  const live = w.live && id === w.last;
  const at = new Date(w.start + (id - 1) * 7200000);
  const hhmm = (d) => d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  const slot = `${at.toLocaleDateString('en', { weekday: 'short' })} ${hhmm(at)}–${hhmm(new Date(at.getTime() + 7200000))}`;
  const words = !block ? 'No score yet this week' : live ? `Block ${id} playing · ${w.minute} of 120 min` : `Block ${id} · ${slot}`;
  if (o.words !== words || !o.when.firstChild) {
    o.words = words;
    o.when.replaceChildren(...(live ? [labEl('i', 'trend-live-dot')] : []), words);
    o.when.classList.toggle('is-live', live);
  }
  for (const m of o.maps) {
    const scores = COLORS.map((c) => (block ? byMapScore(block, m.type, c) : 0));
    const best = Math.max(...scores);
    COLORS.forEach((c, i) => {
      setText(m.values[c], block ? scores[i].toLocaleString() : '—');
      m.values[c].classList.toggle('is-best', best > 0 && scores[i] === best);
    });
    // The block in play has its own mark.
    m.cursor.hidden = !block || live;
    m.cursor.style.left = `${((id - 1) / w.span) * 100}%`;
  }
  if (o.range.value !== String(id)) o.range.value = String(id);
  o.range.setAttribute('aria-valuetext', words);
}
// ---- END BY-MAP ------------------------------------------------------

// ---- the hooks -------------------------------------------------------
const labDoorIcon = () => {
  const b = labEl('button', 'info-popover-expand lab-door');
  b.type = 'button';
  b.innerHTML = EXPAND_ICON_EXPAND;
  b.title = 'Score by map';
  b.setAttribute('aria-label', b.title);
  return b;
};

// The Skirmish pop-over (js/stat-popovers.js).
function labTrendDoor(popover, match, color) {
  if (labPrefs.door === 'maps' || typeof MutationObserver !== 'function') return;   // the unit tests' DOM
  const trigger = activeTrigger;
  const go = (e) => { e.stopPropagation(); openByMap(trigger, match, color); };
  if (labPrefs.door === 'corner') {
    const b = labDoorIcon();
    b.addEventListener('click', go);
    const header = popover.querySelector('.info-popover-header');
    const box = labEl('div', 'info-popover-header-actions');
    box.append(b, header.querySelector('.info-popover-close'));
    header.appendChild(box);
    return;
  }
  const b = labEl('button', 'bymap-open', 'Score by map');
  b.type = 'button';
  b.insertAdjacentHTML('beforeend', EXPAND_ICON_EXPAND);
  b.addEventListener('click', go);
  (popover.querySelector('.trend-legend') || popover.querySelector('.hint') || popover.lastChild).after(b);
}

// The live map window's header (js/maps.js).
function labMapsDoor(popover, match, trigger) {
  if (labPrefs.door !== 'maps' || typeof MutationObserver !== 'function') return;
  const b = labDoorIcon();
  b.addEventListener('click', (e) => { e.stopPropagation(); openByMap(trigger, labByMapNewest(match), null); });
  popover.querySelector('.info-popover-header-actions').prepend(b);
}
const labByMapNewest = (match) => newestMatches.get(match.id)?.match ?? match;

// A newer body reached the cards (js/stat-popovers.js, rebindPopoverMatch).
function labMatchSeen(match) {
  if (!labByMap || !labByMap.popover.isConnected || labByMap.id !== match.id || labByMap.match === match) return;
  labByMap.match = match;
  labByMapPaint();
}

labPanel = labBuildPanel();
labPaintPanel();
labRepaint();
