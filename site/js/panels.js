'use strict';
// The standings board and its formatters, and the board's arithmetic: order by
// victory points, movement arrows, K/D.

function standingsBoard(matches) {
  // A late tier among live ones shows the teams left over (deduceLineup); a body behind
  // the remembered week, or a tier the API left out, shows the remembered line-up (weekLineup).
  const region = matches[0].id.split('-')[0];
  const apiTiers = matches.map((m) => Number(m.id.split('-')[1])).filter(Number.isInteger);
  const line = deduceLineup(matches, regionTeamIds(region), Math.max(0, ...apiTiers));
  const shown = matches.map((m) => (line && m.id === line.id ? line : (weekAhead(m) && weekLineup(m.id)) || m));
  for (const id of weekHeldIds(region)) {
    if (!shown.some((m) => m.id === id)) shown.push(weekLineup(id));
  }

  const tierOf = (m) => Number((m.waitingId || m.id).split('-')[1]);
  const tiers = shown.map(tierOf).filter(Number.isInteger);
  // A gap in the tiers is a tier the API left out: its card stays, waiting.
  const waiting = [];
  for (let t = 1; t < Math.max(0, ...tiers); t++) {
    if (!tiers.includes(t)) waiting.push({ waitingId: `${region}-${t}` });
  }
  return [...shown, ...waiting].sort((a, b) => tierOf(a) - tierOf(b));
}

function renderStandingsRegion(gridEl, matches) {
  const sorted = matches.length ? standingsBoard(matches) : [];
  if (patchStandingsRegion(gridEl, sorted)) return;
  unwatchTiersOf(gridEl);
  gridEl.textContent = '';
  if (!sorted.length) return;
  const region = matches[0].id.split('-')[0];

  for (const match of sorted) {
    if (match.waitingId) {
      gridEl.appendChild(buildWaitingTier(match.waitingId));
      continue;
    }
    if (match.lineupOnly) {
      gridEl.appendChild(buildLineupTier(match));
      continue;
    }
    const tierNum = match.id.split('-')[1];
    const regionName = REGION_NAMES[region];

    const box = buildTierBox(match.id, `Tier ${tierNum}`, buildTierKeys(match, regionName, tierNum));

    // Last week's score looks like a live one: the numbers wait, the rest stays.
    if (!matchIsLive(match)) {
      forgetSideStats(match.id);
      box.appendChild(buildStandingsStale(match));
      gridEl.appendChild(box);
      continue;
    }

    const rankByColor = rankMatchByVictoryPoints(match);
    const leaders = getStatLeaders(match);
    const leaderScore = getSkirmishLeaderScore(match);

    const ranked = [...COLORS].sort((a, b) => rankByColor[a] - rankByColor[b]);
    for (const color of ranked) {
      box.appendChild(renderStandingSide(match, color, rankByColor, leaders, leaderScore));
    }
    paintSkirmishGainsOf(box, match);

    gridEl.appendChild(box);
    watchTierVp(box);
  }
  flashChanges();
}

const sideColorOf = (el) => COLORS.find((c) => el.classList.contains(`side-${c}`));

// False, with nothing touched, when the board's shape differs (a tier came or went,
// a card is a line-up, waiting or stale, other teams, a skirmish score came or went).
function patchStandingsRegion(gridEl, sorted) {
  const boxes = gridEl.children;
  if (!sorted.length || boxes.length !== sorted.length) return false;
  const plans = [];
  for (let i = 0; i < sorted.length; i++) {
    const m = sorted[i];
    const box = boxes[i];
    if (m.waitingId || m.lineupOnly || !matchIsLive(m)) return false;
    const sides = {};
    for (const s of box.children) {
      if (s.classList.contains('standing-side')) sides[sideColorOf(s)] = s;
    }
    const leaderScore = getSkirmishLeaderScore(m);
    for (const c of COLORS) {
      const s = sides[c];
      if (!s) return false;
      if (s.querySelector('.standing-side-name').textContent !== getTeamName(matchTeamId(m, c))) return false;
      // The bar comes and goes with the skirmish score, and its button with it.
      if ((getSkirmishScore(m, c) !== null) !== !!s.querySelector('.activity-btn')) return false;
    }
    plans.push({ m, box, sides, leaderScore });
  }
  for (const p of plans) patchStandingMatch(p);
  flashChanges();
  return true;
}

function patchStandingMatch({ m, box, sides, leaderScore }) {
  const [region, tierNum] = m.id.split('-');
  const mapBtn = box.querySelector(':scope > .standing-match-title .tier-map-btn');
  if (mapBtn) {
    tierMapButtons.set(mapBtn, { match: m, regionName: REGION_NAMES[region], tierNum });
    paintMapBadge(mapBtn);
  }
  for (const key of ['matchup-btn', 'vp-race-btn']) rebindPopoverMatch(box.querySelector(`:scope > .standing-match-title .${key}`), m);

  const rankByColor = rankMatchByVictoryPoints(m);
  const leaders = getStatLeaders(m);
  const ranked = [...COLORS].sort((a, b) => rankByColor[a] - rankByColor[b]);
  slideFirst(box, ranked, sides);

  // A side overtook: the cards move. The guild-found strip hangs from its card, so
  // paintGuildFound hangs it again. moveBefore keeps a moved card's style; insertBefore
  // drops it, and the bar then has no width to travel from (patchStandingSide gives it one).
  const order = [...box.children].filter((e) => e.classList.contains('standing-side'));
  const restyled = new Set();
  if (ranked.some((c, i) => order[i] !== sides[c])) {
    for (const s of box.querySelectorAll(':scope > .guild-found-strip')) s.remove();
    const keeps = typeof box.moveBefore === 'function';
    let ref = box.querySelector(':scope > .standing-match-title').nextSibling;
    for (const c of ranked) {
      if (sides[c] === ref) { ref = ref.nextSibling; continue; }
      if (keeps) box.moveBefore(sides[c], ref);
      else { box.insertBefore(sides[c], ref); restyled.add(c); }
    }
  }
  for (const c of COLORS) patchStandingSide(m, c, sides[c], rankByColor, leaders, leaderScore, restyled.has(c));
  paintSkirmishGainsOf(box, m);
  slidePlay(box);
}

// Cards slide when a side overtakes: places are read before (slideFirst) and after
// (slideRun, in a microtask, once paintGuildFound has hung the strip again); only
// transform and opacity animate. Places are relative to the tier's own box.
const slideBefore = new Map(); // tier box -> { boxTop, tops: Map(card -> top), index: Map(card -> i), stripTop }
const slideLive = new Map();   // tier box -> { anims, marked, shadow }
const slideQueue = [];
let slideQueued = false;
const SLIDE_EASE = 'ease-in-out';

function slideFirst(box, ranked, sides) {
  const order = [...box.children].filter((e) => e.classList.contains('standing-side'));
  if (!ranked.some((c, i) => order[i] !== sides[c])) return;
  // A slide still running is where the eye is: its transform is part of the place read.
  const strip = box.querySelector(':scope > .guild-found-strip');
  slideBefore.set(box, {
    boxTop: box.getBoundingClientRect().top,
    tops: new Map(order.map((s) => [s, s.getBoundingClientRect().top])),
    index: new Map(order.map((s, i) => [s, i])),
    stripTop: strip ? strip.getBoundingClientRect().top : null,
  });
}

function slidePlay(box) {
  if (!slideBefore.has(box)) return;
  slideQueue.push(box);
  if (!slideQueued) { slideQueued = true; queueMicrotask(slideRun); }
}

function slideStop(box) {
  const live = slideLive.get(box);
  if (!live) return;
  slideLive.delete(box);
  for (const a of live.anims) a.cancel();
  for (const el of live.marked) el.classList.remove('slide-over', 'slide-under');
  if (live.shadow) live.shadow.remove();
  box.classList.remove('slide-host');
}

function slideRun() {
  slideQueued = false;
  const boxes = slideQueue.splice(0);
  for (const box of boxes) slideStop(box);
  // Every place is read before any animation starts: one layout for all the tiers.
  const plans = [];
  for (const box of boxes) {
    const before = slideBefore.get(box);
    slideBefore.delete(box);
    if (!before || !box.isConnected) continue;
    const boxRect = box.getBoundingClientRect();
    const order = [...box.children].filter((e) => e.classList.contains('standing-side'));
    const moves = [];
    order.forEach((side, i) => {
      if (!before.tops.has(side)) return;
      const rect = side.getBoundingClientRect();
      const dy = (before.tops.get(side) - before.boxTop) - (rect.top - boxRect.top);
      if (Math.abs(dy) < 0.5) return;
      moves.push({ side, dy, rect, up: i < before.index.get(side) });
    });
    const strip = box.querySelector(':scope > .guild-found-strip');
    let stripMove = null;
    if (strip && before.stripTop !== null) {
      const dy = (before.stripTop - before.boxTop) - (strip.getBoundingClientRect().top - boxRect.top);
      if (Math.abs(dy) >= 0.5) stripMove = { strip, dy, card: strip.previousElementSibling };
    }
    if (moves.length) plans.push({ box, boxRect, moves, stripMove, border: [box.clientLeft, box.clientTop] });
  }
  for (const p of plans) slideAnimate(p);
  if (plans.length) requestAnimationFrame(slideFollowDeltas);
}

function slideAnimate({ box, boxRect, moves, stripMove, border }) {
  const live = { anims: [], marked: [], shadow: null };
  slideLive.set(box, live);
  const timing = { duration: SWAP_MS, easing: SLIDE_EASE };
  // The tier clips its chamfer at its 10px padding: on a wide rail 3% would reach it.
  const grow = (width) => Math.min(1.03, 1 + 12 / width);
  const mark = (el, cls) => { el.classList.add(cls); live.marked.push(el); };
  const climbers = new Set();
  for (const m of moves) {
    if (m.up) {
      mark(m.side, 'slide-over');
      climbers.add(m.side);
      live.anims.push(m.side.animate([
        { transform: `translateY(${m.dy}px) scale(1)` },
        { transform: `translateY(${m.dy / 2}px) scale(${grow(m.rect.width)})`, offset: 0.5 },
        { transform: 'none' },
      ], timing));
    } else {
      mark(m.side, 'slide-under');
      live.anims.push(m.side.animate([
        { transform: `translateY(${m.dy}px)`, opacity: 1 },
        { transform: `translateY(${m.dy / 2}px)`, opacity: 0.6, offset: 0.5 },
        { transform: 'none', opacity: 1 },
      ], timing));
    }
  }
  // The strip goes with its card, at the same z-index.
  if (stripMove) {
    mark(stripMove.strip, climbers.has(stripMove.card) ? 'slide-over' : 'slide-under');
    live.anims.push(stripMove.strip.animate(
      [{ transform: `translateY(${stripMove.dy}px)` }, { transform: 'none' }], timing));
  }
  if (climbers.size) {
    const m = moves.find((x) => climbers.has(x.side));
    const shadow = document.createElement('div');
    shadow.className = 'slide-shadow';
    shadow.setAttribute('aria-hidden', 'true');
    shadow.style.left = `${m.rect.left - boxRect.left - border[0]}px`;
    shadow.style.top = `${m.rect.top - boxRect.top - border[1]}px`;
    shadow.style.width = `${m.rect.width}px`;
    shadow.style.height = `${m.rect.height}px`;
    box.classList.add('slide-host');
    // Last, it would take the last card's :last-child, and the tier would grow by a margin.
    box.prepend(shadow);
    live.shadow = shadow;
    live.anims.push(shadow.animate([
      { transform: `translateY(${m.dy}px)`, opacity: 0 },
      { transform: `translateY(${m.dy / 2}px) scale(${grow(m.rect.width)})`, opacity: 1, offset: 0.5 },
      { transform: 'none', opacity: 0 },
    ], timing));
  }
  Promise.all(live.anims.map((a) => a.finished)).then(() => {
    if (slideLive.get(box) === live) slideStop(box);
  }, () => { /* cancelled by a newer slide, which cleaned up */ });
}

// A delta floats from <body> at its number's place in the first frame, the card's old
// place. Runs after flashChanges' own frame callback has parked the deltas.
const slideFollowed = new WeakSet();
function slideFollowDeltas() {
  const tags = [...document.querySelectorAll('body > .delta')].filter((t) => !slideFollowed.has(t));
  if (!tags.length) return;
  const sliding = [];
  for (const live of slideLive.values()) {
    for (const a of live.anims) {
      const el = a.effect && a.effect.target;
      if (!el || !el.classList.contains('standing-side')) continue;
      const dy = Number(/translateY\((-?[\d.]+)px\)/.exec(a.effect.getKeyframes()[0].transform)?.[1]);
      if (Number.isFinite(dy)) sliding.push({ a, rect: el.getBoundingClientRect(), dy });
    }
  }
  for (const t of tags) {
    const x = parseFloat(t.style.left);
    const y = parseFloat(t.style.top) + 5;
    const hit = sliding.find(({ rect }) => x >= rect.left && x <= rect.right && y >= rect.top && y <= rect.bottom);
    if (!hit) continue;
    slideFollowed.add(t);
    t.animate([{ translate: '0 0' }, { translate: `0 ${-hit.dy}px` }],
      { duration: Math.max(0, SWAP_MS - (Number(hit.a.currentTime) || 0)), easing: SLIDE_EASE, fill: 'forwards' });
  }
}

// The keys of a tier's top, side by side as one piece. A week that ended has no Matchup and no VP race: an open window of
// theirs, with no button left, closes and lets the new week in (keepingPopover, js/standings.js).
function buildTierKeys(match, regionName, tierNum) {
  const keys = document.createElement('div');
  keys.className = 'tier-keys';
  if (matchIsLive(match)) keys.append(buildMatchupButton(match, regionName, tierNum), buildVpRaceButton(match, regionName, tierNum));
  keys.append(buildTierMapButton(match, regionName, tierNum));
  return keys;
}

function buildMatchupButton(match, regionName, tierNum) {
  const icon = typeof labIcon === 'function' ? labIcon() : 'M0 0l5 5-5 5zM12 0v10L7 5z'; // LAB (never merged)
  return buildTierKey('matchup-btn', 'Matchup', icon, 'matchup', openMatchup, { match, regionName, tierNum });
}

function buildVpRaceButton(match, regionName, tierNum) {
  return buildTierKey('vp-race-btn', 'VP race', 'M1 6h2.4v4H1zM4.8 3h2.4v7H4.8zM8.6 0H11v10H8.6z', 'VP race', openVpRace, { match, regionName, tierNum });
}

// `icon` is the path of its drawing, in a box of 12 by 10.
function buildTierKey(className, label, icon, spoken, open, { match, regionName, tierNum }) {
  const btn = document.createElement('button');
  btn.type = 'button';
  btn.className = `icon-btn ${className} tier-action`;
  btn.setAttribute('aria-label', `Show the ${spoken} of ${regionName} Tier ${tierNum}`);
  btn.title = `${label} · ${regionName} Tier ${tierNum}`;
  markPopoverTrigger(btn);
  btn.innerHTML = `<span class="tier-map-label">${label}</span>` +
    '<svg aria-hidden="true" width="14" height="12" viewBox="0 0 12 10" xmlns="http://www.w3.org/2000/svg">' +
    `<path d="${icon}" fill="currentColor"/></svg>`;
  popoverMatches.set(btn, match);
  btn.addEventListener('click', (e) => {
    e.stopPropagation();
    open(btn, tierNum);
  });
  return btn;
}

function openMatchup(btn, tierNum) {
  openReadLate(btn, tierNum, 'Matchup', ['js/matchup.js', 'css/matchup.css'], (popover, box, again) => (typeof labShow === 'function' ? labShow(popover, again) : showMatchup(popover))); // LAB (never merged)
}

function openVpRace(btn, tierNum) {
  openReadLate(btn, tierNum, 'VP race', ['js/vp-race.js', 'css/vp-race.css'], (...of) => showVpRace(...of));
}

// A tier's window whose files are read on the first tap. `show` comes with them: it dresses the window and answers what
// fills its box with a match.
function openReadLate(btn, tierNum, name, files, show) {
  openFollowed(btn, `Tier ${tierNum} ${name}`, (popover, shown) => {
    popHeader(popover, `Tier ${tierNum} · ${name}`);
    let fill = (box) => box.appendChild(popNote('Loading…'));
    let body = shown;
    const draw = popBody(popover, shown, (box, match) => fill(box, match));
    const again = () => redrawInPlace(popover, btn, () => draw(body));
    // In place of "Loading…": the side is chosen for what is now there.
    const arrived = () => { if (popover.isConnected) { draw(body); positionPopover(popover, btn); } };
    popover.drawAgain = arrived;
    readLate(...files).then(() => {
      fill = show(popover, popover.lastElementChild, again);
      arrived();
    }).catch(() => {
      // Also a file of another deploy than the page's, which may have drawn half of it.
      while (popover.children.length > 2) popover.children[1].remove();
      fill = (box) => box.appendChild(popNote("Couldn't load, try again"));
      arrived();
    });
    return (next) => { body = next; draw(next); };
  });
}

// What an open VP race or Matchup reads besides its match has changed: js/highlights.js arrived or was lost.
function redrawReadLate() {
  activePopover?.drawAgain?.();
}

// The box of one tier: its heading, then `extra` beside it.
function buildTierBox(matchId, title, ...extra) {
  const box = document.createElement('div');
  box.className = 'standing-match';
  box.dataset.matchId = matchId;
  const label = document.createElement('div');
  label.className = 'standing-match-title';
  const tierText = document.createElement('span');
  tierText.setAttribute('role', 'heading');
  tierText.setAttribute('aria-level', '3');
  tierText.textContent = title;
  label.append(tierText, ...extra);
  box.appendChild(label);
  return box;
}

function buildWaitingTier(matchId) {
  const box = buildTierBox(matchId, `Tier ${matchId.split('-')[1]}`);
  const note = document.createElement('p');
  note.className = 'standings-waiting';
  note.textContent = 'Waiting on the game';
  box.appendChild(note);
  return box;
}

// A line-up only (deduced, or from memory): the three names, no map button, nothing
// that reads as a standing.
function buildLineupTier(line) {
  forgetSideStats(line.id);
  const box = buildTierBox(line.id, `Tier ${line.id.split('-')[1]}`);
  box.appendChild(buildStandingsStale(line));
  return box;
}

function getSkirmishScore(match, color) {
  if (Array.isArray(match.skirmishes) && match.skirmishes.length > 0) {
    const last = match.skirmishes[match.skirmishes.length - 1];
    const value = last?.scores?.[color];
    if (typeof value === 'number') return value;
  }
  return null;
}

function getSkirmishLeaderScore(match) {
  const scores = COLORS.map((c) => getSkirmishScore(match, c)).filter((s) => s !== null);
  return scores.length > 0 ? Math.max(...scores) : null;
}

function markStatLeader(valueEl) {
  valueEl.classList.add('stat-leader');
}

function getStatLeaders(match) {
  // A tie is not a lead: comparing with > alone would hand the underline to the first colour checked.
  const best = (values) => {
    let leader = null, max = -Infinity, tied = false;
    for (const [c, v] of values) {
      if (v === null) continue;
      if (v > max) { max = v; leader = c; tied = false; }
      else if (v === max) { tied = true; }
    }
    return tied ? null : leader;
  };
  const skirmishValues = COLORS.map((c) => [c, getSkirmishScore(match, c)]);
  const activityValues = COLORS.map((c) => [c, Number(match.kills?.[c] ?? 0) + Number(match.deaths?.[c] ?? 0)]);
  const kdValues = COLORS.map((c) => {
    const k = Number(match.kills?.[c] ?? 0);
    const d = Number(match.deaths?.[c] ?? 0);
    // No deaths, no ratio: formatKd shows a dash, so nobody leads.
    return [c, d > 0 ? k / d : null];
  });
  const taken = latestTakenFor(match)?.taken;
  const captures = taken ? best(COLORS.map((c) => [c, taken.points[c]])) : null;
  return { captures, skirmish: best(skirmishValues), activity: best(activityValues), kd: best(kdValues) };
}

// One decimal, truncated: a score a point short of the leader's never reads "100.0%". Whole
// numbers: (score / leader) * 100 * 10 lands a hair under the exact tenth (29 / 100).
function skirmishPctText(score, leaderScore) {
  return `${(leaderScore > 0 ? Math.floor((score * 1000) / leaderScore) / 10 : 0).toFixed(1)}%`;
}

function buildSkirmishBar(color, score, leaderScore, fromPct) {
  const row = document.createElement('div');
  row.className = 'skirmish-bar-row';
  row.title = 'Current skirmish score vs the tier leader';

  const track = document.createElement('div');
  track.className = 'skirmish-bar-track';
  const fill = document.createElement('div');
  const rawPct = leaderScore > 0 ? (score / leaderScore) * 100 : 0;
  const pct = Math.max(4, rawPct);
  fill.className = `skirmish-bar-fill skirmish-bar-${color}`;

  // A rebuilt card's fill would appear at its final width and never transition: start at the previous width.
  const shouldAnimate = typeof fromPct === 'number' && Math.abs(fromPct - rawPct) > 0.01;
  fill.style.width = `${shouldAnimate ? Math.max(4, fromPct) : pct}%`;
  if (shouldAnimate) {
    requestAnimationFrame(() => { fill.style.width = `${pct}%`; });
  }
  track.appendChild(fill);

  const label = document.createElement('span');
  label.className = 'skirmish-bar-pct';
  label.textContent = skirmishPctText(score, leaderScore);

  row.appendChild(track);
  row.appendChild(label);
  return row;
}

// ---- The skirmish under way, on the tier's rows: each place's VP at its bar's end. ----
const SKIRMISH_PLACES = ['1st', '2nd', '3rd'];

// What each bar ends with: the VP its place takes if the skirmish ended now, when js/highlights.js's table
// holds for the week; with the table checked and wrong, the place; before js/highlights.js has loaded, or while
// nobody has scored, nothing.
function skirmishGains(m, sc) {
  if (typeof hlVpHolds !== 'function' || COLORS.every((c) => sc[c] === 0)) return { red: '', blue: '', green: '' };
  const vp = hlVpHolds(m) ? hlSkirmishVp(m, m.skirmishes[m.skirmishes.length - 1], sc) : null;
  return Object.fromEntries(COLORS.map((c) => [c,
    vp ? `+${vp[c]} VP` : SKIRMISH_PLACES[COLORS.filter((o) => sc[o] > sc[c]).length]]));
}

const gainsMatch = new WeakMap(); // tier box -> the match last painted into it

// On every render and patch of a live tier: a score or an overtake changes the places without a rebuild.
function paintSkirmishGainsOf(box, m) {
  gainsMatch.set(box, m);
  const sc = {};
  for (const c of COLORS) sc[c] = getSkirmishScore(m, c);
  if (COLORS.some((c) => sc[c] === null)) return;
  const gains = skirmishGains(m, sc);
  for (const side of box.querySelectorAll(':scope > .standing-side')) {
    const row = side.querySelector('.skirmish-bar-row');
    if (!row) continue;
    let gain = row.querySelector('.skirmish-gain');
    if (!gain) {
      gain = document.createElement('span');
      gain.className = 'skirmish-gain';
      gain.title = 'VP this skirmish gives the team in its place now';
      row.appendChild(gain);
    }
    setText(gain, gains[sideColorOf(side)]);
  }
}

// When js/highlights.js has loaded: the VP of each place, and an open VP race.
function paintSkirmishGains() {
  for (const grid of [standingsGridNA, standingsGridEU]) {
    for (const box of grid.querySelectorAll(':scope > .standing-match')) {
      const m = gainsMatch.get(box);
      if (m) paintSkirmishGainsOf(box, m);
    }
  }
  redrawReadLate();
}

// VP ties are common; war score breaks them.
function rankMatchByVictoryPoints(match) {
  const ranked = COLORS
    .map((color) => ({
      color,
      vp: Number(match.victory_points?.[color] ?? 0),
      score: Number(match.scores?.[color] ?? 0),
    }))
    .sort((a, b) => (b.vp - a.vp) || (b.score - a.score));

  const rankByColor = {};
  ranked.forEach((entry, i) => { rankByColor[entry.color] = i + 1; });
  return rankByColor;
}

// Null until the standings have answered for this region: before that the cache
// holds only the matches a lookup read, and its highest tier is not the last.
function getMaxTierForRegion(regionCode) {
  if (!standingsRegions.has(regionCode)) return null;
  let max = null;
  for (const id of matchDataCache.keys()) {
    if (!id.startsWith(`${regionCode}-`)) continue;
    const tier = Number(id.split('-')[1]);
    if (!Number.isNaN(tier) && (max === null || tier > max)) max = tier;
  }
  return max;
}

const MOVEMENT_SYMBOLS = { up: '▲', down: '▼' };

// 1st promotes, 2nd stays, 3rd relegates, unless there is nowhere to go; a relink
// moves the teams the same way.
function getRelinkMovement(rank, tierNum, maxTierForRegion) {
  const tier = Number(tierNum);
  if (rank === 1) {
    if (tier === 1) return { dir: 'stay', label: 'Already the top tier' };
    return { dir: 'up', label: 'Moves up next reset' };
  }
  if (rank === 2) return { dir: 'stay', label: 'Stays in this tier next reset' };
  // Whether there is a tier below is not known: no mark, rather than a guess.
  if (maxTierForRegion == null) return { dir: 'unknown', label: '' };
  if (tier === maxTierForRegion) return { dir: 'stay', label: 'Already the bottom tier' };
  return { dir: 'down', label: 'Moves down next reset' };
}

function srOnly(text) {
  const el = document.createElement('span');
  el.className = 'sr-only';
  el.textContent = text;
  return el;
}

function buildMovementIndicator(regionCode, tierNum, rank) {
  const maxTier = getMaxTierForRegion(regionCode);
  const { dir, label } = getRelinkMovement(rank, tierNum, maxTier);
  const el = document.createElement('span');
  el.className = `movement-indicator movement-${dir}`;
  if (label) el.title = label;
  if (dir === 'stay') {
    const bar = document.createElement('span');
    bar.className = 'movement-bar';
    el.appendChild(bar);
  } else if (dir !== 'unknown') {
    el.textContent = MOVEMENT_SYMBOLS[dir];
  }
  if (label) {
    el.appendChild(srOnly(label));
    makeTipTarget(el);
  }
  return el;
}

function formatKd(kills, deaths) {
  if (deaths > 0) return (kills / deaths).toFixed(2);
  return '\u2013';
}

// Read from the written number, not the counts: 999/1000 is written 1.00 and has no colour.
function kdTone(kills, deaths) {
  const written = Number(formatKd(kills, deaths));
  if (written > 1) return 'good';
  return written < 1 ? 'bad' : null;
}

// The page is in English: 26,978 in any browser, never the 26.978 of a German one beside a K/D of 1.30.
// VP go without it, four digits at most, as players write them: 1411.
function withCommas(n) {
  return n.toLocaleString('en-US');
}

// 11,434 -> 11.4k; below 1,000 the number as it is.
function formatCompact(n) {
  if (n >= 1000) return `${(n / 1000).toFixed(1)}k`;
  return String(n);
}

