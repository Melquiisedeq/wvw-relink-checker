'use strict';
// The windows of a card's numbers, from the pieces in popover-parts.js: K/D by map, the skirmish trend, what Activity means,
// and the captures, drawn by js/captures.js.

// Drawn, not typed: emoji land in different system fonts with different baselines.
// "swords" and "skull" from Lucide (https://lucide.dev), ISC licence:
// Copyright (c) 2026 Lucide Icons and Contributors.
const GLYPH_ATTRS = ' viewBox="0 0 24 24" fill="none" stroke="currentColor" '
  + 'stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">';
const GLYPH_SWORD = '<svg class="glyph-sword" width="15" height="15"' + GLYPH_ATTRS
  + '<path d="m13 19 6-6"/>'
  + '<path d="M14.5 17.5 3.586 6.586A2 2 0 0 1 3 5.172V3h2.172a2 2 0 0 1 1.414.586L17.5 14.5"/>'
  + '<path d="m14.828 6.172 2.586-2.586A2 2 0 0 1 18.828 3H21v2.172a2 2 0 0 1-.586 1.414'
  + 'l-2.586 2.586"/>'
  + '<path d="m16 16 4 4"/><path d="m19 21 2-2"/>'
  + '<path d="m5 14 4 4"/><path d="m5 21-2-2"/><path d="M7.5 16.5 4 20"/></svg>';
const GLYPH_SKULL = '<svg class="glyph-skull" width="15" height="15"' + GLYPH_ATTRS
  + '<path d="m12.5 17-.5-1-.5 1h1z"/>'
  + '<path d="M15 22a1 1 0 0 0 1-1v-1a2 2 0 0 0 1.56-3.25 8 8 0 1 0-11.12 0A2 2 0 0 0 8 20v1'
  + 'a1 1 0 0 0 1 1z"/>'
  + '<circle cx="15" cy="12" r="1"/><circle cx="9" cy="12" r="1"/></svg>';

// The three column words travel as one group, like the numbers on every row below, so a word stays over its number.
function kdHeadCells() {
  const nums = popCell('pop-kd-nums');
  nums.appendChild(popCell('pop-kd-kills', 'Kills'));
  nums.appendChild(popCell('pop-kd-deaths', 'Deaths'));
  nums.appendChild(popCell('pop-bar-pct pop-kd-ratio', 'K/D'));
  return nums;
}

// The side's own kills and deaths this skirmish, map by map, from the count the open map shows over its board
// (js/maps.js paintSkirmish); null while our copy tells none.
function skirmishKd(match, color) {
  const s = Array.isArray(match.maps) ? latestSkirmishFor(match) : null;
  if (!s) return null;
  const side = COLORS.indexOf(color);
  const own = (map, deaths) => ({ [color]: s.counts[map * 6 + deaths * 3 + side] });
  return { since: s.since, whole: s.whole, late: s.late,
    maps: KILLS_MAP_ORDER.map((type, i) => ({ type, kills: own(i, 0), deaths: own(i, 1) })) };
}

function renderMapKdPopoverContent(popover, serverName, match, color, btn) {
  popover.textContent = '';
  popHeader(popover, `${serverName} · K/D by map`);
  // Settled at the open: tabs that came later would push the numbers down under someone's eye.
  if (!skirmishKd(match, color)) return popBody(popover, match, (box, body) => appendMapKd(box, body, color));

  let shown = match, drawn = '';
  const tabs = popTabs('kd', 'K/D by map', [['week', 'Week'], ['skirmish', 'This skirmish']], 'week', (name) => {
    tabs.show(name);
    // As tall without numbers as with them, or the tabs would leave the finger.
    tabs.panel.style.minHeight = name === 'week' ? '' : `${tabs.panel.offsetHeight}px`;
    redrawInPlace(popover, btn, () => draw(shown));
  });
  tabs.panel.classList.add('pop-kd-panel');
  popover.append(tabs.row, tabs.panel);
  const now = () => (tabs.shown === 'week' ? null : skirmishKd(shown, color));
  const draw = (body) => {
    shown = body;
    const s = now();
    drawn = JSON.stringify(s);
    tabs.panel.textContent = '';
    // The hour in one piece.
    const since = s && !s.whole ? `since ${hourText(s.since).replace(/\s/g, '\u00a0')}` : '';
    const none = tabs.shown === 'week' ? '' : !s ? 'No numbers for this skirmish yet.'
      : s.maps.some((m) => m.kills[color] || m.deaths[color]) ? ''
      : s.whole ? 'No kills or deaths yet this skirmish.' : `No kills or deaths ${since}.`;
    const beside = none ? '' : s?.late ? `⚠ ${since}` : since;
    if (tabs.count.textContent !== beside) tabs.count.textContent = beside;
    tabs.count.classList.toggle('is-late', beside.startsWith('⚠'));
    tabs.panel.classList.toggle('is-none', !!none);
    if (none) tabs.panel.appendChild(hintLine(none));
    else appendMapKd(tabs.panel, s || body, color, s ? 'skirmish' : 'week');
  };
  draw(match);
  // A skirmish turns, and its count comes, with no newer body.
  draw.due = () => tabs.shown !== 'week' && JSON.stringify(now()) !== drawn;
  return draw;
}

// `span`: what the numbers are of, 'week' or 'skirmish'.
function appendMapKd(box, match, color, span = 'week') {
  const maps = Array.isArray(match.maps) ? match.maps : [];
  const rows = MAP_ORDER.map((type) => {
    const mapData = maps.find((m) => m.type === type);
    return {
      type,
      kills: Number(mapData?.kills?.[color] ?? 0),
      deaths: Number(mapData?.deaths?.[color] ?? 0),
    };
  });
  const kills = rows.reduce((a, r) => a + r.kills, 0);
  const deaths = rows.reduce((a, r) => a + r.deaths, 0);

  const figures = document.createElement('div');
  figures.className = 'pop-figures pop-figures--three';
  figures.appendChild(popFigure('Kills', withCommas(kills)));
  figures.appendChild(popFigure('Deaths', withCommas(deaths)));
  figures.appendChild(popFigure('K/D', formatKd(kills, deaths), kdTone(kills, deaths)));
  box.appendChild(figures);

  // One row per map: the bar says where the fighting was, the numbers how it went
  // (a K/D alone hides a 2.0 over six fights versus six hundred).
  box.appendChild(popSection('Where the fighting was', [kdHeadCells()]));
  for (const r of rows) {
    const fought = r.kills + r.deaths;
    const row = document.createElement('div');
    row.className = 'pop-bar-row pop-kd-row';

    const label = popBarLabel(MAP_LABELS[r.type], MAP_LABEL_CLASS[r.type]);

    const share = fought / ((kills + deaths) || 1);
    const track = document.createElement('span');
    track.className = 'pop-bar-track pop-bar-track--slim';
    track.title = fought
      ? `${withCommas(fought)} kills and deaths here, `
        + `${Math.round(share * 100)}% of this side's ${span}`
      : 'No fighting here yet';
    const fill = document.createElement('span');
    fill.className = `pop-bar-fill own-${color}`;
    fill.style.width = `${share * 100}%`;
    track.appendChild(fill);

    const killsEl = document.createElement('span');
    killsEl.className = 'pop-kd-kills';
    killsEl.innerHTML = GLYPH_SWORD + withCommas(r.kills);
    const deathsEl = document.createElement('span');
    deathsEl.className = 'pop-kd-deaths';
    deathsEl.innerHTML = GLYPH_SKULL + withCommas(r.deaths);

    const ratio = document.createElement('span');
    ratio.className = 'pop-bar-pct pop-kd-ratio';
    ratio.textContent = formatKd(r.kills, r.deaths);
    const tone = kdTone(r.kills, r.deaths);
    if (tone) ratio.classList.add(`kd-${tone}`);

    // Own group, so the bar takes the slack.
    const nums = document.createElement('span');
    nums.className = 'pop-kd-nums';
    nums.appendChild(killsEl);
    nums.appendChild(deathsEl);
    nums.appendChild(ratio);

    row.appendChild(label);
    row.appendChild(track);
    row.appendChild(nums);
    box.appendChild(row);
  }

  box.appendChild(popNote(`The bar is how much of this ${span}\u2019s fighting happened on `
    + 'each map, so it shows where the war actually is. The K/D beside it says how that '
    + 'fighting went: above 1.00 means more kills than deaths there.'));
}

// Until patchStandingSide writes a new score into the card, the button opens with the match it was built with.
const popoverMatches = new WeakMap(); // button -> match
function rebindPopoverMatch(btn, match) {
  if (!btn) return;
  popoverMatches.set(btn, match);
  // A load already in the air when the popover opened paints under it.
  if (btn === activeTrigger && mapAhead) mapAhead(new Set([match.id]));
}

// The newest body in hand of the button's match, unless of another week: the one the card shows is never ahead of it.
function newestForPopover(btn) {
  const match = popoverMatches.get(btn);
  const kept = newestMatches.get(match.id)?.match;
  if (kept?.start_time !== match.start_time) return match;
  popoverMatches.set(btn, kept);
  return kept;
}

// Keeps the open popover of `btn` on its match: `redraw` takes each newer body of the same week, and `shown` again each
// minute of the block. The board does not load under an open popover, so what the push or the peek brings is taken here.
function followPopover(btn, shown, redraw) {
  const minuteNow = () => {
    const at = skirmishProgress(shown);
    return at && at.index * 120 + blockMinute(at.fraction);
  };
  let drawn = minuteNow();
  const paint = () => {
    drawn = minuteNow();
    redraw(shown);
  };
  mapAhead = () => {
    const newest = newestForPopover(btn);
    if (newest.start_time === shown.start_time && matchIsBehind(shown, newest)) {
      shown = newest;
      paint();
    } else if (!pushLive() && summaryAhead(newest) && latestGapOver(Date.now())) {
      // The peek reads the summary alone; what this brings comes back through offerLate.
      startLatest().then(offerLate);
    }
  };
  clearInterval(mapTickTimer);
  mapTickTimer = setInterval(() => {
    if (document.visibilityState !== 'hidden' && minuteNow() !== drawn) paint();
  }, 1000);
}

// Draws `match` in a box under the header and answers how to draw a newer body there: the header, with a
// focus on its ×, stays.
function popBody(popover, match, fill) {
  const box = document.createElement('div');
  popover.appendChild(box);
  const draw = (body) => { box.textContent = ''; fill(box, body); };
  draw(match);
  return draw;
}

function redrawInPlace(popover, btn, draw) {
  const tall = popover.offsetHeight;
  draw();
  if (popover.offsetHeight === tall) return;
  popover.keepSide = 'redrawn';
  positionPopover(popover, btn);
}

// A popover of figures alone: `render` draws it and answers how to draw a newer body; its `due`, when it has one,
// says that the same body now reads another way.
function openFollowed(btn, label, render) {
  openPopover(btn, label, (popover) => {
    let shown = newestForPopover(btn);
    const draw = render(popover, shown);
    followPopover(btn, shown, (body) => {
      // followPopover's minute hands back the body on screen.
      if (body === shown && !(draw.due && draw.due())) return;
      shown = body;
      redrawInPlace(popover, btn, () => draw(body));
    });
  }, 'info-popover--data');
}

function buildMapKdButton(serverName, match, color) {
  const btn = document.createElement('button');
  btn.type = 'button';
  btn.className = 'icon-btn map-kd-btn';
  btn.setAttribute('aria-label', `Show K/D by map for ${serverName}`);
  btn.title = `Show K/D by map for ${serverName}`;
  markPopoverTrigger(btn);
  btn.innerHTML = '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg">' +
    '<g stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">' +
    '<g transform="rotate(45 12 11)">' +
    '<line x1="12" y1="2" x2="12" y2="17"/>' +
    '<line x1="9" y1="16" x2="15" y2="16"/>' +
    '<circle cx="12" cy="20" r="1.3" fill="currentColor" stroke="none"/>' +
    '</g>' +
    '<g transform="rotate(-45 12 11)">' +
    '<line x1="12" y1="2" x2="12" y2="17"/>' +
    '<line x1="9" y1="16" x2="15" y2="16"/>' +
    '<circle cx="12" cy="20" r="1.3" fill="currentColor" stroke="none"/>' +
    '</g>' +
    '</g></svg>';
  popoverMatches.set(btn, match);
  btn.addEventListener('click', (e) => {
    e.stopPropagation();
    openFollowed(btn, `${serverName} K/D by map`,
      (popover, shown) => renderMapKdPopoverContent(popover, serverName, shown, color, btn));
  });
  return btn;
}

function buildCapturesButton(serverName, match) {
  const btn = document.createElement('button');
  btn.type = 'button';
  btn.className = 'icon-btn captures-btn';
  btn.setAttribute('aria-label', `Show captures of ${serverName}`);
  btn.title = `Show captures of ${serverName}`;
  markPopoverTrigger(btn);
  btn.innerHTML = '<svg width="13" height="13"' + GLYPH_ATTRS
    + '<path d="M5 22V3"/><path d="M5 4h13l-3.5 4.5L18 13H5z" fill="currentColor" fill-opacity=".35"/></svg>';
  popoverMatches.set(btn, match);
  btn.addEventListener('click', (e) => {
    e.stopPropagation();
    openCaptures(btn, serverName);
  });
  return btn;
}

// js/captures.js draws it, read on the first tap.
function openCaptures(btn, serverName) {
  openFollowed(btn, `${serverName} captures`, (popover, shown) => {
    popover.classList.add('captures');
    popHeader(popover, `${serverName} · Captures`);
    let fill = (box) => box.appendChild(popNote('Loading…'));
    let body = shown;
    const draw = popBody(popover, shown, (box, match) => fill(box, match));
    const become = (next) => {
      fill = next;
      if (popover.isConnected) { draw(body); positionPopover(popover, btn); }
    };
    // The count can move with no newer body (paintTakenCounts, js/standings.js).
    popover.capturesAgain = () => redrawInPlace(popover, btn, () => draw(body));
    readLate('js/captures.js', 'css/captures.css').then(() => become(showCaptures))
      .catch((e) => become((box) => box.appendChild(popNote(lateSays(e)))));
    return (next) => { body = next; draw(next); };
  });
}

// Which skirmish block the match is in, and how far through it (blocks are two hours
// from the match start; the server's clock, as the match's times are). The running
// block can sit beside finished ones, so the last entry is not always a whole.
function skirmishProgress(match, at = Date.now() - ownClockLead) {
  const start = Date.parse(match.start_time);
  if (!Number.isFinite(start)) return null;
  const end = Date.parse(match.end_time);
  const now = Math.min(at, Number.isFinite(end) ? end : Infinity);
  const hours = (now - start) / 3600000;
  if (!(hours >= 0)) return null;
  return { index: Math.floor(hours / 2) + 1, fraction: (hours % 2) / 2 };
}

function getSkirmishSeries(match, color) {
  if (!Array.isArray(match.skirmishes)) return [];
  return match.skirmishes.map((s) => Number(s?.scores?.[color] ?? 0));
}

const BLOCK_MS = 2 * 3600000;
const WEEK_BLOCKS = 84;
// The whole minutes gone of a block. Counted in ms: the fraction of an exact minute can fall a hair short of it.
const blockMinute = (fraction) => Math.floor(Math.round(fraction * BLOCK_MS) / 60000);
const FIRST_BLOCK_PLAYING = 'First block of the week is still being played.';

// How far the match's blocks go: `finished` of `total` are over, `live` when one is being played, and `missing` says what
// of that one the game does not give. `minute`: the data's own in that block, 0 unless well behind the clock.
function weekBlocks(match) {
  const progress = skirmishProgress(match);
  const startMs = Date.parse(match.start_time);
  const total = Array.isArray(match.skirmishes) ? match.skirmishes.length : 0;
  // The last block is usually still being played, so plotting it would end every chart
  // in a cliff: it is left off the line and reported underneath. Whether a block is
  // being played and whether its score is published are different questions.
  const live = matchIsLive(match) && progress && progress.index >= total && progress.fraction > 0;
  const scored = live && progress.index === total;
  // The clock can be a block ahead of the body (the API may freeze a match), leaving the
  // last entry cut off midway. It counts as finished only if the body's own time (when
  // this page saw the score rise) is past its end; unknown (0) trusts it. A body that
  // rose within HUD_STALE_MS is the API running behind the turn, not stopped. The week's
  // last block has no later body to come, so its score stands.
  const lastEnd = startMs + total * BLOCK_MS;
  const dataAt = matchScoreRoseAt(match.id);
  const stalled = !!progress && total >= 1 && total < WEEK_BLOCKS && progress.index > total
    && dataAt > 0 && dataAt <= lastEnd && steadyNow() - dataAt > HUD_STALE_MS;
  let missing = '';
  // The clock is ours, the score is theirs: say whose delay the gap is.
  if (live && stalled) missing = `The game's data stopped partway through block ${total}`;
  else if (live && !scored) missing = "ArenaNet hasn't published this block yet";
  // The points are the body's, possibly behind the clock: past the corner's margin they are told by its own minute. A
  // body from before this block has none.
  const read = live && dataAt > 0 ? skirmishProgress(match, dataAt) : null;
  const behind = read && read.index === progress.index
    && Math.round((progress.fraction - read.fraction) * BLOCK_MS) > HUD_STALE_MS;
  const minute = behind ? Math.round(read.fraction * 120) : 0;
  return { progress, startMs, total, live, scored, minute, missing, finished: scored || stalled ? total - 1 : total };
}

const skirmishTabs = (shown, onPick) => popTabs('skirmish', 'Skirmish score', [['total', 'Total'], ['map', 'By map']], shown, onPick);
// Two tabs, `names` [[name, text], ...], the panel they switch and a line beside them; `id` begins their ids.
// A pick redraws the popover, so its click stops here: with its target gone, the document would take it for a click
// outside and close.
function popTabs(id, label, names, shown, onPick) {
  const row = document.createElement('div');
  row.className = 'pop-tabs-row';
  const list = document.createElement('div');
  list.className = 'pop-tabs';
  list.setAttribute('role', 'tablist');
  list.setAttribute('aria-label', label);
  const panel = document.createElement('div');
  panel.id = `${id}Panel`;
  panel.setAttribute('role', 'tabpanel');
  const count = popCell('trend-count');
  count.setAttribute('role', 'status');

  const tabs = names.map(([name, text]) => {
    const tab = document.createElement('button');
    tab.type = 'button';
    tab.id = `${id}Tab-${name}`;
    tab.textContent = text;
    tab.setAttribute('role', 'tab');
    tab.setAttribute('aria-controls', panel.id);
    tab.addEventListener('click', (e) => {
      e.stopPropagation();
      if (name !== api.shown) onPick(name);
    });
    list.appendChild(tab);
    return { name, tab };
  });
  list.addEventListener('keydown', (e) => {
    if (!['ArrowLeft', 'ArrowRight'].includes(e.key)) return;
    e.preventDefault();
    const other = tabs.find((t) => t.name !== api.shown);
    other.tab.focus({ preventScroll: true });
    onPick(other.name);
  });
  const api = {
    row, panel, count,
    show(name) {
      api.shown = name;
      for (const t of tabs) {
        const on = t.name === name;
        t.tab.className = `pop-tab${on ? ' is-on' : ''}`;
        t.tab.setAttribute('aria-selected', String(on));
        t.tab.tabIndex = on ? 0 : -1;
        if (on) panel.setAttribute('aria-labelledby', t.tab.id);
      }
    },
  };
  api.show(shown);
  row.append(list, count);
  return api;
}

// A script and its sheet, read on the first tap that needs them. The next tap asks again only for the one that failed: a
// script asked for twice runs twice, and its names are declared already.
const lateFiles = new Map(); // file -> promise
function readLate(...files) {
  return Promise.all(files.map((file) => {
    if (!lateFiles.has(file)) {
      const got = new Promise((done, lost) => {
        if (file.endsWith('.js')) { loadLater(file, done, lost); return; }
        const link = Object.assign(document.createElement('link'), { rel: 'stylesheet', href: file, onload: done });
        link.onerror = () => { link.remove(); lost(); };
        document.head.appendChild(link);
      });
      got.catch(() => lateFiles.delete(file));
      lateFiles.set(file, got);
    }
    return lateFiles.get(file);
  }));
}
// What a window says when its late file failed it. With no error the file, or its numbers, did not come: the next tap asks
// again. An error is from a file that came and does not fit this page, opened before a deploy: no tap mends that.
const lateSays = (e) => (e ? "Part of the page didn't load. Reload to fix it." : "Couldn't load, try again");
const readByMap = () => readLate('js/by-map.js', 'css/by-map.css');

// The chart's scale, from 0 to the first round step at or above the peak.
function trendAxis(peak) {
  const step = [1000, 2000, 5000, 10000].find((s) => peak / s <= 4) || 20000;
  return { step, top: Math.max(1, Math.ceil(peak / step)) * step };
}

// Day and hours of a finished block, in the visitor's zone; the minutes only where the zone's offset gives some.
function blockHours(startMs, index) {
  const from = new Date(startMs + index * BLOCK_MS);
  const hour = (d) => d.toLocaleTimeString('en-US',
    d.getMinutes() ? { hour: 'numeric', minute: '2-digit' } : { hour: 'numeric' });
  return `${weekdayOf(from)} ${hour(from)}–${hour(new Date(from.getTime() + BLOCK_MS))}`;
}

function weekdayOf(date) {
  return date.toLocaleDateString('en-US', { weekday: 'short' });
}

// Where each day begins in the first `count` blocks, in blocks from the week's start: at the start, then at each
// midnight in the visitor's zone.
function dayMarks(startMs, count) {
  const marks = [];
  const day = new Date(startMs);
  for (let at = 0; at < count; at = (day.getTime() - startMs) / BLOCK_MS) {
    marks.push({ at, name: weekdayOf(day) });
    day.setHours(24, 0, 0, 0);
  }
  return marks;
}

// The finished blocks as three lines over the week. A block picked by pointer or arrows is marked on the lines, and
// the legend under them gives that block's points in place of the averages. Answers what draws other sides on the same
// chart, whose focus, gesture and picked block go on.
function buildTrendChart(box, color, startMs) {
  const svg = (tag) => document.createElementNS('http://www.w3.org/2000/svg', tag);
  const chart = svg('svg');
  chart.setAttribute('class', 'activity-chart');
  const plotted = svg('g');
  const mark = svg('g');
  // A finger down on a line would hold on to that line, and lose the drag when it is drawn again.
  for (const g of [plotted, mark]) g.setAttribute('pointer-events', 'none');
  chart.append(plotted, mark);
  const caption = document.createElement('div');
  caption.className = 'trend-caption';
  const legend = document.createElement('div');
  legend.className = 'trend-legend';
  box.replaceChildren(chart, caption, legend);

  const H = 118;
  const X0 = 30;
  const Y0 = 12;
  const Y1 = H - 18;
  let W, X1, count, top, sides, others, mine;
  let picked = null;
  const xOf = (i) => X0 + (i / (count - 1)) * (X1 - X0);
  const yOf = (v) => Y1 - (v / top) * (Y1 - Y0);
  const plot = (values) => values.map((v, i) => `${xOf(i).toFixed(1)},${yOf(v).toFixed(1)}`).join(' ');

  const draw = (next) => {
    sides = next;
    others = sides.filter((s) => s.color !== color);
    mine = sides.find((s) => s.color === color);
    count = mine.done.length;
    const axis = trendAxis(Math.max(...sides.flatMap((s) => s.done)));
    top = axis.top;
    // As wide as its box, so the text inside keeps its size at every width; where the width is not told, the drawing scales.
    W = chart.clientWidth || 396;
    X1 = W - 8;
    chart.setAttribute('viewBox', `0 0 ${W} ${H}`);
    chart.setAttribute('aria-valuemax', count);

    let markup = '';
    for (let v = 0; v <= top; v += axis.step) {
      const y = yOf(v);
      markup += `<line x1="${X0}" y1="${y.toFixed(1)}" x2="${X1}" y2="${y.toFixed(1)}" class="trend-grid"/>`
        + `<text x="${X0 - 7}" y="${(y + 3).toFixed(1)}" class="trend-scale" text-anchor="end">`
        + `${v ? `${v / 1000}k` : 0}</text>`;
    }
    dayMarks(startMs, count - 1).forEach((day, i, days) => {
      const x = xOf(day.at);
      if (i) markup += `<line x1="${x.toFixed(1)}" y1="${Y0}" x2="${x.toFixed(1)}" y2="${Y1}" class="trend-day"/>`;
      // A name with no room before the next mark, or the edge, is left out.
      if ((days[i + 1] ? xOf(days[i + 1].at) : W) - x > 24) {
        markup += `<text x="${(x + 3).toFixed(1)}" y="${Y1 + 13}" class="trend-scale">${day.name}</text>`;
      }
    });
    for (const side of others) {
      markup += `<polyline points="${plot(side.done)}" class="trend-line trend-line--${side.color}"/>`;
    }
    markup += `<polyline points="${plot(mine.done)}" class="activity-line activity-line--${color}"/>`
      + `<circle cx="${X1}" cy="${yOf(mine.done[count - 1]).toFixed(1)}" r="3.5" class="activity-dot activity-dot--${color}"/>`;
    plotted.innerHTML = markup;

    legend.replaceChildren(...sides.map((side) => {
      const item = document.createElement('span');
      item.className = `trend-legend-item${side.color === color ? ' is-mine' : ''}`;
      const dot = document.createElement('i');
      dot.className = `trend-legend-dot trend-legend-dot--${side.color}`;
      side.valueEl = document.createElement('b');
      side.valueEl.className = 'trend-legend-val';
      item.append(dot, side.name, side.valueEl);
      return item;
    }));
    show(picked < count ? picked : null);
  };

  const show = (index) => {
    picked = index;
    const reading = index !== null;
    const title = reading ? `Block ${index + 1} · ${blockHours(startMs, index)}` : 'Average per block';
    caption.textContent = title;
    caption.classList.toggle('is-read', reading);
    const said = sides.map((side) => {
      const text = withCommas(reading ? side.done[index] : side.average);
      side.valueEl.textContent = text;
      return `${side.name} ${text}`;
    });
    chart.setAttribute('aria-valuenow', reading ? index + 1 : count);
    chart.setAttribute('aria-valuetext', `${title}: ${said.join(', ')}`);
    if (!reading) { mark.innerHTML = ''; return; }
    const x = xOf(index).toFixed(1);
    mark.innerHTML = `<line x1="${x}" y1="${Y0}" x2="${x}" y2="${Y1}" class="trend-mark"/>`
      + [...others, mine].map((side) => `<circle cx="${x}" cy="${yOf(side.done[index]).toFixed(1)}" `
        + `r="${side === mine ? 4 : 3}" class="activity-dot activity-dot--${side.color}"/>`).join('');
  };

  chart.setAttribute('tabindex', '0');
  chart.setAttribute('role', 'slider');
  chart.setAttribute('aria-label', 'Block to read');
  chart.setAttribute('aria-valuemin', '1');
  const pick = (e) => {
    const box = chart.getBoundingClientRect();
    const x = ((e.clientX - box.left) / box.width) * W;
    const index = Math.round(((x - X0) / (X1 - X0)) * (count - 1));
    show(Math.max(0, Math.min(count - 1, index)));
  };
  chart.addEventListener('pointerdown', (e) => {
    pick(e);
    // A swipe gives no focus by itself, and without it a touch elsewhere would not take the reading down.
    chart.focus({ preventScroll: true, focusVisible: false });
  });
  chart.addEventListener('pointermove', pick);
  // A lifted finger leaves the block on show, to be read with nothing over it.
  chart.addEventListener('pointerleave', (e) => { if (e.pointerType !== 'touch') show(null); });
  // The browser took the touch to scroll.
  chart.addEventListener('pointercancel', () => show(null));
  chart.addEventListener('blur', () => show(null));
  chart.addEventListener('keydown', (e) => {
    const at = picked ?? count;
    const to = {
      ArrowLeft: at - 1, ArrowDown: at - 1, ArrowRight: at + 1, ArrowUp: at + 1, Home: 0, End: count - 1,
    }[e.key];
    if (to === undefined) return;
    e.preventDefault();
    show(Math.max(0, Math.min(count - 1, to)));
  });
  return draw;
}

const pointsByMinute = (minute) => `Points by minute ${minute}`;

// The block being played: how much of it is left, and the three sides by points. `minute`: the data's own, told when it
// is well behind the clock; `missing`: why there are no points to show. Answers what draws it again in the same box: a
// new dot would start its pulse over.
function buildLiveBlock(box, color) {
  const live = popCell('trend-live');
  const top = popCell('trend-live-top');
  const head = popCell('trend-live-head');
  const name = popCell('');
  head.append(popCell('trend-live-dot'), name);
  const left = popCell('trend-live-left');
  top.append(head, left);
  const time = popCell('trend-time');
  const fill = popCell('trend-time-fill');
  time.append(fill, popCell('trend-time-tick'), popCell('trend-time-tick'), popCell('trend-time-tick'));
  const points = document.createElement('div');
  live.append(top, time, points);
  box.replaceChildren(live);

  return (sides, { progress, minute, missing }) => {
    name.textContent = `Block ${progress.index} playing`;
    left.textContent = `${120 - blockMinute(progress.fraction)} min left`;
    fill.style.width = `${progress.fraction * 100}%`;
    points.textContent = '';
    if (missing) {
      points.appendChild(popCell('trend-live-text', missing));
      return;
    }
    if (minute) points.appendChild(popCell('trend-live-text', pointsByMinute(minute)));
    const ranked = [...sides].sort((a, b) => b.running - a.running);
    for (const side of ranked) {
      const row = popCell(`trend-race${side.color === color ? ' is-mine' : ''}`);
      const track = popCell('pop-bar-track');
      const bar = popCell(`pop-bar-fill own-${side.color}`);
      bar.style.width = `${(side.running / (ranked[0].running || 1)) * 100}%`;
      track.appendChild(bar);
      const who = popCell('trend-race-name', side.name);
      who.title = side.name;
      row.append(who, track, popCell('trend-race-val', withCommas(side.running)));
      points.appendChild(row);
    }
  };
}

// The side's points of the week on each map. Without all four maps, or before the first point, the shares would mean
// nothing, so there is no table.
function appendWeekByMap(popover, match, color) {
  const byType = new Map((Array.isArray(match.maps) ? match.maps : []).map((m) => [m.type, m.scores?.[color]]));
  const values = MAP_ORDER.map((type) => Number(byType.get(type)));
  const sum = values.reduce((a, b) => a + b, 0);
  if (!(sum > 0)) return;
  const best = Math.max(...values);
  popover.appendChild(popSection('This week by map',
    [popCell('pop-bar-value', 'Points'), popCell('pop-bar-pct', 'Share')]));
  MAP_ORDER.forEach((type, i) => {
    popover.appendChild(popBarRow(MAP_LABELS[type], MAP_LABEL_CLASS[type], values[i] / best,
      withCommas(values[i]), `${Math.round((values[i] / sum) * 100)}%`, `own-${color}`));
  });
  popover.appendChild(popBarTotal('Total', null, withCommas(sum)));
}

// The three figures over the tabs. Drawable: the chart needs two finished blocks, the figures one, the running-block
// band none.
function trendFigures({ done, average }) {
  const finished = done.length;
  const figures = document.createElement('div');
  figures.className = 'pop-figures pop-figures--three';
  const fLast = popFigure('Last block', withCommas(done[finished - 1]));
  fLast.title = 'The most recent block that has finished — not the one being played now.';
  // With one finished block, average and peak would report the same score under labels
  // promising a comparison, so they hold a dash.
  const comparable = finished >= 2;
  const waiting = 'Needs two finished blocks to mean anything. There is one so far.';
  const fAvg = popFigure('Average', comparable ? withCommas(average) : '—');
  fAvg.title = comparable
    ? `Mean score across the ${finished} finished blocks this week.`
    : waiting;
  const fPeak = popFigure('Peak',
    comparable ? withCommas(Math.max(...done)) : '—');
  fPeak.title = comparable ? 'The best single block this week.' : waiting;
  figures.append(fLast, fAvg, fPeak);
  return figures;
}

function renderSkirmishTrendPopoverContent(popover, serverName, match, color, btn) {
  popover.textContent = '';
  popHeader(popover, `${serverName} · Skirmish score`);

  let said = '';
  const tabs = skirmishTabs('total', (name) => {
    tabs.show(name);
    tabs.count.textContent = name === 'map' ? 'Loading…' : said;
    if (name !== 'map') return;
    // Gone back to Total, or the popover closed, while the files were on their way.
    const waiting = () => tabs.row.isConnected && tabs.shown === 'map';
    // The catch is showScoreByMap's too: a page from before a deploy can get a by-map.js it does not fit.
    readByMap().then(() => { if (waiting()) showScoreByMap(popover, btn, serverName, color); }).catch((e) => {
      if (!waiting()) return;
      tabs.show('total');
      tabs.count.textContent = lateSays(e);
    });
  });
  const [figuresBox, chartBox, liveBox, mapsBox] = Array.from({ length: 4 }, () => document.createElement('div'));
  tabs.panel.append(chartBox, liveBox, mapsBox);
  popover.append(figuresBox, tabs.row, tabs.panel);

  let drawChart = null;
  let drawLive = null;
  const draw = (body) => {
    const week = weekBlocks(body);
    const { finished } = week;
    // All three sides: a dip alone could be this server losing ground or all three going quiet.
    const sides = COLORS.map((c) => {
      const teamId = matchTeamId(body, c);
      const series = getSkirmishSeries(body, c);
      const done = series.slice(0, finished);
      return {
        color: c, name: teamId ? getTeamName(teamId) : c, done,
        average: Math.round(done.reduce((a, b) => a + b, 0) / (finished || 1)),
        running: series[week.total - 1],
      };
    });

    figuresBox.replaceChildren(...(finished ? [trendFigures(sides.find((x) => x.color === color))] : []));

    const before = said;
    said = finished >= 2 ? `${finished} of ${WEEK_BLOCKS} blocks` : '';
    // By map's "Loading…" and its failure stay.
    if (said !== before && tabs.count.textContent === before) tabs.count.textContent = said;

    if (finished >= 2) {
      drawChart ||= buildTrendChart(chartBox, color, week.startMs);
      drawChart(sides);
    } else {
      drawChart = null;
      chartBox.replaceChildren(hintLine(finished === 1
        ? 'Only one block done so far. The chart shows up once there are two.'
        : FIRST_BLOCK_PLAYING));
    }

    if (week.live) {
      drawLive ||= buildLiveBlock(liveBox, color);
      drawLive(sides, week);
    } else {
      drawLive = null;
      liveBox.replaceChildren();
    }

    mapsBox.textContent = '';
    appendWeekByMap(mapsBox, body, color);
  };
  draw(match);
  followPopover(btn, match, (body) => redrawInPlace(popover, btn, () => draw(body)));
}

function buildSkirmishTrendButton(serverName, match, color) {
  const btn = document.createElement('button');
  btn.type = 'button';
  btn.className = 'icon-btn activity-btn';
  btn.setAttribute('aria-label', `Show skirmish score trend for ${serverName}`);
  btn.title = `Show skirmish score trend for ${serverName}`;
  markPopoverTrigger(btn);
  btn.innerHTML = '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg">' +
    '<path d="M3 17 L9 10 L14 14 L21 5" stroke="currentColor" stroke-width="2.2" ' +
    'stroke-linecap="round" stroke-linejoin="round"/></svg>';
  popoverMatches.set(btn, match);
  btn.addEventListener('click', (e) => {
    e.stopPropagation();
    openPopover(btn, `${serverName} skirmish score trend`, (popover) => {
      renderSkirmishTrendPopoverContent(popover, serverName, newestForPopover(btn), color, btn);
    }, 'info-popover--trend');
  });
  return btn;
}

function renderActivityInfoPopoverContent(popover, serverName, match, color, btn) {
  popover.textContent = '';
  popHeader(popover, `${serverName} · Activity`);
  let shown = match;
  const tabs = popTabs('activity', 'Activity', [['week', 'Week'], ['hour', 'By hour']], 'week', (name) => {
    tabs.show(name);
    // At least as tall as Week, or the tabs would leave the finger.
    tabs.panel.style.minHeight = name === 'week' ? '' : `${tabs.panel.offsetHeight}px`;
    if (name === 'week') { redrawInPlace(popover, btn, () => draw(shown)); return; }
    const wait = hintLine('Loading…');
    fill(wait);
    readLate('js/by-hour.js', 'css/by-hour.css').then(() => showByHour(shown))
      .catch((e) => {
        // So that a tap on the same tab asks again.
        if (wait.isConnected) tabs.shown = '';
        return hintLine(lateSays(e));
      })
      .then((side) => { if (wait.isConnected) redrawInPlace(popover, btn, () => fill(side)); });
  });
  tabs.panel.classList.add('pop-kd-panel');
  const fill = (side) => {
    tabs.panel.replaceChildren(side);
    tabs.panel.classList.toggle('is-none', side.className === 'hint');
  };
  const draw = (body) => {
    shown = body;
    if (tabs.shown !== 'week') return;
    const week = document.createElement('div');
    appendActivity(week, body, color);
    fill(week);
  };
  popover.append(tabs.row, tabs.panel);
  draw(match);
  return draw;
}

function appendActivity(box, match, color) {
  const kills = Number(match.kills?.[color] ?? 0);
  const deaths = Number(match.deaths?.[color] ?? 0);

  const figures = document.createElement('div');
  figures.className = 'pop-figures pop-figures--three';
  figures.appendChild(popFigure('Kills', withCommas(kills)));
  figures.appendChild(popFigure('Deaths', withCommas(deaths)));
  figures.appendChild(popFigure('Activity', withCommas(kills + deaths)));
  box.appendChild(figures);

  const sides = COLORS.map((c) => ({
    color: c,
    total: Number(match.kills?.[c] ?? 0) + Number(match.deaths?.[c] ?? 0),
  }));
  const top = Math.max(...sides.map((x) => x.total)) || 1;
  const all = sides.reduce((a, x) => a + x.total, 0);

  box.appendChild(popSection('Against the tier',
    [popCell('pop-bar-value', 'Activity'), popCell('pop-bar-pct', 'Share')]));
  for (const side of sides) {
    const teamId = matchTeamId(match, side.color);
    const row = popBarRow(teamId ? getTeamName(teamId) : side.color, 'pop-bar-label--wide',
      side.total / top, withCommas(side.total),
      `${Math.round((side.total / (all || 1)) * 100)}%`, `own-${side.color}`);
    if (side.color === color) row.classList.add('is-mine');
    box.appendChild(row);
  }
  // "Tier total", not "Total": the cards above are one side's.
  box.appendChild(popBarTotal('Tier total', 'pop-bar-label--wide',
    withCommas(all)));

  box.appendChild(popNote('Activity is kills + deaths this week — how much fighting there '
    + 'was, not who won it; the K/D beside it says that.'));
}


function buildActivityInfoButton(serverName, match, color) {
  const btn = document.createElement('button');
  btn.type = 'button';
  btn.className = 'icon-btn activity-info-btn';
  btn.setAttribute('aria-label', `What is Activity for ${serverName}?`);
  btn.title = `What is Activity for ${serverName}?`;
  markPopoverTrigger(btn);
  btn.innerHTML = '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" ' +
    'stroke-width="2" stroke-linecap="round" stroke-linejoin="round" xmlns="http://www.w3.org/2000/svg">' +
    '<path d="M13 2 L4 14 h6 l-1 8 l9 -12 h-6 Z"/></svg>';
  popoverMatches.set(btn, match);
  btn.addEventListener('click', (e) => {
    e.stopPropagation();
    openFollowed(btn, `What Activity means for ${serverName}`,
      (popover, shown) => renderActivityInfoPopoverContent(popover, serverName, shown, color, btn));
  });
  return btn;
}

