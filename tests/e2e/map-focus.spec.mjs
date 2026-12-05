// The board picks what the map lights: a
// team's row, a type's column (the Darken focus: the picked markers marked
// is-lit, the rest darkened), the label "<Colour> only ✕" in place of "Objectives
// held", the row picked and the team's segment of the bar glowing. Enter on the
// board picks too; Esc and the ✕ let go, the popover staying open. A 30 s repaint
// that moves an owner keeps the pick on every frame. Where the pick lands when the
// map in view holds none of it is tests/unit/page/map-focus.test.mjs, rule by rule;
// here, what the popover shows of it: several maps holding some, the view goes to
// one, says so, and the note's button goes to the rest; none anywhere, nothing
// darkens and the note says so. The row and the tap on empty ground at 1280 and 360 px.
import { test, expect } from './support/fixtures.mjs';
import { answer } from './support/faults.mjs';
import { frame, recordedJson, boardOpen as opened } from './support/steps.mjs';
import { keptMatch } from './support/page.mjs';

test.use({ viewport: { width: 1280, height: 800 }, locale: 'en-US' });
test.describe.configure({ timeout: 60 * 1000 });

const WORD = { red: 'Red', blue: 'Blue', green: 'Green' };
const POP = '.info-popover';
const ROW = `${POP} .wvw-board-row[data-focus-color]`;

// Everything the focus shows, read at once.
// Each objective as [id, map id, type], from the recorded bodies of the game's matches
// (each objective once: every match holds the same ones).
const objectiveRows = () => [...new Map(recordedJson('https://api.guildwars2.com/v2/wvw/matches?ids=all')
  .flatMap(m => m.maps.flatMap(map => map.objectives.map(o => [o.id, [o.id, map.id, o.type]])))).values()];

const state = async page => page.evaluate(types => {
  const pop = document.querySelector('.info-popover');
  const own = g => ([...g.classList].find(c => c.startsWith('own-')) || '').slice(4);
  const wrap = pop.querySelector('.wvw-plot-wrap');
  const head = pop.querySelector('.wvw-board-head');
  return {
    focused: pop.querySelector('.wvw-plot').classList.contains('is-focused'),
    veil: !!pop.querySelector('.wvw-focus-veil'),
    marks: [...pop.querySelectorAll('.wvw-marker')].map(g => ({ id: g.dataset.obj, own: own(g),
      type: types[g.dataset.obj] || '', lit: g.classList.contains('is-lit') })),
    label: head.querySelector('.wvw-board-team').textContent,
    rows: [...pop.querySelectorAll('.wvw-board-row.is-picked')].map(r => r.dataset.focusColor || 'head'),
    pressed: [...pop.querySelectorAll('.wvw-board [aria-pressed="true"]')].map(e => (e.closest('[data-focus-color]')?.dataset.focusColor || '') + '/' + (e.dataset.focusType || '')),
    cols: [...head.querySelectorAll('.is-picked')].map(e => e.dataset.focusType),
    team: wrap.dataset.focusTeam || '',
    bar: Object.fromEntries([...wrap.querySelectorAll('.wvw-scorebar-seg')].map(s => [own(s), getComputedStyle(s).filter])) };
}, Object.fromEntries(objectiveRows().map(([id, , type]) => [id, type])));

// Lit exactly where want(marker) holds, the rest not, and at least one lit.
function litCheck(st, want, what) {
  const wrong = st.marks.filter(m => m.lit !== want(m));
  expect(wrong.length ? `${wrong.length} marker(s) lit wrong, e.g. ${JSON.stringify(wrong[0])}` : st.marks.some(m => m.lit) ? 'ok' : 'nothing lit', `${what}: lit`).toBe('ok');
  expect(st.focused && st.veil, `${what}: the map is not darkened (is-focused ${st.focused}, veil ${st.veil})`).toBe(true);
}

async function cleared(page, what) {
  const st = await state(page);
  expect(st.marks.some(m => m.lit) || st.focused || st.veil || st.rows.length || st.cols.length || st.team || !/^(Objectives held|Held)$/.test(st.label),
    `${what} left ${JSON.stringify({ lit: st.marks.filter(m => m.lit).length, focused: st.focused, rows: st.rows, cols: st.cols, team: st.team, label: st.label })}`).toBeFalsy();
  expect(await page.locator(POP).count(), `${what} closed the popover`).toBe(1);
}

const colorOf = page => page.locator(ROW).first().getAttribute('data-focus-color');

for (const width of [1280, 360]) {
  test.describe(`map focus, ${width} px`, () => {
    test("a team's row lights its objectives, the label, the row and the bar", async ({ page, wvw }) => {
      await opened(page, wvw, width);
      const color = await colorOf(page);
      await page.locator(ROW).first().locator('.wvw-board-team').click();
      await expect(page.locator(`${POP} .wvw-plot`)).toHaveClass(/is-focused/);
      // The bar eases over .2 s; a side scoring nothing on this map has no segment.
      const eased = st => Object.entries(st.bar).every(([c, f]) => (c === color ? /brightness\(1\.35\)/ : /brightness\(0\.5\)/).test(f));
      await expect.poll(async () => eased(await state(page)), { message: `the ${color} segment of the bar lit, the others dimmed` }).toBe(true);
      const st = await state(page);
      litCheck(st, m => m.own === color, `${WORD[color]} picked`);
      expect(st.label, 'the label').toBe(`${WORD[color]} only✕`);
      expect([st.rows, st.pressed], 'picked rows and pressed').toEqual([[color], [`${color}/`]]);
      expect(st.team, "the map's bar follows").toBe(color);
      for (const [c, f] of Object.entries(st.bar)) {
        expect(f, `the bar's ${c} segment`).toMatch(c === color ? /brightness\(1\.35\)/ : /brightness\(0\.5\)/);
      }
      expect(color in st.bar, `the bar has no ${color} segment to light`).toBe(true);
    });

    test('a tap on empty ground in the popover lets go of the pick', async ({ page, wvw }) => {
      await opened(page, wvw, width);
      await page.locator(`${POP} .wvw-board-head [data-focus-type="Tower"]`).click();
      await expect(page.locator(`${POP} .wvw-plot`)).toHaveClass(/is-focused/);
      await page.locator(POP).click({ position: { x: 3, y: 3 } });
      await expect(page.locator(`${POP} .wvw-plot`)).not.toHaveClass(/is-focused/);
      await cleared(page, 'a tap on empty ground');
    });

    // The rest at 1280 only: the same handlers at any width.
    if (width !== 1280) return;

    test("a type's column lights the towers, whoever holds them; Esc lets go, the popover open", async ({ page, wvw }) => {
      await opened(page, wvw, width);
      const col = page.locator(`${POP} .wvw-board-head [data-focus-type="Tower"]`);
      await col.click();
      await expect(col).toHaveClass(/is-picked/);
      const st = await state(page);
      litCheck(st, m => m.type === 'Tower', 'Tower picked');
      expect([st.label, st.rows, st.team], 'on Tower the label, rows and bar').toEqual(['Towers only✕', [], '']);
      await page.keyboard.press('Escape');
      await expect(page.locator(`${POP} .wvw-plot`)).not.toHaveClass(/is-focused/);
      await cleared(page, 'Esc');
    });

    test("Enter on a team's name picks it; the ✕ lets go", async ({ page, wvw }) => {
      await opened(page, wvw, width);
      const row = page.locator(ROW).first();
      await row.locator('.wvw-board-team').focus();
      await page.keyboard.press('Enter');
      await expect(row).toHaveClass(/is-picked/);
      await page.locator(`${POP} .wvw-focus-pill`).click();
      await expect(page.locator(`${POP} .wvw-focus-pill`)).toHaveCount(0);
      await cleared(page, 'the ✕');
    });

    test("a cell picks its team and type; another cell of the same team moves the pick, the same one lets go", async ({ page, wvw }) => {
      await opened(page, wvw, width);
      const color = await colorOf(page);
      const cell = t => page.locator(`${POP} .wvw-board-row[data-focus-color="${color}"] [data-focus-type="${t}"]`);
      await cell('Camp').click();
      expect((await state(page)).pressed, 'the camp cell picked').toEqual([`${color}/Camp`]);
      await cell('Tower').click();
      const st = await state(page);
      expect(st.pressed, 'the tower cell of the same team took the pick').toEqual([`${color}/Tower`]);
      litCheck(st, m => m.own === color && m.type === 'Tower', `${WORD[color]} towers picked`);
      await cell('Tower').click();
      await cleared(page, 'the same cell again');
    });

    test('a click inside the open objective panel keeps the pick; empty ground still lets go', async ({ page, wvw }) => {
      await opened(page, wvw, width);
      await page.locator(`${POP} .wvw-board-head [data-focus-type="Tower"]`).click();
      await page.locator(`${POP} .wvw-plot .wvw-marker`).first().dispatchEvent('click');
      const detail = page.locator(`${POP} .wvw-detail`);
      await expect(detail.locator('.wvw-detail-name')).toBeVisible();
      await expect(page.locator(`${POP} .wvw-plot`)).toHaveClass(/is-focused/);
      await detail.locator('.wvw-detail-name').click();
      await expect(page.locator(`${POP} .wvw-plot`), 'the panel click kept the pick').toHaveClass(/is-focused/);
      await page.locator(POP).click({ position: { x: 3, y: 3 } });
      await expect(page.locator(`${POP} .wvw-plot`)).not.toHaveClass(/is-focused/);
      await cleared(page, 'a tap on empty ground');
    });

    test("a repaint that hands one of the team's objectives to the next side keeps the pick on every frame", async ({ page, wvw }) => {
      const tier = await opened(page, wvw, width);
      const color = await colorOf(page);
      const row = page.locator(ROW).first();
      await row.locator('.wvw-board-team').click();
      await expect(row).toHaveClass(/is-picked/);
      const drawn = (await state(page)).marks.filter(m => m.lit && ['Camp', 'Tower', 'Keep'].includes(m.type)).map(m => m.id);
      const kept = await keptMatch(page, tier.id);
      const flip = kept.maps.flatMap(m => m.objectives).filter(o => drawn.includes(o.id) && /^\d+-\d+$/.test(o.id))
        .sort((a, b) => !!a.claimed_by - !!b.claimed_by)[0];
      expect(flip, `a camp, tower or keep of ${color} to hand over`).toBeTruthy();
      const next = { red: 'Blue', blue: 'Green', green: 'Red' }[color];
      for (const m of kept.maps) for (const o of m.objectives) if (o.id === flip.id) o.owner = next;
      kept.scores.red += 1;
      await answer(page, tier.url, kept);
      await page.evaluate(() => {
        window.__focusFrames = []; window.__focusWatch = true;
        (function look() {
          if (!window.__focusWatch) return;
          const p = document.querySelector('.info-popover');
          __focusFrames.push(!!p && p.querySelector('.wvw-plot').classList.contains('is-focused')
            && !!p.querySelector('.wvw-focus-pill') && !!p.querySelector('.wvw-board-row.is-picked'));
          requestAnimationFrame(look);
        })();
      });
      await wvw.skew(31000);
      await page.evaluate(() => window.dispatchEvent(new Event('focus')));
      await expect(page.locator(`${POP} .wvw-marker.own-${next.toLowerCase()}[data-obj="${flip.id}"]`), 'the handed-over objective repainted').toBeAttached();
      await frame(page);
      const frames = await page.evaluate(() => { window.__focusWatch = false; return window.__focusFrames; });
      expect(frames.length && frames.every(Boolean), `the pick was missing on ${frames.filter(f => !f).length} of ${frames.length} frames around the repaint`).toBeTruthy();
      const st = await state(page);
      litCheck(st, m => m.own === color, `${WORD[color]} picked, after the repaint`);
      expect(st.marks.find(m => m.id === flip.id)?.lit, `${flip.id}, handed to ${next}, is still lit`).toBe(false);
      expect([st.rows, st.team, st.label], 'after the repaint rows, bar, label').toEqual([[color], color, `${WORD[color]} only✕`]);
    });

    // ---- Where the pick lands (the rules: tests/unit/page/map-focus.test.mjs) ----------------------------------
    const SEL = {
      row: c => `${POP} .wvw-board-row[data-focus-color="${c}"] .wvw-board-team`,
      cell: (c, t) => `${POP} .wvw-board-row[data-focus-color="${c}"] [data-focus-type="${t}"]`,
      col: t => `${POP} .wvw-board-head [data-focus-type="${t}"]` };
    const PLURAL = { Camp: 'camps', Tower: 'towers', Keep: 'keeps', Castle: 'castles' };
    const specs = [];
    for (const c of ['red', 'blue', 'green']) specs.push({ color: c, type: null, sel: SEL.row(c), words: `${WORD[c]} only` });
    for (const t of ['Camp', 'Tower', 'Keep', 'Castle']) specs.push({ color: null, type: t, sel: SEL.col(t), words: `${PLURAL[t][0].toUpperCase()}${PLURAL[t].slice(1)} only` });
    for (const c of ['red', 'blue', 'green']) for (const t of ['Camp', 'Tower', 'Keep', 'Castle']) specs.push({ color: c, type: t, sel: SEL.cell(c, t), words: `${WORD[c]} ${PLURAL[t]}` });

    // The map's tabs, the objectives' catalogue and a way to count the way the page does.
    async function world(page, tier) {
      const cat = objectiveRows();
      const tabs = page.locator(`${POP} .wvw-tab`);
      const order = await tabs.evaluateAll(bs => bs.map(b => b.dataset.type));
      const short = {};
      for (const [i, t] of order.entries()) short[t] = await tabs.nth(i).textContent();
      const tally = (body, spec) => Object.fromEntries(order.map(type => {
        const m = body.maps.find(x => x.type === type);
        const held = new Map((m.objectives || []).map(o => [o.id, o.owner]));
        return [type, cat.filter(([id, map, t]) => map === m.id && t !== 'Spawn'
          && (!spec.color || String(held.get(id) || 'neutral').toLowerCase() === spec.color) && (!spec.type || t === spec.type)).length];
      }));
      return { order, short, tally, body: await keptMatch(page, tier.id) };
    }
    const tab = page => page.locator(`${POP} .wvw-tab.is-active`);
    const lit = page => page.locator(`${POP} .wvw-marker.is-lit`);
    const veil = page => page.locator(`${POP} .wvw-focus-veil`);
    const pill = page => page.locator(`${POP} .wvw-focus-pill`);
    const noteOf = page => page.locator(`${POP} .wvw-focus-note`);
    const said = page => page.locator(`${POP} > .sr-only[role="status"]`);
    const drawn = page => expect(page.locator(`${POP} .wvw-marker`).first()).toBeAttached();
    // Start on `start`, then pick `spec`; a map not drawn yet shows "Loading", so the pick waits for its markers.
    const pick = async (page, wvw, start, spec) => {
      if (await tab(page).getAttribute('data-type') !== start) await page.locator(`${POP} .wvw-tab[data-type="${start}"]`).click();
      await expect(tab(page)).toHaveAttribute('data-type', start);
      await drawn(page);
      await wvw.settle();
      await page.locator(spec.sel).click();
      await expect(pill(page)).toBeAttached();
      await drawn(page);
    };
    const label = (spec, start, to) => `${spec.color || 'any'}/${spec.type || 'any'} from ${start}${to ? ' to ' + to : ''}`;

    test("several maps hold the pick and the one in view none: the view goes to one, says so, and the note's button goes to the rest", async ({ page, wvw }) => {
      const w = await world(page, await opened(page, wvw, width));
      let c = null;
      for (const start of w.order) for (const spec of specs) {
        const n = w.tally(w.body, spec);
        if (!c && !n[start] && w.order.filter(t => n[t] > 0).length > 1) c = { start, spec, n };
      }
      expect(c, 'the recorded body has no pick that several maps hold and one does not').toBeTruthy();
      const have = w.order.filter(t => c.n[t] > 0);
      const to = have.reduce((b, t) => (c.n[t] > c.n[b] ? t : b), have[0]);
      const rest = have.filter(t => t !== to);
      await pick(page, wvw, c.start, c.spec);
      const what = `${label(c.spec, c.start, to)} ${JSON.stringify(c.n)}`;
      await expect(tab(page), what).toHaveAttribute('data-type', to);
      await expect(lit(page).first(), `${what}: some lit`).toBeAttached();
      await expect(veil(page), `${what}: darkened`).toBeAttached();
      await expect(noteOf(page), what).toHaveText('also ' + rest.map(t => `${c.n[t]} on ${w.short[t]}`).join(', '));
      await expect(said(page), 'the switch said in the status line').toHaveText(new RegExp(`^${c.spec.words}: showing \\S`));
      await noteOf(page).getByRole('button').first().click();
      await expect(tab(page), `the note's button going to ${rest[0]}`).toHaveAttribute('data-type', rest[0]);
      await drawn(page);
      await expect(lit(page).first(), 'some lit there').toBeAttached();
      await expect(pill(page), 'the pick kept').toBeAttached();
    });

    test('no map holds the pick: nothing darkens and the note says so', async ({ page, wvw }) => {
      const w = await world(page, await opened(page, wvw, width));
      // A colour's castles, where the one castle is another side's or no one's.
      const spec = specs.find(sp => sp.color && sp.type === 'Castle' && Object.values(w.tally(w.body, sp)).every(x => !x));
      expect(spec, 'the recorded body has a side holding no castle').toBeTruthy();
      const start = w.order[w.order.length - 1];
      await pick(page, wvw, start, spec);
      const what = label(spec, start);
      await expect(noteOf(page), what).toHaveText('None on any map right now');
      await expect(said(page), what).toHaveText(`${spec.words}: none on any map right now`);
      await expect(tab(page), `${what}: the view stays`).toHaveAttribute('data-type', start);
      await expect(veil(page), `${what}: nothing darkened`).toHaveCount(0);
      await expect(lit(page), `${what}: nothing lit`).toHaveCount(0);
      await expect(page.locator(`${POP} .wvw-plot`), `${what}: the map is darkened`).not.toHaveClass(/is-focused/);
    });
  });
}
