// The guild search, one name: the answer card (team, tier, region, rivals as the standings
// have them), the last guilds found offered as you type, the field's limit, the arrow that
// brings the tier into view with the spotlight and the guild's strip, the Closest match's tap
// and the spotlight's timers, and the crest that lands on the answer.
import { test, expect } from './support/fixtures.mjs';
import { answer, hold } from './support/faults.mjs';
import { answered, frames, load, recordedJson, search } from './support/steps.mjs';

test.use({ viewport: { width: 1280, height: 800 } });

const field = page => page.getByRole('combobox', { name: 'Guild name, exactly as in game' });
const card = page => page.locator('#searchAnswer .search-card');

// The tier in the standings that holds `team`, read off the board: its number and the other two teams.
async function tierOf(page, team) {
  const side = page.locator('.standing-side', { has: page.locator('.standing-side-name', { hasText: new RegExp(`^${team}$`) }) });
  const tier = page.locator('.standing-match', { has: side });
  const names = await tier.locator('.standing-side-name').allTextContents();
  return { tier, names };
}

test('a guild found: its team, tier and rivals as the standings have them, asked of the game once', async ({ page, wvw }) => {
  await load(page, wvw);
  const asked = [];
  page.on('request', r => { if (r.url().startsWith('https://api.guildwars2.com/v2/guild/')) asked.push(r.url()); });
  await search(page, wvw.guilds[0]);
  await expect(card(page)).toBeVisible();
  await expect(card(page).locator('.search-who')).toHaveText(new RegExp(`is on$`));
  const team = await card(page).locator('.search-team').textContent();
  const { names } = await tierOf(page, team);
  expect(names, "the team's tier in the standings").toContain(team);
  const rivals = await card(page).locator('.search-rival').allTextContents();
  expect(rivals.sort(), 'the rivals are the other two teams of its tier').toEqual(names.filter(n => n !== team).sort());
  await expect(card(page).locator('.search-tier b')).toHaveText(/^Tier \d$/);
  await expect(card(page).locator('.search-tier span')).toHaveText(/^(NA|EU)$/);
  expect(asked.filter(u => u.includes('/guild/search?')).length, 'one name search').toBe(1);
  await expect(page.getByRole('button', { name: new RegExp(`^Show ${team} in the standings`) })).toBeVisible();
  await wvw.settle();
});

test('the guilds found are offered as you type, kept across a reload; the old pasted list is deleted', async ({ page, wvw }) => {
  await load(page, wvw);
  await page.evaluate(() => localStorage.setItem('wvw-relink-checker:guilds', 'An Old Pasted List'));
  await search(page, wvw.guilds[0]);
  const guild = (await card(page).locator('.search-who').textContent()).replace(/ is on$/, '');
  await expect(page.locator('#recentGuilds option')).toHaveCount(1);
  await expect(page.locator('#recentGuilds option')).toHaveAttribute('value', guild);
  await page.reload();
  await expect(field(page)).toHaveAttribute('list', 'recentGuilds');
  await expect(page.locator('#recentGuilds option')).toHaveAttribute('value', guild);
  expect(await page.evaluate(() => localStorage.getItem('wvw-relink-checker:guilds')), 'the old key, gone').toBeNull();
  await wvw.settle();
});

// The offered list: the name as the game spells it (asked by id here), newest first, a name
// once whatever its case, eight at most.
test('the guilds offered: the game\'s spelling first, no repeats, eight at most', async ({ page, wvw }) => {
  const GAME = 'https://api.guildwars2.com/v2/';
  const G = 'AAAAAAAA-0000-4000-8000-000000000005';
  const teamId = recordedJson(GAME + 'wvw/matches?ids=all').find(m => m.id.startsWith('1-')).all_worlds.red.find(n => n >= 10000);
  const before = ['kept guild', ...[2, 3, 4, 5, 6, 7, 8, 9].map(n => `Guild ${n}`)];
  await load(page, wvw);
  await page.evaluate(l => localStorage.setItem('wvw-relink-checker:recent-guilds', l), JSON.stringify(before));
  await answer(page, GAME + 'wvw/guilds/na', { [G]: teamId });
  await answer(page, `${GAME}guild/${G}`, { id: G, name: 'Kept Guild', tag: 'KPT' });
  await search(page, G);
  await expect(card(page).locator('.search-who')).toHaveText('Kept Guild is on');
  const offered = () => page.locator('#recentGuilds option').evaluateAll(os => os.map(o => o.value));
  await expect.poll(offered).toEqual(['Kept Guild', ...before.slice(1, 8)]);
  await wvw.settle();
});

test('a broken list of guilds found is read as empty, or as the names it holds', async ({ page, wvw }) => {
  const KEY = 'wvw-relink-checker:recent-guilds';
  const offered = () => page.locator('#recentGuilds option').evaluateAll(os => os.map(o => o.value));
  await load(page, wvw);
  for (const [kept, read] of [['{not json', []], ['{"a":"Kept"}', []], ['[1,"Kept",null]', ['Kept']]]) {
    await page.evaluate(([k, v]) => localStorage.setItem(k, v), [KEY, kept]);
    await page.reload();
    await expect(field(page)).toBeVisible();
    expect(await offered(), kept).toEqual(read);
  }
  await search(page, wvw.guilds[0]);
  const guild = (await card(page).locator('.search-who').textContent()).replace(/ is on$/, '');
  await expect.poll(offered, 'the search after it still kept').toEqual([guild, 'Kept']);
  await wvw.settle();
});

// Check on an empty field asks nothing; Enter while a search is asking starts no second one.
test('an empty field asks the game nothing, and Enter during a search does not ask again', async ({ page, wvw }) => {
  await load(page, wvw);
  const asked = [];
  page.on('request', r => { if (r.url().startsWith('https://api.guildwars2.com/v2/guild/search?')) asked.push(r.url()); });
  await page.getByRole('button', { name: 'Check' }).click();
  await field(page).press('Enter');
  await expect(page.locator('#searchAnswer')).toBeEmpty();
  expect(asked, 'name searches with the field empty').toEqual([]);
  const release = await hold(page, /\/v2\/guild\/search\?/);
  await field(page).fill(wvw.guilds[0]);
  await field(page).press('Enter');
  await expect(page.getByText('Asking the game…')).toBeVisible();
  await field(page).press('Enter');
  await field(page).press('Enter');
  release();
  await expect(card(page)).toBeVisible();
  expect(asked.length, 'name searches for one Enter and two more while asking').toBe(1);
  await wvw.settle();
});

test('the field takes 64 characters, as long as any guild name', async ({ page, wvw }) => {
  await load(page, wvw);
  await field(page).focus();
  await page.keyboard.type('x'.repeat(70));
  await expect(field(page)).toHaveValue('x'.repeat(64));
  await wvw.settle();
});

test("the arrow: the tier comes into view, the column's other tiers dim, the ring and the guild's strip", async ({ page, wvw }) => {
  await load(page, wvw);
  await search(page, wvw.guilds[0]);
  const team = await card(page).locator('.search-team').textContent();
  const guild = (await card(page).locator('.search-who').textContent()).replace(/ is on$/, '');
  await expect(page.locator('.guild-found-strip'), 'no strip before the arrow').toHaveCount(0);
  await page.getByRole('button', { name: new RegExp(`^Show ${team} in the standings`) }).click();
  const { tier } = await tierOf(page, team);
  await expect(tier).toBeInViewport({ ratio: 0.5 });
  await expect(page.locator('.tier-spot')).toHaveCount(1);
  await expect(tier).not.toHaveClass(/tier-dimmed/);
  const others = await tier.locator('xpath=..').locator('> .standing-match').count();
  await expect(tier.locator('xpath=..').locator('> .standing-match.tier-dimmed')).toHaveCount(others - 1);
  await expect(page.locator('.guild-found-strip')).toHaveText(`${guild} · from your search`);
  await expect(page.locator('.standing-side .found-mark')).toHaveCount(1);
  await expect(page.locator('.tier-spot'), 'the spotlight leaves by itself').toHaveCount(0, { timeout: 5000 });
  await expect(page.locator('.tier-dimmed')).toHaveCount(0);
  await wvw.settle();
});

// The arrow's scroll cut short by the visitor leaves the tier waiting to be seen; a new search
// forgets it, so reaching that tier later plays nothing.
test('a new search forgets the tier an arrow was bringing into view', async ({ page, wvw }) => {
  await load(page, wvw);
  await search(page, wvw.guilds[0]);
  const team = await card(page).locator('.search-team').textContent();
  // The visitor's scroll back up, in the same task as the click: it cuts the smooth scroll
  // before the tier is reached.
  await page.getByRole('button', { name: new RegExp(`^Show ${team} in the standings`) }).evaluate(b => { b.click(); scrollTo(0, 0); });
  await frames(page, 10);
  expect(await page.locator('.guild-found-strip').count(), 'the scroll cut before the tier came in').toBe(0);
  await field(page).fill(wvw.guilds[1]);
  await page.getByRole('button', { name: 'Check' }).click();
  await answered(page);
  const { tier } = await tierOf(page, team);
  await tier.scrollIntoViewIfNeeded();
  await expect(tier).toBeInViewport({ ratio: 0.6 });
  await frames(page, 10);
  expect(await page.locator('.tier-spot').count(), 'no spotlight without the arrow').toBe(0);
  expect(await page.locator('.guild-found-strip').count(), 'no strip without the arrow').toBe(0);
  await wvw.settle();
});

test('the crest lands on the answer card', async ({ page, wvw }) => {
  await load(page, wvw);
  await search(page, wvw.guilds[0]);
  const box = await card(page).boundingBox();
  await expect.poll(async () => {
    const s = await page.locator('.impact-stack').boundingBox();
    if (!s) return Infinity;
    return Math.abs(s.x + s.width / 2 - (box.x + box.width / 2)) + Math.abs(s.y + s.height / 2 - (box.y + box.height / 2));
  }, { message: "the crest's centre on the card's" }).toBeLessThan(40);
  await wvw.settle();
});

// The spotlight's two timers run on the page's clock, which these tests move by hand: it stops a
// moment ahead, and only runFor moves it from there.
async function pause(page, wvw) {
  for (let ahead = 100; ; ahead *= 2) {
    try { return await page.clock.pauseAt(await wvw.now() + ahead); }
    catch (e) { if (!/past/.test(String(e)) || ahead > 5000) throw e; }
  }
}
const closest = page => page.getByRole('region', { name: /^Highlights, / }).getByRole('button', { name: /^Closest match/ });

test.describe('the spotlight\'s timers belong to the last thing that started', () => {
  test.use({ clock: 'playwright' });

  test('a search answered while the Closest match\'s tap is being spotlit keeps its mark on the card found', async ({ page, wvw }) => {
    await load(page, wvw);
    await pause(page, wvw);
    await closest(page).click();
    for (let i = 0; i < 100 && !(await page.locator('.tier-spot').count()); i++) await page.clock.runFor(10);
    await expect(page.locator('.tier-spot')).toHaveCount(1);
    await page.clock.runFor(50);
    await field(page).focus();
    await page.keyboard.insertText(wvw.guilds[1]);
    await page.getByRole('button', { name: 'Check' }).click();
    for (let i = 0; i < 100 && !(await card(page).count()); i++) await page.clock.runFor(10);
    await expect(card(page)).toBeVisible();
    const found = await card(page).locator('.search-team').textContent();
    await page.clock.runFor(1000);
    // The mark waits for its card to come into view.
    await page.locator('.standing-side', { has: page.locator('.standing-side-name', { hasText: new RegExp(`^${found}$`) }) }).scrollIntoViewIfNeeded();
    const marked = page.locator('.standing-side', { has: page.locator('.found-mark') });
    await expect(marked.locator('.standing-side-name'), `the mark on ${found}'s card alone, not on the tap's`).toHaveText([found]);
  });

  // The answer to a search is held on its address, so that the tap and the search meet on the page's clock.
  const GUILD_SEARCH = /guild\/search/;
  async function askHeld(page, wvw) {
    const release = await hold(page, GUILD_SEARCH);
    await field(page).focus();
    await page.keyboard.insertText(wvw.guilds[1]);
    await page.getByRole('button', { name: 'Check' }).click();
    return release;
  }
  async function tapAndSpot(page) {
    await closest(page).click();
    for (let i = 0; i < 100 && !(await page.locator('.tier-spot').count()); i++) await page.clock.runFor(10);
    await expect(page.locator('.tier-spot')).toHaveCount(1);
    await page.clock.runFor(50);
  }

  test('a tap made while a search is being answered: the search answered within the spotlight\'s first moments keeps its mark', async ({ page, wvw }) => {
    await load(page, wvw);
    await pause(page, wvw);
    const release = await askHeld(page, wvw);
    await tapAndSpot(page);
    release();
    for (let i = 0; i < 20 && !(await card(page).count()); i++) await page.clock.runFor(10);
    await expect(card(page)).toBeVisible();
    const found = await card(page).locator('.search-team').textContent();
    await page.clock.runFor(1000);
    await page.locator('.standing-side', { has: page.locator('.standing-side-name', { hasText: new RegExp(`^${found}$`) }) }).scrollIntoViewIfNeeded();
    await expect(page.locator('.standing-side', { has: page.locator('.found-mark') }).locator('.standing-side-name')).toHaveText([found]);
  });

  test('a search asked after a tap takes the tap\'s mark away, and the spotlight does not paint it back while asking', async ({ page, wvw }) => {
    await load(page, wvw);
    await pause(page, wvw);
    await closest(page).click();
    for (let i = 0; i < 100 && !(await page.locator('.tier-spot').count()); i++) await page.clock.runFor(10);
    await expect(page.locator('.tier-spot')).toHaveCount(1);
    await page.clock.runFor(50);
    const release = await askHeld(page, wvw);
    await page.clock.runFor(600);
    await expect(page.locator('.found-mark'), 'no mark while the search is being answered').toHaveCount(0);
    release();
  });

  test('a second tap while the first one is spotlit: only the second one\'s sparks and mark come', async ({ page, wvw }) => {
    await load(page, wvw);
    await pause(page, wvw);
    await tapAndSpot(page);
    const ring1 = await page.locator('.tier-spot').elementHandle();
    await closest(page).click();
    await ring1.waitForElementState('hidden');
    await expect(page.locator('.tier-spot')).toHaveCount(1);
    await page.clock.runFor(400);
    await expect(page.locator('.btn-spark'), 'one tap\'s sparks, not two').toHaveCount(28);
  });

  test('a second tap 1.5 s after the first keeps the other tiers dimmed for its own 2.5 s', async ({ page, wvw }) => {
    await load(page, wvw);
    await pause(page, wvw);
    await closest(page).click();
    for (let i = 0; i < 100 && !(await page.locator('.tier-spot').count()); i++) await page.clock.runFor(10);
    await page.clock.runFor(1500);
    const ring1 = await page.locator('.tier-spot').elementHandle();
    await closest(page).click();
    await ring1.waitForElementState('hidden');
    await page.clock.runFor(1300);
    await expect(page.locator('.tier-spot')).toHaveCount(1);
    expect(await page.locator('.tier-dimmed').count(), 'the other tiers still dimmed under the second ring').toBeGreaterThan(0);
    await page.clock.runFor(1500);
    await expect(page.locator('.tier-spot')).toHaveCount(0);
    await expect(page.locator('.tier-dimmed')).toHaveCount(0);
  });
});
