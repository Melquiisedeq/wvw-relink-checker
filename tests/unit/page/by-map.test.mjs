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

test('files that fail to load say so and are read again on the next pick; the open window takes the card\'s new body', async () => {
  const doc = stubDom(p);
  const links = [];
  doc.createElement = (tag) => Object.assign(stubEl(tag), { isConnected: true });
  doc.body.children = [];
  doc.head = { appendChild: (link) => links.push(link) };
  const popover = doc.createElement('div');
  popover.querySelector = (sel) => popover.querySelectorAll(`.${sel.split('.').pop()}`)[0];
  popover.className = 'info-popover info-popover--trend';
  const btn = doc.createElement('button');
  p.call('rebindPopoverMatch', btn, matchOf(many(3), 6));
  p.set('activePopover', popover);
  p.set('activeTrigger', btn);
  const settled = () => new Promise((done) => setImmediate(done));
  const click = () => popover.querySelectorAll('.pop-tab').find((t) => t.textContent === 'By map').on.click({ stopPropagation() {} });
  p.call('renderSkirmishTrendPopoverContent', popover, 'A', matchOf(many(3), 6), 'red', btn);

  click();
  assert.equal(popover.querySelector('.trend-count').textContent, 'Loading…');
  links[0].onerror();
  await settled();
  assert.equal(popover.querySelector('.trend-count').textContent, "Couldn't load, try again");
  assert.equal(popover.querySelector('.is-on').textContent, 'Total');

  click();
  links[1].onload();
  await settled();
  const when = () => popover.querySelector('.bymap-when-text').textContent.split(' · ')[0];
  assert.equal(when(), 'Block 3');
  p.call('rebindPopoverMatch', btn, matchOf(many(4), 8));
  assert.equal(when(), 'Block 4');
});
