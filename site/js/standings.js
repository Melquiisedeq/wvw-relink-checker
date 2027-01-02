'use strict';
// Standings: loading both regions' live matches and rendering a tier's sides.

// Grey blocks in the shape of the real thing while the first request is in flight.
function showStandingsSkeleton(gridEl) {
  gridEl.textContent = '';
  for (let i = 0; i < 3; i++) {
    const box = document.createElement('div');
    box.className = 'skel-match';
    const title = document.createElement('div');
    title.className = 'skel skel-title';
    box.appendChild(title);
    for (let r = 0; r < 3; r++) {
      const row = document.createElement('div');
      row.className = 'skel skel-row';
      box.appendChild(row);
    }
    gridEl.appendChild(box);
  }
}

// Last VP / skirmish per side, not kept on the cards: a rebuilt card (renderStandingsRegion) compares against the one it
// replaces. start and skirmishId tell a figure of another week or skirmish, which is never a rise.
const prevSideStats = new Map(); // `${matchId}:${color}` -> { vp, skirmish, pct, start, skirmishId }

// Drops the entries of a tier drawn as last week's or as a line-up (js/panels.js).
function forgetSideStats(matchId) {
  for (const color of COLORS) prevSideStats.delete(`${matchId}:${color}`);
}

// The tier a team of last week's line-up plays in this week, when this page holds that match live; otherwise the team
// would stand in two tiers at once.
function newerTierOfTeam(match, teamId) {
  const region = match.id.split('-')[0];
  const start = Date.parse(match.start_time);
  for (const m of matchDataCache.values()) {
    if (m.id === match.id || !m.id.startsWith(`${region}-`) || !matchIsLive(m)) continue;
    if (Date.parse(m.start_time) > start && colorForTeam(m, teamId)) return m.id.split('-')[1];
  }
  return null;
}

// Every team the page knows in a region: the fixed table plus what the cached
// bodies name (one body per tier, so the bodies alone fall short). Table ids are 1 + region (NA 11xxx, EU 12xxx).
function regionTeamIds(regionCode) {
  const ids = new Set(Object.keys(TEAM_NAMES).filter((id) => id.startsWith(`1${regionCode}`)));
  for (const m of matchDataCache.values()) {
    if (!m.id.startsWith(`${regionCode}-`)) continue;
    for (const color of COLORS) {
      const teamId = matchTeamId(m, color);
      if (teamId) ids.add(teamId);
    }
  }
  return ids;
}

// With exactly one tier still on last week and the rest live, the teams left over are the late tier's line-up; null
// unless the count closes (3 per tier).
function deduceLineup(matches, allTeams, tierCount) {
  const live = matches.filter(matchIsLive);
  const newest = Math.max(...live.map((m) => Date.parse(m.start_time)));
  const late = matches.filter((m) => !matchIsLive(m) || Date.parse(m.start_time) < newest);
  if (!live.length || late.length !== 1 || allTeams.size !== 3 * tierCount) return null;
  const taken = new Set();
  for (const m of matches) {
    if (m === late[0]) continue;
    for (const color of COLORS) taken.add(matchTeamId(m, color));
  }
  const left = [...allTeams].filter((id) => !taken.has(id));
  if (left.length !== 3) return null;
  // A relink can end the last tier, its teams left with none. A plain reset keeps two of them there and moves one up.
  if (late[0].id.endsWith(`-${tierCount}`) && tiersFilled.has(late[0].id)) {
    const above = live.find((m) => m.id.endsWith(`-${tierCount - 1}`));
    const was = COLORS.map((color) => matchTeamId(late[0], color));
    if (!above || was.filter((id) => left.includes(id)).length !== 2
      || !COLORS.some((color) => was.includes(matchTeamId(above, color)))) return null;
  }
  left.sort((a, b) => getTeamName(a).localeCompare(getTeamName(b)));
  const [red, blue, green] = left.map((id) => [Number(id)]);
  return { id: late[0].id, lineupOnly: true, all_worlds: { red, blue, green } };
}

// A tier between weeks: rows without anything that would read as a standing
// (rank, colour, points, stats, bar). A line-up only (match.lineupOnly) is this week's: same rows, its own line.
const LINEUP_NOTE = "This week's line-up \u00b7 scores not in yet";

function buildStandingsStale(match) {
  const wrap = document.createElement('div');
  const isNA = match.id.startsWith('1-');
  for (const color of COLORS) {
    const teamId = matchTeamId(match, color);
    if (!teamId) continue;
    const name = getTeamName(teamId);
    const row = document.createElement('div');
    row.className = 'standing-stale';
    const label = document.createElement('span');
    label.className = 'standing-side-name';
    label.textContent = name;
    row.appendChild(label);
    const tier = match.lineupOnly ? null : newerTierOfTeam(match, teamId);
    if (tier) {
      const moved = document.createElement('span');
      moved.className = 'standing-moved';
      moved.textContent = `\u2192 Tier ${tier}`;
      moved.title = `This week: Tier ${tier}`;
      row.appendChild(moved);
    }
    // The community sheet is NA only.
    if (isNA) row.appendChild(buildServerGuildsButton(name));
    wrap.appendChild(row);
  }
  const note = document.createElement('p');
  note.className = 'standings-waiting';
  note.textContent = match.lineupOnly ? LINEUP_NOTE : "Last week's line-up \u00b7 waiting on the game";
  wrap.appendChild(note);
  return wrap;
}

// The numbers that changed in this repaint, flashed together by flashChanges.
const pendingFlashes = []; // [valueEl, delta]

// Flashes each changed number, pulses its card and floats the delta. A class removed and re-added restarts its animation
// only across a layout, hence one.
function flashChanges() {
  const list = pendingFlashes.splice(0).filter(([, delta]) => Number.isFinite(delta));
  if (!list.length) return;
  const sides = new Set(list.map(([el]) => el.closest('.standing-side')).filter(Boolean));
  let restart = false;
  for (const [el] of list) if (el.classList.contains('value-changed')) { el.classList.remove('value-changed'); restart = true; }
  for (const s of sides) if (s.classList.contains('side-pulse')) { s.classList.remove('side-pulse'); restart = true; }
  if (restart) void document.body.offsetWidth; // restart the animations from zero
  for (const [el] of list) el.classList.add('value-changed');
  for (const s of sides) s.classList.add('side-pulse');

  // Deferred a frame: showRegion hangs the guild-found strip after this, which moves the cards. The delta sits on <body>
  // because the card clips its corners.
  requestAnimationFrame(() => {
    const rects = list.map(([el]) => el.getBoundingClientRect());
    list.forEach(([, delta], i) => {
      const rect = rects[i];
      if (rect.width === 0 && rect.height === 0) return; // never made it onto the page
      const tag = document.createElement('span');
      tag.className = delta > 0 ? 'delta delta-up' : 'delta delta-down';
      tag.textContent = `${delta > 0 ? '+' : ''}${withCommas(delta)}`;
      tag.style.left = `${rect.left + rect.width / 2}px`;
      tag.style.top = `${rect.top - 4}px`;
      document.body.appendChild(tag);
      setTimeout(() => tag.remove(), 1700);
    });
  });
}

// The classes go when the flash ends, so the next repaint flashes only what changed.
document.addEventListener('animationend', (e) => {
  const t = e.target;
  if (!(t instanceof Element)) return;
  if (e.animationName === 'value-flash') t.classList.remove('value-changed');
  else if (e.animationName === 'side-pulse') t.classList.remove('side-pulse');
});

// After the search's arrow (js/search.js): a strip with the guild's name hangs from its team's card.
// A refresh can move or rebuild the cards, so it hangs the strip again until `until`.
let guildFound = null; // { teamName, guildName, until }

function paintGuildFound(root, fresh) {
  if (!guildFound) return null;
  const left = guildFound.until - Date.now();
  if (left <= 0) { guildFound = null; return null; }
  let card = null;
  for (const n of root.querySelectorAll('.standing-side .standing-side-name')) {
    if (n.textContent === guildFound.teamName) { card = n.closest('.standing-side'); break; }
  }
  if (!card) return null;
  const next = card.nextElementSibling;
  if (next && next.classList.contains('guild-found-strip')) next.remove();
  const color = COLORS.find((c) => card.classList.contains(`side-${c}`)) || 'blue';
  const strip = document.createElement('div');
  strip.className = `guild-found-strip side-${color}`;
  if (!fresh) strip.classList.add('is-settled');
  const who = document.createElement('span');
  who.className = 'guild-found-name';
  who.textContent = guildFound.guildName;
  const note = document.createElement('span');
  note.className = 'guild-found-note';
  note.textContent = ' \u00b7 from your search';
  strip.append(who, note);
  card.after(strip);
  setTimeout(() => {
    strip.classList.add('is-leaving');
    setTimeout(() => strip.remove(), 300);
  }, left);
  return card;
}

const RESET_NOTE = 'Weekly reset \u00b7 new matchups arriving';

// The live-dot beside the synced time on success, plain text otherwise. An existing dot stays, so it keeps pulsing.
function setStandingsStatus(el, synced, text) {
  clearRetryAlert(el);
  const [had, time] = el.childNodes;
  if (synced && el.childNodes.length === 2 && had.classList?.contains('live-dot') && time.nodeType === Node.TEXT_NODE) {
    if (time.nodeValue !== text) time.nodeValue = text;
    return;
  }
  el.textContent = '';
  if (!synced) {
    // The status line is silent; the failure is spoken by the alert beside it.
    const seen = document.createElement('span');
    seen.setAttribute('aria-hidden', 'true');
    seen.textContent = text;
    el.appendChild(seen);
    const alert = retryAlertOf(el);
    alert.classList.add('standings-alert-quiet');
    alert.textContent = text;
    return;
  }
  const dot = document.createElement('span');
  dot.className = 'live-dot';
  dot.title = 'Checks for new standings every half minute or so while you use the page';
  el.appendChild(dot);
  el.appendChild(document.createTextNode(text));
}

// A failed answer must not shimmer behind its error line.
function clearSkeleton(gridEl) {
  if (gridEl.querySelector('.skel-match')) gridEl.textContent = '';
}

// region -> { gridEl, matches, live }: the board drawn, and its matches whose week was running then.
const liveBoards = new Map();
let weekEndTimer = null;
const WEEK_END_LOOK_MS = 30 * 1000;   // the longest wait: a timer set before a computer slept runs late by the sleep

function drawRegion(gridEl, matches, label) {
  liveBoards.set(label, { gridEl, matches, live: matches.filter(matchIsLive) });
  withFavorite(() => holdFavoriteTurn());
  renderStandingsRegion(gridEl, matches);
  paintGuildFound(gridEl, false);
  withFavorite(() => paintFavorite());
  markAfterRepaint();
}

// The instant a match on show ends, its region is drawn again from the bodies in hand, reading nothing: until the next
// load the ended week's numbers would pass for live ones. The search's card is looked at too (renewAnswer).
function watchWeekEnd() {
  clearTimeout(weekEndTimer);
  let ended = false;
  for (const [label, { gridEl, matches, live }] of [...liveBoards]) {
    if (live.every(matchIsLive)) continue;
    ended = true;
    keepingFocus(gridEl, () => keepingPopover(gridEl, () => drawRegion(gridEl, matches.map((m) => matchDataCache.get(m.id) || m), label)));
  }
  if (ended) {
    paintMapBadges();   // and the Highlights
    showArrow();
    if (bannerMayDraw) updateRelinkBanner();
  }
  renewAnswer();
  const ends = [...liveBoards.values()].flatMap((b) => b.live.map((m) => Date.parse(m.end_time)));
  if (ends.length || shownAnswer) weekEndTimer = setTimeout(watchWeekEnd, Math.min(Math.max(0, Math.min(...ends) - steadyNow()), WEEK_END_LOOK_MS));
}

// Draws a grid again under an open popover: its button takes the place of the new one of the same name, the popover
// beside it. With none, or with that one's figures of another week, what it explains is gone from the board, and it closes.
function keepingPopover(gridEl, draw) {
  const held = activeTrigger && gridEl.contains(activeTrigger) ? activeTrigger : null;
  draw();
  if (!held || gridEl.contains(held)) return;
  const nameOf = (b) => (b.getAttribute('aria-label') || '').split(' \u2014 ')[0];
  const twin = [...gridEl.querySelectorAll('button')].find((b) => nameOf(b) && nameOf(b) === nameOf(held));
  const weekOf = (b) => popoverMatches.get(b)?.start_time;
  if (!twin || weekOf(twin) !== weekOf(held)) {
    if (twin) activeTrigger = twin;   // closePopover gives it the focus: the old button, off the page, cannot take it
    closePopover();
    return;
  }
  twin.replaceWith(held);
  // Not at once: the highlights, painted later in this task, change height and move the board under them.
  requestAnimationFrame(repositionOnScroll);
}

// A control of the board, to be found again on the next one: what it is, whose (no team: a tier's own key) and where.
function boardSpot(el) {
  const cards = '.standing-side, .standing-stale';
  const box = el.closest('.standing-match');
  const card = el.closest(cards);
  return {
    kind: [...el.classList].find((c) => c !== 'icon-btn'),
    team: card?.querySelector('.standing-side-name').textContent,
    tier: box.dataset.matchId,
    at: [...box.querySelectorAll(cards)].indexOf(card),
  };
}

// Draws a grid again under the keyboard. A control replaced, or moved without moveBefore, drops the focus to <body>, as
// does a balloon that closes with no button left: it goes to the same control of the same team. With the control gone, to
// the card's first; with the team, to the card in its place; with neither, to the tier, or to its like in the first tier
// with one. Outside keepingPopover, which swaps buttons after the drawing.
function keepingFocus(gridEl, draw) {
  const on = document.activeElement;
  const held = activePopover?.contains(on) ? activeTrigger : on;
  const was = held?.closest('.standing-match')?.parentElement === gridEl && boardSpot(held);
  draw();
  if (!was || document.activeElement !== document.body) return;
  const near = (el) => {
    const s = boardSpot(el);
    return 8 * (s.team === was.team) + (s.tier === was.tier) * (2 + 4 * (s.at === was.at)) + (s.kind === was.kind);
  };
  const [back] = [...gridEl.querySelectorAll('button, [tabindex]')].sort((a, b) => near(b) - near(a));
  back?.focus({ preventScroll: true });
}

// One region onto the page. A failed region keeps what it last rendered, except at the first load, when only the
// skeleton is up.
function showRegion(gridEl, statusEl, matches, label, syncedAt, failed) {
  const resetting = regionResetting(label, steadyNow());
  if (matches && (matches.length || !resetting)) {
    keepingFocus(gridEl, () => keepingPopover(gridEl, () => drawRegion(gridEl, matches, label)));
    watchWeekEnd();
  } else clearSkeleton(gridEl);
  // A region filled with nothing but the week that ended (fillAfterReset) is still an empty answer.
  const ok = !!matches && matches.length > 0 && !(resetting && regionShort(label) && !matches.some(matchIsLive));
  if (ok) return setStandingsStatus(statusEl, true, syncedAt);
  // null is a failed request, asked again; [] is an empty answer. Right after the region's reset both are asked again and
  // leave the table up.
  if (matches === null || resetting) failed.push({ el: statusEl, label: `${label} standings`, region: label });
  else setStandingsStatus(statusEl, false, `Couldn't load ${label} standings.`);
}

// The fallback when the one request fails: the id list, then one request per region. null is a failed region, [] an
// answer with no matches; kept apart so one region's failure cannot discard the other's answer.
async function loadStandingsByRegion() {
  const idList = await fetchJson(`${API_BASE}/wvw/matches`);
  if (!Array.isArray(idList) || idList.length === 0) {
    throw new Error('No active matches returned');
  }

  const naIds = idList.filter((id) => id.startsWith('1-'));
  const euIds = idList.filter((id) => id.startsWith('2-'));

  const fetchRegion = async (ids, region) => {
    if (ids.length === 0) return [];
    const data = await fetchMatches(`${API_BASE}/wvw/matches?ids=${ids.map(encodeURIComponent).join(',')}`,
      REQUEST_TIMEOUT_MS, [region]);
    return Array.isArray(data) ? data : [];
  };

  const [naMatches, euMatches] = await Promise.all([
    fetchRegion(naIds, '1').catch(() => null),
    fetchRegion(euIds, '2').catch(() => null),
  ]);
  return [idList, naMatches, euMatches];
}

// Puts the column js/region.js chose on the left in the DOM, not only on screen, so Tab and screen readers follow it. On
// a wide screen the middle column sits between the two (css/layout.css lays them out by `order`, which Tab ignores);
// below it, the middle comes first. The pre-paint override in css/layout.css switches off with the swap.
const RAILS_WIDE = matchMedia('(min-width:1400px)');
function placeRails() {
  const na = standingsGridNA.closest('.rail');
  const eu = standingsGridEU.closest('.rail');
  const mid = document.querySelector('main.wrap');
  const [first, second] = railFirst() === 'eu' ? [eu, na] : [na, eu];
  const wide = RAILS_WIDE.matches;
  const kids = [...mid.parentNode.children];
  const want = wide ? [first, mid, second] : [mid, first, second];
  if (want.some((el, i) => kids[i] !== el)) {
    // Only the columns move, never the middle: its open list and its animations stay.
    const focused = document.activeElement;
    if (wide) { mid.before(first); mid.after(second); } else mid.after(first, second);
    if (focused !== document.activeElement && focused.closest('.rail')) focused.focus({ preventScroll: true });
  }
  first.classList.replace('rail-right', 'rail-left');
  second.classList.replace('rail-left', 'rail-right');
  document.documentElement.classList.add('rails-placed');
}

// The swap button: the other column first, remembered. An open popover closes first, and the button gets its focus back
// after it moves. The columns and the relink bar's halves slide by FLIP; not View Transitions, which freeze the page on
// columns this tall.
const SWAP_MS = 650;
const SWAP_EASE = 'cubic-bezier(.45, 0, .2, 1)';

// The relink bar's labels and countdowns, keyed to be found again after updateRelinkBanner rebuilds them.
function bannerHalves() {
  const out = new Map();
  let region = null;
  for (const el of relinkBanner.querySelectorAll('.region, .time')) {
    if (el.classList.contains('region')) {
      region = el.textContent.trim();
      if (region === 'NA' || region === 'EU') out.set(region, el);
    } else {
      out.set(region + ' time', el);
    }
  }
  return out;
}

function swapRails(btn) {
  if (activePopover) closePopover();
  const rails = [...document.querySelectorAll('.rail')];
  const railsWere = new Map(rails.map((r) => [r, r.getBoundingClientRect()]));
  const halvesWere = new Map([...bannerHalves()].map(([k, el]) => [k, el.getBoundingClientRect()]));

  const next = railFirst() === 'eu' ? 'na' : 'eu';
  document.documentElement.dataset.railFirst = next;
  try { localStorage.setItem(RAIL_FIRST_KEY, next); } catch {}
  placeRails();
  updateRelinkBanner();
  btn.focus({ preventScroll: true });

  for (const r of rails) {
    const was = railsWere.get(r);
    const now = r.getBoundingClientRect();
    const dx = was.left - now.left;
    const dy = was.top - now.top;
    if (!dx && !dy) continue;
    r.classList.add('is-swapping');
    // Linear time, eased per step: the fade must cover the whole middle stretch.
    r.animate([
      { transform: `translate(${dx}px, ${dy}px)`, opacity: 1, easing: 'ease-in' },
      { transform: `translate(${dx * .7}px, ${dy * .7}px) scale(.92)`, opacity: .08, offset: .3 },
      { transform: `translate(${dx * .3}px, ${dy * .3}px) scale(.92)`, opacity: .08, offset: .7, easing: 'ease-out' },
      { transform: 'none', opacity: 1 },
    ], { duration: SWAP_MS }).finished.finally(() => r.classList.remove('is-swapping'));
  }
  for (const [key, el] of bannerHalves()) {
    const was = halvesWere.get(key);
    if (!was) continue;
    const dx = was.left - el.getBoundingClientRect().left;
    if (!dx) continue;
    // The halves cross on one line: one rises, the other dips.
    const lift = dx > 0 ? -7 : 7;
    el.classList.add('is-swapping');
    el.animate([
      { transform: `translateX(${dx}px)`, opacity: 1 },
      { transform: `translate(${dx / 2}px, ${lift}px)`, opacity: .35, offset: .5 },
      { transform: 'none', opacity: 1 },
    ], { duration: SWAP_MS, easing: SWAP_EASE })
      .finished.finally(() => el.classList.remove('is-swapping'));
  }
}

// Every match of both regions in one request, the one index.html preloads. null on failure.
async function fetchAllMatches(timeoutMs) {
  try {
    const all = await fetchMatches(`${API_BASE}/wvw/matches?ids=all`, timeoutMs, ['1', '2']);
    const ok = Array.isArray(all) ? all.filter(isMatchBody) : [];
    return ok.length > 0 ? ok : null;
  } catch {
    return null;
  }
}

// ---- After a failed load ---------------------------------------------
// A failed load is asked again twice, each at a random moment inside its window (STANDINGS_RETRY_WINDOWS_MS), then left
// to the 5-minute cycle; a button asks now. Never decided by navigator.onLine or navigator.connection: neither is reliable.
let standingsRegions = new Set();  // region codes ('1', '2') whose standings have answered
let standingsTiers = new Map();    // region code -> how many tiers the game's last non-empty list gave it
let standingsEverLoaded = false;   // the long deadline is for the first one only
let standingsInFlight = false;
let standingsExtraUsed = 0;        // extra tries spent since the last cycle load
let standingsFailed = [];          // { el, label, region } of what the last load left unloaded
let standingsRetry = null;         // { timer, tick } while an extra try is waiting
// A failed region keeps the peek off the board, but not one short after its reset: our copy may turn a tier of it at any moment.
const boardFailed = () => standingsFailed.some((f) => !regionShort(f.region));

function cancelStandingsRetry() {
  if (!standingsRetry) return;
  clearTimeout(standingsRetry.timer);
  clearInterval(standingsRetry.tick);
  standingsRetry = null;
}

// The "Try again" button, here and in the guild search. The status line it sits in is built once and only its text
// changes, so keyboard focus survives the countdown; the live region gets a steady sentence, not the counting number.
function buildRetryButton(onClick) {
  const btn = document.createElement('button');
  btn.type = 'button';
  btn.className = 'retry-btn';
  btn.innerHTML = '<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" '
    + 'stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">'
    + '<path d="M20 11a8 8 0 1 0-2.3 5.7"/><path d="M20 4v7h-7"/></svg>';
  btn.appendChild(document.createTextNode('Try again'));
  btn.addEventListener('click', onClick);
  return btn;
}

function retryAlertOf(statusEl) {
  return statusEl.closest('.standings-card').querySelector('.standings-alert');
}
function clearRetryAlert(statusEl) {
  const el = retryAlertOf(statusEl);
  el.classList.remove('standings-alert-quiet');
  el.textContent = '';
}

function paintRetryStatus(statusEl, spoken, visible, busy, calm) {
  const el = retryAlertOf(statusEl);
  statusEl.textContent = '';
  let btn = el.querySelector('.retry-btn');
  if (!btn) {
    el.classList.remove('standings-alert-quiet');
    el.textContent = '';
    const msg = document.createElement('span');
    const spin = document.createElement('span');
    spin.className = 'spinner';
    const sr = document.createElement('span');
    sr.className = 'sr-only';
    const vis = document.createElement('span');
    vis.className = 'retry-vis';
    vis.setAttribute('aria-hidden', 'true');
    msg.append(spin, sr, vis);
    btn = buildRetryButton(retryStandingsNow);
    el.append(msg, btn);
  }
  const sr = el.querySelector('.sr-only');
  const vis = el.querySelector('.retry-vis');
  if (sr.textContent !== spoken) sr.textContent = spoken;
  if (vis.textContent !== visible) vis.textContent = visible;
  el.querySelector('.spinner').style.display = busy ? '' : 'none';
  btn.setAttribute('aria-disabled', busy ? 'true' : 'false');
  btn.style.display = calm ? 'none' : '';
}

function planStandingsRetry() {
  // `texts(f)`: the [spoken, visible] pair of one failed board; a region in its reset says so instead.
  const paint = (texts) => {
    for (const f of standingsFailed) {
      const reset = f.region && regionResetting(f.region, steadyNow());
      const [spoken, visible] = reset ? [RESET_NOTE, RESET_NOTE] : texts(f);
      paintRetryStatus(f.el, spoken, visible, false, reset);
    }
  };
  if (standingsExtraUsed >= STANDINGS_RETRY_WINDOWS_MS.length) {
    paint((f) => {
      const text = `Couldn't load ${f.label}. It will try again in a few minutes.`;
      return [text, text];
    });
    return;
  }
  const [lo, hi] = STANDINGS_RETRY_WINDOWS_MS[standingsExtraUsed];
  const ms = lo + Math.random() * (hi - lo);
  let left = Math.ceil(ms / 1000);
  const spoken = "Couldn't load the standings. Trying again shortly.";
  const show = () => paint(() => [spoken, `Couldn't load standings. Trying again in ${left} s…`]);
  show();
  standingsRetry = {
    // A load may close an open popover of figures or move an anchored one, so the try waits, uncounted.
    timer: setTimeout(function fire() {
      if (activeTrigger || standingsInFlight) standingsRetry.timer = setTimeout(fire, 5000);
      else retryStandingsNow();
    }, ms),
    tick: setInterval(() => { if (left > 1) { left--; show(); } }, 1000),
  };
}

// The button, and the timer when it runs out. While an extra try is waiting it takes that try's place; after the last
// one it is a try of its own.
function retryStandingsNow() {
  if (standingsInFlight) return;
  loadStandings(standingsRetry ? 'retry' : 'manual');
}

// ---- Our copy inside the reset window ---------------------------------
// The game serves partial lists, both weeks' tiers and, on a relink, a new week published then
// taken back; our copy keeps a newer week once written. A copy body of a later week than the one
// kept turns its tier alone (copyTurnsTier).
const REGION_CODE = { NA: '1', EU: '2' };

const assignOf = (region) => (region === 'NA' ? assignNA : assignEU);
// The reset that began at `last` rebuilds the teams: the game's assignment timer names it, or, once that has moved on to
// the next relink, NA's date of that night, from the timer or the /api/relink window; an unknown timer counts as one.
function relinkReset(region, last) {
  const at = assignOf(region);
  const near = (t, reset) => t !== null && Math.abs(t - reset) < RESET_ARRIVAL_MS;
  const night = region === 'NA' ? last : nextResetOf('NA', last);
  const own = relinkState ? relinkState.window * 1000 : null;
  return at === null || near(at, last) || [assignNA, assignPastNA, own].some((t) => near(t, night));
}

// A region the game's list leaves out, or gives short of a tier, after a reset: region -> that reset (ms). Until a list
// gives it whole, the tiers left out stay on show (fillAfterReset). Past RESET_FILL_MS of the reset a missing region is
// an empty answer.
const shortSince = new Map();
const RESET_FILL_MS = 24 * 60 * 60 * 1000;
const sinceReset = (region) => steadyNow() - lastResetOf(region, steadyNow());
const regionShort = (region) => shortSince.get(region) === lastResetOf(region, steadyNow()) && sinceReset(region) < RESET_FILL_MS;
// Of a region the game gives in part, how long last week's body stands for a tier it left out: the assignment timer may
// already name the next relink, so a tier this one ended looks like one still to come.
const TIER_FILL_MS = 2 * 60 * 60 * 1000;
// The ids on the board that fillAfterReset put there, the game's list having left them out.
const tiersFilled = new Set();

// Whether the last reset, in its first minutes, is a relink's.
const relinkArriving = (region) => sinceReset(region) < RESET_ARRIVAL_MS && relinkReset(region, lastResetOf(region, steadyNow()));

// Whether the copy may turn a tier of `region`: the readers are going (the newest of `ats`, ms, on the servers' clock),
// and it is not a relink's first minutes, whose teams are the game's to tell.
function copyTurnsTier(region, ats) {
  if (relinkArriving(region)) return false;
  return Date.now() - ownClockLead - Math.max(0, ...ats) <= LATEST_SUMMARY_FRESH_MS;
}
const bodyAts = (bodies) => bodies.map((b) => latestBodyAt.get(b) || 0);

// For offerLatest (js/api.js): a copy body of a later week than the one kept, its region short, in its reset window or in a
// relink's first minutes, is held back unless it is the week of that reset and copyTurnsTier.
function copyWeekHeldBack(body, bodies) {
  const region = body.id[0] === '1' ? 'NA' : 'EU';
  const kept = newestMatches.get(body.id);
  const start = Date.parse(body.start_time);
  return !!kept && (regionShort(region) || regionResetting(region, steadyNow()) || relinkArriving(region))
    && start > Date.parse(kept.match.start_time)
    && !(start === lastResetOf(region, steadyNow()) && copyTurnsTier(region, bodyAts(bodies)));
}

// The region's `list` as the game gave it, whole again after a reset: each tier left out comes from the copy or from
// this page, on the new week or, still to turn, on the one that ended. A relink may end a tier, so there last week's
// fill only a list the game gave none of (`told`); after any reset, one it gave in part only for TIER_FILL_MS. With the
// timer unread the tier stays: the region is then short, and each cycle asks the game again. Null (a failed read) stays null.
async function fillAfterReset(region, list) {
  const last = lastResetOf(region, steadyNow());
  if (!list) return list;
  const inRegion = (id) => id[0] === REGION_CODE[region];
  for (const id of [...tiersFilled]) if (inRegion(id)) tiersFilled.delete(id);
  if (sinceReset(region) >= RESET_FILL_MS) return list;
  const listed = new Set(list.map((m) => m.id));
  const told = list.some((m) => !filledIn.has(m.id));
  const relink = assignOf(region) !== null && relinkReset(region, last);
  const from = told && (relink || sinceReset(region) >= TIER_FILL_MS) ? last : last - RELINK_WEEK_MS;
  const leftOut = (bodies) => bodies.filter((m) => inRegion(m.id) && !listed.has(m.id) && Date.parse(m.start_time) >= from);
  const kept = () => [...newestMatches.values()].map((k) => k.match);
  if (told && !leftOut([...kept(), ...latestWhole]).length) {
    shortSince.delete(region);
    return list;
  }
  shortSince.set(region, last);
  const reading = latestPlain ? latestPlain.bodies : latestGapOver(Date.now()) ? startLatest() : null;
  if (reading) await Promise.race([reading, sleep(LATEST_WAIT_MS)]);
  keepFirstSights(region);
  offerLatest(latestWhole);
  const filled = leftOut(kept());
  for (const m of filled) tiersFilled.add(m.id);
  return [...newestBoard(list), ...filled].sort((a, b) => byId(a.id, b.id));
}

// The copy's tiers of `region` this page has never held: one on the week of the last reset when copyTurnsTier, one of a
// week before only as ended.
function keepFirstSights(region) {
  const last = lastResetOf(region, steadyNow());
  for (const b of latestWhole) {
    if (b.id[0] !== REGION_CODE[region] || newestMatches.has(b.id)) continue;
    const start = Date.parse(b.start_time);
    if (start < last ? !matchIsLive(b) : start === last && copyTurnsTier(region, bodyAts(latestWhole))) keepNewestMatch(b);
  }
}

// For the peek: a region short, or in the RESET_FILL_MS of a reset that is not a relink's, with a tier on show on a later
// week in the summary. Not regionResetting, over at the first tier that turns or at 15 minutes: the tiers after that
// would wait for the game. The read it asks for is of the copy, which copyWeekHeldBack still judges.
function summaryTurned(region) {
  const last = lastResetOf(region, steadyNow());
  return (regionShort(region) || (sinceReset(region) < RESET_FILL_MS && !relinkReset(region, last)))
    && [...matchDataCache.values()].some((m) => m.id[0] === REGION_CODE[region]
      && latestSummary.get(m.id)?.start > Date.parse(m.start_time))
    && copyTurnsTier(region, [...latestSummary.values()].map((e) => e.at || 0));
}

// True when every region that has answered has all its tiers in hand; a region whose tiers the game has not yet listed is
// not. The copy draws only the matches in hand, so a region the game's list left out (loadStandings drops it), or one
// whose tiers a search put back alone (getMatchForTeam), comes back by the game's whole list; the peek, which reads no
// game, leaves it to the next cycle.
function regionsInHand() {
  const held = new Map();
  for (const id of matchDataCache.keys()) held.set(id[0], (held.get(id[0]) || 0) + 1);
  return [...standingsRegions].every((code) => held.get(code) >= (standingsTiers.get(code) ?? Infinity));
}

// Loads every active match (NA + EU) and draws the standings. Cached, so a later guild check reuses them.
async function loadStandings(origin = 'cycle') {
  if (standingsInFlight) return;
  standingsInFlight = true;
  const failed = [];
  // A peek's load reads our copy alone: the extra try of the game that is waiting stays.
  if (origin !== 'peek') {
    cancelStandingsRetry();
    for (const f of standingsFailed) paintRetryStatus(f.el, 'Trying again.', 'Trying again…', true,
      f.region && regionResetting(f.region, steadyNow()));
  }
  if (origin === 'cycle') standingsExtraUsed = 0;
  else if (origin === 'retry') standingsExtraUsed++;
  // A refresh has the old table to fall back on; the first load does not.
  const timeoutMs = standingsEverLoaded ? REQUEST_TIMEOUT_MS : SLOW_REQUEST_TIMEOUT_MS;
  try {
    const asked = Date.now();
    let idList, naMatches, euMatches;
    // A peek's load reads /api when the summary is ahead; with nothing newer in hand it leaves the board be. So does a
    // cycle whose copy is fresh and holds the weeks on show with no region resetting: the copy draws the board, and the
    // game is asked, in one read, only for the matches whose own `at` is old. The summary is read first when the one in
    // hand is too old to say; that read of the game may have asked the copy already.
    let fromHand = origin === 'peek', askCopy = peekCopy;
    if (origin === 'cycle' && standingsEverLoaded && !standingsFailed.length && matchDataCache.size && regionsInHand()
      && !regionResetting('NA', steadyNow()) && !regionResetting('EU', steadyNow())) {
      let held = copyHolds([...matchDataCache.values()]);
      if (!held) {
        try {
          const sum = await fetchOwnApi(LATEST_SUMMARY_URL, 'no-store');
          if (sum && typeof sum === 'object') latestSummaryLearn(sum);
        } catch { /* the game is read, as ever */ }
        held = copyHolds([...matchDataCache.values()]);
      }
      fromHand = !!held;
      askCopy = [...matchDataCache.values()].some(summaryAhead);
      const stalled = held ? [...matchDataCache.keys()].filter((id) => !held.includes(id)) : [];
      if (stalled.length) {
        const copyReadAt = latestAskedAt;
        try {
          await fetchMatches(`${API_BASE}/wvw/matches?ids=${stalled.map(encodeURIComponent).join(',')}`, timeoutMs);
        } catch { /* the copy answers for them */ }
        if (latestAskedAt !== copyReadAt) askCopy = false;
      }
    }
    let all = fromHand ? await latestBoard(askCopy) : await fetchAllMatches(timeoutMs);
    let fromCopy = fromHand && !!all;
    if (!all && fromHand) {
      if (origin === 'peek' || !askCopy) return;
      all = await fetchAllMatches(timeoutMs);
    }
    if (!all) {
      try {
        [idList, naMatches, euMatches] = await loadStandingsByRegion();
      } catch (err) {
        all = await copyBoard(err);
        fromCopy = true;
      }
    }
    if (all) {
      idList = all.map((m) => m.id);
      naMatches = all.filter((m) => m.id.startsWith('1-'));
      euMatches = all.filter((m) => m.id.startsWith('2-'));
    }
    if (!fromCopy) [naMatches, euMatches] = await Promise.all([fillAfterReset('NA', naMatches), fillAfterReset('EU', euMatches)]);
    const answered = [...(naMatches || []), ...(euMatches || [])];

    // The fight log in js/maps-early.js takes only bodies whose score rose, each at its own time.
    recordFightSamples(answered, asked);
    keepMapBadges();

    // Forget matches that no longer exist: a leftover "1-4" would keep getMaxTierForRegion answering 4 and give tier 3 a
    // relegation arrow. A tier missing from the list but read again by id (fetchMatches) is kept.
    const liveIds = new Set([...idList, ...answered.filter(isMatchBody).map((m) => m.id)]);
    for (const id of [...matchDataCache.keys()]) {
      if (!liveIds.has(id)) matchDataCache.delete(id);
    }
    for (const [teamId, matchId] of [...teamToMatchId]) {
      if (!liveIds.has(matchId)) teamToMatchId.delete(teamId);
    }

    for (const match of answered) {
      if (!match || typeof match.id !== 'string' || typeof match.all_worlds !== 'object') continue;
      matchDataCache.set(match.id, match);
      for (const color of COLORS) {
        const teamId = matchTeamId(match, color);
        if (!teamId) continue;
        // A mixed list holds a team in both weeks' tiers: the newer week keeps it.
        const had = matchDataCache.get(teamToMatchId.get(teamId));
        if (!had || had.id === match.id || matchReplaces(match, had)) teamToMatchId.set(teamId, match.id);
      }
    }

    updateRelinkFromMatches(naMatches, euMatches);
    const syncedAt = `Synced ${hourText(Date.now())}`;
    if (answered.length > 0) standingsEverLoaded = true;
    if (naMatches) standingsRegions.add('1');
    if (euMatches) standingsRegions.add('2');
    for (const [code, list] of fromCopy ? [] : [['1', naMatches], ['2', euMatches]]) {
      const tiers = (list || []).length;
      // A short region's tiers are this page's and the copy's: counted, the game would not be asked for the rest.
      if (tiers && !regionShort(code === '1' ? 'NA' : 'EU')) standingsTiers.set(code, tiers);
    }
    showRegion(standingsGridNA, standingsStatusNA, naMatches, 'NA', syncedAt, failed);
    showRegion(standingsGridEU, standingsStatusEU, euMatches, 'EU', syncedAt, failed);
    // js/highlights.js, once loaded; after the cards' slide has started (a microtask, js/panels.js), which it waits out.
    if (typeof paintHighlights === 'function') queueMicrotask(paintHighlights);
    primeMapBadges();
  } catch {
    // The id list failed: what is on screen stays; only a skeleton goes.
    clearSkeleton(standingsGridNA);
    clearSkeleton(standingsGridEU);
    failed.push({ el: standingsStatusNA, label: 'live standings', region: 'NA' },
      { el: standingsStatusEU, label: 'live standings', region: 'EU' });
  } finally {
    standingsInFlight = false;
  }
  standingsFailed = failed;
  if (!failed.length) {
    cancelStandingsRetry();
    standingsExtraUsed = 0;
  } else if (!standingsRetry) planStandingsRetry();
  if (standingsSkipped) setTimeout(readOwed, 0);
}

// Between the five-minute refreshes the readers' summary is read while the tab is visible: every PEEK_MS while the
// visitor is using the page, doubling to PEEK_IDLE_MAX_MS while not; never under PEEK_SAVE_MS less a few seconds with
// Save-Data on. After a summary, the delay lands PEEK_AFTER_MS past the newest `at` it gave (server clock: Date.now()
// less ownClockLead), so the readers' write has passed the cache (SUMMARY_MAX_AGE, worker/index.mjs) and the way to the
// database, a whole number of PEEK_EVERY_MS on (peekWait). Hidden it stops; it runs at once when the tab returns, a
// popover closes, or on the first input after idle. A live match /api holds further along than the one on show, unrisen
// here for PEEK_BEHIND_MS, loads the board from /api/latest; a body in hand further along loads from that. An open popover
// blocks the load (it may close one of figures or move an anchored one); an open map or followed popover (followPopover) whose match the summary shows ahead reads at once (mapAhead).
const PEEK_MS = 30 * 1000;
const PEEK_IDLE_MAX_MS = 120 * 1000;
const PEEK_SAVE_MS = 60 * 1000;
const PEEK_ACTIVE_MS = 2 * 60 * 1000;   // input this recent counts as using the page
const PEEK_BEHIND_MS = 30 * 1000;
const PEEK_AFTER_MS = 11 * 1000;
const PEEK_EVERY_MS = 20 * 1000;   // how often the readers write (supabase/scheduler.sql)
const PEEK_RETRY_MS = 10 * 1000;   // an aligned peek that saw no newer `at` (the database or the edge slow) asks once more
let peekStill = false;          // the last peek read a summary whose newest `at` had not moved
let peekRetried = false;        // the peek now due is the retry, PEEK_EVERY_MS - PEEK_RETRY_MS short of the next mark
let peekAligned = false;        // the peek now due was armed by peekWait, not by a show or an input
let peekLoadedAt = 0;           // a load the peek asked for: one per PEEK_BEHIND_MS, if /api fails
let peekCopy = false;           // that load asks /api/latest: the summary is ahead of a body on show
let peekTimer = null;
let peekDelay = PEEK_MS;
let peekAt = 0;                 // when the last peek ran
let peekAnchor = 0;             // ms: the newest `at` in the last summary read (server time)
let inputAt = Date.now();

// With the push live (js/api.js) the copy comes without a peek: the peek keeps the idle pace, and tells the push when it
// saw a version the push missed.
const peekFloor = () => (pushLive() ? PEEK_IDLE_MAX_MS
  : navigator.connection?.saveData === true ? PEEK_SAVE_MS : PEEK_MS);

// What /api/latest gives (none when `ask` is off), offered to the page's copy.
async function readCopyBodies(ask) {
  const reading = ask ? startLatest() : null;
  const bodies = reading ? await reading : [];
  offerLatest(bodies);
  return bodies;
}

const newestBoard = (shown) => shown.map((m) => (newestMatches.has(m.id) ? newestMatches.get(m.id).match : m));

// The board as this page holds it: each body on show, or the further-along one in hand, after what /api/latest gave when
// `copy` asks for it. Null when the copy gave nothing and nothing in hand is further along.
async function latestBoard(copy) {
  const shown = [...matchDataCache.values()];
  const bodies = await readCopyBodies(copy && shown.length > 0);
  const board = newestBoard(shown);
  if (!bodies.length && board.every((m, i) => m === shown[i])) return null;
  return board.sort((a, b) => byId(a.id, b.id));
}

// The game's reads failed: our copy draws the board when one of its bodies rose within HUD_STALE_MS by its own `at`, on
// the server clock (ownClockLead), so a clock ahead does not age it. Otherwise it throws `err`. A region with nothing on
// show is the copy's (copyRegion).
async function copyBoard(err) {
  const shown = [...matchDataCache.values()];
  const bodies = await readCopyBodies(true);
  const now = Date.now() - ownClockLead;
  if (!bodies.some((b) => now - (latestBodyAt.get(b) || 0) <= HUD_STALE_MS)) throw err;
  const board = newestBoard(shown);
  for (const region of Object.keys(REGION_CODE)) {
    if (!shown.some((m) => m.id[0] === REGION_CODE[region])) board.push(...await copyRegion(region));
  }
  if (!board.length) throw err;
  return board.sort((a, b) => byId(a.id, b.id));
}

// A region from the copy alone: within RESET_FILL_MS of its reset as one the game left out, later only its live tiers.
async function copyRegion(region) {
  if (sinceReset(region) < RESET_FILL_MS) return fillAfterReset(region, []);
  keepFirstSights(region);
  return [...newestMatches.values()].map((k) => k.match).filter((m) => m.id[0] === REGION_CODE[region] && matchIsLive(m));
}

// The newest `at` of a summary in ms, 0 when none is a number.
function summaryAt(sum) {
  let newest = 0;
  for (const e of Object.values(sum)) {
    const at = e && typeof e === 'object' ? e.at * 1000 : NaN;
    if (Number.isFinite(at) && at > newest) newest = at;
  }
  return newest;
}

// Ms until the next peek, from `now`: the last aligned moment within `delay`, or the next when that is under `gap` from
// `began`, when the read now ending started (a slow read does not push the peek a mark on).
function peekWait(delay, now, gap = peekFloor() - 5000, began = now) {
  if (!peekAnchor) return delay;
  const base = peekAnchor + PEEK_AFTER_MS;
  let t = base + Math.floor((now + delay - base) / PEEK_EVERY_MS) * PEEK_EVERY_MS;
  if (t < began + gap) t += PEEK_EVERY_MS;
  return t - now;
}

// An aligned peek that read no newer `at` is followed by one retry PEEK_RETRY_MS after that peek began (not under a second
// away), never under Save-Data; the retry is not aligned, so no more follow. A show or an input adds a read, never within
// the floor of the last.
function peekNext(delay, now, began = now) {
  if (peekStill && peekAligned && peekFloor() === PEEK_MS) { peekAligned = false; peekRetried = true; return Math.max(PEEK_RETRY_MS - (now - began), 1000); }
  const gap = peekRetried ? PEEK_EVERY_MS - PEEK_RETRY_MS - 5000 : undefined;
  peekRetried = false;
  peekAligned = peekAnchor > 0;
  return peekWait(delay, now, gap, began);
}

function peekLearn(sum) {
  const newest = summaryAt(sum);
  if (!newest) return;
  peekStill = peekAnchor > 0 && newest <= peekAnchor;
  peekAnchor = newest;
}

async function peekLatest() {
  if (standingsInFlight || document.visibilityState === 'hidden' || boardFailed()) return;
  peekAt = Date.now();
  peekStill = false;
  let sum;
  try { sum = await fetchOwnApi(LATEST_SUMMARY_URL, 'no-store'); } catch { return; }
  if (!sum || typeof sum !== 'object') return;
  const now = Date.now();
  peekLearn(sum);
  pushMissed(summaryAt(sum));
  latestSummaryLearn(sum);
  const copied = new Set();   // live matches our copy holds further along than this page
  const inHand = handAhead();
  for (const [id, k] of newestMatches) if (matchIsLive(k.match) && summaryAhead(k.match)) copied.add(id);
  if (copied.size && mapAhead) mapAhead(copied);
  const behind = [...copied].some((id) => now - steadyClockLead - newestMatches.get(id).at >= PEEK_BEHIND_MS);
  const turned = summaryTurned('NA') || summaryTurned('EU');
  // An open map holds the load below back: it takes the new week from the copy itself.
  if (turned && mapAhead && [...newestMatches].some(([id, k]) => latestSummary.get(id)?.start > Date.parse(k.match.start_time))) {
    offerLate(await startLatest());
  }
  if (!inHand && !behind && !turned) return;
  if (activeTrigger || standingsInFlight || boardFailed() || now - peekLoadedAt < PEEK_BEHIND_MS) return;
  peekLoadedAt = now;
  peekCopy = behind || turned;
  await loadStandings('peek');
}

// A body in hand (the open map, an answer past LATEST_WAIT_MS, a push) that the list does not draw yet.
function handAhead() {
  for (const [id, k] of newestMatches) {
    const drawn = matchDataCache.get(id);
    if (matchIsLive(k.match) && drawn && (drawn.start_time === k.match.start_time
      ? colorSum(k.match.scores) > colorSum(drawn.scores) : matchReplaces(k.match, drawn))) return true;
  }
  return false;
}

// The list takes what is in hand as a peek's load would, without reading. True when it loads.
function boardFromHand() {
  if (activeTrigger || standingsInFlight || boardFailed() || document.visibilityState === 'hidden' || !handAhead()) return false;
  peekCopy = false;
  loadStandings('peek');
  return true;
}

// A push read landed (js/api.js); a popover open now gets it on closing (peekSoon).
function pushLanded() {
  boardFromHand();
}

// The push stopped: the peek takes back its own pace from now.
function pushDropped() {
  peekDelay = peekFloor();
  peekSoon();
}

async function runPeek() {
  peekTimer = null;
  if (document.visibilityState === 'hidden') return;
  const t0 = Date.now();
  await peekLatest();
  const floor = peekFloor();
  const using = Date.now() - inputAt < PEEK_ACTIVE_MS || !!activeTrigger;
  peekDelay = using ? floor : Math.min(Math.max(peekDelay * 2, floor), PEEK_IDLE_MAX_MS);
  if (document.visibilityState !== 'hidden') {
    clearTimeout(peekTimer);   // a show or an input during the peek may have armed one
    const now = Date.now() - ownClockLead;
    peekTimer = setTimeout(runPeek, peekNext(peekDelay, now, now - (Date.now() - t0)));
  }
}

// Now, unless a peek ran less than the floor ago: then when the floor is up.
function peekSoon() {
  if (document.visibilityState === 'hidden' || (pushLive() && boardFromHand())) return;
  clearTimeout(peekTimer);
  peekAligned = false;
  peekRetried = false;
  peekTimer = setTimeout(runPeek, Math.max(0, peekFloor() - (Date.now() - peekAt)));
}

function startPeeking() {
  peekAt = Date.now();   // the first load just read /api/latest
  peekTimer = setTimeout(runPeek, PEEK_MS);
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') { clearTimeout(peekTimer); peekTimer = null; return; }
    watchWeekEnd();
    peekDelay = peekFloor();
    peekSoon();
  });
  const onInput = () => {
    const idle = peekDelay > peekFloor();
    inputAt = Date.now();
    if (idle) { peekDelay = peekFloor(); peekSoon(); }
  };
  for (const type of ['pointerdown', 'keydown', 'wheel', 'touchstart', 'scroll']) {
    window.addEventListener(type, onInput, { passive: true, capture: true });
  }
  startPush();
}

// Set by a tick skipped under an open popover; readOwed pays it once none is open.
let standingsSkipped = false;

// The list's scheduled run (set in js/boot.js).
let standingsTick = null;

// Reads the game for a skipped tick, through the scheduler's own run so it counts as that tick's (a tab return then does
// not read twice). The mark stays while a popover is open or a load is in flight (loadStandings calls this again when it
// ends). True when a read is owed, so the caller skips the peek.
function readOwed() {
  if (!standingsSkipped) return false;
  if (activeTrigger || standingsInFlight) return true;
  if (standingsTick) standingsTick();
  return true;
}

// A refresh that builds the board again closes a popover of figures or moves an anchored one: none runs while one is open.
async function refreshStandings() {
  if (activeTrigger) { standingsSkipped = true; return false; }
  standingsSkipped = false;
  await loadStandings();
}

// A line of stats, each label and its value in one cell (span.stat-cell).
function buildStatsLine(pairs) {
  const container = document.createElement('span');
  container.className = 'standing-side-stats';

  for (const [label, value] of pairs) {
    const cell = document.createElement('span');
    cell.className = 'stat-cell';
    const labelSpan = document.createElement('span');
    labelSpan.className = 'stat-label';
    labelSpan.textContent = `${label} `;
    const valueSpan = document.createElement('span');
    valueSpan.className = 'stat-value';
    valueSpan.textContent = value;
    cell.append(labelSpan, valueSpan);
    container.appendChild(cell);
  }

  return container;
}

// A stat's key (its popover button) after its number; the cell is marked for the label's spacer.
function appendStatKey(value, key) {
  value.appendChild(key);
  value.parentNode.classList.add('has-key');
}

// A team's points from captures this week, by our copy's count; from 100k on with no decimal, which a phone's cell has no
// room for.
function capturesText(match, color) {
  const taken = latestTakenFor(match)?.taken;
  if (!taken) return '–';
  const n = taken.points[color];
  return n >= 99950 ? `${Math.round(n / 1000)}k` : formatCompact(n);
}

function patchCaptures(value, match, color, leaders) {
  setLeadText(value, capturesText(match, color));
  value.classList.toggle('stat-leader', leaders.captures === color);
  rebindPopoverMatch(value.querySelector('.captures-btn'), match);
}

// The count moves without a newer body, also under an open window, which holds the board still: the cards, the window
// and the Highlights take it together, or two of them show different numbers.
function paintTakenCounts() {
  for (const btn of document.querySelectorAll('.captures-btn')) {
    const match = popoverMatches.get(btn);
    patchCaptures(btn.parentNode, match, sideColorOf(btn.closest('.standing-side')), getStatLeaders(match));
  }
  activePopover?.capturesAgain?.();
  if (typeof paintHighlights === 'function') paintHighlights(); // js/highlights.js, once loaded
}

function buildStandingStats(match, color, stats) {
  const { kills, deaths, kd, skirmish, serverName, leaders } = stats;

  const statPairs = [];
  let skirmishIndex = -1;
  if (skirmish !== null) { skirmishIndex = statPairs.length; statPairs.push(['Skirmish', formatCompact(skirmish)]); }
  const capturesIndex = statPairs.length;
  statPairs.push(['Captures', capturesText(match, color)]);
  const activityIndex = statPairs.length;
  statPairs.push(['Activity', formatCompact(kills + deaths)]);
  const kdIndex = statPairs.length;
  statPairs.push(['K/D', kd]);

  const statsLine = buildStatsLine(statPairs);
  const values = statsLine.querySelectorAll('.stat-value');

  if (skirmishIndex !== -1) {
    appendStatKey(values[skirmishIndex], buildSkirmishTrendButton(serverName, match, color));
    if (leaders.skirmish === color) markStatLeader(values[skirmishIndex]);
  }
  if (leaders.captures === color) markStatLeader(values[capturesIndex]);
  appendStatKey(values[capturesIndex], buildCapturesButton(serverName, match));
  if (leaders.activity === color) markStatLeader(values[activityIndex]);
  appendStatKey(values[activityIndex], buildActivityInfoButton(serverName, match, color));

  const kdValue = values[kdIndex];
  const tone = kdTone(kills, deaths);
  if (tone) kdValue.classList.add(`kd-${tone}`);
  if (leaders.kd === color) markStatLeader(kdValue);
  appendStatKey(kdValue, buildMapKdButton(serverName, match, color));

  return statsLine;
}

// What one side shows, and what it showed at the last repaint (prevSideStats, replaced here).
function sideFigures(match, color, leaderScore) {
  const kills = Number(match.kills?.[color] ?? 0);
  const deaths = Number(match.deaths?.[color] ?? 0);
  const vpNum = Number(match.victory_points?.[color] ?? 0);
  const skirmish = getSkirmishScore(match, color);
  const statsKey = `${match.id}:${color}`;
  const skirmishId = match.skirmishes?.[match.skirmishes.length - 1]?.id ?? null;
  const last = prevSideStats.get(statsKey);
  const prev = last && last.start === match.start_time ? last : undefined;
  const pctNow = (skirmish !== null && leaderScore !== null && leaderScore > 0)
    ? (skirmish / leaderScore) * 100
    : null;
  prevSideStats.set(statsKey, { vp: vpNum, skirmish, pct: pctNow, start: match.start_time, skirmishId });
  const serverName = getTeamName(matchTeamId(match, color));
  return { serverName, kills, deaths, kd: formatKd(kills, deaths), vpNum, skirmish, skirmishId, prev };
}

function queueSideFlashes({ prev, vpNum, skirmish, skirmishId }, vpValue, skirmishValue) {
  if (!prev) return;
  if (prev.vp !== vpNum) pendingFlashes.push([vpValue, vpNum - prev.vp]);
  if (skirmishValue && prev.skirmishId === skirmishId && prev.skirmish !== null && prev.skirmish !== skirmish) {
    pendingFlashes.push([skirmishValue, skirmish - prev.skirmish]);
  }
}

// Rank, dot (its side said for a screen reader), name, the guilds button (NA) and VP, into `head`.
function appendSideHead(head, match, color, rank, serverName, vp) {
  const badge = document.createElement('span');
  badge.className = `rank-badge rank-${rank}`;
  badge.textContent = String(rank);
  const dot = document.createElement('span');
  dot.className = `dot dot-${color}`;
  const side = document.createElement('span');
  side.className = 'sr-only';
  side.textContent = `${color[0].toUpperCase()}${color.slice(1)} side`;
  dot.appendChild(side);
  const name = document.createElement('span');
  name.className = 'standing-side-name';
  name.textContent = serverName;
  head.append(badge, dot, name);
  const [regionCode, tierNum] = match.id.split('-');
  if (match.id.startsWith('1-')) head.appendChild(buildServerGuildsButton(serverName));
  const vpEl = document.createElement('span');
  vpEl.className = 'standing-vp';
  vpEl.innerHTML = `<span class="stat-label">VP </span><span class="stat-value">${vp}</span>`;
  vpEl.appendChild(buildMovementIndicator(regionCode, tierNum, rank));
  head.appendChild(vpEl);
}

function renderStandingSide(match, color, rankByColor, leaders, leaderScore) {
  const figures = sideFigures(match, color, leaderScore);
  const { serverName, kills, deaths, kd, vpNum, skirmish, prev } = figures;

  const row = document.createElement('div');
  row.className = `standing-side side-${color}`;
  // The corner brackets: ::before is the pulse's and ::after the fill's.
  const frame = document.createElement('span');
  frame.className = 'side-frame';
  frame.setAttribute('aria-hidden', 'true');
  row.appendChild(frame);

  const top = document.createElement('div');
  top.className = 'standing-side-top';

  const rank = rankByColor[color];
  appendSideHead(top, match, color, rank, serverName, String(vpNum));

  const statsLine = buildStandingStats(match, color,
    { kills, deaths, kd, skirmish, serverName, leaders });

  row.appendChild(top);
  row.appendChild(statsLine);

  // Skirmish is always the first stat when it exists, so its value element is the first .stat-value in the line.
  queueSideFlashes(figures, top.querySelector('.stat-value'),
    skirmish !== null ? statsLine.querySelector('.stat-value') : null);

  if (skirmish !== null && leaderScore !== null) {
    row.appendChild(buildSkirmishBar(color, skirmish, leaderScore, prev ? prev.pct : null));
  }

  return row;
}

// A wide tier shows the VP right of the stats (the CSS sets --vp-last there); Tab follows the DOM, so the VP
// moves after the stats on such a tier and back to the end of the head on any other (layout-focus-order.spec.mjs).
// A ResizeObserver's first call comes before the first paint, so a new tier never shows the other order.
function placeSideVp(box) {
  for (const row of box.querySelectorAll(':scope > .standing-side')) {
    const vp = row.querySelector('.standing-vp');
    const stats = row.querySelector(':scope > .standing-side-stats');
    const top = row.querySelector(':scope > .standing-side-top');
    if (!vp || !stats || !top) continue;
    const last = getComputedStyle(row).getPropertyValue('--vp-last').trim() === '1';
    if (last ? vp.previousSibling === stats : vp.parentNode === top && !vp.nextSibling) continue;
    const parent = last ? row : top;
    const ref = last ? stats.nextSibling : null;
    const focused = vp.contains(document.activeElement) ? document.activeElement : null;
    if (typeof parent.moveBefore === 'function') parent.moveBefore(vp, ref);
    else parent.insertBefore(vp, ref);
    if (focused && focused !== document.activeElement) focused.focus({ preventScroll: true });
  }
}
const tierVpObserver = typeof ResizeObserver === 'function'
  ? new ResizeObserver((entries) => { for (const e of entries) placeSideVp(e.target); })
  : null;
function watchTierVp(box) { if (tierVpObserver) tierVpObserver.observe(box); }
function unwatchTiersOf(gridEl) { if (tierVpObserver) for (const box of gridEl.children) tierVpObserver.unobserve(box); }

const setText = (el, text) => { if (el.textContent !== text) el.textContent = text; };
// A stat value holds its number as its first text node, its button after it.
function setLeadText(el, text) {
  const t = el.firstChild;
  if (t.nodeValue !== text) t.nodeValue = text;
}

// renderStandingSide, written into the card on the page (patchStandingsRegion has checked it has the same team and the
// same stats). `restyled`: the card was moved by insertBefore and has no style yet.
function patchStandingSide(match, color, side, rankByColor, leaders, leaderScore, restyled) {
  const figures = sideFigures(match, color, leaderScore);
  const { kills, deaths, kd, vpNum, skirmish } = figures;
  const rank = rankByColor[color];

  const badge = side.querySelector('.rank-badge');
  if (badge.className !== `rank-badge rank-${rank}`) badge.className = `rank-badge rank-${rank}`;
  setText(badge, String(rank));

  const vpEl = side.querySelector('.standing-vp');
  const vpValue = vpEl.querySelector('.stat-value');
  setText(vpValue, String(vpNum));
  const [regionCode, tierNum] = match.id.split('-');
  const move = buildMovementIndicator(regionCode, tierNum, rank);
  const had = vpEl.querySelector('.movement-indicator');
  if (!had) vpEl.appendChild(move);
  else if (had.className !== move.className || had.title !== move.title || had.textContent !== move.textContent) had.replaceWith(move);

  const values = side.querySelectorAll('.standing-side-stats .stat-value');
  let i = 0;
  const skirmishValue = skirmish !== null ? values[i++] : null;
  const capturesValue = values[i++];
  const activityValue = values[i++];
  const kdValue = values[i++];
  if (skirmishValue) {
    setLeadText(skirmishValue, formatCompact(skirmish));
    skirmishValue.classList.toggle('stat-leader', leaders.skirmish === color);
    rebindPopoverMatch(skirmishValue.querySelector('.activity-btn'), match);
  }
  patchCaptures(capturesValue, match, color, leaders);
  setLeadText(activityValue, formatCompact(kills + deaths));
  activityValue.classList.toggle('stat-leader', leaders.activity === color);
  rebindPopoverMatch(activityValue.querySelector('.activity-info-btn'), match);
  setLeadText(kdValue, kd);
  const tone = kdTone(kills, deaths);
  kdValue.classList.toggle('kd-good', tone === 'good');
  kdValue.classList.toggle('kd-bad', tone === 'bad');
  kdValue.classList.toggle('stat-leader', leaders.kd === color);
  rebindPopoverMatch(kdValue.querySelector('.map-kd-btn'), match);

  queueSideFlashes(figures, vpValue, skirmishValue);

  // The fill stays so its transition runs from the old width; a card without style is given it first.
  if (skirmish !== null && leaderScore !== null) {
    const rawPct = leaderScore > 0 ? (skirmish / leaderScore) * 100 : 0;
    const fill = side.querySelector('.skirmish-bar-fill');
    const width = `${Math.max(4, rawPct)}%`;
    if (fill.style.width !== width) {
      if (restyled) void getComputedStyle(fill).width;
      fill.style.width = width;
    }
    setText(side.querySelector('.skirmish-bar-pct'), skirmishPctText(skirmish, leaderScore));
  }
}
