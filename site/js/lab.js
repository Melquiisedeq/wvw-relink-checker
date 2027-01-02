// LAB (never merged): the Matchup window redesigned, its tab on next week, and four icons for its button. The page runs on the NA week of
// Dec 26 2026, its four tiers recorded whole, with the clock held at the moment picked: the preview has no /api.

// ---- The choices ------------------------------------------------------
const LAB_KEY = 'wvw-lab-v1';
const LAB_VERSION = 22430;       // bump when the defaults change: older saved choices are dropped
const LAB_ITEMS = [
  { type: 'radio', key: 'design', label: '1. Window', value: 'grid',
    options: { today: '0 Today', grid: '1 Grid', cards: '2 Team cards' } },
  { type: 'check', key: 'vp', label: '2. VP under each place', on: false },
  { type: 'check', key: 'steady', label: '3. Points in a skirmish', on: false },
  { type: 'radio', key: 'names', label: '4. Tab names', value: 'week',
    options: { week: 'This week | Next week', now: 'Now | Next' } },
  { type: 'check', key: 'relink', label: '5. Relink week (tab 2)', on: false },
  { type: 'radio', key: 'icon', label: '6. Icon', value: '1',
    options: { 1: '1 Binoculars', 2: '2 Sun and moon', 3: '3 Clipboard', 4: '4 Scales' } },
  { type: 'radio', key: 'moment', label: '7. Moment', value: 'end', reload: true,
    options: { start: '6', day: '12', mid: '42', end: '83 skirmishes' } },
  { type: 'radio', key: 'from', label: '8. Show from', value: '12',
    options: { 12: '12 (1 day)', 24: '24 (2 days)', 36: '36 (3 days)' } },
  { type: 'button', label: 'Open the window', run: () => { if (!activePopover) labOpen(); } },
];

function labReadPrefs() {
  const p = { open: false, tier: '1', tab: 'week' };
  for (const it of LAB_ITEMS) if ('key' in it) p[it.key] = it.type === 'check' ? !!it.on : it.value;
  try {
    const v = JSON.parse(localStorage.getItem(LAB_KEY) || 'null');
    if (!v || v.v !== LAB_VERSION) return p;
    if (/^[1-4]$/.test(v.tier)) p.tier = v.tier;
    if (v.tab === 'next') p.tab = v.tab;
    p.open = v.again === true;      // a moment picked reads the page again: the panel is still open
    for (const it of LAB_ITEMS) {
      if (it.type === 'check' && typeof v[it.key] === 'boolean') p[it.key] = v[it.key];
      if (it.type === 'radio' && Object.prototype.hasOwnProperty.call(it.options, v[it.key])) p[it.key] = v[it.key];
    }
  } catch { /* storage off or corrupt: the defaults */ }
  return p;
}
const labPrefs = labReadPrefs();
function labSave(more) {
  try { localStorage.setItem(LAB_KEY, JSON.stringify({ v: LAB_VERSION, ...labPrefs, ...more })); } catch { /* fine */ }
}
function labChanged(item) {
  const btn = activePopover && activeTrigger?.closest('.standing-match');
  if (btn) labPrefs.tier = btn.dataset.matchId.slice(2);
  labSave({ again: Boolean(item?.reload) });
  if (item?.reload) { location.reload(); return; }
  labPaintPanel();
  labPaintIcons();
  activePopover?.drawAgain?.();
}


// ---- The recording ----------------------------------------------------
const LAB_HOUR = 3600e3;
const LAB_START = Date.UTC(2026, 11, 26, 2);
// Finished skirmishes; the one after them is being played. The 84th never finishes on the page: its end is the reset.
const LAB_MOMENTS = { start: 6, day: 12, mid: 42, end: 83 };
const labRecord = (() => {
  if (typeof DecompressionStream !== 'function') return null; // the unit tests load every script without a browser
  const own = window.fetch.bind(window);
  const real = Date;
  const done = LAB_MOMENTS[labPrefs.moment];
  // The skirmish being played carries its last recorded points, so the clock stands at its last minutes.
  const begin = LAB_START + (done * 2 + 1) * LAB_HOUR + 52 * 60e3;
  const opened = performance.now();
  const now = () => Math.round(begin + Math.min(performance.now() - opened, 180e3));
  window.Date = new Proxy(real, {
    construct: (T, a) => (a.length ? new T(...a) : new T(now())),
    apply: () => new real(now()).toString(),
    get: (T, k) => (k === 'now' ? now : T[k]),
  });
  const file = own('lab/week.json.gz').then((r) => new Response(r.body.pipeThrough(new DecompressionStream('gzip'))).json());
  file.catch(() => {});
  const none = () => ({ red: 0, blue: 0, green: 0 });
  const sum = (list) => list.reduce((all, s) => { for (const c of COLORS) all[c] += s?.[c] || 0; return all; }, none());
  const back = LAB_START + 168 * LAB_HOUR - 8 * 60e3 - begin;
  const earlier = (at) => (at ? new real(Math.max(LAB_START, real.parse(at) - back)).toISOString() : at);
  // The week as it was at that moment. Who holds each objective is the end's, its hours moved back: it is not in the history.
  // The kills and deaths are the game's own at the end of the week; at the other moments none were recorded, and none are shown.
  const cut = (m) => {
    const skirmishes = m.skirmishes.slice(0, done + 1);
    const ended = labPrefs.moment === 'end';
    return {
      ...m,
      skirmishes,
      scores: sum(skirmishes.map((s) => s.scores)),
      victory_points: sum(skirmishes.slice(0, -1).map((s) => s.vp)),
      kills: ended ? sum(m.maps.map((map) => map.kills)) : none(),
      deaths: ended ? sum(m.maps.map((map) => map.deaths)) : none(),
      maps: m.maps.map((map) => ({
        ...map,
        ...(ended ? {} : { kills: none(), deaths: none() }),
        scores: sum(skirmishes.map((s) => s.map_scores.find((e) => e.type === map.type)?.scores)),
        objectives: map.objectives.map((o) => ({ ...o, last_flipped: earlier(o.last_flipped), claimed_at: earlier(o.claimed_at) })),
      })),
    };
  };
  const answer = (data, status = 200) => new Response(JSON.stringify(data), {
    status, headers: { 'content-type': 'application/json', date: new real(now()).toUTCString() } });
  window.fetch = async (input, init) => {
    const url = new URL(typeof input === 'string' ? input : input.url, location.href);
    if (url.hostname === 'api.guildwars2.com' && url.pathname === '/v2/wvw/matches') {
      const ids = url.searchParams.get('ids');
      const list = (await file).filter((m) => !ids || ids === 'all' || ids.split(',').includes(m.id)).map(cut);
      const one = url.searchParams.get('id');
      if (!one) return answer(url.search ? list : list.map((m) => m.id));
      const m = list.find((e) => e.id === one);
      return m ? answer(m) : answer({ text: 'no such id' }, 404);
    }
    // Our own API has the week of today, never that of the recording.
    if (url.origin === location.origin && url.pathname.startsWith('/api/')) return new Response('', { status: 404 });
    return own(input, init);
  };
  return true;
})();

// ---- The sums -----------------------------------------------------------
// A lead this small names nobody: under 5% of the leader's VP, or no more than one skirmish won instead of second would undo.
const LAB_EVEN = 0.05;
const LAB_DAY = ['morning', 'afternoon', 'evening', 'night'];
const LAB_NEXT_FROM = 36;
const LAB_CLOSE_VP = 50;

// "3–9 AM", "9 PM–3 AM".
function labRange(from, to) {
  const at = (t) => parseInt(t, 10) % 12;
  return `${from.slice(-2) === to.slice(-2) && at(from) < at(to) ? from.slice(0, -3) : from}–${to}`;
}

// The parts of the day in the order of the reader's day, each with the VP and the place of every team in it.
function labParts(match) {
  const done = match.skirmishes.slice(0, -1);
  const start = Math.round(Date.parse(match.start_time) / 3600000) * 3600000;
  const shift = new Date(start + done.length * HL_SKIRMISH_MS).getTimezoneOffset() * 60000;
  const parts = new Map();
  for (const sk of done) {
    const hour = new Date(start + (sk.id - 1) * HL_SKIRMISH_MS).getUTCHours();
    const [first, second] = SKIRMISH_VP[match.id.charAt(0)][hour / 2];
    const key = Math.floor(hour / MATCHUP_BLOCK_H);
    if (!parts.has(key)) {
      const from = key * MATCHUP_BLOCK_H * 3600000;
      const middle = ((from + 3 * 3600000 - shift) / 3600000 + 24) % 24;
      parts.set(key, {
        name: LAB_DAY[Math.floor(((middle + 24 - 4.75) % 24) / 6)],
        ends: [matchupHour(from, shift), matchupHour(from + MATCHUP_BLOCK_H * 3600000, shift)],
        vp: [0, 0, 0], pays: 0, n: 0, swap: 0,
      });
    }
    const part = parts.get(key);
    const vp = hlSkirmishVp(match, sk, sk.scores);
    COLORS.forEach((c, i) => { part.vp[i] += vp[c]; });
    part.pays += first;
    part.n++;
    part.swap += 2 * (first - second);
  }
  const list = [...parts.values()].sort((a, b) => LAB_DAY.indexOf(a.name) - LAB_DAY.indexOf(b.name));
  const most = Math.max(...list.map((p) => p.pays / p.n));
  for (const p of list) {
    p.most = p.pays / p.n === most && list.filter((o) => o.pays / o.n === most).length === 1;
    const top = Math.max(...p.vp);
    const even = (vp) => top - vp < top * LAB_EVEN || top - vp <= p.swap / p.n;
    const shared = p.vp.filter(even).length > 1;
    p.place = p.vp.map((vp) => (shared && even(vp) ? 0 : 1 + p.vp.filter((o) => o > vp).length));
  }
  return list;
}

function labJoin(list) {
  return list.length < 2 ? list.join('') : `${list.slice(0, -1).join(', ')} and ${list[list.length - 1]}`;
}

// Who wins which part of the day, read from the places of the table under it.
function labAnswer(parts, teams) {
  const wins = teams.map((team) => ({ team, at: parts.filter((p) => p.place[team.i] === 1).map((p) => p.name) }))
    .filter((w) => w.at.length).sort((a, b) => b.at.length - a.at.length);
  const even = parts.filter((p) => p.place.includes(0)).map((p) => p.name);
  const line = matchupEl('p', 'lab-answer');
  if (!wins.length) { line.append('Even all day. No team owns any part of it.'); return line; }
  wins.forEach(({ team, at }, k) => {
    line.append(k ? ', ' : '', matchupEl('b', team.className, team.name), k ? ' ' : ' wins ', at.length === 4 ? 'all day' : `the ${labJoin(at)}`);
  });
  line.append('.');
  if (even.length) line.append(even.length > 1 ? ' The rest of the day is even.' : ` The ${even[0]} is even.`);
  return line;
}

// The parts of `list` that touch, as one: "3 PM–3 AM".
function labHours(parts, pick) {
  const on = parts.map(pick);
  if (on.every(Boolean)) return 'all day';
  const runs = [];
  parts.forEach((p, k) => {
    if (!on[k] || on[(k + parts.length - 1) % parts.length]) return;
    let end = k;
    while (on[(end + 1) % parts.length]) end = (end + 1) % parts.length;
    runs.push(labRange(p.ends[0], parts[end].ends[1]));
  });
  return labJoin(runs);
}

function labTeamSays(parts, i) {
  const strong = labHours(parts, (p) => p.place[i] === 1);
  const weak = labHours(parts, (p) => p.place[i] === 3);
  if (strong && weak) return `Strong ${strong}, weak ${weak}`;
  if (strong) return strong === 'all day' ? 'Strong all day' : `Strong ${strong}, never last`;
  if (weak) return weak === 'all day' ? 'Weak all day' : `Weak ${weak}, steady the rest of the day`;
  return 'Steady all day';
}

// ---- This week ----------------------------------------------------------
const labPlace = (n) => ['Even', '1st', '2nd', '3rd'][n];

function labHead(part) {
  return matchupEl('div', 'lab-when', matchupEl('span', 'lab-most', part.most ? 'Most VP' : ''),
    matchupEl('b', '', part.name.charAt(0).toUpperCase() + part.name.slice(1)), labWhen(part));
}
function labWhen(part) {
  const text = labRange(...part.ends);
  const cut = text.indexOf('–') + 1;
  return matchupEl('span', 'lab-range', text.slice(0, cut), document.createElement('wbr'), text.slice(cut));
}
function labCell(part, i) {
  const cell = matchupEl('div', `lab-cell is-${part.place[i]}`, matchupEl('b', '', labPlace(part.place[i])));
  if (labPrefs.vp) cell.append(matchupEl('span', '', `${part.vp[i]} VP`));
  return cell;
}
function labSaid(parts, { name, i }) {
  return `${name}: ${parts.map((p) => `${p.name} ${labRange(...p.ends)}, ${labPlace(p.place[i])}${labPrefs.vp ? `, ${p.vp[i]} VP` : ''}`).join('; ')}`;
}
const labSpread = (s) => `Usually ${formatCompact(Math.round(s.typical))}, from ${formatCompact(s.worst)} to ${formatCompact(s.best)}`;
const labBlock = (title, note, ...inside) => matchupEl('section', 'lab-block', matchupEl('h4', '', title), ...(note ? [matchupEl('p', 'lab-small', note)] : []), ...inside);

function labGrid(of, parts, teams) {
  const most = Math.max(...of.close.teams.map((t) => t.of));
  const table = matchupEl('div', 'lab-grid', matchupEl('div', 'lab-cols', ...parts.map(labHead)),
    ...teams.map((team) => matchupEl('div', `lab-row ${team.className}`, matchupEl('div', 'lab-name', team.name),
      matchupDrawn(matchupEl('div', 'lab-cols', ...parts.map((p) => labCell(p, team.i))), labSaid(parts, team)))));
  const out = [matchupEl('section', 'lab-block', labAnswer(parts, teams), table,
    matchupEl('p', 'lab-small', `Ranked by the VP won in those hours, your local time. ${of.played} of ${WEEK_BLOCKS} skirmishes played.`))];
  out.push(labBlock('Close skirmishes', 'Each team\'s fights for 1st that ended nearly tied.', ...teams.map((team) => {
    const t = of.close.teams[team.i];
    const pips = matchupEl('div', 'lab-pips', ...Array.from({ length: t.of }, (_, k) => matchupEl('i', k < t.won ? 'is-won' : '')));
    pips.style.setProperty('--n', String(Math.max(most, 12)));
    pips.setAttribute('aria-hidden', 'true');
    return matchupEl('div', `lab-line ${team.className}`, matchupEl('span', 'lab-name', team.name),
      matchupEl('b', '', t.of ? `Won ${t.won} of ${t.of}` : 'None yet'), pips);
  })));
  if (labPrefs.steady) out.push(labBlock('Points in a skirmish', '', ...teams.map((team) => matchupEl('div', `lab-line lab-line--two ${team.className}`,
    matchupEl('span', 'lab-name', team.name), matchupEl('span', '', labSpread(of.spread[team.i]))))));
  return out;
}

function labCards(of, parts, teams) {
  const cards = teams.map((team) => {
    const t = of.close.teams[team.i];
    const card = matchupEl('section', `lab-card ${team.className}`, matchupEl('h4', '', team.name),
      matchupEl('p', '', labTeamSays(parts, team.i)),
      matchupDrawn(matchupEl('div', 'lab-cols', ...parts.map((p) => matchupEl('div', '', labCell(p, team.i), labWhen(p)))), labSaid(parts, team)),
      matchupEl('p', '', ...(t.of > 1 ? ['Won ', matchupEl('b', '', `${t.won} of its ${t.of}`), ' close skirmishes']
        : [t.of ? `${t.won ? 'Won' : 'Lost'} its only close skirmish` : 'No close skirmishes yet'])));
    if (labPrefs.steady) card.append(matchupEl('p', '', `Points in a skirmish: ${labSpread(of.spread[team.i]).replace('Usually', 'usually')}`));
    return card;
  });
  return [matchupEl('div', 'lab-cards', ...cards),
    matchupEl('p', 'lab-small', `Ranked by the VP won in those hours, your local time. Close = a fight for 1st that ended nearly tied. ${of.played} of ${WEEK_BLOCKS} skirmishes played.`)];
}

// ---- Next week ------------------------------------------------------------
// Where every team of the region would play, by the places of now (getRelinkMovement, js/panels.js); null with a tier missing.
function labMoves(match) {
  const region = match.id.charAt(0);
  const last = getMaxTierForRegion(region);
  if (!last) return null;
  const all = [];
  for (let tier = 1; tier <= last; tier++) {
    const id = `${region}-${tier}`;
    const m = id === match.id ? match : newestMatches.get(id)?.match || matchDataCache.get(id);
    if (!m) return null;
    const ranks = rankMatchByVictoryPoints(m);
    const list = [...COLORS].sort((a, b) => ranks[a] - ranks[b]).map((color, k) => {
      const { dir } = getRelinkMovement(k + 1, tier, last);
      const teamId = matchTeamId(m, color);
      return { m, color, tier, dir, rank: k + 1, to: tier + { up: -1, stay: 0, down: 1 }[dir], vp: m.victory_points[color],
        name: teamId ? getTeamName(teamId) : color };
    });
    // All the VP still to be won by which one team may gain on another.
    let left = 0;
    const start = Math.round(Date.parse(m.start_time) / 3600000);
    for (let n = m.skirmishes.length; n <= WEEK_BLOCKS; n++) {
      const [first, , third] = SKIRMISH_VP[region][((start + 2 * (n - 1)) % 24) / 2];
      left += first - third;
    }
    for (const t of list) {
      // The nearest team with another tier ahead of it: the two would trade places.
      t.rival = list.filter((o) => o.to !== t.to).sort((a, b) => Math.abs(a.vp - t.vp) - Math.abs(b.vp - t.vp))[0];
      t.gap = Math.abs(t.rival.vp - t.vp);
      t.locked = t.gap > left;
      t.tight = !t.locked && t.gap < LAB_CLOSE_VP;
    }
    all.push(...list);
  }
  return all;
}

// The week after: the one from above, or the top tier's first, is green; the one from below, or the last tier's third, red.
const labNextColor = (t) => ({ down: 'green', up: 'red', stay: ['green', 'blue', 'red'][t.rank - 1] }[t.dir]);

function labNextWeek(match) {
  const tier = Number(match.id.split('-')[1]);
  if (labPrefs.relink) {
    const at = match.id.charAt(0) === '1' ? relinkNA : relinkEU;
    const day = at ? `on ${new Date(at).toLocaleDateString('en-US', { month: 'short', day: 'numeric' })}` : 'at the next relink';
    return [labBlock(`Teams are reshuffled ${day}`, '', matchupEl('p', '', 'Guilds move to new teams, so this week says nothing about the next one.'))];
  }
  if (match.skirmishes.length - 1 < LAB_NEXT_FROM) {
    return [labBlock('Too early to tell', '', matchupEl('p', '', `Who plays in Tier ${tier} next week starts to show after day 3.`))];
  }
  const all = labMoves(match);
  if (!all) return [popNote('Waiting on the other tiers.')];
  const hours = (Date.now() - Date.parse(match.start_time)) / 3600000;
  const order = { green: 0, blue: 1, red: 2 };
  const coming = all.filter((t) => t.to === tier).sort((a, b) => order[labNextColor(a)] - order[labNextColor(b)]);
  let fought = false;
  const cards = coming.map((t) => {
    const from = { up: `▲ Up from Tier ${t.tier}`, down: `▼ Down from Tier ${t.tier}`, stay: `Stays in Tier ${tier}` }[t.dir];
    const card = matchupEl('section', `lab-card matchup-of-${labNextColor(t)}`, matchupEl('h4', '', t.name),
      matchupEl('p', 'lab-from', from, ...(t.locked ? [matchupEl('span', 'lab-pill', 'Locked in')] : []),
        ...(t.tight ? [matchupEl('span', 'lab-pill is-tight', 'Too close to call')] : [])));
    if (t.tight) card.append(matchupEl('p', 'lab-small', t.gap ? `${t.gap} VP from trading places with ${t.rival.name}.` : `Tied with ${t.rival.name} for this place.`));
    const [kills, deaths] = [t.m.kills?.[t.color], t.m.deaths?.[t.color]];
    if (kills && deaths) {
      fought = true;
      card.append(matchupEl('div', 'lab-stats',
        matchupEl('div', '', matchupEl('b', '', Math.round((kills + deaths) / hours).toLocaleString('en-US')), matchupEl('span', '', 'Fights per hour')),
        matchupEl('div', '', matchupEl('b', '', formatKd(kills, deaths)), matchupEl('span', '', 'K/D'))));
    }
    return card;
  });
  const leaving = all.filter((t) => t.tier === tier && t.to !== tier);
  return [
    matchupEl('section', 'lab-block', matchupEl('p', 'lab-answer', `If the week ended now, Tier ${tier} would be:`), matchupEl('div', 'lab-cards', ...cards),
      matchupEl('p', 'lab-small', `${fought ? 'Fights = kills + deaths, this week. ' : ''}Colors are next week's.`)),
    labBlock(`Leaving Tier ${tier}`, '', ...leaving.map((t) => matchupEl('p', '',
      matchupEl('b', `lab-name matchup-of-${t.color}`, t.name), t.dir === 'up' ? ` moves up to Tier ${t.to}` : ` moves down to Tier ${t.to}`))),
  ];
}

// ---- The window -----------------------------------------------------------
// In the place of showMatchup: "0 Today" is that one, whole.
function labShow(popover, again) {
  const today = showMatchup(popover);
  return (into, match) => {
    const own = labPrefs.design !== 'today';
    popover.classList.toggle('lab-new', own);
    const from = Number(labPrefs.from);
    const days = { 12: 'the first day', 24: 'two days', 36: 'three days' }[from];
    const early = `Too early to tell. Come back after ${days}.`;
    const of = typeof hlVpHolds === 'function' ? matchupOf(match) : null;
    const wait = Boolean(of) && (of.early || of.played < from);
    if (!own) {
      if (!wait) { today(into, match); return; }
      popover.classList.remove('matchup--full');
      into.append(popNote(early));
      return;
    }
    popover.classList.remove('matchup--full');
    if (!of) { today(into, match); return; }
    const names = labPrefs.names === 'now' ? ['Now', 'Next'] : ['This week', 'Next week'];
    const tabs = popTabs('matchup', 'Matchup', [['week', names[0]], ['next', names[1]]], labPrefs.tab, (name) => {
      labPrefs.tab = name;
      labSave();
      again();
      document.getElementById(`matchupTab-${name}`)?.focus({ preventScroll: true });
    });
    into.append(tabs.row, tabs.panel);
    tabs.panel.classList.add('lab-panel-in');
    if (labPrefs.tab === 'next') { tabs.panel.append(...labNextWeek(match)); return; }
    if (wait) { tabs.panel.append(popNote(early)); return; }
    const ranks = rankMatchByVictoryPoints(match);
    const teams = COLORS.map((color, i) => {
      const id = matchTeamId(match, color);
      return { i, name: id ? getTeamName(id) : color, className: `matchup-of-${color}`, rank: ranks[color] };
    }).sort((a, b) => a.rank - b.rank);
    tabs.panel.append(...(labPrefs.design === 'grid' ? labGrid : labCards)(of, labParts(match), teams));
  };
}

// ---- The icons, in the box of 12 by 10 of the tier's buttons ----------------
const LAB_ICONS = {
  1: 'M1.9 0h2.3v1.5h.5v1.8h2.6V1.5h.5V0h2.3v1.5h.4L12 6.6a2.7 2.7 0 1 1-5.2 1.1H5.2A2.7 2.7 0 1 1 0 6.6L1.5 1.5h.4z',
  2: 'M1.7 3.4a1.7 1.7 0 1 1 3.4 0a1.7 1.7 0 1 1-3.4 0zM2.95 0h.9v1h-.9zM0 2.95h1v.9H0zM2.95 5.8h.9v1h-.9zM5.8 2.95h1v.9h-1zM9.5 3.3a3.35 3.35 0 1 0 2.5 4.6A3.1 3.1 0 0 1 9.5 3.3z',
  3: 'M2 1h8v9H2zM3.1 2.5v6.4h5.8V2.5zM4 0h4v2.3H4zM4.2 4h3.6v.95H4.2zM4.2 6.2h3.6v.95H4.2z',
  4: 'M5.5 0h1v9h-1zM3.3 8.9h5.4V10H3.3zM2 1.2h8v.95H2zM1.95 1.6h.7L4.5 5.4h-.85L2.3 2.7.95 5.4H.1zM9.35 1.6h.7L11.9 5.4h-.85L9.7 2.7 8.35 5.4H7.5zM0 5.3h4.6a2.3 2.1 0 0 1-4.6 0zM7.4 5.3H12a2.3 2.1 0 0 1-4.6 0z',
};
function labIcon() { return LAB_ICONS[labPrefs.icon]; }
function labPaintIcons() {
  for (const path of document.querySelectorAll('.matchup-btn svg path')) path.setAttribute('d', labIcon());
}


// Opens the window of the tier last seen, so there is something to judge at once.
async function labOpen() {
  for (let i = 0; i < 100; i++) {
    const btn = document.querySelector(`.standing-match[data-match-id="1-${labPrefs.tier}"] .matchup-btn`);
    if (btn && typeof hlVpHolds === 'function') {
      btn.scrollIntoView({ block: 'center' });
      await new Promise((r) => setTimeout(r, 600));
      if (!activePopover) document.querySelector(`.standing-match[data-match-id="1-${labPrefs.tier}"] .matchup-btn`)?.click();
      return;
    }
    await new Promise((r) => setTimeout(r, 150));
  }
}

// ---- The panel --------------------------------------------------------
const labEl = (tag, cls, text) => {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text !== undefined) e.textContent = text;
  return e;
};

let labPanel = null;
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
  toggle.addEventListener('click', () => { labPrefs.open = !labPrefs.open; labPaintPanel(); });
  const body = labEl('div', 'lab-body');
  body.id = 'lab-body';
  for (const it of LAB_ITEMS) {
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
      c.addEventListener('change', () => { labPrefs[it.key] = c.checked; labChanged(it); });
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
        r.addEventListener('change', () => { if (r.checked) { labPrefs[it.key] = k; labChanged(it); } });
        rl.append(r, ` ${text}`);
        fs.appendChild(rl);
      }
      body.appendChild(fs);
    }
  }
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
  // The room the window leaves it on a phone (css/lab.css).
  if (labPanel.offsetHeight) document.documentElement.style.setProperty('--lab-h', `${labPanel.offsetHeight}px`);
}

labPanel = labBuildPanel();
labPaintPanel();
addEventListener('load', () => { labPaintPanel(); labOpen(); });
