// The favorite guild (js/favorite.js): what is believed of the stored mark, which card is lit and when none is, when
// its team is asked for again and what erases the mark, and which picture the card carries. What is seen of it:
// tests/e2e/standings-favorite.spec.mjs.
import test from 'node:test';
import assert from 'node:assert/strict';
import { MIN, clone, fresh, openMatch, recordedAt, stubDom, weekBody } from './harness.mjs';

const GAME = 'https://api.guildwars2.com/v2/';
const ID = 'AAAAAAAA-0000-4000-8000-000000000220';
const OTHER = 'BBBBBBBB-0000-4000-8000-000000000220';
const DAY = 24 * 60 * MIN;
const NOW = recordedAt;
const worldOf = (m, c) => String(m.all_worlds[c].find((n) => n >= 10000));
const week = (from, to, id = openMatch.id) => weekBody(openMatch, id, NOW + from, NOW + to);
const markOf = (over = {}) => ({ id: ID, name: 'Lanterns', teamId: worldOf(openMatch, 'blue'), askedAt: NOW - MIN, ...over });

test('favoriteFrom: only what this page writes is believed; anything bent is no favorite (js/favorite.js)', () => {
  const p = fresh();
  const read = (kept) => clone(p.call('favoriteFrom', typeof kept === 'string' ? kept : JSON.stringify(kept)));
  assert.deepEqual(read(markOf()), markOf());
  assert.deepEqual(read(markOf({ id: ID.toLowerCase(), extra: 1 })), markOf(), 'the tables\' keys are capitals');
  assert.deepEqual(read(markOf({ askedAt: NOW + 1 })), markOf({ askedAt: 0 }), 'the device\'s clock was set back: kept, its team to be asked for');
  const bent = {
    'not JSON': '{', 'empty': '', 'null': 'null', 'a number': '7',
    'an id that is an address': markOf({ id: '../../x' }), 'no id': markOf({ id: undefined }),
    'an empty name': markOf({ name: ' ' }), 'a name too long': markOf({ name: 'x'.repeat(65) }), 'a name not text': markOf({ name: ['x'] }),
    'a team not digits': markOf({ teamId: '11x' }), 'a team as a number': markOf({ teamId: 11005 }),
    'asked as text': markOf({ askedAt: String(NOW) }),
  };
  for (const [what, kept] of Object.entries(bent)) assert.equal(read(kept), null, what);
});

test('favoriteCard: the team\'s own card by its id, and none while the team in hand may be the last week\'s (js/favorite.js)', () => {
  const lit = (mark, matches, { notice = 0, lead = 0 } = {}) => {
    const p = fresh();
    p.set('teamsNoticeUpAt', notice);
    p.set('steadyClockLead', lead);
    return clone(p.call('favoriteCard', mark, matches));
  };
  const live = week(-2 * DAY, 5 * DAY);
  const card = { matchId: openMatch.id, color: 'blue' };
  assert.deepEqual(lit(markOf(), [live]), card);
  assert.equal(lit(markOf({ teamId: '99999' }), [live]), null, 'a team in no match');
  assert.equal(lit(markOf({ askedAt: NOW - 3 * DAY }), [live]), null, 'asked before the week began');
  assert.deepEqual(lit(markOf({ askedAt: NOW - 2 * DAY + MIN }), [live]), card, 'asked just after the start: lit while it is asked for again');
  assert.equal(lit(markOf(), [live], { notice: NOW }), null, 'asked before the teams notice went up');
  assert.deepEqual(lit(markOf({ askedAt: NOW }), [live], { notice: NOW }), card, 'asked at the notice');
  assert.equal(lit(markOf(), [week(-7 * DAY, -1)]), null, 'a week that ended');
  assert.equal(lit(markOf(), [week(MIN, 7 * DAY)]), null, 'a week yet to begin');
  // A device 10 minutes ahead: asked 9 minutes after the start on its own clock is before it.
  const began = week(0, 7 * DAY);
  assert.equal(lit(markOf({ askedAt: NOW - MIN }), [week(-10 * MIN, 7 * DAY)], { lead: 10 * MIN }), null, 'the start is of the game\'s clock');
  // The other region's week began after the ask: the team's own match decides.
  const elsewhere = { ...clone(began), id: '2-1', all_worlds: { red: [22001], blue: [22002], green: [22003] }, worlds: { red: 22001, blue: 22002, green: 22003 } };
  assert.deepEqual(lit(markOf(), [live, elsewhere]), card, 'the other region\'s reset');
});

// A page with the mark held, the board and the answers of the game in `routes`; `run` waits for one renewFavorite.
function asking(routes, { mark = markOf({ askedAt: NOW - 3 * DAY }), matches = [week(-2 * DAY, 5 * DAY)] } = {}) {
  const p = fresh();
  const reads = {};
  p.ctx.AbortController = AbortController;
  p.ctx.setTimeout = (fn, ms) => { if (ms < 10000) fn(); return 0; };
  p.ctx.fetch = async (url) => {
    reads[url] = (reads[url] || 0) + 1;
    const a = routes[url];
    if (!a || a === 'net') throw new (p.run('TypeError'))('Failed to fetch');
    return { status: a[0], ok: a[0] === 200, headers: { get: () => null }, json: async () => a[1] };
  };
  const seen = { painted: 0 };
  p.set('paintFavorite', () => { seen.painted++; });
  p.ctx.document = { visibilityState: 'visible' };
  p.run('liveBoards').set('NA', { matches });
  p.call('holdFavorite', mark);
  const tables = `${GAME}wvw/guilds/na`;
  return { p, seen, tables: () => reads[tables] || 0, run: () => p.call('renewFavorite'),
    held: () => clone(p.run('favorite && favorite.mark')),
    later: (ms) => { p.clock.now += ms; } };
}
const NA = `${GAME}wvw/guilds/na`, EU = `${GAME}wvw/guilds/eu`;
const listed = (na) => ({ [NA]: [200, na], [EU]: [200, {}] });
const ownGuild = `${GAME}guild/${ID}`, otherGuild = `${GAME}guild/${OTHER}`;
const TTL = 61 * MIN;   // past the table's own keeping and the longest wait

// Not asked again a moment before each wait is over, and asked when it is.
async function paced(g, waits) {
  for (const wait of waits) {
    const had = g.tables();
    g.later(wait * MIN - 1);
    await g.run();
    assert.equal(g.tables(), had, `not before ${wait} min`);
    g.later(1);
    await g.run();
    assert.equal(g.tables(), had + 1, `at ${wait} min`);
  }
}

test('paintFavorite: the highlights are painted after a slide of the cards started in the same drawing (js/favorite.js)', async () => {
  const p = fresh();
  const order = [];
  p.ctx.queueMicrotask = queueMicrotask;
  p.set('paintHighlights', () => { order.push('highlights'); });
  queueMicrotask(() => order.push('slide'));
  p.call('paintFavorite');
  await null;
  assert.deepEqual(order, ['slide', 'highlights']);
});

test('renewFavorite: a team out of date is asked for once, by the guild\'s id, and one in date is not (js/favorite.js)', async () => {
  const team = Number(worldOf(openMatch, 'red'));
  const g = asking(listed({ [ID]: team, [OTHER]: 1 }));
  await Promise.all([g.run(), g.run()]);
  assert.equal(g.tables(), 1, 'two calls at once, one question');
  assert.deepEqual(g.held(), markOf({ teamId: String(team), askedAt: NOW }));
  assert.equal(g.seen.painted, 1);
  g.later(TTL);
  await g.run();
  assert.equal(g.tables(), 1, 'in date: not asked again');
  const early = asking(listed({ [ID]: team }), { matches: [week(MIN, 7 * DAY)] });
  await early.run();
  assert.equal(early.tables(), 0, 'a week yet to begin asks for nothing');
});

test('renewFavorite: a team read in the week\'s first hour is asked for once more when the hour is over (js/favorite.js)', async () => {
  const na = { [ID]: Number(worldOf(openMatch, 'blue')) };
  const g = asking(listed(na), { matches: [week(0, 7 * DAY)] });
  await g.run();
  na[ID] = Number(worldOf(openMatch, 'red'));
  g.later(60 * MIN - 1);
  await g.run();
  assert.equal(g.tables(), 1, 'in the hour');
  g.later(1);
  await g.run();
  assert.equal(g.held().teamId, worldOf(openMatch, 'red'), 'the old team does not hold all week');
  g.later(DAY);
  await g.run();
  assert.equal(g.tables(), 2, 'once');
});

test('renewFavorite: out of the tables, each try downloads a new one, not the kept copy, up to an hour apart (js/favorite.js)', async () => {
  const na = { [OTHER]: 1 };
  const g = asking({ ...listed(na), [ownGuild]: [200, { id: ID, name: 'Lanterns', tag: 'L' }] });
  await g.run();
  await paced(g, [1, 2, 4, 8, 16, 32, 60, 60]);
  na[ID] = Number(worldOf(openMatch, 'red'));
  await paced(g, [60]);
  assert.equal(g.held().teamId, worldOf(openMatch, 'red'));
});

test('renewFavorite: not with the tab hidden, and what is learned of a mark no longer held does not touch the new one (js/favorite.js)', async () => {
  const g = asking({ ...listed({ [OTHER]: 1 }), [ownGuild]: [404, null] });
  g.p.ctx.document.visibilityState = 'hidden';
  await g.run();
  assert.equal(g.tables(), 0, 'hidden');
  g.p.ctx.document.visibilityState = 'visible';
  await g.run();
  g.later(TTL);
  const going = g.run();   // the second read that does not know the guild
  const next = markOf({ id: OTHER });
  g.p.call('holdFavorite', next);
  await going;
  assert.deepEqual(g.held(), next);
});

test('renewFavorite: a failure waits longer each time, up to a limit, and a new reason asks at once (js/favorite.js)', async () => {
  const g = asking({ [NA]: [404, null], [EU]: [404, null] });
  await g.run();
  await paced(g, [1, 2, 4, 8, 10, 10]);
  g.later(1);
  g.p.set('teamsNoticeUpAt', g.p.clock.now);
  await g.run();
  assert.equal(g.tables(), 8, 'the notice is a new reason');
});

test('renewFavorite: a guild the game does not know erases its mark at the second read in a row; any other failure keeps it (js/favorite.js)', async () => {
  const cases = {
    'a 404, twice': [{ [ownGuild]: [404, null] }, 2, false],
    'one 404': [{ [ownGuild]: [404, null] }, 1, true],
    'dropped while another guild answers, twice': [{ [ownGuild]: 'net', [otherGuild]: [200, { id: OTHER, name: 'x' }] }, 2, false],
    'the network down': [{ [ownGuild]: 'net', [otherGuild]: 'net' }, 3, true],
    'a 503': [{ [ownGuild]: [503, null] }, 3, true],
    'known, with no team': [{ [ownGuild]: [200, { id: ID, name: 'Lanterns' }] }, 3, true],
  };
  for (const [what, [routes, times, kept]] of Object.entries(cases)) {
    const g = asking({ ...listed({ [OTHER]: 1 }), ...routes });
    for (let i = 0; i < times; i++) { await g.run(); g.later(TTL); }
    assert.equal(!!g.held(), kept, what);
  }
  // Unknown, known, unknown: never two in a row.
  const routes = { ...listed({ [OTHER]: 1 }) };
  const g = asking(routes);
  for (const a of [[404, null], [200, { id: ID, name: 'Lanterns' }], [404, null]]) { routes[ownGuild] = a; await g.run(); g.later(TTL); }
  assert.ok(g.held(), 'a read in between starts the count again');
});

test('favoritePictureOf and favoriteShield: nothing drawn when the catalogue did not come, and the tag is text (js/favorite.js)', () => {
  const p = fresh();
  stubDom(p);
  assert.equal(p.call('favoritePictureOf', { emblem: { background: { id: 1 } } }, []), null);
  const letters = (tag) => p.call('favoriteShield', tag).kids.at(-1);
  assert.equal(letters('<b>xy').textContent, '<b>x', 'text, four letters at most');
  for (const none of ['', undefined, null]) assert.equal(letters(none).textContent, '', 'no tag');
});

test('getWvwMaps: a table older than `since` is asked for again, and one on its way is shared by whoever it serves (js/api.js)', async () => {
  const p = fresh();
  let asks = 0;
  const waiting = [];
  p.set('fetchJson', (url) => { if (url === NA) asks++; return new Promise((ok) => waiting.push(ok)); });
  const arrive = (n, table) => waiting.splice(0, n).forEach((ok) => ok(table));
  const first = p.call('getWvwMaps');
  const second = p.call('getWvwMaps', NOW);
  assert.equal(asks, 1, 'two at once, one download');
  p.clock.now += 1000;
  const newer = p.call('getWvwMaps', NOW + 1);
  assert.equal(asks, 2, 'the one on its way is older than asked');
  assert.equal(waiting.length, 4);
  const late = waiting.splice(0, 2);
  arrive(2, { new: 1 });
  assert.equal((await newer).askedAt, NOW + 1000);
  late.forEach((ok) => ok({ old: 1 }));
  assert.equal((await first).askedAt, NOW);
  assert.equal(await first, await second);
  assert.equal((await p.call('getWvwMaps')).askedAt, NOW + 1000, 'the older one, arriving last, does not take its place');
  assert.equal(asks, 2, 'kept');
  p.call('getWvwMaps', NOW + 1001);
  assert.equal(asks, 3, 'kept, but older than asked');
});
