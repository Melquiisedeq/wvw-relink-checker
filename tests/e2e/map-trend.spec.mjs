// The skirmish trend's match is served and its score's time is the page's clock when it rose (page.clock).
//
// Each test opens a new page and asks of the game only what the recording
// holds: the tier's match (?id=), the lists, and the guild tactics, which the
// recording answers one by one in any order (support/recordings.mjs). A read it
// cannot answer fails the test, naming the address.
import { test, expect } from './support/fixtures.mjs';
import { answer } from './support/faults.mjs';
import { recordedJson, load } from './support/steps.mjs';
import { loadNow, loadSettled } from './support/page.mjs';

test.use({ viewport: { width: 1280, height: 900 }, locale: 'en-US' });

const ALL = 'https://api.guildwars2.com/v2/wvw/matches?ids=all';

// The skirmish trend, red's, of NA tier 1's match (1-1) served with a case's blocks: the page sees the
// body a point lower first, then its score rise with the page's clock at the case's `at` (the score's
// time), and the trend opens with the clock stood at `now`.
const H = 3600000;
const MIN = 60000;
const sk = n => ({ scores: { red: n, blue: n, green: n } });
const iso = t => new Date(t).toISOString();

async function trendSeen(page, wvw, { start, blocks, at, now }) {
  const id = '1-1';
  const recorded = recordedJson(ALL);
  const match = { ...structuredClone(recorded.find(m => m.id === id)),
    start_time: iso(start), end_time: iso(start + 168 * H), skirmishes: blocks.map(sk) };
  let body = { ...match, scores: { ...match.scores, red: match.scores.red - 1 } };
  await answer(page, ALL, () => recorded.map(m => (m.id === id ? body : m)));
  await load(page, wvw);
  // The same body just before: it ends the gap of the jump, so the rise is one the page watched.
  await page.clock.setFixedTime(at - 10e3);
  await loadNow(page, 'manual');
  await loadSettled(page);
  body = match;
  await page.clock.setFixedTime(at);
  await loadNow(page, 'manual');
  await loadSettled(page);
  await page.clock.setFixedTime(now);
  await page.locator(`.standing-match[data-match-id="${id}"] .side-red`)
    .getByRole('button', { name: /^Show skirmish score trend for / }).click();
  return page.locator('.info-popover--trend').textContent();
}

// The trend's rules, every case of the stalled data and the pace, are in tests/unit/page/stat-popovers.test.mjs; here
// the button opens on the score's time the page saw rise: the body 10 min behind the clock, 60 min into block 65, which
// holds 500 points, is told by its own minute.
const PLAY = [...Array(64).fill(1000), 500];
const BLOCK = 128 * H;
const CASE = { blocks: PLAY, at: BLOCK + 50 * MIN, now: BLOCK + 60 * MIN };

test.describe('skirmish trend', () => {
  test.use({ clock: 'playwright' });
  test('the button opens the trend on the score\'s time the page saw rise', async ({ page, wvw }) => {
    const start = wvw.opensAt + H - CASE.at;
    const out = await trendSeen(page, wvw, { start, blocks: CASE.blocks, at: start + CASE.at, now: start + CASE.now });
    expect(out, 'the body\'s own minute, and the pace from it').toMatch(/500 by minute 50 · on pace for\s*1,200/);
  });
});
