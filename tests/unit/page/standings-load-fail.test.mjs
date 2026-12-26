// The standings when the list of all matches fails or comes back empty (js/standings.js loadStandings,
// loadStandingsByRegion, showRegion): the fallback region by region, a region that fails apart from
// one that answers with nothing, and which of the two is asked again.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fresh, matches, clone, MIN } from './harness.mjs';

const GAME = 'https://api.guildwars2.com/v2/wvw/matches';
const live = (p) => matches.filter((m) => Date.parse(m.end_time) > p.clock.now);

// The game behind a stand-in fetchJson: the list of all answers `all`; a region's read by id
// answers its bodies, or throws where `down` names the region ('1' NA, '2' EU). Our copy holds nothing.
function served({ all = [], down = [] } = {}) {
  const p = fresh();
  p.ctx.queueMicrotask = () => {};   // the harness's context has none: loadStandings would throw after drawing and fail both regions
  const asked = [];
  p.ctx.__serve = async (url) => {
    asked.push(url);
    if (url === `${GAME}?ids=all`) return clone(all);
    if (url === GAME) return live(p).map((m) => m.id);
    const ids = decodeURIComponent(url.split('?ids=')[1] || '').split(',');
    if (down.includes(ids[0][0])) throw new Error('API request failed (HTTP 503)');
    return clone(live(p).filter((m) => ids.includes(m.id)));
  };
  p.run('fetchJson = (url) => __serve(url)');
  p.set('latestRead', async () => []);
  return { p, asked, give: (list) => { all = list; } };
}

const ids = (list) => (list === null ? null : list.map((m) => m.id));

test('loadStandingsByRegion: one region failing is null, the other keeps its answer (js/standings.js)', async () => {
  for (const [down, na, eu] of [[['1'], null, ['2-1', '2-2', '2-3', '2-4', '2-5']], [['2'], ['1-1', '1-2', '1-3', '1-4'], null]]) {
    const { p } = served({ down });
    const [list, naGot, euGot] = await p.call('loadStandingsByRegion');
    assert.deepEqual(clone(list), live(p).map((m) => m.id), `${down}: the id list`);
    assert.deepEqual(ids(naGot), na && na.filter((id) => list.includes(id)), `${down} down: NA`);
    assert.deepEqual(ids(euGot), eu && eu.filter((id) => list.includes(id)), `${down} down: EU`);
  }
});

test('loadStandings: an empty list of all matches is not a board: the ids, then region by region, and both drawn (js/standings.js)', async () => {
  const { p, asked } = served({ all: [] });
  const drawn = {};
  p.set('showRegion', (grid, status, list, region) => { drawn[region] = ids(list); });
  await p.call('loadStandings', 'first');
  assert.deepEqual(asked.slice(0, 2), [`${GAME}?ids=all`, GAME]);
  const all = live(p).map((m) => m.id);
  assert.deepEqual(drawn, { NA: all.filter((id) => id.startsWith('1-')), EU: all.filter((id) => id.startsWith('2-')) });
});

// A region the game's list left out (a relink settling), outside the 15 min window, is not on the board;
// the cycle that follows reads the game for it, whatever the copy says of the matches in hand.
async function cycleAfterGone(gone) {
  const { p, asked, give } = served();
  const full = live(p);
  assert.equal(p.call('regionResetting', 'EU', p.clock.now) || p.call('regionResetting', 'NA', p.clock.now), false, 'control: outside the window');
  const drawn = [];
  p.set('showRegion', (grid, status, list, region) => { if (list) drawn.push([region, ids(list)]); });
  give(full.filter((m) => m.id[0] !== gone));
  await p.call('loadStandings', 'first');
  drawn.length = 0;
  const left = full.filter((m) => m.id[0] !== gone);
  p.call('latestSummaryLearn', Object.fromEntries(left.map((m) => [m.id, { start: Date.parse(m.start_time),
    score: ['red', 'blue', 'green'].reduce((n, c) => n + m.scores[c], 0), at: (p.clock.now - 10e3) / 1000 }])));
  p.set('fetchOwnApi', async () => { throw new Error('the summary is in hand'); });
  give(full);
  asked.length = 0;
  await p.call('loadStandings', 'cycle');
  return { asked, drawn, full };
}

test('loadStandings: a region the first load found empty has no match in hand, so the cycle reads the game though the copy is fresh (js/standings.js)', async () => {
  for (const [gone, other] of [['2', 'NA'], ['1', 'EU']]) {
    const { asked, drawn, full } = await cycleAfterGone(gone);
    assert.deepEqual(asked, [`${GAME}?ids=all`], `${gone} gone: the game's list`);
    const back = Object.fromEntries(drawn);
    assert.deepEqual(back[gone === '2' ? 'EU' : 'NA'], ids(full.filter((m) => m.id[0] === gone)), `${gone} gone: drawn again`);
    assert.ok(back[other], `${other} drawn`);
  }
});

test('loadStandings: every region in hand, the fresh copy draws the cycle and the game is not read (js/standings.js)', async () => {
  const { p, asked, give } = served();
  const full = live(p);
  give(full);
  p.set('showRegion', () => {});
  await p.call('loadStandings', 'first');
  p.call('latestSummaryLearn', Object.fromEntries(full.map((m) => [m.id, { start: Date.parse(m.start_time),
    score: ['red', 'blue', 'green'].reduce((n, c) => n + m.scores[c], 0), at: (p.clock.now - 10e3) / 1000 }])));
  p.set('fetchOwnApi', async () => { throw new Error('the summary is in hand'); });
  asked.length = 0;
  await p.call('loadStandings', 'cycle');
  assert.deepEqual(asked, []);
});

test('loadStandings: a peek with a region not in hand never reads the game (js/standings.js)', async () => {
  const { p, asked, give } = served();
  const full = live(p);
  p.set('showRegion', () => {});
  give(full.filter((m) => m.id[0] !== '2'));
  await p.call('loadStandings', 'first');
  give(full);
  asked.length = 0;
  await p.call('loadStandings', 'peek');
  assert.deepEqual(asked, [], 'the peek');
});

// showRegion's three answers, read off what it draws, what it says and what it leaves to a new try.
function region(p, list, label = 'EU') {
  const seen = { drawn: null, said: null, again: [] };
  p.set('renderStandingsRegion', (grid, m) => { seen.drawn = ids(m); });
  p.set('paintGuildFound', () => {});
  p.set('markAfterRepaint', () => {});
  p.set('clearSkeleton', () => {});
  p.set('setStandingsStatus', (el, synced, text) => { seen.said = synced ? 'synced' : text; });
  p.ctx.__failed = seen.again;
  p.ctx.__list = list;
  p.run(`showRegion({}, {}, __list, '${label}', 0, __failed)`);
  seen.again = seen.again.map((f) => f.label);
  return seen;
}

test('showRegion: a failed region (null) draws nothing and is asked again; an empty one is said and not asked again (js/standings.js)', () => {
  const p = fresh();
  assert.deepEqual(region(p, null), { drawn: null, said: null, again: ['EU standings'] });
  assert.deepEqual(region(p, []), { drawn: [], said: "Couldn't load EU standings.", again: [] });
  const one = live(p).filter((m) => m.id.startsWith('2-'));
  assert.deepEqual(region(p, one), { drawn: ids(one), said: 'synced', again: [] });
});

test('showRegion: right after the region\'s reset, an empty answer leaves the table up and is asked again (js/standings.js)', () => {
  const p = fresh();
  p.clock.now = p.call('lastResetOf', 'EU', p.clock.now) + 7 * 24 * 60 * MIN + 3 * MIN;
  p.set('resetEU', null);
  assert.equal(p.call('regionResetting', 'EU', p.clock.now), true, 'the region resetting');
  assert.deepEqual(region(p, []), { drawn: null, said: null, again: ['EU standings'] });
  // The week come: the status is written over the "Trying again…" of the reads before.
  const one = matches.filter((m) => m.id.startsWith('2-'));
  assert.deepEqual(region(p, one), { drawn: ids(one), said: 'synced', again: [] });
});

test('showRegion: right after the reset, a region left out and filled with nothing but the week that ended is drawn, not said synced, and asked again (js/standings.js)', () => {
  const p = fresh();
  const na = matches.filter((m) => m.id[0] === '1');
  p.clock.now = p.call('lastResetOf', 'NA', p.clock.now) + 7 * 24 * 60 * MIN + 3 * MIN;
  p.run("shortSince.set('NA', lastResetOf('NA', Date.now()))");
  assert.ok(na.every((m) => !p.call('matchIsLive', m)), 'the week ended');
  assert.deepEqual(region(p, na, 'NA'), { drawn: ids(na), said: null, again: ['NA standings'] });
  const turned = { ...na[0], end_time: new Date(p.clock.now + MIN).toISOString() };
  assert.deepEqual(region(p, [turned, ...na.slice(1)], 'NA'), { drawn: ids(na), said: 'synced', again: [] }, 'one tier of it live');
});

// The extra tries after a failed load (js/standings.js planStandingsRetry), read off what each failed board says.
function retrying(used) {
  const p = fresh();
  const said = [];
  const due = [];
  p.ctx.setTimeout = (fn, ms) => { due.push(ms); return 0; };
  p.ctx.setInterval = () => 0;
  p.run('Math.random = () => 0');
  p.set('paintRetryStatus', (el, spoken, visible) => { said.push(visible); });
  p.set('standingsFailed', [{ el: {}, label: 'NA standings', region: 'NA' }]);
  p.set('standingsExtraUsed', used);
  p.call('planStandingsRetry');
  return { said, due };
}

test('planStandingsRetry: each window\'s try is timed at its start with the random at 0; with both spent, it says a few minutes and times nothing (js/standings.js)', () => {
  assert.deepEqual(retrying(0), { said: ["Couldn't load standings. Trying again in 5 s…"], due: [5000] });
  assert.deepEqual(retrying(1), { said: ["Couldn't load standings. Trying again in 15 s…"], due: [15000] });
  assert.deepEqual(retrying(2), { said: ["Couldn't load NA standings. It will try again in a few minutes."], due: [] });
});

// A relink's mixed list: last week's ended tier and this week's both hold the team, and the game asked again still
// gives last week's.
test('loadStandings: a team in an ended match and in a running one is found in the running one (js/standings.js)', async () => {
  const running = clone(matches.find((m) => m.id === '1-1'));
  for (const newerFirst of [true, false]) {
    const { p } = served();
    const ended = { ...clone(running), id: '1-2', end_time: new Date(p.clock.now - MIN).toISOString(),
      start_time: new Date(Date.parse(running.start_time) - 7 * 24 * 60 * MIN).toISOString() };
    p.ctx.__serve = async () => clone(newerFirst ? [running, ended] : [ended, running]);
    p.set('showRegion', () => {});
    await p.call('loadStandings', 'first');
    assert.equal(p.run('teamToMatchId').get(p.call('matchTeamId', running, 'red')), '1-1', `newer first: ${newerFirst}`);
  }
});
