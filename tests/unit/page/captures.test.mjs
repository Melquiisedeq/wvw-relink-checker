// The week's captures of a tier: the count kept from our copy (js/api.js), the number on the cards (js/standings.js) and
// the window by objective (js/captures.js, opened by js/stat-popovers.js).
import test from 'node:test';
import assert from 'node:assert/strict';
import { matches, clone, fresh, stubDom, stubEl } from './harness.mjs';

const match = clone(matches.find((m) => m.id === '1-1'));
const COLORS = ['red', 'blue', 'green'];
const by = (red, blue, green) => ({ red, blue, green });
const plain = (x) => x && JSON.parse(JSON.stringify(x));
const settled = () => new Promise((done) => setImmediate(done));
const POINTS = by(130260, 65120, 124600);
const TYPES = { camp: by(2310, 1204, 2275), tower: by(612, 333, 640), keep: by(95, 40, 71), castle: by(11, 4, 11) };

// A page with this count kept for the match, as an entry of our copy brings it.
function pageWith(taken, of = match) {
  const p = fresh();
  stubDom(p);
  p.call('keepNewestMatch', of);
  let at = p.clock.now / 1000;
  const keep = (t) => {
    p.set('__e', { id: match.id, start: Date.parse(match.start_time), at: at++, taken: t });
    p.run('latestTakenKeep(__e)');
  };
  if (taken) keep(taken);
  return Object.assign(p, { keep });
}
const counted = (points, types, tiers) => ({ points, flips: by(1, 1, 1), maps: {}, by: {}, ...(types && { types }), ...(tiers && { tiers }) });
// TYPES by [T0, T1, T2, T3]: nobody took a castle at T3, and the keeps of T3 are blue's while red has the most of all.
const TIERS = {
  camp: by([2000, 200, 80, 30], [1000, 120, 60, 24], [2000, 180, 60, 35]), tower: by([500, 60, 30, 22], [250, 40, 23, 20], [520, 60, 40, 20]),
  keep: by([70, 15, 8, 2], [20, 8, 5, 7], [50, 10, 7, 4]), castle: by([9, 1, 1, 0], [4, 0, 0, 0], [8, 2, 1, 0]),
};

test('the number on the card: whole, then k with a decimal, then k without one from 100k; a dash with no count', () => {
  const p = pageWith();
  assert.equal(p.call('capturesText', match, 'red'), '–', 'no count');
  for (const [n, text] of [[0, '0'], [999, '999'], [5400, '5.4k'], [99949, '99.9k'], [99950, '100k'], [135400, '135k']]) {
    p.keep(counted(by(n, 1, 1)));
    assert.equal(p.call('capturesText', match, 'red'), text, String(n));
  }
});

test('a repaint writes each number in its own place, and Captures leads by the points of the count', () => {
  const p = pageWith(counted(POINTS));
  p.run('appendStatKey = () => {}');
  const names = Object.fromEntries(COLORS.map((c) => [c, c]));
  const built = (color) => p.call('buildStandingStats', match, color, { kills: match.kills[color], deaths: match.deaths[color],
    kd: p.call('formatKd', match.kills[color], match.deaths[color]), skirmish: 777, serverName: names[color], leaders: p.call('getStatLeaders', match) });
  const labels = built('red').querySelectorAll('.stat-label').map((l) => l.textContent.trim());
  assert.deepEqual(labels, ['Skirmish', 'Captures', 'Activity', 'K/D']);
  const captures = (color) => built(color).querySelectorAll('.stat-value')[1];
  assert.deepEqual(COLORS.map((c) => captures(c).textContent.trim()), ['130k', '65.1k', '125k']);
  assert.deepEqual(COLORS.map((c) => captures(c).classList.contains('stat-leader')), [true, false, false]);

  const values = labels.map(() => { const v = stubEl('span'); v.appendChild(p.ctx.document.createTextNode('?')); return v; });
  const vp = stubEl('span');
  vp.appendChild(Object.assign(stubEl('span'), { className: 'stat-value' }));
  const side = { querySelector: (sel) => (sel === '.standing-vp' ? vp : stubEl('span')), querySelectorAll: () => values };
  const repaint = () => p.call('patchStandingSide', match, 'green', side, { green: 1 }, p.call('getStatLeaders', match), null, false);
  repaint();
  const fresher = built('green').querySelectorAll('.stat-value').map((v) => v.textContent.trim());
  assert.deepEqual(values.slice(1).map((v) => v.firstChild.nodeValue), fresher.slice(1));
  assert.equal(values[1].classList.contains('stat-leader'), false);
  p.keep(counted(by(5, 5, 6)));
  repaint();
  assert.deepEqual([values[1].firstChild.nodeValue, values[1].classList.contains('stat-leader')], ['6', true]);
});

test('the types of a count are taken whole or not at all, and the points stay', () => {
  const kept = (types) => { const p = pageWith(counted(POINTS, types)); return p.run('latestTakenFor(newestMatches.get("1-1").match)').taken; };
  assert.deepEqual(plain(kept(TYPES).types), TYPES);
  for (const [why, types] of [
    ['none', undefined], ['not an object', 'camp'], ['a list', [1, 2]], ['one missing', { ...TYPES, castle: undefined }],
    ['below zero', { ...TYPES, camp: by(-1, 0, 0) }], ['not whole', { ...TYPES, keep: by(1.5, 0, 0) }],
    ['text', { ...TYPES, tower: by('9', 0, 0) }], ['a team missing', { ...TYPES, tower: { red: 1, blue: 2 } }],
  ]) {
    const taken = kept(types);
    assert.deepEqual([taken.types, plain(taken.points)], [undefined, POINTS], why);
  }
});

test('the tiers of a count are taken whole and adding up to its types, or not at all, and the types stay', () => {
  const kept = (tiers, types = TYPES) => { const p = pageWith(counted(POINTS, types, tiers)); return p.run('latestTakenFor(newestMatches.get("1-1").match)').taken; };
  const castle = (red) => ({ ...TIERS, castle: { ...TIERS.castle, red } });
  assert.deepEqual(plain(kept(TIERS).tiers), TIERS);
  for (const [why, tiers] of [
    ['none', undefined], ['null', null], ['not an object', 'camp'], ['a type missing', { ...TIERS, castle: undefined }], ['a team missing', castle(undefined)],
    ['the sum off by one', castle([9, 1, 1, 1])], ['three tiers', castle([9, 1, 1])], ['five tiers', castle([9, 1, 1, 0, 0])],
    ['not a list', castle({ 0: 9, 1: 1, 2: 1, 3: 0, length: 4 })], ['below zero', castle([12, -1, 0, 0])], ['not whole', castle([9.5, 1.5, 0, 0])],
    ['text', castle(['11', 0, 0, 0])],
  ]) {
    const taken = kept(tiers);
    assert.deepEqual([taken.tiers, plain(taken.types)], [undefined, TYPES], why);
  }
  assert.deepEqual([kept(TIERS, { ...TYPES, keep: by(-1, 0, 0) })].map((t) => [t.types, t.tiers]), [[undefined, undefined]], 'types not taken');
});

test('a type names a leader from 2 % over the second, the castle from 10 %; a tie names nobody', () => {
  const p = fresh();
  const lead = (type, ...n) => p.run(`captureLeader(${JSON.stringify(by(...n))}, CAPTURE_TILES.${type}.lead)`);
  for (const type of ['camp', 'tower', 'keep']) {
    assert.equal(lead(type, 1019, 1000, 0), null, `${type}, 1.9 %`);
    assert.equal(lead(type, 0, 1000, 1020), 'green', `${type}, 2 %`);
  }
  assert.equal(lead('castle', 109, 100, 0), null, '9 %');
  assert.equal(lead('castle', 100, 110, 0), 'blue', '10 %');
  assert.equal(lead('camp', 0, 0, 0), null, 'nobody took one');
  assert.equal(lead('camp', 7, 7, 2), null, 'a tie');
  assert.equal(lead('camp', 0, 1, 0), 'blue', 'the only one');
});

// The captures window of red, its files still to come: `files(ok)` answers the sheet.
function openWindow(p, of = match) {
  const links = [];
  const doc = p.ctx.document;
  doc.head = { appendChild: (link) => links.push(link) };
  p.set('loadLater', (src, done) => done());
  p.set('positionPopover', () => {});
  p.ctx.queueMicrotask = (f) => f();
  doc.querySelectorAll = () => [];
  const popover = Object.assign(stubEl('div'), { isConnected: true, offsetHeight: 0 });
  p.set('openPopover', (btn, label, render) => { p.set('activePopover', popover); p.set('activeTrigger', btn); render(popover); });
  const btn = stubEl('button');
  p.call('rebindPopoverMatch', btn, of);
  p.call('openCaptures', btn, 'Red team');
  const all = (sel) => popover.querySelectorAll(sel);
  return {
    all, text: () => popover.kids.at(-1).textContent,
    async files(ok = true) { links.at(-1)[ok ? 'onload' : 'onerror'](); await settled(); },
  };
}
const teamName = (p, c) => p.call('getTeamName', p.call('matchTeamId', match, c));

test('the window: the teams by points, then the four types in that order, a leader lit only where one leads', async () => {
  const p = pageWith(counted(POINTS, TYPES));
  const open = openWindow(p);
  assert.equal(open.text(), 'Loading…');
  await open.files();
  const order = ['red', 'green', 'blue'];
  assert.deepEqual(open.all('.captures-team').map((t) => t.textContent), order.map((c) => `${teamName(p, c)}${POINTS[c].toLocaleString('en-US')}points`));
  assert.deepEqual(open.all('.captures-title').map((t) => t.textContent), ['Camps', 'Towers', 'Keeps', 'Castle']);
  assert.deepEqual(open.all('.captures-one').slice(0, 3).map((o) => o.textContent), order.map((c) => `${teamName(p, c)} ${TYPES.camp[c].toLocaleString('en-US')}`));
  const lit = open.all('.captures-type').map((t) => t.querySelectorAll('.is-top').map((o) => o.className.match(/captures-of-(\w+)/)[1]).join());
  assert.deepEqual(lit, ['', 'green', 'red', ''], 'camps 1.5 % ahead, castles level');
});

test('the tier buttons count the tiles alone, keep the one picked on a newer count, and go back to All once the tiers leave', async () => {
  const p = pageWith(counted(POINTS, TYPES, TIERS));
  const open = openWindow(p);
  await open.files();
  const bar = open.all('.captures-tiers')[0];
  const buttons = bar.childNodes;
  const pressed = () => buttons.filter((b) => b.getAttribute('aria-pressed') === 'true').map((b) => b.textContent).join();
  const order = ['red', 'green', 'blue'];
  const numbers = () => open.all('.captures-one').map((o) => Number(o.childNodes[1].textContent.replace(/,/g, '')));
  const lit = () => open.all('.captures-type').map((t) => t.querySelectorAll('.is-top').map((o) => o.className.match(/captures-of-(\w+)/)[1]).join());
  const shields = () => open.all('.captures-icon').map((i) => i.querySelectorAll('.captures-shields').map((s) => s.childNodes.length).join());
  const of = (tiers, tier) => Object.values(tiers).flatMap((t) => order.map((c) => t[c][tier]));
  const again = (...count) => { p.keep(counted(...count)); p.call('paintTakenCounts'); };

  assert.deepEqual(buttons.map((b) => b.textContent), ['All', 'T0', 'T1', 'T2', 'T3']);
  assert.deepEqual([bar.hidden, pressed(), shields()], [false, 'All', ['', '', '', '']]);
  assert.deepEqual(numbers(), Object.values(TYPES).flatMap((t) => order.map((c) => t[c])));
  const points = open.all('.captures-team').map((t) => t.textContent);
  for (const [tier, n] of [[0, ''], [1, '1'], [2, '2'], [3, '3']]) {
    buttons[tier + 1].on.click();
    assert.deepEqual([pressed(), shields(), numbers()], [`T${tier}`, [n, n, n, n], of(TIERS, tier)]);
  }
  assert.deepEqual(lit(), ['green', 'red', 'blue', ''], 'the leaders of T3, nobody for the castle');
  assert.deepEqual(open.all('.captures-one').slice(9).map((o) => o.childNodes[2].style.height), ['0px', '0px', '0px'], 'no bar for a zero');
  assert.deepEqual(open.all('.captures-team').map((t) => t.textContent), points, 'the points stay the whole');

  const more = { ...TIERS, keep: { ...TIERS.keep, red: [70, 15, 8, 12] } };
  again(POINTS, { ...TYPES, keep: { ...TYPES.keep, red: 105 } }, more);
  assert.deepEqual([pressed(), numbers()], ['T3', of(more, 3)], 'the newer count, on the tier picked');
  assert.equal(open.all('.captures-tiers')[0].childNodes[4], buttons[4], 'the very button, with its focus');

  again(POINTS, TYPES);
  assert.deepEqual([bar.hidden, shields()], [true, ['', '', '', '']], 'without the tiers, the window as it was');
  again(POINTS, TYPES, TIERS);
  assert.deepEqual([bar.hidden, pressed()], [false, 'All'], 'the tiers back');
});

test('the window with no types has the points and no tile, with no count the reason, with its files lost what to do', async () => {
  const p = pageWith(counted(POINTS));
  const open = openWindow(p);
  await open.files();
  assert.deepEqual([open.all('.captures-team').length, open.all('.captures-type').length, open.all('.captures-types').length], [3, 0, 0]);
  const reason = async (of) => {
    const none = openWindow(pageWith(null, of), of);
    await none.files();
    assert.equal(none.all('.captures-team').length, 0);
    return none.text();
  };
  const NOBODY = 'No captures counted yet this week.';
  const start = Date.parse(match.start_time);
  // Every objective stamped as its map opened, `min` minutes into the week, and one of them changed.
  const opened = (min, edit = {}) => {
    const of = clone(match);
    for (const map of of.maps) for (const o of map.objectives) o.last_flipped = new Date(start + min * 60e3).toISOString();
    Object.assign(of.maps[0].objectives.find((o) => o.type === 'Camp'), edit);
    return of;
  };
  const later = new Date(start + 9 * 60e3).toISOString();
  assert.equal(await reason(match), 'Capture counts are not available right now.', 'midweek');
  assert.equal(await reason(opened(2, { owner: 'Red', last_flipped: later })), 'Capture counts are not available right now.', 'the first take');
  assert.equal(await reason(opened(0.5)), NOBODY, 'the reset');
  assert.equal(await reason(opened(0, { owner: 'Red', last_flipped: new Date(start + 40e3).toISOString() })), NOBODY, 'its first minute');
  assert.equal(await reason(opened(2)), NOBODY, 'maps opened late');
  assert.equal(await reason(opened(2, { owner: 'Neutral', last_flipped: later })), NOBODY, 'nobody took it');
  assert.equal(await reason(opened(2, { type: 'Ruins', owner: 'Red', last_flipped: later })), NOBODY, 'ruins');
  const lost = openWindow(pageWith(counted(POINTS)));
  await lost.files(false);
  assert.equal(lost.text(), "Couldn't load, try again");
  const old = pageWith(counted(POINTS));
  old.set('showCaptures', () => { throw new ReferenceError('a page from before it'); });
  const unfit = openWindow(old);
  await unfit.files();
  assert.equal(unfit.text(), "Part of the page didn't load. Reload to fix it.", 'a captures.js that came and does not fit the page');
});

test('an open window is redrawn on the count alone, with no newer body, and never on the count of another week', async () => {
  const p = pageWith(counted(POINTS));
  const open = openWindow(p);
  await open.files();
  p.keep(counted(POINTS, TYPES));
  p.call('paintTakenCounts');
  assert.equal(open.all('.captures-type').length, 4, 'the types that came');
  const shown = open.all('.captures-team').map((t) => t.textContent);
  p.set('__e', { id: match.id, start: Date.parse(match.start_time) + 7 * 86400e3, at: p.clock.now / 1000 + 60, taken: counted(by(5, 10, 15)) });
  p.run('latestTakenKeep(__e)');
  p.call('paintTakenCounts');
  assert.deepEqual(open.all('.captures-team').map((t) => t.textContent), shown, 'the new week');
});
