// js/api.js fetchMatches while it waits on /api/latest (mergeLatest, LATEST_WAIT_MS): a newer body of
// the same match that lands during the wait is the one the list hands out.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fresh, timers, openMatch, clone } from './harness.mjs';

const URL_OF = (id) => `https://api.guildwars2.com/v2/wvw/matches?ids=${id}`;
const sum = (m) => ['red', 'blue', 'green'].reduce((n, c) => n + Number(m.scores[c]), 0);
const tick = () => new Promise((ok) => setImmediate(ok));

// The game's list answers the recorded body; our copy never answers, so the list waits the page's 1.2 s.
// `meanwhile`: what lands while it waits.
async function listRead(meanwhile) {
  const p = fresh();
  const clock = timers(p);
  const rec = clone(openMatch);
  p.ctx.__rec = rec;
  let copyReads = 0;
  p.run('fetchJson = async () => [__rec]');
  p.set('latestRead', () => { copyReads++; return new Promise(() => {}); });
  const list = p.call('fetchMatches', URL_OF(rec.id), 8000, ['1']);
  for (let i = 0; i < 5; i++) await tick();
  assert.equal(copyReads, 1, 'the list read asked our copy');
  meanwhile(p, rec);
  clock.run(p.run('LATEST_WAIT_MS'));
  return { rec, scores: clone(await list).map(sum) };
}

test('fetchMatches: a list read waiting on /api/latest hands out the newer body that landed meanwhile (js/api.js)', async () => {
  const { rec, scores } = await listRead((p, m) => {
    p.call('keepNewestMatch', { ...clone(m), scores: { ...m.scores, red: Number(m.scores.red) + 5 } });
  });
  assert.deepEqual(scores, [sum(rec) + 5]);
});

test('fetchMatches: with nothing landing during the wait, the list hands out the game\'s body (js/api.js)', async () => {
  const { rec, scores } = await listRead(() => {});
  assert.deepEqual(scores, [sum(rec)]);
});
