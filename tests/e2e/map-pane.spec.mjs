// The column beside the map: three tabs, Board, Captures and Objective, over one pane that keeps its size, so neither
// the popover nor the map moves on any frame. Beside the map every box ends above the map's bottom; stacked under it
// (360 px) the map stays on top and still, and no tab ends past the pane. Which captures are listed, and in what
// order, is recentCaptures' rule: tests/unit/page/maps.test.mjs.
import { test, expect } from './support/fixtures.mjs';
import { answer } from './support/faults.mjs';
import { phone, frame, load, firstTier, openMap, later } from './support/steps.mjs';
import { keptMatch } from './support/page.mjs';

test.use({ viewport: { width: 1280, height: 800 }, locale: 'en-US' });
test.describe.configure({ timeout: 90 * 1000 });

const POP = '.info-popover';
const OWNERS = ['Red', 'Blue', 'Green'];
const tab = (page, key) => page.locator(`${POP} .wvw-subtab[data-pane="${key}"]`);
const activePane = page => page.locator(`${POP} .wvw-subtab.is-active`);

// Everything the pane shows and where, read at once.
const state = page => page.evaluate(() => {
  const p = document.querySelector('.info-popover');
  const r = e => { const b = e.getBoundingClientRect(); return { top: Math.round(b.top), bottom: Math.round(b.bottom), height: Math.round(b.height) }; };
  const shown = [...p.querySelectorAll('.wvw-pane > *')].filter(e => getComputedStyle(e).display !== 'none');
  const board = p.querySelector('.wvw-board');
  return {
    tabs: [...p.querySelectorAll('.wvw-subtab')].map(b => ({ text: b.textContent, on: b.classList.contains('is-active'), off: b.disabled })),
    shown: shown.map(e => e.className.split(' ')[0]), box: shown[0] ? r(shown[0]) : null,
    pop: r(p), plot: r(p.querySelector('.wvw-plot-wrap')), tabsBar: r(p.querySelector('.wvw-subtabs')), pane: r(p.querySelector('.wvw-pane')),
    board: board.offsetParent ? Math.round(board.getBoundingClientRect().height) : 0,
    rows: [...board.children].reduce((n, c) => n + c.offsetHeight, 0),
    caps: [...p.querySelectorAll('.wvw-caps .wvw-cap')].map(c => c.dataset.obj),
    map: p.querySelector('.wvw-tab.is-active')?.dataset.type || '',
    lit: [...p.querySelectorAll('.wvw-marker.is-lit')].map(g => g.dataset.obj).join(),
    selected: p.querySelector('.wvw-marker.is-selected')?.dataset.obj || '' };
});
// One measure of the pane read on every frame for `ms`, as its distinct values: one value, it stood still.
// board: the board's height and the popover's; box: the shown box's and the popover's; boardH, boxH: one height.
const watch = (page, ms, what) => page.evaluate(([ms, what]) => new Promise(done => {
  const p = document.querySelector('.info-popover');
  const h = e => (e ? Math.round(e.getBoundingClientRect().height) : null);
  const box = () => [...p.querySelectorAll('.wvw-pane > *')].find(e => getComputedStyle(e).display !== 'none');
  const board = () => { const b = p.querySelector('.wvw-board'); return b.offsetParent ? h(b) : 0; };
  const read = { board: () => `${board()}/${h(p)}`, box: () => `${h(box())}/${h(p)}`, boardH: board, boxH: () => h(box()) }[what];
  const seen = new Set(), t0 = performance.now();
  const look = () => { seen.add(read()); if (performance.now() - t0 < ms) requestAnimationFrame(look); else done([...seen]); };
  requestAnimationFrame(look);
}), [ms, what]);
const activeText = st => (st.tabs.find(x => x.on) || {}).text || '';

// The centre of the nth marker on the open map whose centre takes the click
// (not under a corner or the zoom), once it stands where it was a frame ago.
async function markerAt(page, n) {
  const read = () => page.evaluate(i => {
    const g = [...document.querySelectorAll('.info-popover .wvw-plot .wvw-marker')].filter(g => {
      const b = g.getBoundingClientRect(), e = document.elementFromPoint(b.left + b.width / 2, b.top + b.height / 2);
      return !!e && g.contains(e) && !e.closest('.wvw-zoom, .wvw-hud');
    })[i];
    if (!g) return null;
    const b = g.getBoundingClientRect();
    return { x: b.left + b.width / 2, y: b.top + b.height / 2 };
  }, n);
  let last = null;
  for (let i = 0; i < 40; i++) {
    const at = await read();
    expect(at, `marker ${n} on the open map`).not.toBeNull();
    if (last && Math.abs(at.x - last.x) < 1 && Math.abs(at.y - last.y) < 1) return at;
    last = at;
    await frame(page);
  }
  return last;
}

// Pressed with every frame watched for 1.5 s after: the popover's top and
// height and the map's top, as one set of distinct readings.
async function pressMarker(page, n) {
  const at = await markerAt(page, n);
  await page.evaluate(() => {
    const seen = new Set(), t0 = performance.now();
    window.__paneSeen = new Promise(done => {
      const look = () => {
        const p = document.querySelector('.info-popover'); const a = p.getBoundingClientRect(), m = p.querySelector('.wvw-plot-wrap').getBoundingClientRect();
        seen.add(Math.round(a.top) + ',' + Math.round(a.height) + ',' + Math.round(m.top));
        if (performance.now() - t0 < 1500) requestAnimationFrame(look); else done([...seen]);
      };
      requestAnimationFrame(look);
    });
  });
  await page.mouse.move(at.x, at.y);
  await page.mouse.down();
  await page.mouse.up();
  return page.evaluate(() => window.__paneSeen);
}

for (const width of [1280, 360]) {
  const stacked = width <= 760;
  test.describe(`map pane, ${width} px`, () => {
    // The map of the first tier open at `width`, its tabs and board drawn.
    async function opened(page, wvw) {
      await load(page, wvw);
      if (width < 600) await phone(page, width);
      await frame(page);
      const tier = await firstTier(page);
      await openMap(page, wvw, tier.button);
      await expect(page.locator(`${POP} .wvw-subtab`).first()).toBeAttached();
      await expect(page.locator(`${POP} .wvw-board-row`).first()).toBeAttached();
      await wvw.settle();
      await frame(page);
      return tier;
    }
    test('three tabs in order, the objective off until one is picked; the board stands still and hugs its rows', async ({ page, wvw }) => {
      await opened(page, wvw);
      let st = await state(page);
      expect(st.tabs.map(x => x.text.replace(/ \(\d+\)$/, '')).join(), 'the tabs').toBe('Board,Captures,Objective');
      expect(activeText(st) === 'Board' && st.tabs[2].off && !st.tabs[0].off && !st.tabs[1].off, `on opening ${JSON.stringify(st.tabs)}`).toBe(true);
      expect(st.tabs[1].text, 'the Captures tab counts the recording\'s recent captures').toMatch(/^Captures \([1-9]\d*\)$/);
      // Standing still: the page sizes the board once; sized again, it grows.
      const boardH = await watch(page, 2200, 'board');
      expect(new Set(boardH).size, `the board (height/popover) moved while watched: ${boardH.join(' ')}`).toBe(1);
      st = await state(page);
      expect(st.board - st.rows, `the board is ${st.board} px for ${st.rows} px of rows`).toBeLessThan(40);
      // Beside the map the pane itself shrinks to the box it holds.
      if (!stacked) expect(st.pane.height - st.box.height, `the pane is ${st.pane.height} px for a box of ${st.box.height} px`).toBeLessThan(40);
    });

    test('a marker opens the Objective tab and nothing moves; back to the board; the captures; where each tab ends', async ({ page, wvw }) => {
      await opened(page, wvw);
      const home = (await state(page)).map;
      let st = await state(page);
      const popH = st.pop.height, board0 = st.board, ends = { board: st.box && st.box.bottom };
      const pane0 = st.pane.bottom;

      // A marker: the Objective tab opens by itself, nothing moves on any frame.
      const seen = await pressMarker(page, 3);
      expect(seen.length, `picking an objective moved the popover or the map: ${seen.join(' ; ')}`).toBe(1);
      await expect(activePane(page), 'the Objective tab opened by the marker').toHaveAttribute('data-pane', 'objective');
      const det = await watch(page, 1500, 'box');
      expect(new Set(det).size, `the objective (height/popover) moved: ${det.join(' ')}`).toBe(1);
      st = await state(page);
      expect(JSON.stringify(st.shown) === '["wvw-detail"]' && !st.tabs[2].off, `on Objective the pane shows ${JSON.stringify(st.shown)}`).toBe(true);
      expect(Math.abs(st.pop.height - popH), `the popover went from ${popH} to ${st.pop.height} px on opening an objective`).toBeLessThanOrEqual(4);
      ends.objective = st.box && st.box.bottom;

      // Back to the board: the same board.
      await tab(page, 'board').click();
      await frame(page);
      const back = await watch(page, 1000, 'boardH');
      expect(new Set(back).size === 1 && Math.abs(back[0] - board0) <= 2, `the board came back ${back.join(',')} px, was ${board0}`).toBe(true);

      // Captures: as many rows as the tab counts, still.
      await tab(page, 'captures').click();
      await frame(page);
      st = await state(page);
      const counted = Number(/\((\d+)\)/.exec(st.tabs[1].text)[1]);
      expect(st.caps.length, `the captures listed for a tab reading "${st.tabs[1].text}"`).toBe(Math.min(counted, 40));
      const want = await page.locator(`${POP} .wvw-caps .wvw-cap`).evaluateAll(rows => rows.map(r => ({ id: r.dataset.obj, map: r.dataset.map })));
      const capsH = await watch(page, 1000, 'boxH');
      expect(new Set(capsH).size, `the captures moved: ${capsH.join(',')}`).toBe(1);
      ends.captures = (await state(page)).box?.bottom;
      // A capture on this map lights its objective, the list staying.
      const here = want.find(o => o.map === home);
      const picked = (await state(page)).selected;
      if (here) {
        await page.locator(`${POP} .wvw-cap[data-obj="${here.id}"]`).click();
        await expect.poll(async () => (await state(page)).lit, { message: `${here.id} lit by its capture` }).toBe(here.id);
        st = await state(page);
        expect(activeText(st).startsWith('Captures') && st.selected === picked, `a capture's row left the tab on "${activeText(st)}", selected "${st.selected}" (was "${picked}")`).toBe(true);
      }
      // One on another map opens that map's tab and lights it there.
      const away = width === 1280 && want.find(o => o.map !== home);
      if (away) {
        await page.locator(`${POP} .wvw-cap[data-obj="${away.id}"]`).click();
        await expect(page.locator(`${POP} .wvw-tab.is-active`)).toHaveAttribute('data-type', away.map);
        await expect.poll(async () => (await state(page)).lit, { message: `${away.map} open, ${away.id} lit` }).toBe(away.id);
        await expect(activePane(page), 'the captures still shown').toHaveAttribute('data-pane', 'captures');
        await wvw.settle();
        await page.locator(`${POP} .wvw-tab[data-type="${home}"]`).click();
        await expect(page.locator(`${POP} .wvw-tab.is-active`)).toHaveAttribute('data-type', home);
        await expect(page.locator(`${POP} .wvw-plot g[role='button']`).first()).toBeAttached();
        await wvw.settle();
      }

      // Where each tab ends: under the map, never past the pane; beside it, above the map's bottom.
      await tab(page, 'board').click();
      await frame(page);
      st = await state(page);
      if (stacked) {
        const lines = Object.values(ends);
        expect(st.pane.bottom === pane0 && !lines.some(b => !b || b > st.pane.bottom), `the tabs end at ${JSON.stringify(ends)}, the pane at ${st.pane.bottom} (was ${pane0})`).toBe(true);
      } else {
        expect(Object.values(ends).some(b => !b || b > st.plot.bottom + 1), `the tabs end at ${JSON.stringify(ends)}, past the map's bottom ${st.plot.bottom}`).toBe(false);
      }
    });

    if (!stacked) test('the week over: the tab counts none and the list holds no old line, and the new week brings its captures back', async ({ page, wvw }) => {
      const tier = await opened(page, wvw);
      const kept = await keptMatch(page, tier.id);
      const route = await answer(page, tier.url, kept);
      const CAP = ['Camp', 'Tower', 'Keep', 'Castle'];
      const WEEK = 7 * 24 * 3600000;
      // Captures inside the 30 min before the week's end, so the live week lists them.
      const end = Date.parse(kept.end_time);
      let k = 0;
      for (const o of kept.maps.flatMap(m => m.objectives)) if (CAP.includes(o.type) && OWNERS.includes(o.owner) && k < 5) o.last_flipped = new Date(end - 60000 - 1000 * k++).toISOString();
      await wvw.skew(31000);
      await page.evaluate(() => window.dispatchEvent(new Event('focus')));
      await tab(page, 'captures').click();
      await expect(tab(page, 'captures')).toHaveText(/^Captures \([1-9]\d*\)$/);
      await expect(page.locator(`${POP} .wvw-caps .wvw-cap`).first()).toBeVisible();
      // The week ends and the game has not published the next one: the old week's lines are gone.
      // By the clock alone, no focus pull: only the map's own 1 s tick can turn the tab.
      await wvw.skew(end - await wvw.now() + 60000);
      await expect(tab(page, 'captures')).toHaveText('Captures (0)');
      await expect(page.locator(`${POP} .wvw-caps .wvw-cap`)).toHaveCount(0);
      await expect(page.locator(`${POP} .wvw-caps .wvw-caps-none`)).toHaveText('No captures yet this week.');
      // The new week's first captures.
      const now = await wvw.now();
      const next = JSON.parse(JSON.stringify(kept));
      next.start_time = new Date(end).toISOString();
      next.end_time = new Date(end + WEEK).toISOString();
      let j = 0;
      for (const o of next.maps.flatMap(m => m.objectives)) { if (CAP.includes(o.type) && OWNERS.includes(o.owner) && j < 3) o.last_flipped = new Date(now - 30000 - 1000 * j++).toISOString(); else o.last_flipped = new Date(now - 9 * 3600000).toISOString(); }
      route.off();
      await answer(page, tier.url, next);
      await later(page, wvw, 31000);
      await expect(tab(page, 'captures')).toHaveText('Captures (3)');
      await expect(page.locator(`${POP} .wvw-caps .wvw-cap`)).toHaveCount(3);
    });

    test('a map tab change with an objective picked puts the pane back on the board and switches the Objective tab off', async ({ page, wvw }) => {
      await opened(page, wvw);
      await pressMarker(page, 3);
      await expect(activePane(page), 'the Objective tab after the marker').toHaveAttribute('data-pane', 'objective');
      await page.locator(`${POP} .wvw-tab:not(.is-active)`).first().click();
      await expect(activePane(page), 'the pane after a map tab change').toHaveAttribute('data-pane', 'board');
      await expect(tab(page, 'objective')).toBeDisabled();
      expect((await state(page)).shown, 'the box shown').toEqual(['wvw-board']);
    });

    test('the pane is given its height, and a stretched map does not resize it on the next refresh', async ({ page, wvw }) => {
      const tier = await opened(page, wvw);
      const paneH = () => page.evaluate(() => document.querySelector('.info-popover .wvw-side').style.getPropertyValue('--pane-h'));
      const h0 = await paneH();
      expect(h0, 'the pane height the page sets').toMatch(/^\d+px$/);
      await tab(page, 'captures').click();
      await frame(page);
      const st = await state(page);
      if (stacked) expect(st.pane.height, 'the stacked pane is as tall as it was given').toBe(parseInt(h0, 10));
      else expect(Math.abs(st.box.bottom - st.plot.bottom), `a long list ends at the map's bottom (${st.box.bottom} / ${st.plot.bottom})`).toBeLessThanOrEqual(6);
      // The drawing moves under the open pane, as a late image or font would move it: not measured again.
      await page.evaluate(() => { document.querySelector('.info-popover .wvw-plot-wrap').style.paddingTop = '90px'; });
      await answer(page, tier.url, await keptMatch(page, tier.id));
      await wvw.skew(31000);
      await page.evaluate(() => window.dispatchEvent(new Event('focus')));
      await wvw.settle();
      await frame(page);
      expect(await paneH(), 'the pane height after a refresh').toBe(h0);
    });

    test.describe('the window\'s height', () => {
      test.use({ clock: 'playwright' });
      // Beside the map, its drawing is capped by the window's height; stacked, a phone's address bar comes and goes.
      test(stacked ? 'the stacked pane keeps its height when the window\'s changes' : 'the pane follows the window\'s height at once, and the list ends where the map does', async ({ page, wvw }) => {
        const resize = height => (stacked ? phone(page, width, { height }) : page.setViewportSize({ width, height }));
        if (!stacked) await resize(900);
        await opened(page, wvw);
        await tab(page, 'captures').click();
        await frame(page);
        const read = () => page.evaluate(() => {
          const p = document.querySelector('.info-popover'), list = p.querySelector('.wvw-caps');
          const bottom = e => Math.round(e.getBoundingClientRect().bottom);
          return { pane: p.querySelector('.wvw-side').style.getPropertyValue('--pane-h'), list: bottom(list),
            map: bottom(p.querySelector('.wvw-plot')), scrolls: list.scrollHeight > list.clientHeight };
        });
        const ends = () => expect.poll(async () => { const at = await read(); return Math.abs(at.list - at.map); }, { message: 'the list ends at the map\'s bottom' }).toBeLessThanOrEqual(6);
        if (!stacked) await ends();
        const tall = await read();
        expect(tall.scrolls, `a list longer than the pane: ${JSON.stringify(tall)}`).toBe(true);
        // No timer of the page runs from here: only the resize itself can move the pane.
        await page.clock.pauseAt(await wvw.now() + 1000);
        if (stacked) {
          // A board taller than the smallest pane, as larger text makes it: a pane measured again would grow to it.
          await tab(page, 'board').click();
          await page.evaluate(() => { document.querySelector('.info-popover .wvw-board').style.minHeight = '200px'; });
        }
        await resize(600);
        await expect.poll(() => page.evaluate(() => innerHeight)).toBe(600);
        if (stacked) {
          await page.clock.runFor(2000);
          expect((await read()).pane, 'the stacked pane in a shorter window').toBe(tall.pane);
          return;
        }
        await ends();
        await resize(900);
        await expect.poll(async () => (await read()).pane, { message: 'the pane in the taller window again' }).toBe(tall.pane);
        // Resized with another tab up: the list comes back to the map's height.
        await tab(page, 'board').click();
        await resize(600);
        await expect.poll(() => page.evaluate(() => innerHeight)).toBe(600);
        await tab(page, 'captures').click();
        await ends();
      });
    });

    test('three objectives picked in turn, then fifteen switches: the board and the popover as they were', async ({ page, wvw }) => {
      await opened(page, wvw);
      let st = await state(page);
      const popH = st.pop.height, board0 = st.board;
      for (const n of [2, 6, 10]) {
        const moved = await pressMarker(page, n);
        expect(moved.length, `picking marker ${n} moved the popover or the map: ${moved.join(' ; ')}`).toBe(1);
      }
      await expect(activePane(page), 'the Objective tab after the markers').toHaveAttribute('data-pane', 'objective');
      // On a phone the map on top, its top the same in every tab, the tabs and pane under it.
      const seenBoard = new Set(), seenPop = new Set(), mapTops = new Set();
      for (let i = 0; i < 5; i++) {
        for (const key of ['objective', 'captures', 'board']) {
          await tab(page, key).click();
          await expect(activePane(page)).toHaveAttribute('data-pane', key);
          await frame(page);
          st = await state(page);
          seenPop.add(st.pop.height);
          if (key === 'board') seenBoard.add(st.board);
          if (stacked) {
            mapTops.add(st.plot.top);
            expect(st.tabsBar.top > st.plot.bottom && st.box && st.box.top > st.tabsBar.bottom,
              `on ${key} the map is not on top (map ${st.plot.top}-${st.plot.bottom}, tabs ${st.tabsBar.top}, pane ${st.box && st.box.top})`).toBeTruthy();
          }
        }
      }
      expect(seenBoard.size === 1 && Math.abs([...seenBoard][0] - board0) <= 2 && ![...seenPop].some(h => Math.abs(h - popH) > 4),
        `over 15 switches the board read ${[...seenBoard]} (was ${board0}), the popover ${[...seenPop]} (was ${popH})`).toBe(true);
      if (stacked) expect(mapTops.size, `the map moved with the tabs: tops ${[...mapTops]}`).toBe(1);
    });

    if (!stacked) {
      test('a refresh moves the board; a map tab change keeps it there', async ({ page, wvw }) => {
        const tier = await opened(page, wvw);
        const home = (await state(page)).map;
        const kept = await keptMatch(page, tier.id);
        const flip = kept.maps.flatMap(m => m.objectives).find(o => o.type === 'Camp' && OWNERS.includes(o.owner));
        expect(flip, 'a camp to hand over').toBeTruthy();
        const boardText = () => page.locator(`${POP} .wvw-board`).textContent();
        const was = await boardText();
        for (const m of kept.maps) for (const o of m.objectives) if (o.id === flip.id) o.owner = OWNERS[(OWNERS.indexOf(o.owner) + 1) % 3];
        kept.scores.red += 1;
        await answer(page, tier.url, kept);
        await wvw.skew(31000);
        await page.evaluate(() => window.dispatchEvent(new Event('focus')));
        await expect.poll(boardText, { message: 'the board repainted by the refresh' }).not.toBe(was);
        await wvw.settle();
        const now = await boardText();
        const other = kept.maps.map(m => m.type).find(type => type !== home);
        await page.locator(`${POP} .wvw-tab[data-type="${other}"]`).click();
        await expect(page.locator(`${POP} .wvw-tab.is-active`)).toHaveAttribute('data-type', other);
        await expect(page.locator(`${POP} .wvw-plot g[role='button']`).first()).toBeAttached();
        await wvw.settle();
        expect(await boardText(), `a map tab change put the board back, the refresh had "${now.slice(0, 80)}"`).toBe(now);
      });
    }
  });
}

// Each Captures row names its objective's type, with the icon at 20 px in today's row height; a row
// whose name is cut gives up the chip's words, then the chip, then the type word, in that order and
// only while the name is still cut. The list is narrowed in place to drive every step on real layout.
for (const width of [1280, 390, 320]) {
  test.describe(`captures rows, ${width} px`, () => {
    const TYPES = ['Camp', 'Tower', 'Keep', 'Castle'];
    // Every row at once: what it says, what shows, and whether its name is cut (its content against its box).
    const readRows = page => page.locator(`${POP} .wvw-caps .wvw-cap`).evaluateAll(els => els.map(e => {
      const shown = x => !!x && getComputedStyle(x).display !== 'none';
      const name = e.querySelector('.wvw-cap-name'), type = e.querySelector('.wvw-cap-type'), chip = e.querySelector('.wvw-cap-map'), img = e.querySelector('img');
      const r = document.createRange();
      r.selectNodeContents(name);
      return {
        label: e.getAttribute('aria-label'), title: e.title, height: e.getBoundingClientRect().height,
        icon: img ? [img.getBoundingClientRect().width, img.getBoundingClientRect().height] : null,
        word: shown(type) ? type.textContent : null, chip: shown(chip) ? chip.textContent : null,
        short: e.classList.contains('cap-short'), cut: name.scrollWidth > name.clientWidth || r.getBoundingClientRect().width > name.getBoundingClientRect().width + 0.01,
      };
    }));
    const stage = r => (r.word === null ? 3 : r.chip === null ? 2 : r.short ? 1 : 0);
    const narrow = async (page, w) => {
      await page.locator(`${POP} .wvw-caps`).evaluate((el, v) => { el.style.width = v; }, w);
      await frame(page);
      await frame(page);
    };

    test('every row says its type, in the row height of today, and a cut name gives way step by step', async ({ page, wvw }) => {
      await load(page, wvw);
      if (width < 600) await phone(page, width);
      await frame(page);
      const tier = await firstTier(page);
      await openMap(page, wvw, tier.button);
      await expect(page.locator(`${POP} .wvw-subtab`).first()).toBeAttached();
      await wvw.settle();
      const kept = await keptMatch(page, tier.id);
      const pool = kept.maps.flatMap(m => m.objectives).filter(o => TYPES.includes(o.type) && OWNERS.includes(o.owner));
      expect(pool.length, 'the recording has more capturable objectives than the list shows').toBeGreaterThan(40);
      expect(pool.length, 'two rounds of 40 draw them all').toBeLessThanOrEqual(80);
      await answer(page, tier.url, kept);
      let base = null;
      // The list shows 40: two rounds, so every objective of the match, the longest name among them, is drawn (the pool is at most 80, asserted above).
      const show = async part => {
        await wvw.skew(31000);
        base ??= await page.evaluate(() => Date.now()) - 60000;
        for (const o of kept.maps.flatMap(m => m.objectives)) o.last_flipped = new Date(base - 5 * 3600000).toISOString();
        part.forEach((o, i) => { o.last_flipped = new Date(base - i * 30000).toISOString(); });
        await page.evaluate(() => window.dispatchEvent(new Event('focus')));
        await expect(tab(page, 'captures')).toHaveText(`Captures (${part.length})`);
        await tab(page, 'captures').click();
        await expect(page.locator(`${POP} .wvw-caps .wvw-cap`)).toHaveCount(Math.min(part.length, 40));
        await frame(page);
      };
      const stages = new Set();
      let worst = '';
      for (const part of [pool.slice(0, 40), pool.slice(-40)]) {
        await show(part);
        await narrow(page, '');
        const rows = await readRows(page);
        const first = page.locator(`${POP} .wvw-caps .wvw-cap`).first();
        for (const r of rows) {
          const kind = TYPES.find(t => r.label.split(' (')[0].endsWith(t));
          expect(kind, `the label names a type: ${r.label}`).toBeTruthy();
          const words = r.label.split(' (')[0].split(/,? /);
          expect(words.at(-1) === words.at(-2), `the type is not said twice: ${r.label}`).toBe(false);
          expect(r.title, 'the title says what the label does').toBe(r.label);
          if (r.word !== null) expect(r.word, `the word shown is the label's type: ${r.label}`).toBe(kind);
          expect(r.height, `the row keeps today's height: ${r.label}`).toBeLessThan(19.5);
          expect(r.height).toBeGreaterThan(18);
          expect(r.icon, `the icon is 20 px: ${r.label}`).toEqual([20, 20]);
          if (r.cut) expect([r.word, r.chip], `a cut name has given up everything: ${r.label}`).toEqual([null, null]);
          if (width === 1280) expect(stage(r), `nothing gives way at 1280: ${r.label}`).toBe(0);
          if (r.label.length > worst.length) worst = r.label;
        }
        if (width === 1280) {
          await expect(first.getByText(TYPES.find(t => rows[0].label.split(' (')[0].endsWith(t)), { exact: true })).toBeVisible();
          await expect(page.getByRole('button', { name: rows[0].label })).toBeVisible();
        }
        // The list narrowed in place, widest first.
        const before = rows.map(() => 0);
        const heights = rows.map(r => r.height);
        for (const w of [300, 260, 230, 200, 180, 160, 140, 120, 100]) {
          await narrow(page, `${w}px`);
          (await readRows(page)).forEach((r, i) => {
            const at = `${w} px, ${r.label}`;
            expect(r.height, `a step never changes the row's height at ${at}`).toBeCloseTo(heights[i], 2);
            expect(r.chip === null || r.word !== null || false, `the chip leaves before the word at ${at}`).toBe(true);
            expect(r.short ? true : r.chip === null || /^(Red |Blue |Green )?(BL|EBG)$/.test(r.chip), `the chip's words at ${at}`).toBe(true);
            if (r.chip !== null && r.chip !== 'EBG') expect(r.chip.length <= 3, `short chip says ${r.chip}`).toBe(r.short);
            if (r.cut) expect(stage(r), `a cut name has used every step at ${at}`).toBe(3);
            expect(stage(r), `a narrower list never gives back a step at ${at}`).toBeGreaterThanOrEqual(before[i]);
            before[i] = stage(r);
            stages.add(stage(r));
          });
        }
        await narrow(page, '');
      }
      expect([...stages].sort(), 'every step is reached by some row').toEqual([0, 1, 2, 3]);
      expect(worst.length, 'the longest name was among them').toBeGreaterThan(20);
    });
  });
}

test.describe('objective panel across a refresh', () => {
  async function pick(page, wvw) {
    await load(page, wvw);
    const tier = await firstTier(page);
    await openMap(page, wvw, tier.button);
    await page.locator(`${POP} .wvw-plot g[role='button']`).first().click();
    await expect(page.locator(`${POP} .wvw-detail-name`)).toBeVisible();
    await wvw.settle();
    return tier;
  }
  const select = (page, sel) => page.evaluate((s) => {
    const r = document.createRange();
    r.selectNodeContents(document.querySelector(s));
    getSelection().removeAllRanges();
    getSelection().addRange(r);
    return getSelection().toString();
  }, sel);
  const refresh = async (page, wvw, ms = 31000) => {
    await wvw.skew(ms);
    const pulled = page.waitForRequest(/\/v2\/wvw\/matches\?id=/);
    await page.evaluate(() => window.dispatchEvent(new Event('focus')));
    await pulled;
    await wvw.settle();
  };

  test('a refresh that changes nothing in the objective keeps the text the reader selected', async ({ page, wvw }) => {
    await pick(page, wvw);
    const picked = await select(page, `${POP} .wvw-detail-name`);
    expect(picked.length).toBeGreaterThan(0);
    await refresh(page, wvw);
    expect(await page.evaluate(() => getSelection().toString())).toBe(picked);
  });

  test('the "For" age keeps counting in place while the rest of the panel stays', async ({ page, wvw }) => {
    await pick(page, wvw);
    const age = () => page.locator(`${POP} .wvw-detail .wvw-ago`).textContent();
    const was = await age();
    const picked = await select(page, `${POP} .wvw-detail-name`);
    await refresh(page, wvw, 150000);
    expect(await age()).not.toBe(was);
    expect(await page.evaluate(() => getSelection().toString())).toBe(picked);
  });

  test('the same objective picked again after a tab change is drawn again', async ({ page, wvw }) => {
    const tier = await pick(page, wvw);
    const home = await page.locator(`${POP} .wvw-tab.is-active`).getAttribute('data-type');
    const other = (await keptMatch(page, tier.id)).maps.map(m => m.type).find(type => type !== home);
    await page.locator(`${POP} .wvw-tab[data-type="${other}"]`).click();
    await expect(page.locator(`${POP} .wvw-tab.is-active`)).toHaveAttribute('data-type', other);
    await page.locator(`${POP} .wvw-tab[data-type="${home}"]`).click();
    await expect(page.locator(`${POP} .wvw-tab.is-active`)).toHaveAttribute('data-type', home);
    await expect(page.locator(`${POP} .wvw-detail-name`)).toHaveCount(0);
    await page.locator(`${POP} .wvw-plot g[role='button']`).first().click();
    await expect(page.locator(`${POP} .wvw-detail-name`)).toBeVisible();
  });

  test('a tactic the catalogue lacks is named once its lookup lands', async ({ page, wvw }) => {
    const tier = await pick(page, wvw);
    const id = await page.locator(`${POP} .wvw-detail`).getAttribute('data-showing');
    await page.route('**/v2/guild/upgrades?ids=999001', route => route.fulfill({
      status: 200, headers: { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*' },
      body: JSON.stringify([{ id: 999001, name: 'Probe Tactic', description: '', icon: '', costs: [{ name: 'Probe Tactic' }] }]),
    }));
    const kept = await keptMatch(page, tier.id);
    for (const m of kept.maps) for (const o of m.objectives) if (String(o.id) === id) o.guild_upgrades = [999001];
    await answer(page, tier.url, kept);
    await refresh(page, wvw);
    await expect(page.locator(`${POP} .wvw-detail .wvw-upgrades li`)).toHaveText('Probe Tactic');
  });

  test('a refresh that hands the objective to another team repaints the panel', async ({ page, wvw }) => {
    const tier = await pick(page, wvw);
    const id = await page.locator(`${POP} .wvw-detail`).getAttribute('data-showing');
    const team = () => page.locator(`${POP} .wvw-detail dl > div:has(dt:text-is("Team")) dd`).textContent();
    const was = await team();
    const kept = await keptMatch(page, tier.id);
    for (const m of kept.maps) for (const o of m.objectives) if (String(o.id) === id) o.owner = OWNERS[(OWNERS.indexOf(o.owner) + 1) % 3];
    await answer(page, tier.url, kept);
    await refresh(page, wvw);
    expect(await team()).not.toBe(was);
  });
});
