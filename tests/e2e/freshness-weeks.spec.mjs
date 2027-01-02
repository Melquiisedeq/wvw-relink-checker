// Weeks and line-ups: a partial list on a relink night, the first hours of a week, the Check on a relink day, the
// line-up the page keeps between loads (wvw-weeks-v1), a map opened before the turn, our copy ahead at it.
//
// The recording is bent by the test into the state in the test's name, except where the week turns: that is the
// factory's (gw2.newWeek, copyAheadAtTurn).
import { test, expect } from './support/fixtures.mjs';
import { answer, hold } from './support/faults.mjs';
import { gw2 } from './support/gw2.mjs';
import { check, firstTier, iso, jump, later, load, openMap, recordedJson, matchReads, search, serveList, stopClock } from './support/steps.mjs';
import { keptWeekAndRed, loadNow, loadSettled, matchForTeam, mapHandlers, countFailedLoads, teamMatchKept, teamMatchRemembered, teamName, teamNames, weekOf } from './support/page.mjs';
import { MIN, FOCUS, copyAheadAtTurn, copyAltered, hidden, leftOutAtTurn, plainReset, searedWeekTurn, visible } from './support/scenarios.mjs';

test.use({ viewport: { width: 1280, height: 800 }, timezoneId: 'UTC', locale: 'en-US' });

const GAME = 'https://api.guildwars2.com/v2/';
const ALL = GAME + 'wvw/matches?ids=all';
const IDS = GAME + 'wvw/matches?ids=';
const WEEK = 7 * 86400000;
const NA = '#standingsGridNA > .standing-match';
const TEAMS = ['red', 'blue', 'green'];
// The team of a tier the new line-up brought (ids from 10000 are the real ones).
const team = m => TEAMS.map(c => String(m.all_worlds[c].find(n => n >= 10000)));
const nameOf = (page, id) => teamName(page, String(id));
const names = (page, m) => teamNames(page, team(m));

// The NA cards, as the standings show them.
const cards = page => page.evaluate(sel => [...document.querySelectorAll(sel)].map(b => ({
  id: b.dataset.matchId, sides: b.querySelectorAll('.standing-side').length,
  stale: b.querySelectorAll('.standing-stale').length, map: !!b.querySelector('.tier-map-btn'),
  title: b.querySelector('.standing-match-title')?.textContent || '',
  waiting: [...b.querySelectorAll('.standings-waiting')].map(p => p.textContent),
  moved: [...b.querySelectorAll('.standing-moved')].map(e => [e.previousElementSibling?.textContent || '', e.textContent, e.title]),
})), NA);
const ids = list => list.map(c => c.id).join(' ');

// The page opened on what the test serves: the board drawn, whatever its count.
async function opened(page, wvw) {
  await page.goto(wvw.url);
  await expect(page.locator(NA).first()).toBeAttached();
  await wvw.settle();
}

// One standings cycle: what it asked of the game by id, and the cards after.
async function cycle(page, wvw, asked) {
  const at = asked.length;
  await loadNow(page);
  await loadSettled(page);
  await wvw.settle();
  const urls = asked.slice(at);
  return { all: urls.filter(u => u === ALL).length, byId: urls.filter(u => u.startsWith(IDS) && u !== ALL), cards: await cards(page) };
}

// Last week's body of a tier, holding a team of `from` (a tier that is new).
function oldOf(m, from) {
  const shared = from.all_worlds.red.find(n => n >= 10000);
  return { shared, body: { ...m, start_time: iso(Date.parse(m.start_time) - WEEK), end_time: iso(Date.parse(m.end_time) - WEEK),
    all_worlds: { ...m.all_worlds, red: m.all_worlds.red.map(n => (n >= 10000 ? shared : n)) } } };
}

// ---- partial lists --------------------------------------------------------
// A relink night. A normal cycle asks ids=all and nothing else. A partial list
// is read again for the missing tiers only, by id, and they stay; a gap the
// second read lacks too keeps the last body seen, or, never seen, a "Waiting
// on the game" card; a tier missing from both reads with no gap is gone.
test.describe('partial lists', () => {
  const all = recordedJson(ALL);
  const rec = new Map(all.map(m => [m.id, m]));
  const without = (...gone) => all.filter(m => !gone.includes(m.id));

  test('a normal cycle reads ids=all once and nothing by id', async ({ page, wvw }) => {
    const asked = matchReads(page);
    await load(page, wvw);
    expect(asked.filter(u => u.startsWith(IDS) && u !== ALL), 'the first load read again by id').toEqual([]);
    const r = await cycle(page, wvw, asked);
    expect(r.all, 'reads of ids=all').toBe(1);
    expect(r.byId).toEqual([]);
  });

  test('a list without two tiers is read again for them and they stay', async ({ page, wvw }) => {
    await load(page, wvw);
    const asked = matchReads(page);
    await answer(page, ALL, without('1-1', '1-4'));
    const both = await answer(page, IDS + '1-1,1-4', [rec.get('1-1'), rec.get('1-4')]);
    const r = await cycle(page, wvw, asked);
    expect(r.byId, 'reads by id').toHaveLength(2);
    expect(both.reads).toBe(2);
    expect(ids(r.cards)).toBe('1-1 1-2 1-3 1-4');
    expect(r.cards.map(c => c.sides)).toEqual([3, 3, 3, 3]);
  });

  test('a gap the second read lacks too keeps its last body, and a tier missing from both goes', async ({ page, wvw }) => {
    await load(page, wvw);
    const asked = matchReads(page);
    await answer(page, ALL, without('1-1', '1-4'));
    await answer(page, IDS + '1-1,1-4', []);
    const r = await cycle(page, wvw, asked);
    expect(ids(r.cards)).toBe('1-1 1-2 1-3');
    expect(r.cards[0].sides, 'tier 1 from its last body').toBe(3);
  });

  test('a tier this page never saw reads "Waiting on the game", with no map', async ({ page, wvw }) => {
    await answer(page, ALL, without('1-1', '1-4'));
    await answer(page, IDS + '1-1,1-4', []);
    await answer(page, IDS + '1-1', []);
    await opened(page, wvw);
    const asked = matchReads(page);
    const r = await cycle(page, wvw, asked);
    expect(ids(r.cards)).toBe('1-1 1-2 1-3');
    const w = r.cards[0];
    expect({ sides: w.sides, map: w.map, title: w.title, waiting: w.waiting.join('|') })
      .toEqual({ sides: 0, map: false, title: 'Tier 1', waiting: 'Waiting on the game' });
    await expect(page.locator('#standingsGridNA > [data-match-id="1-1"]').getByRole('heading', { level: 3 }), 'the waiting tier is a heading').toHaveText('Tier 1');
  });

  // A tier on last week (the list from both weeks) is read again by id,
  // alone; still old, its card shows where a shared team plays now.
  test('the only tier on last week shows the line-up left over, no score, no map', async ({ page, wvw }) => {
    const old2 = oldOf(rec.get('1-2'), rec.get('1-3'));
    await answer(page, ALL, all.map(m => (m.id === '1-2' ? old2.body : m)));
    const still = await answer(page, IDS + '1-2', [old2.body]);
    await opened(page, wvw);
    const newLine = await Promise.all(TEAMS.map(c => nameOf(page, rec.get('1-2').all_worlds[c].find(n => n >= 10000))));
    const asked = matchReads(page), readsBefore = still.reads;
    const r = await cycle(page, wvw, asked);
    expect(r.byId, 'reads by id').toHaveLength(2);
    expect(still.reads - readsBefore).toBe(2);
    const c2 = r.cards.find(c => c.id === '1-2');
    const line = await page.evaluate(() => [...document.querySelectorAll('#standingsGridNA > [data-match-id="1-2"] .standing-stale .standing-side-name')].map(e => e.textContent));
    expect({ stale: c2.stale, sides: c2.sides, map: c2.map, waiting: c2.waiting.join('|'), moved: c2.moved.length })
      .toEqual({ stale: 3, sides: 0, map: false, waiting: "This week's line-up · scores not in yet", moved: 0 });
    expect([...line].sort()).toEqual([...newLine].sort());
    await expect(page.locator('#standingsGridNA > [data-match-id="1-2"]').getByRole('heading', { level: 3 }), 'the line-up tier is a heading').toHaveText('Tier 2');
  });

  test('two tiers on last week stay old, each marked with the tier its shared team plays now', async ({ page, wvw }) => {
    const old2 = oldOf(rec.get('1-2'), rec.get('1-3')), old4 = oldOf(rec.get('1-4'), rec.get('1-1'));
    await answer(page, ALL, all.map(m => (m.id === '1-2' ? old2.body : m.id === '1-4' ? old4.body : m)));
    const still = await answer(page, IDS + '1-2,1-4', [old2.body, old4.body]);
    await opened(page, wvw);
    const asked = matchReads(page), readsBefore = still.reads;
    const r = await cycle(page, wvw, asked);
    expect(r.byId, 'reads by id').toHaveLength(2);
    expect(still.reads - readsBefore).toBe(2);
    for (const [id, shared, tier] of [['1-2', old2.shared, 3], ['1-4', old4.shared, 1]]) {
      const c = r.cards.find(x => x.id === id), name = await nameOf(page, shared);
      expect({ stale: c.stale, waiting: c.waiting.join('|'), moved: c.moved }, `last week's ${id}`).toEqual({
        stale: 3, waiting: "Last week's line-up · waiting on the game", moved: [[name, `→ Tier ${tier}`, `This week: Tier ${tier}`]] });
    }
    expect(r.cards.find(c => c.id === '1-3').moved.length, "this week's 1-3 marked").toBe(0);
    // The recorded bodies replace last week's.
    await page.unroute(IDS + '1-2,1-4');
    await page.unroute(ALL);
    const back = await cycle(page, wvw, asked);
    expect(back.cards.map(c => c.sides)).toEqual([3, 3, 3, 3]);
  });

});

// ---- a fresh week ---------------------------------------------------------
// Every side on 0 VP is tied with the others, so the arrows follow the rank (red, blue, green); no deaths has no
// ratio, so K/D is a dash and nobody is underlined.
test.describe('a fresh week', () => {
  test.use({ timeline: gw2.match(FOCUS).advance(12).pageOpens().newWeek() });

  test('every side tied on 0 VP: an arrow per side in screen order, a dash for K/D', async ({ page, wvw }) => {
    await load(page, wvw);
    const read = () => page.evaluate(() => Object.fromEntries([...document.querySelectorAll('#standingsGridNA .standing-match')].map(box => {
      const kd = [...box.querySelectorAll('.standing-side-stats')].map(l => [...l.querySelectorAll('.stat-value')].pop());
      return [box.dataset.matchId, { sides: box.querySelectorAll('.standing-side').length,
        arrows: box.querySelectorAll('.movement-up, .movement-down, .movement-bar').length,
        marks: [...box.querySelectorAll('.standing-side')].map(side => side.querySelector('.movement-indicator')?.title),
        kd: kd.map(e => e.textContent.trim()), leaders: kd.filter(e => e.classList.contains('stat-leader')).length,
        coloured: kd.filter(e => e.classList.contains('kd-good') || e.classList.contains('kd-bad')).length }];
    })));
    const before = await read();
    expect(before[FOCUS].arrows, 'the recorded week has its arrows').toBeGreaterThan(0);
    // The week turns: the clock goes to its end, the standings read again.
    const turn = wvw.recordedAt + wvw.timeline.end + MIN;
    await wvw.skew(turn - await wvw.now());
    await loadNow(page);
    await loadSettled(page);
    await wvw.settle();
    await expect.poll(async () => (await read())[FOCUS].kd.every(x => x.startsWith('–')), { message: 'the week turned' }).toBe(true);
    const a = (await read())[FOCUS];
    expect(a.sides).toBe(3);
    expect(a.arrows, 'an arrow or bar on every side').toBe(3);
    expect(a.marks, 'the arrows by screen order').toEqual(['Already the top tier', 'Stays in this tier next reset', 'Moves down next reset']);
    expect(a.kd.every(x => x.startsWith('–')), `K/D ${JSON.stringify(a.kd)}, wanted a dash with no deaths`).toBe(true);
    expect(a.leaders, 'a K/D leader underlined with no deaths anywhere').toBe(0);
    expect(a.coloured, 'a dash coloured as good or bad K/D').toBe(0);
  });
});

// ---- the Check on a relink day ---------------------------------------------
// The same team in last week's tier (read last in the list) and this week's must land on this week's. A team whose
// match the API does not hold yet (?world= answers another team's) gets a grey dot and a note, and no wrong pair is
// kept, so a second Check finds it once the API answers right: the second guild is moved to a team no match holds.
function guildTables() {
  const tables = {};
  for (const r of ['na', 'eu']) tables[r] = { url: GAME + 'wvw/guilds/' + r, body: recordedJson(GAME + 'wvw/guilds/' + r) };
  return tables;
}
function placeGuilds(guilds, tables) {
  return guilds.slice(0, 2).map(name => {
    const gid = recordedJson(`${GAME}guild/search?name=${encodeURIComponent(name)}`)[0];
    const r = ['na', 'eu'].find(x => gid && Object.hasOwn(tables[x].body, gid));
    if (!r) throw new Error(`${name} is in neither recorded guild table`);
    return { gid, r };
  });
}
const colorOf = (m, t) => TEAMS.find(c => m.all_worlds[c].map(String).includes(String(t)));
const card = page => page.locator('#searchAnswer .search-card');
const sideOf = async page => /\bside-(red|blue|green)\b/.exec(await card(page).getAttribute('class'))?.[1] ?? null;

test('relink day Check: this week\'s match wins; a team the API lacks gets no tier, and finds it next Check', async ({ page, wvw }) => {
  const all = recordedJson(ALL);
  const tables = guildTables();
  const where = placeGuilds(wvw.guilds, tables);
  const T = String(tables[where[0].r].body[where[0].gid]);
  const holds = (m, t) => Object.values(m.all_worlds).some(l => l.map(String).includes(String(t)));
  const fresh = all.find(m => holds(m, T));
  const other = all.find(m => m.id !== fresh?.id && m.id.startsWith('1-') === where[1].r.startsWith('n'));
  expect(fresh && other, `a match holding team ${T} and a second one to borrow`).toBeTruthy();
  const MISSING = '99999';
  const rot = { red: 'blue', blue: 'green', green: 'red' };
  const old = { ...fresh, id: fresh.id.replace(/-\d+$/, '-9'),
    start_time: iso(Date.parse(fresh.start_time) - WEEK), end_time: iso(Date.parse(fresh.end_time) - WEEK),
    all_worlds: Object.fromEntries(Object.entries(fresh.all_worlds).map(([c, l]) => [rot[c], l])) };
  expect(colorOf(old, T), 'the old tier on another side').not.toBe(colorOf(fresh, T));
  const moved = structuredClone(tables[where[1].r].body);
  moved[where[1].gid] = typeof moved[where[1].gid] === 'string' ? MISSING : Number(MISSING);

  await answer(page, ALL, [...all, old]);
  await answer(page, tables[where[1].r].url, moved);
  const wrong = await answer(page, `${GAME}wvw/matches?world=${MISSING}`, other);
  await opened(page, wvw);
  await check(page, wvw, wvw.guilds[0]);
  expect(await sideOf(page), `team ${T} is in ${fresh.id} and in last week's ${old.id}`).toBe(colorOf(fresh, T));
  await expect(card(page).locator('.search-tier b')).toHaveText(`Tier ${fresh.id.split('-')[1]}`);
  expect(await teamMatchKept(page, T)).toBe(fresh.id);
  await check(page, wvw, wvw.guilds[1]);
  await expect(card(page).locator('.search-team')).toHaveText(`Unknown team (ID ${MISSING})`);
  await expect(card(page).locator('.search-tier b'), 'no tier for a team with no match').toHaveText(/^(NA|EU)$/);
  await expect(card(page).locator('.search-rival')).toHaveCount(0);
  expect(await teamMatchRemembered(page, MISSING), 'a wrong match kept for the missing team').toBe(false);
  expect(wrong.reads, '?world= reads').toBeGreaterThanOrEqual(1);
  expect(wrong.reads).toBeLessThanOrEqual(3);

  // The API now answers right: a second Check finds the guild.
  wrong.off();
  await answer(page, `${GAME}wvw/matches?world=${MISSING}`, { ...other, all_worlds: { ...other.all_worlds, red: [Number(MISSING)] } });
  await check(page, wvw, wvw.guilds[1]);
  expect(await sideOf(page), 'the second Check once ?world= answered right').toBe('red');
  await expect(card(page).locator('.search-tier b')).toHaveText(`Tier ${other.id.split('-')[1]}`);
});

// A team the API holds no match for, or one whose match has ended: its answer has the team and region, no tier,
// no rivals, no arrow; a team that has a live one, all of them.
test('a team whose match is not in the game data, or has ended: the answer has no tier', async ({ page, wvw }) => {
  const all = recordedJson(ALL);
  const live = all.find(m => m.id.startsWith('1-'));
  const T = Number(live.all_worlds.red.find(n => n >= 10000)), MISSING = 99999;
  const [G1, G2, G3] = ['AAAAAAAA-0000-4000-8000-000000000001', 'AAAAAAAA-0000-4000-8000-000000000002', 'AAAAAAAA-0000-4000-8000-000000000003'];
  const ENDED = 99998;
  await load(page, wvw);
  await answer(page, GAME + 'wvw/guilds/na', { [G1]: T, [G2]: MISSING, [G3]: ENDED });
  await answer(page, `${GAME}guild/${G1}`, { id: G1, name: 'Placed Guild', tag: 'PLC' });
  await answer(page, `${GAME}guild/${G2}`, { id: G2, name: 'Early Guild', tag: 'ERL' });
  await answer(page, `${GAME}wvw/matches?world=${MISSING}`, live);
  await check(page, wvw, G2);
  await expect(card(page).locator('.search-who')).toHaveText('Early Guild is on');
  await expect(card(page).locator('.search-team')).toHaveText(`Unknown team (ID ${MISSING})`);
  await expect(card(page).locator('.search-tier b')).toHaveText('NA');
  await expect(card(page).locator('.search-rival, .search-go')).toHaveCount(0);
  await check(page, wvw, G1);
  expect(await sideOf(page), 'the team with a match').toBe(colorOf(live, T));
  await expect(card(page).locator('.search-tier b')).toHaveText(`Tier ${live.id.split('-')[1]}`);
  await expect(card(page).locator('.search-rival')).toHaveCount(2);
  // A week that is over: the team and its region stay. An id of its own: under the live tier's id the newer body
  // in hand would take its place.
  await answer(page, `${GAME}guild/${G3}`, { id: G3, name: 'Late Guild', tag: 'LTE' });
  const ended = await answer(page, `${GAME}wvw/matches?world=${ENDED}`, { ...live, id: '1-9', all_worlds: { ...live.all_worlds, red: [ENDED] },
    start_time: iso(wvw.opensAt - 2 * WEEK), end_time: iso(wvw.opensAt - WEEK) });
  await check(page, wvw, G3);
  expect(ended.reads, 'the ended match was read').toBeGreaterThanOrEqual(1);
  await expect(card(page).locator('.search-team')).toHaveText(`Unknown team (ID ${ENDED})`);
  await expect(card(page).locator('.search-tier b')).toHaveText('NA');
  await expect(card(page).locator('.search-rival, .search-go')).toHaveCount(0);
});

// The card on screen over the turn: the week it was asked in ends, the game still answers the old one for a while,
// then the guild's team is in another tier.
test.describe('the answer over the week turn', () => {
  test.use({ clock: 'playwright' });
  test('the card changes to the new tier and rivals on its own, once the game has turned', async ({ page, wvw }) => {
    const [G, T] = ['AAAAAAAA-0000-4000-8000-000000000005', Number(recordedJson(ALL).find(m => m.id === '1-4').all_worlds.red.find(n => n >= 10000))];
    const at = ms => iso(wvw.opensAt + ms);
    const week = recordedJson(ALL).map(m => ({ ...m, start_time: at(10 * MIN - WEEK), end_time: at(10 * MIN) }));
    // Tiers 3 and 4 of NA trade their teams.
    const lineup = id => week.find(m => m.id === id).all_worlds;
    const turned = week.map(m => ({ ...m, start_time: at(10 * MIN), end_time: at(10 * MIN + WEEK),
      all_worlds: m.id === '1-3' ? lineup('1-4') : m.id === '1-4' ? lineup('1-3') : m.all_worlds }));
    const list = await serveList(page, week);
    await answer(page, GAME + 'wvw/guilds/na', { [G]: T });
    await answer(page, `${GAME}guild/${G}`, { id: G, name: 'Kept Guild', tag: 'KPT' });
    const world = await answer(page, `${GAME}wvw/matches?world=${T}`, week.find(m => m.id === '1-4'));
    await load(page, wvw);
    await check(page, wvw, G);
    await expect(card(page).locator('.search-tier b')).toHaveText('Tier 4');
    await card(page).locator('.search-close').focus();

    await jump(page, wvw, 11 * MIN);
    await expect(card(page).locator('.search-tier b'), 'the game still on the old week: the card stays').toHaveText('Tier 4');
    await expect(page.locator('#searchAnswer .search-err')).toHaveCount(0);

    list.off();
    world.off();
    await serveList(page, turned);
    await answer(page, `${GAME}wvw/matches?world=${T}`, turned.find(m => m.id === '1-3'));
    await jump(page, wvw, 10 * MIN, { times: 10 });
    await expect(card(page).locator('.search-tier b'), 'no Check since').toHaveText('Tier 3');
    await expect(card(page).locator('.search-rival span:last-child'))
      .toHaveText(await teamNames(page, TEAMS.filter(c => colorOf(turned.find(m => m.id === '1-3'), T) !== c)
        .map(c => String(turned.find(m => m.id === '1-3').all_worlds[c].find(n => n >= 10000)))));
    await expect(card(page).locator('.search-close'), 'the keyboard where it was').toBeFocused();
  });
});

// ---- the week memory -----------------------------------------------------------
// A load sees 1-2 and 1-3 on a new week with each other's teams; the next load, same profile, is served last week's
// 1-2 and 1-3 everywhere: their cards show the new line-up by name, no score, no map, and the Check gets that line-up
// for one of its teams, never cached. Two hours after that week began the API has the last word again. Which entries
// are read back, and the deduced line-up over the memory: tests/unit/page/week-store.test.mjs.
test.describe('week memory', () => {
  const KEY = 'wvw-weeks-v1';
  const all = recordedJson(ALL);
  const rec = new Map(all.map(m => [m.id, m]));
  const t2 = rec.get('1-2'), t3 = rec.get('1-3'), t4 = rec.get('1-4');
  const old = m => ({ ...m, start_time: iso(Date.parse(m.start_time) - WEEK), end_time: iso(Date.parse(m.end_time) - WEEK) });
  const startOf = recordedAt => Math.floor((recordedAt - 600000) / 60000) * 60000;
  const fresh = (start, m, worlds) => ({ ...m, start_time: iso(start), end_time: iso(start + WEEK), all_worlds: worlds });
  const card = (page, id) => page.evaluate(i => {
    const b = document.querySelector(`#standingsGridNA > .standing-match[data-match-id="${i}"]`);
    return b ? { sides: b.querySelectorAll('.standing-side').length, map: !!b.querySelector('.tier-map-btn'),
      vp: !!b.querySelector('.standing-vp'), names: [...b.querySelectorAll('.standing-side-name')].map(e => e.textContent),
      waiting: [...b.querySelectorAll('.standings-waiting')].map(p => p.textContent) } : null;
  }, id);
  const LINE = "This week's line-up · scores not in yet", LAST = "Last week's line-up · waiting on the game";

  test('a new week is remembered, and served back when the API still has last week', async ({ page, wvw }) => {
    const start = startOf(wvw.recordedAt);
    const newWeek = await serveList(page, all.map(m => (m.id === '1-2' ? fresh(start, t2, t3.all_worlds) : m.id === '1-3' ? fresh(start, t3, t2.all_worlds) : m)));
    await load(page, wvw);
    const seen = await card(page, '1-2');
    expect(seen.sides).toBe(3);
    expect([...seen.names].sort()).toEqual([...await names(page, t3)].sort());
    const kept = await page.evaluate(k => localStorage.getItem(k), KEY);
    const mem = JSON.parse(kept || '{}');
    expect(mem['1-2']?.s, 'the memory of 1-2').toBe(start);
    expect(TEAMS.map(c => String(mem['1-2'].t[c]))).toEqual(team(t3));
    expect(kept.length, 'characters kept').toBeLessThan(2048);

    // Reloaded onto last week's 1-2 and 1-3, the read by id too.
    newWeek.off();
    const lastWeek = await serveList(page, all.map(m => (m.id === '1-2' || m.id === '1-3' ? old(m) : m)));
    await load(page, wvw);
    expect(await card(page, '1-2')).toEqual({ sides: 0, map: false, vp: false, names: await names(page, t3), waiting: [LINE] });
    expect(lastWeek.reads, "last week's 1-2 and 1-3 read again by id").toBeGreaterThan(1);
    // The Check: a team of the new 1-2, every body in hand and ?world= on last week.
    const x = team(t3)[0];
    const world = await answer(page, `${GAME}wvw/matches?world=${x}`, old(t3));
    const got = await matchForTeam(page, x);
    expect(got, `the Check for team ${x}`).toEqual({ id: '1-2', memory: true, cached: false });
    expect(world.reads, '?world= reads').toBeGreaterThan(0);
    // A guild of that team searched: the remembered line-up is the team and its region, no tier, no rivals.
    const G = 'AAAAAAAA-0000-4000-8000-000000000004';
    await answer(page, GAME + 'wvw/guilds/na', { [G]: Number(x) });
    await answer(page, `${GAME}guild/${G}`, { id: G, name: 'Kept Guild', tag: 'KPT' });
    await check(page, wvw, G);
    const said = page.locator('#searchAnswer .search-card');
    await expect(said.locator('.search-team'), 'the team of the remembered line-up').toHaveText(await teamName(page, x));
    await expect(said.locator('.search-tier b')).toHaveText('NA');
    await expect(said.locator('.search-rival, .search-go')).toHaveCount(0);

    // Two hours after the remembered week began: the API's body stands.
    await page.addInitScript('__skewClock(' + 2 * 3600000 + ');');
    await load(page, wvw);
    const c = await card(page, '1-2');
    expect([...c.names].sort()).toEqual([...await names(page, t2)].sort());
    expect(c.waiting.join('|')).toBe(LAST);
  });

  // A line-up from the memory is this week's: no "→ Tier N" beside a team, even one the page also holds live in a later tier.
  test('a remembered line-up shows the teams alone, none marked with another tier', async ({ page, wvw }) => {
    const start = startOf(wvw.recordedAt);
    const mine = Object.fromEntries(TEAMS.map((c, i) => [c, Number(team(t3)[i])]));
    await serveList(page, all.map(m => (m.id === '1-2' ? old(t2) : m.id === '1-4' ? old(t4)
      : m.id === '1-3' ? fresh(start + 5 * MIN, t3, t3.all_worlds) : m)));
    await page.addInitScript(([k, v]) => localStorage.setItem(k, v), [KEY, JSON.stringify({ '1-2': { s: start, e: start + WEEK, t: mine, v: start } })]);
    await load(page, wvw);
    const c = await card(page, '1-2');
    expect({ ...c, names: [...c.names].sort() }).toEqual({ sides: 0, map: false, vp: false, names: [...await names(page, t3)].sort(), waiting: [LINE] });
    expect(await page.locator(`${NA}[data-match-id="1-2"] .standing-moved`).count(), 'marks on the remembered line-up').toBe(0);
  });

});

// ---- a map opened before the week turned -------------------------------------
// The popover opens on last week's body; its first read after the turn brings the new week. The tab
// clicked next is drawn from that read: owners, score bar, and this week's team in the marker titles.
// The home maps' camps, towers and keeps change hands in the new week (Neutral to Red), so the tabs
// not yet opened have owners to draw.
const homeObjectives = recordedJson(GAME + 'wvw/matches?id=' + FOCUS).maps
  .filter(m => m.type.endsWith('Home')).map(m => m.objectives.find(o => ['Camp', 'Tower', 'Keep'].includes(o.type)).id);
test.describe('a map opened before the week turned', () => {
  test.use({ timeline: gw2.match(FOCUS).advance(12).pageOpens().newWeek({ relink: true }).advance(8, { flips: homeObjectives }) });
  test('the tab clicked after the first read is drawn with the new week', async ({ page, wvw }) => {
    await load(page, wvw);
    const tier = await firstTier(page);
    await openMap(page, wvw, tier.button);
    const tabs = await page.$$eval('.info-popover .wvw-tab', t => t.map(b => b.dataset.type));
    const active = await page.$eval('.info-popover .wvw-tab.is-active', b => b.dataset.type);
    expect(tabs.length, 'a second tab to switch to').toBeGreaterThan(1);
    const kept = id => keptWeekAndRed(page, id);
    const old = await kept(tier.id);
    await later(page, wvw, wvw.timeline.end + MIN - await wvw.now() + wvw.recordedAt);
    await expect.poll(async () => (await kept(tier.id)).start, 'the read brought the new week').not.toBe(old.start);
    const now = await kept(tier.id);
    expect(now.red, 'the relink moved the red team').not.toBe(old.red);
    const owned = [];
    for (const type of tabs.filter(t => t !== active)) {
      await page.locator(`.info-popover .wvw-tab[data-type="${type}"]`).click();
      await expect(page.locator(`.info-popover .wvw-tab.is-active[data-type="${type}"]`)).toBeAttached();
      await wvw.settle();
      await expect(page.locator('.info-popover .wvw-waiting:not([hidden])'), `no "just after reset" notice on ${type}`).toHaveCount(0);
      await expect(page.locator('.info-popover .wvw-scorebar'), `the score bar on ${type}`).toHaveCount(1);
      const titles = await page.$$eval('.info-popover .wvw-plot .wvw-marker > title', t => t.map(e => e.textContent));
      owned.push(...titles.filter(t => !t.includes('Neutral')));
    }
    expect(owned.length, 'owned markers on the tabs clicked after the read').toBeGreaterThan(0);
    // Every flipped objective is Red's, so every title names this week's red team, not last week's.
    expect(owned.every(t => t.endsWith(' \u00b7 ' + now.red)), `titles ${JSON.stringify(owned.slice(0, 3))} name "${now.red}", not "${old.red}"`).toBe(true);
  });
  test('the open tab, with no switch, names this week\'s team on its titles and in the clicked panel', async ({ page, wvw }) => {
    await load(page, wvw);
    const tier = await firstTier(page);
    await openMap(page, wvw, tier.button);
    const home = page.locator('.info-popover .wvw-tab[data-type$="Home"]').first();
    await home.click();
    await wvw.settle();
    const kept = id => keptWeekAndRed(page, id);
    const old = await kept(tier.id);
    await later(page, wvw, wvw.timeline.end + MIN - await wvw.now() + wvw.recordedAt);
    await expect.poll(async () => (await kept(tier.id)).start, 'the read brought the new week').not.toBe(old.start);
    const now = await kept(tier.id);
    expect(now.red, 'the relink moved the red team').not.toBe(old.red);
    const marker = page.locator('.info-popover .wvw-plot .wvw-marker.own-red').first();
    await expect(marker, 'a red marker on the open tab').toHaveCount(1);
    await expect.poll(() => marker.locator('title').textContent(), 'the title of the open tab').toMatch(new RegExp(' \u00b7 ' + now.red.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '(?: \u00b7 |$)'));
    await marker.click();
    const detail = page.locator('.info-popover .wvw-detail');
    await expect(detail, 'the click opened the objective panel').toBeVisible();
    await expect(detail, 'the panel names this week').toContainText(now.red);
    await expect(detail, 'and not last week\'s').not.toContainText(old.red);
  });
});

// The week that turns the borderlands back from the Seared ones (1652, 1654, 1651) to the Desert and Alpine
// (1099, 96, 95): the read across the turn brings other map ids for the same tabs, so the open tab is drawn
// again on its new map, and so is every tab clicked after it.
test.describe('a map open when the week turns its borderlands', () => {
  test.use({ timeline: searedWeekTurn() });
  test('the open tab and the next one are drawn on the new maps, with their owners', async ({ page, wvw }) => {
    await load(page, wvw);
    const tier = await firstTier(page);
    expect(tier.id).toBe(FOCUS);
    await openMap(page, wvw, tier.button);
    await page.locator('.info-popover .wvw-tab[data-type="RedHome"]').click();
    await expect(page.locator('.info-popover .wvw-tab[data-type="RedHome"]'), 'the tab clicked holds the focus').toBeFocused();
    const marks = page.locator('.info-popover .wvw-plot .wvw-marker');
    const maps = () => marks.evaluateAll(gs => [...new Set(gs.map(g => g.dataset.obj.split('-')[0]))]);
    await expect.poll(maps, 'the Seared red borderland before the turn').toEqual(['1652']);
    await later(page, wvw, wvw.timeline.end + MIN - await wvw.now() + wvw.recordedAt);
    await expect.poll(maps, 'the open tab redrawn on the Desert borderland').toEqual(['1099']);
    await expect(page.locator('.info-popover .wvw-tab.is-active'), 'the same tab still open').toHaveAttribute('data-type', 'RedHome');
    await expect(page.locator('.info-popover .wvw-tab[data-type="RedHome"]'), 'and the focus on it').toBeFocused();
    await expect(page.locator('.info-popover .wvw-plot .wvw-marker.own-red'), 'the objective Red took').not.toHaveCount(0);
    await expect(page.locator('.info-popover .wvw-plot [data-obj^="1652-"]'), 'nothing left of the Seared map').toHaveCount(0);
    await page.locator('.info-popover .wvw-tab[data-type="BlueHome"]').click();
    await wvw.settle();
    await expect.poll(maps, 'the next tab on the Alpine borderland').toEqual(['96']);
    await expect(page.locator('.info-popover .wvw-plot .wvw-marker.own-red'), 'with its new owner').not.toHaveCount(0);
    // Closed and opened again before the standings refresh: opened on the new maps at once, not opened on the
    // old ones and then done again.
    await page.keyboard.press('Escape');
    await expect(page.locator('.info-popover')).toHaveCount(0);
    await page.evaluate(() => {
      window.__openings = 0;
      new MutationObserver(records => {
        for (const r of records) for (const n of r.addedNodes) if (n.nodeType === 1 && n.matches('.wvw-tabs')) window.__openings++;
      }).observe(document.body, { childList: true, subtree: true });
    });
    await openMap(page, wvw, (await firstTier(page)).button);
    await page.locator('.info-popover .wvw-tab[data-type="RedHome"]').click();
    await expect.poll(maps, 'the reopened map on the Desert borderland').toEqual(['1099']);
    expect(await page.evaluate(() => window.__openings), 'one opening, not a second on a read').toBe(1);
  });
  test('a map closed and opened again by the same button keeps polling when the closed one\'s read lands late', async ({ page, wvw }) => {
    await load(page, wvw);
    const tier = await firstTier(page);
    await openMap(page, wvw, tier.button);
    let go;
    const gate = new Promise(ok => { go = ok; });
    let held = 0;
    await page.route(u => u.href === GAME + 'wvw/matches?id=' + FOCUS, async route => {
      if (++held === 1) await gate;
      await route.fallback();
    });
    await wvw.skew(wvw.timeline.end + MIN - await wvw.now() + wvw.recordedAt);
    await page.evaluate(() => window.dispatchEvent(new Event('focus')));
    await expect.poll(() => held, 'the open map\'s read across the turn, held').toBe(1);
    await page.keyboard.press('Escape');
    await expect(page.locator('.info-popover')).toHaveCount(0);
    await (await firstTier(page)).button.click();
    const marks = page.locator('.info-popover .wvw-plot .wvw-marker');
    await expect.poll(() => marks.evaluateAll(gs => [...new Set(gs.map(g => g.dataset.obj.split('-')[0]))]), 'the reopened map on the new week')
      .toEqual(['38']);
    await expect.poll(() => held, 'the reopened map read for itself').toBeGreaterThan(1);
    await page.locator('.info-popover .wvw-tab[data-type="RedHome"]').click();
    await expect.poll(() => marks.evaluateAll(gs => [...new Set(gs.map(g => g.dataset.obj.split('-')[0]))])).toEqual(['1099']);
    go();
    await wvw.settle();
    expect(await mapHandlers(page), 'the open map still answers the focus and the push')
      .toEqual(['function', 'function']);
  });
});

// ---- a balloon open when the week turns -------------------------------------
// A load already out when a balloon opens still lands under it (refreshStandings starts none). Our copy is down, so the
// load is the game's read, the one held. What the week decides per kind of balloon: tests/unit/page/standings.test.mjs,
// keepingPopover.
test.describe('a balloon open when a read already out brings the new week', () => {
  test.use({ clock: 'playwright', timeline: gw2.match(FOCUS).resetOnTime().latestStatus(503).advance(12).pageOpens().advance(5).newWeek({ relink: true }).advance(6), reducedMotion: 'reduce' });
  test('its button is on the new board, the balloon beside it, and Esc gives it the focus back, on screen', async ({ page, wvw }) => {
    // One column, the highlights above the board; tall enough for the balloon to stand under its button in any tier.
    await page.setViewportSize({ width: 1280, height: 3000 });
    await plainReset(page);
    await load(page, wvw);
    await stopClock(page, wvw);
    const release = await hold(page, /\/v2\/wvw\/matches/);
    await loadNow(page);
    await expect.poll(() => release.reads, 'the read out').toBeGreaterThan(0);
    // The red team: the one newWeek's relink moves to another tier.
    const button = page.locator(NA).first().locator('.side-red').getByRole('button', { name: /^Show guilds on / }).first();
    const name = await button.getAttribute('aria-label');
    await button.click();
    await expect(page.locator('.info-popover')).toBeVisible();
    const placed = () => page.evaluate(() => {
      const [b, p] = ['.server-guilds-btn.active', '.info-popover'].map(q => document.querySelector(q).getBoundingClientRect());
      return { tier: document.querySelector('.server-guilds-btn.active').closest('.standing-match').dataset.matchId, under: Math.round(p.top - b.bottom) };
    });
    const first = await placed();
    expect(first.under, 'opened just below its button').toBe(6);
    const was = (await weekOf(page, '1-1')).list;
    await page.clock.setSystemTime(wvw.recordedAt + wvw.timeline.end - 3 * MIN);
    release();
    await loadSettled(page);
    expect((await weekOf(page, '1-1')).list, 'the week the read brought').not.toBe(was);
    const kept = page.locator('#standingsGridNA').getByRole('button', { name, exact: true });
    await expect(page.locator('.info-popover'), 'the balloon').toBeVisible();
    await expect(kept, 'the button of the open balloon').toHaveAttribute('aria-expanded', 'true');
    await page.clock.runFor(100);
    const last = await placed();
    expect(last.tier, 'the team in another tier').not.toBe(first.tier);
    expect(last.under, 'still just below its button').toBe(6);
    // A screen that held the button where it was opened and does not reach where the redraw took it.
    const reached = await kept.evaluate(b => b.getBoundingClientRect().top);
    await page.setViewportSize({ width: 1280, height: Math.round(reached) - 20 });
    await expect(kept, 'the button, off screen').not.toBeInViewport();
    await page.keyboard.press('Escape');
    await expect(page.locator('.info-popover')).toHaveCount(0);
    await expect(kept).toBeFocused();
    await expect(kept, 'brought to the screen').toBeInViewport({ ratio: 1 });
  });
});

// ---- our copy ahead at the turn ---------------------------------------------
// The NA week turns; every read of the visitor's lands on a group 10 min behind, still on the week that ended, and
// our copy holds the new week of every tier (copyAheadAtTurn). Outside a relink each tier turns as soon as the copy
// has it on the reset's own start; another keeps last week's line-up, waiting.
test.describe('our copy ahead at the turn', () => {
  // Reduced motion: the board is what is read here, not the decoration.
  test.use({ clock: 'playwright', timeline: copyAheadAtTurn(), reducedMotion: 'reduce' });
  const NA_IDS = ['1-1', '1-2', '1-3', '1-4'];
  const turnOf = wvw => wvw.recordedAt + wvw.timeline.end - 6 * MIN;
  // Each NA card: its team names (sorted), its VP figures, whether it waits on the game.
  const naBoard = page => page.evaluate(sel => Object.fromEntries([...document.querySelectorAll(sel)].map(b => [b.dataset.matchId, {
    names: [...b.querySelectorAll('.standing-side-name')].map(e => e.textContent).sort(),
    vp: [...b.querySelectorAll('.standing-vp .stat-value')].map(e => e.textContent),
    waiting: b.querySelectorAll('.standings-waiting').length,
  }])), NA);
  // The team names of each NA tier in the week the timeline serves at `t` (page time).
  const namesAt = async (page, wvw, t) => Object.fromEntries(await Promise.all(NA_IDS.map(async id =>
    [id, (await names(page, wvw.timeline.body(id, t - wvw.recordedAt))).sort()])));
  // Each NA card's team names and the week of the body it draws.
  const shown = async page => {
    const board = await naBoard(page);
    const weeks = await Promise.all(NA_IDS.map(async id => (await weekOf(page, id)).list));
    return Object.fromEntries(NA_IDS.map((id, i) => [id, { names: board[id]?.names, week: weeks[i] }]));
  };
  const lastWeek = async (page, wvw) => {
    const was = await namesAt(page, wvw, turnOf(wvw) - MIN);
    return Object.fromEntries(NA_IDS.map(id => [id, { names: was[id], week: wvw.timeline.body(id, turnOf(wvw) - MIN - wvw.recordedAt).start_time }]));
  };
  // `ms` with the visitor at the page (an input keeps the peek at its fastest for PEEK_ACTIVE_MS, 2 min), in leaps
  // of 10 s, the peek's retry, the shortest period it has.
  const using = async (page, wvw, ms) => {
    await page.evaluate(() => window.dispatchEvent(new Event('scroll')));
    await jump(page, wvw, ms, { times: ms / (10 * 1000) });
  };
  // From before the turn to `ms` past it with the visitor at the page.
  const pastTurn = async (page, wvw, ms) => {
    await page.clock.setSystemTime(turnOf(wvw) + 15 * 1000);
    await using(page, wvw, ms);
  };
  test('a plain reset: the board takes the new week from the copy, and keeps it', async ({ page, wvw }) => {
    await plainReset(page);
    await load(page, wvw);
    await page.locator(NA).first().getByRole('button', { name: /^Show skirmish score trend for / }).first().click();
    await expect(page.locator('.info-popover .trend-count')).toBeVisible();
    await pastTurn(page, wvw, 45 * 1000);
    await expect(page.locator('.info-popover'), 'the open score of the week that ended').toHaveCount(0);
    const now = await wvw.now();
    const fresh = await namesAt(page, wvw, now);
    const was = await lastWeek(page, wvw);
    expect(NA_IDS.some(id => fresh[id].join() !== was[id].names.join()), 'the reset moved teams').toBe(true);
    const want = Object.fromEntries(NA_IDS.map(id => [id, { names: fresh[id], vp: ['0', '0', '0'], waiting: 0 }]));
    expect(await naBoard(page), 'the NA board, 60 s past the reset').toEqual(want);
    // The game's own reads, still on the week that ended, leave the new week up.
    await loadNow(page);
    await loadSettled(page);
    await wvw.settle();
    await using(page, wvw, 60 * 1000);
    expect(await naBoard(page), 'the NA board after a read of the game').toEqual(want);
    // Each team found by ?world= is in its new tier.
    const team = wvw.timeline.body('1-2', now - wvw.recordedAt).all_worlds.red.find(n => n >= 10000);
    expect((await matchForTeam(page, String(team))).id, "a moved team's match").toBe('1-2');
  });

  // Opened just past the turn, the copy comes before the timer that says the reset is no relink.
  test('a page opened after the turn: the timer read last, the board takes the weeks in hand with no other read', async ({ page, wvw }) => {
    await plainReset(page);
    const timer = Promise.withResolvers();
    await page.route('**/wvw/timers/teamAssignment', async route => { await timer.promise; await route.fallback(); });
    await page.clock.setSystemTime(turnOf(wvw) + 60 * 1000);
    await page.goto(wvw.url);
    await expect(page.locator(NA)).toHaveCount(NA_IDS.length);
    await loadSettled(page);
    const was = await lastWeek(page, wvw);
    expect(await shown(page), 'the NA board, the timer unread').toEqual(was);
    const reads = [];
    page.on('request', r => { if (/\/wvw\/matches|\/api\/latest/.test(r.url())) reads.push(r.url()); });
    timer.resolve();
    const fresh = await namesAt(page, wvw, await wvw.now());
    await expect.poll(async () => Object.fromEntries(Object.entries(await naBoard(page)).map(([id, b]) => [id, b.names])), 'the NA board').toEqual(fresh);
    expect(reads, 'reads of the matches').toEqual([]);
  });

  // Which copies turn a tier (its week, a relink, a copy 3 min old): tests/unit/page/standings.test.mjs.
  test('tiers missing from the copy: the others turn, and stay turned', async ({ page, wvw }) => {
    await plainReset(page);
    await copyAltered(page, wvw, (data, now) => {
      if (now >= turnOf(wvw)) data.matches = data.matches.filter(m => !['1-3', '1-4'].includes(m.id));
      return data;
    });
    // A load that fails is tried again within seconds: each failure is counted as it is planned.
    const failedLoads = await countFailedLoads(page);
    await load(page, wvw);
    await page.getByRole('button', { name: 'Show the VP race of NA Tier 1' }).click();
    await expect(page.locator('.info-popover').getByText(/ skirmish(es)? left$/)).toBeVisible();
    await pastTurn(page, wvw, 45 * 1000);
    await expect(page.locator('.info-popover'), 'the open VP race of the week that ended').toHaveCount(0);
    const now = await wvw.now();
    const [fresh, was] = [await namesAt(page, wvw, now), await lastWeek(page, wvw)];
    const want = Object.fromEntries(NA_IDS.map(id => [id, ['1-1', '1-2'].includes(id)
      ? { names: fresh[id], vp: ['0', '0', '0'], waiting: 0 } : { names: was[id].names, vp: [], waiting: 1 }]));
    expect(await naBoard(page), 'the NA board, 60 s past the reset').toEqual(want);
    // The game lists every tier on the week that ended.
    await loadNow(page);
    await loadSettled(page);
    await wvw.settle();
    await using(page, wvw, 60 * 1000);
    expect(await naBoard(page), 'the NA board after a read of the game').toEqual(want);
    const team = wvw.timeline.body('1-2', now - wvw.recordedAt).all_worlds.red.find(n => n >= 10000);
    expect((await matchForTeam(page, String(team))).id, "a moved team's match").toBe('1-2');
    expect(await failedLoads(), 'failed loads').toBe(0);
  });

  // Away over the turn, back 30 s past it: the read on its return asks the copy.
  const awayOverTurn = async (page, wvw, back) => {
    await load(page, wvw);
    await hidden(page, wvw, turnOf(wvw) + back - await wvw.now());
    const copies = [];
    page.on('request', r => { if (/\/api\/latest(\?|$)/.test(r.url())) copies.push(r.url()); });
    await visible(page);
    await wvw.settle();
    await using(page, wvw, 60 * 1000);
    expect(await shown(page), 'the NA board').toEqual(await lastWeek(page, wvw));
    expect(copies.length, 'reads of the copy after the return').toBe(1);
  };

  test('a relink: the board stays on what the game gives, and the peek reads no copy', async ({ page, wvw }) => {
    await awayOverTurn(page, wvw, 30 * 1000);
  });
});

// ---- the region left out of the game's list -------------------------------
// After a plain reset the game's list leaves NA out for 50 min while our copy turns its tiers one by one
// (leftOutAtTurn): a turned tier is live, another keeps last week's line-up. Which copies turn a tier, and which lists
// are filled: tests/unit/page/standings.test.mjs.
// Every number the copy gives of the week that ended is one of these, and no week on show here comes near them.
const OLD = [77777, 77778, 77779], OLD_VP = [777, 778, 779];
const OLD_SHOWN = /(?<![\d.,])(77[789]|77[.,]?77[789]|77\.8k)(?![\d])/i;
function markOld(m) {
  const rank = ['red', 'blue', 'green'].sort((a, b) => m.victory_points[a] - m.victory_points[b]);
  const as = values => Object.fromEntries(rank.map((c, i) => [c, values[i]]));
  const count = o => Object.assign(o, { scores: as(OLD) }, o.kills && { kills: as(OLD), deaths: as([1, 1, 1]) });
  count(m).victory_points = as(OLD_VP);
  for (const map of m.maps) count(map);
  for (const s of m.skirmishes) {
    s.scores = as(OLD);
    for (const map of s.map_scores || []) map.scores = as(OLD);
  }
  return m;
}
// The copy and the kills log with the ended week marked. From `back` to `back` + 3 min past the reset, tier 2, which has
// turned, is given on its old week again, written now.
async function markedOldWeek(page, wvw, turn, back) {
  const rel = min => turn + min * MIN - wvw.recordedAt;
  await copyAltered(page, wvw, (data, now) => {
    for (const e of data.matches) {
      if (e.id === '1-2' && now >= turn + back * MIN && now < turn + (back + 3) * MIN) {
        e.body = JSON.parse(JSON.stringify(wvw.timeline.body('1-2', rel(-1))));
        e.start = Date.parse(e.body.start_time);
      }
      if (e.id[0] !== '1' || e.start >= turn) continue;
      markOld(e.body);
      e.score = OLD[0] + OLD[1] + OLD[2];
    }
    return data;
  });
  const own = wvw.timeline.serve();
  await page.route(/\/api\/kills(\?|$)/, async route => {
    const hit = own.answer(route.request().url(), await wvw.now());
    if (!hit || hit === 'hang' || hit.status !== 200) return route.fallback();
    const log = JSON.parse(hit.body.toString('utf8'));
    log.rows = log.rows.map(([at, id, ...n]) => [at, id, ...(id[0] === '1' && at < turn ? n.map(() => OLD[0]) : n)]);
    await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(log) });
  });
}
// Everything the page says: its text, and what is said of an element without being text.
const said = page => page.evaluate(() => [...document.querySelectorAll('body, body *')].filter(e => !e.closest('script, style')).flatMap(e => [
  ...[...e.childNodes].filter(n => n.nodeType === Node.TEXT_NODE).map(n => n.data),
  ...['aria-label', 'title', 'aria-valuetext'].map(a => e.getAttribute(a)),
]).filter(t => t && t.trim()));
const oldNumbers = async page => (await said(page)).filter(t => OLD_SHOWN.test(t));

for (const [opens, name, steps] of [
  [null, 'a tab open since before the reset', { 6: '', 9: '2', 14: '2', 19: '2', 24: '2', 32: '2 3 4', 42: '1 2 3 4', 46: '1 2 3 4', 54: '1 2 3 4', 61: '1 2 3 4' }],
  [23, 'a page opened 23 min past the reset', { 24: '2', 28: '2', 32: '2 3 4', 42: '1 2 3 4', 46: '1 2 3 4', 54: '1 2 3 4', 61: '1 2 3 4' }],
  [45, 'a page opened with the game refusing this visitor every read', { 46: '1 2 3 4', 54: '1 2 3 4', 61: '1 2 3 4' }],
]) {
  test.describe('NA left out of the game\'s list after the reset', () => {
    test.use({ clock: 'playwright', timeline: leftOutAtTurn({ opens }), reducedMotion: 'reduce' });
    test(name, async ({ page, wvw }) => {
      test.slow();
      await plainReset(page);
      const turn = wvw.recordedAt + wvw.timeline.end - 62 * MIN;
      await markedOldWeek(page, wvw, turn, opens === null ? 15 : 26);
      if (opens === null) {
        await load(page, wvw);
        await expect.poll(async () => (await oldNumbers(page)).length, { message: 'the marked week on show before the reset' }).toBeGreaterThan(20);
        // The week's end_time comes 2 min before the reset. Over it on the page's own timers, a map open: the map
        // stays, and nothing waits for the next load.
        await page.clock.setSystemTime(turn - 2 * MIN - 40000);
        await jump(page, wvw, 30000);
        await openMap(page, wvw, page.locator('.tier-map-btn[aria-label*="NA Tier 1"]'));
        expect((await oldNumbers(page)).length, 'the marked week on show to its end').toBeGreaterThan(20);
        const held = page.locator('.info-popover').getByText('All maps', { exact: true });
        await expect(held, 'the open map counting the objectives held').toBeVisible();
        await jump(page, wvw, 20000);
        expect(await oldNumbers(page), 'numbers of the week 10 s past its end, in the open map and on the board').toEqual([]);
        await expect(held, 'the week over, in the open map').toHaveCount(0);
        await expect(page.locator(".info-popover .wvw-plot g[role='button']").first(), 'the open map').toBeAttached();
        await page.keyboard.press('Escape');
        await expect(page.locator('.info-popover')).toHaveCount(0);
        await expect(page.locator('.tier-map-btn[aria-label*="NA Tier 1"]'), 'its button, on the board drawn under it').toBeFocused();
        await page.clock.setSystemTime(turn + MIN);
      } else {
        await page.goto(wvw.url);
        await wvw.settle();
      }
      for (const [min, turned] of Object.entries(steps)) {
        const left = turn + min * MIN - await wvw.now();
        await jump(page, wvw, left, { times: Math.ceil(left / 30000) });
        expect(await oldNumbers(page), `numbers of the week that ended, ${min} min past the reset`).toEqual([]);
        const board = await cards(page);
        const body = async (id, at) => (await names(page, wvw.timeline.body(id, at - wvw.recordedAt))).sort();
        const teams = await page.evaluate(sel => Object.fromEntries([...document.querySelectorAll(sel)].map(b => [b.dataset.matchId,
          [...b.querySelectorAll('.standing-side-name')].map(e => e.textContent).sort()])), NA);
        const live = turned.split(' ').filter(Boolean).map(t => `1-${t}`);
        expect(ids(board), `the cards, ${min} min past the reset`).toBe('1-1 1-2 1-3 1-4');
        await expect(page.locator('#standingsGridEU > .standing-match'), 'the other region').toHaveCount(5);
        expect(board.filter(c => !c.stale && !c.waiting.length).map(c => c.id), `the live tiers at ${min} min`).toEqual(live);
        // A single tier left is told by the teams the others leave (deduceLineup), its scores waiting.
        const told = live.length < 3 ? live : ids(board).split(' ');
        for (const { id, stale } of board) {
          expect(teams[id], `the teams of ${id} at ${min} min`).toEqual(await body(id, told.includes(id) ? turn + min * MIN : turn - MIN));
          expect(stale, `the sides of ${id} not live at ${min} min`).toBe(live.includes(id) ? 0 : 3);
        }
        // Until a tier turns the region says that its reset is on, the button hidden.
        await expect(page.locator(`.standings-alert .retry-btn${live.length ? '' : ':visible'}`)).toHaveCount(0);
        await expect(page.locator('#relinkBanner')).not.toContainText('unknown');
        if (turned === '2' && min >= 19) {
          // Ten minutes into the one live tier, the Highlights count it, never the week that ended on the others.
          const tiles = page.getByRole('region', { name: 'Highlights, NA' });
          await expect.poll(async () => [...new Set(await tiles.locator('.hl-grid .hl-tier').allTextContents())],
            { message: `the tiers in the Highlights at ${min} min` }).toEqual(['T2']);
          await expect(tiles.getByText('Waiting on the game')).toHaveCount(0);
        }
        const named = await page.getByRole('region', { name: 'Highlights, NA' }).locator('.hl-grid .hl-tier').allTextContents();
        expect(named.filter(t => !live.includes(`1-${t.slice(1)}`)), `tiers in the Highlights, not live in the table at ${min} min`).toEqual([]);
        if (min === '24') {
          const moved = wvw.timeline.body('1-2', turn + min * MIN - wvw.recordedAt).all_worlds.red.find(n => n >= 10000);
          expect((await matchForTeam(page, String(moved))).id, 'the match of a team moved to tier 2').toBe('1-2');
          await page.locator('.tier-map-btn[aria-label*="NA Tier 2"]').click();
          await expect(page.locator(".info-popover .wvw-plot g[role='button']").first()).toBeAttached();
          expect(await oldNumbers(page), 'in the live tier\'s map').toEqual([]);
          await page.keyboard.press('Escape');
          await search(page, wvw.guilds[0]);
          await expect(page.locator('#searchAnswer .search-card')).toBeVisible();
          expect(await oldNumbers(page), 'after a guild\'s search').toEqual([]);
        }
      }
    });
  });
}
