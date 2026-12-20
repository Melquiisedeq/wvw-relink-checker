// The rule of what is new in the news panel (js/news.js): a line that came after the first visit is unseen until
// it has been half on screen, with the tab visible, for 2 s; the badge, the filters' dots, the header's bell and
// the pill at the top all read that one rule, and a line seen stays seen when an answer leaves it out.
import test from 'node:test';
import assert from 'node:assert/strict';
import { loadPage, recordedAt, timers } from './harness.mjs';

const KEY = 'wvw-relink-checker:news-seen';
const DAY = 864e5;
const MIN = 60000;
const WIKI = 'https://wiki.guildwars2.com/wiki/';

// An element that keeps its children, class, attributes and text, enough for the panel to be drawn and read back.
function el(tag) {
  const n = {
    tagName: tag, kids: [], className: '', attrs: {}, hidden: false, style: {},
    append(...xs) { for (const x of xs) n.kids.push(typeof x === 'string' ? { textContent: x, kids: [], className: '' } : x); },
    prepend(x) { n.kids.unshift(x); },
    appendChild(x) { n.append(x); return x; },
    replaceChildren(...xs) { n.kids = []; n.append(...xs); },
    get childNodes() { return n.kids.slice(); },
    setAttribute(k, v) { n.attrs[k] = String(v); }, getAttribute(k) { return n.attrs[k] ?? null; },
    addEventListener() {}, focus() {}, animate() { n.passes = (n.passes || 0) + 1; },
    getBoundingClientRect: () => n.rect || { top: 0, bottom: 400, height: 400 },
    querySelectorAll: (sel) => n.kids.flatMap((k) => [...((k.className || '').split(' ').includes(sel.slice(1)) ? [k] : []),
      ...(k.querySelectorAll ? k.querySelectorAll(sel) : [])]),
    querySelector: (sel) => n.querySelectorAll(sel)[0] || null,
  };
  Object.defineProperty(n, 'textContent', {
    get: () => n.kids.map((k) => k.textContent).join(''),
    set: (v) => { n.kids = [{ textContent: String(v), kids: [], className: '' }]; },
  });
  return n;
}

// The page with `storage` kept from before, its document, IntersectionObserver, timers and network stood in for.
function newsPage(storage = {}) {
  const p = loadPage(recordedAt, { storage });
  p.call = (name, ...args) => { p.ctx.__args = args; return p.run(`${name}(...__args)`); };
  p.ctx.document = {
    createElement: el, createElementNS: (ns, tag) => el(tag), hidden: false, activeElement: null,
    body: el('body'), getElementById: () => null, addEventListener() {},
  };
  p.ctx.innerHeight = 800;
  p.io = null;
  p.ctx.IntersectionObserver = class { constructor(cb) { p.io = { cb, seen: [] }; } observe(e) { p.io.seen.push(e); } disconnect() {} };
  p.timers = timers(p);
  p.reads = [];
  p.modes = [];
  p.ctx.fetchOwnApi = async (url, mode) => { p.reads.push(url); p.modes.push(mode); return { notes: p.notes }; };
  return p;
}
const kept = (p) => JSON.parse(p.ctx.localStorage.getItem(KEY));
const line = (ago, text, type) => {
  const day = new Date(recordedAt - ago * DAY).toISOString().slice(0, 10);
  return { day, update: `Update - ${day}`, section: 'World vs. World', sub: '', text, type, page: `${WIKI}Game_updates/${day}`, link: null };
};
// A rule three days back takes the lead; a reward and a fix five days back.
const OLD = [line(3, 'Keep waypoints now stay open.', 'wvw_rule'), line(5, 'A match reward.', 'reward'), line(5, 'Fixed the gates.', 'bug')];
const FIX = line(1, 'Fixed an issue with the camp.', 'bug');
const RULE = line(1, 'Siege now builds faster.', 'wvw_rule');

// The panel as the page has it after a read of `notes`, on `filter`.
function read(p, notes, filter = 'wvw') {
  p.notes = notes;
  p.run(`newsFilter = '${filter}'`);
  p.ctx.__body = { notes };
  p.run('newsItems = newsRead(__body); newsKnow(); newsPanel = newsBuild(); newsWatch(); newsAlertUpdate()');
  return p;
}
// A browser that saw OLD on an earlier visit, now reading `notes`.
function returning(notes, filter, before = OLD) {
  const first = read(newsPage(), before);
  return read(newsPage({ [KEY]: first.ctx.localStorage.getItem(KEY) }), notes, filter);
}
const panel = (p) => p.run('newsPanel');
const badges = (p) => panel(p).querySelectorAll('.news-r').concat(panel(p).querySelectorAll('.news-lead'))
  .filter((r) => r.querySelectorAll('.news-new').length).map((r) => (r.querySelector('.news-desc') || r.querySelector('.news-lead-title')).textContent);
const dots = (p) => panel(p).querySelectorAll('.news-filter').filter((b) => b.querySelectorAll('.news-dot').length).map((b) => b.textContent.replace(' (new)', ''));
const bell = (p) => panel(p).querySelectorAll('.news-bell').length === 1;
const filter = (p, k) => { p.run(`newsFilter = '${k}'; newsRedraw()`); };
// The tab's IntersectionObserver reports the line saying `text` at `ratio` of it on screen.
const onScreen = (p, text, ratio = 1) => {
  const target = p.io.seen.find((e) => e.textContent.includes(text));
  assert.ok(target, `"${text}" watched`);
  p.io.cb([{ target, isIntersecting: ratio > 0, intersectionRatio: ratio }]);
};

test('a first visit marks nothing and keeps every line as seen; a broken or foreign value counts as a first visit (js/news.js)', () => {
  for (const storage of [{}, { [KEY]: '{"broken' }, { [KEY]: '{"a":1}' }, { [KEY]: '7' }]) {
    const p = read(newsPage(storage), [...OLD, FIX], 'all');
    assert.deepEqual([badges(p), dots(p), bell(p)], [[], [], false], JSON.stringify(storage));
    assert.equal(kept(p).length, 4, 'every line listed is kept as seen');
  }
});

test('a line not seen before is new on any day, a day already seen too; the lines seen before are not (js/news.js)', () => {
  const p = returning([...OLD, FIX, line(5, 'Fixed a hotfix on an old day.', 'bug')], 'fix');
  assert.deepEqual(badges(p), ['Fixed an issue with the camp.', 'Fixed a hotfix on an old day.']);
  assert.ok(!badges(p).includes('Fixed the gates.'));
});

test('a line seen stays seen through answers that leave it out, even past 200 such lines; the ones gone longest leave (js/news.js)', () => {
  // A browser that already keeps 300 lines no answer lists any more, from long ago.
  const gone = Array.from({ length: 300 }, (_, n) => `gone${n}`);
  const p = read(newsPage({ [KEY]: JSON.stringify([...gone, ...kept(read(newsPage(), OLD))]) }), [...OLD, FIX], 'fix');
  assert.deepEqual(badges(p), ['Fixed an issue with the camp.']);
  assert.ok(kept(p).length <= OLD.length + 200, 'the new line is not kept until seen, and the old ones are cut');
  onScreen(p, FIX.text);
  p.timers.run(2000);
  // An answer without the line (a hotfix's line the Worker holds back again), then with it.
  const without = read(newsPage({ [KEY]: p.ctx.localStorage.getItem(KEY) }), OLD, 'fix');
  const back = read(newsPage({ [KEY]: without.ctx.localStorage.getItem(KEY) }), [...OLD, FIX], 'fix');
  assert.deepEqual([badges(back), dots(back), bell(back)], [[], [], false], 'the line seen is new again');
  // Without it, the 200 lines that left the answers last are kept besides the listed ones: it and gone101 to gone299.
  assert.deepEqual(gone.filter((k) => kept(without).includes(k)), gone.slice(101), 'the lines gone longest leave first');
});

test('two tabs: a line one of them saw stays seen when the other one writes (js/news.js)', () => {
  const before = read(newsPage(), OLD).ctx.localStorage.getItem(KEY);
  const a = read(newsPage({ [KEY]: before }), [...OLD, FIX], 'fix');
  const b = read(newsPage({ [KEY]: before }), [...OLD, FIX], 'wvw');
  b.ctx.localStorage = a.ctx.localStorage;
  onScreen(a, 'Fixed an issue with the camp.');
  a.timers.run(2000);
  b.run('newsKnow()');
  const later = read(newsPage({ [KEY]: a.ctx.localStorage.getItem(KEY) }), [...OLD, FIX], 'all');
  assert.deepEqual([badges(later), bell(later)], [[], false], 'the line seen in the other tab is new again');
});

test('the dot is on a filter, never the open one, that draws an unseen line; a line no filter draws lights nothing (js/news.js)', () => {
  const p = returning([...OLD, FIX], 'wvw');
  assert.deepEqual([badges(p), dots(p), bell(p)], [[], ['All', 'Fixes'], true], 'WvW never draws a fix');
  filter(p, 'all');
  assert.deepEqual([badges(p), dots(p), bell(p)], [['Fixed an issue with the camp.'], ['Fixes'], true]);
  // A third line of a day is never drawn: new, but nothing says so.
  const towers = line(5, 'Fixed the towers.', 'bug');
  const hidden = returning([...OLD, towers, line(5, 'Fixed the walls.', 'bug')], 'fix', [...OLD, towers]);
  assert.deepEqual([badges(hidden), dots(hidden), bell(hidden)], [[], [], false]);
});

test('seen = half on screen for 2 s; under half, or less time, it stays new (js/news.js)', () => {
  const p = returning([...OLD, FIX], 'fix');
  onScreen(p, 'Fixed an issue with the camp.', 0.4);
  p.timers.run(5000);
  assert.deepEqual(badges(p), ['Fixed an issue with the camp.'], 'under half');
  onScreen(p, 'Fixed an issue with the camp.', 0.5);
  p.timers.run(1999);
  assert.deepEqual(badges(p), ['Fixed an issue with the camp.'], 'under 2 s');
  onScreen(p, 'Fixed an issue with the camp.', 0);
  p.timers.run(10);
  onScreen(p, 'Fixed an issue with the camp.', 1);
  p.timers.run(1999);
  assert.deepEqual(badges(p), ['Fixed an issue with the camp.'], 'the count starts over when it leaves');
  p.timers.run(1);
  assert.deepEqual([badges(p), dots(p), bell(p)], [[], [], false]);
  assert.equal(kept(p).length, 4);
  // A line the open filter no longer draws stops counting: in All for 1.5 s, then WvW, which has no fix.
  const left = returning([...OLD, FIX], 'all');
  onScreen(left, 'Fixed an issue with the camp.');
  left.timers.run(1500);
  filter(left, 'wvw');
  left.timers.run(5000);
  assert.deepEqual([dots(left), bell(left)], [['All', 'Fixes'], true], 'seen while not drawn');
  // A reload: nothing comes back.
  const again = read(newsPage({ [KEY]: p.ctx.localStorage.getItem(KEY) }), [...OLD, FIX], 'all');
  assert.deepEqual([badges(again), dots(again), bell(again)], [[], [], false]);
});

test('a hidden tab counts nothing towards seen; the count starts when it is seen again (js/news.js)', () => {
  const p = returning([...OLD, FIX], 'fix');
  p.ctx.document.hidden = true;
  onScreen(p, 'Fixed an issue with the camp.');
  p.timers.run(5000);
  assert.deepEqual(badges(p), ['Fixed an issue with the camp.'], 'on screen while hidden');
  p.ctx.document.hidden = false;
  p.call('newsOnShow');
  p.timers.run(1500);
  p.ctx.document.hidden = true;
  p.call('newsOnShow');
  p.timers.run(5000);
  assert.deepEqual(badges(p), ['Fixed an issue with the camp.'], 'hidden half-way');
  p.ctx.document.hidden = false;
  p.call('newsOnShow');
  p.timers.run(2000);
  assert.deepEqual(badges(p), []);
});

test('the three agree at every step: a glimpse in All, then Fixes, keeps the dot, the bell and the badge (js/news.js)', () => {
  const p = returning([...OLD, FIX], 'all');
  // A glimpse in All, then Fixes.
  onScreen(p, 'Fixed an issue with the camp.');
  p.timers.run(1000);
  onScreen(p, 'Fixed an issue with the camp.', 0);
  filter(p, 'fix');
  assert.deepEqual([badges(p), dots(p), bell(p)], [['Fixed an issue with the camp.'], ['All'], true]);
  // Every sequence of filters and looks of 1 s or 2 s: a bell always has a badge or a dot to explain it,
  // and a dot always a badge behind it.
  const steps = ['wvw', 'all', 'fix'].flatMap((k) => [[k, 1000], [k, 2000]]);
  const walk = (path) => {
    const q = returning([...OLD, FIX, RULE], 'wvw');
    for (const [k, ms] of path) {
      filter(q, k);
      for (const t of badges(q)) onScreen(q, t);
      q.timers.run(ms);
      for (const t of badges(q)) onScreen(q, t, 0);
      const now = [badges(q), dots(q), bell(q)];
      assert.equal(now[2], now[0].length > 0 || now[1].length > 0, `${JSON.stringify(path)}: the bell`);
      for (const d of now[1]) {
        filter(q, { WvW: 'wvw', All: 'all', Fixes: 'fix' }[d]);
        assert.ok(badges(q).length, `${JSON.stringify(path)}: a dot on ${d} with no badge there`);
        filter(q, k);
      }
    }
  };
  for (const a of steps) for (const b of steps) walk([a, b]);
});

test('the pill shows while something is new and the panel is off screen, its arrow towards it (js/news.js)', () => {
  const p = returning([...OLD, FIX], 'all');
  const pill = () => p.run('newsAlert');
  assert.equal(pill().hidden, true, 'the panel on screen');
  panel(p).rect = { top: 900, bottom: 1300, height: 400 };
  p.call('newsAlertUpdate');
  assert.deepEqual([pill().hidden, pill().querySelector('.news-alert-text').textContent], [false, 'New game update ↓']);
  panel(p).rect = { top: -500, bottom: 40, height: 540 };
  p.call('newsAlertUpdate');
  assert.deepEqual([pill().hidden, pill().querySelector('.news-alert-text').textContent], [false, 'New game update ↑']);
  p.run('newsSeen = new Set(newsItems.map(newsKey)); newsRedraw()');
  assert.equal(pill().hidden, true, 'nothing new left');
  const none = read(newsPage(), OLD);
  panel(none).rect = { top: 900, bottom: 1300, height: 400 };
  none.call('newsAlertUpdate');
  assert.equal(none.run('newsAlert'), null, 'never made without news');
});

test('the pill\'s sheen comes every 4 s, never with reduced motion, and stops with the tab hidden (js/news.js)', () => {
  const sheen = (reduce) => {
    const p = returning([...OLD, FIX], 'all');
    p.ctx.matchMedia = (q) => ({ matches: reduce && q === '(prefers-reduced-motion: reduce)', addEventListener() {} });
    panel(p).rect = { top: 900, bottom: 1300, height: 400 };
    p.call('newsAlertUpdate');
    const band = p.run('newsAlert').querySelector('.news-alert-band');
    p.timers.run(8500);
    const shown = band.passes || 0;
    p.ctx.document.hidden = true;
    p.call('newsOnShow');
    p.timers.run(20000);
    return [shown, (band.passes || 0) - shown];
  };
  assert.deepEqual(sheen(false), [3, 0]);
  assert.deepEqual(sheen(true), [0, 0]);
});

test('the notes are read again on the tab\'s return only once the last read is 10 min old (js/news.js)', async () => {
  const p = returning(OLD, 'all');
  p.notes = [...OLD, FIX];
  p.run('newsReadAt = Date.now()');
  p.clock.now += 10 * MIN - 1;
  p.call('newsOnShow');
  assert.deepEqual(p.reads, []);
  p.clock.now += 1;
  await p.call('newsOnShow');
  await p.run('Promise.resolve()');
  assert.deepEqual(p.reads, ['/api/notes']);
  assert.deepEqual([badges(p), bell(p)], [['Fixed an issue with the camp.'], true], 'the new line drawn');
  p.call('newsOnShow');
  assert.deepEqual(p.reads, ['/api/notes'], 'not again right away');
});

test('both reads of the notes are made no-store: a tab restored with the browser gets even a no-cache read from its cache (js/news.js)', async () => {
  const first = newsPage();
  first.notes = OLD;
  first.ctx.document.head = el('head');
  await first.run('startNews()');
  assert.deepEqual([first.reads, first.modes], [['/api/notes'], ['no-store']], 'the first read');
  const again = returning(OLD, 'all');
  again.notes = [...OLD, FIX];
  await again.run('newsReadAgain()');
  assert.deepEqual([again.reads, again.modes], [['/api/notes'], ['no-store']], 'the read of the return');
});
