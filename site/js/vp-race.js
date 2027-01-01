'use strict';
// The VP race: what is under a tier's "VP race" button. From the places of the week's finished skirmishes, where each team's
// VP ends if it keeps its pace, and whether the team behind can still pass. Loaded on the first tap (openVpRace, js/panels.js).

// How far that pace misses a team's final VP, 8 times in 10, after n skirmishes; on the way to the end the miss grows by
// the power under it.
const VP_RACE_MISS = [[12, 158], [24, 107], [36, 76], [48, 56], [60, 46], [72, 28], [78, 17], [84, 0]];
const VP_RACE_GROW = 0.75;
const VP_RACE_EARLY = 12;

function vpRaceMiss(n) {
  let [a, va] = VP_RACE_MISS[0];
  for (const [b, vb] of VP_RACE_MISS) {
    if (n <= b) return b === a ? vb : va + (vb - va) * (n - a) / (b - a);
    [a, va] = [b, vb];
  }
  return 0;
}

// The tier as the screens read it: the teams from 1st to 3rd, each with its VP after every finished skirmish (`past`) and
// where its pace takes it (`ahead`), and the two chases, 2nd after 1st and 3rd after 2nd. Null with no number to give:
// the week is over, or the table of VP by hour (js/highlights.js) does not add up to the week's. Without teams in the first
// day, when a pace says nothing yet.
function vpRaceOf(m) {
  if (!matchIsLive(m) || !hlVpHolds(m)) return null;
  const start = Date.parse(m.start_time);
  const row = (id) => SKIRMISH_VP[m.id.charAt(0)][(Math.round(start / 3600000) / 2 + id - 1) % 12];
  // The last one listed is the one being played.
  const places = m.skirmishes.slice(0, -1).map((sk) =>
    Object.fromEntries(COLORS.map((c) => [c, COLORS.filter((o) => sk.scores[o] > sk.scores[c]).length])));
  const n = places.length;
  const rest = WEEK_BLOCKS - n;
  if (n < VP_RACE_EARLY) return { n, rest };
  const rank = rankMatchByVictoryPoints(m);
  const teams = COLORS.map((color) => {
    const past = [0];
    places.forEach((p, i) => past.push(past[i] + row(i + 1)[p[color]]));
    const id = matchTeamId(m, color);
    return { color, past, vp: past[n], name: id ? getTeamName(id) : color };
  }).sort((a, b) => rank[a.color] - rank[b.color]);
  let first = 0;
  let third = 0;
  for (let id = 1; id <= n; id++) { first += row(id)[0]; third += row(id)[2]; }
  let left = 0;
  let ahead2nd = 0;
  let least = Infinity;
  for (let id = n + 1; id <= WEEK_BLOCKS; id++) {
    const [hi, mid, lo] = row(id);
    left += hi - lo;
    ahead2nd += hi - mid;
    least = Math.min(least, mid - lo);
  }
  for (const t of teams) {
    const share = (t.vp - third) / (first - third);
    t.ahead = [t.vp];
    for (let id = n + 1; id <= WEEK_BLOCKS; id++) {
      const [hi, , lo] = row(id);
      t.ahead.push(t.ahead[id - n - 1] + lo + share * (hi - lo));
    }
    t.end = Math.round(t.ahead[rest]);
  }
  const chases = [0, 1].map((i) => {
    const [ahead, behind] = [teams[i], teams[i + 1]];
    const gap = ahead.vp - behind.vp;
    const won = places.filter((p) => p[behind.color] < p[ahead.color]).length;
    // Finishing ahead in a skirmish is worth about half of 1st - 3rd, so this is the share of the ones left that wins the
    // gap back.
    const share = 0.5 + gap / left;
    const of = Math.min(10, rest);
    // With them never 3rd, winning every one gets 1st - 2nd from each; each one they are not 3rd in gives up at least
    // 2nd - 3rd of all there is to get. A gap just level with either is left to the war score.
    const must = gap > ahead2nd && (gap > left - least ? 'all' : 'some');
    return { ahead, behind, share, of, must, need: Math.min(of, Math.ceil(share * of - 0.05)),
      had: Math.round(won / n * 10), out: gap > left || !rest };
  });
  return { n, rest, teams, chases, start };
}

function vpRaceAnswer({ out, share }) {
  if (out) return ['no', 'No, it is decided'];
  if (share > 0.9) return ['no', 'Almost impossible'];
  if (share > 0.7) return ['hard', 'Very hard'];
  if (share > 0.6) return ['hard', 'Yes, but it is hard'];
  return ['yes', 'Yes, it is close'];
}

function vpRaceEl(tag, className, ...inside) {
  const el = document.createElement(tag);
  if (className) el.className = className;
  el.append(...inside);
  return el;
}
const vpRaceName = (t) => vpRaceEl('b', `vp-race-ink-${t.color}`, t.name);

function vpRaceAnswers(box, race) {
  for (const c of race.chases) {
    const [tone, words] = vpRaceAnswer(c);
    const pair = vpRaceEl('div', 'vp-race-pair',
      vpRaceEl('p', 'vp-race-line', 'Can ', vpRaceName(c.behind), ' pass ', vpRaceName(c.ahead), '?'),
      vpRaceEl('p', `vp-race-answer vp-race-answer--${tone}`, words));
    if (!c.out && c.must) {
      const [what, often] = c.of === 1 ? ['the last skirmish', ''] : ['every skirmish left', c.must === 'all' ? ' in all of them' : ' in some'];
      const who = vpRaceEl('b', '', `${c.ahead.name} must also finish last${often}`);
      pair.append(vpRaceEl('p', 'vp-race-why vp-race-must', `Winning ${what} is not enough: `, vpRaceEl('span', '', who, '.')));
    } else if (!c.out) {
      const goal = c.of === 1 ? ['the last skirmish', ''] : [`~${c.need} of ${c.of < 10 ? 'the last ' : ''}${c.of}`, ' skirmishes'];
      pair.append(vpRaceEl('p', 'vp-race-why', 'Needs: beat them in ', vpRaceEl('b', '', goal[0]), goal[1]),
        vpRaceEl('p', 'vp-race-why', 'So far: ', vpRaceEl('b', '', `${c.had} of 10`)));
    }
    box.append(pair);
  }
}

function vpRaceSvg(tag, attrs, text) {
  const el = document.createElementNS('http://www.w3.org/2000/svg', tag);
  for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, v);
  if (text) el.textContent = text;
  return el;
}

// The week as three lines, each team against the middle of the tier: raw VP climbs so alike that the lines would lie on
// each other.
function vpRacePath(box, race) {
  // As wide as the window's text, a unit a pixel from 320 up: the letters keep their size.
  const W = Math.max(320, box.clientWidth || 0);
  const H = Math.min(230, Math.round(W * 212 / 320));
  const [left, right, top, bottom] = [4, 32, 16, 22];
  const { n, rest, teams } = race;
  const miss = vpRaceMiss(n);
  const wide = (k) => (rest ? miss * (k / rest) ** VP_RACE_GROW : 0);
  const offMiddle = (t, list) => t[list].map((v, i) => v - teams.reduce((s, o) => s + o[list][i], 0) / 3);
  const lines = teams.map((t) => ({ t, past: offMiddle(t, 'past'), ahead: offMiddle(t, 'ahead') }));
  const ys = lines.flatMap((l) => [...l.past, ...l.ahead.flatMap((v, k) => [v + wide(k), v - wide(k)])]);
  const [lo, hi] = [Math.min(...ys), Math.max(...ys)];
  const foot = H - bottom;
  const x = (i) => left + i / WEEK_BLOCKS * (W - left - right);
  const y = (v) => top + (hi - v) / (hi - lo) * (foot - top);
  const through = (from, list) => `M${list.map((v, i) => `${x(from + i).toFixed(1)} ${y(v).toFixed(1)}`).join('L')}`;
  const svg = vpRaceSvg('svg', { viewBox: `0 0 ${W} ${H}`, class: 'vp-race-path', role: 'img',
    'aria-label': `Likely finish: ${teams.map((t) => `${t.name} about ${t.end} VP`).join(', ')}` });
  const add = (tag, attrs, text) => svg.append(vpRaceSvg(tag, attrs, text));

  add('rect', { x: x(n), y: top, width: x(WEEK_BLOCKS) - x(n), height: foot - top, class: 'vp-race-next' });
  dayMarks(race.start, WEEK_BLOCKS).forEach((mark, i, days) => {
    // The last day's name would run under the places.
    if (x(WEEK_BLOCKS) - x(mark.at) < 22) return;
    add('line', { x1: x(mark.at), x2: x(mark.at), y1: top, y2: foot, class: 'vp-race-day' });
    // A name with no room before the next one is left out.
    if (i + 1 < days.length && x(days[i + 1].at) - x(mark.at) < 20) return;
    add('text', { x: x(mark.at) + 2, y: H - 8, class: 'vp-race-small' }, mark.name);
  });
  for (const { t, ahead } of lines) {
    const under = through(n, ahead.map((v, k) => v - wide(k))).slice(1).split('L').reverse().join('L');
    add('path', { d: `${through(n, ahead.map((v, k) => v + wide(k)))}L${under}Z`, class: `vp-race-shade vp-race-of-${t.color}` });
  }
  for (const { t, past, ahead } of lines) {
    add('path', { d: through(0, past), class: `vp-race-done vp-race-of-${t.color}` });
    add('path', { d: through(n, ahead), class: `vp-race-done vp-race-likely vp-race-of-${t.color}` });
    add('circle', { cx: x(n), cy: y(past[n]), r: 4, class: `vp-race-dot vp-race-of-${t.color}` });
  }
  add('line', { x1: x(n), x2: x(n), y1: top, y2: foot, class: 'vp-race-now' });
  // In the last skirmishes it stops short of "at reset", off its line.
  add('text', { x: Math.min(x(n), W - 52), y: 11, class: 'vp-race-small vp-race-bright', 'text-anchor': x(n) > W - 90 ? 'end' : 'middle' }, 'now');
  add('text', { x: W - 2, y: 11, class: 'vp-race-small vp-race-bright', 'text-anchor': 'end' }, 'at reset');
  // The three places at the right, kept a line apart and under "at reset".
  const spots = lines.map((l) => Math.max(y(l.ahead[rest]), top + 3));
  for (let i = 1; i < 3; i++) spots[i] = Math.max(spots[i], spots[i - 1] + 15);
  spots[2] = Math.min(spots[2], foot - 2);
  for (let i = 1; i >= 0; i--) spots[i] = Math.min(spots[i], spots[i + 1] - 15);
  lines.forEach(({ t }, i) => add('text', { x: W - 2, y: spots[i] + 4, class: `vp-race-place vp-race-of-${t.color}`, 'text-anchor': 'end' },
    ['1st', '2nd', '3rd'][i]));
  box.append(svg, popNote('Dotted: the likely path. Shade: where it may still go.'));
  vpRaceAnswers(box, race);
}

function vpRaceFinish(box, race) {
  const top = Math.max(...race.teams.map((t) => t.end));
  const bar = (className, vp, text) => {
    const el = vpRaceEl('span', className, text);
    el.style.width = `${vp / top * 100}%`;
    return el;
  };
  box.append(vpRaceEl('p', 'vp-race-lead', 'If the week goes on like this:'));
  race.teams.forEach((t, i) => box.append(vpRaceEl('div', 'vp-race-end',
    vpRaceEl('p', 'vp-race-line', vpRaceEl('span', `rank-badge rank-${i + 1}`, String(i + 1)), vpRaceName(t),
      vpRaceEl('b', 'vp-race-total', `~${t.end}`)),
    vpRaceEl('div', `vp-race-bar vp-race-of-${t.color}`, bar('vp-race-rest', t.end, ''), bar('vp-race-have', t.vp, String(t.vp))))));
  box.append(popNote(`Bright: VP now. Faded: what is still to come. Give or take ${Math.round(vpRaceMiss(race.n) / 5) * 5} VP per team.`));
}

// The two screens in the open window, over `box`: answers what fills it with a match. The tabs stay through every redraw,
// with the focus on them; `again` draws the match on show once more.
function showVpRace(popover, box, again) {
  popover.classList.add('vp-race');
  const screens = [['Path', vpRacePath], ['Finish', vpRaceFinish]];
  let shown = screens[0];
  const tabs = screens.map((screen) => {
    const tab = vpRaceEl('button', '', screen[0]);
    tab.type = 'button';
    tab.addEventListener('click', () => { shown = screen; mark(); again(); });
    return tab;
  });
  const mark = () => tabs.forEach((tab, i) => {
    tab.classList.toggle('is-on', screens[i] === shown);
    tab.setAttribute('aria-pressed', String(screens[i] === shown));
  });
  mark();
  popover.insertBefore(vpRaceEl('div', 'vp-race-tabs', ...tabs), box);

  return (into, match) => {
    if (typeof hlVpHolds !== 'function') {
      // The Highlights' box is off the page once their script is given up on (js/boot.js).
      into.append(popNote(document.getElementById('hlBox') ? 'Loading…' : "Couldn't load. Reload the page to try again."));
      return;
    }
    const race = vpRaceOf(match);
    if (!race) { into.append(popNote('No estimate for this week yet.')); return; }
    into.append(vpRaceEl('p', 'vp-race-left', `${race.rest} skirmish${race.rest === 1 ? '' : 'es'} left`));
    if (!race.teams) into.append(popNote('Too early to tell. Come back after the first day.'));
    else shown[1](into, race);
  };
}
