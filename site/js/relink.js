'use strict';
// Relink and season timers: the countdown to the next relink and the season lockout, and the banner they feed.

function formatCountdown(msRemaining) {
  if (msRemaining === null) return 'unknown';
  if (msRemaining <= 0) return 'any moment now';

  const totalMinutes = Math.floor(msRemaining / 60000);
  const days = Math.floor(totalMinutes / 1440);
  const hours = Math.floor((totalMinutes % 1440) / 60);
  const minutes = totalMinutes % 60;

  if (days > 0) return `${days}d ${hours}h`;
  if (hours > 0) return `${hours}h ${minutes}m`;
  return `${minutes}m`;
}

// Each region's weekly reset, in UTC: [day of week, hour]. Copied in index.html (the reset times block), worker/index.mjs,
// supabase/reader.mjs and tests/unit/page/map-corners.test.mjs: change every copy (reset-schedule.test.mjs fails if they disagree).
const RESET_SCHEDULE = { NA: [6, 2], EU: [5, 18] };
const RESET_ARRIVAL_MS = 15 * 60 * 1000;

function lastResetOf(region, now) {
  const [day, hour] = RESET_SCHEDULE[region];
  const d = new Date(now);
  const back = (d.getUTCDay() - day + 7) % 7;
  let t = Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate() - back, hour);
  if (t > now) t -= RELINK_WEEK_MS;
  return t;
}

const nextResetOf = (region, now) => lastResetOf(region, now) + RELINK_WEEK_MS;
const regionOrder = () => (railFirst() === 'eu' ? ['EU', 'NA'] : ['NA', 'EU']);
// Weekday and hour on the visitor's clock, in the zone as it is at `ms`, not as it is today.
const dayHourText = (ms) => `${new Date(ms).toLocaleDateString('en-US', { weekday: 'short' })} ${hourText(ms)}`;

// Each region's next reset, ahead of the sentence on the Next Reset block.
function resetTimeLines(now) {
  return `${regionOrder().map((r) => `${r}: ${dayHourText(nextResetOf(r, now))}`).join('\n')} (your time)`;
}

// The reset times block in the footer (index.html). Writes only what changed: the bar calls it every minute.
function updateResetTimes(now) {
  const [first, second] = regionOrder().map((r) => document.getElementById(`resetRow${r}`));
  if (first.nextElementSibling !== second) second.before(first);
  const put = (el, text) => { if (el.textContent !== text) el.textContent = text; };
  for (const r of ['NA', 'EU']) put(document.getElementById(`resetYours${r}`), `${dayHourText(nextResetOf(r, now))} your time`);
  const relink = document.getElementById('nextRelink');
  const at = { NA: assignNA, EU: assignEU };
  const known = at.NA > now && at.EU > now;
  if (known) {
    const days = regionOrder().map((r) => `${r} ${new Date(at[r]).toLocaleDateString('en-US', { month: 'short', day: 'numeric' })}`);
    put(relink, `Next relink: ${days.join(' \u00b7 ')}`);
  }
  if (relink.hidden === known) relink.hidden = !known;
}

// The footer's button that opens and closes that block.
document.getElementById('resetToggle').addEventListener('click', (e) => {
  const box = document.getElementById('resetTimes');
  box.hidden = !box.hidden;
  e.currentTarget.setAttribute('aria-expanded', String(!box.hidden));
  if (!box.hidden) box.scrollIntoView({ block: 'nearest' });
});

function regionResetting(region, now, start = region === 'NA' ? resetNA : resetEU) {
  const last = lastResetOf(region, now);
  if (now - last >= RESET_ARRIVAL_MS) return false;
  return !(start !== null && start >= last - RESET_ARRIVAL_MS);
}

function countdownText(ms, resetting) {
  if (resetting && (ms === null || ms <= 0)) return 'resetting';
  return formatCountdown(ms);
}

const WARN_ICON =
  '<svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" ' +
  'stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' +
  '<path d="M10.3 3.9 1.8 18a2 2 0 0 0 1.7 3h17a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0z"/>' +
  '<path d="M12 9v4"/><path d="M12 17h.01"/></svg>';

function buildRelinkStat(title, value, isPrimary, tooltip, warn) {
  const stat = document.createElement('div');
  stat.className = isPrimary ? 'relink-stat relink-stat--primary' : 'relink-stat';
  stat.title = tooltip;
  makeTipTarget(stat);
  const titleEl = document.createElement('div');
  titleEl.className = 'relink-stat-title';
  titleEl.textContent = title;
  if (warn) titleEl.insertAdjacentHTML('afterbegin', WARN_ICON);
  const valueEl = document.createElement('div');
  valueEl.className = 'relink-stat-value';
  if (typeof value === 'string') {
    valueEl.textContent = value;
  } else {
    valueEl.appendChild(value);
  }
  stat.appendChild(titleEl);
  stat.appendChild(valueEl);
  return stat;
}

const RELINK_URGENT_MS = 2 * 60 * 60 * 1000;
// Time for a new week's maps to open after start_time: the bar stays urgent until then.
const RELINK_OPENING_MS = 5 * 60 * 1000;
// The fuse for an API that has stopped answering.
const RELINK_STUCK_MS = 30 * 60 * 1000;
// One week: the step back to the previous reset in lastResetOf, the step forward to the next one in
// nextResetOf, and the most the assignment countdown may have left for the bar to say Relink.
const RELINK_WEEK_MS = 7 * 24 * 60 * 60 * 1000;

// Urgent when the countdown is inside two hours, while every tier is still on the
// week that just ended, or while the new week's maps are not up: the bar must not
// blink out mid-reset. Asked per region.
function regionIsUrgent(relinkAt, resetAt, now) {
  if (relinkAt !== null) {
    const left = relinkAt - now;
    if (left > 0 && left <= RELINK_URGENT_MS) return true;
    if (left <= 0 && left > -RELINK_STUCK_MS) return true;
  }
  if (resetAt !== null) {
    const since = now - resetAt;
    if (since >= 0 && since < RELINK_OPENING_MS) return true;
  }
  return false;
}

// A mask over currentColor, not an <img>: the file is a flat alpha silhouette.
function swordsIcon() {
  const s = document.createElement('span');
  s.className = 'swords-icon';
  return s;
}

function regionHalf(name, lit, text) {
  const region = document.createElement('span');
  region.className = lit ? 'region is-now' : 'region';
  region.textContent = name + ' ';
  const time = document.createElement('span');
  time.className = lit ? 'time is-now' : 'time';
  time.textContent = text;
  return [region, time];
}

function regionRow(na, eu) {
  // Its own element, so it never takes EU's is-now.
  const sep = document.createElement('span');
  sep.className = 'region';
  sep.textContent = ' \u00b7 ';
  const frag = document.createDocumentFragment();
  if (railFirst() === 'eu') frag.append(...eu, sep, ...na);
  else frag.append(...na, sep, ...eu);
  return frag;
}

function buildRelinkValue(naMs, euMs, naNow, euNow, naResetting, euResetting) {
  return regionRow(
    regionHalf('NA', naNow, countdownText(naMs, naResetting)),
    regionHalf('EU', euNow, countdownText(euMs, euResetting)));
}

// The one region in its window, its name beside the time.
function buildAloneValue(isNA, ms, resetting) {
  const [region, time] = regionHalf(isNA ? 'NA' : 'EU', true, countdownText(ms, resetting));
  const frag = document.createDocumentFragment();
  frag.append(region, time);
  return frag;
}

// The title between two rules; the text keeps its own span so the rules take the free width.
function ruleTitle(title) {
  const text = document.createElement('span');
  text.className = 'relink-stat-title-text';
  text.textContent = title.textContent;
  const rule = (right) => {
    const r = document.createElement('span');
    r.className = right ? 'relink-rule is-right' : 'relink-rule';
    return r;
  };
  title.textContent = '';
  title.append(rule(false), text, rule(true));
}

let lockoutTime = null;
let timersLoaded = false;
// Nothing is drawn until the timers answer or fail, or three seconds pass: the
// weekly bar alone would jump to the relink's taller one.
let bannerMayDraw = false;
setTimeout(() => {
  if (!bannerMayDraw) { bannerMayDraw = true; updateRelinkBanner(); }
}, 3000);
// A tab shown again does not wait for the next one-minute tick.
document.addEventListener('visibilitychange', () => {
  if (bannerMayDraw && document.visibilityState !== 'hidden') updateRelinkBanner();
});

let relinkNA = null;
let relinkEU = null;
let resetNA = null;
let resetEU = null;

// The relink proper (teams rebuilt), separate from the weekly reset; NA and EU differ.
let assignNA = null;
let assignEU = null;
// NA's date before the last change: after a relink the game's clock moves on to the next one.
let assignPastNA = null;

function msOrNull(iso) {
  const t = Date.parse(iso);
  return Number.isFinite(t) ? t : null;
}

// How old a clock answer is when it arrives: Expires minus max-age is when the API made it. null when either is missing.
function timerAnswerAgeMs(headers, now) {
  const expires = Date.parse(headers.get('Expires'));
  const maxAge = /max-age=(\d+)/.exec(headers.get('Cache-Control') || '');
  if (!Number.isFinite(expires) || !maxAge) return null;
  return now - (expires - Number(maxAge[1]) * 1000);
}

// The preload and a restored tab hand over the copy the browser kept, however old: an old answer is read again, past the cache.
async function readTimer(url) {
  let age = null;
  const first = await fetchJson(url, 0, 'no-store', REQUEST_TIMEOUT_MS, (h) => { age = timerAnswerAgeMs(h, steadyNow()); });
  if (!(age > TIMERS_STALE_MS)) return first;   // null (unknown) is not stale
  return fetchJson(`${url}?fresh=${Date.now()}`).catch(() => first);   // an old copy beats none
}

// Unread, the assignment timer makes any reset a relink (relinkReset, js/standings.js), which holds the tiers our copy
// turned for RESET_ARRIVAL_MS: that long it is owed, and asked each minute.
const ASSIGN_RETRY_MS = 60 * 1000;
let assignRetry = 0;
const assignOwed = () => (assignNA === null && sinceReset('NA') < RESET_ARRIVAL_MS)
  || (assignEU === null && sinceReset('EU') < RESET_ARRIVAL_MS);

// The timer just read: a board drawn without it may lack tiers the peek does not see (peekLatest), so it is loaded
// again, after the load under way and an open popover. A whole one only takes the copy's new weeks, held until now.
function loadForAssign() {
  assignRetry = 0;
  if (activeTrigger || standingsInFlight) assignRetry = setTimeout(loadForAssign, 5000);
  else if (standingsFailed.length || regionShort('NA') || regionShort('EU')) loadStandings();
  else { offerLatest(latestWhole); boardFromHand(); }
}

// Just after an NA reset, whether the first date read may be the relink after that one: only the window of /api/relink
// tells it from a plain week with the next relink as far off. Late, it counts from its arrival: until then a plain week.
const nextMayFollowRelink = (na) => na !== null && assignNA === null && !relinkState && sinceReset('NA') < TIER_FILL_MS
  && na - lastResetOf('NA', steadyNow()) > 4 * RELINK_WEEK_MS - RESET_ARRIVAL_MS;

async function fetchTimers() {
  const owed = assignOwed() || assignRetry !== 0;   // the last try, due past the window, ends the wait too
  // Both reads start together; each settles on its own, so one failing must not cost the other its figures.
  const [lockoutRead, assignRead] = await Promise.allSettled([
    readTimer(`${API_BASE}/wvw/timers/lockout`),
    readTimer(`${API_BASE}/wvw/timers/teamAssignment`),
  ]);
  // On a failure the last known figures stand.
  if (lockoutRead.status === 'fulfilled') {
    const lockoutRaw = lockoutRead.value;
    const lockout = Array.isArray(lockoutRaw) ? lockoutRaw[0] : lockoutRaw;
    // One timestamp is kept for both regions.
    lockoutTime = msOrNull(lockout?.na) ?? msOrNull(lockout?.eu);
    timersLoaded = true;
  }
  if (assignRead.status === 'fulfilled') {
    const at = Array.isArray(assignRead.value) ? assignRead.value[0] : assignRead.value;
    const na = msOrNull(at?.na);
    if (nextMayFollowRelink(na)) await Promise.race([getRelinkState(), sleep(LATEST_WAIT_MS)]);
    if (assignNA !== null && na !== assignNA) assignPastNA = assignNA;
    assignNA = na;
    assignEU = msOrNull(at?.eu);
  }
  bannerMayDraw = true;
  updateRelinkBanner();
  if (!owed) return;
  clearTimeout(assignRetry);
  if (assignOwed()) assignRetry = setTimeout(fetchTimers, ASSIGN_RETRY_MS);
  else loadForAssign();
}

// Tiers publish the new week one at a time, so the one furthest ahead has seen the reset.
function latestOf(matches, field) {
  const times = matches
    .map((m) => Date.parse(m && m[field]))
    .filter(Number.isFinite);
  return times.length ? Math.max(...times) : null;
}

// start_time of the newest week says its maps are about to open; end_time cannot.
// A failed region arrives as null and keeps its figures: an empty list would take
// down its half of the banner.
function updateRelinkFromMatches(naMatches, euMatches) {
  const dates = () => [relinkNA, relinkEU, resetNA, resetEU].join();
  const was = dates();
  if (naMatches) {
    relinkNA = latestOf(naMatches, 'end_time');
    resetNA = latestOf(naMatches, 'start_time');
  }
  if (euMatches) {
    relinkEU = latestOf(euMatches, 'end_time');
    resetEU = latestOf(euMatches, 'start_time');
  }
  // Drawing the bar again closes a balloon open on it.
  if (bannerMayDraw && dates() !== was) updateRelinkBanner();
}

// Pins the green layer (.relink-inner::before, rebuilt every minute) to the red's
// clock so the three stay in step. currentTime, not startTime: the embers' clock
// pauses the looping animations (js/boot.js), which then have no startTime.
function keepBeatInStep(inner) {
  if (!document.getAnimations) return;
  let red = null;
  let green = null;
  for (const a of document.getAnimations()) {
    if (a.animationName !== 'rebuild-beat') continue;
    if (a.effect.target === relinkBanner && a.effect.pseudoElement === '::before') red = a;
    else if (a.effect.target === inner) green = a;
  }
  if (red && green && red.currentTime !== null) green.currentTime = red.currentTime;
}

// A region that has already relinked shows 'done', not 'any moment now'.
function buildRebuildValue(naLeft, euLeft) {
  const half = (name, left) => {
    const h = regionHalf(name, left !== null && left > 0 && left <= RELINK_URGENT_MS, left !== null && left <= 0 ? 'done' : formatCountdown(left));
    h[1].dataset.text = h[1].textContent;
    return h;
  };
  return regionRow(half('NA', naLeft), half('EU', euLeft));
}

// The line under the banner. `warn`: the warning icon in place of the swords.
function appendRelinkAlert(className, text, warn) {
  const alert = document.createElement('div');
  alert.className = className;
  if (warn) alert.innerHTML = WARN_ICON;
  else alert.appendChild(swordsIcon());
  const line = document.createElement('span');
  line.textContent = text;
  alert.appendChild(line);
  relinkBanner.appendChild(alert);
}

function buildRebuildBanner(naLeft, euLeft) {
  relinkBanner.classList.add('is-rebuild');
  const inner = document.createElement('div');
  inner.className = 'relink-inner';
  const stat = document.createElement('div');
  stat.className = 'relink-stat';

  const word = document.createElement('div');
  word.className = 'relink-word';
  const text = document.createElement('span');
  text.className = 'relink-word-text';
  text.textContent = 'Relink';
  const rule = (right) => {
    const r = document.createElement('span');
    r.className = right ? 'relink-rule is-right' : 'relink-rule';
    return r;
  };
  word.append(swordsIcon(), rule(false), text, rule(true), swordsIcon());

  const value = document.createElement('div');
  value.className = 'relink-stat-value';
  value.appendChild(buildRebuildValue(naLeft, euLeft));

  stat.append(word, value);
  inner.appendChild(stat);
  relinkBanner.style.display = 'block';
  relinkBanner.appendChild(inner);
  keepBeatInStep(inner);

  appendRelinkAlert('relink-alert', 'New link, new enemies, and a month of good fights ahead.');
  relinkShine('rebuild');
}

// ---- The shine: a band of light across the last week's title, or the Relink word and its rules ----
// On the compositor: a window a band wide (.relink-shine) slides across the holder carrying a light copy of its parts
// that slides back as far (.relink-shine-in), so the copy stays on the parts; the rules' lit layer (.relink-rule-lit)
// only fades. All of it exists for one pass only. Each pass counts from the instant the state was first drawn: the bar is
// rebuilt every minute, and a redraw inside a pass resumes it. A repeat is a loop, so with reduced motion only the first
// pass plays; with the tab hidden none starts and none is scheduled (showing it redraws the bar, which resumes it).
const SHINE_SWEEP_MS = 1900;
const SHINE = { week: { period: 4000, band: 36 }, rebuild: { period: 7000, band: 72 } };
let shineState = null;
let shineTimer = 0;
// The pass under way: cancelled at every call of relinkShine, which every redraw of the bar makes, so a pass still
// running on a bar drawn again lets that bar go whether or not a pass follows.
let shinePass = [];

// Where the shine stands at `now` for a state drawn since `since`: `play`, ms into a pass (null: none
// runs), and `next`, ms to the next pass (null: none comes).
function shineAt(since, now, period, hidden, reduced) {
  const phase = reduced ? now - since : (now - since) % period;
  return {
    play: !hidden && phase < SHINE_SWEEP_MS ? phase : null,
    next: hidden || reduced ? null : period - phase,
  };
}

// `kind`: 'week', 'rebuild', or null for a bar with no shine.
function relinkShine(kind) {
  clearTimeout(shineTimer);
  for (const a of shinePass.splice(0)) a.cancel();
  if (!kind) { shineState = null; return; }
  const now = performance.now();
  if (!shineState || shineState.kind !== kind) shineState = { kind, since: now };
  const at = shineAt(shineState.since, now, SHINE[kind].period, document.visibilityState === 'hidden',
    window.matchMedia('(prefers-reduced-motion: reduce)').matches);
  const holder = relinkBanner.querySelector(kind === 'week' ? '.relink-week .relink-stat-title' : '.relink-word');
  if (at.play !== null && holder) shineSweep(holder, SHINE[kind].band, at.play);
  if (at.next !== null) shineTimer = setTimeout(() => relinkShine(kind), at.next);
}

function shineSweep(holder, band, phase) {
  for (const old of holder.querySelectorAll('.relink-shine, .relink-rule-lit')) old.remove();
  const win = document.createElement('span');
  win.className = 'relink-shine';
  win.setAttribute('aria-hidden', 'true');
  const copy = document.createElement('span');
  copy.className = 'relink-shine-in';
  // The text by attribute, drawn by ::before: the holder's textContent stays what it says.
  for (const c of holder.children) {
    const k = document.createElement('span');
    if (c.classList.contains('swords-icon')) k.className = 'relink-shine-sword';
    else if (c.classList.contains('relink-rule')) k.className = c.className.replace('relink-rule', 'relink-shine-rule');
    else { k.className = 'relink-shine-text'; k.dataset.text = c.textContent; }
    copy.appendChild(k);
  }
  win.appendChild(copy);
  // The band crosses the rules and the word in the rebuild, every part in the week's title.
  const parts = [...holder.children].filter((c) => !holder.classList.contains('relink-word') || !c.classList.contains('swords-icon'));
  // The window is the band itself, so the layers that move are a band wide: from just before the first part to
  // just past the last; the copy, the holder's width, is drawn where the holder is.
  const box = holder.getBoundingClientRect();
  const from = parts[0].getBoundingClientRect().left - box.left - band;
  const to = parts[parts.length - 1].getBoundingClientRect().right - box.left;
  copy.style.width = `${box.width}px`;
  holder.appendChild(win);
  const timing = { duration: SHINE_SWEEP_MS, delay: -phase, easing: 'cubic-bezier(.45,.05,.55,.95)' };
  const pass = win.animate([{ transform: `translateX(${from}px)` }, { transform: `translateX(${to}px)` }], timing);
  shinePass.push(pass, copy.animate([{ transform: `translateX(${-from}px)` }, { transform: `translateX(${-to}px)` }], timing));
  const lit = [];
  for (const rule of holder.querySelectorAll('.relink-rule')) {
    const l = document.createElement('span');
    l.className = 'relink-rule-lit';
    rule.appendChild(l);
    shinePass.push(l.animate([{ opacity: 0 }, { opacity: 1, offset: 0.5 }, { opacity: 0 }], timing));
    lit.push(l);
  }
  const done = () => { win.remove(); for (const l of lit) l.remove(); };
  pass.finished.then(done, done);
}

// ---- The teams notice -------------------------------------------------
// The Apps Script trigger finds the change; the page reads it from /api/relink, and from the sheet
// (RELINK_SHEET_URL in config.js) when that fails.

// One text cell, "window:published": number cells would come back through the CSV
// export formatted. Only two integers are accepted; the sheet is world-readable.
const RELINK_STATE_RE = /^"?(\d{1,12}):(\d{1,12})"?$/;

let relinkState = null;        // { window, published }
// When the notice last went up; the guild-to-team table kept from before is the
// old month's (getWvwMaps).
let teamsNoticeUpAt = 0;
let relinkStateAt = 0;
let relinkSheetAt = 0;         // the sheet's last read, kept apart: a failed /api/relink does not hold /api back
let relinkStateInFlight = null;
let relinkStateFailedAt = 0;

// After a failed read, wait before asking again, or the one-minute tick retries for the whole window.
const RELINK_SHEET_RETRY_MS = 2 * 60 * 1000;
// A hidden tab asks at most this often, answered or not: every open tab asks for the whole window.
const RELINK_HIDDEN_ASK_MS = 10 * 60 * 1000;

async function getRelinkState() {
  if (relinkState && Date.now() - relinkStateAt < RELINK_OWN_TTL_MS) return relinkState;
  if (relinkStateFailedAt
    && Date.now() - relinkStateFailedAt < RELINK_SHEET_RETRY_MS) {
    return relinkState;
  }
  if (relinkStateInFlight) return relinkStateInFlight;

  relinkStateInFlight = (async () => {
    try {
      relinkState = await readOwnRelink().catch(() => {
        if (relinkState && Date.now() - relinkSheetAt < RELINK_SHEET_TTL_MS) return relinkState;
        return readRelinkSheet().then(state => { relinkSheetAt = Date.now(); return state; });
      });
      relinkStateAt = Date.now();
      relinkStateFailedAt = 0;
    } catch {
      // On doubt, no strip.
      relinkStateFailedAt = Date.now();
    } finally {
      relinkStateInFlight = null;
    }
    return relinkState;
  })();
  return relinkStateInFlight;
}

// Held to the sheet's standard: anything but two whole numbers fails and falls back to the sheet.
// 1e12 is the 12 digits RELINK_STATE_RE allows.
async function readOwnRelink() {
  const d = await fetchOwnApi(OWN_RELINK_URL);
  const ok = (n) => Number.isSafeInteger(n) && n >= 0 && n < 1e12;
  if (!d || !ok(d.window) || !ok(d.published)) throw new Error('not two integers');
  return { window: d.window, published: d.published };
}

async function readRelinkSheet() {
  // The same deadline as every request: relinkStateInFlight hands this promise to every later caller.
  return fetchWithTimeout(RELINK_SHEET_URL, { cache: 'no-store' }, REQUEST_TIMEOUT_MS, async (res) => {
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const found = RELINK_STATE_RE.exec((await res.text()).trim());
    if (!found) throw new Error('not two integers');
    return { window: Number(found[1]), published: Number(found[2]) };
  });
}

// Dismissal is stored as the window id, so next month's window brings the strip back.
const TEAMS_NOTICE_KEY = 'wvw-relink-checker:teams-notice';

function teamsNoticeDismissed(windowId) {
  try { return localStorage.getItem(TEAMS_NOTICE_KEY) === String(windowId); }
  catch { return false; } // storage off: it shows, which is the harmless way to be wrong
}

const NOTICE_ICON =
  '<svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" ' +
  'stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' +
  '<path d="M18 8a6 6 0 0 0-12 0c0 7-3 9-3 9h18s-3-2-3-9"/>' +
  '<path d="M13.73 21a2 2 0 0 1-3.46 0"/></svg>';

function buildTeamsNotice(windowId) {
  teamsNotice.textContent = '';

  const mark = document.createElement('span');
  mark.className = 'teams-notice-mark';
  mark.innerHTML = NOTICE_ICON;

  const text = document.createElement('p');
  text.className = 'teams-notice-text';

  const lead = document.createElement('strong');
  lead.textContent = 'The new teams are out.';

  const checkRef = document.createElement('span');
  checkRef.className = 'teams-notice-ref';
  checkRef.textContent = 'Check';

  const shieldRef = document.createElement('span');
  shieldRef.className = 'teams-notice-ref teams-notice-ref--icon';
  // 15: the shield's info mark (3.2 by 8 units in a 24 viewBox) lands on whole
  // pixels only at multiples of a .625 scale.
  shieldRef.innerHTML = serverGuildsShield(15);
  // Read out, never seen; serverGuildsShield says why the SVG is aria-hidden.
  const spoken = document.createElement('span');
  spoken.className = 'teams-notice-spoken';
  spoken.textContent = 'guild list shield';
  shieldRef.appendChild(spoken);

  text.append(
    lead,
    ' Type your guild and hit ',
    checkRef,
    ' to see where it landed — or open the ',
    shieldRef,
    ' beside any NA team for every guild on it.'
  );

  const close = document.createElement('button');
  close.type = 'button';
  close.className = 'teams-notice-close';
  close.setAttribute('aria-label', 'Dismiss this notice');
  close.title = 'Dismiss';
  // Two drawn strokes, not ×: no CSS centres a glyph inside the font's metrics.
  close.innerHTML =
    '<svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" '
    + 'stroke-width="2.4" stroke-linecap="round" aria-hidden="true">'
    + '<path d="M6 6l12 12"/><path d="M18 6L6 18"/></svg>';
  close.addEventListener('click', () => {
    try { localStorage.setItem(TEAMS_NOTICE_KEY, String(windowId)); }
    catch { /* no storage: it comes back on the next load, and that is fine */ }
    unmarkTab();
    teamsNotice.textContent = '';
  });

  const inner = document.createElement('div');
  inner.className = 'teams-notice-inner';
  inner.append(mark, text);

  teamsNotice.append(inner, close);
  teamsNotice.dataset.window = String(windowId);
}

// A notice that goes up in a hidden tab marks the tab, until the tab is seen or the notice goes.
// The icon links are swapped for a new one, not their href changed: Firefox for
// Android ignores an href changed after load. The title is the signal; the dot is extra.
// Chromium redraws the tab icon when an icon link is inserted, not when one is removed:
// the old links go first, then the new one.
const TAB_NOTICE_TITLE = '\u{1F514} New teams are out!';
const TAB_FLIP_MS = 2000;
let tabMark = null; // { title, icons, dot, flip } while marked

function markTab() {
  if (tabMark) return;
  const icons = [...document.querySelectorAll('link[rel="icon"]')];
  const dot = document.createElement('link');
  dot.rel = 'icon';
  dot.type = 'image/png';
  dot.href = 'assets/favicon-dot.png';
  tabMark = { title: document.title, icons, dot, flip: null };
  icons.forEach((l) => l.remove());
  document.head.append(dot);
  if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
    document.title = TAB_NOTICE_TITLE + ' \u2014 ' + tabMark.title;
  } else {
    let showing = true;
    document.title = TAB_NOTICE_TITLE;
    tabMark.flip = setInterval(() => {
      showing = !showing;
      document.title = showing ? TAB_NOTICE_TITLE : tabMark.title;
    }, TAB_FLIP_MS);
  }
  document.addEventListener('visibilitychange', unmarkTabOnSight);
}

function unmarkTab() {
  if (!tabMark) return;
  const { title, icons, dot, flip } = tabMark;
  tabMark = null;
  clearInterval(flip);
  dot.remove();
  document.head.append(...icons);
  document.title = title;
  document.removeEventListener('visibilitychange', unmarkTabOnSight);
}

function unmarkTabOnSight() {
  if (document.visibilityState !== 'hidden') unmarkTab();
}

function hideTeamsNotice() {
  unmarkTab();
  if (teamsNotice.dataset.window) delete teamsNotice.dataset.window;
  teamsNotice.textContent = '';
}

// Drawn only while the banner is rebuilding and the state read says the table moved
// for *this* relink; last month's fails that comparison, so nothing switches it off.
function updateTeamsNotice(rebuilding) {
  const windowId = assignNA !== null ? Math.floor(assignNA / 1000) : null;
  if (!rebuilding || windowId === null || teamsNoticeDismissed(windowId)) {
    hideTeamsNotice();
    return;
  }
  // Already up: no fetch or redraw, which would take focus off the strip's button.
  if (teamsNotice.dataset.window === String(windowId)) return;

  // A hidden tab asks too, spaced out, or a tab left in the background never sees the notice.
  // visibilityState only, not document.hasFocus(), like the map poll.
  if (document.visibilityState === 'hidden'
      && Date.now() - Math.max(relinkStateAt, relinkStateFailedAt) < RELINK_HIDDEN_ASK_MS) {
    return;
  }

  getRelinkState().then((state) => {
    // Decided again on arrival: the window may close or the strip be dismissed meanwhile.
    const stillWanted = state
      && state.window === windowId
      && state.published > 0
      && assignNA !== null && Math.floor(assignNA / 1000) === windowId
      && !teamsNoticeDismissed(windowId);
    if (!stillWanted) {
      hideTeamsNotice();
      return;
    }
    if (teamsNotice.dataset.window === String(windowId)) return;
    teamsNoticeUpAt = Date.now();
    buildTeamsNotice(windowId);
    renewAnswer();
    if (document.visibilityState === 'hidden') markTab();
  });
}

// Dismissed in another tab before this one raised it, it never will here: its card and guild table are old all the same.
window.addEventListener('storage', (e) => {
  if (e.key !== TEAMS_NOTICE_KEY || teamsNotice.dataset.window === e.newValue) return;
  teamsNoticeUpAt = Date.now();
  renewAnswer();
});

const LOCKOUT_URGENT_MS = 3 * 24 * 60 * 60 * 1000;

// What the bar shows at `now`, from the timestamps in `t` (relinkNA/EU, assignNA/EU, resetNA/EU,
// lockoutTime, timersLoaded). Reads no DOM and none of the page's timestamps.
// kind: 'none' (hide the bar), 'rebuild' (assignNaLeft, assignEuLeft) or 'bar'.
function decideRelinkBar(now, t) {
  const hasRelink = t.relinkNA !== null || t.relinkEU !== null;
  const hasLockout = t.timersLoaded && t.lockoutTime !== null;
  if (!hasRelink && !hasLockout) return { kind: 'none' };

  const assignNaLeft = t.assignNA !== null ? t.assignNA - now : null;
  const assignEuLeft = t.assignEU !== null ? t.assignEU - now : null;
  const lockoutGone = hasLockout && t.lockoutTime - now <= 0;
  // From the lockout closing until NA's teams land; ends on NA, the later region.
  // Reading the future of assignNA stops a stale timer stranding it.
  const rebuilding = lockoutGone && assignNaLeft !== null && assignNaLeft > 0;
  if (rebuilding) return { kind: 'rebuild', assignNaLeft, assignEuLeft };

  // The last week of the season: the bar says Relink only once both regions are in it.
  const ahead = [assignNaLeft, assignEuLeft].filter((v) => v !== null && v > 0);
  const relinkWeek = ahead.length > 0 && Math.max(...ahead) <= RELINK_WEEK_MS;
  const naUrgent = regionIsUrgent(t.relinkNA, t.resetNA, now);
  const euUrgent = regionIsUrgent(t.relinkEU, t.resetEU, now);
  const lockoutLeft = hasLockout ? t.lockoutTime - now : null;
  const lockoutUrgent = lockoutLeft !== null && lockoutLeft > 0 && lockoutLeft <= LOCKOUT_URGENT_MS;
  const lockoutCalm = lockoutLeft !== null && lockoutLeft > LOCKOUT_URGENT_MS;
  const relinkUrgent = naUrgent || euUrgent;
  return {
    kind: 'bar', hasRelink, hasLockout, relinkWeek, naUrgent, euUrgent, lockoutLeft, lockoutUrgent, lockoutCalm,
    relinkUrgent,
    // In a reset's window with the lockout far off, the lockout steps aside and the reset stands alone;
    // in the season's last week the bar keeps both blocks.
    resetAlone: lockoutCalm && relinkUrgent && !relinkWeek,
    naLeft: t.relinkNA !== null ? t.relinkNA - now : null,
    euLeft: t.relinkEU !== null ? t.relinkEU - now : null,
    naResetting: regionResetting('NA', now, t.resetNA),
    euResetting: regionResetting('EU', now, t.resetEU),
  };
}

function updateRelinkBanner() {
  const now = Date.now() - steadyClockLead;
  const d = decideRelinkBar(now, { relinkNA, relinkEU, assignNA, assignEU, resetNA, resetEU, lockoutTime, timersLoaded });
  updateResetTimes(now);
  // The blocks are drawn anew: the keyboard's focus goes to the same place in the new ones.
  const focused = [...relinkBanner.querySelectorAll('.relink-stat')].indexOf(document.activeElement);
  relinkBanner.textContent = '';
  dropLostTip();
  relinkBanner.classList.remove('is-lockout', 'is-urgent', 'is-reset-alone', 'is-relink-week', 'is-rebuild');
  if (d.kind === 'none') {
    relinkBanner.style.display = 'none';
    updateTeamsNotice(false);
    relinkShine(null);
    return;
  }
  updateTeamsNotice(d.kind === 'rebuild');
  if (d.kind === 'rebuild') {
    buildRebuildBanner(d.assignNaLeft, d.assignEuLeft);
    return;
  }
  const { hasRelink, hasLockout, relinkWeek, naUrgent, euUrgent, lockoutLeft, lockoutUrgent, lockoutCalm, relinkUrgent, resetAlone } = d;

  const inner = document.createElement('div');
  inner.className = 'relink-inner';

  if (hasRelink) {
    const stat = buildRelinkStat(
      relinkWeek ? 'Next Relink' : 'Next Reset',
      resetAlone
        ? buildAloneValue(naUrgent, naUrgent ? d.naLeft : d.euLeft, naUrgent ? d.naResetting : d.euResetting)
        : buildRelinkValue(d.naLeft, d.euLeft, naUrgent, euUrgent, d.naResetting, d.euResetting),
      false,
      `${resetTimeLines(now)}\n\n${relinkWeek
        ? 'The last reset of the season. At this one the teams themselves are rebuilt, not just the matchups.'
        : 'When the current matchups end and every tier is redrawn for the week ahead. Weekly — the relink that rebuilds the teams themselves is monthly.'}`
    );
    if (relinkWeek) {
      stat.classList.add('relink-week');
      // The text in a span of its own, so the shine can cross its letters; the swords are empty, read as nothing.
      const title = stat.querySelector('.relink-stat-title');
      const text = document.createElement('span');
      text.className = 'relink-week-text';
      text.textContent = title.textContent;
      title.textContent = '';
      title.append(swordsIcon(), text, swordsIcon());
    }
    if (resetAlone) ruleTitle(stat.querySelector('.relink-stat-title'));
    inner.appendChild(stat);
  }
  if (hasRelink && hasLockout && !resetAlone) {
    const divider = document.createElement('div');
    divider.className = 'relink-divider';
    inner.appendChild(divider);
  }
  if (hasLockout && !resetAlone) {
    // With the timestamp in the past there is no next value until teams are rebuilt.
    const lockoutValue = lockoutLeft > 0
      ? formatCountdown(lockoutLeft)
      : 'Locked until relink';
    const lockoutStat = buildRelinkStat(
      'Season Lockout',
      lockoutValue,
      !lockoutCalm,
      'The last moment to set your WvW guild. After it passes your team for the next month is fixed and cannot be changed.',
      lockoutUrgent
    );
    if (lockoutCalm) lockoutStat.classList.add('relink-stat--calm');
    inner.appendChild(lockoutStat);
  }

  // Only one of the two pulses; the lockout wins.
  relinkBanner.classList.toggle('is-lockout', lockoutUrgent);
  relinkBanner.classList.toggle('is-urgent', relinkUrgent && !lockoutUrgent);
  relinkBanner.classList.toggle('is-reset-alone', resetAlone);
  // The header rule's scan stands down (css/layout.css).
  relinkBanner.classList.toggle('is-relink-week', relinkWeek);

  relinkBanner.style.display = 'block';
  relinkBanner.appendChild(inner);
  if (focused >= 0) {
    const stats = inner.querySelectorAll('.relink-stat');
    stats[Math.min(focused, stats.length - 1)].focus({ preventScroll: true });
  }

  if (lockoutUrgent) {
    // Guild or team, not both: a player with a WvW guild cannot pick a team.
    appendRelinkAlert('relink-alert', 'Set your WvW guild before the lockout — or pick a team if you have none. '
      + 'After it, your team is fixed for the month.', true);
  } else if (relinkUrgent) {
    const where = [];
    if (naUrgent) where.push('NA');
    if (euUrgent) where.push('EU');
    if (railFirst() === 'eu') where.reverse();
    appendRelinkAlert('relink-alert relink-alert--relink', `${where.join(' and ')} reset night. `
      + 'Big fight, and the queue that comes with it.');
  } else if (relinkWeek) {
    // No instruction here; that is the lockout's line.
    appendRelinkAlert('relink-alert relink-alert--relink', 'Last week of the season. New teams at the next reset.');
  }
  relinkShine(hasRelink && relinkWeek ? 'week' : null);
}
