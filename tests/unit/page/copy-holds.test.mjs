// Whether our copy answers the five-minute cycle (js/api.js, copyHolds), on the summary the page holds
// (latestSummaryLearn, whole or merged from a push), on the servers' clock (Date.now() - ownClockLead).
import test from 'node:test';
import assert from 'node:assert/strict';
import { MIN, fresh } from './harness.mjs';

const START = '2026-11-07T02:00:00Z';
const IDS = ['1-1', '1-2', '1-3', '1-4', '2-1', '2-2', '2-3', '2-4', '2-5'];
const shown = IDS.map((id) => ({ id, start_time: START, end_time: '2026-11-14T02:00:00Z', scores: { red: 5, blue: 1, green: 1 } }));

// A page at a whole second; `ages` (ms on the servers' clock, by id; the rest 10 s) taught as one summary.
function holding(ages, { lead = 0, merge = false } = {}) {
  const p = fresh();
  p.clock.now = Math.floor(p.clock.now / 1000) * 1000;
  p.set('ownClockLead', lead);
  const server = p.clock.now - lead;
  const sum = Object.fromEntries(IDS.filter((id) => !merge || id in ages)
    .map((id) => [id, { start: Date.parse(START), score: 7, at: (server - (ages[id] ?? 10e3)) / 1000 }]));
  p.call('latestSummaryLearn', sum, merge);
  const holds = () => { const h = p.call('copyHolds', shown); return h && [...h]; };
  return { p, holds, server };
}

test('copyHolds: a copy older than LATEST_SUMMARY_FRESH_MS cannot answer; at it exactly, it can (js/api.js)', () => {
  const { p } = holding({});
  const FRESH = p.run('LATEST_SUMMARY_FRESH_MS');
  assert.equal(FRESH, 90e3);
  const every = (age) => Object.fromEntries(IDS.map((id) => [id, age]));
  assert.equal(holding(every(5 * MIN)).holds(), null, 'every `at` 5 min old');
  assert.equal(holding(every(2 * MIN)).holds(), null, 'every `at` 2 min old');
  assert.equal(holding(every(FRESH + 1000)).holds(), null, 'every `at` a second past it');
  assert.deepEqual(holding(every(FRESH)).holds(), IDS, 'every `at` on it');
  p.ctx.__next = shown.map((m) => ({ ...m, start_time: '2026-11-14T02:00:00Z' }));
  assert.equal(p.run('copyHolds(__next)'), null, 'a week the summary does not know');
});

test('copyHolds: a match whose own `at` is past LATEST_SUMMARY_FRESH_MS is left to the game, one on it is held (js/api.js)', () => {
  const FRESH = 90e3;
  assert.deepEqual(holding({ '1-3': FRESH }).holds(), IDS, 'on it: held');
  assert.deepEqual(holding({ '1-3': FRESH + 1000 }).holds(), IDS.filter((id) => id !== '1-3'), 'a second past it: the game\'s');
  assert.deepEqual(holding({ '1-3': 9 * MIN, '2-5': 9 * MIN }).holds(), IDS.filter((id) => id !== '1-3' && id !== '2-5'));
  // The newest `at` decides whether the copy answers at all, not the first or the oldest.
  assert.deepEqual(holding(Object.fromEntries(IDS.map((id, i) => [id, i === IDS.length - 1 ? 10e3 : 5 * MIN]))).holds(), ['2-5']);
});

test('copyHolds: a tier of the week on show that the board lacks is the game\'s to list; last week\'s, a relink\'s ended one, is not (js/api.js)', () => {
  const { p } = holding({});
  const without = (id) => { const h = p.call('copyHolds', shown.filter((m) => m.id !== id)); return h && [...h]; };
  assert.equal(without('1-3'), null, 'the game listed the region without tier 3');
  p.call('latestSummaryLearn', { '2-5': { start: Date.parse('2026-10-31T02:00:00Z'), score: 7, at: p.clock.now / 1000 - 10 } }, true);
  assert.deepEqual(without('2-5'), IDS.filter((id) => id !== '2-5'), 'tier 5 ended with last week');
});

test('copyHolds: the age is on the servers\' clock, a device behind or ahead of it (js/api.js)', () => {
  const every = (age) => Object.fromEntries(IDS.map((id) => [id, age]));
  // The device 3 min behind: by its own clock a copy 2 min old would read as written in the future.
  assert.equal(holding(every(2 * MIN), { lead: -3 * MIN }).holds(), null, 'clock 3 min behind, copy 2 min old');
  assert.deepEqual(holding(every(60e3), { lead: -3 * MIN }).holds(), IDS, 'clock 3 min behind, copy 1 min old');
  // The device 3 min ahead: a copy 1 min old is not 4 min old.
  assert.deepEqual(holding(every(60e3), { lead: 3 * MIN }).holds(), IDS, 'clock 3 min ahead, copy 1 min old');
  assert.equal(holding(every(2 * MIN), { lead: 3 * MIN }).holds(), null, 'clock 3 min ahead, copy 2 min old');
});

test('latestSummaryLearn: a push naming one match keeps the others as known, so the copy still holds every week on show (js/api.js)', () => {
  const { p, holds, server } = holding({});
  assert.deepEqual(holds(), IDS);
  // A push of one match, 30 s on: merged, the eight others keep their entries.
  p.clock.now += 30e3;
  p.call('latestSummaryLearn', { '1-1': { start: Date.parse(START), score: 9, at: (server + 30e3 - 1000) / 1000 } }, true);
  assert.deepEqual(holds(), IDS, 'merged: every match still known');
  assert.equal(p.run("latestSummary.get('1-1').score"), 9, 'the pushed entry replaces its own');
  // The same message read as a whole summary: the others are gone, and the copy cannot answer.
  p.call('latestSummaryLearn', { '1-1': { start: Date.parse(START), score: 9, at: (server + 30e3 - 1000) / 1000 } });
  assert.equal(holds(), null, 'a whole summary of one match');
});
