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
