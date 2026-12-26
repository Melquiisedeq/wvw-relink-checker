// A new score on a board of the same shape is written into the cards on the
// page (renderStandingsRegion, patchStandingsRegion): the cards, their badges
// and the "Synced" dot stay the same elements, only the numbers that moved
// flash, a side that overtakes is moved rather than built again, and every
// popover button opens on the new body. A board of another shape is built
// again.
import { test, expect } from './support/fixtures.mjs';
import { FOCUS } from './support/scenarios.mjs';
import { hold } from './support/faults.mjs';
import { board, load, search, serveList } from './support/steps.mjs';
import { loadNow, logOpeningScores, mapsScriptIn } from './support/page.mjs';

test.use({ viewport: { width: 1280, height: 900 }, locale: 'en-US' });

const COLORS = ['red', 'blue', 'green'];

// Marks every card, badge and the live dots, so a later look can tell the
// same element from a new one.
const mark = page => page.evaluate(() => {
  let n = 0;
  for (const el of document.querySelectorAll('.standing-side, .rank-badge, .tier-map-btn, .standings-status .live-dot')) el.__mark = ++n;
  return n;
});

// Every skirmish bar added to the board, with the width it has as it enters (read before
// the frame that writes the next), and every bar that starts a width transition, each
// bar as "<match> <colour>".
async function watchBars(page) {
  const seen = { added: [], ran: [] };
  await page.exposeFunction('barAdded', (key, width) => { seen.added.push([key, width]); });
  await page.exposeFunction('barRan', key => { seen.ran.push(key); });
  await page.evaluate(() => {
    const key = el => {
      const side = el.closest('.standing-side');
      return `${side.closest('.standing-match').dataset.matchId} ${['red', 'blue', 'green'].find(c => side.classList.contains('side-' + c))}`;
    };
    new MutationObserver(records => {
      for (const r of records) for (const n of r.addedNodes) {
        if (n.nodeType !== 1) continue;
        for (const f of n.matches('.skirmish-bar-fill') ? [n] : n.querySelectorAll('.skirmish-bar-fill')) window.barAdded(key(f), f.style.width);
      }
    }).observe(document.body, { subtree: true, childList: true });
    document.addEventListener('transitionrun', e => {
      if (e.propertyName === 'width' && e.target.matches('.skirmish-bar-fill')) window.barRan(key(e.target));
    }, true);
  });
  return seen;
}

const look = (page, id) => page.evaluate(id => {
  const all = [...document.querySelectorAll('.standing-side, .rank-badge, .tier-map-btn, .standings-status .live-dot')];
  const card = document.querySelector(`.standing-match[data-match-id="${id}"]`);
  const colorOf = el => ['red', 'blue', 'green'].find(c => el.closest('.standing-side').classList.contains('side-' + c));
  return {
    total: all.length,
    unmarked: all.filter(el => !el.__mark).length,
    order: [...card.querySelectorAll('.standing-side')].map(s => ['red', 'blue', 'green'].find(c => s.classList.contains('side-' + c))),
    badges: Object.fromEntries([...card.querySelectorAll('.standing-side')].map(s => [colorOf(s), s.querySelector('.rank-badge').textContent])),
    badgeClasses: Object.fromEntries([...card.querySelectorAll('.standing-side')].map(s => [colorOf(s), s.querySelector('.rank-badge').className])),
    moves: Object.fromEntries([...card.querySelectorAll('.standing-side')].map(s => [colorOf(s), s.querySelector('.movement-indicator').title])),
    flashed: [...document.querySelectorAll('.value-changed')].map(el =>
      `${el.closest('.standing-match').dataset.matchId} ${colorOf(el)} ${el.closest('.standing-vp') ? 'vp' : 'skirmish'}`).sort(),
    pulsed: [...document.querySelectorAll('.standing-side.side-pulse')].map(s => `${s.closest('.standing-match').dataset.matchId} ${colorOf(s)}`).sort(),
  };
}, id);

test.describe('a new score on the same board', () => {
  // Without moveBefore (Firefox, Safari) a card moved by insertBefore loses its
  // style, and the bar's transition needs one to start from.
  for (const move of ['moveBefore', 'insertBefore']) test(`is written into the cards that are there (${move})`, async ({ page, wvw }) => {
    if (move === 'insertBefore') await page.addInitScript(() => { delete Element.prototype.moveBefore; });
    await load(page, wvw);
    // The guild-found strip hangs under the side that will move: the first guild of the
    // recording is the second of the tier it is found in.
    await search(page, wvw.guilds[0]);
    await page.locator('#searchAnswer .search-go').click();
    const strip = page.locator('.guild-found-strip');
    await expect(strip).toHaveCount(1);
    const id = await strip.evaluate(s => s.closest('.standing-match').dataset.matchId);
    const { list, byRank } = await board(page, id);
    const [first, second, third] = byRank;
    expect(id, "the recording's first guild is in the last tier of NA (the premise of this test)").toBe(`1-${wvw.tiers.NA}`);
    const focus = list.find(m => m.id === id);
    const vp = focus.victory_points;
    // The second overtakes the first; the third takes the skirmish lead, so
    // every bar moves; the first fights (Activity moves, and never flashes).
    const top = Number(vp[first]);
    const rise = top + 3 - Number(vp[second]);
    vp[first] = top + 1;
    vp[second] = top + 3;
    const last = focus.skirmishes[focus.skirmishes.length - 1];
    const lead = Math.max(...COLORS.map(c => Number(last.scores[c]))) + 1000 - Number(last.scores[third]);
    last.scores[third] = Number(last.scores[third]) + lead;
    focus.scores[third] = Number(focus.scores[third]) + lead;
    focus.kills[first] = Number(focus.kills[first]) + 7;
    const kills = focus.kills[first];
    const total = COLORS.reduce((n, c) => n + Number(focus.scores[c]), 0);

    const before = await mark(page);
    const bars = await watchBars(page);
    await serveList(page, list);
    await loadNow(page);
    await expect(page.locator('.delta'), 'one delta per number that changed').toHaveCount(3);
    const after = await look(page, id);

    expect(after.total, 'as many cards, badges, map buttons and dots as before').toBe(before);
    expect(after.unmarked, 'none of them a new element').toBe(0);
    expect(after.order, 'the side that overtook moved up').toEqual([second, first, third]);
    expect(after.badges).toEqual({ [second]: '1', [first]: '2', [third]: '3' });
    expect(after.badgeClasses, 'each badge is coloured for its new rank').toEqual({
      [second]: 'rank-badge rank-1', [first]: 'rank-badge rank-2', [third]: 'rank-badge rank-3' });
    expect(after.moves, 'and each says where its rank sends it at the next reset (the last tier, where a third has nowhere lower to go)').toEqual({
      [second]: 'Moves up next reset', [first]: 'Stays in this tier next reset', [third]: 'Already the bottom tier' });
    expect(after.flashed, 'only the numbers that changed flash').toEqual(
      [`${id} ${first} vp`, `${id} ${second} vp`, `${id} ${third} skirmish`].sort());
    expect(after.pulsed).toEqual(COLORS.map(c => `${id} ${c}`).sort());
    expect((await page.locator('.delta').allTextContents()).sort()).toEqual(['+1', `+${rise.toLocaleString('en-US')}`, `+${lead.toLocaleString('en-US')}`].sort());
    await expect.poll(() => bars.ran.filter(k => k === `${id} ${second}`).length, { message: 'the bar of the side that moved travels to its new width' }).toBe(1);
    expect(await page.evaluate(([id, c]) => {
      const box = document.querySelector(`.standing-match[data-match-id="${id}"]`);
      const strips = box.querySelectorAll('.guild-found-strip');
      return strips.length === 1 && box.querySelector(`.side-${c}`).nextElementSibling === strips[0];
    }, [id, second]), 'one guild-found strip, under the side that moved').toBe(true);
    await wvw.settle();
    expect(bars.ran.filter(k => k === `${id} ${second}`), 'and travels once').toHaveLength(1);

    // The Activity button of the side that fought opens on the new body.
    const side = page.locator(`.standing-match[data-match-id="${id}"] .standing-side.side-${first}`);
    await side.locator('.activity-info-btn').click();
    await expect(page.locator('.info-popover .pop-figure').first()).toContainText(kills.toLocaleString('en-US'));
    await page.keyboard.press('Escape');
    await expect(page.locator('.info-popover')).toHaveCount(0);

    // The map button of the tier opens on the new body.
    await expect.poll(() => mapsScriptIn(page), { message: 'maps.js in' }).toBe(true);
    const opened = await logOpeningScores(page);
    await page.locator(`.standing-match[data-match-id="${id}"] .tier-map-btn`).click();
    await expect.poll(async () => (await opened())[0], { message: 'the map drawn from the new body' }).toBe(total);
    await page.keyboard.press('Escape');
    await expect(page.locator('.info-popover')).toHaveCount(0);

    // The flash ends and takes its class with it: the next score flashes only what moves then.
    await expect(page.locator('.value-changed')).toHaveCount(0, { timeout: 4000 });
    await wvw.settle();
  });

  test('of another shape is built again', async ({ page, wvw }) => {
    await load(page, wvw);
    const { list } = await board(page, FOCUS);
    // Two teams of FOCUS trade colours: no card on the page is theirs any more.
    const focus = list.find(m => m.id === FOCUS);
    for (const key of ['all_worlds', 'worlds']) [focus[key].red, focus[key].blue] = [focus[key].blue, focus[key].red];
    focus.kills.red = Number(focus.kills.red) + 1;
    // Red takes the skirmish lead, so green's bar shrinks: built again, it starts
    // from the width it had and travels to the new one.
    const last = focus.skirmishes[focus.skirmishes.length - 1];
    last.scores.red = Math.max(...COLORS.map(c => Number(last.scores[c]))) * 3 + 1000;
    const blueName = await page.locator(`.standing-match[data-match-id="${FOCUS}"] .side-blue .standing-side-name`).textContent();
    const green = `.standing-match[data-match-id="${FOCUS}"] .side-green .skirmish-bar-fill`;
    const wasWidth = await page.locator(green).evaluate(el => el.style.width);
    await mark(page);
    const bars = await watchBars(page);
    await serveList(page, list);
    await loadNow(page);
    await expect.poll(() => bars.added.some(([key]) => key === `${FOCUS} green`), { message: 'the bars built again' }).toBe(true);
    const startWidth = bars.added.find(([key]) => key === `${FOCUS} green`)[1];
    const fresh = await page.evaluate(() => [...document.querySelectorAll('#standingsGridNA .standing-side')].every(el => !el.__mark));
    expect(fresh, 'every NA card built again').toBe(true);
    expect(startWidth, "the bar built again starts at the width it had").toBe(wasWidth);
    await expect.poll(() => page.locator(green).evaluate(el => el.style.width), 'then travels to the new one').not.toBe(wasWidth);
    await expect(page.locator(`.standing-match[data-match-id="${FOCUS}"] .side-red .standing-side-name`)).toHaveText(blueName);
    await wvw.settle();
  });
});

test.describe('the skirmish bar percentage', () => {
  const score = (list, scores) => {
    const last = list.find(m => m.id === FOCUS).skirmishes.at(-1);
    [last.scores.red, last.scores.blue, last.scores.green] = scores;
  };
  // Red, blue and green sit in this order inside the card only when no score moves them; the
  // text is read per colour.
  const byColor = async (page, id) => {
    const out = {};
    for (const c of ['red', 'blue', 'green']) out[c] = await page.locator(`.standing-match[data-match-id="${id}"] .side-${c} .skirmish-bar-pct`).textContent();
    return out;
  };
  // The label's widest text is "100.0%": the tracks must not depend on which text a side shows.
  const trackWidths = async (page, id) => [...new Set(await page.locator(`.standing-match[data-match-id="${id}"] .skirmish-bar-track`)
    .evaluateAll(els => els.map(el => el.getBoundingClientRect().width.toFixed(2))))];
  // The rule's cases are in tests/unit/page/panels.test.mjs (skirmishPctText); this one shows "100.0%", the widest text.
  test('reads one decimal, a point short of the leader, in a patched card and in a built one', async ({ page, wvw }) => {
    await load(page, wvw);
    const { list } = await board(page, FOCUS);
    score(list, [1789, 1788, 1000]);
    await serveList(page, list);
    await loadNow(page);
    const expected = { red: '100.0%', blue: '99.9%', green: '55.8%' };
    await expect.poll(() => byColor(page, FOCUS), 'patched').toEqual(expected);
    await expect.poll(() => trackWidths(page, FOCUS), 'the three tracks of a card are as wide as each other').toHaveLength(1);
    // The patched bars are the shares of the leader's, not only the labels.
    const fills = await Promise.all(['red', 'blue', 'green'].map(c => page
      .locator(`.standing-match[data-match-id="${FOCUS}"] .side-${c} .skirmish-bar-fill`).evaluate(el => parseFloat(el.style.width))));
    [1789, 1788, 1000].forEach((n, i) => expect(fills[i], 'patched bar').toBeCloseTo((n / 1789) * 100, 2));
    // A board of another shape is built again.
    const focus = list.find(m => m.id === FOCUS);
    for (const key of ['all_worlds', 'worlds']) [focus[key].red, focus[key].blue] = [focus[key].blue, focus[key].red];
    [expected.red, expected.blue] = [expected.blue, expected.red];
    const swapped = list.find(m => m.id === FOCUS).skirmishes.at(-1).scores;
    [swapped.red, swapped.blue] = [swapped.blue, swapped.red];
    await loadNow(page);
    await expect.poll(() => byColor(page, FOCUS), 'built again').toEqual(expected);
  });
});

// The rule, each place's VP and the place without the table, is in tests/unit/page/panels.test.mjs (skirmishGains);
// this one shows it arrive with js/highlights.js and follow a patched score and an overtake.
test.describe('the skirmish VP at the end of each bar', () => {
  test('waits for the table in a box of the same height, then follows the scores and an overtake', async ({ page, wvw }) => {
    const release = await hold(page, wvw.url + 'js/highlights.js');
    // The held script holds the load event too.
    await page.goto(wvw.url, { waitUntil: 'commit' });
    await expect.poll(() => release.reads, { message: 'js/highlights.js held' }).toBeGreaterThan(0);
    const tier = page.locator(`.standing-match[data-match-id="${FOCUS}"]`);
    const gain = c => tier.locator(`.side-${c}`).getByTitle('VP this skirmish gives the team in its place now');
    const look = () => tier.evaluate(box => ({
      height: box.getBoundingClientRect().height,
      fills: [...box.querySelectorAll('.skirmish-gain')].map(g => getComputedStyle(g).backgroundColor),
    }));
    for (const c of COLORS) await expect(gain(c), 'the box waits empty for the table').toHaveText('');
    const held = await look();
    expect(held.fills, 'and shows no chip while empty').toEqual(['rgba(0, 0, 0, 0)', 'rgba(0, 0, 0, 0)', 'rgba(0, 0, 0, 0)']);
    release();
    for (const c of COLORS) await expect(gain(c), 'js/highlights.js brings each place\'s VP').toHaveText(/^\+\d+ VP$/);
    expect((await look()).height, 'the tier keeps its height as the VP comes in').toBe(held.height);
    await wvw.settle();

    // The week's 3rd leads the skirmish and its 1st trails: each row's VP follows its place.
    const { list, byRank } = await board(page, FOCUS);
    const [first, second, third] = byRank;
    const focus = list.find(m => m.id === FOCUS);
    Object.assign(focus.skirmishes.at(-1).scores, { [first]: 10000, [second]: 12000, [third]: 15000 });
    await serveList(page, list);
    await loadNow(page);
    const vp = async c => Number((await gain(c).textContent()).match(/\d+/)[0]);
    await expect.poll(async () => (await vp(third)) > (await vp(second)) && (await vp(second)) > (await vp(first)),
      'by the skirmish\'s order, on a patched card').toBe(true);

    // The week's 3rd overtakes the 1st on VP: its card slides to the top, and the VP no longer adds up: the place.
    focus.victory_points[third] = Number(focus.victory_points[first]) + 1;
    await loadNow(page);
    await expect.poll(() => tier.locator(':scope > .standing-side')
      .evaluateAll(els => els.map(e => ['red', 'blue', 'green'].find(c => e.classList.contains('side-' + c)))), 'the cards moved').toEqual([third, first, second]);
    await expect(gain(third)).toHaveText('1st');
    await expect(gain(second)).toHaveText('2nd');
    await expect(gain(first)).toHaveText('3rd');
    await wvw.settle();
  });

  // The % reads with its bar: its text starts at the bar's gap and the VP box stands further off, whatever the width of the text.
  test('each % sits nearer its bar than the VP box', async ({ page, wvw }) => {
    await load(page, wvw);
    const tier = page.locator(`.standing-match[data-match-id="${FOCUS}"]`);
    await expect(tier.locator('.skirmish-gain').first()).toHaveText(/^\+\d+ VP$/);
    const gaps = await tier.locator('.skirmish-bar-row').evaluateAll(rows => rows.map((row) => {
      const pct = row.querySelector('.skirmish-bar-pct');
      const range = document.createRange();
      range.selectNodeContents(pct);
      const text = range.getBoundingClientRect();
      return {
        text: pct.textContent,
        bar: text.left - row.querySelector('.skirmish-bar-track').getBoundingClientRect().right,
        box: row.querySelector('.skirmish-gain').getBoundingClientRect().left - text.right,
      };
    }));
    expect(gaps).toHaveLength(3);
    for (const g of gaps) expect(g.bar, `${g.text}: nearer the bar (${g.bar.toFixed(1)} px) than the box (${g.box.toFixed(1)} px)`).toBeLessThan(g.box);
  });
});

// The rule and its ties are tests/unit/page/panels.test.mjs (getStatLeaders). Here the page as loaded: the numbers
// each row shows, as text, and the underline the computed style gives each of them.
test.describe('the number that leads its column', () => {
  test('is underlined in every tier, and no other is', async ({ page, wvw }) => {
    await load(page, wvw);
    const tiers = await page.locator('.standing-match').evaluateAll(boxes => boxes.map(box => [...box.querySelectorAll(':scope > .standing-side')]
      .map(row => Object.fromEntries([...row.querySelectorAll('.standing-side-stats .stat-cell')].map((cell) => {
        const value = cell.querySelector('.stat-value');
        return [cell.querySelector('.stat-label').textContent.trim(), { text: value.firstChild.nodeValue.trim(), line: getComputedStyle(value).textDecorationLine }];
      })))).filter(rows => rows.length));
    const number = t => (/^[\d.,]+k?$/.test(t) ? parseFloat(t.replace(/,/g, '')) * (t.endsWith('k') ? 1000 : 1) : null);
    let leaders = 0;
    for (const rows of tiers) {
      for (const column of Object.keys(rows[0])) {
        const shown = rows.map(r => ({ ...r[column], n: number(r[column].text) }));
        const max = Math.max(...shown.filter(s => s.n !== null).map(s => s.n));
        for (const s of shown) if (s.n === null || s.n < max) expect(s.line, `${column} ${s.text}, under the column's ${max}`).toBe('none');
        const top = shown.filter(s => s.n === max);
        if (top.length === 1) { expect(top[0].line, `${column} ${top[0].text}, the column's lead`).toBe('underline'); leaders++; }
      }
    }
    expect(leaders, 'leads read off the board').toBeGreaterThan(20);
  });
});
