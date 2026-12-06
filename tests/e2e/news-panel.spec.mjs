// The news panel under the search: the WvW lines of the game's update notes, read from /api/notes once
// the standings are painted. Every answer here is served by the spec, shaped as the Worker serves it
// (worker/notes.mjs, publish): {v, wiki, notes: [{day, update, section, sub, text, type, hotfix, page, link}]}.
import AxeBuilder from '@axe-core/playwright';
import { test, expect } from './support/fixtures.mjs';
import { pastEdge } from './support/edge.mjs';
import { iso } from './support/steps.mjs';
import { hidden, visible } from './support/scenarios.mjs';

const WIKI = 'https://wiki.guildwars2.com/wiki/';
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const DAY = 864e5;

// A line as the Worker serves it, `ago` days before the page opens.
const line = (opens, ago, text, type, extra = {}) => {
  const day = iso(opens - ago * DAY).slice(0, 10);
  const d = new Date(opens - ago * DAY);
  return {
    day, update: `Update - ${MONTHS[d.getUTCMonth()]} ${d.getUTCDate()}, ${d.getUTCFullYear()}`,
    section: 'World vs. World', sub: '', text, type, hotfix: false, page: `${WIKI}Game_updates/${day}`, link: null, ...extra,
  };
};
// The 12:00 UTC of the first day that is still ahead of `opens` by under a day.
const betaEnd = opens => {
  const noon = new Date(opens); noon.setUTCHours(12, 0, 0, 0);
  return noon.getTime() > opens ? noon.getTime() : noon.getTime() + DAY;
};
const untilText = end => `${MONTHS[new Date(end).getUTCMonth()]} ${new Date(end).getUTCDate()}`;
const span = ms => `${Math.floor(ms / 3600e3)}h ${Math.floor(ms / 60e3) % 60}m`;

async function serveNotes(page, body, { status = 200, reads = [] } = {}) {
  await page.route('**/api/notes', async route => {
    reads.push(Date.now());
    await route.fulfill({ status, contentType: 'application/json', body: typeof body === 'string' ? body : JSON.stringify({ v: 'a'.repeat(16), wiki: 1, notes: body }) });
  });
}
const panel = page => page.getByRole('region', { name: 'Game updates for WvW' });

// The newest map as the lead, a rule table, a nerf and a buff with their professions' icons, a fix,
// and a line the rules were not sure of.
const rich = opens => {
  const end = betaEnd(opens);
  return [
    line(opens, 2, `The new Example Borderlands map has replaced the Seared Borderlands map in WvW! The beta for this new map will run until ${untilText(end)}.`, 'event', { link: WIKI + 'Example_Borderlands' }),
    line(opens, 2, 'Fixed an issue that caused the Example Borderlands garrison gate to stay closed after a capture.', 'bug', { section: 'Bug Fixes' }),
    line(opens, 2, 'Siege golems now take part in the War Score of the objective they were built in.', null),
    line(opens, 6, 'Keep captures: 250 → 100 (T0)', 'wvw_rule'),
    line(opens, 6, 'Camp captures: 100 → 50 (T0)', 'wvw_rule'),
    line(opens, 6, 'Tower captures: 150 → 75 (T0)', 'wvw_rule'),
    line(opens, 6, 'Blazing Barrage: Reduced the power coefficient from 1.1 to 0.935 in WvW only.', 'nerf', { section: 'Profession Skills', sub: 'Tempest', link: WIKI + 'Blazing_Barrage' }),
    line(opens, 9, `Supply camps now deliver supply faster during a War Score beta until ${untilText(end)}.`, 'wvw_rule'),
    line(opens, 9, "Death's Retreat: Reduced the initiative cost from 6 to 5 in WvW only.", 'buff', { section: 'Profession Skills', sub: 'Thief' }),
    line(opens, 12, 'Keep waypoints now stay open for 30 seconds after the objective becomes contested.', 'wvw_rule'),
  ];
};

test.describe('the panel and its lines', () => {
  test.use({ viewport: { width: 1280, height: 800 } });

  test('the panel sits right under the search', async ({ page, wvw }) => {
    await serveNotes(page, rich(wvw.opensAt));
    await page.goto(wvw.url);
    await expect(panel(page)).toBeVisible();
    await expect(page.locator('.search-panel + *')).toHaveAttribute('aria-label', 'Game updates for WvW');
  });

  test('each kind of line is drawn: the lead and its countdown, the tags, the icons, the wiki link', async ({ page, wvw }) => {
    await serveNotes(page, rich(wvw.opensAt));
    await page.goto(wvw.url);
    const p = panel(page);
    await expect(p).toBeVisible();
    await expect(p.getByText('Guild Wars 2 Wiki')).toBeVisible();
    await expect(p.getByRole('link', { name: 'wiki ↗' })).toHaveAttribute('href', WIKI + 'Game_updates');
    // The lead: the newest map, its two sentences, the beta's countdown.
    await expect(p.getByRole('link', { name: 'The new Example Borderlands map has replaced the Seared Borderlands map in WvW' })).toHaveAttribute('href', WIKI + 'Example_Borderlands');
    await expect(p.getByText('Beta ends in')).toHaveText(`Beta ends in ${span(betaEnd(wvw.opensAt) - wvw.opensAt)}`);
    await expect(p.getByText(/^\d+ \w+ · New map$/)).toBeVisible();
    // The timeline: the value table as one line, a nerf with its icon, the "Until" tag.
    await expect(p.getByText('Point values')).toBeVisible();
    await expect(p.getByText('3 values changed, starting with Keep captures: 250 → 100 (T0)')).toBeVisible();
    const nerf = p.locator('.news-r').filter({ hasText: 'Blazing Barrage' });
    await expect(nerf.getByText('▼ Nerf')).toBeVisible();
    // The triangle is a drawing; the word stays for a screen reader.
    await expect(nerf.locator('.news-tag-nerf > [aria-hidden="true"]')).toHaveText('▼');
    await expect(nerf.getByText('WvW only')).toBeVisible();
    await expect(nerf.getByRole('img', { name: 'Elementalist' })).toHaveAttribute('src', /^https:\/\/render\.guildwars2\.com\/file\/[0-9A-F]+\/\d+\.png$/);
    await expect(nerf.getByRole('link', { name: 'Blazing Barrage' })).toHaveAttribute('href', WIKI + 'Blazing_Barrage');
    await expect(nerf.getByText('0.935')).toBeVisible();
    const buff = p.locator('.news-r').filter({ hasText: "Death's Retreat" });
    await expect(buff.getByText('▲ Buff')).toBeVisible();
    await expect(buff.getByRole('img', { name: 'Thief' })).toBeVisible();
    await expect(p.locator('.news-r').filter({ hasText: 'Supply camps' }).getByText(`Until ${new Date(betaEnd(wvw.opensAt)).getUTCDate()} ${MONTHS[new Date(betaEnd(wvw.opensAt)).getUTCMonth()].slice(0, 3)}`)).toBeVisible();
    await expect(p.getByText('Rule', { exact: true }).first()).toBeVisible();
    await wvw.settle();
  });

  test('the filters: WvW first, All adds the fixes and the line with no label, Fixes only the fixes', async ({ page, wvw }) => {
    await serveNotes(page, rich(wvw.opensAt));
    await page.goto(wvw.url);
    const p = panel(page);
    await expect(p).toBeVisible();
    const fixText = 'Fixed an issue that caused the Example Borderlands garrison gate';
    const bare = 'Siege golems now take part in the War Score';
    await expect(p.getByRole('button', { name: 'WvW' })).toHaveAttribute('aria-pressed', 'true');
    await expect(p.getByText(fixText)).toHaveCount(0);
    await expect(p.getByText(bare)).toHaveCount(0);
    await p.getByRole('button', { name: 'All' }).click();
    await expect(p.getByRole('button', { name: 'All' })).toHaveAttribute('aria-pressed', 'true');
    await expect(p.getByRole('button', { name: 'All' })).toBeFocused();
    await expect(p.getByText(fixText)).toBeVisible();
    // The line the rules were not sure of: as it came, with no tag.
    const row = p.locator('.news-r').filter({ hasText: bare });
    await expect(row).toBeVisible();
    await expect(row.locator('.news-tag')).toHaveCount(0);
    await expect(p.locator('.news-r').filter({ hasText: fixText }).getByText('Fix', { exact: true })).toBeVisible();
    await p.getByRole('button', { name: 'Fixes' }).click();
    await expect(p.getByText(fixText)).toBeVisible();
    await expect(p.getByText(bare)).toHaveCount(0);
    await expect(p.getByText('Blazing Barrage')).toHaveCount(0);
    await p.getByRole('button', { name: 'WvW' }).click();
    await expect(p.getByText(fixText)).toHaveCount(0);
    await wvw.settle();
  });

  test('with All, today\'s line and the same day of last year\'s sit under two days, the old one with its year', async ({ page, wvw }) => {
    const now = new Date(wvw.opensAt);
    const before = new Date(wvw.opensAt).setUTCFullYear(now.getUTCFullYear() - 1);
    const ago = Math.round((wvw.opensAt - before) / DAY);
    const old = new Date(wvw.opensAt - ago * DAY);
    const label = d => `${d.getUTCDate()} ${MONTHS[d.getUTCMonth()].slice(0, 3)}`;
    await serveNotes(page, [line(wvw.opensAt, 0, 'Fixed an issue with the gates today.', 'bug', { section: 'Bug Fixes' }), line(wvw.opensAt, ago, 'Fixed an issue with the gates last year.', 'bug', { section: 'Bug Fixes' })]);
    await page.goto(wvw.url);
    const p = panel(page);
    await p.getByRole('button', { name: 'All' }).click();
    const days = p.locator('.news-d');
    await expect(days).toHaveCount(2);
    await expect(days.locator('.news-dt')).toHaveText([`${label(now)} · Update ↗`, `${label(old)} ${old.getUTCFullYear()} · Update ↗`]);
    await expect(p.locator('.news-r')).toHaveCount(2);
    await expect(p.locator('.news-r').nth(0)).toContainText('today');
    await expect(p.locator('.news-r').nth(1)).toContainText('last year');
    await wvw.settle();
  });

  // Which stored values open which filter is the rule's (news.test.mjs); here, that the choice reaches the storage and back.
  test('the chosen filter is kept across a reload', async ({ page, wvw }) => {
    await serveNotes(page, rich(wvw.opensAt));
    await page.goto(wvw.url);
    const p = panel(page);
    await expect(p).toBeVisible();
    await p.getByRole('button', { name: 'All' }).click();
    await page.reload();
    await expect(p.getByRole('button', { name: 'All' })).toHaveAttribute('aria-pressed', 'true');
    await expect(p.getByText('Fixed an issue that caused the Example Borderlands garrison gate')).toBeVisible();
    await expect(p.getByText('Siege golems now take part in the War Score')).toBeVisible();
    await wvw.settle();
  });

  test('a link that is not a page of the wiki is never an href, and the text is never markup', async ({ page, wvw }) => {
    // Which links are kept is the rule's (news.test.mjs); here, what reaches the page. Three lines, three days, all on show.
    const markup = '<img src=x onerror="window.pwned=1"> Keep rule: now stricter in WvW.';
    await serveNotes(page, [
      line(wvw.opensAt, 70, 'Gates now stay shut for 5 seconds.', 'wvw_rule', { link: 'javascript:window.pwned=1', page: 'https://wiki.guildwars2.com@evil.example/wiki/Gate' }),
      line(wvw.opensAt, 71, markup, 'wvw_rule', { link: 'https://wiki.guildwars2.com/other/Path' }),
      line(wvw.opensAt, 72, 'Keeps now hold for 12 seconds.', 'wvw_rule', { link: 'https://user:pw@wiki.guildwars2.com/wiki/Stonemist_Castle?x=1#Notes' }),
    ]);
    await page.goto(wvw.url);
    const p = panel(page);
    await expect(p).toBeVisible();
    await p.getByRole('button', { name: 'All' }).click();
    // The markup is text, shown whole.
    await expect(p.getByText('<img src=x onerror="window.pwned=1">', { exact: false })).toBeVisible();
    // No icon, no element of the answer's making.
    await expect(p.locator('img')).toHaveCount(0);
    expect(await page.evaluate(() => window.pwned)).toBeUndefined();
    const hrefs = await p.getByRole('link').evaluateAll(links => links.map(a => a.href));
    expect(hrefs.length, 'the wiki link of the header, and the line with a real link').toBeGreaterThanOrEqual(2);
    for (const h of hrefs) {
      const u = new URL(h);
      expect(u.origin, `href ${h}`).toBe('https://wiki.guildwars2.com');
      expect(u.username, `href ${h}`).toBe('');
      expect(u.pathname.startsWith('/wiki/'), `href ${h}`).toBe(true);
    }
    // A real page of the wiki is kept, rebuilt without its userinfo and query.
    await expect(p.getByRole('link', { name: 'Keeps now hold for 12 seconds.' })).toHaveAttribute('href', WIKI + 'Stonemist_Castle#Notes');
    await expect(p.getByRole('link', { name: 'Gates now stay shut for 5 seconds.' })).toHaveCount(0);
    await expect(p.getByText('Gates now stay shut for 5 seconds.')).toBeVisible();
    await wvw.settle();
  });
});

test.describe('no answer, no panel', () => {
  test.use({ viewport: { width: 1280, height: 800 } });

  // The other answers that make no panel (not JSON, no notes, lines out of shape) are the rule's (news.test.mjs).
  test('a server error: the panel is not made, and its styles are not read', async ({ page, wvw }) => {
    wvw.allowLog(/api\/notes/);
    const reads = [];
    const sheets = [];
    page.on('request', r => { if (r.url().endsWith('/css/news.css')) sheets.push(r.url()); });
    await serveNotes(page, '{"error":"down"}', { status: 503, reads });
    await page.goto(wvw.url);
    await expect(page.locator('#standingsGridNA > .standing-match').first()).toBeVisible();
    await expect.poll(() => reads.length).toBe(1);
    await wvw.settle();
    await expect(panel(page)).toHaveCount(0);
    expect(sheets, 'the panel\'s styles read for nothing').toEqual([]);
  });

  test('with the notes route unreachable the page still opens', async ({ page, wvw }) => {
    wvw.allowLog(/api\/notes/);
    await page.route('**/api/notes', route => route.abort('failed'));
    await page.goto(wvw.url);
    await expect(page.locator('#standingsGridNA > .standing-match').first()).toBeVisible();
    await wvw.settle();
    await expect(panel(page)).toHaveCount(0);
  });
});

test.describe('when it loads', () => {
  test.use({ viewport: { width: 1280, height: 800 } });

  test('the notes are asked for after the standings are painted, once, and the styles come with the panel', async ({ page, wvw }) => {
    const seen = [];
    page.on('request', r => {
      if (r.url().endsWith('/api/notes')) seen.push('notes');
      if (r.url().endsWith('/css/news.css')) seen.push('sheet');
    });
    await serveNotes(page, rich(wvw.opensAt));
    // The standings' reads are held past the page's load, every script run: the notes come only after their answers.
    let release;
    const held = new Promise(r => { release = r; });
    let asked = 0;
    await page.route(/api\.guildwars2\.com\/v2\/wvw\/matches/, async route => { asked++; await held; seen.push('matches'); await route.fallback(); });
    await page.goto(wvw.url);
    await expect.poll(() => asked, 'the standings asked for').toBeGreaterThan(0);
    expect(seen, 'nothing of the panel while the standings are held').toEqual([]);
    release();
    await expect(page.locator('#standingsGridNA > .standing-match').first()).toBeVisible();
    await expect(panel(page)).toBeVisible();
    await wvw.settle();
    expect(seen.filter(x => x !== 'matches'), 'the notes once, then the panel\'s styles').toEqual(['notes', 'sheet']);
    expect(seen.indexOf('notes'), 'the notes after an answer of the standings').toBeGreaterThan(seen.indexOf('matches'));
  });
});

test.describe('the clock', () => {
  test.use({ viewport: { width: 1280, height: 800 }, clock: 'playwright' });

  test('the beta countdown runs down by the minute, and the line goes back to its kind when the beta is over', async ({ page, wvw }) => {
    await serveNotes(page, rich(wvw.opensAt));
    await page.goto(wvw.url);
    const p = panel(page);
    const end = betaEnd(wvw.opensAt);
    await expect(p.getByText('Beta ends in')).toHaveText(`Beta ends in ${span(end - wvw.opensAt)}`);
    // fastForward jumps the minute firing each due timer once: the page's frame loops would otherwise run every frame of it.
    const run = async ms => { await page.clock.fastForward(ms); await page.clock.runFor(1000); };
    await run(60000);
    await expect(p.getByText('Beta ends in')).toHaveText(`Beta ends in ${span(end - wvw.opensAt - 60000)}`);
    await page.clock.setSystemTime(end + 5 * 60000);
    await run(60000);
    await expect(p.getByText('Beta ends in')).toHaveCount(0);
    const supply = p.locator('.news-r').filter({ hasText: 'Supply camps' });
    await expect(supply.getByText('Rule', { exact: true })).toBeVisible();
    await expect(supply.getByText(/^Until /)).toHaveCount(0);
  });

  test('a filter button holding the focus does not stop the countdown, and keeps the focus', async ({ page, wvw }) => {
    await serveNotes(page, rich(wvw.opensAt));
    await page.goto(wvw.url);
    const p = panel(page);
    const end = betaEnd(wvw.opensAt);
    await expect(p.getByText('Beta ends in')).toBeVisible();
    await p.getByRole('button', { name: 'All' }).click();
    await expect(p.getByRole('button', { name: 'All' })).toBeFocused();
    const all = await p.getByRole('button', { name: 'All' }).elementHandle();
    await page.clock.fastForward(60000);
    await page.clock.runFor(1000);
    await expect(p.getByText('Beta ends in')).toHaveText(`Beta ends in ${span(end - wvw.opensAt - 60000)}`);
    // The same node, not one drawn again: a screen reader is not told of a new control every minute.
    expect(await page.evaluate(b => document.activeElement === b && b.isConnected, all), 'the very button still holds the focus').toBe(true);
    await expect(p.getByRole('button', { name: 'All' })).toHaveAttribute('aria-pressed', 'true');
  });

  test('a beta that ends while the tab is hidden is gone from the panel when the tab is seen again', async ({ page, wvw }) => {
    await serveNotes(page, rich(wvw.opensAt));
    await page.goto(wvw.url);
    const p = panel(page);
    await expect(p.getByText('Beta ends in')).toBeVisible();
    await hidden(page, wvw, betaEnd(wvw.opensAt) - wvw.opensAt + 5 * 60000);
    // The minute's tick comes while hidden, and does nothing until the tab is seen.
    await page.clock.fastForward(60000);
    await page.clock.runFor(1000);
    await expect(p.getByText('Beta ends in')).toBeVisible();
    await visible(page);
    await expect(p.getByText('Beta ends in')).toHaveCount(0);
    await expect(p.locator('.news-r').filter({ hasText: 'Supply camps' }).getByText(/^Until /)).toHaveCount(0);
  });
});

// The day of the timeline links to that day's whole notes; the lead takes the link of its own day, said once.
test('390 px: a day is a link to its notes with a 44 px target that covers no other link; the lead and its day are one label', async ({ page, wvw }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const full = ago => { const d = new Date(wvw.opensAt - ago * DAY); return `${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]}`; };
  const short = ago => full(ago).replace(/(\w{3})\w*$/, '$1');
  const notes = [
    line(wvw.opensAt, 2, 'The new Example Borderlands map has replaced the Seared Borderlands map in WvW!', 'event', { link: WIKI + 'Example_Borderlands' }),
    line(wvw.opensAt, 2, 'Keep waypoints now stay open for 30 seconds after the objective becomes contested.', 'wvw_rule'),
    line(wvw.opensAt, 6, 'Gates now hold longer.', 'wvw_rule'),
    line(wvw.opensAt, 9, 'Camps now give more supply.', 'wvw_rule'),
  ];
  await serveNotes(page, notes);
  await page.goto(wvw.url);
  const p = panel(page);
  await expect(p).toBeVisible();
  const notesOf = ago => p.getByRole('link', { name: `${full(ago)}, game update notes` });
  // The timeline's day: the label as seen, the name that holds it, the whole note, a new tab.
  const day = notesOf(6);
  await expect(day).toHaveText(`${short(6)} · Update ↗`);
  await expect(day).toHaveAttribute('href', `${WIKI}Game_updates/${iso(wvw.opensAt - 6 * DAY).slice(0, 10)}`);
  await expect(day).toHaveAttribute('target', '_blank');
  await expect(day).toHaveAttribute('rel', 'noopener');
  // The lead's day is the timeline's first: the lead's label carries the link, and the day has no second label.
  const lead = notesOf(2);
  await expect(lead).toHaveCount(1);
  await expect(lead).toHaveText('Update ↗');
  await expect(lead).toHaveAttribute('href', `${WIKI}Game_updates/${iso(wvw.opensAt - 2 * DAY).slice(0, 10)}`);
  await expect(p.getByText(`${short(2)} · New map`)).toBeVisible();
  await expect(p.getByText(`${short(2)} · Update`)).toHaveCount(0);
  await expect(p.locator('.news-r').filter({ hasText: 'Keep waypoints' })).toBeVisible();
  await expect(p.locator('.news-d')).toHaveCount(1);
  // The target: 44 px of finger, 18 px above the 14 px label and 12 below, and no other link under it.
  for (const link of [lead, day]) {
    await link.scrollIntoViewIfNeeded();
    const box = await link.boundingBox();
    expect(box.height, 'the label is 14 px of text').toBeLessThanOrEqual(15);
    for (const y of [-17, box.height + 11]) await link.hover({ position: { x: box.width / 2, y }, trial: true, timeout: 2000 });
  }
  // The title's top edge, under the lead link's centre: the lead link's target must stop above it.
  const title = p.getByRole('link', { name: /^The new Example Borderlands map/ });
  const [leadBox, titleBox] = [await lead.boundingBox(), await title.boundingBox()];
  await title.hover({ position: { x: leadBox.x + leadBox.width / 2 - titleBox.x, y: 1 }, trial: true, timeout: 2000 });
  await p.locator('.news-r').filter({ hasText: 'Gates now hold' }).getByText('Gates now hold longer.').hover({ trial: true, timeout: 2000 });
  await wvw.settle();
  const m = await page.evaluate(pastEdge);
  expect(m.past, `past the edge of ${m.inner} px`).toEqual([]);
  const result = await new AxeBuilder({ page }).include('.news-panel').withRules(['color-contrast', 'link-name']).analyze();
  expect(result.violations, 'axe on the panel').toEqual([]);
});

// The narrowest screen; the page at rest at every width is layout-overflow.spec.mjs's, where no notes are served.
test('320 px: the panel fits, lead and timeline both', async ({ page, wvw }) => {
  await page.setViewportSize({ width: 320, height: 800 });
  await serveNotes(page, rich(wvw.opensAt));
  await page.goto(wvw.url);
  const p = panel(page);
  await expect(p).toBeVisible();
  await p.getByRole('button', { name: 'All' }).click();
  await expect(p.getByText('Beta ends in')).toBeVisible();
  await wvw.settle();
  const m = await page.evaluate(pastEdge);
  expect(m.past, `past the edge of ${m.inner} px`).toEqual([]);
  const box = await p.boundingBox();
  expect(box.x + box.width, 'the panel inside the screen').toBeLessThanOrEqual(320);
});
