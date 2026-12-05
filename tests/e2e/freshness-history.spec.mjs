// /api/latest, the second read of the matches: bodies of the live matches as JSON with
// only the running skirmish, the finished ones at /api/history, read once per version.
import { test, expect } from './support/fixtures.mjs';
import { historyOf, liveOf } from './support/gw2.mjs';
import { load, recordedJson } from './support/steps.mjs';
import { recording } from './support/recordings.mjs';
import { keptBody, scoreOf } from './support/page.mjs';

test.use({ viewport: { width: 1280, height: 800 } });

const LATEST = /\/api\/latest(\/summary)?$/;
const HISTORY = /\/api\/history\/([12])\?v=(\d+)$/;
const JSON_HEADERS = { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*', 'Cache-Control': 'no-store' };
const sum = m => ['red', 'blue', 'green'].reduce((n, c) => n + m.scores[c], 0);
// Answers /api/latest (and its summary, which is the same list without the bodies) with `body`.
async function serve(page, body) {
  const state = { reads: 0 };
  await page.route(LATEST, async route => {
    if (route.request().method() !== 'GET') return route.fallback();
    const summary = route.request().url().endsWith('/summary');
    if (!summary) state.reads++;
    const out = summary
      ? Object.fromEntries(body.matches.filter(m => typeof m.id === 'string').map(m => [m.id, { start: m.start, score: m.score, at: m.at, by: m.by }]))
      : body;
    await route.fulfill({ status: 200, body: JSON.stringify(out), headers: JSON_HEADERS });
  });
  return state;
}

// Answers /api/history with `answer(region, v)`: a value, a text as it is, or null for the Worker's 404.
// Returns the versions asked, as "region?v".
async function serveHistory(page, wvw, answer) {
  const asked = [];
  wvw.allowLog(/\/api\/history\//);
  await page.route(HISTORY, async route => {
    const [, region, v] = HISTORY.exec(route.request().url());
    asked.push(region + '?' + v);
    const out = answer(region, Number(v));
    await route.fulfill(out ? { status: 200, body: typeof out === 'string' ? out : JSON.stringify(out), headers: JSON_HEADERS }
      : { status: 404, body: 'not found', headers: { ...JSON_HEADERS, 'Content-Type': 'text/plain' } });
  });
  return asked;
}

const all = recordedJson('https://api.guildwars2.com/v2/wvw/matches?ids=all');
const [a, b] = all.filter(m => Date.parse(m.end_time) > recording().recordedAt).slice(0, 2);
const bump = (m, n) => ({ ...m, scores: { ...m.scores, red: m.scores.red + n } });
// An entry of /api/latest, with the whole body (every skirmish in it, so no history is asked).
const entry = (id, m, start = Date.parse(m.start_time)) => ({ id, start, score: sum(m), at: 0, by: 'check-page', v: 2, body: m });

// Format 2 as the readers send it: the live part, its finished skirmishes apart. What is read when, and what is
// not joined, is api.test.mjs's (tests/unit/page): here, the joined body reaches the list.
test('the history of format 2 is joined in front of the running skirmish, and the body reaches the list', async ({ page, wvw }) => {
  const live = (m, n = 5000) => entry(m.id, liveOf(bump(m, n)));
  // What the Worker answers for the region at version v: the matches whose history is that long.
  const version = (region, v) => {
    const held = [a, b].filter(x => x.id[0] === region && historyOf(x).length === v);
    return held.length ? { v, start: Date.parse(held[0].start_time), matches: Object.fromEntries(held.map(x => [x.id, historyOf(x)])) } : null;
  };
  await serve(page, { at: 0, matches: [live(a), live(b)] });
  const asked = await serveHistory(page, wvw, version);
  await load(page, wvw);
  await expect.poll(() => scoreOf(page, a.id), `${a.id}, the newer body on the list`).toBe(sum(a) + 5000);
  expect((await keptBody(page, a.id)).skirmishes, `${a.id}: its history and the running skirmish, as the game gives them`).toEqual(a.skirmishes);
  expect((await keptBody(page, b.id)).skirmishes, `${b.id}: the same`).toEqual(b.skirmishes);
  expect(asked.length, 'reads of the history').toBeGreaterThan(0);
});
