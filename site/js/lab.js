'use strict';
// LAB (never merged). Who fights whom on each map, the skirmish's K/D and the zerg sign.

const LAB_KEY = 'wvw-lab-v1';
const LAB_VERSION = 12;          // bump when the defaults change: older saved choices are dropped
// One entry per control, in order. check: a toggle; radio: one of a few; button: an
// action (a "Simulate…" so the owner sees what a rare event looks like); section: a title.
const LAB_ITEMS = [
  { type: 'section', label: 'Top of the map: the last 10 minutes' },
  { type: 'radio', key: 'top', label: 'Design', options: {
    none: '0 · As it is today',
    names: 'A · Corner, who fights',
    kills: 'B · Corner, with each team\u2019s kills',
    slots: 'C · Strip, three places',
    versus: 'D · Strip, "vs"',
    bar: 'E · Strip, a bar shared by kills' }, value: 'kills' },
  { type: 'section', label: 'Above the Board: this skirmish' },
  { type: 'radio', key: 'under', label: 'Design', options: {
    none: '0 · As it is today', cols: '2A · Three columns', cards: '2B · Three columns, a card each', old: '2 · Three columns, before' }, value: 'cards' },
  { type: 'section', label: 'Moment (real fights, NA, Dec 30)' },
  { type: 'radio', key: 'moment', label: 'Numbers', options: {
    one: 'Red BL: Blue kills a Red zerg', duel: 'Green BL: Red and Green, one zerg each', big: 'Green BL: the biggest of the night',
    three: 'Blue BL: three teams, one zerg', trio: 'EBG: three zergs', trioBl: 'Blue BL: three zergs', wide: 'EBG: three zergs, the biggest numbers', calm: 'A calm moment', start: 'Skirmish just started' }, value: 'one' },
  { type: 'radio', key: 'state', label: 'The data', options: {
    live: 'Arriving now', stopped: 'Stopped 22 min ago', quiet: 'A quiet map, no new kills for 12 min', gap: 'Back after a gap of 19 min' }, value: 'live' },
  { type: 'section', label: 'Zerg sign (one rule for every map)' },
  { type: 'radio', key: 'sign', label: 'How it says it', options: {
    mix: 'Z4 + Z7 · The duel inside the corner', mini: 'Z7 · Duel plate, small', plate: 'Z7 · Duel plate, as before', tags: 'Z8 · Commander tags', horde: 'Z9 · The horde, one fallen per 10 kills',
    ribbon: 'Z4 · The corner lights up', duel: 'Z5 · Blue ⚔ Red, no number', skull: 'Z6 · A skull in the color of the team that lost it',
    line: 'Z1 · Who killed whom', tag: 'Z2 · "Zerg" on the team that lost it', pill: 'Z3 · Only "Zerg fight"', off: 'No sign' }, value: 'mix' },
  { type: 'radio', key: 'limit', label: 'Kills of one team on another in 5 min', options: { 20: '20 or more', 25: '25 or more', 30: '30 or more', 40: '40 or more' }, value: '25' },
  { type: 'section', label: 'WvW reset times, at the end of the page' },
  { type: 'radio', key: 'reset', label: 'How it shows', options: {
    now: '0 · Open, as it is today', foot: '1 · A link in the footer, opens on a tap', row: '2 · A closed bar, opens on a tap',
    slim: '3 · One quiet line in the footer' }, value: 'foot' },
  { type: 'section', label: 'The window of the K/D button' },
  { type: 'check', key: 'kdwin', label: 'With "This skirmish" beside the week', on: true },
];

// Called after any change: repaint whatever the prototypes draw.
function labRepaint() { if (labMap && labMap.pane.isConnected) labMap.refresh(); if (labKdAgain) labKdAgain(); labReset(); }

const labEl = (tag, cls, text) => {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text !== undefined) e.textContent = text;
  return e;
};

function labReadPrefs() {
  const p = { open: false };
  for (const it of LAB_ITEMS) if ('key' in it) p[it.key] = it.type === 'check' ? !!it.on : it.value;
  try {
    const v = JSON.parse(localStorage.getItem(LAB_KEY) || 'null');
    if (!v || v.v !== LAB_VERSION) return p;
    if (typeof v.open === 'boolean') p.open = v.open;
    for (const it of LAB_ITEMS) {
      if (it.type === 'check' && typeof v[it.key] === 'boolean') p[it.key] = v[it.key];
      if (it.type === 'radio' && Object.prototype.hasOwnProperty.call(it.options, v[it.key])) p[it.key] = v[it.key];
    }
  } catch { /* storage off or corrupt: the defaults */ }
  return p;
}
const labPrefs = labReadPrefs();
function labSave() {
  try { localStorage.setItem(LAB_KEY, JSON.stringify({ v: LAB_VERSION, ...labPrefs })); } catch { /* fine */ }
}
function labChanged() { labSave(); labPaintPanel(); labRepaint(); }

// ---- the numbers -----------------------------------------------------------
// Recorded from the game's API on the NA evening of Dec 30 2026, sides in red, blue, green. Per map: kills and deaths
// over ten minutes, kills and deaths since the skirmish began, then [killer, killed, kills] for the most one side
// surely killed of another inside one step of the game's count (about five minutes). The preview has no /api.
const LAB_SIDES = ['red', 'blue', 'green'];
const LAB_MOMENTS = {
  duel: {
    Center: [[71, 8, 37], [35, 7, 74], [231, 41, 138], [134, 82, 194], [[2, 0, 23, 31], [0, 2, 59, 66]]],
    RedHome: [[1, 3, 9], [3, 7, 4], [48, 3, 168], [161, 10, 53], []],
    BlueHome: [[0, 2, 2], [0, 2, 2], [0, 22, 89], [9, 82, 22], []],
    GreenHome: [[33, 5, 30], [27, 4, 38], [34, 7, 69], [59, 12, 42], [[0, 2, 26, 33], [2, 0, 26, 26]]],
  },
  one: {
    Center: [[32, 16, 9], [13, 36, 8], [582, 484, 1016], [528, 1068, 507], [[0, 1, 18, 27]]],
    RedHome: [[2, 54, 0], [54, 1, 1], [78, 122, 63], [160, 92, 36], [[1, 0, 27, 54]]],
    BlueHome: [[5, 1, 0], [0, 5, 1], [19, 74, 133], [34, 117, 83], []],
    GreenHome: [[0, 21, 40], [0, 40, 21], [27, 55, 138], [31, 135, 60], [[2, 1, 20, 40], [1, 2, 19, 21]]],
  },
  three: {
    Center: [[24, 3, 9], [10, 8, 18], [622, 65, 231], [209, 181, 535], []],
    RedHome: [[5, 6, 20], [22, 7, 5], [53, 16, 234], [192, 64, 63], [[2, 0, 17, 17]]],
    BlueHome: [[20, 78, 24], [69, 14, 39], [114, 275, 175], [195, 247, 128], [[1, 0, 28, 45], [1, 2, 20, 20]]],
    GreenHome: [[0, 28, 16], [11, 5, 29], [65, 60, 214], [175, 50, 123], [[1, 2, 15, 28]]],
  },
  big: {
    Center: [[29, 3, 22], [12, 36, 7], [189, 427, 322], [212, 374, 359], []],
    RedHome: [[8, 2, 1], [3, 4, 4], [92, 105, 7], [120, 67, 33], []],
    BlueHome: [[1, 3, 0], [3, 1, 0], [11, 30, 3], [23, 10, 13], []],
    GreenHome: [[6, 121, 54], [1, 59, 121], [63, 155, 89], [21, 119, 171], [[1, 2, 67, 120], [2, 1, 45, 54]]],
  },
  trio: {
    Center: [[67, 56, 47], [57, 110, 6], [67, 56, 47], [57, 110, 6], [[1, 0, 35, 50], [2, 1, 33, 41], [0, 1, 32, 62]]],
    RedHome: [[0, 56, 0], [58, 0, 0], [0, 56, 0], [58, 0, 0], [[1, 0, 36, 56]]],
    BlueHome: [[0, 0, 6], [0, 6, 0], [0, 0, 6], [0, 6, 0], []],
    GreenHome: [[1, 79, 7], [2, 5, 81], [1, 79, 7], [2, 5, 81], [[1, 2, 47, 79]]],
  },
  wide: {
    Center: [[105, 199, 444], [126, 440, 193], [105, 199, 444], [126, 440, 193], [[2, 1, 73, 89], [0, 2, 25, 25]]],
    RedHome: [[62, 41, 6], [48, 65, 3], [62, 41, 6], [48, 65, 3], []],
    BlueHome: [[1, 60, 88], [3, 87, 62], [1, 60, 88], [3, 87, 62], []],
    GreenHome: [[6, 15, 67], [10, 73, 8], [6, 15, 67], [10, 73, 8], []],
  },
  trioBl: {
    Center: [[67, 6, 21], [17, 22, 57], [514, 60, 211], [187, 165, 440], [[0, 2, 36, 52]]],
    RedHome: [[0, 0, 4], [4, 0, 0], [48, 7, 204], [167, 45, 57], []],
    BlueHome: [[22, 75, 10], [49, 31, 28], [74, 135, 136], [87, 202, 61], [[1, 0, 29, 47], [1, 2, 26, 26]]],
    GreenHome: [[3, 2, 28], [28, 2, 3], [61, 15, 164], [151, 23, 73], [[2, 0, 23, 26]]],
  },
  calm: {
    Center: [[23, 4, 7], [10, 18, 6], [198, 399, 212], [352, 163, 306], [[0, 1, 17]]],
    RedHome: [[5, 2, 1], [2, 5, 4], [15, 9, 8], [11, 16, 10], []],
    BlueHome: [[0, 5, 0], [1, 1, 4], [22, 15, 16], [11, 27, 20], []],
    GreenHome: [[0, 3, 22], [0, 22, 3], [4, 32, 33], [5, 37, 28], [[2, 1, 22]]],
  },
  start: {
    Center: [[24, 3, 9], [10, 8, 18], [4, 0, 2], [2, 1, 3]],
    RedHome: [[5, 6, 20], [22, 7, 5], [0, 0, 1], [1, 0, 0]],
    BlueHome: [[20, 78, 24], [69, 14, 39], [0, 0, 0], [0, 0, 0]],
    GreenHome: [[0, 28, 16], [11, 5, 29], [0, 2, 0], [0, 0, 2]],
  },
};
const LAB_FEW = 10;       // kills in ten minutes under which no fight is named
const LAB_CLEAR = 0.7;    // the share of the kills a pair needs to be called the fight
const labSum = (a) => a.reduce((x, y) => x + y, 0);

// The pair that surely made LAB_CLEAR of the kills, as two sides; 'three' when none did; null for a quiet map. Who
// killed whom is not published: kills and deaths leave one number free, and the pair is read at its lowest.
function labFight(kills, deaths) {
  const all = labSum(kills);
  if (all < LAB_FEW) return null;
  const f = all / Math.max(labSum(deaths), 1);
  const d = deaths.map((x) => x * f);
  let lo = Math.max(0, d[1] - kills[2], -(kills[1] - d[0] + kills[2] - d[1]));
  let hi = Math.min(kills[0], d[1], d[0] - kills[2] + d[1]);
  if (hi < lo) { const mid = (lo + hi) / 2; lo = mid; hi = mid; }
  // Red kills blue `a`; every other pair follows from it. A pair's two ways added is a line in `a`: its ends suffice.
  const pairs = (a) => [
    [[0, 1], a + (d[0] - kills[2] + d[1] - a)],
    [[0, 2], (kills[0] - a) + (kills[2] - d[1] + a)],
    [[1, 2], (kills[1] - d[0] + kills[2] - d[1] + a) + (d[1] - a)],
  ];
  const [one, two] = [pairs(lo), pairs(hi)];
  let best = null;
  one.forEach(([who, n], i) => {
    const share = Math.min(n, two[i][1]) / all;
    if (!best || share > best.share) best = { who, share };
  });
  if (best.share < LAB_CLEAR) return 'three';
  return best.who.slice().sort((a, b) => kills[b] - kills[a]);
}

// One map as the prototypes read it.
function labRead(type) {
  const [kills, deaths, skKills, skDeaths, hits = []] = LAB_MOMENTS[labPrefs.moment][type];
  // Kills landing at once after a gap light nothing.
  const zerg = labPrefs.sign === 'off' || labPrefs.state === 'gap' ? [] : hits.filter((h) => h[2] >= Number(labPrefs.limit));
  const big = kills.map((k, i) => labPrefs.sign === 'tag' && zerg.some((h) => h[1] === i));
  return { type, kills, deaths, skKills, skDeaths, all: labSum(kills), fight: labFight(kills, deaths), big, zerg };
}
const labKd = (r, i) => (r.skKills[i] && !r.skDeaths[i] ? r.skKills[i].toFixed(2) : formatKd(r.skKills[i], r.skDeaths[i]));
const LAB_COLOR_WORD = ['Red', 'Blue', 'Green'];
const labName = (i) => {
  const id = matchTeamId(labMap.match, LAB_SIDES[i]);
  return id ? getTeamName(id) : LAB_COLOR_WORD[i];
};
const labBigTag = () => {
  const t = labEl('span', 'lab-zerg', 'Zerg');
  t.title = 'One other team killed many of this team within 5 minutes';
  return t;
};
// The sides in the fight, in the fixed order: the pair, all three, or one with a zerg of its own.
const labIn = (r) => [0, 1, 2].filter((i) => r.zerg.some((h) => h[0] === i || h[1] === i) || r.fight === 'three' || (Array.isArray(r.fight) && r.fight.includes(i)));

// The sides in the order of the Board above: points per tick, then colour.
function labOrder() {
  const { by } = tallyMaps(labMap.match.maps, true);
  return [0, 1, 2].sort((a, b) => (by.get(LAB_SIDES[b]).ppt - by.get(LAB_SIDES[a]).ppt) || a - b);
}
const labWord = (i) => labEl('span', `lab-side own-${LAB_SIDES[i]}`, LAB_COLOR_WORD[i]);
const labCount = (r, i) => labEl('b', 'lab-count', String(r.kills[i]));

// ---- the top: only the last ten minutes -----------------------------------------
// A and B: lines under the corner's kills, one per side in the fight.
function labCornerLines(r, counts) {
  const box = labEl('span', `lab-lines${counts ? ' has-counts' : ''}`);
  for (const i of labIn(r)) {
    const line = labEl('span', 'lab-line');
    if (counts) line.append(labCount(r, i));
    line.append(labWord(i));
    if (r.big[i]) line.append(labBigTag());
    if (r.zerg.length && labPrefs.sign === 'ribbon' && !r.zerg.some((h) => h[0] === i || h[1] === i)) line.classList.add('is-apart');
    if (labPrefs.sign === 'skull') for (const h of r.zerg) if (h[0] === i) line.append(labSkull(h[1]));
    box.append(line);
  }
  return box;
}

// The zerg fight, on its own line over the map: who killed how many of whom, or the bare words.
// The site's own skull, in the colour of the side that died.
function labSkull(i) {
  const e = labEl('span', `lab-skull own-${LAB_SIDES[i]}`);
  e.innerHTML = GLYPH_SKULL;
  e.title = `Many ${LAB_COLOR_WORD[i]} died to them`;
  return e;
}
const labGlyph = (cls, svg) => { const e = labEl('span', cls); e.innerHTML = svg; return e; };
// Z7: the pair as one plate, its seam pushed toward the side with fewer kills. It takes the place of their lines.
// In it: every side of a lit pair, killer or killed, most kills first. A third side with no lit pair waits below.
function labPlate(r) {
  const sides = [0, 1, 2].filter((i) => r.zerg.some((h) => h[0] === i || h[1] === i)).sort((x, y) => r.kills[y] - r.kills[x]);
  const kind = labPrefs.sign === 'mini' ? ' is-mini' : labPrefs.sign === 'mix' ? ' is-mix' : '';
  const box = labEl('div', `lab-plate${kind}${sides.length === 3 ? ' is-three' : ''}${sides.map((i) => r.kills[i]).join('').length > 7 ? ' is-long' : ''}`);
  box.append(labEl('span', 'lab-plate-cap', 'Zerg fight'));
  const bar = labEl('span', 'lab-plate-bar');
  sides.forEach((i, at) => {
    const last = at === sides.length - 1;
    if (at) bar.append(labGlyph('lab-plate-mid', sides.length === 2 ? GLYPH_SWORD : ''));
    const h = labEl('span', `lab-plate-half ${at === 0 ? 'is-a' : last ? 'is-b' : 'is-m'} own-${LAB_SIDES[i]}`);
    h.style.flexGrow = String(Math.max(1, r.kills[i]));
    const parts = [labEl('b', '', String(r.kills[i])), labEl('span', '', LAB_COLOR_WORD[i])];
    h.append(...(last && sides.length === 2 ? parts.reverse() : parts));
    bar.append(h);
  });
  box.append(bar);
  const also = labIn(r).filter((i) => !sides.includes(i));
  for (const c of also) {
    const line = labEl('span', 'lab-plate-also');
    line.append(labCount(r, c), labWord(c));
    box.append(line);
  }
  return box;
}
// Z8: two commander's tags of our own drawing, tipped into each other.
const LAB_TAG = '<svg viewBox="0 0 24 22" aria-hidden="true"><path d="M1.5 2.5 12 6.5 22.5 2.5 12 20.5Z" fill="currentColor" stroke="#0a0d11" stroke-width="1.6" stroke-linejoin="round"/><path d="M7.4 7.6 12 9.4 16.6 7.6 12 15.6Z" fill="#0a0d11" opacity=".55"/></svg>';
function labTags(r) {
  const [a, b] = r.zerg[0];
  const box = labEl('div', 'lab-zfight lab-tags');
  const duo = labEl('span', 'lab-tags-duo');
  duo.append(labGlyph(`lab-tag is-a own-${LAB_SIDES[a]}`, LAB_TAG), labGlyph('lab-zsword', GLYPH_SWORD), labGlyph(`lab-tag is-b own-${LAB_SIDES[b]}`, LAB_TAG));
  box.append(duo, labEl('span', 'lab-tags-say', 'Zerg fight'));
  return box;
}
// Z9: who stands and who fell, a fallen figure for every ten kills.
const LAB_MAN = '<svg viewBox="0 0 10 16" aria-hidden="true"><circle cx="5" cy="3.2" r="2.8" fill="currentColor"/><path d="M1 15.5V10a4 4 0 0 1 8 0v5.5Z" fill="currentColor"/></svg>';
function labHorde(r) {
  const box = labEl('div', 'lab-horde');
  box.append(labEl('span', 'lab-zerg', 'Zerg fight'));
  for (const [a, b, step, n = step] of r.zerg) {
    const row = labEl('span', 'lab-horde-row');
    for (let i = 0; i < 3; i++) row.append(labGlyph(`lab-man own-${LAB_SIDES[a]}`, LAB_MAN));
    row.append(labGlyph('lab-zsword', GLYPH_SWORD));
    for (let i = 0; i < Math.min(12, Math.round(n / 10)); i++) row.append(labGlyph(`lab-man is-down own-${LAB_SIDES[b]}`, LAB_MAN));
    box.append(row);
  }
  return box;
}
// What killView answers in each of the corner's looks (killLook, js/maps-early.js); the site's own painter writes them.
function labView(view) {
  const { state } = labPrefs;
  if (!view || !view.rates || state === 'live') return view;
  const now = steadyNow();
  const min = 60000;
  if (state === 'stopped') return { ...view, clock: now - 22 * min, silence: 22 * min, strange: true, alive: false, still: false, long: false, longOk: false };
  if (state === 'quiet') return { ...view, clock: now - 12 * min, silence: 12 * min, strange: false, alive: true, still: false, long: false, longOk: false };
  const span = 29 * min;
  const per = new Map([...view.rates.per].map(([t, n]) => [t, (n * view.rates.span) / span]));
  return { ...view, clock: now - min, silence: min, strange: false, alive: true, still: false, long: true, longOk: true,
    gap: { from: now - 24 * min, to: now - 5 * min }, rates: { ...view.rates, span, per } };
}
const labRose = (rose) => (labPrefs.state === 'stopped' && rose ? steadyNow() - 22 * 60000 : rose);
// Not now: the numbers stay, the light goes out.
const labIsOld = () => labPrefs.state === 'stopped' || labPrefs.state === 'quiet';

function labZerg(r) {
  if (!r.zerg.length || labPrefs.sign === 'tag') return null;
  if (labPrefs.sign === 'ribbon') return null;
  if (labPrefs.sign === 'plate' || labPrefs.sign === 'mini') return labPlate(r);
  if (labPrefs.sign === 'mix') return null;
  if (labPrefs.sign === 'tags') return labTags(r);
  if (labPrefs.sign === 'horde') return labHorde(r);
  if (labPrefs.sign === 'duel') {
    const box = labEl('div', 'lab-zfight');
    const [a, b] = r.zerg[0];
    const says = labEl('span', 'lab-zduel');
    const mid = labEl('span', 'lab-zsword');
    mid.innerHTML = GLYPH_SWORD;
    says.append(labWord(a), mid, labWord(b));
    box.append(labEl('span', 'lab-zerg', 'Zerg fight'), says);
    return box;
  }
  const box = labEl('div', `lab-zfight${labPrefs.sign === 'pill' || labPrefs.sign === 'skull' ? ' is-pill' : ''}`);
  box.append(labEl('span', 'lab-zerg', 'Zerg fight'));
  if (labPrefs.sign === 'line') {
    const says = labEl('span', 'lab-zsays');
    // Lit by one step of the count (h[2]); the number said is the corner's own ten minutes (h[3]).
    for (const [killer, killed, step, n = step] of r.zerg) {
      const line = labEl('span', 'lab-zline');
      line.append(labWord(killer), ' killed ', labEl('b', 'lab-count', String(n)), ' ', labWord(killed));
      says.append(line);
    }
    box.append(says);
  }
  return box;
}

// C: three fixed places. Who is not in the fight stays, dimmed, so nothing moves.
function labSlots(r) {
  const box = labEl('div', 'lab-slots');
  const on = labIn(r);
  for (const i of [0, 1, 2]) {
    const c = labEl('span', `lab-slot own-${LAB_SIDES[i]}${on.includes(i) ? ' is-on' : ''}`);
    c.append(labWord(i), labCount(r, i));
    if (r.big[i]) c.append(labBigTag());
    box.append(c);
  }
  return box;
}

// D: a sentence, two or three sides.
function labVersus(r) {
  const box = labEl('div', 'lab-versus');
  const on = labIn(r);
  if (!on.length) box.append(labEl('span', 'lab-quiet', 'No big fight'));
  on.forEach((i, n) => {
    if (n) box.append(labEl('span', 'lab-vs', 'vs'));
    const c = labEl('span', 'lab-versus-side');
    const line = labEl('span', 'lab-versus-line');
    line.append(labWord(i), labCount(r, i));
    c.append(line);
    if (r.big[i]) c.append(labBigTag());
    box.append(c);
  });
  return box;
}

// E: one bar, each side's part of the kills, its word and number under its part.
function labShare(r) {
  const box = labEl('div', 'lab-share');
  const bar = labEl('div', 'lab-share-bar');
  const under = labEl('div', 'lab-share-words');
  const on = labIn(r);
  for (const i of [0, 1, 2]) {
    if (r.kills[i]) {
      const seg = labEl('span', `lab-share-seg own-${LAB_SIDES[i]}`);
      seg.style.flexGrow = String(r.kills[i]);
      bar.append(seg);
    }
    const w = labEl('span', `lab-share-word${on.includes(i) ? ' is-on' : ''}`);
    w.append(labWord(i), labCount(r, i));
    if (r.big[i]) w.append(labBigTag());
    under.append(w);
  }
  box.append(bar, under);
  return box;
}
const LAB_STRIPS = { slots: labSlots, versus: labVersus, bar: labShare };

// ---- under the Board: only the skirmish, only this map ------------------------------
// The skirmish on screen began here: two hours each, counted from the week's start.
function labSince() {
  const start = Date.parse(labMap.match.start_time);
  const block = 2 * 60 * 60 * 1000;
  return missedHhmm(start + Math.floor((steadyNow() - start) / block) * block);
}
function labScope(r) {
  const head = labEl('div', 'lab-scope');
  head.dataset.type = r.type;
  const name = labEl('span', 'lab-scope-name', `${MAP_TAB_NAME[r.type]} only`);
  const what = labEl('span', 'lab-scope-what');
  what.append(labEl('span', 'lab-scope-kd', 'Skirmish K/D'), ` since ${labSince()}`);
  head.append(name, what);
  return head;
}
const labEmpty = (r) => !labSum(r.skKills) && !labSum(r.skDeaths);
function labUnder(r, design) {
  const box = labEl('div', `lab-under is-${design}`);
  box.append(labScope(r));
  const body = labEl('div', 'lab-under-body');
  box.append(body);
  if (labEmpty(r)) { body.append(labEl('p', 'lab-none', `No kills on ${MAP_TAB_NAME[r.type]} yet this skirmish.`)); return box; }
  const order = labOrder();
  const team = (i) => { const t = labEl('span', `lab-team-name own-${LAB_SIDES[i]}`, labName(i)); t.title = labName(i); return t; };
  // The K/D window's own sword and skull (js/stat-popovers.js), a fixed drawing.
  const raw = (glyph, n, word) => {
    const e = labEl('span', 'lab-n');
    e.innerHTML = glyph;
    e.append(withCommas(n));
    e.title = `${withCommas(n)} ${word}`;
    return e;
  };
  for (const i of order) {
    const c = labEl('div', `lab-c own-${LAB_SIDES[i]}`);
    c.append(team(i), labEl('b', 'lab-kd', labKd(r, i)));
    if (design === 'old') c.append(labEl('span', 'lab-raw', `${r.skKills[i]} / ${r.skDeaths[i]}`));
    else {
      const both = labEl('span', 'lab-both');
      both.append(raw(GLYPH_SWORD, r.skKills[i], 'kills'), raw(GLYPH_SKULL, r.skDeaths[i], 'deaths'));
      c.append(both);
    }
    body.append(c);
  }
  if (design === 'old') box.append(labEl('p', 'lab-foot', 'kills / deaths'));
  return box;
}

// ---- where they go in the live map ---------------------------------------------
let labMap = null;       // the open live map, as js/maps.js hands it over
let labBox = null;
let labDrawn = '';

function labMount(map) {
  if (typeof MutationObserver !== 'function') return;
  labMap = map;
  labBox = null;
  labDrawn = '';
}

// The Board adds every map up: it says so while this map's block is there.
function labAllMaps() {
  return labPrefs.under !== 'none';
}

// From paintPane, before the pane is measured: rebuilt only when what it says moved.
function labPane() {
  if (!labMap || !labMap.pane.isConnected) return;
  const { under } = labPrefs;
  const label = labMap.board.querySelector('.wvw-board-head .wvw-board-team');
  // The switch in the panel: heldWords (js/maps.js) picks the words, so nothing writes the others in between.
  if (label && !label.children.length && label.textContent !== heldWords()) label.textContent = heldWords();
  const key = JSON.stringify([under, labPrefs.moment, labMap.current, labOrder(), labSides(), labSince()]);
  if (key !== labDrawn || (labBox && !labBox.isConnected)) {
    labDrawn = key;
    if (labBox) labBox.remove();
    labBox = under === 'none' ? null : labUnder(labRead(labMap.current), under);
    if (labBox) labMap.board.before(labBox);
  }
  if (labBox) labBox.classList.toggle('is-off', labMap.paneOn !== 'board');
}
const labSides = () => [0, 1, 2].map(labName);

// What the stacked pane must hold beyond the Board.
function labRoom() {
  if (!labBox || labBox.classList.contains('is-off')) return 0;
  return Math.max(0, labBox.offsetHeight + 6 - PANE_ROOM);
}
const labPaneKey = () => `${labPrefs.under} ${labPrefs.top}`;

// The corner and the tabs' swords, from the same numbers as the prototypes.
function labHot(real, available) {
  if (!labMap) return real;
  const per = new Map(available.map((t) => [t, labRead(t).all]));
  const lit = available.filter((t) => per.get(t) >= HOT_FLOOR);
  const hot = lit.slice().sort((a, b) => per.get(b) - per.get(a))[0] || null;
  const rates = { per, span: 600000 };
  const view = { ...real.view, rates, hot, lit, clock: steadyNow() - 60000, silence: 60000, long: false, longOk: false,
    gap: null, stall: 0, strange: false, frozen: false, alive: true, still: false, jumpHeld: false };
  return { hot, rates, view };
}

function labCorner(corner, type) {
  const btn = corner.querySelector('.wvw-hud-btn');
  const wrap = corner.closest('.wvw-plot-wrap');
  if (!btn || !wrap || !type) return;
  const r = labRead(type);
  const { top } = labPrefs;
  const key = JSON.stringify([top, type, r.kills, r.big, r.zerg, labPrefs.sign, labPrefs.state]);
  if (wrap.dataset.lab === key) return;
  wrap.dataset.lab = key;
  corner.classList.toggle('lab-old', labIsOld());
  const had = wrap.querySelector('.lab-zfight, .wvw-hud-l > .lab-plate, .lab-horde');
  if (had) had.remove();
  const strip = wrap.querySelector('.lab-strip');
  // The corner itself moves into the strip and back: its swords, its balloon and its age come along.
  if (strip) { wrap.append(corner); strip.remove(); }
  const lines = btn.querySelector('.lab-lines');
  if (lines) lines.remove();
  const plate = ['plate', 'mini', 'mix'].includes(labPrefs.sign) && r.zerg.length > 0;
  const inside = btn.querySelector('.lab-plate');
  if (inside) inside.remove();
  btn.classList.toggle('lab-has-lines', (top === 'names' || top === 'kills') && labIn(r).length > 0 && !plate);
  wrap.classList.toggle('lab-has-strip', !!LAB_STRIPS[top]);
  if (LAB_STRIPS[top]) {
    const next = labEl('div', `lab-strip is-${top}`);
    const head = labEl('div', 'lab-strip-head');
    head.append(labEl('span', 'lab-strip-map', MAP_TAB_NAME[type]), corner);
    next.append(head, LAB_STRIPS[top](r));
    wrap.prepend(next);
  } else if (btn.classList.contains('lab-has-lines')) btn.append(labCornerLines(r, top === 'kills'));
  const old = btn.querySelector('.lab-ribbon');
  if (old) old.remove();
  const lit = (labPrefs.sign === 'ribbon' || labPrefs.sign === 'mix') && r.zerg.length > 0;
  btn.classList.toggle('lab-has-duel', labPrefs.sign === 'mix' && plate);
  if (labPrefs.sign === 'mix' && plate) btn.append(labPlate(r));
  btn.classList.toggle('lab-lit', lit);
  if (lit) btn.append(labEl('span', 'lab-ribbon', 'Zerg fight'));
  const zfight = labZerg(r);
  if (zfight) (LAB_STRIPS[top] ? wrap : corner).append(zfight);
}

// ---- the K/D button's window ------------------------------------------------------
let labKdOn = 'week';
let labKdAgain = null;
// The two tabs on top of the window, and the match its rows are read from.
function labKdMatch(box, match, color, draw) {
  labKdAgain = null;
  if (typeof MutationObserver !== 'function') return match;
  const again = (focus) => {
    if (!box.isConnected) { labKdAgain = null; return; }
    box.textContent = '';
    draw(box, match, color);
    if (focus) { const b = box.querySelector('.pop-tab.is-on'); if (b) b.focus({ preventScroll: true }); }
  };
  labKdAgain = again;
  if (!labPrefs.kdwin) return match;
  const row = labEl('div', 'pop-tabs-row');
  const list = labEl('div', 'pop-tabs');
  for (const [key, text] of [['week', 'Week'], ['skirmish', 'This skirmish']]) {
    const b = labEl('button', `pop-tab${labKdOn === key ? ' is-on' : ''}`, text);
    b.type = 'button';
    b.setAttribute('aria-pressed', labKdOn === key ? 'true' : 'false');
    b.addEventListener('click', (e) => { e.stopPropagation(); labKdOn = key; again(true); });
    list.append(b);
  }
  row.append(list);
  box.append(row);
  if (labKdOn === 'week') return match;
  queueMicrotask(() => {
    for (const p of box.querySelectorAll('p, .pop-note, [title]')) {
      if (p.title) p.title = p.title.replace(/this side's week/, "this side's skirmish");
      if (!p.children.length) p.textContent = p.textContent.replace(/this week([’'])s/, 'this skirmish$1s');
    }
  });
  const now = LAB_MOMENTS[labPrefs.moment];
  const by = (a) => Object.fromEntries(LAB_SIDES.map((c, i) => [c, a[i]]));
  return { ...match, maps: (match.maps || []).map((m) => (now[m.type] ? { ...m, kills: by(now[m.type][2]), deaths: by(now[m.type][3]) } : m)) };
}

let labPanel = null;
function labStatus(text) {
  const s = labPanel && labPanel.querySelector('.lab-status');
  if (s) s.textContent = text;
}

function labBuildPanel() {
  const root = labEl('div', 'lab-panel');
  root.addEventListener('click', (e) => e.stopPropagation());
  // The site's map pop-over marks every other child of <body> inert while it is open, the
  // panel included: a press then falls through to the backdrop and closes the pop-over.
  if (typeof MutationObserver === 'function') new MutationObserver(() => { if (root.inert) root.inert = false; })
    .observe(root, { attributes: true, attributeFilter: ['inert'] });
  const toggle = labEl('button', 'lab-toggle', 'Lab');
  toggle.type = 'button';
  toggle.setAttribute('aria-controls', 'lab-body');
  toggle.addEventListener('click', () => { labPrefs.open = !labPrefs.open; labChanged(); });
  const body = labEl('div', 'lab-body');
  body.id = 'lab-body';
  const head = labEl('div', 'lab-head');
  head.append(labEl('strong', null, 'Lab'), labEl('span', 'lab-muted', ' · prototypes, preview only'));
  body.appendChild(head);
  for (const it of LAB_ITEMS) {
    if (it.type === 'section') body.appendChild(labEl('div', 'lab-section', it.label));
    if (it.type === 'button') {
      const b = labEl('button', 'lab-btn', it.label);
      b.type = 'button';
      b.addEventListener('click', it.run);
      body.appendChild(b);
    }
    if (it.type === 'check') {
      const l = labEl('label', 'lab-check');
      const c = labEl('input');
      c.type = 'checkbox';
      c.dataset.toggle = it.key;
      c.addEventListener('change', () => { labPrefs[it.key] = c.checked; labChanged(); });
      l.append(c, ` ${it.label}`);
      body.appendChild(l);
    }
    if (it.type === 'radio') {
      const fs = labEl('fieldset', 'lab-radios lab-radios-block');
      fs.appendChild(labEl('legend', null, it.label));
      for (const [k, text] of Object.entries(it.options)) {
        const rl = labEl('label');
        const r = labEl('input');
        r.type = 'radio';
        r.name = `lab-${it.key}`;
        r.value = k;
        r.addEventListener('change', () => { if (r.checked) { labPrefs[it.key] = k; labChanged(); } });
        rl.append(r, ` ${text}`);
        fs.appendChild(rl);
      }
      body.appendChild(fs);
    }
  }
  const status = labEl('p', 'lab-status');
  status.setAttribute('role', 'status');
  body.appendChild(status);
  root.append(body, toggle);
  // Out of the Tab order: un-inerted, the panel would be a way out of the map window's focus trap (map-keys.spec).
  if (typeof root.querySelectorAll === 'function') for (const c of root.querySelectorAll('button, input')) c.tabIndex = -1;
  document.body.appendChild(root);
  return root;
}

function labPaintPanel() {
  if (!labPanel) return;
  const body = labPanel.querySelector('.lab-body');
  const toggle = labPanel.querySelector('.lab-toggle');
  body.hidden = !labPrefs.open;
  toggle.setAttribute('aria-expanded', labPrefs.open ? 'true' : 'false');
  toggle.textContent = labPrefs.open ? 'Lab ×' : 'Lab';
  for (const c of body.querySelectorAll('input[data-toggle]')) c.checked = !!labPrefs[c.dataset.toggle];
  for (const r of body.querySelectorAll('input[type=radio]')) r.checked = labPrefs[r.name.slice(4)] === r.value;
  for (const it of LAB_ITEMS) if (it.cls) document.documentElement.classList.toggle(`lab-${it.key}`, !!labPrefs[it.key]);
}

// The reset block of index.html, closed or moved. Its text stays in the page either way, which is what a search reads.
let labResetHome = null;
function labReset() {
  const box = document.querySelector('.reset-times');
  const foot = document.querySelector('.gw2-band');
  if (!box || !foot) return;
  if (!labResetHome) { labResetHome = document.createComment('reset'); box.before(labResetHome); }
  for (const e of document.querySelectorAll('.lab-reset-link, .lab-reset-slim')) e.remove();
  const old = document.querySelector('details.lab-reset');
  labResetHome.after(box);
  if (old) old.remove();
  const how = labPrefs.reset;
  box.hidden = how === 'slim' || how === 'foot';
  box.classList.toggle('is-foot', how === 'foot');
  box.classList.toggle('is-row', how === 'row');
  if (how === 'row') {
    const d = labEl('details', 'lab-reset frame-a');
    d.append(labEl('summary', '', 'WvW reset times'));
    labResetHome.after(d);
    d.append(box);
  }
  if (how === 'foot') {
    const b = labEl('button', 'lab-reset-link', 'WvW reset times');
    b.type = 'button';
    b.setAttribute('aria-expanded', 'false');
    b.addEventListener('click', () => {
      box.hidden = !box.hidden;
      b.setAttribute('aria-expanded', String(!box.hidden));
      if (!box.hidden) box.scrollIntoView({ block: 'nearest' });
    });
    foot.querySelector('.gw2-band-links').prepend(b);
    foot.querySelector('.gw2-band-inner').after(box);
  }
  if (how === 'slim') {
    const now = Date.now();
    const p = labEl('p', 'lab-reset-slim');
    p.append('Reset: ');
    regionOrder().forEach((r, i) => {
      if (i) p.append(' \u00b7 ');
      p.append(labEl('b', '', r), ` ${dayHourText(nextResetOf(r, now))}`);
    });
    p.append(' ', labEl('span', 'lab-nowrap', 'your time'));
    foot.querySelector('.gw2-band-inner').after(p);
  }
}

labPanel = labBuildPanel();
labPaintPanel();
labRepaint();
