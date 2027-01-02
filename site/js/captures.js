'use strict';
// A team's captures window, read with css/captures.css on the first tap (openCaptures, js/stat-popovers.js): the points of
// the three teams, then the captures of each type side by side, all of them or those of one tier.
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

function captureShields(n) {
  return captureEl('span', 'captures-shields', ...Array.from({ length: n }, () => captureEl('i', '')));
}

// What a window keeps above `box` through its redraws: the place of the teams, and the tier buttons, which would lose the
// focus if they were built again. `tier`: 0 for all, or 1 more than the tier picked; `draw` draws the tiles on it.
const captureHeads = new WeakMap(); // box -> { teams, bar, tier, draw }
function captureHead(box) {
  const kept = captureHeads.get(box);
  if (kept) return kept;
  const head = { teams: captureEl('div', ''), bar: captureEl('div', 'captures-tiers'), tier: 0, draw: null };
  head.bar.setAttribute('role', 'group');
  head.bar.setAttribute('aria-label', 'Tier');
  for (let i = 0; i < 5; i++) {
    const button = captureEl('button', '', ...(i > 1 ? [captureShields(i - 1)] : []), i ? `T${i - 1}` : 'All');
    button.type = 'button';
    button.addEventListener('click', () => { head.tier = i; head.draw(); });
    head.bar.appendChild(button);
  }
  box.parentNode.insertBefore(head.teams, box);
  box.parentNode.insertBefore(head.bar, box);
  captureHeads.set(box, head);
  return head;
}

function showCaptures(box, match) {
  const taken = latestTakenFor(match)?.taken;
  const head = captureHead(box);
  head.teams.textContent = '';
  head.bar.hidden = !taken?.tiers;
  if (head.bar.hidden) head.tier = 0;
  if (!taken) {
    box.appendChild(popNote(capturesTaken(match) ? 'Capture counts are not available right now.' : 'No captures counted yet this week.'));
    return;
  }
  const order = COLORS.slice().sort((a, b) => taken.points[b] - taken.points[a]);
  head.teams.appendChild(captureEl('div', 'captures-teams', ...order.map((c) => captureEl('div', `captures-team captures-of-${c}`,
    captureEl('span', 'captures-name', getTeamName(matchTeamId(match, c))),
    captureEl('b', '', withCommas(taken.points[c])), captureEl('i', '', 'points')))));
  if (taken.types) {
    const tiles = box.appendChild(captureEl('div', 'captures-types'));
    head.draw = () => {
      const { tier } = head;
      [...head.bar.childNodes].forEach((button, i) => button.setAttribute('aria-pressed', String(i === tier)));
      const at = (type) => (tier ? Object.fromEntries(COLORS.map((c) => [c, taken.tiers[type][c][tier - 1]])) : taken.types[type]);
      tiles.replaceChildren(...TAKEN_TYPES.map((type) => captureTile(match, order, at(type), tier, CAPTURE_TILES[type])));
      if (typeof labRecord !== 'undefined' && labRecord) labCaptures({ head, tiles, order, tier, taken, name: (c) => getTeamName(matchTeamId(match, c)) }); // LAB (never merged)
    };
    head.draw();
  }
  box.appendChild(popNote('Points from captures this week. A keep gives far more than a camp, and the higher an objective\u2019s tier, the more it gives.'));
}

function captureTile(match, order, of, tier, { name, icon, lead }) {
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
  return captureEl('div', 'captures-type', captureEl('div', 'captures-title',
    captureEl('span', 'captures-icon', img, ...(tier > 1 ? [captureShields(tier - 1)] : [])), name), captureEl('div', 'captures-bars', ...bars));
}
