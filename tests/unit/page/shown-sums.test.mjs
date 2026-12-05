// Every division the page shows adds up to the total it shows beside it, in the e2e factory's states, run in Node
// (page/harness.mjs): the Activity and Skirmish popovers of tier 1 (js/stat-popovers.js), the map's score bar and its
// Captures list (js/maps.js), and the Busiest map's takers and the Closest match's gap (js/highlights.js). Each state is
// read when the page opens and at the end of its timeline. Shares are whole percents of the same parts, so they may
// land one off 100.
import test from 'node:test';
import assert from 'node:assert/strict';
import { recordedAt, clone, fresh, stubDom, stubEl, MIN } from './harness.mjs';
import { gw2 } from '../../e2e/support/gw2.mjs';

const FOCUS = '1-1';
const COLORS = ['red', 'blue', 'green'];
const IDS = ['1-1', '1-2', '1-3', '1-4', '2-1', '2-2', '2-3', '2-4', '2-5'];
const num = (s) => Number(String(s).replace(/[^\d.-]/g, ''));
const sum = (list) => list.reduce((a, b) => a + b, 0);

// The factory's states (tests/e2e/support/scenarios.mjs, which imports Playwright), built the same way: twelve minutes of a
// fight before the page opens (`opened`), then each state's own course. `back`: minutes before the end it is read at;
// `shows`: what it must have to add up.
const opened = () => gw2.match(FOCUS).advance(12).pageOpens();
const UNEVEN_KILLS = { Center: [12, 11, 10] };
const STATES = {
  playing: { tl: opened().advance(40).advance(3, { flips: 2 }), shows: { busy: 1, close: 1, skirmish: 1, bars: 1 } },
  frozen: { tl: opened().advance(4).freeze(40).advance(12), shows: { close: 1, skirmish: 1, bars: 1 } },
  twoPools: { tl: opened().latestStatus(503).olderPool(10).advance(30), shows: { close: 1, skirmish: 1, bars: 1 } },
  weekAtZero: { tl: opened().newWeek().advance(6, { kills: UNEVEN_KILLS }), shows: {} },
  weekFirstKill: { tl: opened().newWeek().advance(2, { kills: {}, score: {} }).advance(1, { kills: UNEVEN_KILLS }), back: 1.5, shows: {} },
  skirmishAway: { tl: opened().olderPool(5).advance(100), shows: { close: 1, skirmish: 1, bars: 1 } },
  fightsOnThree: { tl: opened().advance(25, { kills: { GreenHome: 14, Center: 8, RedHome: 6, BlueHome: 4 } }).advance(3, { flips: 2 }),
    shows: { busy: 1, close: 1, skirmish: 1, bars: 1 } },
  manyCaptures: { tl: opened().advance(1, { flips: 0 }).advance(30, { flips: 50, every: 0.5 }), shows: { skirmish: 1, bars: 1, over40: true } },
};

// A page that has kept every match's body at `t` (ms after the recording), its clock there, and a document whose
// elements answer a class selector.
function pageAt(tl, t) {
  const p = fresh();
  const doc = stubDom(p);
  doc.documentElement = { dataset: {} };
  const make = doc.createElement;
  // The stub drops a text set before an append; the page's element keeps it as its first child.
  const find = (n) => {
    const append = n.append;
    return Object.assign(n, {
      querySelector: (sel) => n.querySelectorAll(sel)[0] || null,
      append: (...xs) => { if (n.own !== null) { n.kids.push({ textContent: n.own, kids: [] }); n.own = null; } append(...xs); },
    });
  };
  doc.createElement = (tag) => find(make(tag));
  doc.createElementNS = (ns, tag) => find(make(tag));
  p.clock.now = recordedAt + t;
  for (const id of IDS) p.call('keepNewestMatch', tl.body(id, t));
  return p;
}

const textOf = (row, cls) => row.querySelectorAll(cls)[0]?.textContent ?? '';
// A class written in className or added through classList (the stub keeps the two apart).
const has = (n, c) => n.classList.contains(c) || n.className.split(' ').includes(c);
// A popover's bar rows and figures, as the visitor reads them.
function popoverOf(p, fn, color) {
  const pop = stubEl('div');
  p.call(fn, pop, 'Server', p.call('newestBodyOf', p.run(`newestMatches.get('${FOCUS}').match`)), color);
  const rows = pop.querySelectorAll('.pop-bar-row').map((r) => ({
    label: textOf(r, '.pop-bar-label'), value: textOf(r, '.pop-bar-value'), pct: textOf(r, '.pop-bar-pct'),
    total: has(r, 'pop-bar-total'), mine: has(r, 'is-mine'),
  }));
  const figures = Object.fromEntries(pop.querySelectorAll('.pop-figure').map((f) => [textOf(f, '.pop-figure-label').toLowerCase(), textOf(f, '.pop-figure-value')]));
  return { rows, figures };
}

// Each share is its value over the total shown, rounded; they then add up to 100 give or take a rounding.
function sharesOf(parts, total, what) {
  for (const r of parts) {
    assert.match(r.pct, /^\d+%$/, `${what}: ${r.label}'s share is a whole percent`);
    assert.equal(num(r.pct), Math.round((num(r.value) / (num(total.value) || 1)) * 100), `${what}: ${r.label}'s share is ${r.value} of ${total.value}`);
  }
  if (num(total.value)) assert.ok(Math.abs(sum(parts.map((r) => num(r.pct))) - 100) <= 1, `${what}: the shares add up to 100, give or take a rounding`);
}

function activitySums(p, at) {
  for (const c of COLORS) {
    const { rows, figures } = popoverOf(p, 'renderActivityInfoPopoverContent', c);
    const what = `${at}, Activity of ${c}`;
    const parts = rows.filter((r) => !r.total);
    const total = rows.find((r) => r.total);
    assert.ok(figures.kills !== undefined && total, `${what}: a popover with kills and a tier total`);
    assert.equal(num(figures.kills) + num(figures.deaths), num(figures.activity), `${what}: Kills + Deaths = Activity`);
    assert.equal(sum(parts.map((r) => num(r.value))), num(total.value), `${what}: the sides add up to the Tier total`);
    assert.equal(parts.find((r) => r.mine)?.value, figures.activity, `${what}: the side's own row is its Activity`);
    sharesOf(parts, total, what);
  }
  return 1;
}

function skirmishSums(p, at) {
  let seen = 0;
  for (const c of COLORS) {
    const { rows } = popoverOf(p, 'renderSkirmishTrendPopoverContent', c);
    const total = rows.find((r) => r.total);
    if (!total) continue;
    const what = `${at}, Skirmish of ${c}`;
    const parts = rows.filter((r) => !r.total);
    assert.equal(parts.length, 4, `${what}: one row for each map`);
    assert.equal(sum(parts.map((r) => num(r.value))), num(total.value), `${what}: the maps add up to the Total`);
    sharesOf(parts, total, what);
    seen++;
  }
  return seen;
}

// Every map of tier 1: the score bar's segments share the whole width.
function scoreBars(p, at) {
  let seen = 0;
  const m = p.run(`newestMatches.get('${FOCUS}').match`);
  for (const map of m.maps) {
    const bar = p.call('buildScoreBar', map, true);
    if (!bar) continue;
    const parts = bar.kids.map((s) => num(s.style.width));
    assert.ok(Math.abs(sum(parts) - 100) < 1e-6, `${at}, score bar of ${map.type}: the segments add up to the whole bar`);
    seen++;
  }
  return seen;
}

// The Captures list: what is listed and what is said to be left out are what the tab counts.
function captureCount(p, at) {
  const items = p.call('recentCaptures', p.run(`newestMatches.get('${FOCUS}').match`));
  const box = stubEl('div');
  p.call('paintCapturesNow', { box, match: p.run(`newestMatches.get('${FOCUS}').match`), over: false, goTo() {}, spot() {} }, items);
  const listed = box.querySelectorAll('.wvw-cap').length;
  const more = box.querySelectorAll('.wvw-caps-more')[0];
  const older = more ? num(/^(\d+) older/.exec(more.textContent)[1]) : 0;
  assert.equal(listed + older, items.length, `${at}, Captures: ${listed} listed + ${older} not listed = the ${items.length} the tab says`);
  return { total: items.length, older };
}

function busiestSums(p, region) {
  const f = p.call('hlFlips')[0];
  if (!f) return 0;
  const tile = p.call('hlBusyTile', f);
  const takers = tile.querySelectorAll('.hl-taker-n').map((x) => x.textContent);
  if (!takers.length) return 0;
  const n = num(textOf(tile, '.hl-num'));
  assert.equal(sum(takers.map(num)), n, `${region} Busiest map: the three takers add up to the big number`);
  const said = tile.getAttribute('aria-label');
  const parts = [...said.matchAll(/(?:by |, )([^,]+?) (\d+)(?=, |\. Open)/g)].map((m) => Number(m[2]));
  assert.equal(sum(parts), n, `${region} Busiest map: the label's parts add up to the number it says`);
  assert.equal(Number(/: (\d+) objectives? taken/.exec(said)[1]), n, `${region} Busiest map: label and tile say the same number`);
  return 1;
}

function closestGap(p, region) {
  const c = p.call('hlClosest');
  if (!c) return 0;
  const tile = p.call('hlClosestTile', c);
  const rows = tile.querySelectorAll('.hl-vp').map((x) => x.textContent);
  if (rows.length !== 2) return 0;
  const [a, b] = rows.map((r) => num(r.replace(/VP/, '')));
  const gap = num(textOf(tile, '.hl-num'));
  assert.equal(gap, Math.abs(a - b), `${region} Closest match: the big number is the difference of the two VP shown`);
  const said = tile.getAttribute('aria-label');
  assert.deepEqual([...said.matchAll(/, ([\d,]+) VP;/g)].map((m) => num(m[1])), [a, b], `${region} Closest match: the label names the same VP, in the same order`);
  assert.equal(num(/; ([\d,]+) apart this week/.exec(said)[1]), gap, `${region} Closest match: the label's gap is the tile's`);
  return 1;
}

for (const [name, { tl, back = 0, shows }] of Object.entries(STATES)) {
  test(`every division shown adds up to its total, ${name}`, () => {
    for (const [at, t] of [['opening', tl.opensAt], ['end', tl.end - back * MIN]]) {
      const p = pageAt(tl, t);
      const found = { busy: 0, close: 0 };
      for (const region of ['NA', 'EU']) {
        p.set('hlPick', region);
        found.busy += busiestSums(p, `${at}, ${region}`);
        found.close += closestGap(p, `${at}, ${region}`);
      }
      p.set('hlPick', null);
      assert.equal(activitySums(p, at), 1);
      const skirmish = skirmishSums(p, at);
      if (shows.busy) assert.ok(found.busy > 0, `${at}: a Busiest map with its takers`);
      if (shows.close) assert.ok(found.close > 0, `${at}: a Closest match with its two VP`);
      if (shows.skirmish) assert.ok(skirmish > 0, `${at}: a Skirmish popover with its maps`);
      if (at === 'end') {
        const bars = scoreBars(p, at);
        const caps = captureCount(p, at);
        if (shows.bars) assert.ok(bars > 0, 'a score bar on a map');
        if (shows.over40) assert.ok(caps.older > 0, 'captures past the 40 the tab lists');
      }
    }
  });
}

// No fight yet in the tier: every share is 0%, never a division by nothing; and a map share past a half rounds up.
test('the shares of a tier with nothing to share, and a share rounded to the nearest (js/stat-popovers.js)', () => {
  const p = pageAt(STATES.playing.tl, STATES.playing.tl.opensAt);
  const m = clone(p.run(`newestMatches.get('${FOCUS}').match`));
  m.kills = { red: 0, blue: 0, green: 0 };
  m.deaths = { red: 0, blue: 0, green: 0 };
  const pop = stubEl('div');
  p.call('renderActivityInfoPopoverContent', pop, 'Server', m, 'red');
  assert.deepEqual(pop.querySelectorAll('.pop-bar-pct').map((x) => x.textContent), ['Share', '0%', '0%', '0%', ''], 'the heading, the three sides, the tier total');
  const last = m.skirmishes[m.skirmishes.length - 1];
  last.map_scores = [['Center', 1], ['GreenHome', 1], ['BlueHome', 1], ['RedHome', 0]].map(([type, red]) => ({ type, scores: { red, blue: 0, green: 0 } }));
  const sk = stubEl('div');
  p.call('renderSkirmishTrendPopoverContent', sk, 'Server', m, 'red');
  assert.deepEqual(sk.querySelectorAll('.pop-bar-pct').map((x) => x.textContent).slice(1, 5), ['33%', '33%', '33%', '0%'], 'a third each, 33.3 rounded');
  last.map_scores = [['Center', 2], ['GreenHome', 1], ['BlueHome', 0], ['RedHome', 0]].map(([type, red]) => ({ type, scores: { red, blue: 0, green: 0 } }));
  const sk2 = stubEl('div');
  p.call('renderSkirmishTrendPopoverContent', sk2, 'Server', m, 'red');
  assert.deepEqual(sk2.querySelectorAll('.pop-bar-pct').map((x) => x.textContent).slice(1, 5), ['67%', '33%', '0%', '0%'], 'two thirds, 66.7 rounded up');
});
