'use strict';
// The search: one guild name, asked of the game in series (name to id, the guild, the
// guild-to-team table, the team's match), answered in a card in the team's colour. Its
// arrow brings the tier into view and plays the spotlight there. Guild names are
// strangers' text: textContent only.

const RECENT_GUILDS_KEY = 'wvw-relink-checker:recent-guilds';
const RECENT_GUILDS_MAX = 30;
// A key nothing writes: deleted where it is still found.
const OLD_GUILDS_KEY = 'wvw-relink-checker:guilds';
const MARK_MS = 8000;
// The sheen's animation on a fresh mark: 1 s after a 0.1 s delay (.found-mark.is-fresh::after, css/search.css).
const SHEEN_MS = 1100;
const SPOT_HIT_MS = 350;
const SPOT_MS = 2500;
// The tier's ring, in px; its corners are cut like the tier's own (css/facets.css).
const SPOT_RING = 3;
// Below this the rails sit under the middle (css/layout.css), so the tier is always below the answer.
const SEARCH_NARROW = '(max-width: 1399px)';
// The waits between two renewals of a card that stays out of date: doubled from the first to the second.
const RENEW_MIN_MS = 60 * 1000;
const RENEW_MAX_MS = 10 * 60 * 1000;
const searchAnswer = document.getElementById('searchAnswer');
const recentGuildList = document.getElementById('recentGuildList');
const found = { mark: null, markTimer: 0, watch: null, spot: null, hitTimer: 0, spotTimer: 0, arrow: null };
let lastAsked = '';
// The card on screen (holdAnswer), null with none.
let shownAnswer = null;

try { localStorage.removeItem(OLD_GUILDS_KEY); } catch { /* no storage: nothing kept either */ }

// An effect (the sparks, the crest on the card) never stops the search: throwing, it is skipped.
function fx(effect) {
  try { effect(); } catch { /* the effect only */ }
}

const el = (tag, cls, text) => {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text !== undefined) e.textContent = text;
  return e;
};

function recentGuilds() {
  try {
    const v = JSON.parse(localStorage.getItem(RECENT_GUILDS_KEY) || '[]');
    return Array.isArray(v) ? v.filter((x) => typeof x === 'string').slice(0, RECENT_GUILDS_MAX) : [];
  } catch { return []; }
}
function keepRecentGuilds(list) {
  try { localStorage.setItem(RECENT_GUILDS_KEY, JSON.stringify(list)); } catch { /* no storage: the list stays as it was */ }
}
// The names with a word that starts with what is typed, whatever its case and accents; those it begins come first.
function recentGuildsLike(list, typed) {
  const plain = (t) => t.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().trim();
  const q = plain(typed);
  return list.filter((n) => ` ${plain(n)}`.includes(` ${q}`))
    .sort((a, b) => plain(b).startsWith(q) - plain(a).startsWith(q));
}

// The list is the W3C APG combobox with a grid popup (an option of a listbox cannot hold a button): a row is a name
// and its remove button. The field keeps the focus, the marked cell is its aria-activedescendant.
let recentGuildsOpen = false;
let recentGuildMarked = -1;
let recentGuildOnX = false;   // the mark is on the row's button, not on its name
let recentGuildTyped = '';    // what the list is filtered by: typing alone filters, not what an old search left in the field

// Drawn when it opens, never while the page loads. With no name to show it is closed.
function paintRecentGuilds(typed) {
  recentGuildTyped = typed;
  recentGuildList.textContent = '';
  recentGuildsLike(recentGuilds(), typed).forEach((n, i) => {
    const row = el('li', 'recent-guild');
    row.setAttribute('role', 'row');
    const name = el('span', 'recent-guild-name', n);
    name.id = `recentGuild${i}`;
    const cell = el('span');
    const x = el('button', 'recent-guild-x');
    x.id = `recentGuildX${i}`;
    x.type = 'button';
    x.tabIndex = -1;
    x.setAttribute('aria-label', `Remove ${n} from recent guilds`);
    for (const c of [name, cell]) c.setAttribute('role', 'gridcell');
    cell.appendChild(x);
    row.append(name, cell);
    recentGuildList.appendChild(row);
  });
  showRecentGuilds(recentGuildList.children.length > 0);
}

// The row after (or before) the marked one, wrapping; none marked starts at the first (last).
function recentGuildStep(marked, count, down) {
  return marked < 0 ? (down ? 0 : count - 1) : (marked + (down ? 1 : count - 1)) % count;
}
function markRecentGuild(i, onX = false) {
  recentGuildMarked = i;
  recentGuildOnX = onX;
  guildInput.removeAttribute('aria-activedescendant');
  const rows = recentGuildList.children;
  for (let k = 0; k < rows.length; k++) {
    const x = rows[k].lastChild.firstChild;
    rows[k].setAttribute('aria-selected', String(k === i));
    x.classList.toggle('is-marked', k === i && onX);
    if (k !== i) continue;
    guildInput.setAttribute('aria-activedescendant', (onX ? x : rows[k].firstChild).id);
    rows[k].scrollIntoView({ block: 'nearest' });
  }
}
function showRecentGuilds(open) {
  recentGuildsOpen = open;
  recentGuildList.hidden = !open;
  markRecentGuild(-1);
  guildInput.setAttribute('aria-expanded', String(open));
}
function filterRecentGuilds(typed) {
  paintRecentGuilds(typed);
  recentGuildList.scrollTop = 0;
}
function openRecentGuilds() { if (!recentGuildsOpen) filterRecentGuilds(''); }
function closeRecentGuilds() { showRecentGuilds(false); }
function forgetGuild(row) {
  keepRecentGuilds(recentGuilds().filter((n) => n !== row.firstChild.textContent));
  paintRecentGuilds(recentGuildTyped);
}

// The field keeps the focus (and the phone its keyboard) while a name is pressed.
recentGuildList.addEventListener('mousedown', (e) => e.preventDefault());
recentGuildList.addEventListener('click', (e) => {
  const row = e.target.closest('.recent-guild');
  if (!row) return;
  if (e.target.closest('button')) { forgetGuild(row); return; }
  guildInput.value = row.firstChild.textContent;
  closeRecentGuilds();
  run();
});
let focusQuietly = false;
// The window coming back focuses the field again: the list stays shut then, or it would cover the answer.
let leftWithWindow = false;
guildInput.addEventListener('focus', () => {
  if (!focusQuietly && !(leftWithWindow && searchAnswer.firstChild)) openRecentGuilds();
});
guildInput.addEventListener('pointerdown', openRecentGuilds);
guildInput.addEventListener('input', (e) => {
  // Esc empties a search field with an input event of no type: the list it closed stays closed.
  if (e.inputType || guildInput.value) filterRecentGuilds(guildInput.value);
});
guildInput.addEventListener('blur', () => {
  leftWithWindow = document.activeElement === guildInput;
  closeRecentGuilds();
});
// Bound before js/boot.js's Enter, so a marked name is in the field when the search reads it.
guildInput.addEventListener('keydown', (e) => {
  if (e.isComposing) return;
  const marked = recentGuildsOpen && recentGuildMarked >= 0;
  // With text after the caret or selected, or with a modifier, Delete edits the field.
  const removes = marked && (e.key === 'Enter' ? recentGuildOnX : e.key === 'Delete'
    && guildInput.selectionStart === guildInput.value.length && !(e.ctrlKey || e.shiftKey || e.altKey || e.metaKey));
  if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
    openRecentGuilds();
    if (!recentGuildsOpen) return;
    e.preventDefault();
    markRecentGuild(recentGuildStep(recentGuildMarked, recentGuildList.children.length, e.key === 'ArrowDown'));
  } else if (marked && e.key === (recentGuildOnX ? 'ArrowLeft' : 'ArrowRight')) {
    e.preventDefault();
    markRecentGuild(recentGuildMarked, !recentGuildOnX);
  } else if (removes || (e.repeat && e.key === 'Enter')) {
    e.preventDefault();
    e.stopImmediatePropagation();   // js/boot.js's Enter searches
    if (e.repeat) return;   // a key held down would empty the list, then search
    const i = recentGuildMarked, onX = recentGuildOnX;
    forgetGuild(recentGuildList.children[i]);
    if (recentGuildsOpen) markRecentGuild(Math.min(i, recentGuildList.children.length - 1), onX);
  } else if (e.key === 'Escape') {
    if (recentGuildsOpen) { e.preventDefault(); closeRecentGuilds(); }
  } else if (e.key === 'Enter') {
    if (marked) guildInput.value = recentGuildList.children[recentGuildMarked].firstChild.textContent;
    closeRecentGuilds();
  }
});
document.addEventListener('pointerdown', (e) => {
  if (recentGuildsOpen && !e.target.closest('.search-bar')) closeRecentGuilds();
}, { passive: true });

function rememberGuild(name) {
  keepRecentGuilds([name, ...recentGuilds().filter((x) => x.toLowerCase() !== name.toLowerCase())].slice(0, RECENT_GUILDS_MAX));
  if (recentGuildsOpen) paintRecentGuilds(recentGuildTyped);
}

// The game's 404 for a guild ID comes without the CORS header, and so does its 500: the page sees both as a dropped
// connection. The ID is unknown only if the same address answers for a guild the tables have.
async function idUnknown(name, maps) {
  if (!GUID_RE.test(name) || findLink(name.toUpperCase(), maps)) return false;
  const known = Object.keys(maps.na)[0] || Object.keys(maps.eu)[0];
  try { await fetchJson(`${API_BASE}/guild/${known}`); return true; } catch { return false; }
}

// ---- the favorite guild's files ----------------------------------------------------------------
// js/favorite.js and its sheet, for whoever has a favorite or an answer to mark. Forgotten on a failure: the next ask tries again.
let favoriteFiles = null;
let favoriteIn = false;   // both are here
function readFavorite() {
  if (favoriteFiles) return;
  const link = Object.assign(document.createElement('link'), { rel: 'stylesheet', href: 'css/favorite.css' });
  favoriteFiles = Promise.all([
    typeof startFavorite === 'function' || new Promise((done, lost) => loadLater('js/favorite.js', done, lost)),
    new Promise((done, lost) => { link.onload = done; link.onerror = lost; document.head.appendChild(link); }),
  ]);
  favoriteFiles.then(() => {
    favoriteIn = true;
    fx(startFavorite);
  }, () => { favoriteFiles = null; link.remove(); });
}
function readMarkedFavorite() {
  try { if (localStorage.getItem(FAVORITE_GUILD_KEY)) readFavorite(); } catch { /* no storage, no favorite */ }
}
// What the page does for it: nothing until both files are here, and an error of it stops nothing else.
function withFavorite(then) { if (favoriteIn) fx(then); }
window.addEventListener('storage', (e) => {
  if (e.key !== FAVORITE_GUILD_KEY && e.key !== null) return;
  if (favoriteIn) fx(startFavorite);
  else if (e.newValue) fx(readFavorite);
});

// What the game said, as the answer card reads it. A finished week, or one the page only
// remembers, says nothing about the tier or the rivals: the team and its region stay.
// `held` takes the guild's id and the end of the week the tier is of, for renewing the card.
async function lookUp(name, held = {}) {
  let maps;
  try { maps = await getWvwMaps(); } catch { return { error: "Couldn't load WvW data. The connection may be slow.", retry: true }; }
  let guildId;
  let info;
  try {
    guildId = held.id = await resolveGuildId(name);
    info = await getGuildInfo(guildId);
  } catch (e) {
    return e.notFound || (e.network && await idUnknown(name, maps))
      ? { error: 'Not found. Check the exact in-game name.' } : { error: "The game isn't answering.", retry: true };
  }
  const link = findLink(guildId, maps);
  if (!link) return { error: `${info.name} has no WvW team yet.` };
  let match = null;
  try { match = await getMatchForTeam(link.teamId); } catch { match = null; }
  const color = match ? colorForTeam(match, link.teamId) : null;
  const out = { ok: true, id: guildId, askedAt: maps.askedAt, guild: info.name, teamId: link.teamId, team: getTeamName(link.teamId), region: link.region, color, tier: '', opp: [] };
  if (match && color && !match.fromMemory && matchIsLive(match)) {
    out.tier = String(match.id).split('-')[1] || '';
    held.ends = match.end_time;
    out.opp = COLORS.filter((c) => c !== color).map((c) => ({ color: c, name: getTeamName(matchTeamId(match, c)) }));
  }
  return out;
}

async function run() {
  const typed = guildInput.value.trim();
  if (!typed) return;
  lastAsked = typed;
  // A phone's keyboard closes, so the answer is in sight; with a mouse there is none, and the typing goes on.
  // A phone may claim to hover: the fine pointer tells the mouse apart.
  if (!matchMedia('(hover: hover) and (pointer: fine)').matches) guildInput.blur();
  if (runBtn.disabled) return;   // the search under way takes it up when it ends
  dropMark();
  clearTimeout(found.hitTimer);
  dropStrip();
  if (found.spot) { found.spot.disconnect(); found.spot = null; }
  shownAnswer = null;
  paintAnswer({ asking: true });
  fx(readFavorite);   // beside the question, so its line comes with the answer
  runBtn.disabled = true;
  runBtn.innerHTML = '<span class="btn-pips"><span></span><span></span><span></span></span>';
  closePopover();
  let outcome = { error: 'Something went wrong partway through. Give it another try.', retry: true };
  let held;
  // However it ends, the button comes back: otherwise it stays disabled.
  try {
    fx(() => sparksFrom(runBtn));
    let name;
    do {
      name = lastAsked;
      held = { askedAt: Date.now() };
      outcome = await lookUp(name, held);
    } while (name !== lastAsked);
    if (outcome.ok) {
      rememberGuild(outcome.guild);
      markFound(outcome.team);
    }
  } finally {
    runBtn.disabled = false;
    runBtn.textContent = 'Check';
    paintAnswer(outcome);
    const card = searchAnswer.querySelector('.search-card');
    // Only as far as needed, and only the answer: the standings card is never scrolled to.
    (card || searchAnswer).scrollIntoView({ block: 'nearest' });
    fx(() => playAnswerCrest());
    if (outcome.ok) holdAnswer(outcome, held);
  }
}

// ---- the card kept up to date ----------------------------------------------------------------
// The new teams and the new week leave the card saying the old ones: it is asked again by the guild's id.
function holdAnswer(o, held) {
  shownAnswer = { ...held, o, why: '0|', wait: RENEW_MIN_MS, nextAt: Date.now() + RENEW_MIN_MS, busy: false };
  watchWeekEnd();   // its 30 s look is what asks again, with or without a board drawn
}

// Why the card is out of date, null when it is not: asked before the teams notice went up, its week over, or no tier.
// The text changes with a new reason.
function answerStale(a) {
  const notice = a.askedAt < teamsNoticeUpAt ? teamsNoticeUpAt : 0;
  const over = a.o.tier && !matchIsLive({ end_time: a.ends }) ? a.ends : '';
  return notice || over || !a.o.tier ? `${notice}|${over}` : null;
}

// Called when the teams notice goes up and by watchWeekEnd. A new reason asks at once; the same one, after its wait.
async function renewAnswer() {
  if (favoriteIn) fx(renewFavorite);
  else if (document.visibilityState !== 'hidden') readMarkedFavorite();   // its files failed at the opening
  const a = shownAnswer;
  if (!a || a.busy || document.visibilityState === 'hidden') return;
  const why = answerStale(a);
  if (why === null) return;
  if (why !== a.why) { a.why = why; a.wait = 0; }
  else if (Date.now() < a.nextAt) return;
  a.wait = Math.min(a.wait * 2 || RENEW_MIN_MS, RENEW_MAX_MS);
  a.busy = true;
  const next = { askedAt: Date.now() };
  const o = await lookUp(a.id, next);
  a.busy = false;
  a.nextAt = Date.now() + a.wait;
  if (shownAnswer !== a) return;   // closed, or another search, while the game was answering
  // A failure, or the same team with no tier (the game still on the old week): the card stays, out of date.
  if (o.ok && (o.tier || o.teamId !== a.o.teamId)) {
    const said = (x) => JSON.stringify([x.guild, x.team, x.region, x.tier, x.color, x.opp]);
    const changed = said(o) !== said(a.o);
    // Nothing on the board goes on naming the old team: its mark still waiting to be seen, or the strip and its mark.
    if (o.teamId !== a.o.teamId && (guildFound || (found.mark && !found.mark.started))) {
      clearTimeout(found.hitTimer);
      dropStrip();
      dropMark();
    }
    Object.assign(a, next, { o, why: '0|' });
    if (changed) repaintAnswer(o);   // untouched when it says the same: a live region would read it again
  }
}

// The card drawn again where it is: no scroll, no effect, the keyboard kept on the same control.
function repaintAnswer(o) {
  const had = searchAnswer.contains(document.activeElement) ? document.activeElement.className : '';
  paintAnswer(o);
  if (!had) return;
  const row = had.includes('fav-pick') && searchAnswer.querySelector('.fav-pick');
  if (row) { row.focus({ preventScroll: true }); return; }
  const go = had === 'search-go' && searchAnswer.querySelector('.search-go');
  (go && go.style.visibility !== 'hidden' ? go : searchAnswer.querySelector('.search-close')).focus({ preventScroll: true });
}

function paintAnswer(o) {
  searchAnswer.textContent = '';
  if (o.asking) {
    const p = el('p', 'search-progress');
    p.append(el('span', 'spinner'), 'Asking the game…');
    searchAnswer.appendChild(p);
    return;
  }
  if (o.error) {
    const p = el('p', 'search-err', o.error);
    if (o.retry) {
      const b = el('button', 'search-retry', 'Try again');
      b.type = 'button';
      b.addEventListener('click', () => { guildInput.value = lastAsked; run(); });
      p.append(' ', b);
    }
    searchAnswer.appendChild(p);
    return;
  }
  searchAnswer.appendChild(answerCard(o));
}

// The answer put away: the search is as before it, the typed name kept to correct it. By the keyboard
// the field takes the focus, its list of recent guilds shut; by a tap it does not (a phone's keyboard
// would open, and the list with it).
function closeAnswer(e) {
  dropMark();
  clearTimeout(found.hitTimer);
  clearTimeout(found.spotTimer);
  dropStrip();
  if (found.spot) { found.spot.disconnect(); found.spot = null; }
  for (const r of document.querySelectorAll('.tier-spot')) r.remove();
  for (const m of document.querySelectorAll('.tier-dimmed')) m.classList.remove('tier-dimmed');
  searchAnswer.textContent = '';
  shownAnswer = null;
  if (e.detail > 0) return;
  focusQuietly = true;
  guildInput.focus();
  focusQuietly = false;
}

// Where the team's tier is from the answer: below it on a narrow page, in a side rail from 1400 px.
function tierWay(o) {
  if (matchMedia(SEARCH_NARROW).matches) return 'down';
  const grid = document.getElementById(`standingsGrid${o.region}`);
  const mid = document.querySelector('main.wrap');
  if (!grid || !mid) return 'down';
  return grid.getBoundingClientRect().left < mid.getBoundingClientRect().left ? 'left' : 'right';
}

function icon(cls, viewBox, paths) {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('viewBox', viewBox);
  svg.setAttribute('aria-hidden', 'true');
  svg.setAttribute('class', cls);
  for (const d of paths) {
    const p = document.createElementNS('http://www.w3.org/2000/svg', 'path');
    p.setAttribute('d', d);
    svg.appendChild(p);
  }
  return svg;
}
const chevrons = () => icon('search-go-svg', '0 0 24 24', ['M6 7l5 5-5 5', 'M12 7l5 5-5 5']);
function teamDot(color) { return el('span', `search-dot search-dot-${color}`); }

// The answer: the standings cards' side-* tint, the tier said loud, the rivals by name.
function answerCard(o) {
  const card = el('div', `search-card search-way-${tierWay(o)}${o.color ? ` side-${o.color}` : ''}`);
  const name = el('div', 'search-card-name');
  name.append(el('span', 'search-who', `${o.guild} is on`), el('span', 'search-team', o.team));
  const top = el('div', 'search-card-top');
  top.appendChild(name);
  const tier = el('span', 'search-tier');
  tier.append(el('b', null, o.tier ? `Tier ${o.tier}` : o.region), el('span', null, o.tier ? o.region : ''));
  top.appendChild(tier);
  card.appendChild(top);
  const close = el('button', 'search-close');
  close.type = 'button';
  close.appendChild(icon('search-close-svg', '0 0 16 16', ['M4 4l8 8M12 4l-8 8']));
  close.setAttribute('aria-label', 'Close the search result');
  close.addEventListener('click', closeAnswer);
  card.appendChild(close);
  if (!o.tier) {
    withFavorite(() => dressAnswer(card, o));
    return card;
  }
  const rivals = el('div', 'search-rivals');
  rivals.appendChild(el('span', 'search-vs', 'vs'));
  for (const r of o.opp) {
    const c = el('span', `search-rival side-${r.color}`);
    c.append(teamDot(r.color), el('span', null, r.name));
    rivals.appendChild(c);
  }
  const go = el('button', 'search-go');
  go.type = 'button';
  go.setAttribute('aria-label', `Show ${o.team} in the standings, ${o.region} Tier ${o.tier}`);
  go.addEventListener('click', () => goToTier(o.team, o.guild));
  go.appendChild(chevrons());
  const foot = el('div', 'search-card-foot');
  foot.append(rivals, go);
  card.appendChild(foot);
  withFavorite(() => dressAnswer(card, o));
  found.arrow = { o, go, close };
  showArrow();
  return card;
}

// The arrow shows only while the board holds the team in the answer's tier on the live week: around the reset the game
// names the new tier before the board turns. Hidden, it keeps its room, so nothing moves when it comes.
function showArrow() {
  if (!found.arrow) return;
  const { o, go, close } = found.arrow;
  const id = `${REGION_CODE[o.region]}-${o.tier}`;
  const on = matchIsLive(matchDataCache.get(id)) && !!cardOfTeam(o.team, id);
  // No scroll: whoever followed the arrow is reading the board.
  if (!on && document.activeElement === go) close.focus({ preventScroll: true });
  go.style.visibility = on ? '' : 'hidden';
}

// The sparks' flight (.btn-spark in css/search.css), from any box.
function sparksFrom(box) {
  const r = box.getBoundingClientRect();
  if (r.width === 0) return;
  for (let i = 0; i < 14; i++) {
    const spark = el('div', 'btn-spark');
    spark.style.left = `${r.left + Math.random() * r.width}px`;
    spark.style.top = `${r.top + Math.random() * Math.min(r.height, 24)}px`;
    const angle = -Math.PI / 2 + (Math.random() - 0.5) * 2.2;
    const distance = 30 + Math.random() * 70;
    spark.style.setProperty('--sx', `${Math.round(Math.cos(angle) * distance)}px`);
    spark.style.setProperty('--sy', `${Math.round(Math.sin(angle) * distance)}px`);
    spark.style.animationDelay = `${(Math.random() * 0.12).toFixed(2)}s`;
    document.body.appendChild(spark);
    setTimeout(() => spark.remove(), 900);
  }
}

// ---- the crest on the answer card ----------------------------------------------------------
// When the answer lands the title's crest, cloned, shows behind the card's text, a light runs
// the card's edge once, and the crest opens out and fades as the whole edge lights (1.6 s,
// css/search.css). Only opacity and transform move, and the card ends as the page made it:
// every part the effect added is removed once its animations are over.
const ANSWER_FX_CLASSES = ['answer-fx', 'answer-fx-play'];
// The crest sits behind text, so the layer it lives in is masked with a hole round each line of
// text: two soft-edged bands, one feathered across and one up and down, joined, so the line is
// cut whole and the cut fades out round it.
const HOLE_CORE = 2;
const HOLE_FADE_X = 8;
const HOLE_FADE_Y = 5;

// The mask layers [image, size, position] for a layer the size of `box`: the full layer first,
// then two bands per rect (a client rect of a line of text). Rects with no area cut nothing.
function crestHoleLayers(rects, box) {
  const layers = [['linear-gradient(#000 0 0)', '100% 100%', '0 0']];
  const px = (v) => `${v.toFixed(1)}px`;
  for (const b of rects) {
    if (!b.width || !b.height) continue;
    const x = b.left - box.left - HOLE_CORE, y = b.top - box.top - HOLE_CORE;
    const w = b.width + 2 * HOLE_CORE, h = b.height + 2 * HOLE_CORE;
    const fx = HOLE_FADE_X, fy = HOLE_FADE_Y;
    layers.push([`linear-gradient(90deg,transparent,#000 ${fx}px,#000 calc(100% - ${fx}px),transparent)`, `${px(w + 2 * fx)} ${px(h)}`, `${px(x - fx)} ${px(y)}`]);
    layers.push([`linear-gradient(180deg,transparent,#000 ${fy}px,#000 calc(100% - ${fy}px),transparent)`, `${px(w)} ${px(h + 2 * fy)}`, `${px(x)} ${px(y - fy)}`]);
  }
  return layers;
}

function maskAroundText(zone, card) {
  const rects = [];
  const walk = document.createTreeWalker(card, NodeFilter.SHOW_TEXT);
  for (let n; (n = walk.nextNode());) {
    if (!n.textContent.trim()) continue;
    const r = document.createRange();
    r.selectNodeContents(n);
    rects.push(...r.getClientRects());
  }
  const layers = crestHoleLayers(rects, card.getBoundingClientRect());
  if (layers.length < 2) return;
  zone.style.setProperty('mask-image', layers.map((l) => l[0]).join(','));
  zone.style.setProperty('mask-size', layers.map((l) => l[1]).join(','));
  zone.style.setProperty('mask-position', layers.map((l) => l[2]).join(','));
  zone.style.setProperty('mask-repeat', 'no-repeat');
  // The full layer on top, cut by the union of the holes below it.
  zone.style.setProperty('mask-composite', layers.map((l, i) => (i ? 'add' : 'exclude')).join(','));
}

// The title's crest without its <defs>: the gradients it names stay the title's, since ids are
// document-wide and a second copy would repeat them.
function crestClone() {
  const src = document.querySelector('.title-row > svg');
  if (!src) return null;
  const svg = src.cloneNode(true);
  for (const d of svg.querySelectorAll('defs')) d.remove();
  svg.removeAttribute('width');
  svg.removeAttribute('height');
  svg.setAttribute('class', 'answer-crest');
  return svg;
}

function cleanAnswerCrest(card) {
  for (const part of card.querySelectorAll('.answer-fx-part')) part.remove();
  card.classList.remove(...ANSWER_FX_CLASSES);
}

// Once every animation of the parts is over (or cancelled with them), the card is as the page left it.
function cleanWhenParts(card, mark) {
  if (typeof card.getAnimations !== 'function') return;
  const runs = card.getAnimations({ subtree: true })
    .filter((a) => a.effect && a.effect.target && a.effect.target.closest('.answer-fx-part'));
  Promise.all(runs.map((a) => a.finished)).then(() => { if (mark.isConnected) cleanAnswerCrest(card); }, () => {});
}

function playAnswerCrest() {
  const card = searchAnswer.querySelector('.search-card');
  const crest = card && crestClone();
  if (!crest) return;
  cleanAnswerCrest(card);
  const zone = el('div', 'answer-fx-part answer-crest-zone');
  zone.setAttribute('aria-hidden', 'true');
  const mark = el('div', 'answer-crest-mark');
  mark.appendChild(crest);
  zone.appendChild(mark);
  maskAroundText(zone, card);
  card.prepend(zone);
  const run = el('div', 'answer-fx-part answer-edge-run');
  run.appendChild(el('i'));
  const glow = el('div', 'answer-fx-part answer-edge-glow');
  for (const part of [run, glow]) {
    part.setAttribute('aria-hidden', 'true');
    card.appendChild(part);
  }
  void card.offsetWidth;
  card.classList.add(...ANSWER_FX_CLASSES);
  cleanWhenParts(card, mark);
}

// ---- the found team's card in the standings ------------------------------------------------
// A sheen and a soft ring for MARK_MS from when the card comes into view. A standings repaint may rebuild the
// card: markAfterRepaint paints it again.
// `matchId` limits it to that tier and `color` to that side: sides without a team all carry the same name.
function cardOfTeam(name, matchId, color) {
  const roots = matchId ? [...document.querySelectorAll('.standing-match')].filter((t) => t.dataset.matchId === matchId) : [document];
  for (const root of roots) {
    for (const n of root.querySelectorAll('.standing-side .standing-side-name')) {
      const side = n.closest('.standing-side');
      if (n.textContent === name && (!color || side.classList.contains(`side-${color}`))) return side;
    }
  }
  return null;
}
function markFound(teamName) {
  dropMark();
  clearTimeout(found.hitTimer);
  found.mark = { name: teamName, started: 0 };
  markAfterRepaint();
}
function markAfterRepaint() {
  showArrow();
  const m = found.mark;
  if (!m) return;
  if (found.watch) { found.watch.disconnect(); found.watch = null; }
  if (m.started) { paintMark(false); return; }
  const card = cardOfTeam(m.name, m.matchId);
  if (!card) return;
  found.watch = new IntersectionObserver((list) => {
    if (list.some((e) => e.isIntersecting)) startMark();
  }, { threshold: 0.6 });
  found.watch.observe(card);
}
function startMark() {
  if (found.watch) { found.watch.disconnect(); found.watch = null; }
  const m = found.mark;
  if (!m || m.started) return;
  m.started = Date.now();
  paintMark(true);
  found.markTimer = setTimeout(dropMark, MARK_MS);
}
function paintMark(fresh) {
  const m = found.mark;
  if (!m || !m.started || Date.now() - m.started > MARK_MS) return null;
  // A repaint within the sheen's first second plays it again, not drops it.
  if (Date.now() - m.started < SHEEN_MS) fresh = true;
  const cards = [];
  for (const [name, color] of m.fight || [[m.name]]) {
    const card = cardOfTeam(name, m.matchId, color);
    if (!card) continue;
    for (const old of card.querySelectorAll('.found-mark')) old.remove();
    const layer = el('span', `found-mark${fresh ? ' is-fresh' : ''}`);
    layer.setAttribute('aria-hidden', 'true');
    card.appendChild(layer);
    cards.push(card);
  }
  return cards.length ? cards : null;
}
function dropMark() {
  clearTimeout(found.markTimer);
  if (found.watch) { found.watch.disconnect(); found.watch = null; }
  found.mark = null;
  for (const e of document.querySelectorAll('.found-mark')) e.remove();
}
// The strip with the guild's name under its team's card (paintGuildFound in js/standings.js,
// which every standings repaint calls again until `until`).
function hangStrip(teamName, guildName) {
  guildFound = { teamName, guildName, until: Date.now() + MARK_MS };
  paintGuildFound(document, true);
}
function dropStrip() {
  guildFound = null;
  for (const s of document.querySelectorAll('.guild-found-strip')) s.remove();
}

// ---- the tier spotlight ----------------------------------------------------------------------
// The tier is brought into view (centred, or its top if taller than the screen); once 60 % of it
// is in sight the other tiers of its column dim, it is ringed, and its team's card gets its sheen;
// `fight` (the Closest match's tap) is the two sides, [name, colour] each: both cards get the sheen, the ring keeps the first's colour.
function goToTier(teamName, guild, matchId, fight) {
  const card = cardOfTeam(teamName, matchId, fight && fight[0][1]);
  const tier = card && card.closest('.standing-match');
  if (!tier) return;
  if (found.spot) found.spot.disconnect();
  const h = tier.getBoundingClientRect().height;
  tier.scrollIntoView({ behavior: 'smooth', block: h > window.innerHeight * 0.9 ? 'start' : 'center' });
  // A tier taller than the screen never gets 60 % of itself in: then most of the screen will do.
  const need = Math.min(0.6, (window.innerHeight * 0.85) / Math.max(1, h));
  const io = new IntersectionObserver((list) => {
    if (!list.some((e) => e.isIntersecting && e.intersectionRatio >= need - 0.01)) return;
    io.disconnect();
    found.spot = null;
    playSpot(tier, teamName, guild, matchId, fight);
  }, { threshold: need });
  found.spot = io;
  io.observe(tier);
}
function ringPath(w, h) {
  const c = 15;
  const t = SPOT_RING;
  return `path(evenodd, 'M${c} 0H${w}V${h - c}L${w - c} ${h}H0V${c}Z M${c + 1} ${t}L${t} ${c + 1}V${h - t}H${w - c - 1}L${w - t} ${h - c - 1}V${t}Z')`;
}
// The strip hangs before the ring is measured: it makes the tier taller, and a ring measured
// without it would cross it.
function playSpot(tier, teamName, guild, matchId, fight) {
  // The last spotlight's timers would take this ring down early and paint the last one's mark under it.
  clearTimeout(found.hitTimer);
  clearTimeout(found.spotTimer);
  for (const old of document.querySelectorAll('.tier-spot')) old.remove();
  for (const m of document.querySelectorAll('.tier-dimmed')) m.classList.remove('tier-dimmed');
  // The "from your search" strip only for a search: the Closest match's tap names no guild.
  if (guild) hangStrip(teamName, guild);
  const first = cardOfTeam(teamName, matchId, fight && fight[0][1]);
  const col = tier.parentElement;
  // The ring hangs beside the grid, not in it: a child the grid does not expect makes the next
  // score rebuild the whole region instead of patching its cards (patchStandingsRegion).
  const host = col.parentElement;
  host.classList.add('tier-spot-col');
  const spot = el('span', 'tier-spot');
  spot.setAttribute('aria-hidden', 'true');
  const glow = first ? getComputedStyle(first).getPropertyValue('--side-glow').trim() : '';
  if (glow) spot.style.setProperty('--spot-c', glow);
  const w = tier.offsetWidth + 2 * SPOT_RING;
  const h = tier.offsetHeight + 2 * SPOT_RING;
  const at = tier.getBoundingClientRect();
  const box = host.getBoundingClientRect();
  spot.style.left = `${at.left - box.left - host.clientLeft - SPOT_RING}px`;
  spot.style.top = `${at.top - box.top - host.clientTop - SPOT_RING}px`;
  spot.style.width = `${w}px`;
  spot.style.height = `${h}px`;
  spot.style.setProperty('--spot-ring', ringPath(w, h));
  spot.appendChild(el('span', 'tier-ring'));
  host.appendChild(spot);
  for (const m of col.children) if (m !== tier && m.classList.contains('standing-match')) m.classList.add('tier-dimmed');
  found.hitTimer = setTimeout(() => {
    dropMark();
    found.mark = { name: teamName, fight, matchId, started: Date.now() };
    for (const card of paintMark(true) || []) sparksFrom(card);
    found.markTimer = setTimeout(dropMark, MARK_MS);
  }, SPOT_HIT_MS);
  found.spotTimer = setTimeout(() => {
    spot.remove();
    for (const m of document.querySelectorAll('.tier-dimmed')) m.classList.remove('tier-dimmed');
  }, SPOT_MS);
}
