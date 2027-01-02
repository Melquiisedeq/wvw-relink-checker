'use strict';
// The Activity popover's "By hour" side: how much each team of the tier fights in each 2 hours of the day, from the
// skirmishes /api/fought keeps. Loaded on the first pick of its tab (renderActivityInfoPopoverContent).

const HOUR_MS = 3600000;
const DAY_BLOCKS = WEEK_BLOCKS / 7;
// The day is drawn from 08:00 UTC in every zone: no period below is cut at the chart's edge, only the hours' names change.
const HOURS_FROM = 8;
// [name, first hour, hours], the hours counted from HOURS_FROM.
const PERIODS = [['OCX', 0, 4], ['SEA', 4, 4], ['EU', 10, 5], ['NA', 16, 5]];
// A row counted for less than this says too little of an hour.
const LEAST_S = 3600;

// The 2 hours of the day a moment is in, 0 to 11 from HOURS_FROM.
const daySlot = (ms) => Math.floor((ms / HOUR_MS - HOURS_FROM) / 2) % DAY_BLOCKS;

// Kills + deaths an hour of each team, in COLORS order, in each 2 hours of the day: all that was counted over all the
// time it was counted in, which the game's API can cut short. null where no row is long enough (unknown is never drawn
// as 0). null for a match with less than a day of skirmishes counted.
function hoursOfWeek(match, answer) {
  if (!Array.isArray(answer?.matches)) throw new Error('fought: not the answer asked');
  const start = Date.parse(match.start_time);
  const found = answer.matches.find((m) => m?.id === match.id && m.start === start);
  // The Worker gives null for teams it was not told.
  const ours = found && (!found.teams || COLORS.every((c, i) => String(found.teams[i]) === matchTeamId(match, c)));
  const days = Array.from({ length: DAY_BLOCKS }, () => []);
  let rows = 0;
  for (const row of (ours ? found.skirmishes : [])) {
    if (!Array.isArray(row) || row.length < 9 || !row.every(Number.isFinite)) continue;
    const [skirmish, since, until, ...n] = row;
    rows++;
    if (until - since < LEAST_S) continue;
    days[daySlot(start + (skirmish - 1) * BLOCK_MS)].push([until - since, ...COLORS.map((_, i) => n[i] + n[i + 3])]);
  }
  if (rows < DAY_BLOCKS) return null;
  return days.map((all) => {
    const sum = (i) => all.reduce((a, row) => a + row[i], 0);
    return all.length ? COLORS.map((_, i) => Math.round(sum(i + 1) / sum(0) * 3600)) : null;
  });
}

// The start of a slot in the visitor's zone: "9 PM", or "9:30 PM" where the zone's offset gives minutes. One offset for
// the whole chart, today's: in a week the clocks change, two would name two slots alike.
function slotHour(slot, offsetMin = new Date().getTimezoneOffset()) {
  const at = new Date((HOURS_FROM + slot * 2) * HOUR_MS - offsetMin * 60000);
  return at.toLocaleTimeString('en-US', { hour: 'numeric', ...(at.getUTCMinutes() && { minute: '2-digit' }), timeZone: 'UTC' });
}

function hourEl(className, ...children) {
  const el = document.createElement('div');
  el.className = className;
  el.append(...children);
  return el;
}

function hourChart(match, hours) {
  const names = COLORS.map((c) => { const id = matchTeamId(match, c); return id ? getTeamName(id) : c; });
  const top = Math.max(1, ...hours.flat());
  const when = popCell('hour-when');
  const figures = names.map(() => popCell('hour-figure'));
  const columns = hours.map((values) => {
    const bars = hourEl('hour-bars', ...(values || []).map((n, i) => {
      const bar = popCell(`own-${COLORS[i]}`);
      bar.style.height = `${n / top * 100}%`;
      return bar;
    }));
    if (!values) bars.append('–');
    return hourEl('hour-col', bars);
  });
  const axis = hours.map((_, slot) => popCell('', slot % 3 ? '' : slotHour(slot).replace(/\s/, '').toLowerCase()));
  const periods = PERIODS.map(([name, from, long]) => {
    const el = popCell('', name);
    el.style.left = `${from / 24 * 100}%`;
    el.style.width = `calc(${long / 24 * 100}% - 1px)`;
    return el;
  });

  // The keyboard's and the screen reader's way in; the mouse and the finger pick on the columns, which lie over it.
  const range = Object.assign(document.createElement('input'), { type: 'range', className: 'hour-range', min: '1', max: String(DAY_BLOCKS) });
  range.setAttribute('aria-label', 'Hours to read');
  const pick = (slot) => {
    const said = `${slotHour(slot)}–${slotHour(slot + 1)}`;
    const counts = names.map((_, i) => (hours[slot] ? withCommas(hours[slot][i]) : '–'));
    when.textContent = said;
    figures.forEach((el, i) => { el.textContent = counts[i]; });
    columns.forEach((el, i) => el.classList.toggle('is-on', i === slot));
    range.value = String(slot + 1);
    range.setAttribute('aria-valuetext', `${said}: ${hours[slot] ? names.map((name, i) => `${name} ${counts[i]}`).join(', ') : 'no numbers'}`);
  };
  range.addEventListener('input', () => pick(Number(range.value) - 1));
  const plot = hourEl('hour-plot', range, ...columns);
  plot.addEventListener('click', (e) => {
    const slot = columns.findIndex((el) => el.contains(e.target));
    if (slot >= 0) pick(slot);
  });
  pick(daySlot(Date.now() - ownClockLead));

  return hourEl('by-hour',
    hourEl('hour-head', when, popCell('hour-hint', `${matchMedia('(hover: hover) and (pointer: fine)').matches ? 'click' : 'tap'} another hour`)),
    hourEl('hour-teams', ...names.map((name, i) => hourEl(`hour-team own-${COLORS[i]}`, popCell('hour-name', name), figures[i]))),
    plot, hourEl('hour-axis', ...axis), hourEl('hour-periods', ...periods),
    popNote('This week’s kills + deaths an hour, in your time.'));
}

// The browser keeps an answer for an hour, one that cannot be used too: the read after a failure goes past it.
let foughtCache = 'default';
// What the "By hour" tab shows of a match. When /api/fought fails it rejects with no error (lateSays, js/stat-popovers.js).
async function showByHour(match) {
  const cache = foughtCache;
  foughtCache = 'default';
  const hours = await fetchOwnApi(`/api/fought/${match.id[0]}`, cache).then((answer) => hoursOfWeek(match, answer))
    .catch((e) => { foughtCache = 'reload'; throw e instanceof ReferenceError ? e : undefined; });
  return hours ? hourChart(match, hours) : hintLine('Not enough numbers yet. The hours show up after a full day of the week.');
}
