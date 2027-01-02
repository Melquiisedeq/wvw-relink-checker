// The guild search's rules (js/search.js lookUp, recentGuilds, rememberGuild; js/api.js getGuildInfo)
// with the game answered by a stand-in fetch: what each answer says on the card, what is kept
// between two Checks, and the list of guilds shown under the field.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fresh, loadPage, recordedAt, openMatch, clone, dummy, stubDom, stubEl, timers } from './harness.mjs';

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

// The game's 404 for a guild carries no CORS header, and neither does its 500: the browser reports both as a dropped connection.
test('lookUp: a pasted ID whose read drops is not found only when the address answers for a guild the tables have (js/search.js)', async () => {
  const KNOWN = 'ABCDEFAB-2222-3333-4444-555555555555';
  const known = [200, { id: KNOWN, name: 'Known Guild', tag: 'KG' }];
  const over = { ...tables({ [KNOWN]: team }), [GUILD]: 'net', [`${GAME}guild/${KNOWN}`]: known };
  assert.deepEqual(await game(found(over)).lookUp(ID), { error: NOT_FOUND });
  const onlyEu = { ...over, ...tables({}), [`${GAME}wvw/guilds/eu`]: [200, { [KNOWN]: team }] };
  assert.deepEqual(await game(found(onlyEu)).lookUp(ID), { error: NOT_FOUND }, 'the known guild taken from the EU table');

  const silent = { error: SILENT, retry: true };
  const cases = {
    'the connection gone after the tables, or the address answering 500': [{ ...over, [`${GAME}guild/${KNOWN}`]: 'net' }, ID],
    'no guild in the tables to ask about': [{ ...over, ...tables({}) }, ID],
    'an ID the tables have': [{ ...over, ...tables({ [KNOWN]: team, [ID]: team }) }, ID],
    'one they have, typed in small letters': [{ ...over, [`${GAME}guild/${KNOWN}`]: 'net' }, KNOWN.toLowerCase()],
    'a name the search knew': [over, NAME],
    'a 429': [{ ...over, [GUILD]: [429, null] }, ID],
  };
  for (const [name, [routes, asked]] of Object.entries(cases)) assert.deepEqual(await game(found(routes)).lookUp(asked), silent, name);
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
  assert.deepEqual(out, { ok: true, id: ID, askedAt: g.p.run('wvwMapCachedAt'), guild: NAME, teamId: team, team: g.p.call('getTeamName', team), region: 'NA',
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

// ---- The card kept up to date ----------------------------------------------------
const MIN = 60000;
// The card of a team on a week that ends in an hour, asked at recordedAt; `answers` is what each renewal gets.
function onScreen(over = {}) {
  const p = fresh();
  const o = { ok: true, guild: NAME, teamId: team, team: 'Old Team', region: 'NA', color: 'red', tier: '4', opp: [{ color: 'blue', name: 'Rival' }] };
  const t = { p, o, asked: [], painted: [], answers: [] };
  p.ctx.document = { visibilityState: 'visible', querySelectorAll: () => [] };
  p.ctx.watchWeekEnd = () => {};
  p.ctx.repaintAnswer = (said) => t.painted.push(clone(said));
  p.ctx.lookUp = async (id, held) => {
    t.asked.push((p.clock.now - recordedAt) / MIN);
    held.ends = new Date(recordedAt + 8 * 24 * 60 * MIN).toISOString();
    return t.answers.length ? t.answers.shift() : { error: SILENT, retry: true };
  };
  p.set('shownAnswer', { id: ID, askedAt: recordedAt, ends: new Date(recordedAt + 60 * MIN).toISOString(), o: { ...o, ...over },
    why: '0|', wait: MIN, nextAt: recordedAt + MIN, busy: false });
  t.at = async (min) => { p.clock.now = recordedAt + min * MIN; await p.call('renewAnswer'); };
  t.notice = (min) => { p.clock.now = recordedAt + min * MIN; p.run('teamsNoticeUpAt = Date.now()'); };
  t.card = () => clone(p.run('shownAnswer.o'));
  return t;
}

test('the card: asked again only when out of date, at once for a new reason and then 1, 2, 4, 8, 10 minutes apart (js/search.js)', async () => {
  const t = onScreen();
  for (const m of [0, 5, 59]) await t.at(m);
  assert.deepEqual(t.asked, [], 'in its week, with a tier, no notice: nothing');
  for (let m = 60; m <= 95; m++) await t.at(m);
  assert.deepEqual(t.asked, [60, 61, 63, 67, 75, 85, 95], 'the week over');
  t.notice(96);
  for (let m = 96; m <= 99; m++) await t.at(m);
  assert.deepEqual(t.asked.slice(7), [96, 97, 99], 'the teams notice is a new reason: at once, from one minute again');
  const early = onScreen();
  early.p.call('holdAnswer', { ...early.o, tier: '' }, { id: ID, askedAt: recordedAt, ends: new Date(recordedAt + 60 * MIN).toISOString() });
  await early.at(0);
  await early.at(1);
  assert.deepEqual(early.asked, [1], 'no tier: a minute after it was asked');
});

test('the card: nothing is asked with the tab hidden or a renewal under way, and an answer for a card gone is dropped (js/search.js)', async () => {
  const t = onScreen();
  t.notice(1);
  t.p.ctx.document.visibilityState = 'hidden';
  await t.at(1);
  assert.deepEqual(t.asked, [], 'hidden');
  t.p.ctx.document.visibilityState = 'visible';
  let answer, calls = 0;
  t.p.ctx.lookUp = () => { calls++; return new Promise((r) => { answer = r; }); };
  const first = t.at(1);
  await t.at(30);
  assert.equal(calls, 1, 'one at a time');
  t.p.run('shownAnswer = null');
  answer({ ...t.o, team: 'New Team' });
  await first;
  assert.deepEqual(t.painted, [], 'closed meanwhile: not drawn');
});

test('the card: a failure or the same team with no tier leaves it; a new answer redraws it, the same one does not (js/search.js)', async () => {
  const t = onScreen();
  t.notice(1);
  t.answers.push({ error: SILENT, retry: true }, { ...t.o, tier: '', opp: [] }, { ...t.o });
  await t.at(1);
  await t.at(2);
  assert.deepEqual(t.painted, []);
  assert.deepEqual(t.card(), t.o, 'still the old card');
  await t.at(4);
  await t.at(30);
  assert.deepEqual(t.asked, [1, 2, 4], 'the same answer is up to date');
  assert.deepEqual(t.painted, [], 'and is not drawn again: the live region would read it');
  const changes = { guild: 'Renamed', team: 'New Team', region: 'EU', tier: '3', color: 'blue', opp: [{ color: 'blue', name: 'Another' }] };
  for (const [field, value] of Object.entries(changes)) {
    const c = onScreen();
    c.notice(1);
    c.answers.push({ ...c.o, [field]: value });
    await c.at(1);
    assert.deepEqual(c.painted, [{ ...c.o, [field]: value }], field);
  }
});

test('the card: a new team with no tier yet is drawn, takes the old mark and strip off the board, and is asked again only after the wait (js/search.js)', async () => {
  const t = onScreen();
  t.notice(1);
  const moved = { ...t.o, teamId: team + 1, team: 'New Team', tier: '', opp: [] };
  t.answers.push(moved);
  await t.at(1);
  await t.at(1.5);
  assert.deepEqual(t.painted, [moved]);
  assert.deepEqual(t.asked, [1]);
  await t.at(2);
  assert.deepEqual(t.asked, [1, 2]);
  // [the strip up, the mark's start, the new team, the mark left]
  for (const [strip, started, teamId, left] of [[false, 0, team + 1, false], [false, 0, team, true],
    [false, 5, team + 1, true], [true, 5, team + 1, false]]) {
    const c = onScreen();
    c.p.run(`found.mark = { name: 'Old Team', started: ${started} }; guildFound = ${strip ? '{}' : 'null'}`);
    c.notice(1);
    // The arrow's own mark, still on its way behind the strip.
    const clock = timers(c.p);
    if (strip) {
      c.p.ctx.setTimeout(() => c.p.run("found.mark = { name: 'Old Team', started: 1 }"), 350);
      c.p.run('found.hitTimer = 1');
    }
    c.answers.push({ ...c.o, teamId, team: 'New Team' });
    await c.at(1);
    clock.run(1000);
    assert.equal(c.p.run('!!found.mark'), left, `mark: strip ${strip}, started ${started}, team ${teamId}`);
    assert.equal(c.p.run("!!guildFound"), false);
  }
});

// The page with the elements the card's own code writes to.
function withElements() {
  const els = { searchAnswer: stubEl('div'), guildInput: stubEl('input'), runBtn: stubEl('button') }, any = dummy();
  els.guildInput.value = 'Another Guild';
  const p = loadPage(recordedAt, { document: new Proxy(any, {
    get: (t, k) => (k === 'getElementById' ? (id) => els[id] || any : k === 'querySelectorAll' ? () => [] : any[k]) }) });
  Object.assign(p.ctx, { dropStrip: () => {}, dropMark: () => {}, paintAnswer: () => {} });
  p.run('shownAnswer = {}');
  return { p, ...els };
}

test('the card: closing it, or a new Check, drops it: nothing renews what left the screen (js/search.js)', () => {
  const closed = withElements().p;
  closed.run('closeAnswer({ detail: 1 })');
  assert.equal(closed.run('shownAnswer'), null, 'closed');
  const { p } = withElements();
  Object.assign(p.ctx, { closePopover: () => {}, fx: () => {}, matchMedia: () => ({ matches: true }), lookUp: () => new Promise(() => {}) });
  p.run('run()');
  assert.equal(p.run('shownAnswer'), null, 'a search under way');
});

test('the card: looked at again with no board drawn, every 30 s at most (js/standings.js watchWeekEnd)', () => {
  const { p } = withElements();
  const delays = [];
  let looks = 0;
  Object.assign(p.ctx, { renewAnswer: () => looks++, setTimeout: (fn, ms) => delays.push(ms) });
  p.run('shownAnswer = null');
  p.run('watchWeekEnd()');
  assert.deepEqual(delays, [], 'no card, no board: no timer');
  p.run('holdAnswer({}, {})');
  assert.deepEqual(delays, [30000]);
  assert.equal(looks, 2);
});

test('the card: redrawn under the keyboard, the focus goes back to the same control without scrolling (js/search.js)', () => {
  const focus = (had, arrow = '') => {
    const { p, searchAnswer } = withElements(), got = [];
    const control = (name, visibility) => ({ style: { visibility }, focus: (how) => got.push([name, how && how.preventScroll]) });
    const controls = { '.search-go': control('search-go', arrow), '.search-close': control('search-close', '') };
    Object.assign(searchAnswer, { contains: () => had !== 'outside', querySelector: (q) => controls[q] });
    p.ctx.document = { activeElement: { className: had } };
    p.run('repaintAnswer({})');
    return got;
  };
  assert.deepEqual(focus('search-go'), [['search-go', true]]);
  assert.deepEqual(focus('search-go', 'hidden'), [['search-close', true]], 'the new card has no arrow');
  assert.deepEqual(focus('search-close'), [['search-close', true]]);
  assert.deepEqual(focus('outside'), [], 'the focus elsewhere stays there');
});

// ---- The answer's arrow to the tier ----------------------------------------------
test('the arrow shows only while the board holds the team in the answer\'s tier, on the live week (js/search.js)', () => {
  const answer = stubEl('div'), any = dummy();
  const p = loadPage(recordedAt, { document: new Proxy(any, {
    get: (t, k) => (k === 'getElementById' ? (id) => (id === 'searchAnswer' ? answer : any) : any[k]) }) });
  p.call = (name, ...args) => { p.ctx.__args = args; return p.run(`${name}(...__args)`); };
  const doc = stubDom(p);
  p.ctx.matchMedia = () => ({ matches: true });
  const color = p.call('colorForTeam', openMatch, team);
  const o = { ok: true, guild: NAME, teamId: team, team: p.call('getTeamName', team), region: 'NA', color, tier: openMatch.id.split('-')[1], opp: [] };
  const over = { ...clone(openMatch), start_time: new Date(recordedAt - 8 * 86400000).toISOString(), end_time: new Date(recordedAt - 60000).toISOString() };
  let drawnIn = [];
  p.ctx.cardOfTeam = (name, id) => (name === o.team && drawnIn.includes(id) ? {} : null);
  // What the cache holds, and the tiers whose cards name the team.
  const board = (kept, ids = [openMatch.id]) => {
    p.run('matchDataCache').set(openMatch.id, kept);
    drawnIn = ids;
    p.call('markAfterRepaint');
  };
  const go = () => answer.querySelector('.search-go');
  const shown = () => go().style.visibility !== 'hidden';

  p.call('paintAnswer', o);
  assert.equal(shown(), false, 'no board yet');
  board(over);
  assert.equal(shown(), false, 'the week that ended, still drawn');
  board(openMatch, ['1-9']);
  assert.equal(shown(), false, 'the team in another tier');
  board(openMatch);
  assert.equal(shown(), true, 'the board turned');
  p.call('paintAnswer', o);
  assert.equal(shown(), true, 'a new answer on the turned board');

  let focused = null;
  answer.querySelector('.search-close').focus = (how) => { focused = how; };
  board(over);
  assert.equal(focused, null, 'the focus elsewhere stays');
  board(openMatch);
  assert.equal(focused, null, 'coming back takes no focus');
  doc.activeElement = go();
  board(openMatch);
  assert.equal(focused, null, 'a repaint that keeps the arrow keeps the focus on it');
  board(over);
  assert.equal(focused?.preventScroll, true, 'the focus on an arrow that goes moves to the close button, the page stays');

  p.call('paintAnswer', { ...o, tier: '' });
  p.call('markAfterRepaint');
  assert.equal(go(), null, 'no tier, no arrow');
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

test('rememberGuild: newest first, a name once whatever its case, thirty at most (js/search.js)', () => {
  const before = ['kept guild', ...Array.from({ length: 30 }, (_, i) => `Guild ${i + 2}`)];
  const p = page(JSON.stringify(before));
  assert.deepEqual(p.recent(), before.slice(0, 30), 'read back, thirty at most');
  p.remember('Kept Guild');
  assert.deepEqual(p.recent(), ['Kept Guild', ...before.slice(1, 30)]);
  assert.deepEqual(JSON.parse(p.ctx.localStorage.getItem(RECENT)), ['Kept Guild', ...before.slice(1, 30)], 'and kept so');
  p.remember('New Guild');
  assert.deepEqual(JSON.parse(p.ctx.localStorage.getItem(RECENT)), ['New Guild', 'Kept Guild', ...before.slice(1, 29)],
    'one name more pushes the oldest out of what is kept');
});

test('recentGuildsLike: a word that starts with what is typed, the names it begins first, whatever the case and accents (js/search.js)', () => {
  const list = ['Do Please', 'Displeased', 'Please Dont Swap', 'Águia Real', 'Pleasers'];
  const like = (typed) => clone(fresh().call('recentGuildsLike', list, typed));
  assert.deepEqual(like('please'), ['Please Dont Swap', 'Pleasers', 'Do Please'], 'those it begins first, each group as it was; never the middle of a word');
  assert.deepEqual(like('DONT SW'), ['Please Dont Swap'], 'across two words');
  assert.deepEqual(like('agu'), ['Águia Real']);
  assert.deepEqual(like('ÀGUIA'), ['Águia Real']);
  assert.deepEqual(like('pleasers '), ['Pleasers'], 'the space a phone\'s keyboard adds after a word');
  assert.deepEqual(like('zzz'), []);
  assert.deepEqual(like(''), list, 'nothing typed: all, as they were');
});

// The list on a stand-in field: what each key and press leaves listed, kept and marked.
function listed(...kept) {
  const el = (tag) => {
    const n = stubEl(tag);
    Object.defineProperties(n, { children: { get: () => n.kids }, lastChild: { get: () => n.kids.at(-1) } });
    return Object.assign(n, {
      scrollIntoView() {},
      closest: (sel) => ([tag, ...n.className.split(' ').map((c) => `.${c}`)].includes(sel) ? n : n.parentNode?.closest(sel) ?? null),
    });
  };
  const els = { recentGuildList: el('ul'), guildInput: el('input') }, any = dummy();
  const p = loadPage(recordedAt, { storage: { [RECENT]: JSON.stringify(kept) }, document: new Proxy(any, {
    get: (t, k) => (k === 'getElementById' ? (id) => els[id] || any : k === 'createElement' ? el : any[k]) }) });
  const { recentGuildList: list, guildInput: input } = els;
  input.value = '';
  return {
    p, input,
    names: () => (list.hidden ? 'closed' : list.kids.map((r) => r.firstChild.textContent)),
    drawn: () => list.kids.length,
    kept: () => JSON.parse(p.ctx.localStorage.getItem(RECENT)),
    // The marked row's name, with " x" when the mark is on its button; the field has to point at the same cell.
    marked: () => {
      const row = list.kids.find((r) => r.attrs['aria-selected'] === 'true');
      const cell = [row?.firstChild, row?.lastChild.firstChild].find((c) => c?.id === input.attrs['aria-activedescendant']);
      return row && cell ? row.firstChild.textContent + (cell.tagName === 'button' ? ' x' : '') : null;
    },
    open: () => input.on.pointerdown(),
    type: (v) => { input.value = v; input.on.input({ inputType: 'insertText' }); },
    // The caret is after the text unless `at` says [start, end].
    press: (key, { at, ...e } = {}) => {
      const did = [];
      [input.selectionStart, input.selectionEnd] = at || Array(2).fill(input.value.length);
      input.on.keydown({ key, ...e, preventDefault: () => did.push('taken'), stopImmediatePropagation: () => did.push('no search') });
      return did.join(', ');
    },
    tapX: (i) => list.on.click({ target: list.kids[i].lastChild.firstChild }),
  };
}

test('the keyboard takes a guild out of the list: Delete on the name, Enter on its button; the mark goes on to the next (js/search.js)', () => {
  const t = listed('A', 'B', 'C', 'D', 'E');
  t.open();
  assert.equal(t.press('Delete') + t.press('ArrowRight'), '', 'none marked: the keys are the field\'s');
  t.press('ArrowDown');
  assert.equal(t.press('ArrowLeft'), '', 'on a name, Left is the field\'s');
  t.press('ArrowDown');
  t.press('Delete');
  assert.deepEqual([t.names(), t.kept(), t.marked()], [['A', 'C', 'D', 'E'], ['A', 'C', 'D', 'E'], 'C']);
  t.press('Delete', { repeat: true });
  assert.equal(t.names().length, 4, 'a key held down takes one');
  t.press('ArrowRight');
  assert.equal(t.marked(), 'C x');
  assert.equal(t.press('Enter'), 'taken, no search');
  assert.deepEqual([t.names(), t.marked()], [['A', 'D', 'E'], 'D x']);
  t.press('ArrowLeft');
  assert.equal(t.marked(), 'D');
  t.press('ArrowDown');
  t.press('Delete');
  assert.deepEqual([t.names(), t.marked()], [['A', 'D'], 'D'], 'the last one out: the one before it');
  t.press('Enter');
  assert.deepEqual([t.input.value, t.names()], ['D', 'closed'], 'Enter on a name searches it');
});

test('Delete is the field\'s while it has text to erase, or with a modifier (js/search.js)', () => {
  const t = listed('Please', 'Pleasers');
  t.type('ple');
  t.press('ArrowDown');
  for (const how of [{ at: [0, 3] }, { at: [0, 0] }, { ctrlKey: true }, { shiftKey: true }, { altKey: true }, { metaKey: true }]) {
    assert.equal(t.press('Delete', how), '', JSON.stringify(how));
  }
  assert.deepEqual(t.kept(), ['Please', 'Pleasers']);
  t.press('Delete');
  assert.deepEqual(t.kept(), ['Pleasers'], 'the caret after the text: the marked name');
});

test('Enter held on the button of the last name left searches nothing (js/search.js)', () => {
  const t = listed('Alpha', 'Beta');
  t.type('be');
  t.press('ArrowDown');
  t.press('ArrowRight');
  t.press('Enter');
  assert.equal(t.names(), 'closed');
  assert.equal(t.press('Enter', { repeat: true }), 'taken, no search');
  assert.equal(t.press('Enter'), '', 'pressed again, it searches');
});

test('a guild taken out by its button: the mark falls, the field and the favorite stay, the last one closes the list (js/search.js)', () => {
  const t = listed('A', 'B');
  t.p.ctx.localStorage.setItem('wvw-relink-checker:favorite-guild', 'mine');
  t.input.value = 'typed';
  t.open();
  t.press('ArrowDown');
  t.press('ArrowDown');
  t.tapX(0);
  assert.deepEqual([t.names(), t.kept(), t.marked(), t.input.value], [['B'], ['B'], null, 'typed']);
  assert.equal(t.p.ctx.localStorage.getItem('wvw-relink-checker:favorite-guild'), 'mine');
  assert.equal(t.press('Delete'), '', 'nothing is marked any more');
  t.tapX(0);
  assert.deepEqual([t.names(), t.kept(), t.input.attrs['aria-expanded']], ['closed', [], 'false']);
});

test('the list is drawn when it opens, whole; typing filters it, a found guild repaints it as filtered (js/search.js)', () => {
  const t = listed('Alpha', 'Beta');
  assert.equal(t.drawn(), 0, 'nothing drawn while the page loads');
  t.input.value = 'Beta';
  t.open();
  assert.deepEqual(t.names(), ['Alpha', 'Beta'], 'an old search left in the field filters nothing');
  t.type('b');
  t.p.run("rememberGuild('Bravo')");
  assert.deepEqual(t.names(), ['Bravo', 'Beta']);
  t.tapX(0);
  assert.deepEqual(t.names(), ['Beta'], 'a name taken out leaves the filter on');
  t.type('bx');
  assert.equal(t.names(), 'closed');
  t.p.run("rememberGuild('Bxor')");
  assert.equal(t.names(), 'closed', 'an answer opens no closed list');
  t.type('');
  assert.deepEqual(t.names(), ['Bxor', 'Alpha', 'Beta']);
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
