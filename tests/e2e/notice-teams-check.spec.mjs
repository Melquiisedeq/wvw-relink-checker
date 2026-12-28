// The teams notice (js/relink.js) on the page: up with its text and the spoken shield, and down; the Check across it,
// which reads the new guild table, not the kept one; its arrival on the one-minute tick, from the sheet when
// /api/relink is down; and the mark on a hidden tab's title and icon. When the page asks and what each answer decides
// (the TTL, the waits after a failure, a hidden tab's ten minutes, another window's count) is
// tests/unit/page/relink.test.mjs.
import { test, expect } from './support/fixtures.mjs';
import { answer, fail, stall } from './support/faults.mjs';
import { hidden, visible } from './support/scenarios.mjs';
import { check, jump, quiet, recordedJson, relinkWorld } from './support/steps.mjs';
import { teamName } from './support/page.mjs';

test.use({ viewport: { width: 1280, height: 800 } });
const GAME = 'https://api.guildwars2.com/v2/';

const DAY = 24 * 3600 * 1000, MIN = 60 * 1000, HOUR = 60 * MIN;

test.describe('the notice on screen', () => {
  test.use({ clock: 'playwright', timezoneId: 'UTC', locale: 'en-US' });
  const banner = page => page.locator('#relinkBanner');
  const notice = page => page.locator('#teamsNotice');
  async function open(page, wvw, state) {
    const made = await relinkWorld(page, wvw, state);
    await page.goto(wvw.url);
    await expect(banner(page)).toBeVisible();
    await wvw.settle();
    return made;
  }
  // The rebuilding state the notice lives in: the lockout shut, NA's teams ahead.
  const rebuilding = { lockout: -1 * HOUR, assign: { na: 2 * DAY, eu: 2 * DAY - 8 * HOUR } };

  test('the teams notice goes up once the sheet says the new table is out', async ({ page, wvw }) => {
    const { windowId } = await open(page, wvw, { ...rebuilding, published: 7 });
    await expect(notice(page)).toBeVisible();
    await expect(notice(page)).toHaveAttribute('data-window', String(windowId));
    await expect(notice(page)).toContainText('The new teams are out.');
    await expect(notice(page).locator('.teams-notice-spoken')).toHaveText('guild list shield');
  });

  test('dismissing the teams notice keeps it dismissed over a reload', async ({ page, wvw }) => {
    await open(page, wvw, { ...rebuilding, published: 7 });
    await expect(notice(page)).toBeVisible();
    await notice(page).getByRole('button', { name: 'Dismiss this notice' }).click();
    await expect(notice(page)).toBeHidden();
    await page.reload();
    await expect(banner(page)).toHaveClass(/is-rebuild/);
    await wvw.settle();
    await expect(notice(page)).toBeHidden();
  });

  test('the teams notice goes down with the Relink bar when NA lands', async ({ page, wvw }) => {
    // Past each whole minute, so the clock running on while the test works does not tip NA's landing.
    await open(page, wvw, { lockout: -1 * HOUR, assign: { na: 5 * MIN + 45000, eu: -3 * HOUR }, published: 3 });
    await expect(notice(page)).toBeVisible();
    await page.clock.fastForward(6 * MIN);
    await expect(banner(page)).not.toHaveClass(/is-rebuild/);
    await expect(notice(page)).toBeHidden();
  });
});

// The page opened in the rebuild window, /api/relink counted and answered with `cell.published`.
async function relinkWindow(page, wvw) {
  const at = ms => new Date(wvw.opensAt + ms).toISOString().replace('.000Z', 'Z');
  const list = recordedJson(GAME + 'wvw/matches?ids=all').map(m => ({
    ...m, start_time: at(-2 * DAY), end_time: at(5 * DAY) }));
  await answer(page, GAME + 'wvw/matches?ids=all', list);
  const lockout = at(-3600000);
  await answer(page, GAME + 'wvw/timers/lockout', { na: lockout, eu: lockout });
  await answer(page, GAME + 'wvw/timers/teamAssignment', { na: at(2 * DAY), eu: at(2 * DAY - 8 * 3600000) });
  const cell = { windowId: Math.floor((wvw.opensAt + 2 * DAY) / 1000), published: 0 };
  const served = await answer(page, '**/api/relink', () => ({ window: cell.windowId, published: cell.published }), { contentType: 'application/json' });
  Object.defineProperty(cell, 'reads', { get: () => served.reads });
  await page.goto(wvw.url);
  await expect(page.locator('#relinkBanner')).toHaveClass(/is-rebuild/);
  await wvw.settle();
  await expect(page.locator('#teamsNotice')).toBeHidden();
  return cell;
}
test.describe('the Check across the teams notice', () => {
  test.use({ clock: 'playwright', timezoneId: 'UTC', locale: 'en-US' });

  test('the Check after the teams notice reads the new guild table', async ({ page, wvw }) => {
    expect(wvw.guilds.length).toBeGreaterThanOrEqual(2);
    const tables = {};
    for (const r of ['na', 'eu']) tables[r] = { url: GAME + 'wvw/guilds/' + r, body: recordedJson(GAME + 'wvw/guilds/' + r) };
    const where = wvw.guilds.slice(0, 2).map(name => {
      const gid = recordedJson(`${GAME}guild/search?name=${encodeURIComponent(name)}`)[0];
      const r = ['na', 'eu'].find(x => gid && Object.hasOwn(tables[x].body, gid));
      expect(r, `${name} in a recorded guild table`).toBeTruthy();
      return { gid, r };
    });
    const next = tables[where[1].r].body[where[1].gid];
    const cell = await relinkWindow(page, wvw);
    const teamOf = () => page.locator('#searchAnswer .search-team').textContent();

    await check(page, wvw, wvw.guilds[0]);
    const wasName = await teamOf();
    await check(page, wvw, wvw.guilds[1]);
    const nextName = await teamOf();
    expect(nextName, 'the second guild\'s row').toBeTruthy();
    expect(wasName, 'the two guilds\' teams share a name').not.toBe(nextName);

    // The table is rewritten, then the notice goes up on the tick that reads the changed cell.
    const moved = structuredClone(tables[where[0].r].body);
    moved[where[0].gid] = next;
    await answer(page, tables[where[0].r].url, moved);
    cell.published = 5;
    for (let m = 0; m < 4 && !(await page.locator('#teamsNotice').isVisible()); m++) {
      await page.clock.fastForward(MIN);
      await wvw.settle();
    }
    await expect(page.locator('#teamsNotice')).toHaveAttribute('data-window', String(cell.windowId));
    await check(page, wvw, wvw.guilds[0]);
    expect(await teamOf(), `after the notice, wanted the new team (the kept table has "${wasName}")`).toBe(nextName);
  });

  // The first recorded guild's card on screen; `move` rewrites the game's table so that it is on another team of its
  // region, in another tier.
  async function searched(page, wvw) {
    const gid = recordedJson(`${GAME}guild/search?name=${encodeURIComponent(wvw.guilds[0])}`)[0];
    const r = ['na', 'eu'].find(x => Object.hasOwn(recordedJson(GAME + 'wvw/guilds/' + x), gid));
    const url = GAME + 'wvw/guilds/' + r, table = recordedJson(url);
    const top = recordedJson(GAME + 'wvw/matches?ids=all').find(m => m.id === (r === 'na' ? '1-1' : '2-1'));
    const nextId = String(top.all_worlds.red.find(n => n >= 10000));
    expect(nextId, 'the guild is not on it yet').not.toBe(String(table[gid]));
    const cell = await relinkWindow(page, wvw);
    const team = page.locator('#searchAnswer .search-team');
    await check(page, wvw, wvw.guilds[0]);
    const wasName = await team.textContent();
    const nextName = await teamName(page, nextId);
    expect(wasName, "the two teams share a name").not.toBe(nextName);
    const asked = [];
    page.on('request', r => { if (/\/v2\/(wvw\/(guilds|matches\?world)|guild\/)/.test(r.url())) asked.push(r.url()); });
    const move = async () => {
      await answer(page, url, { ...table, [gid]: typeof table[gid] === 'string' ? nextId : Number(nextId) });
    };
    // The clock stops moving on the minute the notice goes up: no later tick of the board can be what changed the card.
    const raise = async () => {
      cell.published = 5;
      for (let m = 0; m < 4 && !(await page.locator('#teamsNotice').isVisible()); m++) {
        await page.clock.fastForward(MIN);
        await wvw.settle();
      }
      await expect(page.locator('#teamsNotice')).toHaveAttribute('data-window', String(cell.windowId));
    };
    return { cell, team, nextName, asked, move, raise };
  }

  test('the card on screen changes to the new team when the teams notice goes up, where it is', async ({ page, wvw }) => {
    const { cell, team, nextName, asked, move, raise } = await searched(page, wvw);
    await jump(page, wvw, 3 * MIN, { times: 3 });
    expect(asked, 'a card that is not out of date asks the game nothing').toEqual([]);
    await move();
    await page.getByRole('combobox', { name: 'Guild name, exactly as in game' }).fill('typed since');
    await page.locator('#searchAnswer .search-go').focus();
    await page.evaluate(() => scrollTo(0, document.documentElement.scrollHeight));
    const card = page.locator('#searchAnswer .search-card');
    await expect(card).not.toBeInViewport();
    // Every effect node added from here on: both effects clean themselves up, so a count taken afterwards says nothing.
    await page.evaluate(() => {
      window.__effects = [];
      new MutationObserver(l => l.forEach(r => r.addedNodes.forEach(n => {
        if (n.matches?.('.answer-fx-part, .btn-spark')) window.__effects.push(n.className);
      }))).observe(document.body, { childList: true, subtree: true });
    });
    await raise();
    await expect(team, 'no Check since').toHaveText(nextName);
    expect(await page.evaluate(() => window.__effects), 'no crest or sparks again').toEqual([]);
    await expect(card, 'the page stays where it was').not.toBeInViewport();
    await expect(page.locator('#searchAnswer .search-go'), 'the keyboard on the same control').toBeFocused();
    await expect(page.getByRole('combobox', { name: 'Guild name, exactly as in game' })).toHaveValue('typed since');
    // The same notice dismissed in another tab: this one raised it already.
    asked.length = 0;
    const other = await page.context().newPage();
    await other.goto(new URL('robots.txt', wvw.url).href);
    const heard = page.evaluate(() => new Promise(r => addEventListener('storage', () => r(), { once: true })));
    await page.evaluate(() => 0);
    await other.evaluate(id => localStorage.setItem('wvw-relink-checker:teams-notice', id), String(cell.windowId));
    await heard;
    await wvw.settle();
    expect(asked, 'nothing read again').toEqual([]);
  });

  test('a teams notice dismissed in another tab still renews the card here', async ({ page, wvw }) => {
    const { cell, team, nextName, move } = await searched(page, wvw);
    await move();
    const other = await page.context().newPage();
    await other.goto(new URL('robots.txt', wvw.url).href);
    await other.evaluate(id => localStorage.setItem('wvw-relink-checker:teams-notice', id), String(cell.windowId));
    await expect(team).toHaveText(nextName);
    await expect(page.locator('#teamsNotice'), 'never raised here').toBeHidden();
  });
});

test.describe('the notice on the one-minute tick', () => {
  test.use({ clock: 'playwright', timezoneId: 'UTC', locale: 'en-US' });

  const tab = page => page.evaluate(() => ({
    title: document.title,
    icons: [...document.querySelectorAll('link[rel="icon"]')].map(l => l.getAttribute('href')),
  }));
  const MARKED_ICONS = ['assets/favicon-dot.png'];
  const NOTICE_TITLE = '\u{1F514} New teams are out!';
  const FLIP = 2000;

  test('in the window the notice arrives within two minutes of the cell changing, with no reload', async ({ page, wvw }) => {
    const cell = await relinkWindow(page, wvw);
    const was = await tab(page);
    expect(cell.reads, 'asked once on opening').toBeGreaterThan(0);
    cell.published = 5;
    await jump(page, wvw, 2 * MIN, { times: 2 });
    await expect(page.locator('#teamsNotice'), 'two ticks: the new cell').toHaveAttribute('data-window', String(cell.windowId));
    expect(await tab(page), 'a notice seen going up leaves the tab alone').toEqual(was);
  });

  test('a sheet read that never answers ends at the deadline, and the next ask raises the notice', async ({ page, wvw }) => {
    const cell = await relinkWindow(page, wvw);
    await fail(page, wvw, /\/api\/relink$/);
    const sheet = await answer(page, /^https:\/\/docs\.google\.com\/spreadsheets\//, `"${cell.windowId}:5"`,
      { contentType: 'text/csv', noStore: false });
    const silent = await stall(page, /^https:\/\/docs\.google\.com\/spreadsheets\//);
    for (let m = 0; m < 8; m++) { await page.clock.fastForward(MIN); await quiet(); }
    expect(silent.reads, 'the sheet was asked and left without an answer').toBe(1);
    await expect(page.locator('#teamsNotice'), 'the notice from the read after the failed one')
      .toHaveAttribute('data-window', String(cell.windowId));
    expect(sheet.reads, 'the second read reached the sheet').toBe(1);
  });

  test('a tab shown again asks and draws at once, and flicking it does not multiply the reads', async ({ page, wvw }) => {
    const cell = await relinkWindow(page, wvw);
    await hidden(page, wvw, 0);
    await jump(page, wvw, 3 * MIN, { times: 3 });
    const before = cell.reads;
    await visible(page);
    await expect.poll(() => cell.reads, { message: 'one ask for the return' }).toBe(before + 1);
    await wvw.settle();
    for (let i = 0; i < 5; i++) { await hidden(page, wvw, 0); await visible(page); }
    await wvw.settle();
    expect(cell.reads, 'flicking the tab inside the TTL reads nothing more').toBe(before + 1);

    cell.published = 5;
    await hidden(page, wvw, 0);
    await jump(page, wvw, 2 * MIN, { times: 2 });
    await expect(page.locator('#teamsNotice')).toBeHidden();
    await visible(page);
    await expect(page.locator('#teamsNotice'), 'shown, no tick').toHaveAttribute('data-window', String(cell.windowId));
  });

  test('a tab shown again within the timers\' refresh shows the countdown of the new instant, with no tick', async ({ page, wvw }) => {
    const cell = await relinkWindow(page, wvw);
    const times = () => page.locator('#relinkBanner .time').allTextContents();
    const sleep = async ms => {
      await hidden(page, wvw, 0);
      await page.clock.setSystemTime(new Date(await page.evaluate(ms => Date.now() + ms, ms)));
      await wvw.settle();
    };
    // Half an hour before NA's assignment, shown once: the timers are read afresh.
    await sleep(cell.windowId * 1000 - 30.5 * MIN - await page.evaluate(() => Date.now()));
    await visible(page);
    await expect.poll(times).toContain('30m');
    await wvw.settle();
    const was = await times();
    // Four minutes more, inside the timers' and the standings' refresh: only the redraw on show can change them.
    await sleep(4 * MIN);
    expect(await times(), 'a hidden tab draws nothing by itself').toEqual(was);
    await visible(page);
    expect(await times(), 'shown: the countdown of the new instant, before any read answers').toContain('26m');
  });

  test('a notice that goes up in a hidden tab marks its title and icon until it is seen, and not again once seen', async ({ page, wvw }) => {
    const cell = await relinkWindow(page, wvw);
    expect((await tab(page)).icons, 'the tab icons of index.html').toEqual(['assets/favicon-192.png', 'favicon.ico']);
    const was = await raiseHidden(page, wvw, cell);
    expect(await tab(page), 'the notice went up hidden').toEqual({ title: NOTICE_TITLE, icons: MARKED_ICONS });

    await visible(page);
    expect(await tab(page), 'seen: the title and the icons back').toEqual(was);

    // Hidden again with the notice still up: it was seen, so nothing changes and nothing is asked.
    const reads = cell.reads;
    await hidden(page, wvw, 0);
    await jump(page, wvw, 12 * MIN);
    expect(await tab(page), 'the notice already seen').toEqual(was);
    expect(cell.reads, 'the notice up: no asks').toBe(reads);
  });

  // The notice goes up in a hidden tab the way it does for a visitor: the cell changes and the
  // next ask the tab is allowed (one in ten minutes since the last) reads it, here the first
  // tick ten minutes on. Returns the tab as it was.
  async function raiseHidden(page, wvw, cell) {
    const was = await tab(page);
    await hidden(page, wvw, 0);
    cell.published = 5;
    await jump(page, wvw, 10 * MIN);
    await expect(page.locator('#teamsNotice')).toHaveAttribute('data-window', String(cell.windowId));
    return was;
  }

  test('a marked tab is put back when the notice is dismissed', async ({ page, wvw }) => {
    const cell = await relinkWindow(page, wvw);
    const was = await raiseHidden(page, wvw, cell);
    expect(await tab(page), 'the notice went up hidden').toEqual({ title: NOTICE_TITLE, icons: MARKED_ICONS });
    await page.locator('.teams-notice-close').click();
    await expect(page.locator('#teamsNotice')).toBeHidden();
    expect(await tab(page), 'dismissed: the title and the icons back').toEqual(was);
    await clockStopped(page, was);
  });

  test('a marked tab is put back when the window ends', async ({ page, wvw }) => {
    const cell = await relinkWindow(page, wvw);
    const was = await raiseHidden(page, wvw, cell);
    expect(await tab(page), 'the notice went up hidden').toEqual({ title: NOTICE_TITLE, icons: MARKED_ICONS });
    // NA's teams land: the device clock passes the assignment and the next tick sees the window over.
    await page.clock.setSystemTime(new Date((cell.windowId + 1) * 1000));
    await page.clock.fastForward(MIN);
    await expect(page.locator('#teamsNotice')).toBeHidden();
    expect(await tab(page), 'the window over: the title and the icons back').toEqual(was);
    await clockStopped(page, was);

    // A page left open into the next month: the next assignment, a new cell, and the notice marks the tab again.
    const next = (cell.windowId + 2 * DAY / 1000) * 1000;
    const iso = ms => new Date(ms).toISOString().replace('.000Z', 'Z');
    await answer(page, GAME + 'wvw/timers/teamAssignment', { na: iso(next), eu: iso(next - 8 * 3600000) });
    cell.windowId = next / 1000;
    cell.published = 0;
    await visible(page);
    await expect(page.locator('#relinkBanner')).toHaveClass(/is-rebuild/);
    await wvw.settle();
    await expect(page.locator('#teamsNotice')).toBeHidden();
    await raiseHidden(page, wvw, cell);
    expect(await tab(page), 'the next window\'s notice went up hidden').toEqual({ title: NOTICE_TITLE, icons: MARKED_ICONS });
  });

  // Three flips (odd, so a clock still running would leave the other title). A clock left running
  // after the mark is gone throws instead of flipping, and the fixture fails on any exception.
  async function clockStopped(page, was) {
    for (let i = 0; i < 3; i++) await page.clock.fastForward(FLIP);
    expect((await tab(page)).title, 'the clock stopped').toBe(was.title);
  }

  test('the dot is inserted after the old icons are gone, and the originals return after the dot is gone', async ({ page, wvw }) => {
    const cell = await relinkWindow(page, wvw);
    await page.evaluate(() => {
      // The records are replayed in order, so `others` is what was in the document at that insertion.
      window.iconLog = [];
      const isIcon = n => n.nodeType === 1 && n.matches('link[rel~="icon"]');
      const present = new Set(document.querySelectorAll('link[rel~="icon"]'));
      const hrefs = () => [...present].map(l => l.getAttribute('href'));
      new MutationObserver(records => {
        for (const r of records) {
          if (r.type === 'attributes' && isIcon(r.target)) window.iconLog.push({ op: 'href', href: r.target.getAttribute('href') });
          for (const n of r.removedNodes) if (isIcon(n)) { present.delete(n); window.iconLog.push({ op: 'remove', href: n.getAttribute('href') }); }
          for (const n of r.addedNodes) if (isIcon(n)) { window.iconLog.push({ op: 'insert', href: n.getAttribute('href'), others: hrefs() }); present.add(n); }
        }
      }).observe(document.head, { childList: true, attributes: true, attributeFilter: ['href'], subtree: true });
    });
    await raiseHidden(page, wvw, cell);
    const marked = await page.evaluate(() => window.iconLog.splice(0));
    const last = marked[marked.length - 1];
    expect(last, 'marking ends on an insertion').toMatchObject({ op: 'insert', href: 'assets/favicon-dot.png' });
    expect(last.others, 'no other icon in the document when the dot goes in').toEqual([]);

    await visible(page);
    const unmarked = await page.evaluate(() => window.iconLog.splice(0));
    const end = unmarked[unmarked.length - 1];
    expect(end.op, 'unmarking ends on an insertion').toBe('insert');
    expect(end.href, 'of an original icon').not.toBe('assets/favicon-dot.png');
    expect(end.others, 'the dot already gone').not.toContain('assets/favicon-dot.png');
    expect(unmarked.find(e => e.op === 'remove' && e.href === 'assets/favicon-dot.png'), 'the dot was removed').toBeTruthy();
  });

  test('a marked tab alternates its title every two seconds until it is seen', async ({ page, wvw }) => {
    const cell = await relinkWindow(page, wvw);
    await page.clock.pauseAt(await wvw.now() + 1000); // no real second slips a flip in between
    const was = await raiseHidden(page, wvw, cell);
    expect((await tab(page)).title).toBe(NOTICE_TITLE);
    await page.clock.fastForward(FLIP);
    expect((await tab(page)).title).toBe(was.title);
    await page.clock.fastForward(FLIP);
    expect((await tab(page)).title).toBe(NOTICE_TITLE);
    await page.clock.fastForward(FLIP);
    expect((await tab(page)).title).toBe(was.title);

    await visible(page);
    expect((await tab(page)).title).toBe(was.title);
    await clockStopped(page, was);
  });

  test('a marked tab keeps one fixed title for those who asked for reduced motion', async ({ page, wvw }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    const cell = await relinkWindow(page, wvw);
    const was = await raiseHidden(page, wvw, cell);
    const fixed = NOTICE_TITLE + ' \u2014 ' + was.title;
    expect((await tab(page)).title).toBe(fixed);
    for (let i = 0; i < 4; i++) await page.clock.fastForward(FLIP);
    expect((await tab(page)).title, 'no alternating').toBe(fixed);
    await visible(page);
    expect((await tab(page)).title).toBe(was.title);
  });
});
