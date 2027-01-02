// The page's rules in js/relink.js.
// What the browser still shows of them (the bar's states on screen, the notice and the tab's title and icons) is
// tests/e2e/notice-bar.spec.mjs and notice-teams-check.spec.mjs.
import test from 'node:test';
import assert from 'node:assert/strict';
import { dummy, fresh, loadPage, stubEl, MIN } from './harness.mjs';

const HOUR = 60 * MIN;
const DAY = 24 * HOUR;
// A Thursday at noon, UTC: neither region's reset is near.
const NOW = Date.UTC(2026, 9, 15, 12, 0, 0);

test('fetchTimers: a lockout date that does not parse is no lockout (js/relink.js)', async () => {
  const page = fresh();
  page.ctx.fetchJson = async () => [{ na: 'not a date', eu: 'also not' }];
  await page.run('fetchTimers()');
  assert.equal(page.run('lockoutTime'), null);
});

// ---- A page whose #relinkBanner and #teamsNotice keep what is drawn into them ----------------------------------------
// harness.mjs's loadPage hands every script one inert document, so js/dom.js's relinkBanner and teamsNotice are that
// too; this loads the scripts with those two as stand-in elements, and createElement answering stand-ins once loaded.

// harness.mjs's stubEl, plus what the bar draws with: insertAdjacentHTML, children, and the shine's: selectors of
// classes (".a .b", ".a, .b") that skip a removed node, animate (recorded in `anims`; `end()` finishes one,
// `cancel()` rejects it, handled, as the browser does) and a box from `layout`.
let layout = () => ({ left: 0, right: 0, width: 0 });
function el(tag) {
  const n = stubEl(tag);
  const below = (m) => m.kids.filter((k) => !k.removed).flatMap((k) => [k, ...(k.kids ? below(k) : [])]);
  const has = (c) => (k) => !!k.classList && k.classList.contains(c);
  n.querySelectorAll = (sel) => [...new Set(sel.split(', ').flatMap((one) => {
    const [first, ...rest] = one.split(' ').map((c) => c.slice(1));
    let hits = below(n).filter(has(first));
    for (const c of rest) hits = [...new Set(hits.flatMap((h) => below(h).filter(has(c))))];
    return hits;
  }))];
  n.anims = [];
  n.animate = (keyframes, timing) => {
    let end;
    let stop;
    const finished = new Promise((r, j) => { end = r; stop = j; });
    finished.catch(() => {});
    const a = { keyframes, timing, cancelled: false, finished, cancel() { a.cancelled = true; stop(new Error('AbortError')); } };
    a.end = () => end();
    n.anims.push(a);
    return a;
  };
  n.getBoundingClientRect = () => layout(n);
  n.insertAdjacentHTML = (where, html) => { n.html = html; };
  Object.defineProperty(n, 'children', { get: () => n.kids.filter((k) => k.tagName && !k.removed) });
  return n;
}

function relinkPage(now = NOW, { extra = {}, railFirst } = {}) {
  const els = { relinkBanner: el('div'), teamsNotice: el('div'), ...extra };
  const shown = { hidden: false, loaded: false };
  const root = { dataset: { railFirst } };
  const rest = dummy();
  const document = new Proxy({}, {
    get(t, k) {
      if (k === 'getElementById') return (id) => els[id] || rest;
      if (shown.loaded && railFirst && k === 'documentElement') return root;
      if (k === 'visibilityState') return shown.hidden ? 'hidden' : 'visible';
      if (shown.loaded && k === 'createElement') return el;
      if (shown.loaded && k === 'createDocumentFragment') return () => el('#fragment');
      return rest[k];
    },
    set: () => true,
  });
  const p = loadPage(now, { document });
  shown.loaded = true;
  const set = (code, value) => { p.ctx.__v = value; p.run(`${code} = __v`); };
  return { ...p, set, shown, banner: els.relinkBanner, notice: els.teamsNotice };
}

// ---- formatCountdown and the "resetting" word ------------------------------------------------------------------------

test('formatCountdown: unknown, any moment now at zero and past, then days and hours, hours and minutes, minutes', () => {
  const p = fresh();
  const f = (ms) => p.call('formatCountdown', ms);
  assert.equal(f(null), 'unknown', 'a region with no clock');
  assert.equal(f(0), 'any moment now', 'the instant itself');
  assert.equal(f(-5 * MIN), 'any moment now', 'past it');
  assert.equal(f(59999), '0m', 'under a minute');
  assert.equal(f(MIN), '1m');
  assert.equal(f(HOUR - 1), '59m');
  assert.equal(f(HOUR), '1h 0m');
  assert.equal(f(7 * HOUR + 59 * MIN + 59999), '7h 59m', 'minutes round down');
  assert.equal(f(DAY - 1), '23h 59m');
  assert.equal(f(DAY), '1d 0h');
  assert.equal(f(3 * DAY + 3 * HOUR + 45000), '3d 3h', 'days drop the minutes');
  assert.equal(p.call('countdownText', null, true), 'resetting', 'no clock in the reset minutes');
  assert.equal(p.call('countdownText', -MIN, true), 'resetting', 'past the reset in its minutes');
  assert.equal(p.call('countdownText', 5 * MIN, true), '5m', 'a clock ahead counts, resetting or not');
  assert.equal(p.call('countdownText', -MIN, false), 'any moment now');
});

// ---- What the bar decides (decideRelinkBar) and draws (updateRelinkBanner) -------------------------------------------
// The figures as js/relink.js keeps them, `ms` from NOW: relink* is the newest end_time of a region's matches, reset*
// the newest start_time, assign* the teamAssignment timer.
const at = (ms) => (ms == null ? null : NOW + ms);
const figures = ({ lockout = null, assign = {}, na = null, eu = null, timersLoaded = true }) => ({
  relinkNA: at(na && na.end), resetNA: at(na && na.start), relinkEU: at(eu && eu.end), resetEU: at(eu && eu.start),
  assignNA: at(assign.na), assignEU: at(assign.eu), lockoutTime: at(lockout), timersLoaded,
});
const decide = (state, now = NOW) => JSON.parse(JSON.stringify(fresh().call('decideRelinkBar', now, figures(state))));
const S = 45000;
const week = { start: -2 * DAY, end: 3 * DAY + 3 * HOUR + S };
const far = { lockout: 6 * DAY, assign: { na: 10 * DAY, eu: 10 * DAY } };

// The bar a visitor reads: the stat titles, the values, the classes that pulse, the line under it.
function drawn(state, now = NOW) {
  const p = relinkPage(now);
  for (const [k, v] of Object.entries(figures(state))) p.set(k, v);
  p.run('updateRelinkBanner()');
  return read(p);
}
function read(p) {
  const b = p.banner;
  const alert = b.querySelectorAll('.relink-alert')[0];
  return {
    shown: b.style.display,
    titles: b.querySelectorAll('.relink-stat-title').map((n) => n.textContent),
    values: b.querySelectorAll('.relink-stat-value').map((n) => n.textContent),
    lit: b.querySelectorAll('.time').filter((n) => n.className === 'time is-now').map((n) => n.textContent),
    classes: ['is-lockout', 'is-urgent', 'is-reset-alone', 'is-relink-week', 'is-rebuild'].filter((c) => b.classList.contains(c)),
    alert: alert ? alert.textContent : null,
  };
}

test('decideRelinkBar: a normal month, nothing urgent, and the bar that says Next Reset', () => {
  const s = { lockout: 6 * DAY + 6 * HOUR + S, assign: { na: 10 * DAY + S, eu: 10 * DAY - 8 * HOUR + S }, na: week, eu: week };
  assert.deepEqual(decide(s), {
    kind: 'bar', hasRelink: true, hasLockout: true, relinkWeek: false, naUrgent: false, euUrgent: false,
    lockoutLeft: 6 * DAY + 6 * HOUR + S, lockoutUrgent: false, lockoutCalm: true, relinkUrgent: false, resetAlone: false,
    naLeft: week.end, euLeft: week.end, naResetting: false, euResetting: false,
  });
  assert.deepEqual(drawn(s), { shown: 'block', titles: ['Next Reset', 'Season Lockout'], values: ['NA 3d 3h · EU 3d 3h', '6d 6h'],
    lit: [], classes: [], alert: null });
});

test('the last week of the season: Next Relink once both regions are inside it, never on one alone', () => {
  const lockout = 3 * DAY + 10 * HOUR + S;
  const both = { lockout, assign: { na: 6 * DAY + 20 * HOUR + S, eu: 6 * DAY + 12 * HOUR + S }, na: week, eu: week };
  assert.equal(decide(both).relinkWeek, true);
  assert.deepEqual(drawn(both), { shown: 'block', titles: ['Next Relink', 'Season Lockout'], values: ['NA 3d 3h · EU 3d 3h', '3d 10h'],
    lit: [], classes: ['is-relink-week'], alert: 'Last week of the season. New teams at the next reset.' });
  // A sword each side of the text, both empty, and the shine's window, empty too: the title reads "Next Relink" once.
  const p = relinkPage();
  for (const [k, v] of Object.entries(figures(both))) p.set(k, v);
  p.run('updateRelinkBanner()');
  const title = p.banner.querySelectorAll('.relink-stat-title')[0];
  assert.deepEqual(title.kids.map((k) => [k.className, k.textContent]),
    [['swords-icon', ''], ['relink-week-text', 'Next Relink'], ['swords-icon', ''], ['relink-shine', '']]);
  // EU inside, NA's own relink 7 d 4 h away: nothing may say NA's teams are rebuilt at its next reset.
  const euOnly = { lockout, assign: { na: 7 * DAY + 4 * HOUR + S, eu: 6 * DAY + 20 * HOUR + S }, na: week, eu: week };
  assert.equal(decide(euOnly).relinkWeek, false, 'EU inside, NA beyond');
  assert.equal(decide({ ...euOnly, assign: { na: 6 * DAY, eu: 7 * DAY + HOUR } }).relinkWeek, false, 'NA inside, EU beyond');
  assert.deepEqual(drawn(euOnly), { shown: 'block', titles: ['Next Reset', 'Season Lockout'], values: ['NA 3d 3h · EU 3d 3h', '3d 10h'],
    lit: [], classes: [], alert: null });
  assert.equal(decide({ ...both, assign: { na: 7 * DAY, eu: 7 * DAY } }).relinkWeek, true, 'exactly one week ahead is inside');
  assert.equal(decide({ ...both, assign: { na: 6 * DAY } }).relinkWeek, true, 'one region with no timer: the other decides');
  assert.equal(decide({ ...both, assign: {} }).relinkWeek, false, 'no timer at all');
});

test('the lockout inside 3 days wins over a reset night: is-lockout, not is-urgent', () => {
  const s = { lockout: 2 * DAY + 5 * HOUR + S, assign: { na: 6 * DAY + S, eu: 5 * DAY + 16 * HOUR + S },
    na: { start: -2 * DAY, end: 90 * MIN + S }, eu: { start: -2 * DAY, end: 3 * DAY } };
  const d = decide(s);
  assert.deepEqual([d.lockoutUrgent, d.naUrgent, d.relinkUrgent], [true, true, true]);
  const b = drawn(s);
  assert.deepEqual(b.classes, ['is-lockout', 'is-relink-week'], 'pulsing for the lockout, in the last week');
  assert.equal(b.values[1], '2d 5h');
  assert.match(b.alert, /^Set your WvW guild before the lockout — or pick a team/);
  assert.equal(decide({ ...s, lockout: 3 * DAY }).lockoutUrgent, true, 'exactly 3 days');
  assert.equal(decide({ ...s, lockout: 3 * DAY + 1 }).lockoutUrgent, false, 'past 3 days');
});

test('reset night: the region whose reset is near is named and lit, NA or EU', () => {
  const near = { start: -2 * DAY, end: 1 * HOUR + 50 * MIN + S };
  const later = { start: -2 * DAY, end: 2 * HOUR + 10 * MIN + S };
  const na = drawn({ ...far, na: near, eu: later });
  assert.deepEqual([na.classes, na.alert, na.lit], [['is-urgent', 'is-reset-alone'], 'NA reset night. Big fight, and the queue that comes with it.', ['1h 50m']]);
  const eu = drawn({ ...far, na: later, eu: near });
  assert.deepEqual([eu.classes, eu.alert, eu.lit], [['is-urgent', 'is-reset-alone'], 'EU reset night. Big fight, and the queue that comes with it.', ['1h 50m']]);
  // No lockout to step aside: both regions stay in the row, and only the one in its window is lit.
  const noLockout = { ...far, lockout: null };
  const row = drawn({ ...noLockout, na: near, eu: later });
  assert.deepEqual([row.values, row.lit], [['NA 1h 50m · EU 2h 10m'], ['1h 50m']], 'NA lit, EU not');
  const rowEU = drawn({ ...noLockout, na: later, eu: near });
  assert.deepEqual([rowEU.values, rowEU.lit], [['NA 2h 10m · EU 1h 50m'], ['1h 50m']], 'EU lit, NA not');
});

test('the lockout far off is calm; the reset stands alone only in a reset window with the lockout calm', () => {
  const near = { start: -2 * DAY, end: 1 * HOUR + 50 * MIN + S };
  const s = { ...far, na: near, eu: week };
  const alone = drawn(s);
  assert.deepEqual([alone.titles, alone.values, alone.lit], [['Next Reset'], ['NA 1h 50m'], ['1h 50m']], 'the lockout steps aside');
  assert.deepEqual([decide(s).lockoutCalm, decide(s).resetAlone], [true, true]);
  const lockout = (ms) => decide({ ...s, lockout: ms });
  assert.deepEqual([lockout(3 * DAY + 1).lockoutCalm, lockout(3 * DAY + 1).resetAlone], [true, true], 'just past 3 days');
  assert.deepEqual([lockout(3 * DAY).lockoutCalm, lockout(3 * DAY).resetAlone], [false, false], 'exactly 3 days: today\'s layout');
  assert.deepEqual(drawn({ ...s, lockout: 2 * DAY }).titles, ['Next Reset', 'Season Lockout'], 'inside 3 days: both blocks');
  const closed = decide({ ...s, lockout: -HOUR, assign: {} });
  assert.deepEqual([closed.lockoutCalm, closed.resetAlone], [false, false], 'a lockout already closed, no rebuild');
  assert.deepEqual(decide({ ...s, lockout: null }).resetAlone, false, 'no lockout to step aside');
  // The reset that opens the season's last week, NA three minutes in: the lockout is 3d18h before NA's assignment.
  const opening = { lockout: 3 * DAY + 5 * HOUR + 50 * MIN + S, assign: { na: 6 * DAY + 23 * HOUR + 40 * MIN + S, eu: 6 * DAY + 15 * HOUR + 40 * MIN + S },
    na: { start: -3 * MIN, end: 7 * DAY - 3 * MIN + S }, eu: { start: -8 * HOUR, end: 7 * DAY - 8 * HOUR + S } };
  const d = decide(opening);
  assert.deepEqual([d.relinkWeek, d.relinkUrgent, d.lockoutCalm, d.resetAlone], [true, true, true, false], 'the last week keeps its two blocks');
  const b = drawn(opening);
  assert.deepEqual([b.titles, b.classes], [['Next Relink', 'Season Lockout'], ['is-urgent', 'is-relink-week']]);
});

test('the reset under way, every tier still on the old week: any moment now, and still reset night', () => {
  const s = { ...far, na: { start: -7 * DAY - 5 * MIN, end: -5 * MIN }, eu: week };
  const b = drawn(s);
  assert.equal(b.values[0], 'NA any moment now', 'the region that resets, alone');
  assert.deepEqual([b.classes, b.alert], [['is-urgent', 'is-reset-alone'], 'NA reset night. Big fight, and the queue that comes with it.']);
});

test('a region with no clock says unknown and the other counts; no clock anywhere, no bar until a lockout turns up', () => {
  const b = drawn({ lockout: 6 * DAY, assign: { na: 10 * DAY }, na: { start: -2 * DAY, end: 3 * DAY + S }, eu: null });
  assert.deepEqual([b.values[0], b.alert], ['NA 3d 0h · EU unknown', null]);
  assert.deepEqual(decide({}), { kind: 'none' });
  assert.equal(drawn({}).shown, 'none');
  assert.deepEqual(decide({ lockout: 6 * DAY, timersLoaded: false }), { kind: 'none' }, 'a lockout the timers never loaded');
  assert.deepEqual(drawn({ lockout: 6 * DAY }).titles, ['Season Lockout']);
});

test('the Relink bar: from the lockout closing until NA lands, EU counted down to done', () => {
  const s = { lockout: -HOUR, assign: { na: 2 * DAY + S, eu: 2 * DAY - 8 * HOUR + S } };
  assert.deepEqual(decide(s), { kind: 'rebuild', assignNaLeft: 2 * DAY + S, assignEuLeft: 2 * DAY - 8 * HOUR + S });
  const b = drawn(s);
  assert.deepEqual([b.classes, b.titles, b.values, b.alert],
    [['is-rebuild'], [], ['NA 2d 0h · EU 1d 16h'], 'New link, new enemies, and a month of good fights ahead.']);
  assert.deepEqual(drawn(s, NOW + DAY + 17 * HOUR).values, ['NA 7h 0m · EU done']);
  assert.equal(decide(s, NOW + 2 * DAY + S).kind, 'bar', 'NA landed');
  assert.equal(decide({ ...s, lockout: MIN }).kind, 'bar', 'the lockout still ahead');
  assert.equal(decide({ ...s, lockout: 0 }).kind, 'rebuild', 'the lockout at its instant');
  assert.equal(decide({ ...s, assign: { eu: DAY } }).kind, 'bar', 'no NA timer: nothing to wait for');
});

// ---- The shine (shineAt, relinkShine) ------------------------------------------------------------------------------------

test('shineAt: a pass on entering, then one each period on the state\'s own clock; none in a hidden tab; reduced motion, the first only', () => {
  const p = fresh();
  const since = 5000;
  const at = (gone, period, hidden = false, reduced = false) => ({ ...p.call('shineAt', since, since + gone, period, hidden, reduced) });
  assert.deepEqual(at(0, 4000), { play: 0, next: 4000 }, 'the entry');
  assert.deepEqual(at(900, 4000), { play: 900, next: 3100 }, 'a redraw inside the pass resumes it 900 ms in');
  assert.deepEqual(at(1900, 4000), { play: null, next: 2100 }, 'the pass is over at 1.9 s');
  assert.deepEqual(at(3000, 4000), { play: null, next: 1000 }, 'between passes');
  assert.deepEqual(at(4500, 4000), { play: 500, next: 3500 }, 'the second pass');
  assert.deepEqual(at(60000 + 900, 4000), { play: 900, next: 3100 }, 'a minute on, on the same beat');
  assert.deepEqual(at(4500, 7000), { play: null, next: 2500 }, 'the rebuild\'s period: nothing at 4.5 s');
  assert.deepEqual(at(7000 + 500, 7000), { play: 500, next: 6500 }, 'the rebuild\'s second pass');
  assert.deepEqual(at(0, 4000, true), { play: null, next: null }, 'hidden: none starts, none is scheduled');
  assert.deepEqual(at(900, 4000, true), { play: null, next: null }, 'hidden inside a pass');
  assert.deepEqual(at(900, 4000, false, true), { play: 900, next: null }, 'reduced motion: the first pass plays');
  assert.deepEqual(at(4500, 4000, false, true), { play: null, next: null }, 'reduced motion: no second');
});

test('relinkShine: the bar redrawn a minute on waits for the state\'s own beat; a hidden tab or reduced motion schedules nothing', () => {
  const lastWeek = { lockout: 3 * DAY + 10 * HOUR + S, assign: { na: 6 * DAY + 20 * HOUR + S, eu: 6 * DAY + 12 * HOUR + S }, na: week, eu: week };
  const p = relinkPage();
  for (const [k, v] of Object.entries(figures(lastWeek))) p.set(k, v);
  const due = [];
  p.ctx.setTimeout = (fn, ms) => { due.push(ms); return due.length; };
  p.run('updateRelinkBanner()');
  p.clock.now += MIN + 900;
  p.run('updateRelinkBanner()');
  assert.deepEqual(due, [4000, 3100], 'the next pass 4 s after the first draw, then on that beat');
  p.shown.hidden = true;
  p.run('updateRelinkBanner()');
  assert.equal(due.length, 2, 'hidden');
  p.shown.hidden = false;
  p.ctx.matchMedia = () => ({ matches: true, addEventListener() {} });
  p.run('updateRelinkBanner()');
  assert.equal(due.length, 2, 'reduced motion');
});

// The shine's pass on the parts the bar drew, each part's box from `boxes` by its className, the holder's own
// included; a list gives parts of one className their boxes in order.
function shinePage(state, boxes, t) {
  let p;
  const below = (m) => (m.kids || []).flatMap((k) => [k, ...below(k)]);
  layout = (n) => {
    const box = boxes[n.className];
    if (!Array.isArray(box)) return box || { left: 0, right: 0, width: 0 };
    const parent = below(p.banner).find((m) => m.kids && m.kids.includes(n));
    return box[parent.kids.filter((k) => k.className === n.className).indexOf(n)];
  };
  t.after(() => { layout = () => ({ left: 0, right: 0, width: 0 }); });
  p = relinkPage();
  for (const [k, v] of Object.entries(figures(state))) p.set(k, v);
  p.run('updateRelinkBanner()');
  return p;
}
const plain = (x) => JSON.parse(JSON.stringify(x));
const part = (left, right) => ({ left, right, width: right - left });
// The window and its copy, as they stand in the holder.
function shineIn(holder) {
  const win = holder.querySelector('.relink-shine');
  const copy = win && win.querySelector('.relink-shine-in');
  return { win, copy, kids: copy ? copy.kids.map((k) => [k.className, k.dataset.text ?? null]) : null };
}

test('shineSweep: the rebuild\'s band crosses the rules and the word, the swords left out; the copy rides back as far; the rules\' light fades in and out', async (t) => {
  const rebuild = { lockout: -HOUR, assign: { na: 2 * DAY + S, eu: 2 * DAY - 8 * HOUR + S } };
  const p = shinePage(rebuild, {
    'relink-word': part(100, 400), 'swords-icon': [part(100, 120), part(380, 400)], 'relink-rule': part(130, 180),
    'relink-word-text': part(190, 310), 'relink-rule is-right': part(320, 370),
  }, t);
  const holder = p.banner.querySelector('.relink-word');
  const { win, copy, kids } = shineIn(holder);
  assert.equal(win.attrs['aria-hidden'], 'true', 'the window is read as nothing');
  assert.equal(holder.textContent, 'Relink', 'the holder still says only its word: the copy\'s text is an attribute');
  assert.deepEqual(kids, [['relink-shine-sword', null], ['relink-shine-rule', null], ['relink-shine-text', 'Relink'],
    ['relink-shine-rule is-right', null], ['relink-shine-sword', null]], 'a light copy of each part, the side kept on the right rule');
  assert.equal(copy.style.width, '300px', 'the copy as wide as the holder');
  // The first part the band crosses is the left rule, at 30 px in: the band starts its own width (72) before it; the
  // last is the right rule, ending 270 px in.
  const [w] = win.anims;
  assert.deepEqual(plain(w.keyframes), [{ transform: 'translateX(-42px)' }, { transform: 'translateX(270px)' }], 'the window');
  assert.deepEqual(plain(copy.anims[0].keyframes), [{ transform: 'translateX(42px)' }, { transform: 'translateX(-270px)' }], 'the copy, back as far');
  assert.deepEqual(plain(w.timing), { duration: 1900, delay: 0, easing: 'cubic-bezier(.45,.05,.55,.95)' }, 'from the start');
  const lit = holder.querySelectorAll('.relink-rule-lit');
  assert.equal(lit.length, 2, 'one lit layer in each rule');
  for (const l of lit) assert.deepEqual(plain(l.anims[0].keyframes), [{ opacity: 0 }, { opacity: 1, offset: 0.5 }, { opacity: 0 }]);
  w.end();
  await new Promise((r) => setImmediate(r));
  assert.equal(holder.querySelectorAll('.relink-shine, .relink-rule-lit').length, 0, 'the pass over: the window and the rules\' light gone');
});

test('shineSweep: the week\'s band crosses every part, swords too; a redraw resumes the pass; the next pass lets the old go; a pass that ends leaves nothing', async (t) => {
  const lastWeek = { lockout: 3 * DAY + 10 * HOUR + S, assign: { na: 6 * DAY + 20 * HOUR + S, eu: 6 * DAY + 12 * HOUR + S }, na: week, eu: week };
  const p = shinePage(lastWeek, {
    'relink-stat-title': part(50, 250), 'swords-icon': [part(60, 76), part(204, 220)], 'relink-week-text': part(80, 200),
  }, t);
  const first = shineIn(p.banner.querySelector('.relink-week .relink-stat-title'));
  assert.deepEqual(first.kids, [['relink-shine-sword', null], ['relink-shine-text', 'Next Relink'], ['relink-shine-sword', null]]);
  assert.deepEqual(plain(first.win.anims[0].keyframes), [{ transform: 'translateX(-26px)' }, { transform: 'translateX(170px)' }],
    'from the band\'s width before the first sword to the last sword\'s end');

  p.clock.now += 900;
  p.run('updateRelinkBanner()');
  const holder = p.banner.querySelector('.relink-week .relink-stat-title');
  const again = shineIn(holder);
  assert.equal(again.win.anims[0].timing.delay, -900, 'a redraw 900 ms in resumes the pass there');
  assert.ok(first.win.anims[0].cancelled && first.copy.anims[0].cancelled, 'the old bar\'s pass is cancelled');
  await new Promise((r) => setImmediate(r));
  assert.ok(first.win.removed, 'the cancelled pass takes its window with it');

  p.clock.now += 4000;
  p.run("relinkShine('week')");
  assert.equal(holder.querySelectorAll('.relink-shine').length, 1, 'the next pass on the same bar: one window, the old removed');
  assert.ok(again.win.removed && again.win.anims[0].cancelled, 'the old window gone, its pass cancelled');
  const last = shineIn(holder);
  assert.deepEqual([last.kids, plain(last.win.anims[0].keyframes)], [again.kids, plain(again.win.anims[0].keyframes)],
    'the same parts and the same band as the pass before: the old window is none of them');
  last.win.anims[0].end();
  await new Promise((r) => setImmediate(r));
  assert.equal(holder.querySelectorAll('.relink-shine').length, 0, 'the pass over: the window gone');
});

test('relinkShine: a redraw between passes cancels a pass still running on the old bar, so nothing holds that bar', async (t) => {
  const rebuild = { lockout: -HOUR, assign: { na: 2 * DAY + S, eu: 2 * DAY - 8 * HOUR + S } };
  const p = shinePage(rebuild, {
    'relink-word': part(100, 400), 'swords-icon': [part(100, 120), part(380, 400)], 'relink-rule': part(130, 180),
    'relink-word-text': part(190, 310), 'relink-rule is-right': part(320, 370),
  }, t);
  const old = p.banner.querySelector('.relink-word');
  const { win, copy } = shineIn(old);
  const lit = old.querySelectorAll('.relink-rule-lit');
  // Past the pass's span by the page's clock, its animations not yet ended: the document's timeline stands still with the
  // tab hidden, and a jump of the clock outruns it.
  p.clock.now += 2500;
  p.run('updateRelinkBanner()');
  assert.equal(shineIn(p.banner.querySelector('.relink-word')).win, null, 'between passes the new bar has no window');
  assert.ok([win, copy, ...lit].every((n) => n.anims[0].cancelled), 'every animation of the old pass is cancelled');
  await new Promise((r) => setImmediate(r));
  assert.ok(win.removed && [...lit].every((l) => l.removed), 'the old window and the rules\' light are gone');
});

test('updateRelinkFromMatches: a region that failed (null) keeps its figures, the other takes its newest week', () => {
  const p = relinkPage();
  const body = (start, end) => ({ start_time: new Date(NOW + start).toISOString(), end_time: new Date(NOW + end).toISOString() });
  const both = { lockout: 6 * DAY, assign: { na: 10 * DAY, eu: 10 * DAY } };
  for (const [k, v] of Object.entries(figures(both))) p.set(k, v);
  p.set('__na', [body(-2 * DAY, 5 * HOUR + S), body(-2 * DAY - HOUR, 4 * HOUR)]);
  p.set('__eu', [body(-2 * DAY, 3 * HOUR + S)]);
  p.run('updateRelinkFromMatches(__na, __eu); updateRelinkBanner()');
  assert.equal(read(p).values[0], 'NA 5h 0m · EU 3h 0m', 'the furthest end_time of each region');
  for (const [failing, args] of [['EU', '__na, null'], ['NA', 'null, __eu']]) {
    p.clock.now = NOW + 12 * MIN;
    p.run(`updateRelinkFromMatches(${args}); updateRelinkBanner()`);
    assert.equal(read(p).values[0], 'NA 4h 48m · EU 2h 48m', `${failing} failing keeps its countdown going, the other its own`);
  }
});

test('updateRelinkFromMatches: a load that brings the same four dates leaves the bar alone; one date changed draws it again', () => {
  const p = relinkPage();
  const body = (start, end) => ({ start_time: new Date(NOW + start).toISOString(), end_time: new Date(NOW + end).toISOString() });
  const load = (na, eu) => { p.set('__na', [body(...na)]); p.set('__eu', [body(...eu)]); p.run('updateRelinkFromMatches(__na, __eu)'); };
  let draws = 0;
  p.set('updateRelinkBanner', () => { draws++; });
  p.set('bannerMayDraw', true);
  let na = [-2 * DAY, 5 * DAY];
  let eu = [-3 * DAY, 4 * DAY];
  load(na, eu);
  assert.equal(draws, 1, 'the first load draws');
  load(na, eu);
  assert.equal(draws, 1, 'the same dates: an open balloon of the bar stays');
  const one = { 'NA start': () => { na = [na[0] + HOUR, na[1]]; }, 'NA end': () => { na = [na[0], na[1] + HOUR]; },
    'EU start': () => { eu = [eu[0] + HOUR, eu[1]]; }, 'EU end': () => { eu = [eu[0], eu[1] + HOUR]; } };
  for (const [name, move] of Object.entries(one)) {
    draws = 0;
    move();
    load(na, eu);
    assert.equal(draws, 1, name);
  }
  draws = 0;
  p.set('bannerMayDraw', false);
  load([-DAY, 6 * DAY], eu);
  assert.equal(draws, 0, 'not before the bar may draw');
});

// ---- When the teams notice asks (getRelinkState, updateTeamsNotice) --------------------------------------------------
// In the rebuild window: the page's one-minute tick calls updateTeamsNotice(true) through updateRelinkBanner.
// `own` is /api/relink, `sheet` the spreadsheet's cell; each answers `cell` or fails, and counts its reads.
function noticePage({ hidden = false } = {}) {
  const p = relinkPage();
  const windowId = Math.floor((NOW + 2 * DAY) / 1000);
  p.set('assignNA', NOW + 2 * DAY);
  p.shown.hidden = hidden;
  const source = () => {
    const s = { reads: 0, down: false, cell: { window: windowId, published: 0 }, minutes: [] };
    s.read = async () => {
      s.reads++;
      s.minutes.push((p.clock.now - NOW) / MIN);
      if (s.down) throw new Error('down');
      return { ...s.cell };
    };
    return s;
  };
  const own = source();
  const sheet = source();
  p.ctx.readOwnRelink = own.read;
  p.ctx.readRelinkSheet = sheet.read;
  const flush = () => new Promise((r) => setImmediate(r));
  const ask = async (rebuilding = true) => { p.run(`updateTeamsNotice(${rebuilding})`); await flush(); await flush(); };
  // `n` one-minute ticks.
  const ticks = async (n, rebuilding = true) => { for (let i = 0; i < n; i++) { p.clock.now += MIN; await ask(rebuilding); } };
  const up = () => p.notice.dataset.window === String(windowId);
  return { p, windowId, own, sheet, ask, ticks, up };
}
const gaps = (minutes) => minutes.slice(1).map((m, i) => m - minutes[i]);

test('getRelinkState: an answer holds for RELINK_OWN_TTL_MS, so a shown tab asks on every second tick', async () => {
  const n = noticePage();
  await n.ask();
  assert.equal(n.own.reads, 1, 'asked on opening');
  n.p.clock.now = NOW + n.p.run('RELINK_OWN_TTL_MS') - 1;
  await n.ask();
  assert.equal(n.own.reads, 1, 'a millisecond short of the TTL: the kept answer');
  n.p.clock.now = NOW + n.p.run('RELINK_OWN_TTL_MS');
  await n.ask();
  assert.equal(n.own.reads, 2, 'at the TTL: asked again');

  // On the one-minute tick, as the page runs it.
  const t = noticePage();
  await t.ask();
  await t.ticks(1);
  assert.equal(t.own.reads, 1, 'tick 1: the kept answer');
  await t.ticks(1);
  assert.equal(t.own.reads, 2, 'tick 2: asks again');
  t.own.cell.published = 5;
  await t.ticks(1);
  assert.deepEqual([t.own.reads, t.up()], [2, false], 'tick 3: the kept answer, no notice');
  await t.ticks(1);
  assert.deepEqual([t.own.reads, t.up()], [3, true], 'tick 4: the new cell, and the notice');
  assert.equal(t.sheet.reads + n.sheet.reads, 0, 'the sheet is never read while /api/relink answers');
});

test('getRelinkState: two asks while one read is out share it', async () => {
  const n = noticePage();
  let answer;
  n.p.ctx.readOwnRelink = () => { n.own.reads++; return new Promise((r) => { answer = r; }); };
  const a = n.p.run('getRelinkState()');
  const b = n.p.run('getRelinkState()');
  assert.equal(n.own.reads, 1);
  answer({ window: n.windowId, published: 3 });
  assert.deepEqual(JSON.parse(JSON.stringify([await a, await b])), [{ window: n.windowId, published: 3 }, { window: n.windowId, published: 3 }]);
});

test('getRelinkState: /api/relink down, the sheet stands in and is read at most once in RELINK_SHEET_TTL_MS; up again, the notice within two ticks', async () => {
  const n = noticePage();
  n.own.cell.published = 5;
  n.own.down = true;
  await n.ask();
  await n.ticks(5);
  assert.ok(n.own.reads >= 3, `/api/relink asked again while down (${n.own.reads})`);
  assert.equal(n.sheet.reads, 1, 'the sheet read once');
  assert.equal(n.up(), false, 'the sheet says nothing published');
  await n.ticks(5);
  assert.equal(n.sheet.reads, 2, 'and again once its read is RELINK_SHEET_TTL_MS old');
  n.own.down = false;
  await n.ticks(2);
  assert.equal(n.up(), true, 'two ticks after /api/relink answers');
});

test('readOwnRelink and readRelinkSheet take the same numbers: up to twelve digits', async () => {
  const p = relinkPage();
  const read = async (n) => {
    p.ctx.fetchOwnApi = async () => ({ window: n, published: n });
    p.ctx.fetchWithTimeout = async (url, init, ms, body) => body({ ok: true, text: async () => `"${n}:${n}"\n` });
    const took = (name) => p.run(`${name}()`).then((s) => s.window === n && s.published === n, () => false);
    return [await took('readOwnRelink'), await took('readRelinkSheet')];
  };
  assert.deepEqual(await read(1e12 - 1), [true, true]);
  assert.deepEqual(await read(1e12), [false, false]);
});

test('getRelinkState: both down, nothing is asked for RELINK_SHEET_RETRY_MS after the failure, the sheet once per failed ask', async () => {
  const n = noticePage();
  n.own.down = true;
  n.sheet.down = true;
  await n.ask();
  assert.deepEqual([n.own.reads, n.sheet.reads], [1, 1]);
  n.p.clock.now = NOW + n.p.run('RELINK_SHEET_RETRY_MS') - 1;
  await n.ask();
  assert.equal(n.own.reads, 1, 'inside the wait');
  n.p.clock.now = NOW + n.p.run('RELINK_SHEET_RETRY_MS');
  await n.ask();
  assert.deepEqual([n.own.reads, n.sheet.reads], [2, 2], 'the wait over: one more of each');
  n.sheet.down = false;
  n.sheet.cell.published = 5;
  n.p.clock.now += n.p.run('RELINK_SHEET_RETRY_MS');
  await n.ask();
  assert.equal(n.up(), true, 'the sheet answering raises the notice');
});

test('updateTeamsNotice: a hidden tab asks at most once in RELINK_HIDDEN_ASK_MS, answered or failing', async () => {
  const answered = noticePage({ hidden: true });
  await answered.ask();
  await answered.ticks(40);
  assert.ok(answered.own.minutes.length >= 4, `asks at minutes ${answered.own.minutes}: the hidden tab still asks`);
  assert.ok(gaps(answered.own.minutes).every((g) => g >= 10), `asks at minutes ${answered.own.minutes}: never two inside ten minutes`);
  assert.equal(answered.up(), false);

  const failing = noticePage({ hidden: true });
  failing.own.down = true;
  failing.sheet.down = true;
  await failing.ask();
  await failing.ticks(40);
  assert.ok(failing.own.minutes.length >= 4, `asks at minutes ${failing.own.minutes}: the hidden tab still asks`);
  assert.ok(gaps(failing.own.minutes).every((g) => g >= 10), `asks at minutes ${failing.own.minutes}: never two inside ten minutes`);
  assert.equal(failing.sheet.reads, failing.own.reads, 'the sheet asked after each failed ask, no more');
  assert.equal(failing.up(), false);

  // A failure since the last answer counts too: the newer of the two spaces the next ask.
  const mixed = noticePage({ hidden: true });
  mixed.p.set('relinkState', { window: mixed.windowId, published: 0 });
  mixed.p.set('relinkStateAt', NOW - 20 * MIN);
  mixed.p.set('relinkStateFailedAt', NOW - 5 * MIN);
  await mixed.ask();
  assert.equal(mixed.own.reads, 0, 'failed 5 minutes ago, answered 20: not yet');
  mixed.p.set('relinkStateAt', NOW - 5 * MIN);
  mixed.p.set('relinkStateFailedAt', NOW - 20 * MIN);
  await mixed.ask();
  assert.equal(mixed.own.reads, 0, 'answered 5 minutes ago, failed 20: not yet');
});

test('updateTeamsNotice: a notice up, or the window shut, asks nothing', async () => {
  const n = noticePage({ hidden: true });
  n.own.cell.published = 5;
  await n.ask();
  assert.equal(n.up(), true, 'up in the hidden tab');
  const reads = n.own.reads;
  await n.ticks(12);
  assert.equal(n.own.reads, reads, 'the notice up: no asks');

  const outside = noticePage({ hidden: true });
  await outside.ticks(30, false);
  assert.equal(outside.own.reads, 0, 'thirty minutes hidden outside the window');
  const shown = noticePage();
  await shown.ticks(5, false);
  assert.equal(shown.own.reads, 0, 'shown, outside the window');
  const noTimer = noticePage();
  noTimer.p.set('assignNA', null);
  await noTimer.ticks(5);
  assert.equal(noTimer.own.reads, 0, 'no NA assignment: no window to ask about');
});

test('updateTeamsNotice: the notice goes up only for this window\'s count, published, not dismissed, and comes down with the window', async () => {
  const other = noticePage();
  other.own.cell = { window: other.windowId - 30 * 24 * 3600, published: 7 };
  await other.ask();
  assert.equal(other.up(), false, 'another window\'s count');
  const none = noticePage();
  await none.ask();
  assert.equal(none.up(), false, 'nothing published yet');

  const dismissed = noticePage();
  dismissed.own.cell.published = 7;
  dismissed.p.ctx.localStorage.setItem('wvw-relink-checker:teams-notice', String(dismissed.windowId));
  await dismissed.ask();
  assert.deepEqual([dismissed.up(), dismissed.own.reads], [false, 0], 'dismissed for this window: not even asked');

  // Decided again on arrival: the window may move or the strip be dismissed while the read is out.
  const late = noticePage();
  late.own.cell.published = 7;
  let answer;
  late.p.ctx.readOwnRelink = () => new Promise((r) => { answer = r; });
  late.p.run('updateTeamsNotice(true)');
  late.p.ctx.localStorage.setItem('wvw-relink-checker:teams-notice', String(late.windowId));
  answer({ ...late.own.cell });
  await new Promise((r) => setImmediate(r));
  assert.equal(late.up(), false, 'dismissed while the read was out');

  const shown = noticePage();
  shown.own.cell.published = 3;
  await shown.ask();
  assert.equal(shown.up(), true);
  assert.match(shown.p.notice.textContent, /^The new teams are out\. Type your guild and hit Check/);
  await shown.ask(false);
  assert.deepEqual([shown.up(), shown.p.notice.textContent], [false, ''], 'down with the Relink bar');
});

// A fake wire for the two clock endpoints: each answer says how old it is through Expires and Cache-Control.
function timersWire(page, { ageMs, headers = true, freshFails = false }) {
  const urls = [];
  page.ctx.AbortController = AbortController;
  page.ctx.fetch = async (url) => {
    urls.push(url);
    const fresh = url.includes('fresh=');
    if (fresh && freshFails) throw new TypeError('offline');
    const h = {};
    if (headers) {
      h['Cache-Control'] = 'private,max-age=3600';
      h.Expires = new Date(page.clock.now - (fresh ? 0 : ageMs) + 3600 * 1000).toUTCString();
    }
    const day = fresh ? '2026-12-02T00:00:00Z' : '2026-11-01T00:00:00Z';
    const body = [{ na: day, eu: day }];
    return { ok: true, status: 200, headers: { get: (k) => h[k] ?? null }, json: async () => body };
  };
  return urls;
}

test('fetchTimers: a clock answer older than a minute is read again with ?fresh=, and the second read stands (js/relink.js)', async () => {
  const page = fresh();
  const urls = timersWire(page, { ageMs: 10 * MIN });
  await page.run('fetchTimers()');
  assert.equal(urls.length, 4);
  assert.equal(urls.filter((u) => /\?fresh=\d+$/.test(u)).length, 2);
  assert.ok(urls.some((u) => u.endsWith('/timers/lockout')) && urls.some((u) => u.includes('/timers/lockout?fresh=')));
  assert.ok(urls.some((u) => u.endsWith('/timers/teamAssignment')) && urls.some((u) => u.includes('/timers/teamAssignment?fresh=')));
  assert.equal(page.run('lockoutTime'), Date.UTC(2026, 11, 2));
  assert.equal(page.run('assignNA'), Date.UTC(2026, 11, 2));
});

test('fetchTimers: when the second read fails, the first answer stands (js/relink.js)', async () => {
  const page = fresh();
  timersWire(page, { ageMs: 10 * MIN, freshFails: true });
  await page.run('fetchTimers()');
  assert.equal(page.run('lockoutTime'), Date.UTC(2026, 10, 1));
  assert.equal(page.run('assignNA'), Date.UTC(2026, 10, 1));
});

test('fetchTimers: a clock answer made just now, or without Expires and max-age, is read once (js/relink.js)', async () => {
  for (const opts of [{ ageMs: 1000 }, { ageMs: 0, headers: false }]) {
    const page = fresh();
    const urls = timersWire(page, opts);
    await page.run('fetchTimers()');
    assert.equal(urls.length, 2);
    assert.ok(!urls.some((u) => u.includes('fresh=')));
    assert.equal(page.run('lockoutTime'), Date.UTC(2026, 10, 1));
  }
});

test('fetchTimers: both clocks are asked before either answers, and one failing keeps the other (js/relink.js)', async () => {
  const page = fresh();
  const asked = [];
  let releaseFirst;
  const held = new Promise((r) => { releaseFirst = r; });
  page.ctx.AbortController = AbortController;
  page.ctx.fetch = async (url) => {
    asked.push(url);
    if (url.endsWith('/timers/lockout')) { await held; throw new TypeError('offline'); }
    const body = [{ na: '2026-12-02T00:00:00Z', eu: '2026-12-02T00:00:00Z' }];
    return { ok: true, status: 200, headers: { get: () => null }, json: async () => body };
  };
  const done = page.run('fetchTimers()');
  await new Promise((r) => setImmediate(r));
  assert.ok(asked.some((u) => u.endsWith('/timers/teamAssignment')), 'teamAssignment asked while lockout is still held');
  releaseFirst();
  await done;
  assert.equal(page.run('lockoutTime'), null);
  assert.equal(page.run('assignNA'), Date.UTC(2026, 11, 2));
});

test('fetchTimers: at a reset, an assignment timer that failed is asked again each minute, and its answer loads a board drawn without it (js/relink.js)', async () => {
  for (const region of ['NA', 'EU']) {
    const p = fresh();
    const turn = p.call('lastResetOf', region, p.clock.now) + p.run('RELINK_WEEK_MS');
    p.clock.now = turn + 5 * MIN;
    // A tier of the region already on the new week: the copy's others are held all the same.
    p.set(`reset${region}`, turn + p.run('RELINK_WEEK_MS'));
    const later = new Date(p.clock.now + 60 * DAY).toISOString();
    let up = false, timers = [], loads = 0, id = 0;
    p.set('setTimeout', (fn, ms) => { timers.push([fn, ms, ++id]); return id; });
    p.set('clearTimeout', (gone) => { timers = timers.filter((t) => t[2] !== gone); });
    p.set('readTimer', async (url) => { if (!up && url.endsWith('teamAssignment')) throw new Error('502'); return { na: later, eu: later }; });
    p.set('loadStandings', async () => { loads++; });
    const due = () => timers.map(([fn, ms]) => [fn.name, ms]);
    const read = async (answers) => { up = answers; await p.run('fetchTimers()'); };
    const fire = () => timers.shift()[0]();

    p.run('relinkState = { window: 0, published: 0 }');   // in hand: not asked
    p.run('standingsFailed = [{}]');
    for (let i = 0; i < 2; i++) {
      await read(false);
      assert.deepEqual(due(), [['fetchTimers', MIN]], 'one more try, a minute on');
    }
    assert.equal(loads, 0, 'nothing learnt, nothing loaded');
    up = true;
    await fire();
    assert.deepEqual([due(), loads], [[], 1], 'the answer ends the tries and loads the board');
    await read(true);
    assert.equal(loads, 1, 'a timer already known loads nothing');

    const forget = () => p.run('assignNA = assignEU = null');
    p.run('standingsFailed = []');
    forget();
    await read(true);
    assert.equal(loads, 1, 'a whole board needs no load');
    p.run(`shortSince.set('${region}', ${turn})`);
    forget();
    await read(true);
    assert.equal(loads, 2, 'a region the game gave in part');

    for (const busy of ['standingsInFlight = true', 'activeTrigger = {}']) {
      const was = loads;
      p.run(busy);
      forget();
      await read(true);
      assert.deepEqual([due(), loads], [[['loadForAssign', 5000]], was], `held by ${busy}`);
      p.run('standingsInFlight = false; activeTrigger = null');
      fire();
      assert.deepEqual([due(), loads], [[], was + 1], `and loaded after ${busy}`);
    }

    forget();
    p.clock.now = turn + 16 * MIN;
    await read(false);
    assert.deepEqual(due(), [], 'past the window the ten-minute read is enough');

    // The weeks the copy holds back wait for the clock no longer than the window: its last failed try lets them in.
    p.run(`shortSince.clear(); assignRetry = 0; __offers = 0; offerLatest = () => { __offers++; }; boardFromHand = () => {}`);
    p.clock.now = turn + 14.5 * MIN;
    await read(false);
    up = false;
    p.clock.now = turn + 15.5 * MIN;
    await fire();
    assert.deepEqual([p.run('__offers'), due()], [1, []], 'the try due past the window');
    await read(false);
    assert.equal(p.run('__offers'), 1, 'once');
  }
});

test('fetchTimers: after an NA reset a date four weeks off or more is the next relink or a plain week, and /api/relink, asked once, tells (js/relink.js)', async () => {
  const WEEK = 7 * DAY;
  const page = ({ after, next, held = null }) => {
    const p = fresh();
    const turn = p.call('lastResetOf', 'NA', p.clock.now) + WEEK;
    p.clock.now = turn + after;
    p.run(`assignNA = ${held === null ? null : turn + held}; assignEU = null`);
    p.set('readTimer', async () => ({ na: new Date(turn + next).toISOString(), eu: null }));
    let asked = 0;
    p.set('readOwnRelink', async () => { asked++; return { window: turn / 1000, published: 1 }; });
    const read = async () => { await p.run('fetchTimers()'); return [asked, p.call('relinkReset', 'NA', turn)]; };
    return { p, turn, read };
  };
  const opened = page({ after: MIN, next: 4 * WEEK });
  assert.deepEqual(await opened.read(), [1, true], 'opened a minute after the relink, the clock already on the next one');
  opened.p.clock.now += 10 * MIN;
  assert.deepEqual(await opened.read(), [1, true], 'the window in hand is not asked again');
  assert.deepEqual(await page({ after: MIN, next: 3 * WEEK }).read(), [0, false], 'three weeks off: a plain reset');
  assert.deepEqual(await page({ after: 3 * HOUR, next: 4 * WEEK }).read(), [0, false], 'hours after the reset');

  assert.deepEqual(await page({ after: MIN, next: 5 * WEEK, held: 0 }).read(), [0, true], 'a page open since before keeps the date it held');

  const slow = page({ after: MIN, next: 4 * WEEK });
  slow.p.set('readOwnRelink', () => new Promise(() => {}));
  const waits = [];
  slow.p.set('setTimeout', (fn, ms) => { waits.push(ms); fn(); });
  assert.equal((await slow.read())[1], false, 'no answer in time: a plain week');
  assert.deepEqual(waits, [slow.p.run('LATEST_WAIT_MS')]);
});

test('timerAnswerAgeMs: now minus (Expires minus max-age); null without either (js/relink.js)', () => {
  const page = fresh();
  const h = (o) => ({ get: (k) => o[k] ?? null });
  const exp = new Date(Date.UTC(2026, 11, 1, 13)).toUTCString();
  const now = Date.UTC(2026, 11, 1, 12, 10);
  const age = (o) => { page.ctx.__h = h(o); page.ctx.__n = now; return page.run('timerAnswerAgeMs(__h, __n)'); };
  assert.equal(age({ Expires: exp, 'Cache-Control': 'private,max-age=3600' }), 10 * MIN);
  assert.equal(age({ 'Cache-Control': 'private,max-age=3600' }), null);
  assert.equal(age({ Expires: exp, 'Cache-Control': 'no-store' }), null);
  assert.equal(age({ Expires: 'junk', 'Cache-Control': 'max-age=3600' }), null);
});

// ---- The reset on the visitor's own clock: the Next Reset block's sentence and the reset times block ------------------
// The zone is the visitor's (`TZ`); the clock face is pinned to en-US, whatever the machine's language.
function inZone(zone, run) {
  const was = process.env.TZ;
  process.env.TZ = zone;
  try { run(); } finally { if (was === undefined) delete process.env.TZ; else process.env.TZ = was; }
}
const spaced = (text) => text.replace(/[^\S\n]/g, ' ');
const englishClock = (p) => p.run(`Intl.DateTimeFormat = class extends Intl.DateTimeFormat { constructor(l, o) { super('en-US', o); } }`);

// The block's two rows in the order the page has them, its two spans and its relink line.
function timesBlock(now, railFirst) {
  const rows = [];
  const row = (name) => ({ name,
    get nextElementSibling() { return rows[rows.indexOf(this) + 1] || null; },
    before(other) { rows.splice(rows.indexOf(other), 1); rows.splice(rows.indexOf(this), 0, other); },
  });
  rows.push(row('NA'), row('EU'));
  const writes = [];
  const text = (id) => {
    let t = '';
    return { hidden: false, get textContent() { return t; }, set textContent(v) { writes.push(id); t = v; } };
  };
  const extra = { resetRowNA: rows[0], resetRowEU: rows[1],
    resetYoursNA: text('resetYoursNA'), resetYoursEU: text('resetYoursEU'), nextRelink: text('nextRelink') };
  extra.nextRelink.hidden = true;
  const p = relinkPage(now, { extra, railFirst });
  englishClock(p);
  const read = () => ({ order: rows.map((r) => r.name), na: spaced(extra.resetYoursNA.textContent), eu: spaced(extra.resetYoursEU.textContent),
    relink: extra.nextRelink.hidden ? null : extra.nextRelink.textContent });
  return { p, read, writes };
}

const firstTip = (p) => spaced(p.banner.querySelectorAll('.relink-stat')[0].title).split('\n');

test('the Next Reset sentence opens with each region\'s reset on the visitor\'s clock, the column on the left first (js/relink.js)', () => {
  inZone('America/Sao_Paulo', () => {
    for (const [railFirst, lines] of [['na', ['NA: Fri 11:00 PM', 'EU: Fri 03:00 PM (your time)']],
      ['eu', ['EU: Fri 03:00 PM', 'NA: Fri 11:00 PM (your time)']]]) {
      const p = relinkPage(NOW, { railFirst });
      englishClock(p);
      for (const [k, v] of Object.entries(figures({ ...far, na: week, eu: week }))) p.set(k, v);
      p.run('updateRelinkBanner()');
      const tip = firstTip(p);
      assert.deepEqual(tip.slice(0, 2), lines, railFirst);
      assert.equal(tip[2], '', 'a blank line between the hours and the sentence');
      assert.match(tip[3], /^When the current matchups end/, 'the explanation follows');
    }
  });
});

test('a reset past a clock change is told in the zone of its own instant; at the reset\'s minute, the next one (js/relink.js)', () => {
  // EU's reset of Oct 30, 2026; New York leaves daylight time on Nov 1.
  const reset = Date.UTC(2026, 9, 30, 18);
  inZone('America/New_York', () => {
    const tipAt = (now) => {
      const p = relinkPage(now);
      englishClock(p);
      for (const [k, v] of Object.entries(figures({ ...far, na: week, eu: week }))) p.set(k, v);
      p.run('updateRelinkBanner()');
      return firstTip(p).slice(0, 2);
    };
    assert.deepEqual(tipAt(reset - MIN), ['NA: Fri 10:00 PM', 'EU: Fri 02:00 PM (your time)'], 'both before the change');
    assert.deepEqual(tipAt(reset), ['NA: Fri 10:00 PM', 'EU: Fri 01:00 PM (your time)'], 'EU at its own minute');
    // Both regions' next resets are past the change, the visitor's clock is not yet.
    assert.deepEqual(tipAt(Date.UTC(2026, 9, 31, 12)), ['NA: Fri 09:00 PM', 'EU: Fri 01:00 PM (your time)']);
  });
});

test('the reset times block: the visitor\'s hours and order, and the next relink only with both dates ahead (js/relink.js)', () => {
  inZone('America/Sao_Paulo', () => {
    const { p, read, writes } = timesBlock(NOW, 'eu');
    // 02:00 UTC on Jan 9 is still Jan 8 in Sao Paulo.
    const assign = { assignNA: Date.UTC(2027, 0, 9, 2), assignEU: Date.UTC(2027, 0, 8, 18) };
    for (const [k, v] of Object.entries(assign)) p.set(k, v);
    p.run('updateRelinkBanner()');
    assert.deepEqual(read(), { order: ['EU', 'NA'], na: 'Fri 11:00 PM your time', eu: 'Fri 03:00 PM your time',
      relink: 'Next relink: EU Jan 8 \u00b7 NA Jan 8' });
    p.run("document.documentElement.dataset.railFirst = 'na'; updateRelinkBanner()");
    assert.deepEqual(read().order, ['NA', 'EU'], 'the columns swapped back');
    assert.equal(read().relink, 'Next relink: NA Jan 8 \u00b7 EU Jan 8');
    writes.length = 0;
    p.run('updateRelinkBanner()');
    assert.deepEqual(writes, [], 'nothing written when nothing changed');
    for (const [k, v] of [['assignNA', null], ['assignEU', NOW]]) {
      p.set(k, v);
      p.run('updateRelinkBanner()');
      assert.equal(read().relink, null, `${k} without a date ahead`);
      p.set(k, assign[k]);
      p.run('updateRelinkBanner()');
    }
  });
});

test('the reset times block is written under a rebuild bar and with no bar at all (js/relink.js)', () => {
  inZone('America/Sao_Paulo', () => {
    const rebuild = { lockout: -DAY, assign: { na: 1 * HOUR, eu: 1 * HOUR }, na: week, eu: week };
    for (const [state, kind] of [[rebuild, 'rebuild'], [{ timersLoaded: false }, 'none']]) {
      const { p, read } = timesBlock(NOW);
      for (const [k, v] of Object.entries(figures(state))) p.set(k, v);
      assert.equal(p.run('decideRelinkBar(Date.now(), { relinkNA, relinkEU, assignNA, assignEU, resetNA, resetEU, lockoutTime, timersLoaded }).kind'), kind);
      p.run('updateRelinkBanner()');
      assert.equal(read().na, 'Fri 11:00 PM your time', kind);
    }
  });
});
