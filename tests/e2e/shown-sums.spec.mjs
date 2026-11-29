// Every division the page shows adds up to the total it shows beside it, read off the screen in the factory's states:
// the Busiest map's takers, the Closest match's gap, the Activity and Skirmish popovers, the map's score bar and
// the Captures tab. Shares are whole percents of the same parts, so they may land one off 100.
import { test, expect } from './support/fixtures.mjs';
import { firstTier, load, openMap } from './support/steps.mjs';
import { loadNow, loadSettled } from './support/page.mjs';
import { MIN, copyTaken, fightsOnThree, frozen, missed, playing, skirmishAway, twoPools, weekAtZero, weekFirstKill } from './support/scenarios.mjs';

test.use({ viewport: { width: 1280, height: 800 }, locale: 'en-US' });

const num = s => Number(String(s).replace(/[^\d.-]/g, ''));
const sum = list => list.reduce((a, b) => a + b, 0);

const panel = page => page.getByRole('region', { name: /^Highlights, / });
const busy = page => panel(page).getByRole('button', { name: /^Busiest map/ });
const closest = page => panel(page).getByRole('button', { name: /^Closest match/ });
const texts = (loc, sel) => loc.locator(sel).evaluateAll(els => els.map(e => e.textContent));

// Each check returns 1 when it found a division to add up, 0 when the tile shows none: a state that shows nothing
// cannot pass for one that adds up (the scenarios below say what each must show).
async function busiestSums(page, region) {
  const tile = busy(page);
  const takers = await texts(tile, '.hl-taker-n');
  if (!takers.length) return 0;
  const n = num(await tile.locator('.hl-num').textContent());
  expect(sum(takers.map(num)), `${region} Busiest map: the three takers add up to the big number`).toBe(n);
  const said = await tile.getAttribute('aria-label');
  const parts = [...said.matchAll(/(?:by |, )([^,]+?) (\d+)(?=, |\. Open)/g)].map(m => Number(m[2]));
  expect(sum(parts), `${region} Busiest map: the label's parts add up to the number it says`).toBe(n);
  expect(Number(/: (\d+) objectives? taken/.exec(said)[1]), `${region} Busiest map: label and tile say the same number`).toBe(n);
  return 1;
}

async function closestGap(page, region) {
  const tile = closest(page);
  const rows = await texts(tile, '.hl-vp');
  if (rows.length !== 2) return 0;
  const [a, b] = rows.map(r => num(r.replace(/VP/, '')));
  const gap = num(await tile.locator('.hl-num').textContent());
  expect(gap, `${region} Closest match: the big number is the difference of the two VP shown`).toBe(Math.abs(a - b));
  const said = await tile.getAttribute('aria-label');
  const vps = [...said.matchAll(/, ([\d,]+) VP;/g)].map(m => num(m[1]));
  expect(vps, `${region} Closest match: the label names the same VP, in the same order`).toEqual([a, b]);
  expect(num(/; ([\d,]+) apart this week/.exec(said)[1]), `${region} Closest match: the label's gap is the tile's`).toBe(gap);
  return 1;
}

async function highlights(page) {
  const found = { busy: 0, close: 0 };
  for (const region of ['NA', 'EU']) {
    await panel(page).getByRole('group', { name: 'Highlights region' }).getByRole('button', { name: region }).click();
    await expect(panel(page)).toHaveAttribute('aria-label', `Highlights, ${region}`);
    found.busy += await busiestSums(page, region);
    found.close += await closestGap(page, region);
  }
  return found;
}

// A tier card's button, each side of the first tier: the popover's rows, read and closed.
async function popovers(page, wvw, kind) {
  const read = [];
  const tier = page.locator('#standingsGridNA > .standing-match').first();
  const n = await tier.locator(`.icon-btn.${kind}`).count();
  for (let i = 0; i < n; i++) {
    await tier.locator(`.icon-btn.${kind}`).nth(i).click();
    await expect(page.locator('.info-popover > :nth-child(2)')).toBeAttached();
    await wvw.settle();
    const pop = page.locator('.info-popover');
    const rows = await pop.locator('.pop-bar-row').evaluateAll(els => els.map(r => ({
      label: r.querySelector('.pop-bar-label')?.textContent ?? '',
      value: r.querySelector('.pop-bar-value')?.textContent ?? '',
      pct: r.querySelector('.pop-bar-pct')?.textContent ?? '',
      total: r.classList.contains('pop-bar-total'),
      mine: r.classList.contains('is-mine'),
    })));
    const figures = Object.fromEntries(await pop.locator('.pop-figure').evaluateAll(els =>
      els.map(f => [f.querySelector('.pop-figure-label').textContent.toLowerCase(), f.querySelector('.pop-figure-value').textContent])));
    read.push({ where: `tier 1, side ${i + 1}`, rows, figures });
    await pop.locator('.info-popover-close').click();
    await expect(pop).toHaveCount(0);
  }
  return read;
}

// Each share is its value over the total shown, rounded; they then add up to 100 give or take a rounding.
function sharesOf(parts, total, what) {
  for (const r of parts) {
    expect(r.pct, `${what}: ${r.label}'s share is a whole percent`).toMatch(/^\d+%$/);
    expect(num(r.pct), `${what}: ${r.label}'s share is ${r.value} of ${total.value}`).toBe(Math.round(num(r.value) / (num(total.value) || 1) * 100));
  }
  if (num(total.value)) expect(Math.abs(sum(parts.map(r => num(r.pct))) - 100), `${what}: the shares add up to 100, give or take a rounding`).toBeLessThanOrEqual(1);
}

async function activitySums(page, wvw) {
  let seen = 0;
  for (const p of await popovers(page, wvw, 'activity-info-btn')) {
    const at = `Activity, ${p.where}`;
    const parts = p.rows.filter(r => !r.total);
    const total = p.rows.find(r => r.total);
    expect(p.figures.kills !== undefined && total, `${at}: a popover with kills and a tier total`).toBeTruthy();
    expect(num(p.figures.kills) + num(p.figures.deaths), `${at}: Kills + Deaths = Activity`).toBe(num(p.figures.activity));
    expect(sum(parts.map(r => num(r.value))), `${at}: the sides add up to the Tier total`).toBe(num(total.value));
    expect(parts.find(r => r.mine)?.value, `${at}: the side's own row is its Activity`).toBe(p.figures.activity);
    sharesOf(parts, total, at);
    seen++;
  }
  return seen;
}

async function skirmishSums(page, wvw) {
  let seen = 0;
  for (const p of await popovers(page, wvw, 'activity-btn')) {
    const total = p.rows.find(r => r.total);
    if (!total) continue;
    const at = `Skirmish, ${p.where}`;
    const parts = p.rows.filter(r => !r.total);
    expect(parts.length, `${at}: one row for each map`).toBe(4);
    expect(sum(parts.map(r => num(r.value))), `${at}: the maps add up to the Total`).toBe(num(total.value));
    sharesOf(parts, total, at);
    seen++;
  }
  return seen;
}

// The first tier's map, every tab: the bar's segments share the whole width.
async function scoreBars(page, wvw) {
  const tier = await firstTier(page);
  await openMap(page, wvw, tier.button);
  const tabs = page.locator('.info-popover .wvw-tab');
  const count = await tabs.count();
  let seen = 0;
  for (let i = 0; i < count; i++) {
    await tabs.nth(i).click();
    await expect(tabs.nth(i)).toHaveClass(/is-active/);
    await wvw.settle();
    const widths = await page.locator('.info-popover .wvw-scorebar-seg').evaluateAll(els => els.map(e => e.getAttribute('style')));
    if (!widths.length) continue;
    const parts = widths.map(w => Number(/width:\s*([\d.]+)%/.exec(w)[1]));
    expect(sum(parts), `score bar of tab ${i + 1}: the segments add up to the whole bar`).toBeCloseTo(100, 2);
    seen++;
  }
  return { seen, tier };
}

// The Captures tab of the map open: what is listed and what is said to be left out are what the label counts.
async function captureCount(page) {
  await page.getByRole('tab', { name: /^Captures \(\d+\)$/ }).click();
  const label = await page.getByRole('tab', { name: /^Captures \(\d+\)$/ }).textContent();
  const total = num(/\((\d+)\)/.exec(label)[1]);
  const listed = await page.locator('.info-popover .wvw-caps .wvw-cap').count();
  const more = page.locator('.info-popover .wvw-caps-more');
  const older = (await more.count()) ? num(/^(\d+) older/.exec(await more.textContent())[1]) : 0;
  expect(listed + older, `Captures: ${listed} listed + ${older} not listed = the ${total} the tab says`).toBe(total);
  return { total, older };
}

// Each state, read when the page opens and again at the end of its timeline (`back`: minutes before it). `taken`: the
// copy's count of takes, as the Worker serves it (support/scenarios.mjs, copyTaken), and what the Busiest map may show of it;
// with no count, takes in the last minutes, so the Busiest map has takers at the end.
const SCENARIOS = {
  playing: { timeline: playing(40).advance(3, { flips: 2 }), shows: { busy: 1, close: 1, skirmish: 1, bars: 1 } },
  frozen: { timeline: frozen(), shows: { close: 1, skirmish: 1, bars: 1 } },
  twoPools: { timeline: twoPools(), shows: { close: 1, skirmish: 1, bars: 1 } },
  weekAtZero: { timeline: weekAtZero(), shows: {} },
  weekFirstKill: { timeline: weekFirstKill(2, 1), back: 1.5, shows: {} },
  skirmishAway: { timeline: skirmishAway(), shows: { close: 1, skirmish: 1, bars: 1 } },
  fightsOnThree: { timeline: fightsOnThree().advance(3, { flips: 2 }), shows: { busy: 1, close: 1, skirmish: 1, bars: 1 } },
  manyCaptures: { timeline: missed(1, 0).advance(30, { flips: 50, every: 0.5 }), shows: { skirmish: 1, bars: 1, over40: true } },
  'playing, the copy\'s takes by team add up': { timeline: playing(40), shows: { busy: 1, close: 1, skirmish: 1, bars: 1 },
    taken: { count: (e, taken) => { for (const id of Object.keys(taken.maps)) { taken.maps[id] += 3; taken.by[id].red += 3; } return taken; } } },
  'playing, the copy\'s takes by team short of the count': { timeline: playing(40), shows: { close: 1, skirmish: 1, bars: 1 },
    taken: { extra: 3 }, noSplit: true },
  'playing, the copy\'s takes with no team': { timeline: playing(40), shows: { close: 1, skirmish: 1, bars: 1 },
    taken: { count: (e, taken) => { delete taken.by; return taken; } }, noSplit: true },
};

async function cards(page, wvw) {
  const found = await highlights(page);
  const activity = await activitySums(page, wvw);
  const skirmish = await skirmishSums(page, wvw);
  return { ...found, activity, skirmish };
}

for (const [name, { timeline, back = 0, shows, taken, noSplit }] of Object.entries(SCENARIOS)) {
  test.describe(name, () => {
    test.use({ timeline });
    test(`every division shown adds up to its total, ${name}`, async ({ page, wvw }) => {
      if (taken) await copyTaken(page, wvw, taken);
      await load(page, wvw);
      const opening = await cards(page, wvw);
      await wvw.skew(wvw.recordedAt + wvw.timeline.end - back * MIN - await wvw.now());
      await loadNow(page);
      await loadSettled(page);
      await wvw.settle();
      const end = await cards(page, wvw);
      const bars = await scoreBars(page, wvw);
      const caps = await captureCount(page);
      for (const [at, found] of [['opening', opening], ['end', end]]) {
        expect(found.activity, `${at}: an Activity popover read`).toBeGreaterThan(0);
        if (shows.busy) expect(found.busy, `${at}: a Busiest map with its takers`).toBeGreaterThan(0);
        if (noSplit) expect(found.busy, `${at}: a count the teams' takes do not add up to shows no split`).toBe(0);
        if (shows.close) expect(found.close, `${at}: a Closest match with its two VP`).toBeGreaterThan(0);
        if (shows.skirmish) expect(found.skirmish, `${at}: a Skirmish popover with its maps`).toBeGreaterThan(0);
      }
      if (shows.bars) expect(bars.seen, 'a score bar on a tab').toBeGreaterThan(0);
      if (shows.over40) expect(caps.older, 'captures past the 40 the tab lists').toBeGreaterThan(0);
    });
  });
}
