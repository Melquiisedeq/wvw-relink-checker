// The guild search's rules (js/search.js lookUp, recentGuilds, rememberGuild; js/api.js getGuildInfo)
// with the game answered by a stand-in fetch: what each answer says on the card, what is kept
// between two Checks, and the list of guilds shown under the field.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { MIN, fresh, loadPage, recordedAt, openMatch, clone } from './harness.mjs';

const GAME = 'https://api.guildwars2.com/v2/';
const ID = '11111111-2222-3333-4444-555555555555';
const NAME = 'Some Guild';
const SEARCH = `${GAME}guild/search?name=${encodeURIComponent(NAME)}`;
const GUILD = `${GAME}guild/${ID}`;
const NOT_FOUND = 'Not found. Check the exact in-game name.';
const SILENT = "The game isn't answering.";
const RECENT = 'wvw-relink-checker:recent-guilds';

// The page with the game behind a stand-in fetch: `routes` maps an address to [status, body],
// 'net' (the connection dropping) or a function of the read's count. An address it does not hold
// drops too. The waits between tries return at once; the request deadline never fires.
function game(routes) {
  const p = fresh();
  const reads = new Map();
  p.ctx.AbortController = AbortController;
  p.ctx.setTimeout = (fn, ms) => { if (ms < 10000) fn(); return 0; };
  p.ctx.fetch = async (url) => {
    reads.set(url, (reads.get(url) || 0) + 1);
    let a = routes[url];
    if (typeof a === 'function') a = a(reads.get(url));
    if (!a || a === 'net') throw new (p.run('TypeError'))('Failed to fetch');
    const [status, body] = a;
    return { status, ok: status >= 200 && status < 300, headers: { get: () => null }, json: async () => body };
  };
  return { p, reads: (url) => reads.get(url) || 0, lookUp: (name) => p.call('lookUp', name).then(clone) };
}

const team = Number(openMatch.all_worlds.red.find((n) => n >= 10000));
const tables = (na = {}) => ({ [`${GAME}wvw/guilds/na`]: [200, na], [`${GAME}wvw/guilds/eu`]: [200, {}] });
const found = (over = {}) => ({
  ...tables({ [ID]: team }),
  [SEARCH]: [200, [ID]],
  [GUILD]: [200, { id: ID, name: NAME, tag: 'SG' }],
  ...over,
});

test('lookUp: each way the game fails is said in one short phrase, never the technical message (js/search.js)', async () => {
  const cases = {
    '429 on the name search, after the retries': [found({ [SEARCH]: [429, null] }), { error: SILENT, retry: true }],
    '503 on the name search, after the retries': [found({ [SEARCH]: [503, null] }), { error: SILENT, retry: true }],
    'the connection dropping on every try': [found({ [SEARCH]: 'net' }), { error: SILENT, retry: true }],
    'the guild in the wrong shape': [found({ [GUILD]: [200, { unexpected: true }] }), { error: SILENT, retry: true }],
    'an unknown name': [found({ [SEARCH]: [200, []] }), { error: NOT_FOUND }],
    'a 404 on the guild id': [found({ [GUILD]: [404, null] }), { error: NOT_FOUND }],
    'a guild with no link': [found({ ...tables({}) }), { error: `${NAME} has no WvW team yet.` }],
    'the guild tables failing': [found({ [`${GAME}wvw/guilds/na`]: [503, null] }), { error: "Couldn't load WvW data. The connection may be slow.", retry: true }],
  };
  for (const [name, [routes, want]] of Object.entries(cases)) {
    const g = game(routes);
    assert.deepEqual(await g.lookUp(NAME), want, name);
  }
});

test('lookUp: the connection back, the same name asks the game again and finds the guild (js/search.js)', async () => {
  const g = game(found({ [SEARCH]: (n) => (n <= 3 ? 'net' : [200, [ID]]) }));
  assert.equal((await g.lookUp(NAME)).error, SILENT);
  assert.equal(g.reads(SEARCH), 3, 'the first Check: a try and its two retries');
  assert.equal((await g.lookUp(NAME)).guild, NAME, 'Try again asks again');
  assert.equal(g.reads(SEARCH), 4);
});

test('getGuildInfo: a 404 is kept against the id, the second Check reads nothing and says the same (js/api.js)', async () => {
  const g = game(found({ [GUILD]: [404, null] }));
  assert.equal((await g.lookUp(ID)).error, NOT_FOUND);
  assert.equal(g.reads(GUILD), 1, 'a 404 is not retried');
  assert.equal((await g.lookUp(ID)).error, NOT_FOUND);
  assert.equal(g.reads(GUILD), 1, 'the second Check, from the cache');
});

// The game's 404 for a guild carries no CORS header, so the browser reports it as a dropped connection.
test('lookUp: a pasted ID whose read drops is not found when the guild tables, read in this search, do not have it (js/search.js)', async () => {
  const NA = `${GAME}wvw/guilds/na`;
  const g = game(found({ ...tables({}), [GUILD]: 'net' }));
  assert.deepEqual(await g.lookUp(ID), { error: NOT_FOUND });
  assert.equal(g.reads(NA), 1, 'the tables this search read are not read again');
  g.p.clock.now += MIN;
  assert.deepEqual(await g.lookUp(ID.toLowerCase()), { error: NOT_FOUND }, 'the second Check, the tables kept from the first');
  assert.equal(g.reads(NA), 2, 'read anew: a kept table says nothing of the connection');

  const silent = { error: SILENT, retry: true };
  const cases = {
    'an ID the tables have': [found({ [GUILD]: 'net' }), ID],
    'one they have, typed in small letters': [tables({ 'ABCDEFAB-2222-3333-4444-555555555555': team }), 'abcdefab-2222-3333-4444-555555555555'],
    'a name the search knew': [found({ ...tables({}), [GUILD]: 'net' }), NAME],
    'a 429': [found({ ...tables({}), [GUILD]: [429, null] }), ID],
  };
  for (const [name, [routes, asked]] of Object.entries(cases)) assert.deepEqual(await game(routes).lookUp(asked), silent, name);

  for (const [again, why] of [['net', 'the tables failing too: the connection, not the ID'], [[200, { [ID]: team }], 'the tables read anew have it']]) {
    const g = game(found({ ...tables({}), [GUILD]: 'net', [NA]: (n) => (n === 1 ? [200, {}] : again) }));
    await g.lookUp(ID);
    g.p.clock.now += MIN;
    assert.deepEqual(await g.lookUp(ID), silent, why);
  }
});

test('getGuildInfo: a 429 is not kept against the id, the next Check asks again (js/api.js)', async () => {
  const g = game(found({ [GUILD]: (n) => (n <= 3 ? [429, null] : [200, { id: ID, name: 'Check Page Guild', tag: 'CPG' }]) }));
  assert.equal((await g.lookUp(ID)).error, SILENT);
  assert.equal(g.reads(GUILD), 3);
  assert.equal((await g.lookUp(ID)).guild, 'Check Page Guild', 'the guild known after the 429');
  assert.equal(g.reads(GUILD), 4);
});

test('lookUp: found on a live week, its team, tier, region and rivals; the game\'s spelling, not what was typed (js/search.js)', async () => {
  const typed = NAME.toLowerCase();
  const g = game(found({ [`${GAME}guild/search?name=${encodeURIComponent(typed)}`]: [200, [ID]] }));
  g.p.set('getMatchForTeam', async () => clone(openMatch));
  const out = await g.lookUp(typed);
  const color = g.p.call('colorForTeam', openMatch, team);
  const rivals = ['red', 'blue', 'green'].filter((c) => c !== color)
    .map((c) => ({ color: c, name: g.p.call('getTeamName', g.p.call('matchTeamId', openMatch, c)) }));
  assert.deepEqual(out, { ok: true, guild: NAME, teamId: team, team: g.p.call('getTeamName', team), region: 'NA',
    color, tier: openMatch.id.split('-')[1], opp: rivals });
});

test('lookUp: a week the page only remembers, or one that ended, says the team and region, no tier nor rivals (js/search.js)', async () => {
  const remembered = { ...clone(openMatch), fromMemory: true };
  const ended = { ...clone(openMatch), end_time: new Date(recordedAt - 60000).toISOString() };
  for (const [name, m] of [['remembered', remembered], ['ended', ended]]) {
    const g = game(found());
    g.p.set('getMatchForTeam', async () => m);
    const out = await g.lookUp(NAME);
    assert.equal(out.team, g.p.call('getTeamName', team), name);
    assert.equal(out.region, 'NA', name);
    assert.equal(out.tier, '', name);
    assert.deepEqual(out.opp, [], name);
  }
});

// ---- The guilds listed under the field -----------------------------------------
const page = (kept) => {
  const p = loadPage(recordedAt, { storage: kept === undefined ? {} : { [RECENT]: kept } });
  const run = (code) => clone(p.run(code));
  return { ...p, recent: () => run('recentGuilds()'), remember: (n) => p.run(`rememberGuild(${JSON.stringify(n)})`) };
};

test('recentGuilds: a broken list is read as empty, or as the names it holds (js/search.js)', () => {
  for (const [kept, read] of [['{not json', []], ['{"a":"Kept"}', []], ['[1,"Kept",null]', ['Kept']], [undefined, []]]) {
    assert.deepEqual(page(kept).recent(), read, String(kept));
  }
  const p = page('[1,"Kept",null]');
  p.remember('Found');
  assert.deepEqual(p.recent(), ['Found', 'Kept'], 'the search after it still kept');
});

test('rememberGuild: newest first, a name once whatever its case, eight at most (js/search.js)', () => {
  const before = ['kept guild', ...[2, 3, 4, 5, 6, 7, 8, 9].map((n) => `Guild ${n}`)];
  const p = page(JSON.stringify(before));
  assert.deepEqual(p.recent(), before.slice(0, 8), 'read back, eight at most');
  p.remember('Kept Guild');
  assert.deepEqual(p.recent(), ['Kept Guild', ...before.slice(1, 8)]);
  assert.deepEqual(JSON.parse(p.ctx.localStorage.getItem(RECENT)), ['Kept Guild', ...before.slice(1, 8)], 'and kept so');
  p.remember('New Guild');
  assert.deepEqual(JSON.parse(p.ctx.localStorage.getItem(RECENT)), ['New Guild', 'Kept Guild', ...before.slice(1, 7)],
    'a ninth name pushes the oldest out of what is kept');
});

test('the old pasted list of guilds is deleted when the page loads (js/search.js)', () => {
  const p = loadPage(recordedAt, { storage: { 'wvw-relink-checker:guilds': 'An Old Pasted List' } });
  assert.equal(p.ctx.localStorage.getItem('wvw-relink-checker:guilds'), null);
});

test('recentGuildStep: the arrows walk the list round and round, from the first or the last (js/search.js)', () => {
  const step = (marked, count, down) => fresh().call('recentGuildStep', marked, count, down);
  assert.equal(step(-1, 8, true), 0, 'down with none marked: the first');
  assert.equal(step(-1, 8, false), 7, 'up with none marked: the last');
  assert.equal(step(7, 8, true), 0, 'down from the last: round to the first');
  assert.equal(step(0, 8, false), 7, 'up from the first: round to the last');
  assert.equal(step(3, 8, true), 4);
  assert.equal(step(3, 8, false), 2);
  assert.equal(step(0, 1, true), 0, 'one name: it stays');
});

test('crestHoleLayers: the crest layer is cut by two soft bands round each line of text, none for an empty box (js/search.js)', () => {
  const hole = (rects) => fresh().call('crestHoleLayers', rects, { left: 100, top: 50 }).map((l) => [...l]);
  assert.equal(hole([]).length, 1, 'no text: the full layer alone');
  const layers = hole([{ left: 120, top: 70, width: 40, height: 10 }, { left: 0, top: 0, width: 0, height: 12 }, { left: 0, top: 0, width: 5, height: 0 }]);
  assert.equal(layers.length, 3, 'the full layer and two bands for the one line with an area');
  assert.deepEqual(layers[0], ['linear-gradient(#000 0 0)', '100% 100%', '0 0']);
  // The line's box is 2 px wider on each side; the across band is 8 px wider on each side, the up-and-down one 5 px taller on each side.
  assert.deepEqual(layers[1].slice(1), ['60.0px 14.0px', '10.0px 18.0px'], 'across: the box plus the feather, at the line minus the feather');
  assert.deepEqual(layers[2].slice(1), ['44.0px 24.0px', '18.0px 13.0px'], 'up and down');
});

test('cleanWhenParts: the card is cleaned once every animation of the parts has ended, and not before (js/search.js)', async () => {
  const p = fresh();
  const settled = [];
  const make = (name) => {
    let end;
    const a = { effect: { target: { closest: (s) => (s === '.answer-fx-part' ? {} : null) } }, finished: new Promise((r) => { end = r; }) };
    settled.push([name, end]);
    return a;
  };
  const removed = [];
  const card = {
    getAnimations: () => [make('crest'), make('run'), { effect: { target: { closest: () => null } }, finished: new Promise(() => {}) }],
    querySelectorAll: () => [{ remove: () => removed.push('part') }, { remove: () => removed.push('part') }],
    classList: { remove: (...c) => removed.push(c.join(' ')) },
  };
  p.ctx.__card = card;
  p.ctx.__mark = { isConnected: true };
  p.run('cleanWhenParts(__card, __mark)');
  settled[0][1]();
  await new Promise((r) => setImmediate(r));
  assert.deepEqual(removed, [], 'one animation still running: nothing removed');
  settled[1][1]();
  await new Promise((r) => setImmediate(r));
  assert.deepEqual(removed, ['part', 'part', 'answer-fx answer-fx-play'], 'all done: the parts and the classes go (an animation outside the parts is not waited for)');
  p.ctx.__mark = { isConnected: false };
  removed.length = 0;
  settled.length = 0;
  p.run('cleanWhenParts(__card, __mark)');
  settled.forEach(([, end]) => end());
  await new Promise((r) => setImmediate(r));
  assert.deepEqual(removed, [], 'a card already gone or replaced is left alone');
});
