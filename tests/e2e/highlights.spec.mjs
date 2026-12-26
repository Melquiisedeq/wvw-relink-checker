// The highlights panel above the search (js/highlights.js): its three tiles on the recording, the NA | EU
// switch, the focus kept through a repaint, and the states the factory names: the API stuck in the middle of a
// fight, a week's first minutes, and hours with the tab visible. What each tile counts and says is the rules'
// (tests/unit/page/highlights.test.mjs); here, that the page reads it, paints it and acts on a press.
import { test, expect } from './support/fixtures.mjs';
import { load, phone, search, stopClock } from './support/steps.mjs';
import { loadNow, loadSettled } from './support/page.mjs';
import { abort, hold } from './support/faults.mjs';
import { MIN, copyTaken, downAtOpen, frozenMidFight, longTeams, oneTakeAgo, playing, redOnly, regionGoneAtOpen, turnRegionGone, weekAtZero } from './support/scenarios.mjs';

test.use({ viewport: { width: 1280, height: 800 } });

const panel = page => page.getByRole('region', { name: /^Highlights, / });
const hot = page => panel(page).getByRole('button', { name: /^Hottest fight/ });
const busy = page => panel(page).getByRole('button', { name: /^Busiest map/ });
const closest = page => panel(page).getByRole('button', { name: /^Closest match/ });
const regionBtn = (page, r) => panel(page).getByRole('group', { name: 'Highlights region' }).getByRole('button', { name: r });

// Time moves on and the standings are read again: the panel is painted from that answer.
async function readAgain(page, wvw, ms) {
  await wvw.skew(ms);
  await loadNow(page);
  await loadSettled(page);
  await wvw.settle();
}

// Below 360 px, and in each step of .hl-hold's heights (css/layout.css), the place held is the panel's own.
for (const width of [320, 360, 390, 430, 1280]) {
  test(`${width} px: the search opens where it stays once the panel is in`, async ({ page, wvw }) => {
    await page.setViewportSize({ width, height: 800 });
    const release = await hold(page, wvw.url + 'js/highlights.js');
    const sheet = page.waitForRequest(wvw.url + 'css/highlights.css');
    await page.goto(wvw.url, { waitUntil: 'commit' });
    await expect(page.locator('#standingsGridNA > .standing-match')).toHaveCount(wvw.tiers.NA);
    await expect.poll(() => release.reads).toBe(1);
    await sheet; // asked for beside the script, which is still held
    const field = () => page.locator('#guildInput').evaluate(e => e.getBoundingClientRect().top + scrollY);
    const before = await field();
    release();
    await expect(closest(page)).toBeVisible();
    // A team name that takes one line more than another moves it by a line, never by the panel.
    expect(Math.abs(await field() - before)).toBeLessThanOrEqual(24);
  });
}

for (const file of ['js/highlights.js', 'css/highlights.css']) {
  test(`${file} missing: its place closes and the search goes up`, async ({ page, wvw }) => {
    await abort(page, wvw, new RegExp(`/${file}$`));
    await load(page, wvw);
    await expect(page.locator('#hlBox')).toHaveCount(0);
  });
}
test('the scales, the swords\' flash and the Busiest\'s ring beat on the same 2.8 s', async ({ page, wvw }) => {
  await load(page, wvw);
  for (const part of [hot(page).locator('.wvw-clash-flash'), busy(page).locator('.hl-pulse-ring'),
    closest(page).locator('.hl-sc-b'), closest(page).locator('.hl-sc-l'), closest(page).locator('.hl-sc-r')]) {
    await expect(part).toHaveCSS('animation-duration', '2.8s');
  }
});

// The beam and the pans hold still until the swords strike (`hl-clash-flash`, css/highlights.css) and move from there.
// The animations are stopped at instants of the cycle and the styles read back, the same delay on all of them.
test('the scales hold still until the swords\' flash, and move from the strike on', async ({ page, wvw }) => {
  await load(page, wvw);
  const parts = ['.hl-sc-b', '.hl-sc-l', '.hl-sc-r'].map(c => closest(page).locator(c));
  const flash = hot(page).locator('.wvw-clash-flash');
  for (const part of [flash, ...parts]) await expect(part).toHaveCSS('animation-delay', await flash.evaluate(e => getComputedStyle(e).animationDelay));
  const at = fraction => panel(page).evaluate((root, f) => {
    const els = ['.wvw-clash-flash', '.hl-sc-b', '.hl-sc-l', '.hl-sc-r'].map(q => root.querySelector(q));
    for (const el of els) for (const a of el.getAnimations()) { a.pause(); a.currentTime = a.effect.getComputedTiming().delay + f * 2800; }
    return els.map((el, i) => (i ? getComputedStyle(el).transform : getComputedStyle(el).opacity));
  }, fraction);
  const rest = await at(0);
  for (const f of [.08, .15]) expect(await at(f), `before the strike, at ${f} of the cycle`).toEqual(rest);
  const [flashing, ...pose] = await at(.17);
  expect(Number(flashing), 'the flash is out').toBeGreaterThan(.5);
  expect(pose.map((t, i) => t !== rest.slice(1)[i]), 'every part of the scales has moved').toEqual([true, true, true]);
  expect(await at(.3)).not.toEqual(rest);
});

test('the three tiles of the first region, above the search; a tile opens its map', async ({ page, wvw }) => {
  await load(page, wvw);
  await expect(panel(page)).toHaveAttribute('aria-label', 'Highlights, NA');
  const top = async l => (await l.boundingBox()).y;
  expect(await top(panel(page)), 'the panel above the search').toBeLessThan(await top(page.getByRole('region', { name: 'Find your guild’s team' })));
  await expect(hot(page)).toHaveAccessibleName(/^Hottest fight, NA · T\d: [\d,]+ kills per 10 minutes on .+, now\. Open the live map on it$/);
  await expect(busy(page)).toHaveAccessibleName(/^Busiest map, NA · T\d: \d+ objectives taken in the last 30 minutes on .+, held now by .+\. Open the live map on it$/);
  await expect(closest(page)).toHaveAccessibleName(/^Closest match, NA · T\d: (Red|Blue|Green), .+ apart this week\. If this skirmish ended now, /);
  await expect(closest(page)).toContainText(/\+\d+ VP\s*\+\d+ VP/);
  await expect(closest(page)).toContainText(/ set to (win|pass|stay ahead) · /);
  const map = (await hot(page).getAttribute('aria-label')).match(/ on (.+), now\./)[1];
  await hot(page).click();
  const tab = { 'Eternal Battlegrounds': 'EBG', 'Red Borderlands': 'Red BL', 'Blue Borderlands': 'Blue BL', 'Green Borderlands': 'Green BL' }[map];
  await expect(page.locator('.info-popover .wvw-tab[aria-current="true"]')).toContainText(tab);
});

test('NA | EU: a pick of its own, not kept, dropped by the columns\' swap; the focus stays on its control', async ({ page, wvw }) => {
  await load(page, wvw);
  const keys = await page.evaluate(() => Object.keys(localStorage).sort());
  await regionBtn(page, 'EU').click();
  await expect(panel(page)).toHaveAttribute('aria-label', 'Highlights, EU');
  await expect(regionBtn(page, 'EU')).toHaveAttribute('aria-pressed', 'true');
  await expect(regionBtn(page, 'EU'), 'the focus back on the pressed button after the repaint').toBeFocused();
  await expect(hot(page)).toHaveAccessibleName(/^Hottest fight, EU · /);
  expect(await page.evaluate(() => Object.keys(localStorage).sort()), 'nothing kept').toEqual(keys);
  // Swapping the columns puts EU first: the panel follows it, the pick gone; swapped back, NA.
  await page.getByRole('button', { name: 'Swap the NA and EU columns' }).first().click();
  await expect(panel(page)).toHaveAttribute('aria-label', 'Highlights, EU');
  await page.getByRole('button', { name: 'Swap the NA and EU columns' }).first().click();
  await expect(panel(page)).toHaveAttribute('aria-label', 'Highlights, NA');
  await regionBtn(page, 'EU').click();
  await page.reload();
  await wvw.settle();
  await expect(regionBtn(page, 'NA'), 'a new visit starts on the first column').toHaveAttribute('aria-pressed', 'true');
});

// Our copy's count (taken.maps) is what the Busiest map says, not what the owners' dates would give.
test.describe('our copy with the Worker\'s count', () => {
  test.use({ timeline: playing(40) });

  test('the Busiest map counts the copy\'s takes of the last 30 min', async ({ page, wvw }) => {
    const served = await copyTaken(page, wvw, { extra: 3 });
    await load(page, wvw);
    const most = Math.max(...Object.entries(served).filter(([id, t]) => id[0] === '1' && t).flatMap(([, t]) => Object.values(t.maps)));
    expect(most, 'a take on some map to count').toBeGreaterThan(3);
    await expect(busy(page)).toHaveAccessibleName(new RegExp(`^Busiest map, NA · T\\d: ${most} objectives taken in the last 30 minutes on `));
    await expect(busy(page).getByText(String(most), { exact: true })).toBeVisible();
  });

});

// The page's own count, from the owners' dates: a take of 29 minutes ago is in, at 31 it is out.
test.describe('a take of 29 minutes ago, then 31', () => {
  test.use({ timeline: oneTakeAgo(29) });

  test('in the last 30 min, then out: the Busiest map names the last capture and still opens its map', async ({ page, wvw }) => {
    await load(page, wvw);
    await expect(busy(page)).toHaveAccessibleName(/^Busiest map, NA · T1: 1 objective taken in the last 30 minutes on [^,]+, held now by .+\. Open the live map on it$/);
    await expect(busy(page)).toContainText('last 30 min');
    const where = (await busy(page).getAttribute('aria-label')).match(/ on ([^,]+),/)[1];
    await readAgain(page, wvw, 2 * MIN);
    await expect(busy(page)).toHaveAccessibleName(new RegExp(`^Busiest map, NA · T1: no objective taken in the last 30 minutes; Last capture \\d\\d:\\d\\d( [AP]M)? on ${where}\\. Open the live map on it$`));
    await expect(busy(page)).toContainText(/Last capture \d\d:\d\d/);
    await busy(page).click();
    await expect(page.locator('.info-popover .wvw-tab[aria-current="true"]')).toBeVisible();
  });
});

test.describe('the API stuck in the middle of a fight', () => {
  test.use({ timeline: frozenMidFight(20) });

  test('the Hottest fight says the game data paused, never "quiet now"', async ({ page, wvw }) => {
    await load(page, wvw);
    await expect(hot(page)).toHaveAccessibleName(/, now\. /);
    await readAgain(page, wvw, 4 * MIN);
    await readAgain(page, wvw, 20 * MIN);
    await expect(hot(page)).toHaveAccessibleName(/, game data paused · \d\d:\d\d( [AP]M)?\. Open the live map on it$/);
    await expect(hot(page)).not.toContainText('quiet now');
  });

  // With the data standing still the Busiest map's ring stands still too, as the Hottest fight does.
  test('the Busiest map says "data from" and its ring stands still', async ({ page, wvw }) => {
    await copyTaken(page, wvw);
    await load(page, wvw);
    await readAgain(page, wvw, 4 * MIN);
    await readAgain(page, wvw, 20 * MIN);
    await expect(busy(page)).toContainText(/last 30 min · data from \d\d:\d\d/);
    await expect(busy(page).locator('.hl-pulse-ring')).toHaveCount(0);
    await expect(busy(page).locator('.hl-split')).toHaveCount(1);
  });
});

test.describe('a week\'s first minutes', () => {
  test.use({ timeline: weekAtZero(6) });

  test('the Closest match and the Busiest map wait for numbers, the fight counts from the reset', async ({ page, wvw }) => {
    await load(page, wvw);
    await expect(busy(page)).toBeVisible();
    await readAgain(page, wvw, wvw.recordedAt + wvw.timeline.end - await wvw.now());
    await expect(panel(page).getByText('New week · first numbers soon'), 'the Closest match and the Busiest map').toHaveCount(2);
    await expect(closest(page)).toHaveCount(0);
    await expect(panel(page).getByText('Counting starts about 10 min after the reset')).toBeVisible();
    await expect(panel(page).getByText('Reading the kills…')).toHaveCount(0);
    await expect(busy(page), 'the objectives the reset handed out are no take').toHaveCount(0);
    await expect(panel(page).getByText('Busiest map')).toBeVisible();
  });
});

test.describe('the region with no match on the page', () => {
  // EU first, opened with the game's list lacking its matches: `load` waits for every tier, these never come yet.
  async function openEuFirst(page, wvw) {
    await page.addInitScript(() => localStorage.setItem('wvw-rail-first', 'eu'));
    await page.goto(wvw.url);
    await expect(page.locator('#standingsGridNA > .standing-match')).toHaveCount(wvw.tiers.NA);
    await wvw.settle();
  }

  test.describe('at the turn of the week', () => {
    test.use({ timeline: turnRegionGone(3, 6) });

    test('the panel, its switch and the waiting lines stand, and the numbers come in with the week', async ({ page, wvw }) => {
      await openEuFirst(page, wvw);
      await expect(panel(page)).toBeVisible();
      await expect(panel(page)).toHaveAccessibleName('Highlights, EU');
      await expect(panel(page).getByText('Counting starts about 10 min after the reset')).toBeVisible();
      await expect(panel(page).getByText('New week · first numbers soon'), 'the Busiest map, the Closest match, the Leaders').toHaveCount(3);
      await expect(panel(page).getByText('Waiting on the game')).toHaveCount(0);
      await expect(regionBtn(page, 'NA')).toBeVisible();
      await regionBtn(page, 'NA').click();
      await expect(panel(page)).toHaveAccessibleName('Highlights, NA');
      await regionBtn(page, 'EU').click();
      await readAgain(page, wvw, wvw.recordedAt + wvw.timeline.end - await wvw.now());
      await expect(hot(page)).toBeVisible();
      await expect(panel(page).getByText('Counting starts about 10 min after the reset')).toHaveCount(0);
    });
  });

  test.describe('outside the turn', () => {
    test.use({ timeline: regionGoneAtOpen(5) });

    test('the head and the switch stay, the tiles give way to "Waiting on the game"', async ({ page, wvw }) => {
      await openEuFirst(page, wvw);
      await expect(panel(page)).toHaveAccessibleName('Highlights, EU');
      await expect(panel(page).getByText('Waiting on the game')).toBeVisible();
      await expect(panel(page).getByText('New week · first numbers soon')).toHaveCount(0);
      await expect(panel(page).getByText('Counting starts about 10 min after the reset')).toHaveCount(0);
      await expect(hot(page)).toHaveCount(0);
      await expect(regionBtn(page, 'NA')).toBeVisible();
      await regionBtn(page, 'NA').click();
      await expect(panel(page)).toHaveAccessibleName('Highlights, NA');
      await expect(hot(page)).toBeVisible();
    });
  });
});

test.describe('standings that never answered', () => {
  test.use({ timeline: downAtOpen(5) });

  test('the panel stays out, with no "Waiting on the game" for a region nobody heard of', async ({ page, wvw }) => {
    await page.addInitScript(() => localStorage.setItem('wvw-rail-first', 'eu'));
    await page.goto(wvw.url);
    await expect(page.getByText(/Couldn't load/).first()).toBeVisible();
    await wvw.settle();
    await expect(page.locator('.hl-box')).toBeEmpty();
    await expect(page.getByText('Waiting on the game')).toHaveCount(0);
  });
});

test.describe('hours with the tab visible and no map open', () => {
  test.use({ timeline: playing(250) });

  // The kills' history is asked again on a read once its last ask is 5 min old: reads an hour apart see it kept up
  // past the 3 h a reading counts for.
  test('the Hottest fight still has a pace after 4 h', async ({ page, wvw }) => {
    await load(page, wvw);
    for (let t = 0; t < 240; t += 60) await readAgain(page, wvw, 60 * MIN);
    await expect(hot(page)).toHaveAccessibleName(/ kills per 10 minutes on .+, now\. /);
    await expect(panel(page).getByText('Reading the kills…')).toHaveCount(0);
  });
});

// The split's rule is the rules'; here, that each team's skirmish score sits under its own end of the bar.
test('the Closest match\'s skirmish scores sit under the end of their own team', async ({ page, wvw }) => {
  await load(page, wvw);
  const ends = closest(page).locator('.hl-gain');
  const nums = closest(page).locator('.hl-under-n');
  await expect(nums).toHaveCount(2);
  for (const i of [0, 1]) {
    await expect(nums.nth(i)).toHaveClass(await ends.nth(i).getAttribute('class').then(c => new RegExp(c.match(/side-\w+/)[0])));
    const [top, under] = await Promise.all([ends.nth(i).boundingBox(), nums.nth(i).boundingBox()]);
    expect(Math.abs(top.x + top.width / 2 - (under.x + under.width / 2)), `end ${i}`).toBeLessThan(top.width);
  }
  const [l, r] = await Promise.all([nums.nth(0).boundingBox(), nums.nth(1).boundingBox()]);
  expect(l.x).toBeLessThan(r.x);
});

// Which pair it names, and what its tile says of them, is the rule's (highlights.test.mjs); here, how the foot sits.
test('the Closest match\'s foot stands clear of the team rows, muted, the team name standing out', async ({ page, wvw }) => {
  await load(page, wvw);
  await expect(closest(page).locator('.hl-vprow'), 'the two team rows').toHaveCount(2);
  const foot = closest(page).locator('.hl-sk-line');
  const lastRow = await closest(page).locator('.hl-vprow').last().boundingBox();
  expect((await foot.boundingBox()).y - (lastRow.y + lastRow.height), 'the foot stands clear of the last team row').toBeGreaterThanOrEqual(6);
  await expect(foot, 'the foot\'s phrase is muted').toHaveCSS('color', 'rgb(154, 164, 178)');
  await expect(foot.locator('.hl-team'), 'the team name stands out').not.toHaveCSS('color', 'rgb(154, 164, 178)');
  // The recording's fewest VP apart is a 2nd × 3rd pair: the lower pair's words.
  await expect(closest(page)).not.toContainText(/set to win|leads the week/);
  await expect(closest(page)).toContainText(/set to (stay ahead|pass) · /);
});

// The tap on the Closest match: its tier is the one the label names, in the first column.
async function showsItsTier(page) {
  const no = (await closest(page).getAttribute('aria-label')).match(/NA · T(\d)/)[1];
  await closest(page).click();
  const tier = page.locator(`.standing-match[data-match-id="1-${no}"]`);
  await expect(tier).toBeInViewport({ ratio: 0.5 });
  await expect(page.locator('.tier-spot'), 'the ring on the tier').toHaveCount(1);
  await expect(tier).not.toHaveClass(/tier-dimmed/);
  await expect(tier.locator('.found-mark'), 'the cards of the two teams of the fight sheened, in that tier').toHaveCount(2);
  await expect(page.locator('.standing-side .found-mark'), 'and no other card').toHaveCount(2);
  await expect(tier.locator('.guild-found-strip'), 'no "from your search" strip without a search').toHaveCount(0);
}

test.describe('the two marks of a fight', () => {
  test.use({ clock: 'playwright' });

  test('the tap on the Closest match lights the two cards of its fight together, and they go out together', async ({ page, wvw }) => {
    await load(page, wvw);
    const rows = await closest(page).locator('.hl-vprow .hl-cut-nm').allTextContents();
    const no = (await closest(page).getAttribute('aria-label')).match(/NA · T(\d)/)[1];
    await page.evaluate(() => {
      window.__sparks = new Set();
      new MutationObserver(l => l.forEach(r => r.addedNodes.forEach(n => n.classList?.contains('btn-spark') && window.__sparks.add(n.style.left + n.style.top)))).observe(document.body, { childList: true });
    });
    await stopClock(page, wvw);
    await closest(page).click();
    const lit = page.locator(`.standing-match[data-match-id="1-${no}"] .standing-side:has(.found-mark)`);
    // The page's own timer lights them, and only the steps move it.
    await expect.poll(async () => { await page.clock.runFor(100); return lit.count(); }, { message: 'the two cards lit', intervals: [100] }).toBe(2);
    const names = await lit.locator('.standing-side-name').allTextContents();
    expect(names.sort(), 'the two teams of the tile\'s rows').toEqual(rows.sort());
    await expect(page.locator('.found-mark')).toHaveCount(2);
    const sparks = () => page.evaluate(() => window.__sparks.size);
    expect(await sparks(), 'sparks from both cards (14 each)').toBeGreaterThan(14);
    await page.clock.runFor(6000);
    await expect(page.locator('.found-mark'), 'both still there before their time').toHaveCount(2);
    await page.clock.runFor(2600);
    // Read once: a retrying assert would wait for a card that leaves late.
    expect(await page.locator('.found-mark').count(), 'both gone at their time').toBe(0);
  });
});

test.describe('team names the table does not hold', () => {
  test.describe('long ones', () => {
    test.use({ timeline: longTeams(10) });

    test('at 320 the Closest match cuts the names inside the box, the whole name is in its label', async ({ page, wvw }) => {
      await load(page, wvw);
      await phone(page, 320);
      await wvw.settle();
      await expect(closest(page)).toBeVisible();
      const names = closest(page).locator('.hl-vprow .hl-cut-nm');
      await expect(names).toHaveCount(2);
      const tile = await closest(page).boundingBox();
      for (const nm of await names.all()) {
        const text = await nm.textContent();
        expect(text, 'a long name').toMatch(/^Unknown team \(ID 99999999\d{2,3}\)$/);
        const fits = await nm.evaluate(n => {
          const css = getComputedStyle(n);
          return { cut: n.scrollWidth > n.clientWidth && css.overflowX === 'hidden' && css.textOverflow === 'ellipsis', right: n.getBoundingClientRect().right };
        });
        expect(fits.cut, `${text} is cut with an ellipsis`).toBe(true);
        expect(fits.right, `${text} ends inside the tile`).toBeLessThanOrEqual(tile.x + tile.width);
        expect(await closest(page).getAttribute('aria-label'), 'the whole name is said').toContain(text);
      }
      expect(await page.evaluate(() => document.documentElement.scrollWidth), 'no sideways scroll').toBeLessThanOrEqual(320);
      const box = await panel(page).boundingBox();
      expect(box.x + box.width, 'the panel inside 320').toBeLessThanOrEqual(320);
    });

  });

  test.describe('the red side only', () => {
    test.use({ timeline: redOnly(10) });

    test('the Closest match moves the ring a search left on another tier', async ({ page, wvw }) => {
      await load(page, wvw);
      await search(page, wvw.guilds[1]);
      const team = await page.locator('#searchAnswer .search-team').textContent();
      await page.getByRole('button', { name: new RegExp(`^Show ${team} in the standings`) }).click();
      await expect(page.locator('.tier-spot')).toHaveCount(1);
      const ringed = await page.locator('.standing-match:not(.tier-dimmed)').evaluateAll(l => l.map(t => t.dataset.matchId));
      const searched = await page.locator('.standing-match:has(.found-mark)').getAttribute('data-match-id');
      expect(`1-${(await closest(page).getAttribute('aria-label')).match(/NA · T(\d)/)[1]}`, `the search (${searched}) is on another tier than the Closest match's`).not.toBe(searched);
      await showsItsTier(page);
      const now = await page.locator('.standing-match:not(.tier-dimmed)').evaluateAll(l => l.map(t => t.dataset.matchId));
      expect(now, 'the ring left the search\'s tier').not.toEqual(ringed);
    });
  });
});
