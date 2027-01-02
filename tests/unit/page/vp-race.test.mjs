// The rules of a tier's VP race (js/vp-race.js) and of the window around it (openVpRace, js/panels.js).
import test from 'node:test';
import assert from 'node:assert/strict';
import { matches, clone, fresh, stubDom, stubEl } from './harness.mjs';
import { WAR_VP } from '../../e2e/support/gw2.mjs';

const H = 3600000;
const LETTERS = { r: 'red', g: 'green', b: 'blue' };
const COLORS = Object.values(LETTERS);
const recorded = matches.find((m) => m.id === '1-1');
const start = Date.parse(recorded.start_time);
const row = (id) => WAR_VP[1][(Math.round(start / H) / 2 + id - 1) % 12];
const sum = (from, to, of) => { let s = 0; for (let id = from; id <= to; id++) s += of(row(id)); return s; };
const plain = (x) => JSON.parse(JSON.stringify(x));

// NA tier 1 with these skirmishes finished, each as its teams from 1st to 3rd ('rgb'), and one more being played, whose
// last place so far is red's. The VP are the game's table's.
function week(done, war = {}) {
  const vp = { red: 0, green: 0, blue: 0 };
  const skirmishes = done.map((order, i) => {
    const scores = {};
    [...order].forEach((c, place) => { scores[LETTERS[c]] = 300 - 100 * place; vp[LETTERS[c]] += row(i + 1)[place]; });
    return { id: i + 1, scores };
  });
  skirmishes.push({ id: done.length + 1, scores: { red: 1, green: 2, blue: 3 } });
  return { ...clone(recorded), skirmishes, victory_points: vp, scores: { red: done.length, green: done.length, blue: done.length, ...war } };
}
const times = (n, order) => Array(n).fill(order);
// A page whose clock is an hour into the skirmish being played of `m`.
function pageAt(m) {
  const p = fresh();
  p.clock.now = start + (m.skirmishes.length * 2 - 1) * H;
  return p;
}
const raceOf = (m) => pageAt(m).call('vpRaceOf', m);

test('the pace: always 1st ends with every 1st, always 3rd with every 3rd, in between by its share of the way', () => {
  const race = raceOf(week(times(30, 'rgb')));
  assert.deepEqual([race.n, race.rest], [30, 54], 'the one being played is still to come');
  assert.deepEqual(plain(race.teams.map((t) => t.color)), ['red', 'green', 'blue']);
  const [red, green, blue] = race.teams;
  assert.equal(red.end, sum(1, 84, (r) => r[0]));
  assert.equal(blue.end, sum(1, 84, (r) => r[2]));
  const share = sum(1, 30, (r) => r[1] - r[2]) / sum(1, 30, (r) => r[0] - r[2]);
  assert.equal(green.end, Math.round(green.vp + sum(31, 84, (r) => r[2] + share * (r[0] - r[2]))));
  // The lines: from 0, a point after every skirmish, and on from the last finished one.
  assert.deepEqual(plain(red.past.slice(0, 3)), [0, row(1)[0], row(1)[0] + row(2)[0]]);
  assert.deepEqual([red.past.length, red.ahead.length], [31, 55]);
  assert.equal(red.past.at(-1), red.vp);
  assert.equal(red.ahead[0], red.vp);
  assert.equal(red.ahead[1] - red.ahead[0], row(31)[0], 'each skirmish pays by its own hour');
});

test('the chase: the share of the skirmishes left that wins the gap back, and how many it won so far', () => {
  const [first, second] = raceOf(week([...times(17, 'rgb'), ...times(13, 'grb')])).chases;
  const gap = sum(1, 17, (r) => r[0] - r[1]) - sum(18, 30, (r) => r[0] - r[1]);
  const left = sum(31, 84, (r) => r[0] - r[2]);
  assert.deepEqual([first.behind.color, first.ahead.color], ['green', 'red']);
  assert.equal(first.share, 0.5 + gap / left);
  assert.deepEqual([first.of, first.need, first.had, first.out], [10, Math.ceil((0.5 + gap / left) * 10 - 0.05), 4, false]);
  assert.deepEqual([second.behind.color, second.ahead.color, second.had], ['blue', 'green', 0]);
  assert.equal(raceOf(week([...times(7, 'rgb'), ...times(5, 'grb')])).chases[0].need, 5, 'half of 10 and a hair is about 5');
});

test('a gap of exactly what is left is not decided, and one skirmish more is; the last ones are counted as such', () => {
  const left = sum(79, 84, (r) => r[0] - r[2]);
  const even = raceOf(week([...times(46, 'rgb'), ...times(32, 'grb')])).chases[0];
  assert.equal(even.ahead.vp - even.behind.vp, left);
  assert.deepEqual([even.out, even.of, even.need], [false, 6, 6]);
  assert.equal(raceOf(week([...times(47, 'rgb'), ...times(31, 'grb')])).chases[0].out, true);
});

test('a week played whole has nothing left to win back, not even from a tie', () => {
  const m = week(times(84, 'rgb'));
  const race = raceOf({ ...m, end_time: new Date(start + 400 * H).toISOString() });
  assert.deepEqual([race.rest, race.chases[0].out, race.teams[0].end], [0, true, race.teams[0].vp]);
  const tied = week(times(84, 'rgb'));
  for (const sk of tied.skirmishes.slice(0, -1)) sk.scores.green = sk.scores.red;
  tied.victory_points.green = tied.victory_points.red;
  assert.equal(raceOf({ ...tied, end_time: new Date(start + 400 * H).toISOString() }).chases[0].out, true);
});

test('teams level on VP stand as on the board, by the war score', () => {
  const level = (war) => {
    const m = week(times(20, 'rgb'), war);
    for (const sk of m.skirmishes.slice(0, -1)) sk.scores.green = sk.scores.red;
    m.victory_points.green = m.victory_points.red;
    return plain(raceOf(m).teams.map((t) => t.color));
  };
  assert.deepEqual(level({ red: 5, green: 9 }), ['green', 'red', 'blue']);
  assert.deepEqual(level({ red: 9, green: 5 }), ['red', 'green', 'blue']);
});

test('the answers, at each edge', () => {
  const p = fresh();
  const said = (share, out = false) => p.call('vpRaceAnswer', { share, out })[1];
  assert.deepEqual([0.5, 0.6, 0.601, 0.7, 0.701, 0.9, 0.901].map((s) => said(s)), ['Yes, it is close', 'Yes, it is close',
    'Yes, but it is hard', 'Yes, but it is hard', 'Very hard', 'Very hard', 'Almost impossible']);
  assert.equal(said(0.5, true), 'No, it is decided');
});

test('how far the pace misses: the measured points, a line between them', () => {
  const p = fresh();
  assert.deepEqual([12, 18, 24, 36, 48, 60, 72, 78, 81, 84].map((n) => p.call('vpRaceMiss', n)), [158, 132.5, 107, 76, 56, 46, 28, 17, 8.5, 0]);
});

// A tier's window over a page whose board drew `m`; `files(ok)` answers the script and sheet it asked for.
const settled = () => new Promise((done) => setImmediate(done));
function openOn(m, { late = false } = {}) {
  const page = pageAt(m);
  const doc = stubDom(page);
  const links = [];
  const make = (tag) => {
    const el = Object.assign(stubEl(tag), { isConnected: true, offsetHeight: 0 });
    const { insertBefore, append } = el;
    const own = (x) => { if (x && typeof x === 'object') x.remove = () => { el.kids = el.kids.filter((k) => k !== x); }; return x; };
    el.append = (...xs) => append(...xs.map(own));
    el.insertBefore = (x, ref) => insertBefore(own(x), ref);
    Object.defineProperty(el, 'children', { get: () => el.kids });
    Object.defineProperty(el, 'lastElementChild', { get: () => el.kids.at(-1) });
    return el;
  };
  doc.createElement = make;
  doc.createElementNS = (ns, tag) => make(tag);
  let hlBox = {};
  doc.getElementById = () => hlBox;
  doc.head = { appendChild: (link) => links.push(link) };
  page.set('loadLater', (src, done) => done());
  const popover = make('div');
  const btn = make('button');
  page.set('positionPopover', () => {});
  page.ctx.setInterval = () => 1;
  page.ctx.clearInterval = () => {};
  page.set('openPopover', (trigger, label, render) => { page.set('activePopover', popover); page.set('activeTrigger', btn); render(popover); });
  const holds = page.run('hlVpHolds');
  if (late) page.run('hlVpHolds = undefined');
  page.call('keepNewestMatch', m);
  page.call('rebindPopoverMatch', btn, m);
  page.call('openVpRace', btn, '1');
  const box = () => popover.kids.at(-1);
  const tabs = () => popover.querySelector('.vp-race-tabs')?.kids || [];
  return {
    page, popover, links, holds, tabs,
    text: () => box().textContent,
    async files(ok = true) { links.at(-1)[ok ? 'onload' : 'onerror'](); await settled(); },
    pick: (name) => tabs().find((t) => t.textContent === name).on.click(),
    on: () => tabs().filter((t) => t.attrs['aria-pressed'] === 'true').map((t) => t.textContent).join(),
    find: function find(is, n = popover) { return is(n) ? n : (n.kids || []).map((k) => find(is, k)).find(Boolean); },
    lost() { hlBox = null; page.call('redrawVpRace'); },
  };
}
const NONE = 'No estimate for this week yet.';

test('the first day has no answer, the second does; one skirmish is one', async () => {
  const early = openOn(week(times(11, 'rgb')));
  await early.files();
  assert.equal(early.text(), '73 skirmishes leftToo early to tell. Come back after the first day.');
  early.pick('Finish');
  assert.equal(early.text(), '73 skirmishes leftToo early to tell. Come back after the first day.');
  const day = openOn(week(times(12, 'rgb')));
  await day.files();
  assert.match(day.text(), /^72 skirmishes left.*Can .+ pass .+\?/);
  const last = openOn(week(times(83, 'rgb')));
  await last.files();
  assert.match(last.text(), /^1 skirmish left/);
  const close = openOn(week(times(21, ['rgb', 'rgb', 'grb', 'grb']).flat().slice(0, 83)));
  await close.files();
  assert.match(close.text(), /Needs: beat them in the last skirmishSo far: 5 of 10Can /);
});

test('both screens in words, never a %', async () => {
  const open = openOn(week([...times(46, 'rgb'), ...times(32, 'grb')]));
  await open.files();
  assert.match(open.text(), /Almost impossibleWinning every skirmish left is not enough: Mosswood must also finish last in all of them\.Can .+No, it is decided$/);
  assert.doesNotMatch(open.text(), /%/);
  open.pick('Finish');
  assert.match(open.text(), /If the week goes on like this:1.+~\d{4}\d+2.+~\d{4}\d+3.+~\d{4}\d+Bright: VP now\. Faded: what is still to come\. Give or take 15 VP per team\.$/);
  assert.doesNotMatch(open.text(), /%/);
  const wide = openOn(week([...times(17, 'rgb'), ...times(13, 'grb')]));
  await wide.files();
  assert.match(wide.text(), /Needs: beat them in ~\d of 10 skirmishesSo far: 4 of 10Can /);
});

// `done` skirmishes that leave red `gap` VP over green, blue 3rd wherever the gap allows.
function gapped(done, gap) {
  let reached = new Map([[0, []]]);
  for (let id = 1; id <= done; id++) {
    const [hi, mid, lo] = row(id);
    const next = new Map();
    for (const [order, d] of [['rgb', hi - mid], ['grb', mid - hi], ['rbg', hi - lo], ['gbr', lo - hi], ['brg', mid - lo], ['bgr', lo - mid]]) {
      for (const [g, list] of reached) if (!next.has(g + d)) next.set(g + d, [...list, order]);
    }
    reached = next;
  }
  return week(reached.get(gap));
}

test('when winning is not enough, the words say the team ahead must also finish last', async () => {
  const words = async (done, gap) => {
    const open = openOn(gapped(done, gap));
    await open.files();
    return open.text().match(/pass Mosswood\?(?:Almost impossible|Very hard)(.*?)(?:Can |$)/)[1];
  };
  const one = 'Winning the last skirmish is not enough: Mosswood must also finish last.';
  const many = (which) => `Winning every skirmish left is not enough: Mosswood must also finish last in ${which}.`;
  // One left, 11 VP from 1st to 2nd: 11 behind, a win still ties.
  assert.match(await words(83, 11), /^Needs: beat them in the last skirmishSo far: \d+ of 10$/);
  assert.equal(await words(83, 12), one);
  assert.equal(await words(83, 22), one);
  // Six left: 1st over 2nd adds up to 38 of the 72 there are to win, and the least 2nd is over 3rd is 4. At 37, over
  // half of the 72, winning can still be enough.
  assert.match(await words(78, 37), /^Needs: beat them in ~6 of the last 6 skirmishesSo far: \d+ of 10$/);
  assert.match(await words(78, 38), /^Needs: /);
  assert.equal(await words(78, 39), many('some'));
  assert.equal(await words(78, 68), many('some'));
  assert.equal(await words(78, 69), many('all of them'));
});

test('the shade reaches the whole miss at reset, and grows by the power under it', async () => {
  const open = openOn(week(times(24, 'rgb')));
  await open.files();
  const shade = open.find((n) => (n.attrs?.class || '').startsWith('vp-race-shade'));
  const ys = shade.attrs.d.match(/[\d.]+ [\d.]+/g).map((xy) => Number(xy.split(' ')[1]));
  const tall = (k) => ys[ys.length - 1 - k] - ys[k];
  assert.equal(tall(0), 0);
  assert.ok(Math.abs(tall(15) / tall(60) - 0.25 ** 0.75) < 0.01, `a quarter of the way: ${tall(15) / tall(60)}`);
});

test('a newer body is drawn on the screen chosen, and the week that ended has no number', async () => {
  const open = openOn(week(times(20, 'rgb')));
  await open.files();
  open.pick('Finish');
  open.page.clock.now += 2 * H;
  open.page.call('offerLate', [week(times(21, 'rgb'))]);
  assert.match(open.text(), /^63 skirmishes leftIf the week goes on/);
  assert.equal(open.on(), 'Finish');
  open.pick('Path');
  assert.match(open.text(), /^63 skirmishes left/, 'a change of screen keeps the newer body');
  open.pick('Finish');
  open.page.clock.now = Date.parse(recorded.end_time) + 1000;
  open.page.call('redrawVpRace');
  assert.equal(open.text(), NONE);
  assert.equal(open.on(), 'Finish');
});

test('a load that lands under the open window is drawn in it', async () => {
  const open = openOn(week(times(20, 'rgb')));
  await open.files();
  open.page.clock.now += 2 * H;
  const m = week(times(21, 'rgb'));
  open.page.call('keepNewestMatch', m);
  for (const name of ['slideFirst', 'slidePlay', 'patchStandingSide', 'paintSkirmishGainsOf']) open.page.set(name, () => {});
  const box = { children: [], querySelector: (sel) => (sel.endsWith('.vp-race-btn') ? open.page.run('activeTrigger') : null), querySelectorAll: () => [] };
  open.page.call('patchStandingMatch', { m, box, sides: {}, leaderScore: 0 });
  assert.match(open.text(), /^63 skirmishes left/);
});

test('a table that does not add up to the week gives no number', async () => {
  const m = week(times(20, 'rgb'));
  m.victory_points.red += 1;
  const open = openOn(m);
  await open.files();
  assert.equal(open.text(), NONE);
});

test('js/highlights.js on its way is waited for, and lost for good it says so', async () => {
  const open = openOn(week(times(20, 'rgb')), { late: true });
  await open.files();
  assert.equal(open.text(), 'Loading…');
  open.page.set('hlVpHolds', open.holds);
  open.page.call('paintSkirmishGains');
  assert.match(open.text(), /^64 skirmishes left/);
  const gone = openOn(week(times(20, 'rgb')), { late: true });
  await gone.files();
  gone.lost();
  assert.equal(gone.text(), "Couldn't load. Reload the page to try again.");
});

test('js/highlights.js landing under an open race that cannot be drawn: the race says to reload, and the landing goes on', async () => {
  const open = openOn(week(times(20, 'rgb')), { late: true });
  await open.files();
  const reported = [];
  open.page.ctx.reportError = (e) => reported.push(e.message);
  open.page.set('vpRaceOf', () => { throw new Error('a page from before it'); });
  open.page.set('hlVpHolds', open.holds);
  open.page.call('paintSkirmishGains');
  assert.equal(open.text(), "Part of the page didn't load. Reload to fix it.");
  assert.equal(open.tabs().length, 0, 'the half it drew is gone');
  open.page.call('redrawVpRace');
  assert.deepEqual(reported, ['a page from before it'], 'told once, not at every redraw');
});

test('a sheet that fails with its script still on the way: the next tap asks for the sheet alone', async () => {
  const page = fresh();
  const doc = stubDom(page);
  const [links, scripts] = [[], []];
  doc.head = { appendChild: (link) => links.push(link) };
  page.set('loadLater', (src, done, lost) => scripts.push({ done, lost }));
  const tap = () => page.call('readLate', 'js/x.js', 'css/x.css').then(() => 'read', () => 'failed');
  const first = tap();
  links[0].onerror();
  assert.equal(await first, 'failed');
  const second = tap();
  assert.deepEqual([links.length, scripts.length], [2, 1], 'a script asked for twice runs twice');
  links[1].onload();
  scripts[0].lost();
  assert.equal(await second, 'failed');
  const third = tap();
  assert.deepEqual([links.length, scripts.length], [2, 2], 'the script that failed, and the sheet kept');
  scripts[1].done();
  assert.equal(await third, 'read');
});

test('files that fail, or do not fit the page, say so and are read again on the next tap; closed before they come, nothing is drawn', async () => {
  const open = openOn(week(times(20, 'rgb')));
  assert.equal(open.text(), 'Loading…');
  await open.files(false);
  assert.equal(open.text(), "Couldn't load, try again");
  assert.equal(open.links.length, 1);
  open.popover.kids = [];
  open.page.call('openVpRace', open.page.run('activeTrigger'), '1');
  assert.equal(open.links.length, 2, 'asked again');
  await open.files();
  assert.match(open.text(), /^64 skirmishes left/);

  const unfit = openOn(week(times(20, 'rgb')));
  unfit.page.ctx.reportError = () => {};
  unfit.page.set('vpRaceOf', () => { throw new Error('a page from before it'); });
  await unfit.files();
  assert.equal(unfit.text(), "Part of the page didn't load. Reload to fix it.");
  assert.equal(unfit.tabs().length, 0, 'the half it drew is gone');

  const closed = openOn(week(times(20, 'rgb')));
  closed.popover.isConnected = false;
  await closed.files();
  assert.equal(closed.text(), 'Loading…');
});
