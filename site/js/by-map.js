'use strict';
// The skirmish popover's "By map" side: every block of the week on each of the four maps, read with js/stat-popovers.js's
// blocks. Loaded on the first pick of its tab (readByMap).

// The match's week on the maps. `points[map][block]` is the three sides' points in COLORS order, or null where the game
// gives none: unknown is never drawn as 0.
function byMapWeek(match) {
  const week = weekBlocks(match);
  // Past the finished ones, the block being played can be read too, or be said to be missing.
  const last = week.live ? Math.min(WEEK_BLOCKS, week.progress.index) : week.finished;
  const blocks = Array.isArray(match.skirmishes) ? match.skirmishes.slice(0, last) : [];
  const points = MAP_ORDER.map((type) => blocks.map((block) => {
    const scores = Array.isArray(block?.map_scores) ? block.map_scores.find((m) => m?.type === type)?.scores : null;
    const values = COLORS.map((c) => scores?.[c]);
    return values.every(Number.isFinite) ? values : null;
  }));
  return {
    ...week, last, points,
    span: [12, 24, 48, WEEK_BLOCKS].find((n) => n >= last),
    top: trendAxis(Math.max(0, ...points.flat(2))).top,
  };
}

// Which sides scored most, a tie included; none while nobody has a point.
function byMapLeads(values) {
  const best = values ? Math.max(...values) : 0;
  return COLORS.map((c, i) => best > 0 && values[i] === best);
}

// The block a pick stands for once the week has moved on: null follows the last finished one.
function byMapPick(pick, week) {
  return pick === null || pick === week.finished || pick > week.last ? null : pick;
}

// One side's bars on one map: `bright` where it led, `behind` where not, and the block being played apart.
function byMapBars(week, map, side) {
  const bars = { bright: '', behind: '', live: '' };
  week.points[map].forEach((values, i) => {
    if (!values || !values[side]) return;
    const h = +(values[side] / week.top * 100).toFixed(1);
    const kind = i >= week.finished ? 'live' : byMapLeads(values)[side] ? 'bright' : 'behind';
    bars[kind] += `M${i} 100v-${h}h1v${h}z`;
  });
  return bars;
}

function byMapWhen(week, n) {
  if (!week.points.some((map) => map[n - 1])) return `Block ${n} · Not published by ArenaNet yet`;
  if (n <= week.finished) return `Block ${n} · ${blockHours(week.startMs, n - 1)}`;
  if (week.missing) return week.missing;
  return `Block ${n} playing · ${week.minute ? pointsByMinute(week.minute) : `${Math.floor(week.progress.fraction * 120)} of 120 min`}`;
}

function byMapEl(className, ...kids) {
  const el = document.createElement('div');
  el.className = className;
  el.append(...kids);
  return el;
}

// Draws into `panel` and answers the function that takes the match's next body.
function buildByMap(panel, match, color) {
  let week = byMapWeek(match);
  let pick = null;
  let hover = null;   // the block under the mouse, read without being picked
  let parts = null;

  const sides = [color, ...COLORS.filter((c) => c !== color)].map((c) => {
    const teamId = matchTeamId(match, c);
    return { color: c, at: COLORS.indexOf(c), name: teamId ? getTeamName(teamId) : c };
  });

  const choose = (n) => { hover = null; pick = byMapPick(n, week); read(); };

  function buildPlot() {
    const plot = byMapEl('bymap-plot');
    const paths = sides.map((side) => {
      const lane = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
      lane.setAttribute('class', `bymap-lane own-${side.color}`);
      lane.setAttribute('preserveAspectRatio', 'none');
      lane.setAttribute('aria-hidden', 'true');
      const kinds = ['bright', 'behind', 'live'].map((kind) => {
        const path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
        path.setAttribute('class', `is-${kind}`);
        lane.appendChild(path);
        return [kind, path];
      });
      plot.appendChild(lane);
      return { side, lane, kinds };
    });
    const days = byMapEl('bymap-marks');
    const live = byMapEl('bymap-col is-live');
    const cursor = byMapEl('bymap-col');
    plot.append(days, live, cursor);
    const under = (e) => {
      const box = plot.getBoundingClientRect();
      return Math.min(week.last, Math.max(1, Math.ceil((e.clientX - box.left) / box.width * week.span)));
    };
    let before = null;
    plot.addEventListener('pointerdown', (e) => {
      if (e.button) return;
      plot.setPointerCapture(e.pointerId);
      before = pick;
      choose(under(e));
    });
    plot.addEventListener('pointermove', (e) => {
      if (e.buttons) choose(under(e));
      else if (e.pointerType === 'mouse') { hover = under(e); read(); }
    });
    // The finger went on to scroll the page: it was picking nothing.
    plot.addEventListener('pointercancel', () => choose(before));
    plot.addEventListener('pointerleave', () => { hover = null; read(); });
    return { plot, paths, days, live, cursor };
  }

  function build() {
    const legend = byMapEl('bymap-legend', ...sides.map((side, i) => {
      const item = popCell(`bymap-team${i ? '' : ' is-mine'}`);
      item.append(popCell(`bymap-key own-${side.color}`), side.name);
      return item;
    }), popCell('bymap-note', 'Bright: top score on that map'));
    const dot = popCell('trend-live-dot');
    const text = popCell('bymap-when-text');
    const when = byMapEl('bymap-when', dot, text);

    const maps = MAP_ORDER.map((type) => {
      const drawn = buildPlot();
      const top = popCell('');
      const labels = byMapEl('bymap-days');
      const el = byMapEl('bymap-map', popCell(`bymap-name ${MAP_LABEL_CLASS[type]}`, MAP_TAB_NAME[type]),
        byMapEl('bymap-row', byMapEl('bymap-scale', top, popCell('', '0')), drawn.plot), labels);
      return { ...drawn, el, top, labels };
    });

    const range = document.createElement('input');
    range.type = 'range';
    range.className = 'bymap-range';
    range.min = '1';
    range.setAttribute('aria-label', 'Block to read');
    range.addEventListener('input', () => choose(Number(range.value)));

    const boxes = MAP_ORDER.map((type) => {
      const rows = sides.map((side) => {
        const fill = popCell(`bymap-fill own-${side.color}`);
        const track = popCell('bymap-track');
        track.appendChild(fill);
        const value = popCell('bymap-val');
        const row = byMapEl('bymap-bar', popCell('sr-only', side.name), track, value);
        return { side, row, fill, value };
      });
      const el = byMapEl(`bymap-box ${MAP_LABEL_CLASS[type]}`, popCell('bymap-box-name', MAP_LABELS[type]), ...rows.map((r) => r.row));
      return { el, rows };
    });

    panel.replaceChildren(legend, when, byMapEl('bymap-maps', ...maps.map((m) => m.el)),
      byMapEl('bymap-rail', range), byMapEl('bymap-boxes', ...boxes.map((b) => b.el)));
    return { when, dot, text, maps, range, boxes };
  }

  // What only a new body changes.
  function draw() {
    if (!week.finished) {
      parts = null;
      panel.replaceChildren(hintLine(FIRST_BLOCK_PLAYING));
      return;
    }
    if (!parts) parts = build();
    const { maps, range } = parts;
    const days = dayMarks(week.startMs, week.span);
    // A name with no room before the next mark, or the edge, is left out.
    const named = days.filter((day, i) => (days[i + 1]?.at ?? week.span) - day.at > week.span / 10);
    const place = (el, block) => { el.style.left = `${block / week.span * 100}%`; return el; };
    maps.forEach((map, m) => {
      map.top.textContent = `${week.top / 1000}k`;
      for (const { side, lane, kinds } of map.paths) {
        lane.setAttribute('viewBox', `0 0 ${week.span} 100`);
        const bars = byMapBars(week, m, side.at);
        for (const [kind, path] of kinds) path.setAttribute('d', bars[kind]);
      }
      map.days.replaceChildren(...days.slice(1).map((day) => place(popCell('bymap-day'), day.at)));
      map.labels.replaceChildren(...named.map((day) => place(popCell('', day.name), day.at)));
      map.live.hidden = week.last === week.finished;
      place(map.live, week.finished).style.width = `max(${(week.last - week.finished) / week.span * 100}%, 4px)`;
      map.cursor.style.width = `max(${100 / week.span}%, 3px)`;
    });
    range.max = String(week.last);
    range.hidden = week.last < 2;
    range.style.width = `max(${week.last / week.span * 100}%, 40px)`;
    read();
  }

  // The block being read, on the plots, the slider and the boxes.
  function read() {
    const n = hover ?? pick ?? week.finished;
    const live = n > week.finished;
    const said = byMapWhen(week, n);
    parts.text.textContent = said;
    parts.dot.hidden = !live || !week.scored;
    parts.when.classList.toggle('is-live', live);
    parts.range.value = String(n);
    parts.range.setAttribute('aria-valuetext', said);
    for (const map of parts.maps) {
      map.cursor.hidden = live;
      map.cursor.style.left = `${(n - 1) / week.span * 100}%`;
    }
    const given = week.points.map((map) => map[n - 1]);
    const best = Math.max(1, ...given.flat().filter(Number.isFinite));
    parts.boxes.forEach(({ rows }, m) => {
      const leads = byMapLeads(given[m]);
      for (const { side, row, fill, value } of rows) {
        const points = given[m] ? given[m][side.at] : null;
        row.classList.toggle('is-lead', leads[side.at]);
        fill.style.width = `${(points || 0) / best * 100}%`;
        fill.hidden = !points;
        value.textContent = points === null ? '—' : withCommas(points);
      }
    });
  }

  draw();
  return (next) => {
    week = byMapWeek(next);
    pick = byMapPick(pick, week);
    if (hover > week.last) hover = null;
    draw();
  };
}

// The window over the page, in the popover the Total side was in.
function showScoreByMap(popover, btn, serverName, color) {
  let shown = newestForPopover(btn);
  let live = matchIsLive(shown);
  const totalLabel = popover.getAttribute('aria-label');
  const back = () => {
    popover.setAttribute('aria-label', totalLabel);
    mapAhead = null;
    // Before the chart is drawn: it takes its width from the popover's.
    popover.classList.remove('info-popover--bymap', 'info-popover--expanded');
    popover.classList.add('info-popover--trend');
    renderSkirmishTrendPopoverContent(popover, serverName, newestForPopover(btn), color, btn);
    setPopoverExpanded(popover, btn, false);
    popover.querySelector('.pop-tab.is-on').focus({ preventScroll: true });
  };

  const tabs = skirmishTabs('map', back);
  // Before the popover is touched: with an error here Total is still there to go back to.
  const follow = buildByMap(tabs.panel, shown, color);

  popover.textContent = '';
  popover.classList.remove('info-popover--trend');
  popover.classList.add('info-popover--bymap');
  const shrink = document.createElement('button');
  shrink.type = 'button';
  shrink.className = 'info-popover-expand';
  shrink.addEventListener('click', (e) => { e.stopPropagation(); back(); });
  const [region, tier] = shown.id.split('-');
  popHeader(popover, `${REGION_NAMES[region]} Tier ${tier} · Score by map`, [shrink]);
  popover.append(tabs.row, tabs.panel);
  popover.setAttribute('aria-label', `${REGION_NAMES[region]} Tier ${tier} score by map`);
  // The board does not load under an open popover, so what the push or the peek brings is taken here;
  // so is the end of the week, which brings no body (watchWeekEnd, js/standings.js).
  mapAhead = () => {
    const newest = newestForPopover(btn);
    const ahead = newest.start_time === shown.start_time && matchIsBehind(shown, newest);
    if (ahead) shown = newest;
    if (ahead || matchIsLive(shown) !== live) {
      live = matchIsLive(shown);
      follow(shown);
    } else if (!pushLive() && summaryAhead(newest) && latestGapOver(Date.now())) {
      // The peek reads the summary alone; what this brings comes back through offerLate.
      startLatest().then(offerLate);
    }
  };
  setPopoverExpanded(popover, btn, true);
  popover.querySelector('.pop-tab.is-on').focus({ preventScroll: true });
}
