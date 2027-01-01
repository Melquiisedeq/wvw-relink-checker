// Loads the page's scripts into a node:vm, in the order of site/index.html,
// without a browser. The rules under test are plain functions in the scripts'
// shared global scope, so tests call them through `run`. boot.js (it starts the page) is left out.
// Date.now() and new Date() inside the context answer clock.now.
import vm from 'node:vm';
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', '..');
const siteDir = path.join(root, 'site');
const SKIPPED = new Set(['js/boot.js']);

// Any property read, call or construction on the page's DOM answers itself.
export function dummy() {
  const f = function () { return p; };
  const p = new Proxy(f, {
    get: (t, k) => (k === Symbol.toPrimitive ? () => '' : k === 'length' ? 0 : p),
    apply: () => p,
    construct: () => p,
    set: () => true,
  });
  return p;
}

// Then the scripts one of them loads later by a quoted path (js/maps.js, by
// js/maps-early.js), as the page has them once the standings are drawn.
function scriptFiles() {
  const html = fs.readFileSync(path.join(siteDir, 'index.html'), 'utf8');
  const listed = [...html.matchAll(/<script[^>]*\ssrc="([^"]+)"/g)]
    .map((m) => m[1])
    .filter((s) => s.startsWith('js/') && !SKIPPED.has(s));
  const late = [...listed, ...SKIPPED].flatMap((s) => [...fs.readFileSync(path.join(siteDir, s), 'utf8')
    .matchAll(/'(js\/[\w.-]+\.js)'/g)].map((m) => m[1]));
  return [...listed, ...new Set(late.filter((s) => !listed.includes(s)))];
}

// `storage`: what localStorage already holds when the scripts load. `performance.now()` is the time since startAt.
export function loadPage(startAt = 0, { storage = {}, document = dummy() } = {}) {
  const clock = { now: startAt };
  class ClockDate extends Date {
    constructor(...a) { if (a.length) super(...a); else super(clock.now); }
    static now() { return clock.now; }
  }
  const store = new Map(Object.entries(storage).map(([k, v]) => [k, String(v)]));
  const g = {
    console, URL, Date: ClockDate, document,
    setTimeout: () => 0, setInterval: () => 0, clearTimeout() {}, clearInterval() {},
    localStorage: {
      getItem: (k) => (store.has(k) ? store.get(k) : null),
      setItem: (k, v) => { store.set(k, String(v)); }, removeItem: (k) => { store.delete(k); },
    },
    navigator: { userAgent: 'test', language: 'en' },
    location: { search: '', href: 'http://localhost/', hash: '' },
    performance: { now: () => clock.now - startAt },
    matchMedia: () => ({ matches: false, addEventListener() {} }),
    fetch: () => new Promise(() => {}),
    addEventListener() {}, requestAnimationFrame() {},
    IntersectionObserver: class { observe() {} }, ResizeObserver: class { observe() {} },
  };
  g.window = g;
  const ctx = vm.createContext(g);
  for (const f of scriptFiles()) {
    const file = path.join(siteDir, f);
    vm.runInContext(fs.readFileSync(file, 'utf8'), ctx, { filename: file });
  }
  return { clock, run: (code) => vm.runInContext(code, ctx), ctx };
}

export function loadRecording() {
  const file = path.join(root, 'tests/e2e/data/recordings.json.gz');
  const rec = JSON.parse(zlib.gunzipSync(fs.readFileSync(file)));
  const all = JSON.parse(rec.entries['https://api.guildwars2.com/v2/wvw/matches?ids=all'][2]);
  return { recordedAt: rec.recordedAt, matches: all };
}

export { prng } from '../prng.mjs';

// The recording's matches, and the helpers more than one file of this folder uses.
export const { recordedAt, matches } = loadRecording();

export const MIN = 60000;

export const clone = (x) => JSON.parse(JSON.stringify(x));

export function fresh() {
  const page = loadPage(recordedAt);
  const call = (name, ...args) => {
    page.ctx.__args = args;
    return page.run(`${name}(...__args)`);
  };
  const set = (code, value) => { page.ctx.__v = value; page.run(`${code} = __v`); };
  return { ...page, call, set };
}

// The page's setTimeout captured on the harness's clock: `run(ms)` moves the clock on, firing what falls due
// in order.
export function timers(p) {
  const due = new Map();
  let next = 0;
  p.ctx.setTimeout = (fn, ms = 0) => { due.set(++next, { at: p.clock.now + ms, fn }); return next; };
  p.ctx.clearTimeout = (id) => { due.delete(id); };
  const run = (ms) => {
    const end = p.clock.now + ms;
    for (;;) {
      const [id, t] = [...due].filter(([, x]) => x.at <= end).sort((a, b) => a[1].at - b[1].at || a[0] - b[0])[0] || [];
      if (!t) break;
      due.delete(id);
      p.clock.now = Math.max(p.clock.now, t.at);
      t.fn();
    }
    p.clock.now = end;
  };
  return { run };
}

// A match body of the recording, as it would be `k` steps further into the
// week: kills, deaths and scores only grow (the invariant matchIsBehind uses).
export function state(base, k) {
  const m = clone(base);
  m.kills.red += 100 * k;
  m.deaths.red += 100 * k;
  m.scores.red += 50 * k;
  return m;
}

// `base` as match `id` of the week from startAt to endAt.
export function weekBody(base, id, startAt, endAt) {
  const m = clone(base);
  m.id = id;
  m.start_time = new Date(startAt).toISOString();
  m.end_time = new Date(endAt).toISOString();
  return m;
}

// The NA tiers of the recording, all live and on one week.
export const naTiers = () => ['1-1', '1-2', '1-3', '1-4'].map((id) => clone(matches.find((m) => m.id === id)));

// The page holding just these bodies, as js/api.js keeps them, at its clock's now.
export function keep(p, list) {
  p.ctx.__list = list;
  p.run('newestMatches.clear(); for (const m of __list) newestMatches.set(m.id, { match: m, at: Date.now(), rose: true })');
}

export const teamsOf = (p, m) => ['red', 'blue', 'green'].map((c) => p.call('matchTeamId', m, c));

export const bodyAt = (m, startAt) => weekBody(m, m.id, startAt, startAt + 7 * 24 * 60 * MIN);

export const openMatch = matches.find((m) => Date.parse(m.end_time) > recordedAt && m.maps.some((x) => x.kills));

export const OPEN_ID = openMatch.id;

// The recorded open match, `k` steps into its week: only ever more kills, deaths and score.
export function stepOf(k) {
  const m = state(openMatch, k);
  for (const map of m.maps) map.kills.red = Number(map.kills.red || 0) + 40 * k;
  return m;
}

// ---- What happened while the data was away (js/maps-early.js) --------------
// The open match kept, then bodies offered to missedMatchOffered.
export const FLIP_TO = { Red: 'Blue', Blue: 'Green', Green: 'Red' };

export function happened() {
  const p = fresh();
  const id = OPEN_ID;
  p.call('keepNewestMatch', clone(openMatch));
  const now = p.clock.now;
  const reset = () => p.run('missedNotes.clear(); missedLastOffer.clear(); missedRings.clear(); missedReturn = null; missedHidden = null;');
  const after = (base) => {
    const m = clone(base || openMatch);
    const taken = [];
    for (const map of m.maps) {
      const o = map.objectives.find((x) => ['Camp', 'Tower', 'Keep'].includes(x.type));
      if (o && taken.length < 2) { o.owner = FLIP_TO[o.owner] || 'Red'; o.last_flipped = new Date(now).toISOString(); taken.push(o.id); }
    }
    m.maps[0].kills.red += 30; m.maps[0].kills.blue += 20; m.scores.red += 10;
    return { m, taken };
  };
  const offer = (body, keptAt, lastOfferAgo) => {
    reset();
    if (lastOfferAgo != null) p.run(`missedLastOffer.set('${id}', ${now - lastOfferAgo})`);
    p.ctx.__kept = { match: clone(openMatch), at: now - keptAt };
    p.call('missedMatchOffered', body, p.ctx.__kept);
    return p.run(`missedNotes.get('${id}') || null`);
  };
  const sample = (at, body) => ({ at, n: JSON.parse(JSON.stringify(p.call('fightTotals', body))) });
  const history = (...rows) => p.set('killSheet', new Map(rows.length ? [[id, rows]] : []));
  const lastOffer = (agoMs) => p.run(`missedLastOffer.set('${id}', ${now - agoMs})`);
  return { p, id, now, reset, after, offer, sample, history, lastOffer, M0: openMatch };
}

// ---- A DOM that keeps what the page writes ----------------------------------
// Text or children, classes, attributes, title, dataset, style and listeners, so a rule that draws can be read
// back as the visitor gets it. `instanceof Node` holds once stubDom has installed StubNode as the page's Node.
export class StubNode {}
const textNode = (t) => ({ textContent: String(t), kids: [], className: '' });
export function stubEl(tag) {
  const names = () => n.className.split(' ').filter(Boolean);
  const nodes = (xs) => xs.map((x) => Object.assign(typeof x === 'string' ? textNode(x) : x, { parentNode: n }));
  const n = Object.assign(Object.create(StubNode.prototype), {
    tagName: tag, kids: [], className: '', hidden: false, title: '', attrs: {}, on: {}, isConnected: false,
    dataset: {}, style: {}, removed: false,
    classList: {
      toggle(c, on = !names().includes(c)) { if (on) this.add(c); else this.remove(c); },
      add(c) { if (!names().includes(c)) n.className = [...names(), c].join(' '); },
      remove(...cs) { n.className = names().filter((c) => !cs.includes(c)).join(' '); },
      contains: (c) => names().includes(c),
    },
    append(...xs) { n.kids.push(...nodes(xs)); }, prepend(...xs) { n.kids.unshift(...nodes(xs)); },
    replaceChildren(...xs) { n.kids = nodes(xs); },
    appendChild(x) { n.append(x); return x; },
    insertBefore(x, ref) { x.parentNode = n; const i = n.kids.indexOf(ref); n.kids.splice(i < 0 ? n.kids.length : i, 0, x); return x; },
    remove() { n.removed = true; },
    matches: () => false,
    select() {}, focus() {},
    contains: (x) => x === n || n.kids.some((k) => k.contains && k.contains(x)),
    setAttribute(k, v) { n.attrs[k] = String(v); }, getAttribute(k) { return n.attrs[k] ?? null; }, removeAttribute(k) { delete n.attrs[k]; },
    addEventListener(t, f) { n.on[t] = f; },
    querySelector: (sel) => n.querySelectorAll(sel)[0] || null,
    // Only `.class`.
    querySelectorAll: (sel) => n.kids.flatMap((k) => [...(k.className.split(' ').includes(sel.slice(1)) ? [k] : []),
      ...(k.querySelectorAll ? k.querySelectorAll(sel) : [])]),
  });
  Object.defineProperty(n, 'childNodes', { get: () => n.kids.slice() });
  Object.defineProperty(n, 'firstChild', { get: () => n.kids[0] || null });
  Object.defineProperty(n, 'textContent', {
    get: () => n.kids.map((k) => k.textContent).join(''),
    set: (v) => { n.kids = String(v) ? [textNode(v)] : []; },
  });
  return n;
}
// Installs the stand-in document on a page of loadPage/fresh and answers it.
export function stubDom(p) {
  p.ctx.Node = StubNode;
  const doc = {
    createElement: stubEl, createElementNS: (ns, tag) => stubEl(tag),
    createTextNode: textNode, documentElement: { dataset: {} },
    body: stubEl('body'), activeElement: null,
    execCommand: () => false,
  };
  p.ctx.document = doc;
  return doc;
}

// ---- The map's two corners (js/maps.js buildMapCorners) over killView (js/maps-early.js) ------------
const CORNER_TYPES = ['Center', 'RedHome', 'BlueHome', 'GreenHome'];
const CORNER_ID = '1-1';
// The text a wide screen shows: the short "m" is the phone's (css/maps.css).
const shownWide = (n) => (n.className === 'wvw-hud-short' || n.hidden ? '' : n.kids.length ? n.kids.map(shownWide).join('') : n.textContent);

// A page whose board saw match 1-1 first, then its score one point up `rose` ms ago; the kill history `rows`
// of [ms before now, kills on top of the body's on Center]; `startAgo`: the week begun that long ago.
export function cornerPage({ rose = 0, rows = [], startAgo = 0 } = {}) {
  const p = fresh();
  const now = p.clock.now;
  stubDom(p);
  p.ctx.matchMedia = () => ({ matches: true, addEventListener() {} });
  const base = clone(matches.find((m) => m.id === CORNER_ID));
  if (startAgo) base.start_time = new Date(now - startAgo).toISOString();
  p.clock.now = now - rose - MIN;
  p.call('keepNewestMatch', clone(base));
  const m = clone(base);
  m.scores.red += 1;
  p.clock.now = now - rose;
  p.call('keepNewestMatch', m);
  p.clock.now = now;
  const T = CORNER_TYPES.map((t) => { const k = m.maps.find((x) => x.type === t).kills; return k.red + k.blue + k.green; });
  p.set('killSheet', new Map(rows.length ? [[CORNER_ID, rows.map(([age, add]) => ({
    at: now - age, n: Object.fromEntries(CORNER_TYPES.map((t, i) => [t, i ? T[i] : T[i] + add])) }))]] : []));
  p.run(`gameAnsweredAt.set('${CORNER_ID}', ${now - 20000})`);
  return { p, now, m, hh: (ago) => p.call('missedHhmm', now - ago) };
}

// The corners as the open map paints them on Center (js/maps.js, paintCorners): what each line, balloon and tab says.
// `reads`: latestFightsFor's.
export function paintCorners({ p, m }, wrap = stubEl('div'), corners = p.call('buildMapCorners', wrap, CORNER_ID), reads = null) {
  const view = p.call('hotMapOf', p.call('newestBodyOf', m), CORNER_TYPES).view;
  corners.paint(view, 'Center', p.call('matchScoreRoseAt', CORNER_ID), reads);
  const [left, right] = wrap.kids;
  const btn = left.kids[0];
  const [line1, line2] = btn.kids[1].kids;
  const rbtn = right.kids[0];
  return {
    read: {
      big: shownWide(line1.kids[0]), small: shownWide(line1.kids[1]), line2: line2.hidden ? '' : shownWide(line2),
      dim: left.classList.contains('is-dim'), swords: view.lit.includes('Center'),
    },
    tip: btn.title, right: shownWide(rbtn), rightTip: rbtn.title, live: shownWide(right.kids[1]),
    stale: rbtn.kids[0].classList.contains('is-stale'), view, wrap, corners, btn,
  };
}
