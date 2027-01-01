'use strict';
// A team's captures window, read with css/captures.css on the first tap (openCaptures, js/stat-popovers.js): the points of
// the three teams, then the captures of each type side by side.
const CAPTURE_TILES = {
  camp: { name: 'Camps', icon: 'Event_Camp', lead: 2 },
  tower: { name: 'Towers', icon: 'Event_Tower', lead: 2 },
  keep: { name: 'Keeps', icon: 'Event_Keep', lead: 2 },
  castle: { name: 'Castle', icon: 'Event_Castle', lead: 10 },
};
const CAPTURE_BAR_PX = 46;

// Part of these numbers is estimated, so a lead smaller than `percent` of the second team's names nobody. The castle's
// are few and take a wider one.
function captureLeader(of, percent) {
  const [first, second] = COLORS.slice().sort((a, b) => of[b] - of[a]);
  const ahead = of[first] - of[second];
  return ahead > 0 && ahead * 100 >= of[second] * percent ? first : null;
}

function captureEl(tag, className, ...inside) {
  const el = document.createElement(tag);
  if (className) el.className = className;
  el.append(...inside);
  return el;
}

// Whether a team took anything this week, by the game's own dates: the week's first minute is the reset, and so is each
// map's opening stamp (openingStamp).
function capturesTaken(match) {
  const from = Date.parse(match.start_time) + 60e3;
  return match.maps.some((map) => map.objectives.some((o) => {
    const at = Date.parse(o.last_flipped);
    return o.type !== 'Ruins' && COLORS.includes(String(o.owner).toLowerCase()) && at > from && at !== openingStamp(map);
  }));
}

function showCaptures(box, match) {
  const taken = latestTakenFor(match)?.taken;
  if (taken && typeof labCaptures === 'function' && labCaptures(box, match, taken)) return;
  if (!taken) {
    box.appendChild(popNote(capturesTaken(match) ? 'Capture counts are not available right now.' : 'No captures counted yet this week.'));
    return;
  }
  const order = COLORS.slice().sort((a, b) => taken.points[b] - taken.points[a]);
  box.appendChild(captureEl('div', 'captures-teams', ...order.map((c) => captureEl('div', `captures-team captures-of-${c}`,
    captureEl('span', 'captures-name', getTeamName(matchTeamId(match, c))),
    captureEl('b', '', withCommas(taken.points[c])), captureEl('i', '', 'points')))));
  if (taken.types) {
    box.appendChild(captureEl('div', 'captures-types', ...TAKEN_TYPES.map((type) => captureTile(match, order, taken.types[type], CAPTURE_TILES[type]))));
  }
  box.appendChild(popNote('Points from captures this week. A keep gives far more than a camp, and the higher an objective\u2019s tier, the more it gives.'));
}

function captureTile(match, order, of, { name, icon, lead }) {
  const img = captureEl('img', '');
  img.src = `assets/icons/${icon}.webp`;
  img.alt = '';
  const top = Math.max(...COLORS.map((c) => of[c])) || 1;
  const leader = captureLeader(of, lead);
  const bars = order.map((c) => {
    const bar = captureEl('i', '');
    bar.style.height = `${(of[c] / top) * CAPTURE_BAR_PX}px`;
    return captureEl('div', `captures-one captures-of-${c}${c === leader ? ' is-top' : ''}`,
      captureEl('span', 'sr-only', `${getTeamName(matchTeamId(match, c))} `), captureEl('b', '', withCommas(of[c])), bar);
  });
  return captureEl('div', 'captures-type', captureEl('div', 'captures-title', img, name), captureEl('div', 'captures-bars', ...bars));
}

// ---- Lab: how the tier of what was taken could be shown. window.LAB_TIERS: { type: { colour: [T0, T1, T2, T3] } }.
const labSum = (c, tier, types = TAKEN_TYPES) => types.reduce((n, t) => n + labTiers[t][c][tier], 0);
function labShields(n, cls = '') {
  const box = captureEl('span', `lab-sh lab-sh-${n} ${cls}`);
  for (let i = 0; i < n; i++) box.append(captureEl('i', ''));
  return box;
}
function labMarker(type, colour, tier) {
  const img = captureEl('img', '');
  img.src = `assets/icons/${CAPTURE_TILES[type].icon}${colour ? `_${colour}` : ''}.webp`;
  img.alt = '';
  return captureEl('span', `lab-mk${colour ? '' : ' is-plain'}`, img, labShields(tier));
}
function labTeams(box, match, order, taken) {
  box.append(captureEl('div', 'captures-teams', ...order.map((c) => captureEl('div', `captures-team captures-of-${c}`,
    captureEl('span', 'captures-name', getTeamName(matchTeamId(match, c))), captureEl('b', '', withCommas(taken.points[c])), captureEl('i', '', 'points')))));
}
function labTiles(match, order, types) {
  return captureEl('div', 'captures-types', ...TAKEN_TYPES.map((t) => captureTile(match, order, types[t], CAPTURE_TILES[t])));
}
const LAB_NOTE = 'Points from captures this week. A keep gives far more than a camp, and the higher an objective\u2019s tier, the more it gives.';

let labTiers = null;   // the open match's counts
const LAB_OPTIONS = [['0', 'Hoje'], ['1', '1'], ['2', '2A'], ['2b', '2B'], ['3', '3'], ['4', '4'], ['5', '5'], ['6', '6'], ['7', '7']];
function labCaptures(box, match, taken) {
  labTiers = taken.tiers;
  const order = COLORS.slice().sort((a, b) => taken.points[b] - taken.points[a]);
  box.classList.add('lab-cap');
  const strip = captureEl('div', 'lab-strip');
  const choice = (key, options, now) => captureEl('div', 'lab-strip-row', ...options.map(([k, text]) => {
    const b = captureEl('button', k === now ? 'is-on' : '', text);
    b.type = 'button';
    b.onclick = (e) => { e.stopPropagation(); labPrefs[key] = k; labSave(); activePopover.capturesAgain(); };
    return b;
  }));
  strip.append(captureEl('em', '', 'Lab'), choice('cap', LAB_OPTIONS, labPrefs.cap), choice('week', [['full', 'Semana inteira'], ['day', '1º dia']], labPrefs.week));
  box.append(strip);
  if (labPrefs.cap === '0') { labTeams(box, match, order, taken); box.append(labTiles(match, order, taken.types)); }
  else ({ 1: labSwitch, 2: labShelf, '2b': labShelf, 3: labMedals, 4: labWalls, 5: labPyramid, 6: labByTier, 7: labReceipt })[labPrefs.cap](box, match, order, taken);
  box.append(popNote(LAB_NOTE));
  return true;
}

// 1 · the same four tiles, one tier at a time
function labSwitch(box, match, order, taken) {
  labTeams(box, match, order, taken);
  const bar = captureEl('div', 'lab-seg');
  let tiles = captureEl('div', '');
  const pick = (k) => {
    [...bar.children].forEach((b, i) => b.classList.toggle('is-on', i === k));
    const types = {};
    for (const t of TAKEN_TYPES) { types[t] = {}; for (const c of COLORS) types[t][c] = k ? labTiers[t][c][k - 1] : taken.types[t][c]; }
    const next = labTiles(match, order, types);
    if (k) next.querySelectorAll('.captures-title img').forEach((img) => { const m = captureEl('span', 'lab-mk is-plain'); img.replaceWith(m); m.append(img, labShields(k - 1)); });
    tiles.replaceWith(next);
    tiles = next;
  };
  ['All', 0, 1, 2, 3].forEach((k, i) => {
    const b = captureEl('button', '', ...(i ? [labShields(k), `T${k}`] : ['All']));
    b.type = 'button';
    b.onclick = () => pick(i);
    bar.append(b);
  });
  box.append(bar, tiles);
  pick(0);
}

// 2 · the takes at T3 as trophies under each team, as the map draws them
function labShelf(box, match, order, taken) {
  const top = (t) => COLORS.slice().sort((a, b) => labTiers[t][b][3] - labTiers[t][a][3])[0];
  box.append(captureEl('div', 'lab-shelf-teams', ...order.map((c) => captureEl('div', `lab-col captures-of-${c}${labPrefs.cap === '2b' ? ' is-two' : ''}`,
    captureEl('div', 'lab-col-head', captureEl('span', 'captures-name', getTeamName(matchTeamId(match, c))), captureEl('b', '', withCommas(taken.points[c])), captureEl('i', '', 'points')),
    captureEl('div', 'lab-trophies', ...['camp', 'tower', 'keep', 'castle'].map((t) => captureEl('div', `lab-trophy${top(t) === c ? ' is-top' : ''}`, labMarker(t, c, 3), captureEl('b', '', String(labTiers[t][c][3]))))),
    captureEl('span', 'lab-col-foot', 'taken at T3')))));
  box.append(labTiles(match, order, taken.types));
}

// 3 · each team's card lying down, its takes at T3, T2 and T1 as medals
function labMedals(box, match, order, taken) {
  const best = [0, 1, 2, 3].map((k) => Math.max(...COLORS.map((c) => labSum(c, k))));
  box.append(captureEl('div', 'lab-medals', ...order.map((c) => captureEl('div', `lab-medal-row captures-of-${c}`,
    captureEl('div', 'lab-medal-team', captureEl('span', '', getTeamName(matchTeamId(match, c))), captureEl('b', '', withCommas(taken.points[c])), captureEl('i', '', 'points')),
    ...[3, 2, 1, 0].map((k) => captureEl('div', `lab-medal${labSum(c, k) === best[k] ? ' is-top' : ''}`, k ? labShields(k, 'is-arc') : captureEl('span', 'lab-t0', 'T0'), captureEl('b', '', withCommas(labSum(c, k)))))))));
  box.append(labTiles(match, order, taken.types));
}

// 4 · a wall per team, one brick for each objective taken at T3
function labWalls(box, match, order, taken) {
  labTeams(box, match, order, taken);
  const n = Object.fromEntries(COLORS.map((c) => [c, labSum(c, 3)]));
  const most = Math.max(...Object.values(n));
  box.append(captureEl('div', 'lab-walls',
    captureEl('div', 'lab-walls-head', labShields(3), 'Objectives taken at T3'),
    captureEl('div', 'lab-walls-row', ...order.map((c) => {
      const wall = captureEl('div', 'lab-wall');
      for (let i = 0; i < n[c]; i++) wall.append(captureEl('i', ''));
      return captureEl('div', `lab-wall-one captures-of-${c}${n[c] === most ? ' is-top' : ''}`, captureEl('b', '', String(n[c])), wall);
    }))));
  box.append(labTiles(match, order, taken.types));
}

// 5 · a type at a time, its takes as a keep's storeys: many below, few at the top
function labPyramid(box, match, order, taken) {
  labTeams(box, match, order, taken);
  const pick = captureEl('div', 'lab-pick');
  let body = captureEl('div', '');
  const show = (t) => {
    [...pick.children].forEach((b) => b.classList.toggle('is-on', b.dataset.t === t));
    const next = captureEl('div', 'lab-pyr', ...[3, 2, 1, 0].map((k) => {
      const of = Object.fromEntries(COLORS.map((c) => [c, labTiers[t][c][k]]));
      const all = COLORS.reduce((s, c) => s + of[c], 0) || 1;
      const lead = captureLeader(of, 0);
      return captureEl('div', 'lab-level', captureEl('em', '', k ? labShields(k, 'is-arc') : 'T0'),
        captureEl('div', `lab-floor lab-floor-${k}`, ...order.map((c) => {
          const cell = captureEl('span', `captures-of-${c}${c === lead ? ' is-top' : ''}`, withCommas(of[c]));
          cell.style.flexGrow = 1 + of[c] / all;
          return cell;
        })));
    }));
    body.replaceWith(next);
    body = next;
  };
  for (const t of TAKEN_TYPES) {
    const b = captureEl('button', '', labMarker(t, '', 0), captureEl('span', '', CAPTURE_TILES[t].name));
    b.type = 'button'; b.dataset.t = t; b.onclick = () => show(t);
    pick.append(b);
  }
  box.append(pick, body);
  show('tower');
}

const labTierPoints = (c, k) => TAKEN_TYPES.reduce((n, t) => n + labTiers[t][c][k] * LAB_PAYS[t][k], 0);

// 6 · today's four tiles, split by type or by the points each tier gave
function labByTier(box, match, order, taken) {
  labTeams(box, match, order, taken);
  const bar = captureEl('div', 'lab-seg lab-seg-2');
  let tiles = captureEl('div', '');
  const pick = (i) => {
    [...bar.children].forEach((b, k) => b.classList.toggle('is-on', i === k));
    let next;
    if (i) {
      next = captureEl('div', 'captures-types lab-five', ...[3, 2, 1, 0].map((k) => {
        const tile = captureTile(match, order, Object.fromEntries(COLORS.map((c) => [c, labTierPoints(c, k)])), { name: `T${k}`, icon: 'Event_Camp', lead: 2 });
        tile.querySelector('.captures-title img').replaceWith(labShields(k, 'is-big'));
        tile.querySelector('.captures-title').append(captureEl('small', '', 'points'));
        return tile;
      }));
    } else next = labTiles(match, order, taken.types);
    tiles.replaceWith(next);
    tiles = next;
  };
  ['By type', 'By tier'].forEach((text, i) => {
    const b = captureEl('button', '', text);
    b.type = 'button';
    b.onclick = () => pick(i);
    bar.append(b);
  });
  box.append(bar, tiles);
  pick(1);
}

// 7 · the points of each team's card, split by tier: the four lines add up to the number on top
function labReceipt(box, match, order, taken) {
  const top = [0, 1, 2, 3].map((k) => Math.max(...COLORS.map((c) => labTierPoints(c, k))));
  box.append(captureEl('div', 'lab-shelf-teams', ...order.map((c) => captureEl('div', `lab-col captures-of-${c}`,
    captureEl('div', 'lab-col-head', captureEl('span', 'captures-name', getTeamName(matchTeamId(match, c))), captureEl('b', '', withCommas(taken.points[c])), captureEl('i', '', 'points')),
    captureEl('div', 'lab-lines', ...[3, 2, 1, 0].map((k) => captureEl('div', `lab-line${labTierPoints(c, k) === top[k] ? ' is-top' : ''}`,
      k ? labShields(k, 'is-arc') : captureEl('span', 'lab-t0', 'T0'), captureEl('b', '', withCommas(labTierPoints(c, k)))))))))); 
  box.append(labTiles(match, order, taken.types));
}
