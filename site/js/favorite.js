'use strict';
// The favorite guild: marked on the search's answer, kept in this browser, its team's card lit on the board and the
// team's name in the highlights. It is followed by its id and the team by the team's id, never by name. Not in index.html: readFavorite (js/search.js) loads it.

const FAVORITE_NAME_MAX = 64;   // the search field's own limit (index.html)
const FAVORITE_UNKNOWN_READS = 2;   // the game's 500 for one guild reads as its 404: one read proves nothing
// The guild tables go on giving the old teams for a while after the reset.
const FAVORITE_SETTLE_MS = 60 * 60 * 1000;
const FAVORITE_OUT_MAX_MS = 60 * 60 * 1000;   // the longest wait while the guild is in no table
const FAVORITE_HEART = 'M12 20.6 10.6 19.3C5.4 14.7 2 11.6 2 7.9 2 4.9 4.4 2.6 7.4 2.6c1.7 0 3.5.9 4.6 2.2 1.1-1.3 2.9-2.2 4.6-2.2 3 0 5.4 2.3 5.4 5.3 0 3.7-3.4 6.8-8.6 11.4Z';
const FAVORITE_SHIELD = [
  'M50 4C64 12 78 15 93 15V52C93 78 76 96 50 107 24 96 7 78 7 52V15C22 15 36 12 50 4Z',
  'M50 14C62 20 73 23 84 24V52C84 72 71 87 50 97 29 87 16 72 16 52V24C27 23 38 20 50 14Z',
];

// { mark: { id, name, teamId, askedAt }, why, wait, nextAt, busy, unknown, without }, null with no favorite. `askedAt` is when
// the guild-to-team table was asked for, by this device's clock; the rest is of the asking again (renewFavorite): `unknown`, the
// reads in a row in which the game did not know the guild; `without`, when the last table that lacks it was asked for.
let favorite = null;
let favoriteCardOn = null;   // the card dressed: { side, key, crest }
let favoritePick = null;     // the answer's line: { card, row, pic, id }
let favoriteTurnAt = null;   // how far round the light is
let favoriteShown = '';      // what the highlights were last told of
let favoriteFit = null;      // the ResizeObserver of the card dressed

// ---- the mark ----------------------------------------------------------------------------------

// The stored text as a mark; null when any part of it is not what this page writes.
function favoriteFrom(text) {
  let kept;
  try { kept = JSON.parse(text); } catch { return null; }
  if (!kept || typeof kept !== 'object') return null;
  const { id, name, teamId, askedAt } = kept;
  const whole = typeof id === 'string' && GUID_RE.test(id)
    && typeof name === 'string' && name.trim() !== '' && name.length <= FAVORITE_NAME_MAX
    && typeof teamId === 'string' && /^\d{1,9}$/.test(teamId)
    && Number.isFinite(askedAt);
  // Asked in the future: the device's clock was set back since. The guild holds, its team is asked for again.
  return whole ? { id: id.toUpperCase(), name, teamId, askedAt: askedAt <= Date.now() ? askedAt : 0 } : null;
}

function holdFavorite(mark) {
  favorite = mark && { mark, why: '', wait: 0, nextAt: 0, busy: false, unknown: 0, without: 0 };
}

function saveFavorite() {
  try {
    if (favorite) localStorage.setItem(FAVORITE_GUILD_KEY, JSON.stringify(favorite.mark));
    else localStorage.removeItem(FAVORITE_GUILD_KEY);
  } catch { /* no storage: it holds for the visit */ }
}

const isFavorite = (id) => !!favorite && favorite.mark.id === id;

// Once both files are in, and when another tab changes the mark.
function startFavorite() {
  try { holdFavorite(favoriteFrom(localStorage.getItem(FAVORITE_GUILD_KEY))); } catch { /* no storage: as it was */ }
  const card = searchAnswer.querySelector('.search-card');
  if (card && shownAnswer && !card.querySelector('.fav-pick')) dressAnswer(card, shownAnswer.o);
  paintFavorite();
}

// ---- its team, and when to ask for it again ----------------------------------------------------

const favoriteBoards = () => [...liveBoards.values()].flatMap((b) => b.matches);

// From when, on this device's clock, a table may light the board (`from`: the start of the week on show, and the teams
// notice) and need not be asked for again (`since`: also once the week has settled, or an old team read just after the reset
// would hold all week). The team's own match decides, the other region's reset being no reason; with none, any week that began.
function favoriteDue(mark, matches) {
  const on = matches.filter((m) => matchIsLive(m) && Date.parse(m.start_time) <= steadyNow());
  const own = on.filter((m) => colorForTeam(m, mark.teamId));
  const start = Math.max(0, ...(own.length ? own : on).map((m) => Date.parse(m.start_time)));
  const from = Math.max(start && start + steadyClockLead, teamsNoticeUpAt);
  const settled = start + steadyClockLead + FAVORITE_SETTLE_MS;
  const past = start > 0 && Date.now() >= settled;
  return { own: own[0] || null, from, since: past ? Math.max(from, settled) : from, why: `${teamsNoticeUpAt}|${start}|${past}` };
}

// The card to light, null while the team in hand may be the last week's.
function favoriteCard(mark, matches) {
  const { own, from } = favoriteDue(mark, matches);
  return own && mark.askedAt >= from ? { matchId: own.id, color: colorForTeam(own, mark.teamId) } : null;
}

// The guild's team from a table asked for no earlier than `since`; out of the tables, whether the game knows the guild.
async function askFavorite(id, since) {
  const maps = await getWvwMaps(since);
  const link = findLink(id, maps);
  if (link) return { teamId: String(link.teamId), askedAt: maps.askedAt };
  guildNameCache.delete(id);   // a 404 is kept there, and the second read has to be the game's own
  const out = { without: maps.askedAt };
  try { await getGuildInfo(id); } catch (e) { out.unknown = !!e.notFound || (!!e.network && await idUnknown(id, maps)); }
  return out;
}

// Asked at the moments the answer's card is (renewAnswer) and when a board is drawn; the same waits.
async function renewFavorite() {
  const f = favorite;
  if (!f || f.busy || document.visibilityState === 'hidden') return;
  const { since, why } = favoriteDue(f.mark, favoriteBoards());
  if (f.mark.askedAt >= since) return;
  if (why !== f.why) { f.why = why; f.wait = 0; }
  else if (Date.now() < f.nextAt) return;
  f.busy = true;
  const seen = await askFavorite(f.mark.id, Math.max(since, f.without + 1)).catch(() => ({}));
  f.busy = false;
  f.wait = Math.min(f.wait * 2 || RENEW_MIN_MS, seen.without ? FAVORITE_OUT_MAX_MS : RENEW_MAX_MS);
  f.nextAt = Date.now() + f.wait;
  if (favorite !== f) return;   // unmarked, or another guild, while the game was answering
  f.without = seen.without || f.without;   // that table lacks the guild: the next try takes a newer one, not its copy
  f.unknown = seen.unknown ? f.unknown + 1 : 0;
  if (seen.teamId) f.mark = { ...f.mark, ...seen };
  else if (f.unknown >= FAVORITE_UNKNOWN_READS) favorite = null;
  if (seen.teamId || !favorite) saveFavorite();
  fx(paintFavorite);
}

// ---- the picture: the emblem, or the tag on a shield -------------------------------------------

// Only a guild that answered without an emblem gets the shield: a catalogue or an answer that failed says nothing.
function favoritePictureOf(info, layers) {
  if (!info.emblem) return 'shield';
  return layers.length ? 'emblem' : null;
}

function favoriteShield(tag) {
  const letters = [...String(tag || '')].slice(0, 4);
  const svg = svgEl('svg', { class: 'fav-emblem fav-shield', viewBox: '0 0 100 111', 'aria-hidden': 'true' });
  svg.append(svgEl('path', { d: FAVORITE_SHIELD[0], class: 'fav-shield-field' }), svgEl('path', { d: FAVORITE_SHIELD[1], class: 'fav-shield-line' }));
  const text = svgEl('text', { x: 50, y: 64, 'text-anchor': 'middle', 'font-size': [44, 44, 40, 32, 25][letters.length], class: 'fav-shield-tag' });
  text.textContent = letters.join('');
  svg.appendChild(text);
  return svg;
}

// `white`: in tones of white, so that a black emblem and a white one weigh the same behind the text.
function favoriteEmblem(info, layers, white) {
  const svg = svgEl('svg', { class: 'fav-emblem', viewBox: '0 0 1 1', 'aria-hidden': 'true' });
  const defs = svgEl('defs', {});
  svg.appendChild(defs);
  const filterFor = emblemFilterFactory(defs, `fav-emblem-${++plotSerial}`);
  const box = { x: 0, y: 0, w: 1, h: 1 };
  if (!white) { paintEmblem(svg, layers, box, filterFor); return svg; }
  const grounds = info.emblem.background && info.emblem.background.id ? 1 : 0;
  const ground = svgEl('g', { class: 'fav-emblem-ground' });
  const device = svgEl('g', {});
  svg.append(ground, device);
  paintEmblem(ground, layers.slice(0, grounds).map((l) => ({ ...l, hex: 'ffffff' })), box, filterFor);
  paintEmblem(device, layers.slice(grounds).map((l, i) => ({ ...l, hex: ['ffffff', '9a9a9a', 'd0d0d0'][i % 3] })), box, filterFor);
  return svg;
}

// The guild's picture into `host`, once. One that did not come leaves it empty, to be asked again at the next paint.
async function hangPicture(host, id, white) {
  if (host.dataset.guild === id) return;
  host.dataset.guild = id;
  const lost = () => {
    host.textContent = '';
    delete host.dataset.guild;
  };
  try {
    await loadMapsScript();
    const { info, layers } = await guildEmblem(id);
    const kind = favoritePictureOf(info, layers);
    if (!kind) { lost(); return; }
    const svg = kind === 'shield' ? favoriteShield(info.tag) : favoriteEmblem(info, layers, white);
    for (const image of svg.querySelectorAll('image')) image.addEventListener('error', lost);
    host.appendChild(svg);
  } catch { lost(); }
}

// ---- the card on the board ---------------------------------------------------------------------

// The border and the light on it. The turn is a circle's, squashed to the card's own proportions (--squash).
function favoriteRing() {
  const ring = el('span', 'fav-part fav-ring');
  const squash = el('span', 'fav-squash');
  squash.appendChild(el('i', 'fav-turn'));
  ring.appendChild(squash);
  return ring;
}

function fitFavorite() {
  const { side } = favoriteCardOn || {};
  if (side) side.style.setProperty('--squash', String(side.offsetHeight / Math.max(1, side.offsetWidth)));
}

function dressCard(side, mark, key) {
  side.classList.add('fav-mine');
  const dot = side.querySelector('.dot');
  const heart = el('button', 'fav-part fav-off');
  heart.type = 'button';
  heart.title = `Remove ${mark.name} as my favorite guild`;
  heart.append(icon('fav-heart', '0 0 24 24', [FAVORITE_HEART]));
  heart.addEventListener('click', () => {
    dropFavorite();
    // The region's own live line: the next load that comes in empties it. A failure on show there stays.
    const live = retryAlertOf(side);
    if (live.querySelector('.retry-btn')) return;
    live.classList.add('standings-alert-quiet');
    live.textContent = `${mark.name} is no longer my favorite guild`;
  });
  // In the dot: a child of the card itself would take a row of its grid.
  dot.append(el('span', 'fav-part sr-only', `My favorite guild, ${mark.name}, is on this team`), heart);
  const glow = el('span', 'fav-part fav-glow');
  glow.appendChild(el('span', 'fav-ground'));
  const crest = el('span', 'fav-part fav-crest');
  side.prepend(glow, crest);
  side.append(el('span', 'fav-part fav-halo'), favoriteRing());
  favoriteCardOn = { side, key, crest };
  fitFavorite();
  favoriteFit = favoriteFit || new ResizeObserver(() => fx(fitFavorite));
  favoriteFit.observe(side);
}

// Whether the keyboard was on its heart.
function undressCard() {
  const { side } = favoriteCardOn;
  favoriteCardOn = null;
  favoriteFit.unobserve(side);
  side.classList.remove('fav-mine');
  side.style.removeProperty('--squash');
  const focused = side.contains(document.activeElement) && document.activeElement.matches('.fav-off');
  for (const part of side.querySelectorAll('.fav-part')) part.remove();
  return focused;
}

// A card moved or built again by the board starts its animations from nothing. js/boot.js's loop drives every animation's
// currentTime, so the turn is carried over by it: read before the board is drawn, given back after.
const favoriteTurn = () => {
  const light = document.querySelector('.fav-mine .fav-turn');
  return light ? light.getAnimations()[0] : undefined;
};
function holdFavoriteTurn() {
  const turn = favoriteTurn();
  if (turn && Number.isFinite(turn.currentTime)) favoriteTurnAt = turn.currentTime;
}
function resumeFavoriteTurn() {
  if (favoriteTurnAt === null) return;
  // Most paints follow no drawing: the light is past what was read then, and is left alone.
  const turn = favoriteTurn();
  if (turn && turn.currentTime < favoriteTurnAt) turn.currentTime = favoriteTurnAt;
}

// After every drawing of the board, and at each change of the mark: only what changed is touched.
function paintFavorite() {
  const mark = favorite && favorite.mark;
  const at = mark && favoriteCard(mark, favoriteBoards());
  const tier = at && [...document.querySelectorAll('.standing-match')].find((t) => t.dataset.matchId === at.matchId);
  const side = (tier && tier.querySelector(`.standing-side.side-${at.color}`)) || null;
  const key = side && `${mark.id} ${mark.name}`;
  const was = favoriteCardOn && favoriteCardOn.side;
  const focused = was && (was !== side || favoriteCardOn.key !== key) && undressCard();
  if (side && !favoriteCardOn) dressCard(side, mark, key);
  if (focused) (side ? side.querySelector('.fav-off') : was.querySelector('button')).focus({ preventScroll: true });
  if (side) hangPicture(favoriteCardOn.crest, mark.id, true);
  resumeFavoriteTurn();
  // With the mark's date: the panel may have gone dark by itself, at the teams notice, and comes back to the same team.
  const shown = JSON.stringify([mark, at]);
  if (shown !== favoriteShown && typeof paintHighlights === 'function') queueMicrotask(paintHighlights);   // as js/standings.js: a slide waited out
  favoriteShown = shown;
  if (favoritePick && favoritePick.card.isConnected) paintPick();
  renewFavorite();
}

// ---- its team's name in the highlights ---------------------------------------------------------

// `line`: one naming a team of `m`, as js/highlights.js builds it.
function dressFavoriteLine(line, m, color) {
  const at = favorite && favoriteCard(favorite.mark, [m]);
  if (!at || at.color !== color) return;
  line.classList.add('hl-mine', `side-${color}`);
  line.querySelector('.hl-dot').append(icon('fav-heart', '0 0 24 24', [FAVORITE_HEART]));
  line.append(favoriteRing());
}
// A light starts from nothing when its line is built and when its slide comes on: it goes on from where the others are, or
// from `turned`.
function stepFavoriteLights(turned = 0) {
  const lights = [...document.querySelectorAll('.hl-mine .fav-turn')].flatMap((e) => e.getAnimations());
  const at = Math.max(turned, ...lights.map((l) => l.currentTime));
  for (const l of lights) l.currentTime = at;
  return at;
}
// Said once for the panel, whatever number of lines is lit. The panel on the page is about to give way to this one.
function sayFavoriteLines(panel) {
  if (!panel.querySelector('.hl-mine')) return;
  const { name, teamId } = favorite.mark;
  panel.append(el('span', 'sr-only', `My favorite guild, ${name}, is on ${getTeamName(teamId)}`));
  const turned = stepFavoriteLights();
  queueMicrotask(() => stepFavoriteLights(turned));
}

// ---- the line on the answer --------------------------------------------------------------------

function dressAnswer(card, o) {
  const row = el('button', 'fav-pick');
  row.type = 'button';
  row.setAttribute('aria-label', `My favorite guild: ${o.guild}`);
  row.addEventListener('click', () => toggleFavorite((shownAnswer && shownAnswer.o) || o));
  const pic = el('span', 'fav-pick-pic');
  row.append(pic, el('span', null, 'My favorite guild'), el('span', 'fav-switch'));
  card.classList.add('fav-answer');
  card.appendChild(row);
  favoritePick = { card, row, pic, id: o.id };
  // The answer may know a newer team, or a new name.
  if (isFavorite(o.id) && o.askedAt > favorite.mark.askedAt) markFavorite(o);
  paintPick();
}

function paintPick() {
  const { card, row, pic, id } = favoritePick;
  const on = isFavorite(id);
  row.classList.toggle('is-on', on);
  row.setAttribute('aria-pressed', String(on));
  card.classList.toggle('is-favorite', on);
  hangPicture(pic, id, false);
  let crest = card.querySelector('.fav-answer-crest');
  if (on && !crest) card.prepend(crest = el('span', 'fav-answer-crest'));
  if (on) hangPicture(crest, id, true);
  else if (crest) crest.remove();
}

function markFavorite(o) {
  holdFavorite({ id: o.id, name: o.guild, teamId: String(o.teamId), askedAt: o.askedAt });
  saveFavorite();
  paintFavorite();
}

function dropFavorite() {
  favorite = null;
  saveFavorite();
  paintFavorite();
}

function toggleFavorite(o) {
  if (isFavorite(o.id)) dropFavorite();
  else markFavorite(o);
}
