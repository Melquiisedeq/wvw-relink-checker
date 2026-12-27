'use strict';
// Stat popovers: K/D by map, the skirmish score trend chart, and what Activity means (pieces from popover-parts.js).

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

function renderMapKdPopoverContent(popover, serverName, match, color) {
  popover.textContent = '';
  popHeader(popover, `${serverName} · K/D by map`);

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
  popover.appendChild(figures);

  // One row per map: the bar says where the fighting was, the numbers how it went
  // (a K/D alone hides a 2.0 over six fights versus six hundred).
  popover.appendChild(popSection('Where the fighting was', [kdHeadCells()]));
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
        + `${Math.round(share * 100)}% of this side's week`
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
    popover.appendChild(row);
  }

  popover.appendChild(popNote('The bar is how much of this week\u2019s fighting happened on '
    + 'each map, so it shows where the war actually is. The K/D beside it says how that '
    + 'fighting went: above 1.00 means more kills than deaths there.'));
}

// Until patchStandingSide writes a new score into the card, the button opens with the match it was built with.
const popoverMatches = new WeakMap(); // button -> match
function rebindPopoverMatch(btn, match) {
  if (btn) popoverMatches.set(btn, match);
  if (typeof labMatchSeen === 'function') labMatchSeen(match);   // LAB (never merged)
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
    openPopover(btn, `${serverName} K/D by map`, (popover) => {
      renderMapKdPopoverContent(popover, serverName, popoverMatches.get(btn), color);
    }, 'info-popover--data');
  });
  return btn;
}

// How far into a block the projection may start: an early estimate lands far too low.
const LIVE_PROJECT_AFTER = 0.375;  // 45 of the 120 minutes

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

function renderSkirmishTrendPopoverContent(popover, serverName, match, color) {
  labTrend = { popover, name: serverName, match, color };
  popover.textContent = '';
  popover.classList.add('aj');
  popHeader(popover, `${serverName} · Skirmish score`);

  // All three sides: a dip alone could be this server losing ground or all three going quiet.
  const progress = skirmishProgress(match);
  const sides = COLORS.map((c) => ({ color: c, series: getSkirmishSeries(match, c) }));
  const total = sides[0].series.length;

  // The last block is usually still being played, so plotting it would end every chart
  // in a cliff: it is left off the line and reported underneath. Whether a block is
  // being played and whether its score is published are different questions.
  const live = progress && progress.index >= total && progress.fraction > 0;
  const scored = live && progress.index === total;
  // The clock can be a block ahead of the body (the API may freeze a match), leaving the
  // last entry cut off midway. It counts as finished only if the body's own time (when
  // this page saw the score rise) is past its end; unknown (0) trusts it. A body that
  // rose within HUD_STALE_MS is the API running behind the turn, not stopped.
  const lastEnd = Date.parse(match.start_time) + total * 2 * 3600000;
  const dataAt = matchScoreRoseAt(match.id);
  const stalled = !!progress && total >= 1 && progress.index > total
    && dataAt > 0 && dataAt <= lastEnd && steadyNow() - dataAt > HUD_STALE_MS;
  const cut = scored || stalled ? total - 1 : total;
  // The score is the body's, possibly behind the clock: the pace divides by how far into
  // the block the body was. A body from before this block is at the start; the clock's
  // fraction caps it.
  const dp = live && dataAt > 0 ? skirmishProgress(match, dataAt) : null;
  let dataFraction = progress ? progress.fraction : 0;
  if (dp) dataFraction = dp.index < progress.index ? 0 : Math.min(dp.fraction, progress.fraction);
  for (const side of sides) side.done = side.series.slice(0, cut);

  const mine = sides.find((x) => x.color === color);
  if (!mine) return;

  // Drawable: the chart needs two finished blocks, the figures one, the running-block band none.
  const finished = mine.done.length;

  if (finished >= 1) {
    const avg = Math.round(mine.done.reduce((a, b) => a + b, 0) / mine.done.length);
    const figures = document.createElement('div');
    figures.className = 'pop-figures pop-figures--three';
    const fLast = popFigure('Last block', withCommas(mine.done[mine.done.length - 1]));
    fLast.title = 'The most recent block that has finished — not the one being played now.';
    // With one finished block, average and peak would report the same score under labels
    // promising a comparison, so they hold a dash.
    const comparable = finished >= 2;
    const waiting = 'Needs two finished blocks to mean anything. There is one so far.';
    const fAvg = popFigure('Average', comparable ? withCommas(avg) : '—');
    fAvg.title = comparable
      ? `Mean score across the ${finished} finished blocks this week.`
      : waiting;
    const fPeak = popFigure('Peak',
      comparable ? withCommas(Math.max(...mine.done)) : '—');
    fPeak.title = comparable ? 'The best single block this week.' : waiting;
    figures.appendChild(fLast);
    figures.appendChild(fAvg);
    figures.appendChild(fPeak);
    popover.appendChild(figures);
  }

  if (finished >= 2) {
    let min = Infinity;
    let max = -Infinity;
    for (const side of sides) {
      for (const v of side.done) {
        if (v < min) min = v;
        if (v > max) max = v;
      }
    }

    const adj = true;
    const W = adj ? (innerWidth <= 520 ? 300 : 396) : 380;
    const H = 118;
    const X0 = adj ? 30 : 50;
    const X1 = W - 8;
    const Y0 = 12;
    const Y1 = H - 18;
    if (adj) { const u = [1000, 2000, 5000, 10000].find((k) => max / k <= 4) || 20000; max = Math.ceil(max / u) * u; min = 0; }
    const range = max - min || 1;
    const plot = (values) => values
      .map((v, i) => {
        const x = X0 + (i / (values.length - 1)) * (X1 - X0);
        const y = Y1 - ((v - min) / range) * (Y1 - Y0);
        return `${x.toFixed(1)},${y.toFixed(1)}`;
      })
      .join(' ');

    const chart = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    chart.setAttribute('viewBox', `0 0 ${W} ${H}`);
    chart.setAttribute('class', 'activity-chart');
    let markup = '';
    for (const [value, y] of [[max, Y0], [Math.round((max + min) / 2), (Y0 + Y1) / 2], [min, Y1]]) {
      markup += `<line x1="${X0}" y1="${y}" x2="${X1}" y2="${y}" class="trend-grid"/>`
        + `<text x="${X0 - 7}" y="${(y + 3).toFixed(1)}" class="trend-scale" text-anchor="end">`
        + `${adj ? (value ? `${+(value / 1000).toFixed(1)}k` : 0) : withCommas(value)}</text>`;
    }
    // A day is 12 blocks; day ticks let the eye place points in time.
    const BLOCKS_PER_DAY = 12;
    if (adj) {
      const at = (b) => X0 + (b / (mine.done.length - 1)) * (X1 - X0);
      for (let b = 0; b < mine.done.length; b += BLOCKS_PER_DAY) {
        if (b) markup += `<line x1="${at(b).toFixed(1)}" y1="${Y0}" x2="${at(b).toFixed(1)}" y2="${Y1}" class="trend-day"/>`;
        if (at(b) + 18 < W) markup += `<text x="${(at(b) + 3).toFixed(1)}" y="${Y1 + 13}" class="trend-scale trend-day-label">${mkDay(Date.parse(match.start_time), b + 1)}</text>`;
      }
    } else for (let b = BLOCKS_PER_DAY; b < mine.done.length; b += BLOCKS_PER_DAY) {
      const x = (X0 + ((b - 1) / (mine.done.length - 1)) * (X1 - X0)).toFixed(1);
      markup += `<line x1="${x}" y1="${Y0}" x2="${x}" y2="${Y1}" class="trend-day"/>`
        + `<text x="${x}" y="${Y1 + 12}" class="trend-scale trend-day-label" `
        + `text-anchor="middle">${b / BLOCKS_PER_DAY}d</text>`;
    }
    for (const side of sides) {
      if (side.color === color) continue;
      markup += `<polyline points="${plot(side.done)}" class="trend-line trend-line--${side.color}"/>`;
    }
    if (labPrefs.area) markup += `<defs><linearGradient id="aj-shade" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="var(--${color})" stop-opacity=".32"/><stop offset="1" stop-color="var(--${color})" stop-opacity="0"/></linearGradient></defs><polygon points="${X0},${Y1} ${plot(mine.done)} ${X1},${Y1}" fill="url(#aj-shade)"/>`;
    markup += `<polyline points="${plot(mine.done)}" class="activity-line activity-line--${color}"/>`;
    const lastX = X1;
    const lastY = Y1 - ((mine.done[mine.done.length - 1] - min) / range) * (Y1 - Y0);
    markup += `<circle cx="${lastX}" cy="${lastY.toFixed(1)}" r="3.5" class="activity-dot activity-dot--${color}"/>`;
    chart.innerHTML = markup;
    if (adj) popover.appendChild(ajTitle(match, color));
    popover.appendChild(chart);

    // The right-hand label is about the week, not the block being played.
    const hoursIn = progress ? (progress.index - 1) * 2 + progress.fraction * 2 : cut * 2;
    const weekPct = Math.min(100, Math.round((hoursIn / 168) * 100));
    const axis = document.createElement('div');
    axis.className = 'activity-axis';
    // Counted as blocks finished, not "block N", which would contradict the band's "Block 65".
    axis.innerHTML = '<span>Reset</span>'
      + `<span title="The chart plots finished blocks only. ${cut} of the week's 84 have `
      + `ended; the one being played is reported below.">`
      + `${cut} of 84 finished · week ${weekPct}%</span>`;
    axis.firstChild.remove(); axis.firstChild.textContent = `${cut} of 84 blocks`;
    popover.querySelector('.aj-title').append(axis);

    const legend = document.createElement('div');
    legend.className = 'trend-legend';
    for (const side of sides) {
      const teamId = matchTeamId(match, side.color);
      const item = document.createElement('span');
      item.className = `trend-legend-item${side.color === color ? ' is-mine' : ''}`;
      const dot = document.createElement('i');
      dot.className = `trend-legend-dot trend-legend-dot--${side.color}`;
      item.appendChild(dot);
      item.appendChild(document.createTextNode(teamId ? getTeamName(teamId) : side.color));
      const sideAvg = Math.round(side.done.reduce((a, b) => a + b, 0) / side.done.length);
      const val = document.createElement('b');
      val.className = 'trend-legend-val';
      val.textContent = withCommas(sideAvg);
      item.appendChild(val);
      item.title = 'Average score per finished block this week';
      legend.appendChild(item);
    }
    if (adj) { popover.appendChild(labEl('div', 'aj-cap', AJ_AVG)); }
    popover.appendChild(legend);
    if (adj) ajRead(popover, chart, legend, { sides, color, start: Date.parse(match.start_time), n: mine.done.length, X0, X1, Y0, Y1, W, H, min, range });
  } else {
    const why = hintLine(finished === 1
      ? 'Only one block done so far. The chart shows up once there are two.'
      : 'First block of the week is still being played.');
    popover.appendChild(why);
  }

  if (live) {
    // A pace, not a total, which would invite an unfair comparison with finished blocks;
    // in minutes, as a percentage beside "block 64" is read as the week.
    const mins = Math.round(progress.fraction * 120);
    const running = scored ? mine.series[total - 1] : null;
    const now = document.createElement('div');
    now.className = 'trend-live';
    now.title = 'This 2-hour block is still being played: compare the projection, not the score. '
      + 'Projections start at minute 45.';
    const head = document.createElement('span');
    head.className = 'trend-live-head';
    head.innerHTML = `<i class="trend-live-dot"></i>Block ${progress.index} playing · `
      + `${mins} of 120 min`;
    const body = document.createElement('span');
    // A body older than the corner's margin is told by its own minute, so score, minute
    // and projection describe one instant; one from before this block keeps "so far".
    const minute = Math.round(dataFraction * 120);
    const told = minute > 0
      && Math.round((progress.fraction - dataFraction) * 120 * 60000) > HUD_STALE_MS;
    const when = told ? `by minute ${minute}` : 'so far';
    if (running === null) {
      // The clock is ours, the score is theirs: say whose delay the gap is.
      body.textContent = stalled
        ? `The game's data stopped partway through block ${total}`
        : "ArenaNet hasn't published this block yet";
    } else if (dataFraction >= LIVE_PROJECT_AFTER) {
      // Two segments: the projection is read against the Average card; early in a week the pace stands alone.
      body.innerHTML = `<b>${withCommas(running)}</b> ${when} · on pace for `
        + `<b>${withCommas(told ? Math.round(running * 120 / minute) : Math.round(running / dataFraction))}</b>`;
    } else {
      body.innerHTML = `<b>${withCommas(running)}</b> ${when} · too early to project`;
    }
    if (adjOn) ajLive(now, { progress, running, body, sides, total, color, match, dataFraction });
    else { now.appendChild(head); now.appendChild(body); }
    popover.appendChild(now);
  }

  // Where the last finished block's points came from (a side level on the total may get
  // all of it from one borderland); the running block stands in when nothing has finished.
  const liveOnly = cut < 1 && scored;
  const block = match.skirmishes[(liveOnly ? total : cut) - 1];
  const mapScores = (block || {}).map_scores;
  if (Array.isArray(mapScores) && mapScores.length) {
    const byType = new Map(mapScores.map((x) => [x.type, x.scores]));
    const values = MAP_ORDER.map((t) => Number(byType.get(t)?.[color] ?? 0));
    const top = Math.max(...values) || 1;
    const sum = values.reduce((a, b) => a + b, 0);

    if (true) popover.append(labEl('div', 'aj-cap aj-cap--maps', liveOnly ? 'This block by map' : 'Last block by map'), ajMaps(byType, match));
    else {
    popover.appendChild(popSection(
      liveOnly ? 'This block by map' : 'Last block by map',
      [popCell('pop-bar-value', 'Points'), popCell('pop-bar-pct', 'Share')]));
    MAP_ORDER.forEach((type, i) => {
      popover.appendChild(popBarRow(MAP_LABELS[type], MAP_LABEL_CLASS[type],
        values[i] / top, withCommas(values[i]),
        `${Math.round((values[i] / (sum || 1)) * 100)}%`, `own-${color}`));
    });
    popover.appendChild(popBarTotal('Total', null, withCommas(sum)));
    }
  }

  // The last sentence is about the chart, so it goes only where the chart went.
  if (match) return;
  const note = 'Skirmish score is the war score earned in a 2-hour block, from objectives '
    + 'taken, upgraded and defended, and from kills.';
  popover.appendChild(popNote(
    finished >= 2 ? `${note} The chart shows finished blocks only.` : note));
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
      renderSkirmishTrendPopoverContent(popover, serverName, popoverMatches.get(btn), color);
    }, 'info-popover--trend');
  });
  return btn;
}

function renderActivityInfoPopoverContent(popover, serverName, match, color) {
  popover.textContent = '';
  popHeader(popover, `${serverName} · Activity`);

  const kills = Number(match.kills?.[color] ?? 0);
  const deaths = Number(match.deaths?.[color] ?? 0);

  const figures = document.createElement('div');
  figures.className = 'pop-figures pop-figures--three';
  figures.appendChild(popFigure('Kills', withCommas(kills)));
  figures.appendChild(popFigure('Deaths', withCommas(deaths)));
  figures.appendChild(popFigure('Activity', withCommas(kills + deaths)));
  popover.appendChild(figures);

  const sides = COLORS.map((c) => ({
    color: c,
    total: Number(match.kills?.[c] ?? 0) + Number(match.deaths?.[c] ?? 0),
  }));
  const top = Math.max(...sides.map((x) => x.total)) || 1;
  const all = sides.reduce((a, x) => a + x.total, 0);

  popover.appendChild(popSection('Against the tier',
    [popCell('pop-bar-value', 'Activity'), popCell('pop-bar-pct', 'Share')]));
  for (const side of sides) {
    const teamId = matchTeamId(match, side.color);
    const row = popBarRow(teamId ? getTeamName(teamId) : side.color, 'pop-bar-label--wide',
      side.total / top, withCommas(side.total),
      `${Math.round((side.total / (all || 1)) * 100)}%`, `own-${side.color}`);
    if (side.color === color) row.classList.add('is-mine');
    popover.appendChild(row);
  }
  // "Tier total", not "Total": the cards above are one side's.
  popover.appendChild(popBarTotal('Tier total', 'pop-bar-label--wide',
    withCommas(all)));

  popover.appendChild(popNote('Activity is kills + deaths this week — how much fighting there '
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
    openPopover(btn, `What Activity means for ${serverName}`, (popover) => {
      renderActivityInfoPopoverContent(popover, serverName, popoverMatches.get(btn), color);
    }, 'info-popover--data');
  });
  return btn;
}


// ==== AJUSTES (lab) ====
const adjOn = true;
const AJ_AVG = 'Average per block';
const ajHour = (t) => new Date(t).toLocaleTimeString('en-US', { hour: 'numeric' });
function ajTitle(match, color) {
  const row = labEl('div', `aj-title aj-title--tabs aj-tabs--${labPrefs.tab}`); const trigger = activeTrigger;
  row.append(...ajTabs(false, (e) => { e.stopPropagation(); openByMap(trigger, match, color); }));
  return row;
}
// The two views of the week, on the pop-over and on the chart by map.
function ajTabs(byMap, go) {
  const box = labEl('div', 'aj-tabs');
  for (const [t, on] of [['Total', !byMap], ['By map', byMap]]) {
    const b = labEl('button', `${labPrefs.tab === 'site' ? 'wvw-subtab' : 'aj-tab'}${on ? ' is-active' : ''}`, t); b.type = 'button'; b.setAttribute('aria-pressed', on);
    if (!on) b.addEventListener('click', go); box.append(b);
  }
  return [box];
}
// A finger or the pointer over the chart reads one block: the line, a dot per team, and the legend's numbers.
function ajRead(popover, chart, legend, o) {
  const cap = popover.querySelector('.aj-cap'); const vals = [...legend.querySelectorAll('.trend-legend-val')]; const avg = vals.map((v) => v.textContent);
  const NS = 'http://www.w3.org/2000/svg'; const g = document.createElementNS(NS, 'g'); g.setAttribute('class', 'aj-mark'); g.style.display = 'none';
  g.innerHTML = `<line y1="${o.Y0}" y2="${o.Y1}" class="aj-line"/>` + [...o.sides].sort((a, b) => (a.color === o.color) - (b.color === o.color)).map((s) => `<circle r="${s.color === o.color ? 4 : 3}" class="activity-dot activity-dot--${s.color}" data-c="${s.color}"/>`).join('');
  chart.appendChild(g);
  chart.tabIndex = 0; chart.setAttribute('role', 'slider'); chart.setAttribute('aria-label', 'Block to read'); chart.setAttribute('aria-valuemin', 1); chart.setAttribute('aria-valuemax', o.n);
  let at = null;
  const show = (i) => {
    at = i; g.style.display = i === null ? 'none' : ''; cap.classList.toggle('is-read', i !== null);
    if (i === null) { cap.textContent = AJ_AVG; vals.forEach((v, k) => { v.textContent = avg[k]; }); return; }
    const x = o.X0 + (i / (o.n - 1)) * (o.X1 - o.X0); const l = g.firstChild; l.setAttribute('x1', x); l.setAttribute('x2', x);
    for (const c of g.querySelectorAll('circle')) { c.setAttribute('cx', x); c.setAttribute('cy', o.Y1 - ((o.sides.find((s) => s.color === c.dataset.c).done[i] - o.min) / o.range) * (o.Y1 - o.Y0)); }
    const t = o.start + i * 7200000; cap.textContent = `Block ${i + 1} · ${mkDay(o.start, i + 1)} ${ajHour(t)}–${ajHour(t + 7200000)}`;
    vals.forEach((v, k) => { v.textContent = withCommas(o.sides[k].done[i]); });
    chart.setAttribute('aria-valuenow', i + 1); chart.setAttribute('aria-valuetext', `${cap.textContent}: ${legend.textContent}`);
  };
  const from = (e) => { const b = chart.getBoundingClientRect(); const x = ((e.clientX - b.left) / b.width) * o.W; show(Math.max(0, Math.min(o.n - 1, Math.round(((x - o.X0) / (o.X1 - o.X0)) * (o.n - 1))))); };
  chart.addEventListener('pointerdown', from); chart.addEventListener('pointermove', from);
  chart.addEventListener('pointerleave', (e) => { if (e.pointerType === 'mouse') show(null); });
  chart.addEventListener('blur', () => show(null));
  chart.addEventListener('keydown', (e) => { const d = { ArrowLeft: -1, ArrowRight: 1 }[e.key]; if (!d) return; e.preventDefault(); show(Math.max(0, Math.min(o.n - 1, (at === null ? o.n : at) + d))); });
}
function ajLive(now, o) {
  now.classList.add('aj-live'); const left = 120 - Math.round(o.progress.fraction * 120);
  const head = labEl('div', 'aj-live-head'); const name = labEl('span', 'trend-live-head'); name.innerHTML = `<i class="trend-live-dot"></i>Block ${o.progress.index} playing`;
  head.append(name, labEl('span', 'aj-left', `${left} min left`));
  const bar = labEl('div', 'aj-prog'); const fill = labEl('i', `aj-prog-fill`); fill.style.width = `${o.progress.fraction * 100}%`; bar.append(fill); for (const q of [25, 50, 75]) { const t = labEl('i', 'aj-prog-tick'); t.style.left = `${q}%`; bar.append(t); }
  now.append(head, bar);
  if (o.running !== null) {
    const top = Math.max(1, ...o.sides.map((s) => s.series[o.total - 1])); const race = labEl('div', 'aj-race');
    for (const s of [...o.sides].sort((a, b) => b.series[o.total - 1] - a.series[o.total - 1])) { const v = s.series[o.total - 1]; const r = labEl('div', `aj-race-row${s.color === o.color ? ' is-mine' : ''}`); const tr = labEl('span', 'pop-bar-track'); const f = labEl('span', `pop-bar-fill own-${s.color}`); f.style.width = `${v / top * 100}%`; tr.append(f); const nm = labEl('span', 'aj-race-name'); if (labPrefs.medal) { const k = 1 + o.sides.filter((x) => x.series[o.total - 1] > v).length; nm.append(labEl('span', `rank-badge rank-${k} aj-medal`, String(k))); } nm.append(labEl('span', 'aj-race-word', getTeamName(matchTeamId(o.match, s.color)))); r.append(nm, tr, labEl('b', '', withCommas(v))); race.append(r); }
    now.append(race);
  } else now.append(o.body);
}
function ajMaps(byType, match) {
  const v = (t, c) => Number(byType.get(t)?.[c] ?? 0); const top = Math.max(1, ...MAP_ORDER.flatMap((t) => COLORS.map((c) => v(t, c)))); const kind = 'rows';
  const w = labEl('div', `aj-maps aj-maps--${kind}${labPrefs.cards ? ' is-cards' : ''}`);
  for (const t of MAP_ORDER) {
    const best = Math.max(...COLORS.map((c) => v(t, c))); const g = labEl('div', `aj-g is-${{ RedHome: 'red', BlueHome: 'blue', GreenHome: 'green' }[t] || 'ebg'}`); const name = labEl('span', `aj-g-name ${MAP_LABEL_CLASS[t]}`, MAP_LABELS[t]); const box = labEl('div', 'aj-g-box');
    for (const c of COLORS) {
      const one = labEl('div', `aj-one is-${c}${v(t, c) === best && best ? ' is-best' : ''}`); one.title = `${getTeamName(matchTeamId(match, c))}: ${withCommas(v(t, c))}`;
      const n = labEl('b', 'aj-n', kind === 'cols' && v(t, c) >= 1000 ? `${(v(t, c) / 1000).toFixed(1)}k` : withCommas(v(t, c))); const track = labEl('span', 'aj-track'); const f = labEl('i', 'aj-fill'); if (kind === 'cols') track.style.height = `${Math.max(2, v(t, c) / top * 78).toFixed(1)}px`; else f.style.width = `${v(t, c) / top * 100}%`; track.append(f);
      if (kind === 'cols') one.append(n, track); else one.append(track, n); box.append(one);
    }
    if (kind === 'cols') g.append(box, name); else g.append(name, box); w.append(g);
  }
  return w;
}
