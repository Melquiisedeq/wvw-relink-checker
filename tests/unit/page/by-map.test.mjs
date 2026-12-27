// The rules of the skirmish popover's "By map" side (js/by-map.js).
import test from 'node:test';
import assert from 'node:assert/strict';
import { matches, clone, fresh, stubDom, stubEl } from './harness.mjs';

const H = 3600000;
const p = fresh();
const now = p.clock.now;
const recorded = matches.find((m) => m.id === '1-1');
const EVEN = [10, 20, 30];

// A block of the game: red, blue and green on each map, EBG's as given and the others' EVEN; null: no map_scores.
const block = (ebg = EVEN) => {
  const scores = ([red, blue, green]) => ({ red, blue, green });
  const maps = ['RedHome', 'Center', 'BlueHome', 'GreenHome'];
  return { scores: scores(EVEN), ...(ebg && { map_scores: maps.map((type) => ({ type, scores: scores(type === 'Center' ? ebg : EVEN) })) }) };
};
// A match `hours` into its week with these blocks given.
const matchOf = (blocks, hours) => ({
  ...clone(recorded), skirmishes: blocks,
  start_time: new Date(now - hours * H).toISOString(), end_time: new Date(now + (168 - hours) * H).toISOString(),
});
const many = (n, ebg) => Array.from({ length: n }, () => block(ebg));
const plain = (x) => JSON.parse(JSON.stringify(x));
const EBG = 0;

test('byMapLeads: the strong colour is the top score\'s, a tie\'s both, and nobody\'s at 0 to 0 or without scores', () => {
  const leads = (v) => plain(p.call('byMapLeads', v));
  assert.deepEqual(leads([5, 9, 7]), [false, true, false]);
  assert.deepEqual(leads([9, 9, 7]), [true, true, false]);
  assert.deepEqual(leads([0, 0, 0]), [false, false, false]);
  assert.deepEqual(leads(null), [false, false, false]);
});

test('byMapWeek: the four maps share one scale, and a block without map_scores is unknown, not 0', () => {
  const week = p.call('byMapWeek', matchOf([block([5200, 100, 0]), block(null), block([1, 2, 3])], 6));
  assert.equal(week.top, 6000, 'the highest of any map');
  assert.equal(week.span, 12, 'a first day fills the width');
  assert.deepEqual(plain(week.points[EBG]), [[5200, 100, 0], null, [1, 2, 3]]);
  const bars = (side) => plain(p.call('byMapBars', week, EBG, side));
  assert.deepEqual(bars(0), { bright: 'M0 100v-86.7h1v86.7z', behind: 'M2 100v-0h1v0z', live: '' }, 'red');
  assert.match(bars(2).bright, /^M2 /, 'green: nothing for its 0, nothing for the unknown block');
  // Another map is drawn against the same 6,000.
  assert.match(p.call('byMapBars', week, 1, 2).bright, /^M0 100v-0\.5h1/);
  assert.equal(p.call('byMapWeek', matchOf(many(13), 26)).span, 24, 'two days');
});

test('byMapWeek: the block being played is apart from the finished, given or not', () => {
  const playing = p.call('byMapWeek', matchOf(many(3), 5));
  assert.deepEqual([playing.finished, playing.last], [2, 3]);
  const bars = p.call('byMapBars', playing, EBG, 2);
  assert.match(bars.live, /^M2 /);
  assert.equal(bars.bright.match(/M/g).length, 2);
  assert.equal(p.call('byMapWhen', playing, 3), 'Block 3 playing · 60 of 120 min');
  assert.match(p.call('byMapWhen', playing, 2), /^Block 2 · \w{3} .+[AP]M$/);
  const behind = p.call('byMapWeek', matchOf(many(3), 7));
  assert.deepEqual([behind.finished, behind.last], [3, 4]);
  assert.equal(p.call('byMapWhen', behind, 4), 'Block 4 · Not published by ArenaNet yet');
});

test('byMapWhen: points well behind the clock are told by their own minute, as on Total', () => {
  const page = fresh();
  const rose = now - 50 * 60000;
  page.clock.now = rose;
  const match = matchOf(many(3), 5.5);
  page.call('keepNewestMatch', match);
  const said = (late) => { page.clock.now = rose + late * 60000; return page.call('byMapWhen', page.call('byMapWeek', match), 3); };
  assert.equal(said(6), 'Block 3 playing · 46 of 120 min', 'within the margin');
  assert.equal(said(50), 'Block 3 playing · Points by minute 40');
});

test('the days under the maps: a line at each of dayMarks\' midnights, and a name only where one fits', () => {
  stubDom(p);
  const panel = stubEl('div');
  // 12 blocks of 2 hours from 23:00 local: an hour of the first day, and 23 of the next.
  const start = new Date(now).setHours(-1, 0, 0, 0);
  p.call('buildByMap', panel, { ...matchOf(many(6), 1), start_time: new Date(start).toISOString() }, 'red');
  const lines = panel.querySelector('.bymap-plot').querySelectorAll('.bymap-day');
  assert.deepEqual(lines.map((l) => l.style.left), [`${0.5 / 12 * 100}%`]);
  const names = panel.querySelector('.bymap-days').kids;
  const next = new Date(start + H).toLocaleDateString('en-US', { weekday: 'short' });
  assert.deepEqual(names.map((n) => [n.textContent, n.style.left]), [[next, `${0.5 / 12 * 100}%`]]);
});

// The window's panel over a match, and what it says: the chosen block, the boxes' figures, the strong ones, the hint.
const panelOf = (match) => {
  stubDom(p);
  const panel = stubEl('div');
  const next = p.call('buildByMap', panel, match, 'red');
  const range = () => panel.querySelector('.bymap-range');
  return {
    next, range, text: () => panel.textContent,
    when: () => panel.querySelector('.bymap-when-text').textContent.split(' · ')[0],
    ebg: () => panel.querySelector('.bymap-box').querySelectorAll('.bymap-val').map((v) => v.textContent),
    strong: () => panel.querySelector('.bymap-box').querySelectorAll('.is-lead').length,
    choose(n) { range().value = String(n); range().on.input(); },
  };
};

test('a new body keeps the chosen block, and moves on whoever was on the last finished one', () => {
  const read = panelOf(matchOf(many(3), 6));
  assert.equal(read.when(), 'Block 3', 'opens on the last finished block');
  read.next(matchOf(many(4), 8));
  assert.equal(read.when(), 'Block 4', 'followed');
  read.choose(2);
  read.next(matchOf(many(5), 10));
  assert.equal(read.when(), 'Block 2', 'kept');
  read.choose(5);
  read.next(matchOf(many(6), 12));
  assert.equal(read.when(), 'Block 6', 'back on the last one: follows again');
  read.choose(4);
  read.next(matchOf(many(2), 4));
  assert.equal(read.when(), 'Block 2', 'a week that turned has no block 4');
});

test('a week with no finished block, with one, and with a block the game gives no maps of', () => {
  const read = panelOf(matchOf(many(1), 1));
  assert.equal(read.text(), 'First block of the week is still being played.');
  read.next(matchOf(many(1, [7, 1500, 0]), 2));
  assert.equal(read.when(), 'Block 1', 'its first finished block, in the window already open');
  assert.equal(read.range().hidden, true, 'nothing to drag to');
  // The visitor's side first, then the others in the page's order.
  assert.deepEqual(read.ebg(), ['7', '1,500', '0']);
  assert.equal(read.strong(), 1);
  read.next(matchOf([block(), block(null)], 4));
  assert.deepEqual(read.ebg(), ['—', '—', '—']);
  assert.equal(read.strong(), 0);
  assert.equal(panelOf({ ...matchOf([], 1), skirmishes: undefined }).text(), 'First block of the week is still being played.');
  assert.doesNotMatch(read.text(), /NaN|undefined/);
});

// The skirmish popover open on red's card, over a page of its own whose board drew `match`.
const settled = () => new Promise((done) => setImmediate(done));
function openOn(match) {
  const page = fresh();
  page.clock.now = now;
  const doc = stubDom(page);
  const links = [];
  doc.createElement = (tag) => Object.assign(stubEl(tag), { isConnected: true });
  doc.body.children = [];
  doc.head = { appendChild: (link) => links.push(link) };
  const popover = doc.createElement('div');
  popover.querySelector = (sel) => popover.querySelectorAll(`.${sel.split('.').pop()}`)[0];
  popover.className = 'info-popover info-popover--trend';
  const btn = doc.createElement('button');
  page.set('positionPopover', () => {});
  page.call('keepNewestMatch', match);
  page.call('rebindPopoverMatch', btn, match);
  page.set('activePopover', popover);
  page.set('activeTrigger', btn);
  page.call('renderSkirmishTrendPopoverContent', popover, 'A', match, 'red', btn);
  return {
    page, links, btn,
    tab: (name) => popover.querySelectorAll('.pop-tab').find((t) => t.textContent === name).on.click({ stopPropagation() {} }),
    on: () => popover.querySelector('.is-on').textContent,
    count: () => popover.querySelector('.trend-count').textContent,
    when: () => popover.querySelector('.bymap-when-text')?.textContent.split(' · ')[0],
    choose(n) { const range = popover.querySelector('.bymap-range'); range.value = String(n); range.on.input(); },
    rows: () => popover.querySelectorAll('.pop-tabs-row'),
  };
}

test('files that fail to load say so and are read again on the next pick; back on Total, or closed, before they come, nothing opens', async () => {
  const open = openOn(matchOf(many(3), 6));
  open.tab('By map');
  assert.equal(open.count(), 'Loading…');
  open.links[0].onerror();
  await settled();
  assert.deepEqual([open.count(), open.on()], ["Couldn't load, try again", 'Total']);
  // A by-map.js that came and does not fit the page.
  const unfit = openOn(matchOf(many(3), 6));
  unfit.page.set('byMapWeek', () => { throw new Error('a page from before it'); });
  unfit.tab('By map');
  unfit.links[0].onload();
  await settled();
  assert.deepEqual([unfit.count(), unfit.on(), unfit.page.run('mapAhead')], ["Couldn't load, try again", 'Total', null]);

  open.tab('By map');
  open.tab('Total');
  open.links[1].onload();
  await settled();
  assert.deepEqual([open.when(), open.on()], [undefined, 'Total'], 'gone back to Total');
  open.tab('By map');
  await settled();
  assert.equal(open.when(), 'Block 3');

  const closed = openOn(matchOf(many(3), 6));
  closed.tab('By map');
  closed.page.run('mapAhead = null');
  for (const row of closed.rows()) row.isConnected = false;
  closed.links[0].onload();
  await settled();
  assert.deepEqual([closed.when(), closed.page.run('mapAhead')], [undefined, null], 'closed');
});

// The same week `n` finished blocks in, and `more` points on.
const START = new Date(now - 6 * H).toISOString();
const weekAt = (n, more = n) => {
  const m = { ...matchOf(many(n), 6), start_time: START };
  m.scores = { ...m.scores, red: m.scores.red + more };
  return m;
};

test('the peek brings the open window the block that ended: one read while our copy is ahead, none with the push live', async () => {
  const open = openOn(weekAt(3));
  const { page } = open;
  open.tab('By map');
  open.links[0].onload();
  await settled();
  let copy, reads = 0, loads = 0;
  page.set('fetchOwnApi', async () => ({ '1-1': { start: Date.parse(START), score: page.call('colorSum', copy.scores), at: page.clock.now / 1000 } }));
  page.set('latestRead', async () => { reads++; return [clone(copy)]; });
  page.set('loadStandings', async () => { loads++; });
  // The summary read `mins` on, our copy holding `body`; what it cost.
  const peek = async (body, mins) => { copy = body; reads = 0; page.clock.now += mins * 60000; await page.call('peekLatest'); await settled(); return reads; };

  assert.equal(await peek(weekAt(3), 1), 0, 'nothing newer');
  assert.equal(await peek(weekAt(4), 119), 1);
  assert.equal(open.when(), 'Block 4', 'followed');
  assert.equal(await peek(weekAt(4), 1), 0, 'in hand: not asked again');
  open.choose(2);
  assert.equal(await peek(weekAt(5), 119), 1);
  assert.equal(open.when(), 'Block 2', 'kept');
  open.choose(5);
  const noted = clone(copy);
  assert.equal(await peek(weekAt(6), 0.4), 0, 'the last read is under 30 s old');
  page.clock.now += 3600000;
  copy = noted;
  await page.call('peekLatest');
  page.call('rebindPopoverMatch', open.btn, weekAt(5));
  assert.equal(reads, 0, 'the same body painted again, our copy no further');

  page.run('pushSocket = { readyState: 1, close() {} }; pushOk = true; pushHeard = Date.now() / 1000 + 7200');
  assert.equal(await peek(weekAt(6), 60), 0, 'the push brings it');
  assert.equal(open.when(), 'Block 5');
  page.call('offerLate', [weekAt(6)]);
  assert.equal(open.when(), 'Block 6');
  // A load in the air at the opening paints the card under the window: further on, then behind.
  page.clock.now += 120 * 60000;
  const seven = weekAt(7);
  page.call('keepNewestMatch', seven);
  page.call('rebindPopoverMatch', open.btn, seven);
  assert.equal(open.when(), 'Block 7');
  page.call('rebindPopoverMatch', open.btn, weekAt(4));
  assert.equal(open.when(), 'Block 7', 'never an older body');
  page.call('offerLate', [{ ...weekAt(1, 99), id: '1-2' }]);
  page.call('offerLate', [{ ...weekAt(1, 99), start_time: new Date(page.clock.now - H).toISOString() }]);
  assert.equal(open.when(), 'Block 7', 'nor another week\'s');

  open.tab('Total');
  assert.match(open.count(), /^7 of/, 'Total takes the newest in hand, not the card\'s');
  assert.equal(page.run('mapAhead'), null, 'and the peek reads nothing for it');

  open.tab('By map');
  await settled();
  const turned = { ...weekAt(1, 99), start_time: new Date(page.clock.now - H).toISOString() };
  page.call('rebindPopoverMatch', open.btn, turned);
  assert.equal(open.when(), 'Block 7', 'the card on the next week: the window stays on its own');
  // Under an open map, a card painted by the load is not the map's.
  let told = 0;
  page.set('mapAhead', () => { told++; });
  page.call('rebindPopoverMatch', {}, weekAt(7));
  assert.equal(told, 0);
  assert.equal(loads, 0, 'no load under the open window');
});

test('the week that ends under the open window: its last block is read as finished, with no read, and an open map is told of no body', async () => {
  const last = matchOf(many(84), 167.5);
  const open = openOn(last);
  const { page } = open;
  open.tab('By map');
  open.links[0].onload();
  await settled();
  open.choose(84);
  assert.equal(open.when(), 'Block 84 playing');
  let reads = 0;
  for (const f of ['startLatest', 'fetchJson', 'fetchOwnApi']) page.set(f, async () => { reads++; });
  for (const f of ['paintMapBadges', 'showArrow']) page.set(f, () => {});
  page.set('drawRegion', () => page.run('liveBoards.clear()'));
  page.ctx.__last = last;
  const weekEnds = () => {
    page.run("liveBoards.set('NA', { gridEl: { contains: () => false }, matches: [__last], live: [__last] })");
    page.clock.now = Date.parse(last.end_time);
    page.call('watchWeekEnd');
  };
  // The countdowns' clock and the week's end can be up to a second apart.
  page.run('ownClockLead = 800');
  weekEnds();
  assert.deepEqual([open.when(), reads], ['Block 84', 0]);
  const told = [];
  page.set('mapAhead', (ids) => { told.push(ids.size); });
  weekEnds();
  assert.deepEqual(told, [0]);
});
