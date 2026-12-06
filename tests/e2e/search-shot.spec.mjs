// The camera button in the guilds popover's header: one click puts the whole list on the
// clipboard as a PNG (or shares or downloads it when the clipboard cannot take it), flashes
// the popover, turns the icon into a check and says the word in a bubble and to a screen reader.
import { test, expect } from './support/fixtures.mjs';
import { load } from './support/steps.mjs';
import { answer } from './support/faults.mjs';
import { recording } from './support/recordings.mjs';

test.describe.configure({ timeout: 60 * 1000 });
test.use({ viewport: { width: 1280, height: 900 }, locale: 'en-US' });
const POP = '.info-popover--guilds';
const SHOT = `${POP} .info-popover-shot`;
// Drawing, encoding the PNG and the clipboard write can outlast the 5 s default on a loaded runner: the "done" and "Copied" waits get WRITE_MS.
const WRITE_MS = 15 * 1000;

// Opens the popover of the nth visible guilds icon, content loaded. With `sheet`, the
// community sheet answers what sheet(team) gives for the team of that icon.
async function openGuilds(page, wvw, nth = 0, sheet = null) {
  await load(page, wvw);
  const btn = page.locator('.server-guilds-btn').locator('visible=true').nth(nth);
  await expect(btn).toBeVisible();
  if (sheet) {
    const team = (await btn.getAttribute('aria-label')).replace(/^Show guilds on /, '');
    for (const [tab, csv] of Object.entries(sheet(team))) await answer(page, sheetTab(tab).url, csv, { contentType: 'text/csv; charset=utf-8' });
  }
  await btn.click();
  await expect(page.locator(`${POP} .info-popover-body`)).toBeAttached();
  await wvw.settle();
  return btn;
}

// A tab of the community sheet as recorded: its address and its header row's cells.
function sheetTab(tab) {
  const [url, e] = [...recording().entries].find(([u]) => u.endsWith(`&sheet=${tab}`));
  const text = Buffer.from(e[2], e[3] ? 'base64' : 'utf8').toString('utf8');
  return { url, head: text.slice(0, text.indexOf('\n')).slice(1, -1).split('","') };
}
const csvLine = cells => cells.map(c => `"${String(c).replace(/"/g, '""')}"`).join(',');
// The sheet with `alliances` ([name, members as lines]) on `team` and no solo guild.
const sheetWith = (team, alliances) => {
  const a = sheetTab('Alliances');
  const world = a.head.indexOf('World ID');
  const rows = alliances.map(([name, members]) => a.head.map((_, i) => (i === 0 ? name : i === 2 ? members : i === world ? team : '')));
  return { Alliances: [a.head, ...rows].map(csvLine).join('\n'), SoloGuilds: csvLine(sheetTab('SoloGuilds').head) };
};

test.describe('the screenshot button', () => {
  test('is in the header, left of expand, named, cyan and at least 24 px', async ({ page, wvw }) => {
    await openGuilds(page, wvw);
    const shot = page.locator(SHOT);
    await expect(shot).toHaveAccessibleName('Copy the list as an image');
    await expect(shot).toBeEnabled();
    expect(await page.locator(`${POP} .info-popover-header-actions button`).evaluateAll(
      bs => bs.map(b => b.className)), 'order in the header').toEqual(['info-popover-shot', 'info-popover-expand', 'info-popover-close']);
    const box = await shot.boundingBox();
    expect(box.width, 'target width').toBeGreaterThanOrEqual(24);
    expect(box.height, 'target height').toBeGreaterThanOrEqual(24);
    const accent = await page.evaluate(() => {
      const probe = document.createElement('i');
      probe.style.color = 'var(--accent)';
      document.body.appendChild(probe);
      const c = getComputedStyle(probe).color;
      probe.remove();
      return c;
    });
    expect(await shot.evaluate(b => getComputedStyle(b).color), 'the icon is the accent colour').toBe(accent);
  });

  test('a click writes the whole list as an image/png, flashes, shows the check and "Copied", then goes back', async ({ page, wvw, context }) => {
    await context.grantPermissions(['clipboard-read', 'clipboard-write']);
    await page.addInitScript(() => {
      window.__drawn = [];
      const real = CanvasRenderingContext2D.prototype.fillText;
      CanvasRenderingContext2D.prototype.fillText = function (t, ...rest) { window.__drawn.push(String(t)); return real.call(this, t, ...rest); };
    });
    await openGuilds(page, wvw);
    const names = await page.locator(`${POP} .guild-line`).evaluateAll(ls => ls.map(l => {
      let s = '';
      for (const n of l.childNodes) if (n.nodeType === 3) s += n.nodeValue;
      return s.trim();
    }));
    const team = await page.locator(`${POP} .info-popover-header > span`).textContent();
    const shot = page.locator(SHOT);
    const before = await shot.innerHTML();
    await shot.click();
    await expect(page.locator('.shot-flash'), 'the flash').toHaveCount(1);
    await expect(shot).toHaveClass(/shot-done/, { timeout: WRITE_MS });
    expect(await shot.innerHTML(), 'the icon changed').not.toBe(before);
    await expect(page.locator('.shot-bubble')).toHaveText('Copied', { timeout: WRITE_MS });
    await expect(page.locator(`${POP} [role=status]`), 'announced').toHaveText('Copied');
    expect(await page.evaluate(() => document.activeElement.classList.contains('info-popover-shot')), 'the focus stays on the button').toBe(true);
    const png = await page.evaluate(async () => {
      const items = await navigator.clipboard.read();
      const blob = await items[0].getType('image/png');
      const bmp = await createImageBitmap(blob);
      const head = new Uint8Array(await blob.slice(0, 8).arrayBuffer());
      return { types: items[0].types, head: [...head], w: bmp.width, h: bmp.height };
    });
    expect(png.types).toEqual(['image/png']);
    expect(png.head, 'a PNG signature').toEqual([137, 80, 78, 71, 13, 10, 26, 10]);
    expect(png.w, 'drawn at 2x of 880').toBe(1760);
    expect(png.h).toBeGreaterThan(200);
    const drawn = await page.evaluate(() => window.__drawn.join('\n'));
    expect(drawn, 'the team name').toContain(team);
    expect(drawn, 'the site').toContain('wvwrelink.com');
    expect(names.length, 'the popover has a list').toBeGreaterThan(0);
    for (const n of names) {
      for (const word of n.split(/\s+/)) expect(drawn, `guild ${n}`).toContain(word);
    }
    await expect(page.locator('.shot-flash'), 'the flash is gone').toHaveCount(0);
    await expect(shot).not.toHaveClass(/shot-done/);
    await expect(page.locator('.shot-bubble'), 'the bubble is gone').toHaveCount(0);
    await expect(page.locator(`${POP} [role=status]`)).toHaveText('');
  });

  // What each other way of ending says (a share, a cancel, a broken canvas): tests/unit/page/guilds-popover.test.mjs.
  test('without a clipboard write it downloads the PNG and says "Saved"', async ({ page, wvw }) => {
    await page.addInitScript(() => {
      // The task of the click: set when it starts, cleared in the next task. A write made
      // after awaiting the blob falls outside it, which is where Safari drops the gesture.
      window.__inClick = false;
      window.addEventListener('click', () => { window.__inClick = true; setTimeout(() => { window.__inClick = false; }, 0); }, true);
      Object.defineProperty(navigator, 'clipboard', { value: { write: () => { window.__writeInClick = window.__inClick; return Promise.reject(new DOMException('no', 'NotAllowedError')); } }, configurable: true });
      Object.defineProperty(navigator, 'canShare', { value: () => false, configurable: true });
    });
    await openGuilds(page, wvw);
    const shot = page.locator(SHOT);
    const [download] = await Promise.all([page.waitForEvent('download'), shot.click()]);
    expect(await page.evaluate(() => window.__writeInClick), 'clipboard.write is called inside the click').toBe(true);
    expect(download.suggestedFilename()).toBe('wvwrelink-guilds.png');
    await expect(page.locator('.shot-bubble')).toHaveText('Saved');
    await expect(page.locator(`${POP} [role=status]`)).toHaveText('Saved');
  });

  test.describe('in Los Angeles', () => {
    test.use({ timezoneId: 'America/Los_Angeles' });
    test('the date on the image is the local one, not UTC', async ({ page, wvw }) => {
      await page.addInitScript(() => {
        window.__drawn = [];
        const real = CanvasRenderingContext2D.prototype.fillText;
        CanvasRenderingContext2D.prototype.fillText = function (t, ...rest) { window.__drawn.push(String(t)); return real.call(this, t, ...rest); };
      });
      await page.context().grantPermissions(['clipboard-read', 'clipboard-write']);
      await openGuilds(page, wvw);
      // 20:00 on 14 March 2026 in Los Angeles (PDT), already the 15th in UTC.
      await page.evaluate(() => globalThis.__skewClock(Date.UTC(2026, 2, 15, 3, 0) - Date.now()));
      await page.locator(SHOT).click();
      await expect(page.locator('.shot-bubble')).toHaveText('Copied', { timeout: WRITE_MS });
      expect(await page.evaluate(() => window.__drawn)).toContain('wvwrelink.com · 2026-03-14');
    });
  });

  test('a guild name with no spaces, wider than the column, is cut inside it', async ({ page, wvw, context }) => {
    await context.grantPermissions(['clipboard-read', 'clipboard-write']);
    await page.addInitScript(() => {
      window.__drawn = [];
      const real = CanvasRenderingContext2D.prototype.fillText;
      CanvasRenderingContext2D.prototype.fillText = function (t, ...rest) { window.__drawn.push({ t: String(t), w: this.measureText(String(t)).width }); return real.call(this, t, ...rest); };
    });
    const name = 'W'.repeat(200);
    await openGuilds(page, wvw, 0, team => sheetWith(team, [['[AB] Alliance', `[XY] - ${name} (NA)`]]));
    await expect(page.locator(`${POP} .guild-line`)).toHaveCount(1);
    await page.locator(SHOT).click();
    await expect(page.locator('.shot-bubble')).toHaveText('Copied', { timeout: WRITE_MS });
    const pieces = (await page.evaluate(() => window.__drawn)).filter(p => /W{5}/.test(p.t));
    expect(pieces.length, 'cut into several lines').toBeGreaterThan(1);
    expect(pieces.map(p => p.t).join('').replace(/[^W]/g, ''), 'no character lost').toBe(name);
    // One alliance: one column, 836 px wide, the text inset 20 px inside the card.
    for (const p of pieces) expect(p.w, 'inside the column').toBeLessThanOrEqual(836 - 30);
  });

  test('a popover with no list has the button disabled', async ({ page, wvw }) => {
    const trigger = await openGuilds(page, wvw, 0, team => sheetWith(team, []));
    await expect(page.locator('.info-popover-body .hint')).toHaveText(/No guilds listed for this team in the community sheet yet\./);
    await expect(page.locator(SHOT)).toBeDisabled();
    await expect(trigger).toHaveClass(/active/);
  });
});
