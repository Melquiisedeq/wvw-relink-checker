// The guild search, one name: the answer card (team, tier, region, rivals as the standings
// have them), the last guilds found listed under the field, the field's limit, the arrow that
// brings the tier into view with the spotlight and the guild's strip, the Closest match's tap
// and the spotlight's timers, and the crest that plays on the answer.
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

const KEY = 'wvw-relink-checker:recent-guilds';
const seed = (page, value) => page.addInitScript(([k, v]) => localStorage.setItem(k, v), [KEY, typeof value === 'string' ? value : JSON.stringify(value)]);
const recents = page => page.getByRole('grid', { name: 'Recent guilds' });
const names = page => recents(page).getByRole('gridcell').filter({ hasNot: page.getByRole('button') });
const marked = page => recents(page).getByRole('row', { selected: true });
const remove = (page, name) => recents(page).getByRole('button', { name: `Remove ${name} from recent guilds` });
const eight = i => `Guild ${i}`;

// Which names are kept, in what order, and the old pasted list deleted: tests/unit/page/search.test.mjs.
test('the guilds found are listed when the field is tapped, kept across a reload', async ({ page, wvw }) => {
  await load(page, wvw);
  await expect(recents(page), 'nothing to list before a search').toBeHidden();
  await field(page).click();
  await expect(field(page)).toHaveAttribute('aria-expanded', 'false');
  await search(page, wvw.guilds[0]);
  const guild = (await card(page).locator('.search-who').textContent()).replace(/ is on$/, '');
  await page.reload();
  await field(page).click();
  await expect(names(page)).toHaveText([guild]);
  await expect(field(page)).toHaveAttribute('aria-expanded', 'true');
  await wvw.settle();
});

// What the field held is not what is listed: the name as the game spells it (asked here by its id).
test('the guild listed is the game\'s spelling, not what was typed', async ({ page, wvw }) => {
  const GAME = 'https://api.guildwars2.com/v2/';
  const G = 'AAAAAAAA-0000-4000-8000-000000000005';
  const teamId = recordedJson(GAME + 'wvw/matches?ids=all').find(m => m.id.startsWith('1-')).all_worlds.red.find(n => n >= 10000);
  await load(page, wvw);
  await answer(page, GAME + 'wvw/guilds/na', { [G]: teamId });
  await answer(page, `${GAME}guild/${G}`, { id: G, name: 'Kept Guild', tag: 'KPT' });
  await search(page, G);
  await expect(card(page).locator('.search-who')).toHaveText('Kept Guild is on');
  await field(page).click();
  await expect(names(page)).toHaveText(['Kept Guild']);
  await wvw.settle();
});

// Which names a typed piece leaves, and in what order: tests/unit/page/search.test.mjs.
test('typing filters the list without asking the game, and tapping a name left searches it', async ({ page, wvw }) => {
  const guild = wvw.guilds[0], word = guild.split(' ')[0];
  await seed(page, [eight(1), eight(2), guild]);
  await load(page, wvw);
  const asked = [];
  page.on('request', r => { if (r.url().startsWith('https://api.guildwars2.com/v2/guild/')) asked.push(r.url()); });
  await field(page).click();
  await expect(names(page)).toHaveText([eight(1), eight(2), guild]);
  await page.keyboard.type(word);
  await expect(names(page)).toHaveText([guild]);
  await expect(recents(page)).toBeInViewport();
  expect(asked, 'typing asks the game nothing').toEqual([]);
  await names(page).click();
  await expect(card(page)).toBeVisible();
  const searches = asked.filter(u => u.includes('/guild/search?'));
  expect(searches.length, 'one name search').toBe(1);
  expect(searches[0], 'for the tapped name').toContain(encodeURIComponent(guild));
  await expect(recents(page), 'the search closes the list').toBeHidden();
  const found = (await card(page).locator('.search-who').textContent()).replace(/ is on$/, '');
  await field(page).click();
  await expect(names(page), 'the name found is now the newest, and what is left in the field filters nothing').toHaveText([found, eight(1), eight(2)]);
  await wvw.settle();
});

test.describe('on a phone', () => {
  test.use({ viewport: { width: 320, height: 700 }, hasTouch: true, isMobile: true });

  test('the button beside a name takes it out: nothing is searched, the list and the keyboard stay, a reload does not bring it back', async ({ page, wvw }) => {
    const long = 'Wanderers of the Mistlock Order', kept = [long, ...Array.from({ length: 29 }, (_, i) => `Guild ${i + 2}`)];
    // Once: the reload must read what the page kept.
    await page.addInitScript(([k, v]) => { if (localStorage.getItem(k) === null) localStorage.setItem(k, v); }, [KEY, JSON.stringify(kept)]);
    await load(page, wvw);
    await field(page).tap();
    await expect(names(page)).toHaveCount(30);
    const box = await remove(page, long).boundingBox(), name = await names(page).first().boundingBox();
    expect([box.width, box.height], 'the area to tap').toEqual([44, 44]);
    expect(name.x + name.width, 'a long name ends before it').toBeLessThanOrEqual(box.x);
    expect(await recents(page).evaluate(e => e.scrollWidth - e.clientWidth), 'nothing scrolls sideways').toBe(0);
    const asked = [];
    page.on('request', r => { if (r.url().startsWith('https://api.guildwars2.com/v2/guild/')) asked.push(r.url()); });
    await remove(page, 'Guild 25').scrollIntoViewIfNeeded();
    const top = await recents(page).evaluate(e => e.scrollTop);
    await remove(page, 'Guild 25').tap();
    const left = kept.filter(n => n !== 'Guild 25');
    await expect(names(page)).toHaveText(left);
    expect(await recents(page).evaluate(e => e.scrollTop), 'the list stays where it was scrolled to').toBe(top);
    await expect(field(page), 'the keyboard stays up').toBeFocused();
    await expect(field(page)).toHaveValue('');
    expect(asked, 'nothing searched').toEqual([]);
    await field(page).pressSequentially('guild');
    await expect(names(page)).toHaveCount(28);
    await expect.poll(() => recents(page).evaluate(e => e.scrollTop), 'typing shows the first matches').toBe(0);
    await recents(page).evaluate(e => { e.scrollTop = 500; });
    await field(page).press('Escape');
    await field(page).tap();
    await expect(names(page)).toHaveCount(29);
    expect(await recents(page).evaluate(e => e.scrollTop), 'and so does opening').toBe(0);
    await page.reload();
    await field(page).tap();
    await expect(names(page)).toHaveText(left);
    await wvw.settle();
  });
});

test('the keyboard walks the list round and round, Enter searches the marked name, Esc closes', async ({ page, wvw }) => {
  const kept = [...[1, 2, 3, 4, 5, 6, 7].map(eight), wvw.guilds[0]];
  await seed(page, kept);
  await load(page, wvw);
  await field(page).focus();
  await expect(names(page)).toHaveCount(8);
  await expect(marked(page)).toHaveCount(0);
  await field(page).fill('guild');
  await field(page).press('ArrowDown');
  await field(page).press('ArrowDown');
  await expect(marked(page)).toHaveText(eight(2));
  await expect(field(page), 'the field names the marked option').toHaveAttribute('aria-activedescendant', await marked(page).getByRole('gridcell').first().getAttribute('id'));
  await field(page).press('ArrowRight');
  await expect(field(page), 'then its button').toHaveAttribute('aria-activedescendant', await remove(page, eight(2)).getAttribute('id'));
  await field(page).press('Enter');
  await expect(names(page), 'Enter on the button takes the name out').toHaveCount(6);
  await expect(page.locator('#runBtn'), 'and searches nothing of what is typed').toBeEnabled();
  await expect(page.locator('#searchAnswer')).toBeEmpty();
  await field(page).press('ControlOrMeta+a');
  await field(page).press('Backspace');   // fill('') presses Delete, which takes out the marked name
  await field(page).press('ArrowDown');
  await field(page).press('ArrowUp');
  await expect(marked(page), 'up from the first goes round to the last').toHaveText(wvw.guilds[0]);
  await field(page).press('Escape');
  await expect(recents(page)).toBeHidden();
  await expect(field(page)).toHaveAttribute('aria-expanded', 'false');
  await field(page).pressSequentially('zz');
  await field(page).press('Escape');
  await expect(field(page), 'Chrome empties a search field on Esc').toHaveValue('');
  await expect(recents(page), 'and the list stays closed').toBeHidden();
  await field(page).press('ArrowUp');
  await expect(marked(page), 'the arrows reopen it, from the last').toHaveText(wvw.guilds[0]);
  await field(page).press('Enter');
  await expect(card(page)).toBeVisible();
  await expect(recents(page)).toBeHidden();
  await wvw.settle();
});

test('Enter with nothing marked searches what was typed; a tap outside closes the list', async ({ page, wvw }) => {
  await seed(page, [eight(1), eight(2)]);
  await load(page, wvw);
  await field(page).click();
  await expect(names(page)).toHaveCount(2);
  // A tap on a plain area that takes no focus (as on iOS): the field stays focused, only the tap says.
  await page.locator('body').dispatchEvent('pointerdown');
  await expect(recents(page)).toBeHidden();
  await field(page).fill(wvw.guilds[1]);
  await field(page).press('ArrowDown');
  await field(page).press('Escape');
  await expect(field(page), 'Esc leaves what was typed').toHaveValue(wvw.guilds[1]);
  await field(page).press('Enter');
  await expect(card(page)).toBeVisible();
  await wvw.settle();
});

// The answer of a search repaints the list: one the visitor reopened while waiting stays open.
test('a list reopened while a search is asked stays open when the answer comes', async ({ page, wvw }) => {
  await seed(page, [eight(1), wvw.guilds[0]]);
  await load(page, wvw);
  const release = await hold(page, /\/v2\/guild\/search\?/);
  await field(page).click();
  await names(page).nth(1).click();
  await expect(page.getByText('Asking the game…')).toBeVisible();
  await field(page).click();
  await expect(names(page)).toHaveCount(2);
  release();
  await expect(card(page)).toBeVisible();
  await expect(names(page), 'the answer repainted it, still open').toHaveCount(2);
  await wvw.settle();
});

// A search that has not answered yet (or never will) still closes the list: only a found guild repaints it.
test('Check closes the open list at once, before the game answers', async ({ page, wvw }) => {
  await seed(page, [eight(1), eight(2)]);
  await load(page, wvw);
  await field(page).click();
  await expect(names(page)).toHaveCount(2);
  const release = await hold(page, /\/v2\/guild\/search\?/);
  await field(page).fill(wvw.guilds[1]);
  await page.getByRole('button', { name: 'Check' }).click();
  await expect(page.getByText('Asking the game…')).toBeVisible();
  await expect(recents(page)).toBeHidden();
  release();
  await expect(card(page)).toBeVisible();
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

// Of the names confirmed while one is asked, the last is asked next, and only its answer is shown and kept.
test('another name confirmed during a search is asked when it ends: the last one, whatever is being typed by then', async ({ page, wvw }) => {
  await load(page, wvw);
  const asked = [];
  page.on('request', r => { if (r.url().startsWith('https://api.guildwars2.com/v2/guild/search?')) asked.push(new URL(r.url()).searchParams.get('name')); });
  const release = await hold(page, /\/v2\/guild\/search\?/);
  await field(page).fill(wvw.guilds[0]);
  await field(page).press('Enter');
  await expect(page.getByText('Asking the game…')).toBeVisible();
  for (const name of ['Not This One', wvw.guilds[1]]) {
    await field(page).fill(name);
    await field(page).press('Enter');
  }
  await field(page).fill('Half a na');
  release();
  await expect(card(page)).toContainText(wvw.guilds[1]);
  await expect(field(page)).toHaveValue('Half a na');
  expect(asked, 'the names asked').toEqual([wvw.guilds[0], wvw.guilds[1]]);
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
  // The strip hangs from its card and leaves the gap of two plain sides before the next card; one read, because the page is still scrolling.
  const g = await page.locator('.guild-found-strip').evaluate(strip => {
    const edge = (a, b) => b.getBoundingClientRect().top - a.getBoundingClientRect().bottom;
    const sides = document.querySelector('.standing-match:not(:has(.guild-found-strip))').querySelectorAll('.standing-side');
    return { above: edge(strip.previousElementSibling, strip), below: edge(strip, strip.nextElementSibling), want: edge(sides[0], sides[1]) };
  });
  expect(g.want, 'a tier without a strip has a gap to measure').toBeGreaterThan(0);
  expect(g.above, 'the strip touches its card').toBeCloseTo(0, 1);
  expect(g.below, 'the strip leaves the gap of two sides before the next card').toBeCloseTo(g.want, 1);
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

// The title's crest shows behind the answer card's text while a light runs its edge, and the card
// ends as the page made it. Under reduced motion it plays too: it runs once.
for (const reduced of [false, true]) {
  test(`the crest plays on the answer card and the card ends clean${reduced ? ' under reduced motion' : ''}`, async ({ page, wvw }) => {
    if (reduced) await page.emulateMedia({ reducedMotion: 'reduce' });
    await load(page, wvw);
    // By keyboard: the page scrolls to the answer, and a pointer left on the Check would hover its arrow.
    await field(page).fill(wvw.guilds[0]);
    await field(page).press('Enter');
    const parts = page.locator('#searchAnswer .answer-fx-part');
    await expect(parts, 'the crest, the running light and the lit edge').toHaveCount(3);
    const seen = await card(page).evaluate(c => ({
      animated: [...new Set(c.getAnimations({ subtree: true }).flatMap(a => a.effect.getKeyframes().flatMap(k => Object.keys(k))))]
        .filter(k => !['offset', 'easing', 'composite', 'computedOffset'].includes(k)).sort(),
      crest: !!c.querySelector('.answer-crest-zone[aria-hidden="true"] svg.answer-crest'),
      withTitleDefs: !!c.querySelector('.answer-crest defs'),
      children: c.children.length,
    }));
    expect(seen.crest, "the title's crest, cloned, hidden from assistive technology").toBe(true);
    expect(seen.withTitleDefs, "the clone carries no second copy of the title's gradients").toBe(false);
    expect(seen.animated, 'only opacity and transform move').toEqual(['opacity', 'transform']);
    await expect(parts, 'every part gone once the animations end').toHaveCount(0, { timeout: 5000 });
    await expect(card(page), 'the card as the page made it').not.toHaveClass(/answer-fx/);
    expect(await card(page).evaluate(c => c.children.length), 'the card keeps only its own children').toBe(seen.children - 3);
    await expect(card(page).locator('.search-team')).toBeVisible();
    await wvw.settle();
  });
}

// The spotlight's two timers run on the page's clock, which these tests move by hand: it stops a
// moment ahead, and only runFor moves it from there.
async function scrolled(page) {
  let last = null;
  await expect.poll(async () => {
    const y = await page.evaluate(() => scrollY);
    const still = y === last;
    last = y;
    return still;
  }, { message: 'the scroll ended', intervals: [100] }).toBe(true);
}
async function pause(page, wvw) {
  for (let ahead = 100; ; ahead *= 2) {
    try { return await page.clock.pauseAt(await wvw.now() + ahead); }
    catch (e) { if (!/past/.test(String(e)) || ahead > 5000) throw e; }
  }
}
const closest = page => page.getByRole('region', { name: /^Highlights, / }).getByRole('button', { name: /^Closest match/ });

test.describe('the spotlight\'s timers belong to the last thing that started', () => {
  test.use({ clock: 'playwright' });

  // The answer to a search is held on its address, so that the tap and the search meet on the page's clock.
  const GUILD_SEARCH = /guild\/search/;
  async function askHeld(page, wvw) {
    const release = await hold(page, GUILD_SEARCH);
    await field(page).focus();
    await page.keyboard.insertText(wvw.guilds[1]);
    await page.getByRole('button', { name: 'Check' }).click();
    return release;
  }
  // The ring comes when the tier is in view (an IntersectionObserver), with the smooth scroll still going,
  // and neither is on the page's clock. Only scrollend says the scroll is over (a late frame gives two equal
  // positions mid-scroll), and a tap sent before that can lose its own scroll, and with it the ring.
  async function tapAndSettle(page) {
    const ended = page.evaluate(() => new Promise((done) => {
      addEventListener('click', () => {
        const from = scrollY;   // the click's own scroll into view may end after it: that one is not waited for
        addEventListener('scrollend', () => { if (scrollY !== from) done(); });
      }, { once: true, capture: true });
    }));
    await closest(page).click();
    await ended;
    await expect(page.locator('.tier-spot')).toHaveCount(1);
  }
  async function tapAndSpot(page) {
    await tapAndSettle(page);
    await page.clock.runFor(50);
  }

  test('a search answered while the Closest match\'s tap is being spotlit keeps its mark on the card found', async ({ page, wvw }) => {
    await load(page, wvw);
    await pause(page, wvw);
    await tapAndSpot(page);
    const release = await askHeld(page, wvw);
    release();
    await expect(card(page)).toBeVisible();
    const found = await card(page).locator('.search-team').textContent();
    await page.clock.runFor(1000);
    // The mark waits for its card to come into view.
    await page.locator('.standing-side', { has: page.locator('.standing-side-name', { hasText: new RegExp(`^${found}$`) }) }).scrollIntoViewIfNeeded();
    const marked = page.locator('.standing-side', { has: page.locator('.found-mark') });
    await expect(marked.locator('.standing-side-name'), `the mark on ${found}'s card alone, not on the tap's`).toHaveText([found]);
  });

  test('a tap made while a search is being answered: the search answered within the spotlight\'s first moments keeps its mark', async ({ page, wvw }) => {
    await load(page, wvw);
    await pause(page, wvw);
    const release = await askHeld(page, wvw);
    await tapAndSpot(page);
    release();
    await expect(card(page)).toBeVisible();
    const found = await card(page).locator('.search-team').textContent();
    await page.clock.runFor(1000);
    await page.locator('.standing-side', { has: page.locator('.standing-side-name', { hasText: new RegExp(`^${found}$`) }) }).scrollIntoViewIfNeeded();
    await expect(page.locator('.standing-side', { has: page.locator('.found-mark') }).locator('.standing-side-name')).toHaveText([found]);
  });

  test('a search asked after a tap takes the tap\'s mark away, and the spotlight does not paint it back while asking', async ({ page, wvw }) => {
    await load(page, wvw);
    await pause(page, wvw);
    await tapAndSpot(page);
    await page.clock.runFor(400);
    await expect(page.locator('.found-mark'), "the first tap's mark is up").not.toHaveCount(0);
    // A second tap leaves its own mark still to come when the search is asked.
    const ring1 = await page.locator('.tier-spot').elementHandle();
    await closest(page).click();
    await ring1.waitForElementState('hidden', { timeout: 5000 });
    await scrolled(page);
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
    await ring1.waitForElementState('hidden', { timeout: 5000 });
    await expect(page.locator('.tier-spot')).toHaveCount(1);
    await page.clock.runFor(400);
    await expect(page.locator('.btn-spark'), 'one tap\'s sparks, not two').toHaveCount(28);
  });

  test('a second tap 1.5 s after the first keeps the other tiers dimmed for its own 2.5 s', async ({ page, wvw }) => {
    await load(page, wvw);
    await pause(page, wvw);
    await tapAndSettle(page);
    await page.clock.runFor(1500);
    const ring1 = await page.locator('.tier-spot').elementHandle();
    await closest(page).click();
    await ring1.waitForElementState('hidden', { timeout: 5000 });
    await page.clock.runFor(1300);
    await expect(page.locator('.tier-spot')).toHaveCount(1);
    expect(await page.locator('.tier-dimmed').count(), 'the other tiers still dimmed under the second ring').toBeGreaterThan(0);
    await page.clock.runFor(1500);
    await expect(page.locator('.tier-spot')).toHaveCount(0);
    await expect(page.locator('.tier-dimmed')).toHaveCount(0);
  });
});

// The close puts the answer away and leaves the search as it was before it: the strip, the ring and
// the sheen on the standings card go, the field keeps the typed name and has the focus.
for (const how of ['click', 'keyboard']) {
  test(`the answer's close, by ${how}: the result, the strip, the ring and the mark go; the text stays, the focus only by the keyboard, the recent list shut`, async ({ page, wvw }) => {
    await load(page, wvw);
    await search(page, wvw.guilds[0]);
    const team = await card(page).locator('.search-team').textContent();
    await page.getByRole('button', { name: new RegExp(`^Show ${team} in the standings`) }).click();
    await expect(page.locator('.found-mark')).toHaveCount(1);
    await expect(page.locator('.guild-found-strip')).toHaveCount(1);
    const close = page.getByRole('button', { name: 'Close the search result' });
    if (how === 'click') await close.click();
    else {
      await close.focus();
      await page.keyboard.press('Enter');
    }
    await expect(card(page)).toHaveCount(0);
    await expect(page.locator('#searchAnswer')).toBeHidden();
    await expect(page.locator('.found-mark')).toHaveCount(0);
    await expect(page.locator('.guild-found-strip')).toHaveCount(0);
    // The ring lasts 2.5 s of itself: gone within half a second is the close's doing.
    await expect(page.locator('.tier-spot')).toHaveCount(0, { timeout: 500 });
    await expect(page.locator('.tier-dimmed')).toHaveCount(0, { timeout: 500 });
    if (how === 'keyboard') await expect(field(page)).toBeFocused();
    else await expect(field(page), 'a tap leaves the phone\'s keyboard shut').not.toBeFocused();
    await expect(field(page), 'the recent list stays shut').toHaveAttribute('aria-expanded', 'false');
    await expect(field(page)).toHaveValue(wvw.guilds[0]);
    await wvw.settle();
  });
}

test("the answer's close is reached by Tab, after the card's name and before the arrow", async ({ page, wvw }) => {
  await load(page, wvw);
  await search(page, wvw.guilds[0]);
  await page.getByRole('button', { name: 'Check' }).focus();
  await page.keyboard.press('Tab');
  await expect(page.getByRole('button', { name: 'Close the search result' })).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(page.getByRole('button', { name: /^Show .* in the standings/ })).toBeFocused();
  await wvw.settle();
});

for (const width of [360, 1280]) {
  test(`the answer's close at ${width} px: its cross is inside the card's padding and does not touch the tier badge`, async ({ page, wvw }) => {
    await page.setViewportSize({ width, height: 800 });
    await load(page, wvw);
    await search(page, wvw.guilds[0]);
    const cross = await page.getByRole('button', { name: 'Close the search result' }).locator('svg').boundingBox();
    const tier = await card(page).locator('.search-tier').boundingBox();
    const box = await card(page).boundingBox();
    const pad = await card(page).evaluate(c => {
      const s = getComputedStyle(c);
      return { top: parseFloat(s.paddingTop) + parseFloat(s.borderTopWidth), right: parseFloat(s.paddingRight) + parseFloat(s.borderRightWidth) };
    });
    expect(cross.x + cross.width, 'right edge off the corner curve').toBeLessThanOrEqual(box.x + box.width - pad.right + 0.5);
    expect(cross.y, 'top edge off the corner curve').toBeGreaterThanOrEqual(box.y + pad.top - 0.5);
    expect(cross.y + cross.height, 'the cross ends above the badge').toBeLessThanOrEqual(tier.y);
    await wvw.settle();
  });
}
