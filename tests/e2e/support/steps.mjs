// Moves several specs make the same way. Nothing here asserts a rule of its
// own beyond "the thing a visitor waits for appeared".
import { expect } from '@playwright/test';
import { recording } from './recordings.mjs';
import { boardBodies, keptMatch, loadNow, loadSettled, scoreOf } from './page.mjs';
import { answer } from './faults.mjs';
import { FOCUS, livePush } from './scenarios.mjs';

// A phone's screen at `width`, with the protocol's device override, mobile on.
// A page wider than the screen makes the layout widen to fit and innerWidth then differs: `exact` (default) says so, for the steps that
// check the width first; the others only measure.
export async function phone(page, width, { exact = true, height = 800 } = {}) {
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: true });
  if (!exact) return cdp;
  const inner = () => page.evaluate(() => innerWidth);
  try {
    await expect.poll(inner, { timeout: 5000 }).toBe(width);
  } catch {
    const why = await page.evaluate(w => {
      const past = [...document.querySelectorAll('body *')].filter(e => {
        const r = e.getBoundingClientRect(), cs = getComputedStyle(e);
        return r.width && r.right > w + 0.5 && cs.position !== 'fixed' && cs.display !== 'none'
          && ![...e.children].some(c => c.getBoundingClientRect().right > w + 0.5);
      }).slice(0, 6).map(e => e.tagName + '.' + String(e.className?.baseVal ?? e.className).split(' ').slice(0, 2).join('.'));
      return `innerWidth ${innerWidth}, page ${document.documentElement.scrollWidth} px wide; past ${w}: ${past.join(' | ') || 'none'}`;
    }, width);
    throw new Error(`a ${width} px phone got a wider layout: ${why}`);
  }
  return cdp;
}

// The guild search, typed as a visitor does, to the end: the answer up and the button
// back. Watches the standings meanwhile, so that the strip cannot be missed between two looks.
export async function search(page, name) {
  await page.evaluate(() => {
    window.__found = { strip: null };
    new MutationObserver(() => {
      const s = document.querySelector('.guild-found-strip');
      if (s) window.__found.strip = s.textContent;
    }).observe(document.body, { subtree: true, childList: true, attributes: true, attributeFilter: ['class'] });
  });
  await page.getByRole('combobox', { name: 'Guild name, exactly as in game' }).focus();
  await page.keyboard.insertText(name);
  await page.getByRole('button', { name: 'Check' }).click();
  await answered(page);
}

// The answer to a search: its card or what went wrong, and Check back.
export async function answered(page) {
  await expect(page.locator('#searchAnswer .search-card, #searchAnswer .search-err')).toBeVisible({ timeout: 15000 });
  await expect(page.locator('#runBtn')).toBeEnabled();
}

// A body the recording holds, parsed: what a test bends into a state of its own.
export function recordedJson(url) {
  const e = recording().entries.get(url);
  if (!e) throw new Error(`steps: ${url} is not in the recording`);
  return JSON.parse(Buffer.from(e[2], e[3] ? 'base64' : 'utf8').toString('utf8'));
}

// Every address the page asks of the game's matches API from now on, in order.
export function matchReads(page) {
  const asked = [];
  page.on('request', r => { if (r.url().startsWith('https://api.guildwars2.com/v2/wvw/matches?')) asked.push(r.url()); });
  return asked;
}

// The game's list of matches as `list` says, by ids=all and by any ids=<some>
// (filtered from it, as the game would), until off(). A read by id that is
// answered from the recording instead would hand the page a live body the
// list was made to lack.
export async function serveList(page, list) {
  const state = { reads: 0, on: true, off() { state.on = false; } };
  await page.route(/^https:\/\/api\.guildwars2\.com\/v2\/wvw\/matches\?ids=/, async route => {
    if (!state.on || route.request().method() !== 'GET') return route.fallback();
    state.reads++;
    const want = route.request().url().split('ids=')[1];
    const body = want === 'all' ? list : list.filter(m => want.split(',').includes(m.id));
    await route.fulfill({ status: 200, body: JSON.stringify(body),
      headers: { 'Content-Type': 'application/json; charset=utf-8', 'Access-Control-Allow-Origin': '*', 'Cache-Control': 'no-store' } });
  });
  return state;
}

// A Check of `name`, to its answer.
export async function check(page, wvw, name) {
  await page.getByRole('combobox', { name: 'Guild name, exactly as in game' }).fill(name);
  await page.getByRole('button', { name: 'Check' }).click();
  await answered(page);
  await wvw.settle();
}

// The page opened with every tier of both regions up and nothing in flight.
export async function load(page, wvw) {
  expect(wvw.tiers.NA * wvw.tiers.EU, 'tiers in the recording, both regions').toBeGreaterThan(0);
  await page.goto(wvw.url);
  await expect(page.locator('#standingsGridNA > .standing-match')).toHaveCount(wvw.tiers.NA);
  await expect(page.locator('#standingsGridEU > .standing-match')).toHaveCount(wvw.tiers.EU);
  await wvw.settle();
}

// The focus tier's map open, then its fight (fightsOnThree) played out in leaps of 2.5 min: the page's log needs a reading
// 8 to 15 min back and the score seen rising in the last 3 (js/maps-early.js killView). Green BL ends up the hot tab.
export async function fightOn(page, wvw) {
  await load(page, wvw);
  await page.locator(`.tier-map-btn[aria-label*="NA Tier ${FOCUS.split('-')[1]}"]`).click();
  await expect(page.locator(".info-popover .wvw-plot g[role='button']").first()).toBeVisible();
  await jump(page, wvw, 25 * 60 * 1000, { times: 10 });
  await page.clock.fastForward(1000);
  await expect(page.locator('.info-popover .wvw-tab[data-type="GreenHome"]')).toHaveClass(/is-hot/);
}

// A tier's map button and the match it is about (default: the first tier).
export async function firstTier(page, button = page.locator('.tier-map-btn').first()) {
  const label = await button.getAttribute('aria-label');
  const t = /\b(NA|EU) Tier (\d+)/.exec(label || '');
  expect(t, `a tier map button to read a match from ("${label}")`).not.toBeNull();
  const id = `${t[1] === 'NA' ? 1 : 2}-${t[2]}`;
  return { button, label, id, url: 'https://api.guildwars2.com/v2/wvw/matches?id=' + id };
}

// The map opened, its objectives drawn and the page quiet.
export async function openMap(page, wvw, button) {
  await button.click();
  await expect(page.locator(".info-popover .wvw-plot g[role='button']").first()).toBeAttached();
  await wvw.settle();
}

// Time passes with the tab asking again: the focus pull.
export async function later(page, wvw, ms) {
  await wvw.skew(ms);
  await page.evaluate(() => window.dispatchEvent(new Event('focus')));
  await wvw.settle();
}

// The page's clock (clock: 'playwright') run `ms` in steps of 3 s, under
// OWN_API_TIMEOUT_MS (js/config.js), each answer given its moment to land.
// `using`: a scroll each step, a visitor at the page (the peek's fastest pace).
// `push`: support/scenarios.mjs's livePush, each new version told as the Worker does.
export async function play(page, ms, { using = false, push = null } = {}) {
  for (let t = 0; t < ms; t += 3000) {
    if (using) await page.evaluate(() => window.dispatchEvent(new Event('scroll')));
    if (push) await push.sync();
    await page.clock.runFor(Math.min(3000, ms - t));
    // Real time for the network, which page.clock never waits for: an answer still out two steps on is
    // past OWN_API_TIMEOUT_MS, a timeout no server gave.
    await page.waitForTimeout(40);
  }
}

// The kills per 10 min that `kills` over `mins` may stand for, `mins` being a span rounded to whole minutes
// (js/maps.js fightCount): a figure per 10 min beside the corner's count is checked within this.
export const paceRange = (kills, mins) => [Math.floor(kills * 10 / (mins + 0.5)), Math.ceil(kills * 10 / (mins - 0.5))];

// A laptop waking after `ms`: the clock jumps and every timer due fires once
// (page.clock.fastForward). Needs the fixture's clock: 'playwright'.
export async function wake(page, ms) {
  await page.clock.fastForward(ms);
}

// `wake` in `times` equal leaps, the page settled after each. No answer lands inside a leap (a hold that outlasts
// it is `stall`, faults.mjs); a timer shorter than a leap fires once per leap, so `times` is the finest period
// seen. `play` is for a test whose subject is the sequence of ticks itself.
export async function jump(page, wvw, ms, { times = 1 } = {}) {
  for (let i = 0; i < times; i++) {
    await wake(page, ms / times);
    await wvw.settle();
  }
}

// The page's clock stopped, so only the steps move it: left running between them, a slow machine adds its own time to
// what the test counts. 30 s ahead: pausing at an instant already gone by throws.
export const stopClock = async (page, wvw) => page.clock.pauseAt(await wvw.now() + 30 * 1000);

// A real pause after a clock step, for what `wvw.settle` cannot wait on: a request held on purpose (`stall`), or
// the absence of a read that would come late.
export const quiet = () => new Promise(r => setTimeout(r, 300));

// The score of `id` once the page has painted what /api/latest gave. The page
// holds its paint LATEST_WAIT_MS (1.2 s, js/api.js) for the read; an answer that
// comes later is kept for the next paint. The rule under test is "the newest body wins", not the 1.2 s (the hung
// test times that), so a missed window asks the page for its next paint.
export async function settledScore(page, id, want) {
  let score;
  for (let i = 0; i < 4; i++) {
    score = await scoreOf(page, id);
    if (score === want) break;
    await loadNow(page);
    await loadSettled(page);
  }
  return score;
}

// Every body on show, as copies, and the colours of `id` by rank: victory points,
// then score, then red, blue, green. Worked out here, not asked of the page, so
// a wrong rule on the page cannot agree with itself.
export const board = async (page, id) => {
  const list = await boardBodies(page);
  const m = list.find(x => x.id === id);
  const n = (o, c) => Number(o?.[c] ?? 0);
  const byRank = ['red', 'blue', 'green']
    .sort((a, b) => (n(m.victory_points, b) - n(m.victory_points, a)) || (n(m.scores, b) - n(m.scores, a)));
  return { list, byRank };
};

// Two animation frames: what a repaint scheduled has been drawn.
export const frame = page => page.evaluate(() => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r))));

// `n` animation frames: the clock had its chances to draw or to play something again.
export const frames = (page, n) => page.evaluate(k => new Promise(done => {
  const step = () => (--k ? requestAnimationFrame(step) : done());
  requestAnimationFrame(step);
}), n);

// An ISO time without a trailing .000; other milliseconds stay (support/gw2.mjs has the game's whole-second form).
export const iso = t => new Date(t).toISOString().replace('.000Z', 'Z');

// Tab from where focus is until `selector` holds the focus: a person's way there.
export async function tabTo(page, selector, what) {
  for (let i = 0; i < 80; i++) {
    if (await page.evaluate(sel => !!document.activeElement?.matches(sel), selector)) return;
    await page.keyboard.press('Tab');
  }
  throw new Error(`Tab never reached ${what}`);
}

// The first tier's map open at `width` (a phone's screen under 600), its board drawn and the page quiet; returns the tier.
export async function boardOpen(page, wvw, width = 1280) {
  await load(page, wvw);
  if (width < 600) await phone(page, width);
  const tier = await firstTier(page);
  await openMap(page, wvw, tier.button);
  await expect(page.locator('.info-popover .wvw-board-row[data-focus-color]').first()).toBeAttached();
  await wvw.settle();
  return tier;
}

// The loading indicators: the embers' clock moves them like every looping animation, and hands them back to CSS under reduced motion and in a hidden tab (js/boot.js).
export const LOADERS = '.spinner, .btn-pips';

// The infinite animations on the page, `loaders` or the rest, over `ms`: how many
// moved on and how many stood still (each by its currentTime), and which of the
// rest are still left running on CSS at the end (the clock pauses the ones it moves).
// It asks for frames while it waits: with the embers stopped, a headless page draws
// none, and an animation started meanwhile stays pending at 0.
export function looping(page, { ms = 400, loaders = false } = {}) {
  return page.evaluate(async ([ms, loaders, sel]) => {
    const now = () => document.getAnimations().filter(a => a.effect && a.effect.target
      && a.effect.getComputedTiming().iterations === Infinity && !!a.effect.target.closest(sel) === loaders);
    const before = new Map(now().map(a => [a, a.currentTime]));
    await new Promise(r => { const t0 = performance.now(); const f = t => (t - t0 < ms ? requestAnimationFrame(f) : r()); requestAnimationFrame(f); });
    let moved = 0, still = 0;
    for (const [a, t] of before) {
      if (!a.effect.target.isConnected || a.playState === 'idle') continue;
      if (a.currentTime > t) moved++; else still++;
    }
    const onCss = loaders ? [] : now().filter(a => a.playState === 'running').map(a => a.animationName);
    return { moved, still, onCss };
  }, [ms, loaders, LOADERS]);
}


// The properties the compositor runs alone, and the keyframe keys that are not properties.
export const COMPOSITABLE = ['opacity', 'transform', 'translate', 'rotate', 'scale', 'filter', 'backdropFilter'];
export const NOT_PROPERTIES = ['offset', 'easing', 'composite', 'computedOffset'];

// One read of every CSS animation running: the names, and name -> the properties off the compositor that its
// keyframes move. One read, so none can end between two looks.
export const compositorLook = page => page.evaluate(([ok, skip]) => {
  const names = new Set(), off = {}, loopOff = new Set();
  for (const a of document.getAnimations()) {
    if (!a.effect) continue;
    const bad = new Set(), props = new Set();
    for (const k of a.effect.getKeyframes()) for (const p of Object.keys(k)) if (!skip.includes(p)) { props.add(p); if (!ok.includes(p)) bad.add(p); }
    if (bad.size && a.effect.getComputedTiming().iterations === Infinity) {
      loopOff.add(a.animationName || `${a.effect.target && a.effect.target.getAttribute('class')} (${[...props].sort()})`);
    }
    if (!a.animationName) continue;
    names.add(a.animationName);
    if (bad.size) off[a.animationName] = [...bad].sort();
  }
  return { names: [...names], off, loopOff: [...loopOff].sort() };
}, [COMPOSITABLE, NOT_PROPERTIES]);

// The effects that come back over `ms` of the page's clock, looked at every `step`, and the properties each moves
// off the compositor: a finite animation that repeats (an iteration count above 1) or is started again once it ends
// (a timer). A name is the animation's own (CSS) or its element's class and its keyframes' properties (script).
// Looked at only every `step`: an effect with no fill that starts and ends between two looks is not seen, and a
// script effect whose element's class changes each time is a new name each time.
export async function comingBack(page, { ms, step }) {
  const look = () => page.evaluate(([ok, skip]) => {
    const seen = (window.__seen = window.__seen || { known: new WeakSet(), by: {} });
    for (const a of document.getAnimations()) {
      if (!a.effect) continue;
      const iterations = a.effect.getComputedTiming().iterations;
      if (iterations === Infinity) continue;
      const props = new Set();
      for (const k of a.effect.getKeyframes()) for (const p of Object.keys(k)) if (!skip.includes(p)) props.add(p);
      const name = a.animationName || `${a.effect.target && a.effect.target.getAttribute('class')} (${[...props].sort()})`;
      const e = (seen.by[name] = seen.by[name] || { starts: 0, iterations: 1, off: [] });
      if (!seen.known.has(a)) { seen.known.add(a); e.starts++; }
      e.iterations = Math.max(e.iterations, iterations);
      e.off = [...props].filter(p => !ok.includes(p)).sort();
    }
  }, [COMPOSITABLE, NOT_PROPERTIES]);
  for (let t = 0; t < ms; t += step) { await look(); await page.clock.runFor(step); }
  await look();
  return page.evaluate(() => Object.entries(window.__seen.by)
    .filter(([, e]) => e.starts > 1 || e.iterations > 1).map(([name, e]) => ({ name, off: e.off })));
}

// The first compositorLook in which every name in `want` runs.
export async function compositorLookWith(page, want) {
  let seen = null;
  await expect.poll(async () => { seen = await compositorLook(page); return want.filter(n => !seen.names.includes(n)); },
    { message: `${want.join(', ')} running`, intervals: [50] }).toEqual([]);
  return seen;
}

// The relink bar's world, in milliseconds from the page's opening. A region is { start, end } of its matches' week,
// or null for none (default: a week 2 days in, 5 to go); `lockout` and `assign` are the timers'; `published` is
// what /api/relink counts for the NA assignment's window (null: not answered).
export async function relinkWorld(page, wvw, { lockout = null, assign = {}, na, eu, published = null, window = null }) {
  const GAME = 'https://api.guildwars2.com/v2/';
  const at = ms => iso(wvw.opensAt + ms);
  const week = { start: -2 * 24 * 3600 * 1000, end: 5 * 24 * 3600 * 1000 };
  const regions = { 1: na === undefined ? week : na, 2: eu === undefined ? week : eu };
  const list = recordedJson(GAME + 'wvw/matches?ids=all').filter(m => regions[m.id[0]])
    .map(m => ({ ...m, start_time: at(regions[m.id[0]].start), end_time: at(regions[m.id[0]].end) }));
  await serveList(page, list);
  await answer(page, GAME + 'wvw/timers/lockout', lockout === null ? {} : { na: at(lockout), eu: at(lockout) });
  await answer(page, GAME + 'wvw/timers/teamAssignment', {
    ...(assign.na === undefined ? {} : { na: at(assign.na) }), ...(assign.eu === undefined ? {} : { eu: at(assign.eu) }),
  });
  const windowId = window ?? Math.floor((wvw.opensAt + (assign.na ?? 0)) / 1000);
  if (published !== null) await answer(page, '**/api/relink', { window: windowId, published });
  return { at, windowId };
}

// Each objective as [id, map id, type], from the recorded bodies of the game's matches
// (each objective once: every match holds the same ones).
export const objectiveRows = () => [...new Map(recordedJson('https://api.guildwars2.com/v2/wvw/matches?ids=all')
  .flatMap(m => m.maps.flatMap(map => map.objectives.map(o => [o.id, [o.id, map.id, o.type]])))).values()];

// The map's tabs, the objectives' catalogue and a way to count the way the page does.
export async function focusWorld(page, tier) {
  const cat = objectiveRows();
  const tabs = page.locator('.info-popover .wvw-tab');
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

// The map of EBG open on FOCUS's tier with our copy's push live, the way the readings of each team's kills reach an
// open page. Returns `minutes(n)`: n minutes on, each told.
export async function pushedMap(page, wvw, id = FOCUS) {
  const minutes = await pushedPage(page, wvw);
  await openMap(page, wvw, page.locator(`.tier-map-btn[aria-label*="NA Tier ${id.split('-')[1]}"]`));
  await page.locator('.info-popover .wvw-tab[data-type="Center"]').click();
  return minutes;
}
// The same with nothing open.
export async function pushedPage(page, wvw) {
  const push = await livePush(page, wvw);
  push.data = true;
  await load(page, wvw);
  return async n => {
    for (let i = 0; i < n; i++) { await push.sync(); await jump(page, wvw, 60 * 1000, { times: 2 }); }
    await push.sync();
    await jump(page, wvw, 4000);
  };
}
