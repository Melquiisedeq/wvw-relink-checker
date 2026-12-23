'use strict';
// The highlights panel above the search: the Leaders, then the Hottest fight, the Busiest map and the Closest match
// of one region, from what the page already holds (newestMatches, the kill readings of js/maps-early.js). js/boot.js
// asks for it after the first standings, and its sheet comes with it; it is painted again after each answer of
// the standings and each repaint of the map badges. Team names are strangers' text: textContent only.

const HL_MIN = 60000;
const HL_SHEET = 'css/highlights.css';
const hlNum = (n) => Math.round(Number(n) || 0).toLocaleString('en-US');
const hlRegionOf = (id) => (String(id).charAt(0) === '1' ? 'NA' : 'EU');
const hlCap = (c) => c.charAt(0).toUpperCase() + c.slice(1);
const hlHhmm = (ms) => new Date(ms).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
const hlSpan = (ms) => {
  const m = Math.max(1, Math.round(ms / HL_MIN));
  return m >= 60 ? `${Math.floor(m / 60)} h ${m % 60} min` : `${m} min`;
};
const hlEl = (tag, cls, text) => {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text !== undefined) e.textContent = text;
  return e;
};

// The region on show: the one picked on the panel's NA | EU switch, else the one the page puts first. Not
// kept between visits; swapping the page's columns drops the pick (startHighlights).
let hlPick = null;
const hlRegion = () => hlPick || railFirst().toUpperCase();

// The region's kept bodies, last week's included; hlLive leaves only the weeks still running.
function hlKept() {
  return [...newestMatches.values()].map((k) => k && k.match)
    .filter((m) => m && typeof m.id === 'string' && Array.isArray(m.maps) && hlRegionOf(m.id) === hlRegion())
    .sort((a, b) => (a.id < b.id ? -1 : 1));
}
const hlLive = () => hlKept().filter(matchIsLive);
function hlTeamName(m, color) {
  const id = matchTeamId(m, color);
  return id ? getTeamName(id) : hlCap(color);
}
// Past HUD_STALE_MS without a rising score the body is old: its tiles say when it is from, as the map's corner does.
function hlOldAt(m) {
  const at = matchScoreRoseAt(m.id);
  return at && steadyNow() - at > HUD_STALE_MS ? at : 0;
}

// ---- the Hottest fight ----
// The live map's own pick (hotMapOf) on every running match: the map with its swords lit and the most kills per
// 10 min; with none lit in the region, the map with the most kills per 10 min all the same, calm. With no rate
// anywhere, { wait } holds the first match's view: why there is none. A tie: the first match, then the first map.
function hlHot() {
  let best = null;
  let calm = null;
  let wait = null;
  for (const m of hlLive()) {
    const v = hotMapOf(m);
    if (!v.rates) { if (!wait) wait = { wait: v.view }; continue; }
    if (v.hot) {
      const n = v.rates.per.get(v.hot) || 0;
      if (!best || n > best.n) best = { m, type: v.hot, n, view: v.view };
      continue;
    }
    for (const [type, n] of v.rates.per) {
      if (!calm || n > calm.n) calm = { m, type, n, view: v.view, calm: true };
    }
  }
  return best || calm || wait;
}
// What the fight's line says after the map's name, by the map corner's own looks (killLook): the data stopped,
// "game data paused" at the score's last rise; a count that spans a stop (`long`, or `prevRun` past
// KILLS_CATCHUP_MS, or `stopFrom`: a still run that long ending inside the window), the same, at the stop's start,
// calm or lit; old with no proof the map is quiet, or calm on a body that has not risen lately, "data up to"; calm,
// "quiet now"; lit but silent a while, the last kill's age.
// `still`: the number is not a pace of now, so it wears the calm look.
function hlFightWhen(f) {
  const v = f.view;
  const look = killLook(v, v.frozen);
  if (look.odd) return { text: `game data paused · ${hlHhmm(matchScoreRoseAt(f.m.id) || v.clock)}`, still: true };
  const stops = [];
  if (v.long && v.gap) stops.push(v.gap.from);
  if (v.prevRun > KILLS_CATCHUP_MS && Number.isFinite(v.prevRun)) stops.push(v.clock - v.prevRun);
  if (v.stopFrom > 0) stops.push(v.stopFrom);
  if (stops.length) return { text: `game data paused · ${hlHhmm(Math.min(...stops))}`, still: true };
  if (look.unproven || (f.calm && !v.alive)) return { text: `data up to ${hlHhmm(v.clock)}`, still: true };
  if (f.calm) return { text: 'quiet now', still: true };
  if (look.old) return { text: `last kill ${hlSpan(v.silence)} ago`, still: false };
  return { text: 'now', still: false };
}

// ---- the Busiest map ----
// Objectives taken per map in the last 30 min. With a count of our copy's for the match's week (latestTakenFor), the
// Worker's: every take, an objective taken twice twice, and the bar who took them, only when its teams' takes
// (`taken.by`) add up to that number; else the number alone. With none, inferred from `last_flipped`: an
// objective's owner now is the team that took it last, one taken twice counts once, and the bar says who holds
// those objectives now. The week's first minute is the reset, and so is each map's opening stamp (openingStamp).
const HL_FLIPS_MS = 30 * HL_MIN;
// hlNewest: the newest take of the week in the region, whatever its age, for a Busiest map with none in 30 min.
let hlNewest = null;
function hlFlips() {
  const t = steadyNow();
  const out = [];
  hlNewest = null;
  for (const m of hlLive()) {
    const week = Date.parse(m.start_time) || 0;
    const kept = latestTakenFor(m);
    const taken = kept && kept.taken;
    for (const map of m.maps) {
      const by = { red: 0, blue: 0, green: 0 };
      let n = 0;
      let last = null;
      const opening = openingStamp(map);
      for (const o of map.objectives || []) {
        const at = Date.parse(o && o.last_flipped);
        if (!Number.isFinite(at) || o.type === 'Ruins' || o.type === 'Spawn' || at > t || at <= week + HL_MIN || at === opening) continue;
        const c = String(o.owner || '').toLowerCase();
        if (!(c in by)) continue;
        if (!hlNewest || at > hlNewest.at) hlNewest = { m, type: map.type, at, objective: o.type, color: c };
        if (t - at > HL_FLIPS_MS) continue;
        by[c] += 1;
        n += 1;
        if (!last || at > last.at) last = { at, type: o.type, color: c };
      }
      // `split`: the bar and the teams' lines, `took` when they are the server's; `at`, when the server counted.
      let split = !!last;
      let took = false;
      if (taken) {
        const id = String(map.id);
        n = Object.hasOwn(taken.maps, id) ? taken.maps[id] : 0;
        const teams = Object.hasOwn(taken.by, id) ? taken.by[id] : null;
        took = !!teams && COLORS.reduce((sum, c) => sum + teams[c], 0) === n;
        split = took;
        if (took) Object.assign(by, teams);
      }
      if (n) out.push({ m, type: map.type, n, by, split, took, at: kept ? kept.at : 0, last: last || { at: 0, type: 'Camp', color: null } });
    }
  }
  return out.sort((a, b) => b.n - a.n);
}

// ---- the Closest match ----
// The victory points of a skirmish [1st, 2nd, 3rd] by region (the id's first digit: 1 NA, 2 EU) and the UTC
// hour it starts, 00 to 22 (https://wiki.guildwars2.com/wiki/World_versus_World, "Skirmishes"). Teams tied take
// the points of the highest place among them. Checked against the week's finished skirmishes before anything is
// added (hlVpHolds): a table the game has changed shows the leader only.
const SKIRMISH_VP_ROWS = { a: [15, 14, 12], b: [22, 18, 14], c: [31, 24, 17], d: [51, 37, 24], e: [43, 32, 21], f: [23, 18, 14], g: [19, 16, 13] };
const SKIRMISH_VP = Object.freeze({
  1: 'eecfgggffffc'.split('').map((k) => SKIRMISH_VP_ROWS[k]),
  2: 'aaaabbbccddc'.split('').map((k) => SKIRMISH_VP_ROWS[k]),
});
const HL_SKIRMISH_MS = 2 * 60 * HL_MIN;
// The points each colour takes from a skirmish whose scores are `sc`, or null with no table for the hour.
function hlSkirmishVp(m, sk, sc) {
  const table = SKIRMISH_VP[m.id.charAt(0)];
  const start = Date.parse(m.start_time);
  if (!table || !Number.isFinite(start) || !Number.isInteger(sk.id)) return null;
  const hour = (Math.round(start / 3600000) + 2 * (sk.id - 1)) % 24;
  if (hour % 2) return null;
  return Object.fromEntries(COLORS.map((c) => [c, table[hour / 2][COLORS.filter((o) => sc[o] > sc[c]).length]]));
}
// The table holds when it gives the week's victory points from its finished skirmishes, all of them there from
// the first (js/api.js puts the history back in front of each body).
function hlVpHolds(m) {
  const list = Array.isArray(m.skirmishes) ? m.skirmishes : [];
  if (!list.length || !list[0] || list[0].id !== 1) return false;
  const got = { red: 0, blue: 0, green: 0 };
  for (const sk of list.slice(0, -1)) {
    const vp = sk && sk.scores && hlSkirmishVp(m, sk, sk.scores);
    if (!vp) return false;
    for (const c of COLORS) got[c] += vp[c];
  }
  return COLORS.every((c) => got[c] === Number((m.victory_points || {})[c]));
}
// The skirmish under way: each colour's score, its minutes left by the game's clock, and, when the table holds,
// what each colour would take if it ended now. Null with no skirmish to read.
function hlSkirmishNow(m) {
  const list = Array.isArray(m.skirmishes) ? m.skirmishes : [];
  const sk = list[list.length - 1];
  if (!sk) return null;
  const sc = {};
  for (const c of COLORS) {
    const v = getSkirmishScore(m, c);
    if (v === null) return null;
    sc[c] = v;
  }
  const end = Date.parse(m.start_time) + HL_SKIRMISH_MS * sk.id;
  const left = Math.max(0, Math.ceil((end - (Date.now() - ownClockLead)) / HL_MIN));
  if (!Number.isFinite(left) || left > 120) return null;
  return { sc, left, vp: hlVpHolds(m) ? hlSkirmishVp(m, sk, sc) : null };
}
// The fewest VP apart between two neighbours (1st and 2nd, or 2nd and 3rd) over the running matches; a tie goes to
// the pair at the top, then to the match first in order. `place` is 1 or 2, the place the pair holds. { fresh }
// while every running match is on 0 VP, a kept week is over, or the region is in its reset window with nothing kept;
// else null.
function hlClosest() {
  let best = null;
  let any = false;
  for (const m of hlLive()) {
    any = true;
    const r = COLORS.map((c) => ({ color: c, name: hlTeamName(m, c), vp: Number((m.victory_points || {})[c]) || 0,
      score: Number((m.scores || {})[c]) || 0 })).sort((a, b) => b.vp - a.vp || b.score - a.score);
    if (!r[0].vp) continue;
    for (const place of [1, 2]) {
      const gap = r[place - 1].vp - r[place].vp;
      if (!best || gap < best.gap || (gap === best.gap && place < best.place)) best = { m, gap, place, a: r[place - 1], b: r[place] };
    }
  }
  if (!best) return any || hlKept().length || regionResetting(hlRegion(), steadyNow()) ? { fresh: true } : null;
  const s = hlSkirmishNow(best.m);
  if (s) {
    const { a, b } = best;
    best.sk = s;
    best.lead = s.sc[a.color] === s.sc[b.color] ? null : (s.sc[a.color] > s.sc[b.color] ? a : b);
    if (s.vp) best.next = (a.vp + s.vp[a.color]) - (b.vp + s.vp[b.color]);
  }
  return best;
}
const hlLeft = (n) => (n >= 60 ? `${Math.floor(n / 60)} h ${n % 60} min left` : (n > 0 ? `${n} min left` : 'ending now'));
// Who has the better chance: the one ahead in the week if this skirmish ended now (c.next), or, with no VP table
// to add it up, the one ahead in the week now (proj false: nothing may say "if it ended now"). `tied`: level if it
// ended now, or level in the week with no table; x is then only the first row, and nothing may name a winner.
function hlFav(c) {
  const proj = !!(c.sk && c.sk.vp);
  const x = proj && c.next < 0 ? c.b : c.a;
  return { x, by: proj ? Math.abs(c.next) : c.gap, proj, tied: proj ? c.next === 0 : c.gap === 0 };
}
const hlTierNo = (id) => String(id).split('-')[1] || '?';
const hlTierTag = (id) => `${hlRegionOf(id)} · T${hlTierNo(id)}`;
function hlClosestSaid(c) {
  const f = hlFav(c);
  const team = (x) => `${hlCap(x.color)}, ${x.name}, ${hlNum(x.vp)} VP`;
  let s = `Closest match, ${hlTierTag(c.m.id)}: ${team(c.a)}; ${team(c.b)}; ${hlNum(c.gap)} apart this week.`;
  if (f.proj) {
    s += ` If this skirmish ended now, ${c.a.name} would take ${c.sk.vp[c.a.color]} VP and ${c.b.name} ${c.sk.vp[c.b.color]},`;
    s += f.tied ? ' and the two would be tied.'
      : f.x === c.a ? ` and ${c.a.name} would stay ahead, by ${hlNum(f.by)}.`
      : ` and ${c.b.name} would pass ${c.a.name}, ahead by ${hlNum(f.by)}.`;
  } else s += f.tied ? ' The two are tied this week.' : ` ${c.a.name} ${c.place === 1 ? 'leads the week' : 'is ahead this week'}.`;
  if (c.sk) s += c.sk.left > 0 ? ` ${hlLeft(c.sk.left)} in this skirmish.` : ' This skirmish is ending now.';
  return `${s} Show them in the standings`;
}

// ---- the tiles ----
function hlDot(color) { return hlEl('span', `hl-dot hl-dot-${color}`); }
function hlTeamText(name, color) {
  const s = hlEl('span', 'hl-team');
  s.append(hlDot(color), hlEl('span', null, name));
  return s;
}
function hlImg(file, cls, size) {
  const img = hlEl('img', cls);
  img.src = `assets/icons/${file}.webp`;
  img.alt = '';
  img.width = size;
  img.height = size;
  return img;
}
// The live map's strike (.wvw-clash*, css/maps.css), its shine moved by transform (.wvw-clash-band).
function hlClash() {
  const wrap = hlEl('span', 'hl-clash');
  const box = hlEl('span', 'wvw-clash');
  const shine = hlEl('span', 'wvw-clash-shine');
  shine.appendChild(hlEl('span', 'wvw-clash-band'));
  box.append(hlImg('Event_Swords_back', 'wvw-clash-sword is-back', 14), hlImg('Event_Swords_up', 'wvw-clash-sword is-up', 14),
    hlEl('span', 'wvw-clash-flash'), shine);
  for (let i = 0; i < 5; i++) box.appendChild(hlEl('span', `wvw-clash-spark wvw-clash-spark-${i}`));
  wrap.appendChild(box);
  return wrap;
}
const hlChip = (id) => hlEl('span', 'hl-tier', `T${hlTierNo(id)}`);
// One tile: the icon and its name in the top row, the tier's chip in the far corner, then the body. `key` names the
// tile, so the focus finds it again after a repaint. A tile with t.go is a button.
function hlTile(t) {
  const el = hlEl(t.go ? 'button' : 'div', `hl-tile ${t.cls}`);
  el.dataset.hl = t.key;
  if (t.go) {
    el.type = 'button';
    el.setAttribute('aria-label', t.aria);
    // Kept from the document: the press that opens the map would otherwise reach the map's outside-click close.
    el.addEventListener('click', (e) => { e.stopPropagation(); t.go(); });
  }
  const top = hlEl('span', 'hl-top');
  const label = hlEl('span', 'hl-label');
  if (t.icon) label.appendChild(t.icon);
  label.appendChild(hlEl('span', null, t.label));
  top.append(label, t.chip || hlEl('span'));
  el.appendChild(top);
  for (const n of t.body) el.appendChild(n);
  return el;
}
function hlBig(num, unit) {
  const big = hlEl('span', 'hl-big');
  big.append(hlEl('span', 'hl-num', num), hlEl('span', 'hl-unit', unit));
  return big;
}
const HL_MAP_LONG = { Center: 'Eternal Battlegrounds', RedHome: 'Red Borderlands', BlueHome: 'Blue Borderlands', GreenHome: 'Green Borderlands' };
const hlMapName = (type) => HL_MAP_LONG[type] || type;

// The live map opened on one of its tabs by pressing the match's own "Maps" button, so the map sits where it
// always does; the tab waits in hlMapWant until js/maps.js hands over its goTo (highlightsMapOpened).
let hlMapWant = null;
function hlOpenMap(matchId, type) {
  hlMapWant = { matchId, type };
  for (const btn of document.querySelectorAll('.tier-map-btn')) {
    const it = tierMapButtons.get(btn);
    if (it && it.match && it.match.id === matchId) { btn.click(); return; }
  }
  hlMapWant = null;
}
function highlightsMapOpened(matchId, goTo) {
  const want = hlMapWant;
  hlMapWant = null;
  if (want && want.matchId === matchId) goTo(want.type, null, false);
}

// The orange shine across the number, on the compositor: a soft band (.hl-shine) slides over it carrying a bright
// copy that slides back as far (.hl-shine-in), so the copy stays on the digits while the band crosses them.
function hlShine(big) {
  const num = big.querySelector('.hl-num');
  const win = hlEl('span', 'hl-shine');
  win.setAttribute('aria-hidden', 'true');
  win.appendChild(hlEl('span', 'hl-shine-in', num.textContent));
  num.appendChild(win);
  return big;
}
function hlFightTile(f) {
  const teams = hlEl('span', 'hl-teams');
  for (const c of COLORS) teams.appendChild(hlTeamText(hlTeamName(f.m, c), c));
  const where = hlMapName(f.type);
  const when = hlFightWhen(f);
  const big = hlBig(hlNum(f.n), 'kills / 10 min');
  return hlTile({ key: 'hot', cls: `hl-hot${when.still ? ' hl-calm' : ''}`, icon: hlClash(), label: 'Hottest fight', chip: hlChip(f.m.id),
    body: [when.still ? big : hlShine(big), hlEl('span', 'hl-map', `${where} · ${when.text}`), teams],
    go: () => hlOpenMap(f.m.id, f.type),
    aria: `Hottest fight, ${hlTierTag(f.m.id)}: ${hlNum(f.n)} kills per 10 minutes on ${where}, ${when.text}. Open the live map on it` });
}
// No kill rate: the site's spinner only until the first read of the kill history lands (null); after it, the map
// corner's reason, shortened. No running match to read (`view` undefined) is the turn of the week, before its body.
function hlWaitText(view) {
  const wait = view && view.counting;
  if (!killSheet) return null;
  if (!view || view.noWindow === 'reset') return 'Counting starts about 10 min after the reset';
  if (wait && wait.ready > steadyNow()) return `Counting since ${hlHhmm(wait.since)} · ready about ${hlHhmm(wait.ready)}`;
  return 'Not enough kill data to count 10 minutes';
}
function hlFightWait(view) {
  const line = hlEl('span', 'hl-map hl-wait');
  const text = hlWaitText(view);
  if (text === null) line.append(hlEl('span', 'spinner'), 'Reading the kills…');
  else line.append(text);
  return hlTile({ key: 'hot', cls: 'hl-hot hl-calm', icon: hlClash(), label: 'Hottest fight', body: [line] });
}
// The marker of the last objective taken, the map's capture ring round it pinging on each blow of the swords.
function hlPulse(type, color, still) {
  const wrap = hlEl('span', 'hl-pulse');
  if (!still) wrap.append(hlEl('span', 'hl-pulse-ring'));
  wrap.append(hlImg(`Event_${type}${COLORS.includes(color) ? `_${color}` : ''}`, 'hl-ic', 16));
  return wrap;
}
// `at`: when the server counted what the tile shows; a count older than the map's corner allows says its hour, as an
// old body does, the older of the two.
const hlDataFrom = (m, at = 0) => {
  const old = hlOldAt(m);
  const count = at && steadyNow() - at > HUD_STALE_MS ? at : 0;
  const from = count && (!old || count < old) ? count : old;
  return from ? ` · data from ${hlHhmm(from)}` : '';
};
// Who took what was taken, or who holds it now, as a bar and three counts in the teams' colours.
function hlBusyTile(flip) {
  const where = hlMapName(flip.type);
  const from = hlDataFrom(flip.m, flip.at);
  if (!flip.split) {
    return hlTile({ key: 'busy', cls: 'hl-busy', icon: hlPulse(flip.last.type, flip.last.color, !!from), label: 'Busiest map', chip: hlChip(flip.m.id),
      body: [hlBig(String(flip.n), flip.n === 1 ? 'objective taken' : 'objectives taken'), hlEl('span', 'hl-map', `${where} · last 30 min${from}`)],
      go: () => hlOpenMap(flip.m.id, flip.type),
      aria: `Busiest map, ${hlTierTag(flip.m.id)}: ${flip.n} ${flip.n === 1 ? 'objective' : 'objectives'} taken in the last 30 minutes on ${where}. Open the live map on it` });
  }
  const order = COLORS.slice().sort((a, b) => flip.by[b] - flip.by[a]);
  const bar = hlEl('span', 'hl-split');
  const teams = hlEl('span', 'hl-takers');
  for (const c of order) {
    if (flip.by[c]) {
      const seg = hlEl('span', `hl-seg hl-dot-${c}`);
      seg.style.flexGrow = String(flip.by[c]);
      bar.appendChild(seg);
    }
    const row = hlEl('span', `hl-taker side-${c}`);
    row.append(hlTeamText(hlTeamName(flip.m, c), c), hlEl('b', 'hl-taker-n', String(flip.by[c])));
    teams.appendChild(row);
  }
  const said = order.map((c) => `${hlTeamName(flip.m, c)} ${flip.by[c]}`).join(', ');
  return hlTile({ key: 'busy', cls: 'hl-busy', icon: hlPulse(flip.last.type, flip.last.color, !!from), label: 'Busiest map', chip: hlChip(flip.m.id),
    body: [hlBig(String(flip.n), flip.n === 1 ? 'objective taken' : 'objectives taken'), hlEl('span', 'hl-map', `${where} · last 30 min${from}`), bar, teams],
    go: () => hlOpenMap(flip.m.id, flip.type),
    aria: `Busiest map, ${hlTierTag(flip.m.id)}: ${flip.n} ${flip.n === 1 ? 'objective' : 'objectives'} taken in the last 30 minutes on ${where}, ${flip.took ? 'taken by' : 'held now by'} ${said}. Open the live map on it` });
}

// The new week's line, in every tile that has no number yet.
const hlFirstNumbers = () => hlEl('span', 'hl-map', 'New week · first numbers soon');

// No take in 30 min: the map of the newest take of the week and when, the marker still; none this week, the new week's line.
function hlQuietBusyTile(last) {
  if (!last) {
    return hlTile({ key: 'busy', cls: 'hl-busy', icon: hlPulse('Camp', null, true), label: 'Busiest map', body: [hlFirstNumbers()] });
  }
  const where = hlMapName(last.type);
  const when = `Last capture ${hlHhmm(last.at)}`;
  return hlTile({ key: 'busy', cls: 'hl-busy', icon: hlPulse(last.objective, last.color, true), label: 'Busiest map', chip: hlChip(last.m.id),
    body: [hlEl('span', 'hl-map hl-last', when), hlEl('span', 'hl-map', `${where}${hlDataFrom(last.m)}`)],
    go: () => hlOpenMap(last.m.id, last.type),
    aria: `Busiest map, ${hlTierTag(last.m.id)}: no objective taken in the last 30 minutes; ${when} on ${where}. Open the live map on it` });
}

// Where the skirmish bar splits, as team A's share of the bar: the distance from the middle magnified, held off the
// ends so neither colour fills the bar; no points yet, the middle.
const HL_SPLIT_ZOOM = 10;
const HL_SPLIT_CAP = 0.45;
function hlSplitShare(scoreA, scoreB) {
  const total = scoreA + scoreB;
  if (!total) return 0.5;
  return 0.5 + Math.max(-HL_SPLIT_CAP, Math.min(HL_SPLIT_CAP, (scoreA / total - 0.5) * HL_SPLIT_ZOOM));
}
// The skirmish bar, the leader's part lit, the middle marked, each team's points if it ended now over its ends and
// its skirmish score under them.
function hlSkBar(c) {
  const wrap = hlEl('span', 'hl-gain-bar');
  if (c.sk.vp) {
    const top = hlEl('span', 'hl-gain-ends');
    for (const x of [c.a, c.b]) top.appendChild(hlEl('span', `hl-gain side-${x.color}`, `+${c.sk.vp[x.color]} VP`));
    wrap.appendChild(top);
  }
  const box = hlEl('span', 'hl-split-box');
  const bar = hlEl('span', 'hl-split');
  const shareA = hlSplitShare(c.sk.sc[c.a.color], c.sk.sc[c.b.color]);
  for (const [x, share] of [[c.a, shareA], [c.b, 1 - shareA]]) {
    const seg = hlEl('span', `hl-seg hl-dot-${x.color}${c.lead && c.lead !== x ? ' hl-seg-dim' : ''}`);
    seg.style.flexGrow = String(share);
    bar.appendChild(seg);
  }
  box.append(bar, hlEl('span', 'hl-mid'));
  wrap.appendChild(box);
  const under = hlEl('span', 'hl-under');
  for (const x of [c.a, c.b]) under.appendChild(hlEl('span', `hl-under-n side-${x.color}`, hlNum(c.sk.sc[x.color])));
  wrap.appendChild(under);
  return wrap;
}
// The two rows, each team's week VP; a name too long is cut with an ellipsis, said whole by the tile's label.
function hlWeekRows(c) {
  const rows = hlEl('span', 'hl-vprows');
  for (const x of [c.a, c.b]) {
    const row = hlEl('span', `hl-vprow side-${x.color}`);
    const name = hlEl('span', 'hl-team hl-cut');
    name.append(hlDot(x.color), hlEl('span', 'hl-cut-nm', x.name));
    const vp = hlEl('span', 'hl-vp', hlNum(x.vp));
    vp.appendChild(hlEl('span', 'stat-label', ' VP'));
    row.append(name, vp);
    rows.appendChild(row);
  }
  return rows;
}
// "● Name set to win · 57 min left"; the second passing the first, "set to pass"; level, "Tied if it ended now",
// or with no table "Tied this week". For the pair of 2nd and 3rd: "set to stay ahead", "ahead this week".
const hlFavWord = (c, f) => (!f.proj ? (c.place === 1 ? 'leads the week' : 'ahead this week')
  : f.x === c.b ? 'set to pass' : c.place === 1 ? 'set to win' : 'set to stay ahead');
function hlFavFoot(c) {
  const f = hlFav(c);
  const line = hlEl('span', 'hl-line hl-sk-line');
  const tail = `${c.sk ? ` · ${hlLeft(c.sk.left)}` : ''}${hlDataFrom(c.m)}`;
  if (f.tied) line.append(`${f.proj ? 'Tied if it ended now' : 'Tied this week'}${tail}`);
  else line.append(hlTeamText(f.x.name, f.x.color), ` ${hlFavWord(c, f)}${tail}`);
  return line;
}
// The scales, drawn like the other tiles' game icons: the beam turns on its pin and each pan hangs from an end
// (css/highlights.css, .hl-sc-*). Each moving part is an <svg> of its own over the whole box: a transform inside one
// SVG lays the page out again on every frame it moves, one on the <svg> box runs on the compositor.
// `lean`: -1 toward the first team, 1 the second, 0 level.
const HL_SCALES = [['M8 21.2 h8 v-1.8 h-8 Z'], ['M11.1 5 h1.8 v14.6 h-1.8 Z'],
  ['M3 6.8 h18 v1.6 h-18 Z', 'f', 'b'], ['M12 3 a1.9 1.9 0 1 0 0.01 0 Z', 'f', 'b'],
  ['M4.6 8.2 L2 13.4 M4.6 8.2 L7.2 13.4', 's', 'l'], ['M1.2 13.4 h6.8 a3.4 2.6 0 0 1 -6.8 0 Z', 'f', 'l'],
  ['M19.4 8.2 L16.8 13.4 M19.4 8.2 L22 13.4', 's', 'r'], ['M16 13.4 h6.8 a3.4 2.6 0 0 1 -6.8 0 Z', 'f', 'r']];
function hlScales(lean) {
  const ns = 'http://www.w3.org/2000/svg';
  const box = hlEl('span', `hl-ci hl-sc${lean > 0 ? ' hl-sc-right' : lean === 0 ? ' hl-sc-even' : ''}`);
  box.setAttribute('aria-hidden', 'true');
  const parts = {};
  for (const [d, k = 'f', g = 'fixed'] of HL_SCALES) {
    if (!parts[g]) {
      parts[g] = document.createElementNS(ns, 'svg');
      parts[g].setAttribute('viewBox', '0 0 24 24');
      parts[g].setAttribute('class', `hl-sc-${g}`);
      box.appendChild(parts[g]);
    }
    const p = document.createElementNS(ns, 'path');
    p.setAttribute('d', d);
    p.setAttribute('class', `hl-ci-${k}`);
    parts[g].appendChild(p);
  }
  return box;
}
function hlClosestTile(c) {
  if (c.fresh) {
    return hlTile({ key: 'close', cls: 'hl-close', icon: hlScales(0), label: 'Closest match', body: [hlFirstNumbers()] });
  }
  const f = hlFav(c);
  const body = [hlBig(hlNum(c.gap), 'VP apart')];
  if (c.sk) body.push(hlSkBar(c));
  body.push(hlWeekRows(c), hlFavFoot(c));
  return hlTile({ key: 'close', cls: 'hl-close', icon: hlScales(f.tied ? 0 : f.x === c.b ? 1 : -1), label: 'Closest match', chip: hlChip(c.m.id),
    body, go: () => goToTier(getTeamName(matchTeamId(c.m, c.a.color)), undefined, c.m.id,
      [c.a, c.b].map((x) => [getTeamName(matchTeamId(c.m, x.color)), x.color])), aria: hlClosestSaid(c) });
}

// ---- the Leaders ----
// One metric at a time for 5 s in a box above the tiles, the leader of the week in the region on show, with a
// pause button first in the box and in the Tab order. The pointer over the box, the keyboard focus in it, a touch
// on it and the pause hold the turning; reduced motion starts it held, and the Play button turns it.
const HL_TURN_MS = 5000;
// The K/D leader needs a death: a team with none has no ratio.
const HL_KD_MIN_DEATHS = 1;
const HL_BOLT = ['M13 2 L4 14 h6 l-1 8 l9 -12 h-6 Z'];
// What the teams of `m` took this week, from the copy's count for its week (latestTakenFor, js/api.js); null with none.
const hlTaken = (m) => { const kept = latestTakenFor(m); return kept && kept.taken; };
function hlSvg(paths, cls) {
  const ns = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(ns, 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('aria-hidden', 'true');
  svg.setAttribute('class', cls);
  for (const d of paths) {
    const p = document.createElementNS(ns, 'path');
    p.setAttribute('d', d);
    svg.appendChild(p);
  }
  return svg;
}
// The metrics with a value: the best team of each over the running matches of the region, none for a metric every
// team is still at 0 on (the week's first minutes). Capture points come only from the copy's count, and a tier
// without one weighs 0 until its own arrives; with no count anywhere, its slide says the week is new while no
// objective has been taken.
function hlLeaders() {
  const rows = [];
  for (const m of hlLive()) {
    const taken = hlTaken(m);
    for (const c of COLORS) {
      rows.push({ m, color: c, name: hlTeamName(m, c), obj: taken ? taken.points[c] : 0, kills: Number((m.kills || {})[c]) || 0,
        deaths: Number((m.deaths || {})[c]) || 0, vp: Number((m.victory_points || {})[c]) || 0 });
    }
  }
  // The best team of a metric; none when two share the first place: a tie names no leader, and the metric stays out
  // of the turning until it breaks. `then` breaks it (the VP): a value for each team tied, none to give up.
  const top = (f, ok = () => true, then = null) => {
    let best = null;
    let tied = [];
    for (const r of rows.filter(ok)) {
      if (!best || f(r) > f(best)) { best = r; tied = [r]; } else if (f(r) === f(best)) tied.push(r);
    }
    if (tied.length < 2) return best;
    const next = then ? tied.map(then) : [null];
    if (next.includes(null)) return null;
    const at = Math.max(...next);
    const first = tied.filter((r, k) => next[k] === at);
    if (first.length > 1) return null;
    const rest = Math.max(...next.filter((n) => n !== at));
    return { ...first[0], ahead: at - rest };   // a copy: the row is every metric's
  };
  // What a team's VP would be if the skirmish under way ended now (the Closest match's own count), none without a
  // table that holds.
  const nowVp = (r) => {
    const sk = hlSkirmishNow(r.m);
    return sk && sk.vp ? r.vp + sk.vp[r.color] : null;
  };
  const list = [
    { label: 'Most kills', short: 'Kills', icon: () => hlImg('Event_Swords', 'hl-mk hl-mk-img', 16), r: top((r) => r.kills), val: (r) => r.kills, big: (r) => hlNum(r.kills), unit: 'kills', period: 'this week' },
    { label: 'Most VP', short: 'VP', icon: () => hlEl('span', 'hl-mk hl-mk-vp', 'VP'), r: top((r) => r.vp, undefined, nowVp), val: (r) => r.vp, big: (r) => hlNum(r.vp), unit: 'VP', period: 'this week' },
    { label: 'Capture points', short: 'Captures', icon: () => hlImg('Event_Keep', 'hl-mk hl-mk-img', 16), r: top((r) => r.obj), val: (r) => r.obj, big: (r) => hlNum(r.obj),
      unit: 'points from captures, scaled by tier', period: 'this week' },
    { label: 'Most active', short: 'Active', icon: () => hlSvg(HL_BOLT, 'hl-mk hl-mk-svg'), r: top((r) => r.kills + r.deaths), val: (r) => r.kills + r.deaths, big: (r) => hlNum(r.kills + r.deaths), unit: 'kills + deaths', period: 'this week' },
    { label: 'Best K/D', short: 'K/D', kd: true, r: top((r) => r.kills / r.deaths, (r) => r.deaths >= HL_KD_MIN_DEATHS),
      val: (r) => r.kills / r.deaths, big: (r) => (r.kills / r.deaths).toFixed(2), unit: 'kills per death', period: 'this week' },
  ];
  const shown = list.filter((x) => x.r && x.val(x.r) > 0);
  // No capture points yet and none taken this week by what the page can see: the slide says so, in the place of its number.
  if (shown.length && !shown.some((x) => x.short === 'Captures') && !hlLive().some(hlTaken)) {
    hlFlips();
    if (!hlNewest) shown.splice(Math.min(2, shown.length), 0, { ...list[2], r: { color: 'new' }, wait: true });
  }
  return shown;
}
// A VP tie broken by the skirmish under way says so.
const hlTied = (x) => (x.r.ahead ? ` Tied on VP · ${x.r.ahead} VP ahead this skirmish.` : '');
const hlLeadersSaid = (list) => list.map((x) => (x.wait ? `${x.label}, ${x.period}: ${HL_NEW_WEEK}.`
  : `${x.label}, ${x.period}: ${x.r.name}, ${x.big(x.r)} ${x.unit}, ${hlTierTag(x.r.m.id)}.${hlTied(x)}`)).join(' ');
const HL_NEW_WEEK = 'New week · counted from the first objective taken';

// The turning. hlRot outlives the box: a repaint builds a new one that carries on from the same metric and the same
// instant of its 5 s. `paused`: null follows the reduced-motion setting, true or false is what the button said.
const hlRot = { idx: 0, key: '', ms: 0, last: 0, asked: false, hover: false, focus: false, paused: null, shown: false, list: [] };
const hlReducedMq = matchMedia('(prefers-reduced-motion: reduce)');
const hlReduced = () => hlReducedMq.matches;
const hlStopped = () => (hlRot.paused === null ? hlReduced() : hlRot.paused);
const hlHeld = () => hlStopped() || hlRot.hover || hlRot.focus || document.visibilityState === 'hidden' || hlRot.list.length < 2;
const hlRotBox = () => document.querySelector('.hl-rot');

// On the embers' frames (emberField.nextFrame, js/boot.js), which keeps it off the page's own frame loop; what holds
// it is hlHeld (hidden tab, reduced motion, pause, pointer, focus), and with the embers still the frames come from
// requestAnimationFrame. A frame back after a hidden tab or a slow one moves the fill one frame's worth,
// not the time away.
function hlTurnAsk() {
  if (hlRot.asked) return;
  hlRot.asked = true;
  hlRot.last = 0;
  emberField.nextFrame(hlTurnTick);
}
function hlTurnTick(now) {
  hlRot.asked = false;
  const box = hlRotBox();
  if (!box || hlHeld()) return;
  if (hlRot.last) hlRot.ms += Math.min(100, Math.max(0, now - hlRot.last));
  if (hlRot.ms >= HL_TURN_MS) {
    hlRotShow((hlRot.idx + 1) % hlRot.list.length);
    return;
  }
  hlFillPaint(box);
  hlTurnAsk();
  hlRot.last = now;
}
function hlFillPaint(box) {
  const fill = box.querySelector('.hl-step[aria-pressed="true"] .hl-step-fill');
  if (fill) fill.style.transform = `scaleX(${Math.min(1, hlRot.ms / HL_TURN_MS)})`;
}
// The box as the state says: the shown slide, the segments, the pause button and the position the screen reader reads.
function hlRotSync(box = hlRotBox()) {
  if (!box) return;
  const { idx, list } = hlRot;
  box.querySelectorAll('.hl-slide').forEach((s, k) => s.classList.toggle('is-on', k === idx));
  box.querySelectorAll('.hl-step').forEach((b, k) => {
    b.setAttribute('aria-pressed', k === idx ? 'true' : 'false');
    b.classList.toggle('is-done', k < idx);
    b.querySelector('.hl-step-fill').style.transform = '';
  });
  hlFillPaint(box);
  box.querySelector('.hl-rot-pos').textContent = `${list[idx].label}, ${idx + 1} of ${list.length}`;
  const pause = box.querySelector('.hl-rot-pause');
  if (pause) {
    const stopped = hlStopped();
    if (pause.dataset.stopped !== String(stopped)) {
      pause.dataset.stopped = String(stopped);
      pause.setAttribute('aria-label', stopped ? 'Play the leaders' : 'Pause the leaders');
      pause.replaceChildren(hlSvg(stopped ? ['M8 6l10 6-10 6Z'] : ['M8 6v12', 'M16 6v12'], 'hl-rot-svg'));
    }
  }
  hlRotHold(box);
}
function hlRotHold(box = hlRotBox()) {
  const held = hlHeld();
  if (box) box.classList.toggle('is-held', held);
  if (!held && box) hlTurnAsk();
}
// A turn: the next metric, its number counting up and the box's top rule lit in the leader's colour, once and with
// reduced motion too (the site's run-once effects play).
function hlRotShow(i) {
  const box = hlRotBox();
  hlRot.idx = i;
  hlRot.key = hlRot.list[i].short;
  hlRot.ms = 0;
  hlRotSync(box);
  if (!box) return;
  const slide = box.querySelectorAll('.hl-slide')[i];
  for (const e of box.querySelectorAll('.hl-rot-edge')) e.remove();
  const edge = hlEl('span', `hl-rot-edge side-${hlRot.list[i].r.color}`);
  edge.addEventListener('animationend', () => edge.remove());
  box.appendChild(edge);
  for (const s of box.querySelectorAll('.hl-slide.is-in')) s.classList.remove('is-in');
  slide.classList.add('is-in');
  hlCountUp(slide.querySelector('.hl-mt-num .hl-num'), hlRot.list[i]);
}
// The number from 85% of the value to it in 600 ms, easing out; K/D in its two decimals.
let hlCounting = 0;
function hlCountUp(el, x) {
  const id = ++hlCounting;
  if (!el) return;
  const end = x.val(x.r);
  const say = (v) => (x.kd ? v.toFixed(2) : hlNum(v));
  const t0 = performance.now();
  const step = (now) => {
    if (id !== hlCounting || !el.isConnected) return;
    const p = Math.min(1, (now - t0) / 600);
    el.textContent = p < 1 ? say(end * (0.85 + 0.15 * (1 - (1 - p) ** 3))) : x.big(x.r);
    if (p < 1) emberField.nextFrame(step);
  };
  el.textContent = say(end * 0.85);
  emberField.nextFrame(step);
}
hlReducedMq.addEventListener('change', () => hlRotSync());
document.addEventListener('visibilitychange', () => hlRotHold());

// K/D as the card writes it: "K/D" before the number, green above 1 and red below.
function hlKdBig(x, cls) {
  const big = hlEl('span', `hl-big hl-kd ${cls}`);
  const n = hlEl('span', 'hl-num', x.big(x.r));
  if (x.r.kills !== x.r.deaths) n.classList.add(x.r.kills > x.r.deaths ? 'kd-good' : 'kd-bad');
  big.append(hlEl('span', 'stat-label', 'K/D'), n);
  return big;
}
// "Metric as title": the metric heads the slide with where it sits in the turn; team and number centred under it.
// The metric's own mark big and faint at the right edge, and a soft glow in the leader's colour: each the slide's own.
function hlLeaderSlide(x, k, n) {
  const s = hlEl('div', `hl-slide hl-mt side-${x.r.color}`);
  const deco = hlEl('span', 'hl-deco-ic');
  if (x.kd) deco.appendChild(hlEl('span', 'hl-mk hl-mk-vp', 'K/D'));
  else deco.appendChild(x.icon());
  s.append(hlEl('span', 'hl-deco-glow'), deco);
  const head = hlEl('span', 'hl-mt-head');
  const title = hlEl('span', 'hl-mt-title');
  if (x.icon) title.appendChild(x.icon());
  title.appendChild(hlEl('span', null, x.label));
  head.append(title, hlEl('span', 'hl-mt-note', `Leaders · ${k + 1}/${n} · this week`));
  if (x.wait) {
    s.append(head, hlEl('span', 'hl-map hl-mt-wait', HL_NEW_WEEK));
    return s;
  }
  const team = hlEl('span', `hl-mt-team side-${x.r.color}`);
  const name = hlTeamText(x.r.name, x.r.color);
  name.classList.add('hl-lead-name');
  team.append(name, hlChip(x.r.m.id));
  const num = x.kd ? hlKdBig(x, 'hl-mt-num') : hlBig(x.big(x.r), x.unit);
  num.classList.add('hl-mt-num');
  s.append(head, team, num);
  if (x.r.ahead) s.appendChild(hlEl('span', 'hl-mt-note', hlTied(x).trim().slice(0, -1)));
  return s;
}
// Every metric still at 0 (the week's first minutes): the box stays, so that the first number does not push the tiles.
function hlLeadersQuiet() {
  hlRot.list = [];
  hlRot.shown = false;
  const box = hlEl('section', 'hl-tile hl-rot-quiet');
  box.setAttribute('aria-label', 'Leaders this week');
  box.append(hlEl('span', 'hl-mt-title', 'Leaders'), hlFirstNumbers());
  return box;
}
function hlLeadersBox(list) {
  if (!list.length) return hlLeadersQuiet();
  hlRot.list = list;
  const at = list.findIndex((x) => x.short === hlRot.key);
  if (at < 0) hlRot.ms = 0;
  hlRot.idx = Math.max(0, at);
  hlRot.key = list[hlRot.idx].short;
  const box = hlEl('section', 'hl-tile hl-rot');
  box.setAttribute('aria-roledescription', 'carousel');
  box.setAttribute('aria-label', 'Leaders this week');
  if (list.length > 1) {
    const pause = hlEl('button', 'hl-rot-pause');
    pause.type = 'button';
    pause.dataset.hl = 'rot-pause';
    pause.addEventListener('click', () => { hlRot.paused = !hlStopped(); hlRotSync(); });
    box.appendChild(pause);
  }
  // Said whole, and its position, outside the slides that the reader skips.
  box.append(hlEl('span', 'sr-only', hlLeadersSaid(list)), hlEl('span', 'sr-only hl-rot-pos'));
  const slides = hlEl('div', 'hl-slides');
  slides.setAttribute('aria-hidden', 'true');
  list.forEach((x, k) => slides.appendChild(hlLeaderSlide(x, k, list.length)));
  box.appendChild(slides);
  if (list.length > 1) {
    const steps = hlEl('div', 'hl-steps');
    list.forEach((x, k) => {
      const b = hlEl('button', 'hl-step');
      b.type = 'button';
      b.dataset.hl = `rot-${x.short}`;
      b.setAttribute('aria-label', x.label);
      b.append(hlEl('span', 'hl-step-fill'), hlEl('span', 'hl-step-name', x.short));
      // A press goes to the metric and holds it there; the Play button turns again.
      b.addEventListener('click', () => { hlRot.paused = true; hlRotShow(k); });
      steps.appendChild(b);
    });
    box.appendChild(steps);
  }
  box.addEventListener('pointerenter', (e) => { if (e.pointerType === 'mouse') { hlRot.hover = true; hlRotHold(); } });
  box.addEventListener('pointerleave', () => { hlRot.hover = false; hlRotHold(); });
  // A touch has no hover to end: it holds the turning as the button does.
  box.addEventListener('pointerdown', (e) => {
    if (e.pointerType === 'mouse' || e.target.closest('button') || hlStopped()) return;
    hlRot.paused = true;
    hlRotSync();
  });
  // Only the keyboard's focus holds: a press with the mouse leaves the focus on its button.
  box.addEventListener('focusin', (e) => { hlRot.focus = e.target.matches(':focus-visible'); hlRotHold(); });
  box.addEventListener('focusout', () => { hlRot.focus = false; hlRotHold(); });
  return box;
}
// Once the box is in the page: its state laid on it (kept out of what decides a repaint), and on the first sight of
// it the faint mark's entrance.
function hlRotArrive() {
  const box = hlRotBox();
  if (!box) return;
  hlRotSync(box);
  if (hlRot.shown) return;
  hlRot.shown = true;
  box.querySelectorAll('.hl-slide')[hlRot.idx].classList.add('is-in');
}

function hlRegionSwitch(region) {
  const group = hlEl('div', 'hl-reg');
  group.setAttribute('role', 'group');
  group.setAttribute('aria-label', 'Highlights region');
  for (const r of ['NA', 'EU']) {
    const b = hlEl('button', 'hl-reg-btn');
    b.type = 'button';
    b.dataset.hl = `reg-${r}`;
    b.setAttribute('aria-pressed', r === region ? 'true' : 'false');
    b.appendChild(hlEl('span', `wvw-subtab${r === region ? ' is-active' : ''}`, r));
    b.addEventListener('click', (e) => {
      e.stopPropagation();
      if (hlRegion() === r) return;
      hlPick = r;
      paintHighlights();
    });
    group.appendChild(b);
  }
  return group;
}
// The panel for the region on show. The fight and the busiest map side by side, the fight's own map included, the
// Closest match under them. With no match of the region kept it still draws its head and switch: in the reset window
// the tiles wait for the new week; outside it, once the standings have answered for the region, one line says the
// game lists nothing of it; with the region's standings never answered, null.
function hlPanel() {
  const region = hlRegion();
  const kept = hlKept().length > 0;
  const code = region === 'NA' ? '1' : '2';
  const gone = !kept && !regionResetting(region, steadyNow());
  if (gone && !standingsRegions.has(code)) return null;
  const panel = hlEl('section', 'hl-panel frame-a');
  panel.setAttribute('aria-label', `Highlights, ${region}`);
  const head = hlEl('div', 'hl-head');
  head.append(hlEl('span', null, `Highlights · ${region}`), hlRegionSwitch(region));
  if (gone) {
    panel.append(head, hlEl('p', 'hl-map hl-wait', 'Waiting on the game'));
    return panel;
  }
  const grid = hlEl('div', 'hl-grid');
  const f = hlHot();
  const flip = hlFlips()[0];
  const c = hlClosest();
  grid.append(f && !f.wait ? hlFightTile(f) : hlFightWait(f && f.wait));
  grid.append(flip ? hlBusyTile(flip) : hlQuietBusyTile(hlNewest));
  if (c) grid.append(hlClosestTile(c));
  const leaders = hlLeadersBox(hlLeaders());
  panel.append(head, leaders, grid);
  return panel;
}

// Painted only when something it says has changed, so the animations run on and nothing redraws for nothing; the
// focus goes back to the control it was on (data-hl).
let hlBox = null;
let hlSaid = '';
const hlText = (n) => (n ? n.textContent + [...n.querySelectorAll('[aria-label],[aria-pressed]')]
  .map((e) => `|${e.getAttribute('aria-label')}|${e.getAttribute('aria-pressed')}|${e.className.baseVal ?? e.className}`).join('') : '');
function paintHighlights() {
  if (!hlBox) return;
  // A panel that changes height moves the board under it: never while its cards slide (js/panels.js).
  const sliding = [...slideLive.values()].flatMap((l) => l.anims);
  if (sliding.length) {
    Promise.allSettled(sliding.map((a) => a.finished)).then(paintHighlights);
    return;
  }
  const panel = hlPanel();
  const said = hlText(panel);
  if (said === hlSaid) return;
  hlSaid = said;
  const was = hlBox.contains(document.activeElement) ? document.activeElement.dataset.hl : null;
  // The focusout of a control that is replaced may never come, and its hold would stay: the focus is let go here, and
  // held again when it comes back to the new control.
  if (was) hlRot.focus = false;
  hlBox.replaceChildren(...(panel ? [panel] : []));
  hlRotArrive();
  const again = was && hlBox.querySelector(`[data-hl="${was}"]`);
  if (again) again.focus({ preventScroll: true });
}
// Its sheet first, so the panel never shows unstyled; then painted, and painted again with the columns' swap,
// which drops the region picked here.
function startHighlights() {
  paintSkirmishGains(); // the tier's rows were drawn before this table was here (js/panels.js)
  const link = document.createElement('link');
  link.rel = 'stylesheet';
  link.href = HL_SHEET;
  link.onload = () => {
    hlBox = document.createElement('div');
    hlBox.className = 'hl-box';
    document.querySelector('.search-panel').before(hlBox);
    new MutationObserver(() => { hlPick = null; paintHighlights(); })
      .observe(document.documentElement, { attributes: true, attributeFilter: ['data-rail-first'] });
    paintHighlights();
  };
  document.head.appendChild(link);
}
