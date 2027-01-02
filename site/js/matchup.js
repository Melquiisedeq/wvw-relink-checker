'use strict';
// A tier's "Matchup" window, read with css/matchup.css on the first tap (openMatchup, js/panels.js): at what hours, in
// which skirmishes and how steadily each team does well. Finished skirmishes alone; the sums first, the drawing after.

// Three finished skirmishes in each part of the day.
const MATCHUP_EARLY = 12;
const MATCHUP_BLOCK_H = 6;
// A few close skirmishes say nothing of a team.
const MATCHUP_CLOSE_FEW = 8;

// "9 PM", as the week's blocks write it (blockHours, js/stat-popovers.js), on a clock `shift` ms behind UTC.
function matchupHour(ms, shift) {
  const d = new Date(ms - shift);
  const how = d.getUTCMinutes() ? { hour: 'numeric', minute: '2-digit' } : { hour: 'numeric' };
  return d.toLocaleTimeString('en-US', { ...how, timeZone: 'UTC' }).replace(/\s/g, '\u00a0');
}

// The numbers of the window, in the order of COLORS, or null with none to give. `early`: too few skirmishes to say anything.
function matchupOf(m) {
  if (!hlVpHolds(m)) return null;
  const done = m.skirmishes.slice(0, -1);   // the last one listed is being played
  const played = done.length;
  if (played < (typeof labFrom === 'function' ? labFrom() : MATCHUP_EARLY)) return { early: true }; // LAB (never merged)
  const start = Math.round(Date.parse(m.start_time) / 3600000) * 3600000;   // the hour hlSkirmishVp reads
  // One offset for the whole day, the last skirmish's: with each part's own, the day the clocks change has a gap.
  const shift = new Date(start + played * HL_SKIRMISH_MS).getTimezoneOffset() * 60000;
  const parts = new Map();
  const total = { all: 0, got: [0, 0, 0] };
  const close = { all: 0, teams: COLORS.map(() => ({ won: 0, of: 0 })) };
  for (const sk of done) {
    const at = start + (sk.id - 1) * HL_SKIRMISH_MS;
    const hour = new Date(at).getUTCHours();
    const [first, , third] = SKIRMISH_VP[m.id.charAt(0)][hour / 2];
    const vp = hlSkirmishVp(m, sk, sk.scores);
    const part = Math.floor(hour / MATCHUP_BLOCK_H);
    if (!parts.has(part)) parts.set(part, { all: 0, got: [0, 0, 0], pays: [] });
    const block = parts.get(part);
    block.pays.push(first);
    for (const sum of [block, total]) {
      sum.all += first - third;
      COLORS.forEach((c, i) => { sum.got[i] += vp[c] - third; });
    }
    const points = COLORS.map((c) => sk.scores[c]);
    const [top, second] = [...points].sort((a, b) => b - a);
    if (!top || second * 10 < top * 9) continue;
    close.all++;
    points.forEach((p, i) => {
      if (p < second) return;
      close.teams[i].of++;
      if (p === top) close.teams[i].won++;
    });
  }
  const percent = (sum) => sum.got.map((n) => Math.round(n / sum.all * 100));
  return {
    played,
    close,
    total: percent(total),
    blocks: [...parts].map(([part, block]) => {
      const from = part * MATCHUP_BLOCK_H * 3600000;
      return {
        from: matchupHour(from, shift),
        to: matchupHour(from + MATCHUP_BLOCK_H * 3600000, shift),
        pays: [...new Set([Math.min(...block.pays), Math.max(...block.pays)])].join('\u2013'),
        won: percent(block),
      };
    }),
    spread: COLORS.map((c) => {
      const s = done.map((sk) => sk.scores[c]).sort((a, b) => a - b);
      return { worst: s[0], typical: (s[(played - 1) >> 1] + s[played >> 1]) / 2, best: s[played - 1] };
    }),
  };
}

// One or two sentences on the team in place `i` of COLORS: the strongest good one and the strongest bad one, or the two
// strongest of the one kind it has. Never none: its lowest part of the day is either weak or not.
function matchupSays(of, i) {
  const won = of.blocks.map((b) => b.won[i]);
  const [high, low] = [Math.max(...won), Math.min(...won)];
  const hours = (n) => { const b = of.blocks[won.indexOf(n)]; return `${b.from}\u2013${b.to}`; };
  const close = of.close.teams[i];
  const rate = close.of >= MATCHUP_CLOSE_FEW ? close.won / close.of * 100 : 50;
  const good = [];
  const bad = [];
  if (high >= 60 && of.blocks.some((b) => b.won[i] === high && high === Math.max(...b.won))) good.push([high - 50, `Best ${hours(high)}: ${high}% VP won`]);
  if (rate >= 60) good.push([rate - 50, `Wins close skirmishes: ${close.won} of ${close.of}`]);
  if (low > 40) good.push([1, `No weak hours: ${low}% or more all day`]);
  else bad.push([50 - low, `Weakest ${hours(low)}: ${low}% VP won`]);
  if (rate <= 40) bad.push([50 - rate, `Loses close skirmishes: won ${close.won} of ${close.of}`]);
  const [pros, cons] = [good, bad].map((list, k) => list.sort((a, b) => b[0] - a[0]).map(([, text]) => ({ good: !k, text })));
  return pros.length && cons.length ? [pros[0], cons[0]] : [...pros, ...cons].slice(0, 2);
}

function matchupEl(tag, className, ...inside) {
  const el = document.createElement(tag);
  if (className) el.className = className;
  el.append(...inside);
  return el;
}

function matchupPart(name, title, note, ...inside) {
  return matchupEl('section', `matchup-${name}`, matchupEl('div', 'matchup-title', title), matchupEl('p', 'matchup-note', note), ...inside);
}

// What a drawing says, read out as one text.
function matchupDrawn(el, label) {
  el.setAttribute('role', 'img');
  el.setAttribute('aria-label', label);
  return el;
}

function matchupSaysPart(of, teams, match) {
  return matchupEl('section', 'matchup-says', ...teams.map(({ name, className }, i) => matchupEl('div', className,
    matchupEl('div', 'matchup-name', name),
    ...(typeof labSays === 'function' ? labSays : matchupSays)(of, i).map(({ good, text }) => { // LAB (never merged)
      const sign = matchupEl('i', good ? 'is-good' : 'is-bad', good ? '+' : '\u2212');
      sign.setAttribute('aria-hidden', 'true');
      return matchupEl('p', '', sign, matchupEl('span', '', text));
    }), ...(typeof labNext === 'function' ? labNext(match, COLORS[i]) : [])))); // LAB (never merged)
}

function matchupHoursPart(of, teams) {
  const totals = matchupEl('div', 'matchup-totals', ...teams.map(({ name, className }, i) => matchupEl('div', className,
    matchupEl('span', '', name), matchupEl('b', '', `${of.total[i]}%`))));
  const day = matchupEl('div', 'matchup-day', ...of.blocks.map((b) => {
    const top = Math.max(...b.won);
    const bars = matchupEl('div', 'matchup-bars', ...teams.map(({ className }, i) => {
      const bar = matchupEl('i', '');
      bar.style.height = `${b.won[i] * 1.35}px`;
      return matchupEl('div', `${className}${b.won[i] === top ? ' is-top' : ''}`, matchupEl('b', '', String(b.won[i])), bar);
    }));
    const said = `${b.from}\u2013${b.to}, ${b.pays} VP for 1st place: ${teams.map(({ name }, i) => `${name} ${b.won[i]}%`).join(', ')}`;
    return matchupDrawn(matchupEl('div', 'matchup-block', bars,
      matchupEl('b', 'matchup-when', `${b.from}\u2013`, document.createElement('br'), b.to), matchupEl('small', '', `${b.pays} VP`)), said);
  }));
  return matchupPart('hours', 'VP won, by time of day', '100% = always 1st, 0% = always last. In gray, the VP for 1st place.', totals, day);
}

function matchupClosePart(of, teams) {
  const { all, teams: each } = of.close;
  const title = 'Close skirmishes';
  if (!all) return matchupPart('close', title, `None of ${of.played} was decided by 10% or less.`);
  return matchupPart('close', title, `${all} of ${of.played} ${all === 1 ? 'was' : 'were'} decided by 10% or less. Wins when in the top two:`,
    ...teams.map(({ name, className }, i) => {
      const fill = matchupEl('i', '');
      fill.style.width = `${each[i].of ? each[i].won / each[i].of * 100 : 0}%`;
      return matchupEl('div', `matchup-row ${className}`, matchupEl('span', 'matchup-name', name),
        matchupEl('b', '', each[i].of ? `${each[i].won} of ${each[i].of}` : 'none yet'), matchupEl('div', 'matchup-track', fill));
    }));
}

function matchupSteadyPart(of, teams) {
  const scale = Math.ceil(Math.max(...of.spread.map((s) => s.best)) / 5000) * 5000;
  return matchupPart('steady', 'Steady or streaky', 'Points in a skirmish: worst, typical, best.', ...teams.map(({ name, className }, i) => {
    const marks = Object.entries(of.spread[i]).map(([kind, n]) => [kind, `${n / scale * 100}%`, formatCompact(Math.round(n))]);
    const line = matchupEl('div', 'matchup-line', matchupEl('i', ''), ...marks.map(([kind]) => matchupEl('u', `is-${kind}`)));
    const range = matchupEl('div', 'matchup-range', line, matchupEl('div', 'matchup-marks', ...marks.map(([kind, , text]) => matchupEl('span', `is-${kind}`, text))));
    for (const [kind, at] of marks) range.style.setProperty(`--${kind}`, at);
    return matchupEl('div', className, matchupEl('div', 'matchup-name', name),
      matchupDrawn(range, marks.map(([kind, , text]) => `${kind} ${text}`).join(', ')));
  }));
}

// Dresses the window and answers what fills its box with a match.
function showMatchup(popover) {
  popover.classList.add('matchup');
  return (into, match) => {
    const ready = typeof hlVpHolds === 'function';   // js/highlights.js comes after the page
    const of = ready ? matchupOf(match) : null;
    const full = Boolean(of) && !of.early;
    popover.classList.toggle('matchup--full', full);
    if (!ready) into.append(popNote(document.getElementById('hlBox') ? 'Loading\u2026' : "Couldn't load. Reload the page to try again."));
    else if (!of) into.append(popNote('No numbers for this week yet.'));
    else if (!full) into.append(popNote(typeof labEarly === 'function' ? labEarly() : 'Too early to tell. Come back after the first day.')); // LAB (never merged)
    if (!full) return;
    const teams = COLORS.map((color) => {
      const id = matchTeamId(match, color);
      return { name: id ? getTeamName(id) : color, className: `matchup-of-${color}` };
    });
    into.append(matchupEl('p', 'matchup-after', `After ${of.played} of ${WEEK_BLOCKS} skirmishes`),
      matchupEl('div', 'matchup-parts', (typeof labSaysPart === 'function' ? labSaysPart : (_, part) => part)(of, matchupSaysPart(of, teams, match)), // LAB (never merged)
        matchupHoursPart(of, teams), matchupClosePart(of, teams), matchupSteadyPart(of, teams)));
  };
}
