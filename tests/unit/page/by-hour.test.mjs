// The rules of the Activity popover's "By hour" side (js/by-hour.js). The answers are shaped as the Worker's readFought
// serves them (worker/index.mjs).
import test from 'node:test';
import assert from 'node:assert/strict';
import { matches, clone, fresh, stubDom } from './harness.mjs';

const H = 3600000;
const p = fresh();
const NA = Date.parse('2027-01-02T02:00:00Z'), EU = Date.parse('2027-01-01T18:00:00Z');
const TEAMS = { red: 11001, blue: 11011, green: 11003 };
const matchOf = (id = '1-2', start = NA) => ({
  ...clone(matches.find((m) => m.id === id)), start_time: new Date(start).toISOString(),
  all_worlds: Object.fromEntries(Object.entries(TEAMS).map(([c, n]) => [c, [1001, n]])),
});
// The nth skirmish, counted whole: `kills` and as many deaths for red, half for blue, none for green.
const row = (n, kills = 100, { late = 0, early = 0, start = NA } = {}) => {
  const since = start / 1000 + (n - 1) * 7200;
  return [n, since + late, since + 7200 - early, kills, kills / 2, 0, kills, kills / 2, 0];
};
// A day's worth of skirmishes, none of them in the first hours of the week's days.
const others = () => Array.from({ length: 14 }, (_, i) => row(i + 1)).filter(([n]) => n % 12 !== 1);
const day = () => Array.from({ length: 12 }, (_, i) => row(i + 1));
const answer = (skirmishes, more = {}) => ({ start: NA, matches: [{ id: '1-2', start: NA, teams: Object.values(TEAMS), skirmishes, ...more }] });
const plain = (x) => JSON.parse(JSON.stringify(x));
const hours = (skirmishes, more) => plain(p.call('hoursOfWeek', matchOf(), answer(skirmishes, more)));
// NA's week starts at 02:00 UTC, EU's at 18:00: the 10th and the 6th of the slots that begin at 08:00.
const FIRST = 9;

test('hoursOfWeek: kills + deaths an hour, all that was counted over all the time it was counted in', () => {
  const week = hours([...day(), row(13, 300, { late: 1800, early: 1800 })]);
  assert.deepEqual(week[FIRST], [267, 133, 0], '(200 + 600) in 2 + 1 hours, and a team with none is 0');
  assert.deepEqual(week[FIRST + 1], [100, 50, 0], '200 in 2 hours');
  assert.deepEqual(hours([row(13, 100, { early: -1200 }), ...others()])[FIRST], [86, 43, 0], '200 in 2 h 20 min: what ran past the end counts too');
  const eu = plain(p.call('hoursOfWeek', matchOf('2-1', EU), { matches: [{ id: '2-1', start: EU, teams: null, skirmishes: Array.from({ length: 12 }, (_, i) => row(i + 5, i ? 100 : 200, { start: EU })) }] }));
  assert.deepEqual([eu[FIRST], eu[5]], [[200, 100, 0], [100, 50, 0]], 'a week counted from its 5th skirmish, and no team ids in the answer');
});

test('hoursOfWeek: a row under an hour counts for the day, not for its hour, which is unknown and not 0', () => {
  assert.deepEqual(hours([row(13, 100, { late: 3600 }), ...others()])[FIRST], [200, 100, 0]);
  for (const cut of [{ late: 3601 }, { early: 3601 }]) assert.equal(hours([row(13, 100, cut), ...others()])[FIRST], null, JSON.stringify(cut));
  assert.equal(hours([row(1, 100, { late: 5400 }), ...day().slice(1)])[FIRST], null, '12 rows, one of 30 minutes');
});

test('hoursOfWeek: nothing under 12 skirmishes, of another week or of other teams', () => {
  assert.equal(hours(day().slice(1)), null, '11');
  assert.ok(hours(day()), '12');
  assert.equal(hours(day(), { start: NA - 168 * H }), null, "last week's");
  assert.equal(hours(day(), { id: '1-1' }), null, 'another tier');
  assert.equal(hours(day(), { teams: [11001, 11011, 11004] }), null, 'another team');
});

test('hoursOfWeek: an answer that is none fails; a broken row is left out', () => {
  for (const broken of [null, [], {}, { matches: {} }]) assert.throws(() => p.call('hoursOfWeek', matchOf(), broken));
  for (const broken of [null, row(1).slice(0, 8), row(1).with(3, null), row(1).with(3, '9')]) {
    assert.equal(hours([broken, ...others()])[FIRST], null, JSON.stringify(broken));
  }
  assert.equal(hours('x'), null);
  assert.equal(p.call('hoursOfWeek', matchOf(), { matches: [null] }), null);
});

test('slotHour: the 2 hours in the zone of who looks, the minutes only where the zone has some', () => {
  const all = (offset) => Array.from({ length: 12 }, (_, i) => p.call('slotHour', i, offset).replace(/\s/g, ' '));
  assert.deepEqual(all(180).slice(7), ['7 PM', '9 PM', '11 PM', '1 AM', '3 AM'], 'São Paulo');
  assert.deepEqual(all(-330).slice(0, 3), ['1:30 PM', '3:30 PM', '5:30 PM'], 'India');
  assert.equal(all(0)[0], '8 AM');
  assert.equal(p.call('daySlot', NA), FIRST);
  assert.equal(p.call('daySlot', NA + 2 * H - 1), FIRST, 'up to its last moment');
  assert.equal(p.call('daySlot', EU), 5);
});

test("showByHour: the browser's own copy answers, but not in the read after an answer it could not use", async () => {
  const q = fresh();
  stubDom(q);
  const asked = [];
  let served = { matches: 'x' };
  q.set('fetchOwnApi', async (...args) => { asked.push(args); return served; });
  const show = () => q.call('showByHour', matchOf());
  assert.equal(await show().catch((e) => e ?? 'no error'), 'no error', 'no numbers: another tap may bring them');
  served = { matches: [] };
  await show(); await show();
  assert.deepEqual(asked, ['default', 'reload', 'default'].map((cache) => ['/api/fought/1', cache]));
  // The answer came, and the sum asks for a name this page does not have.
  q.set('hoursOfWeek', q.run('() => nameOfTheNewerPage()'));
  await assert.rejects(show(), /nameOfTheNewerPage is not defined/);
});

test('the chart opens on the hours of now and says the picked ones: none for hours without numbers, 0 for a true 0', () => {
  const q = fresh();
  stubDom(q);
  // A device 5 hours ahead.
  q.clock.now = NA + 30 * 60000 + 5 * H;
  q.set('ownClockLead', 5 * H);
  const said = (slot) => `${q.call('slotHour', slot)}–${q.call('slotHour', (slot + 1) % 12)}`;
  const names = Object.values(TEAMS).map((id) => q.call('getTeamName', String(id)));
  const chart = q.call('hourChart', matchOf(), Array.from({ length: 12 }, (_, i) => (i === 3 ? null : i === 4 ? [0, 0, 0] : [1200, 600, 30])));
  const range = chart.querySelector('.hour-range');
  const read = () => [chart.querySelector('.hour-when').textContent, ...chart.querySelectorAll('.hour-figure').map((el) => el.textContent)];
  const choose = (slot) => { range.value = String(slot + 1); range.on.input(); };
  assert.deepEqual(read(), [said(FIRST), '1,200', '600', '30']);
  assert.equal(range.attrs['aria-valuetext'], `${said(FIRST)}: ${names[0]} 1,200, ${names[1]} 600, ${names[2]} 30`);
  choose(3);
  assert.deepEqual(read(), [said(3), '–', '–', '–']);
  assert.equal(range.attrs['aria-valuetext'], `${said(3)}: no numbers`);
  choose(4);
  assert.deepEqual(read(), [said(4), '0', '0', '0']);
  assert.equal(chart.querySelector('.hour-hint').textContent, 'tap another hour');
  q.ctx.matchMedia = () => ({ matches: true });
  assert.equal(q.call('hourChart', matchOf(), Array(12).fill(null)).querySelector('.hour-hint').textContent, 'click another hour', 'with a mouse');
  const columns = chart.querySelectorAll('.hour-col');
  assert.deepEqual([3, 4].map((i) => columns[i].textContent), ['–', '']);
});

test('newer numbers reach the Week side alone: the chart on screen stays, and Week is drawn from the newest', async () => {
  const q = fresh();
  stubDom(q);
  q.set('redrawInPlace', (popover, btn, draw) => draw());
  q.set('readLate', async () => {});
  q.set('showByHour', async () => q.call('popCell', 'by-hour', 'chart'));
  const match = matchOf();
  const newer = clone(match);
  newer.kills.red += 1000;
  const pop = q.call('popCell', 'info-popover');
  const draw = q.call('renderActivityInfoPopoverContent', pop, 'Server', match, 'red');
  const panel = pop.querySelector('.pop-kd-panel');
  const tabs = pop.querySelectorAll('.pop-tab');
  const click = (i) => tabs[i].on.click({ stopPropagation() {} });
  const week = panel.textContent;
  click(1);
  panel.firstChild.isConnected = true;
  await new Promise(setImmediate);
  assert.equal(panel.textContent, 'chart');
  draw(newer);
  assert.equal(panel.textContent, 'chart');
  click(0);
  assert.ok(panel.textContent.includes(q.call('withCommas', newer.kills.red)) && panel.textContent !== week);
});

test('a By hour answer that comes after Week was picked is dropped, a failed one says so and the same tab asks again', async () => {
  const q = fresh();
  stubDom(q);
  const asked = [];
  q.set('redrawInPlace', (popover, btn, draw) => draw());
  q.set('readLate', async () => {});
  q.set('showByHour', () => new Promise((answer, fail) => { asked.push({ answer, fail }); }));
  const pop = q.call('popCell', 'info-popover');
  q.call('renderActivityInfoPopoverContent', pop, 'Server', matchOf(), 'red');
  const panel = pop.querySelector('.pop-kd-panel');
  const tabs = pop.querySelectorAll('.pop-tab');
  const click = (i) => tabs[i].on.click({ stopPropagation() {} });
  const settled = () => new Promise(setImmediate);
  const week = panel.textContent;
  click(1);
  const left = panel.firstChild;
  left.isConnected = true;
  await settled();
  click(0);
  left.isConnected = false;
  asked[0].answer(q.call('popCell', 'by-hour', 'chart'));
  await settled();
  assert.equal(panel.textContent, week);
  click(1);
  panel.firstChild.isConnected = true;
  await settled();
  asked[1].fail();
  await settled();
  assert.equal(panel.textContent, "Couldn't load, try again");
  click(1);
  await settled();
  assert.equal(asked.length, 3);
  panel.firstChild.isConnected = true;
  asked[2].fail(new ReferenceError('a page from before it'));
  await settled();
  assert.equal(panel.textContent, "Part of the page didn't load. Reload to fix it.", 'a by-hour.js that does not fit the page');
});
