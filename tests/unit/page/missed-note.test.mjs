// When the map's "What happened" summary exists (js/maps-early.js missedMatchOffered, missedNoteFor, MISSED_FOLD_MS),
// run in Node on the page's own functions: the bodies are offered as api.js's keepNewestMatch offers them.
import test from 'node:test';
import assert from 'node:assert/strict';
import { MIN, clone, happened } from './harness.mjs';

const HOUR = 60 * MIN;

test('missedMakeNote: a summary of exactly 2 h is born open beside the map, 1 s more is born folded (js/maps-early.js MISSED_FOLD_MS)', () => {
  const { after, offer } = happened();
  const at = (span) => { const n = offer(after().m, span, 30000); return { span: n.end - n.since, wideOpen: n.wideOpen }; };
  assert.deepEqual(at(2 * HOUR), { span: 2 * HOUR, wideOpen: true });
  assert.deepEqual(at(2 * HOUR + 1000), { span: 2 * HOUR + 1000, wideOpen: false });
  assert.deepEqual(at(90 * MIN), { span: 90 * MIN, wideOpen: true });
});

test('missedMatchOffered: a gap whose last read is exactly 3 min old was a laptop asleep and raises none; 1 s younger raises one (js/maps-early.js)', () => {
  const { after, offer } = happened();
  assert.equal(offer(after().m, 12 * MIN, 3 * MIN), null);
  assert.equal(offer(after().m, 12 * MIN, 3 * MIN - 1000)?.kind, 'pause');
});

test('missedMatchOffered: after a real gap, a body with only the score up raises none (js/maps-early.js)', () => {
  const { after, offer, M0 } = happened();
  const scoreOnly = clone(M0);
  scoreOnly.scores.red += 50;
  assert.equal(offer(scoreOnly, 12 * MIN, 30000), null);
  assert.equal(offer(after().m, 12 * MIN, 30000)?.kind, 'pause', 'control: the same gap with objectives and kills');
});

// A summary up 2 min after its body came; `held` as the box's last paint left it.
function upAndHeld(held, { endIn = null } = {}) {
  const h = happened();
  const a = h.after();
  if (endIn !== null) a.m.end_time = new Date(h.now + endIn).toISOString();
  const n = h.offer(a.m, 12 * MIN, 30000);
  assert.equal(n.kind, 'pause', 'the state: a summary is up');
  n.held = held;
  h.p.clock.now = h.now + 2 * MIN;
  const noteNow = () => h.p.call('missedNoteFor', h.id);
  return { ...h, n, noteNow };
}

test('missedNoteFor: the mouse or the focus on the box keeps the summary past its ten minutes; let go, it goes (js/maps-early.js)', () => {
  const s = upAndHeld(true);
  s.p.clock.now = s.n.until + 4 * MIN;
  assert.equal(s.noteNow(), s.n, 'held, 4 min past its ten');
  s.n.held = false;
  assert.equal(s.noteNow(), null, 'let go, past its ten');
});

for (const held of [false, true]) {
  const how = held ? 'held' : 'not held';
  test(`missedNoteFor: a week that turned takes the summary at once, ${how} (js/maps-early.js)`, () => {
    const s = upAndHeld(held);
    assert.equal(s.noteNow(), s.n, 'control: up, inside its ten minutes');
    const next = clone(s.M0);
    next.start_time = new Date(Date.parse(s.M0.start_time) + 7 * 24 * HOUR).toISOString();
    next.end_time = new Date(Date.parse(s.M0.end_time) + 7 * 24 * HOUR).toISOString();
    s.p.call('keepNewestMatch', next);
    assert.equal(s.p.run(`newestMatches.get('${s.id}').match.start_time`), next.start_time, 'the state: the new week kept');
    assert.ok(s.p.clock.now < s.n.until, 'the state: inside its ten minutes');
    assert.equal(s.noteNow(), null);
  });

  test(`missedNoteFor: a week that ended with no new one up takes the summary, ${how} (js/maps-early.js)`, () => {
    const s = upAndHeld(held, { endIn: 3 * MIN });
    assert.equal(s.noteNow(), s.n, '2 min on, the week still runs');
    s.p.clock.now = s.now + 3 * MIN + 1000;
    assert.ok(s.p.clock.now < s.n.until, 'the state: inside its ten minutes');
    assert.equal(s.p.run(`newestMatches.get('${s.id}').match.start_time`), s.M0.start_time, 'the state: no new week kept');
    assert.equal(s.noteNow(), null);
  });
}

// The page asks every 100 s and gets the same body for 11.5 min, then the body after: the summary keepNewestMatch
// raises, as the map's reads raise it.
function pausedByReads(after, history = []) {
  const h = happened();
  h.history(...history);
  h.p.run('missedNotes.clear(); missedLastOffer.clear()');
  for (let t = 100000; t < 11.5 * MIN; t += 100000) { h.p.clock.now = h.now + t; h.p.call('keepNewestMatch', clone(h.M0)); }
  const back = h.now + 11.5 * MIN;
  h.p.clock.now = back;
  h.p.call('keepNewestMatch', clone(after));
  const note = () => h.p.call('missedNoteFor', h.id);
  assert.equal(note()?.kind, 'pause', 'the state: the reads raised a summary');
  return { ...h, back, note };
}

test('missedView: the score rising after the summary came does not move its end later (js/maps-early.js)', () => {
  const s0 = happened();
  const a = s0.after();
  const s = pausedByReads(a.m);
  const end = s.note().end;
  assert.equal(end, s.back, 'the end: the moment the body came, nothing in the history to date it');
  const rose = clone(a.m);
  rose.scores.red += 1;
  s.p.clock.now = s.back + 4 * MIN;
  s.p.call('keepNewestMatch', rose);
  assert.equal(s.p.call('matchScoreRoseAt', s.id), s.back + 4 * MIN, 'the state: the page saw the score rise');
  assert.equal(s.note().end, end);
});

test('missedView: a kill history ahead of the body kept: the kills and the end are the history\'s (js/maps-early.js)', () => {
  const s0 = happened();
  const a = s0.after();
  for (const map of a.m.maps) for (const o of map.objectives) if (a.taken.includes(o.id)) o.last_flipped = new Date(s0.now - 5 * MIN).toISOString();
  const ahead = clone(a.m);
  ahead.maps[0].kills.red += 2;
  const s = pausedByReads(a.m);
  const rowAt = s.back - MIN;
  s.history(s.sample(s.now - 40 * MIN, s.M0), s.sample(rowAt, ahead));
  const n = s.note();
  assert.equal(n.kills, 52, 'the 50 the body adds and the 2 the history has over it');
  assert.equal(n.end, rowAt);
});

// A summary rebuilt on a newer body (js/maps-early.js missedRefreshNote) after the readings that proved its start left the log.
function refreshedAfterLoss({ proof, fresh }) {
  const { p, id, now, after, offer, sample, history, M0 } = happened();
  const lower = clone(M0); lower.maps[0].kills.red -= 5;
  history(...proof(sample, lower, M0, now));
  const first = after();
  const note = offer(first.m, 12 * MIN, 30000);
  const was = { since: note.since, sure: note.sure };
  history(...fresh(sample, lower, M0, now));
  const next = clone(first.m); next.maps[0].kills.red += 11;
  p.ctx.__kept = { match: first.m, at: now };
  p.call('missedMatchOffered', next, p.ctx.__kept);
  const got = p.run(`missedNotes.get('${id}')`);
  return { was, since: got.since, sure: got.sure, fresh: got !== note, now };
}

test('missedRefreshNote: a start proven by the readings stays sure and where it was when they leave the log (js/maps-early.js)', () => {
  const proof = (sample, lower, M0, now) => [sample(now - 50 * MIN, lower), sample(now - 40 * MIN, M0)];
  const r = refreshedAfterLoss({ proof, fresh: () => [] });
  assert.equal(r.was.sure, true);
  assert.equal(r.fresh, true, 'control: the summary was rebuilt');
  assert.equal(r.sure, true);
  assert.equal(r.since, r.now - 40 * MIN, 'the history\'s own time, not the 12 min of the body kept');
});

test('missedRefreshNote: a start that was only a bound stays a bound when the readings go (js/maps-early.js)', () => {
  const proof = (sample, lower, M0, now) => [sample(now - 40 * MIN, M0)];
  const r = refreshedAfterLoss({ proof, fresh: () => [] });
  assert.equal(r.was.sure, false);
  assert.equal(r.fresh, true);
  assert.equal(r.sure, false);
});

test('missedRefreshNote: a start the newer readings put earlier is taken, not the one kept (js/maps-early.js)', () => {
  const proof = (sample, lower, M0, now) => [sample(now - 50 * MIN, lower), sample(now - 40 * MIN, M0)];
  const fresh = (sample, lower, M0, now) => [sample(now - 70 * MIN, lower), sample(now - 60 * MIN, M0)];
  const r = refreshedAfterLoss({ proof, fresh });
  assert.equal(r.sure, true);
  assert.ok(r.since < r.was.since, 'the earlier proof wins');
});

test('missedRefreshNote: only the reading at the start is left: the start is still sure (js/maps-early.js)', () => {
  const proof = (sample, lower, M0, now) => [sample(now - 50 * MIN, lower), sample(now - 40 * MIN, M0)];
  const r = refreshedAfterLoss({ proof, fresh: (sample, lower, M0, now) => [sample(now - 40 * MIN, M0)] });
  assert.equal(r.sure, true);
  assert.equal(r.since, r.now - 40 * MIN);
});
