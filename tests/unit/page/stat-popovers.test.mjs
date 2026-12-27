// The page's rules in js/stat-popovers.js, fed bodies from the e2e recording.
import test from 'node:test';
import assert from 'node:assert/strict';
import { matches, clone, fresh, MIN, stubDom, stubEl } from './harness.mjs';

test('skirmishProgress: block and fraction follow the clock, and stop at end_time (js/stat-popovers.js)', () => {
  const p = fresh();
  const base = matches[0];
  const start = Date.parse(base.start_time);
  const end = Date.parse(base.end_time);
  const at = (t, m = base) => { p.clock.now = t; return p.call('skirmishProgress', m); };
  assert.equal(at(start - 1), null, 'before the start');
  assert.deepEqual({ ...at(start) }, { index: 1, fraction: 0 });
  assert.deepEqual({ ...at(start + 3 * 3600000) }, { index: 2, fraction: 0.5 });
  const edge = at(start + 2 * 3600000 - 1);
  assert.equal(edge.index, 1, 'the block\'s last millisecond');
  assert.ok(edge.fraction > 0.999 && edge.fraction < 1);
  assert.deepEqual({ ...at(start + 2 * 3600000) }, { index: 2, fraction: 0 }, 'the turn itself');
  // A week over: the clock stops at end_time.
  const last = at(end);
  assert.deepEqual({ ...at(end + 5 * 24 * 3600000) }, { ...last });
  // The server's clock, not the device's: 5 minutes slow, a block's first minutes are not its end.
  const begin = Date.parse(base.start_time) + 4 * 3600000 + 2 * 60000;
  p.clock.now = begin - 5 * 60000;
  p.run('ownClockLead = -5 * 60000');
  const slow = p.call('skirmishProgress', base);
  assert.equal(slow.index, 3, 'a slow clock');
  assert.ok(Math.abs(slow.fraction - 1 / 60) < 1e-9, 'a slow clock');
  p.run('ownClockLead = 0');
  // An end that is not a date is ignored; a start that is not a date is no answer.
  const noEnd = clone(base);
  noEnd.end_time = 'garbage';
  assert.equal(at(start + 3600000, noEnd).index, 1);
  for (const bad of [undefined, null, 'garbage']) {
    const broken = clone(base);
    if (bad === undefined) delete broken.start_time; else broken.start_time = bad;
    assert.equal(at(start + 3600000, broken), null);
  }
});

// ---- The skirmish trend popover, read as its text (renderSkirmishTrendPopoverContent) -------------
// A stand-in document whose innerHTML keeps the text between the tags, as the popover's textContent reads it.
function textDom(p) {
  const doc = stubDom(p);
  const strip = (s) => {
    let out = '';
    for (let i = 0; i < s.length;) {
      const lt = s.indexOf('<', i);
      if (lt < 0) { out += s.slice(i); break; }
      out += s.slice(i, lt);
      const gt = s.indexOf('>', lt);
      i = gt < 0 ? s.length : gt + 1;
    }
    return out;
  };
  const html = (n) => Object.defineProperty(n, 'innerHTML', { set: (v) => { n.textContent = strip(String(v)); } });
  const make = doc.createElement;
  doc.createElement = (tag) => html(make(tag));
  doc.createElementNS = (ns, tag) => html(make(tag));
  return doc;
}

const H = 60 * MIN;
const sk = (n) => ({ scores: { red: n, blue: n, green: n } });

// Red's trend of match 1-1 served with `blocks`, its start `startAgo` before the recording: the page kept the body a
// point lower 10 s before `at` (ms from the start) and saw its score rise at `at`; the popover opens at `now`.
// `at: 0`: a score whose time the page does not know.
function trendText({ blocks, at, now, startAgo = 200 * H }) {
  const p = fresh();
  textDom(p);
  const start = p.clock.now - startAgo;
  const base = clone(matches.find((m) => m.id === '1-1'));
  const match = { ...base, start_time: new Date(start).toISOString(), end_time: new Date(start + 168 * H).toISOString(),
    skirmishes: blocks.map((b) => (typeof b === 'number' ? sk(b) : b)) };
  p.clock.now = start + (at || now) - 10e3;
  p.call('keepNewestMatch', { ...clone(match), scores: { ...match.scores, red: match.scores.red - 1 } });
  p.clock.now = start + (at || now);
  p.call('keepNewestMatch', clone(match));
  if (!at) p.run("newestMatches.get('1-1').at = 0");
  p.clock.now = start + now;
  const pop = stubEl('div');
  p.call('renderSkirmishTrendPopoverContent', pop, 'Server', clone(match), 'red');
  return pop.textContent;
}

// Each case: the blocks, the score's time and the clock's from the match's start, and what the text says ([regex, has, why]).
const TREND = {
  // The clock a block ahead of the body: 63 whole blocks of 1,000 and a 64th of 400, the clock 30 min into block 65.
  // Body time before the end of block 64 (the API froze mid-block): 400 is not "Last block", the average ignores it
  // and the text says the data stopped. Body time after it: 400 is a finished block.
  'stalled: a block cut off midway is not the last block': {
    blocks: [...Array(63).fill(1000), 400], at: 128 * H - 40 * MIN, now: 128.5 * H,
    says: [[/Last block\s*400/, false, 'a block cut off midway'], [/Last block\s*1,000/], [/63 of 84 blocks/, true, 'the finished count'],
      [/stopped partway through block 64/, true, 'the text says the data stopped'], [/ArenaNet hasn't published/, false]],
  },
  'stalled: a body past the end of block 64 shows it finished': {
    blocks: [...Array(63).fill(1000), 400], at: 128 * H + 5 * MIN, now: 128.5 * H,
    says: [[/Last block\s*400/], [/64 of 84 blocks/], [/stopped partway/, false]],
  },
  // Just after the turn the body is still the old one, but it rose minutes ago: the API running behind, not a stop.
  'a body that rose minutes ago, just after the turn, is not stalled': {
    blocks: [...Array(63).fill(1000), 400], at: 128 * H - MIN, now: 128 * H + 2 * MIN,
    says: [[/stopped partway/, false, 'no stop right after the turn'], [/ArenaNet hasn't published this block yet/],
      [/Last block\s*400/, true, 'the block that closed counts'], [/64 of 84 blocks/]],
  },
  'a body 22 min old, just after the turn, is a real stop': {
    blocks: [...Array(63).fill(1000), 400], at: 128 * H - 20 * MIN, now: 128 * H + 2 * MIN,
    says: [[/stopped partway through block 64/]],
  },
  // The clock on the very turn into the body's last block, the body 20 min old: that block is the body's own, not
  // one the clock left behind, so nothing is cut.
  'the clock on the turn into the body\'s last block is not a stop': {
    blocks: [...Array(63).fill(1000), 400], at: 126 * H - 20 * MIN, now: 126 * H,
    says: [[/Last block\s*400/, true, 'the last entry stays'], [/64 of 84 blocks/], [/stopped partway/, false]],
  },
  // Two finished blocks compare; one does not.
  'two finished blocks: average and peak': {
    blocks: [600, 1000, 300], at: 4 * H + 50 * MIN, now: 4 * H + 55 * MIN,
    says: [[/Last block\s*1,000\s*Average\s*800\s*Peak\s*1,000/]],
  },
  'one finished block: dashes, and no chart': {
    blocks: [600, 300], at: 2 * H + 50 * MIN, now: 2 * H + 55 * MIN,
    says: [[/Last block\s*600\s*Average\s*—\s*Peak\s*—/], [/Only one block done so far/], [/of 84 blocks/, false], [/Average per block/, false]],
  },
};
// The block being played: the clock 60 min into block 65, which holds 500 points. The body's own minute is told only
// when the body is more than 6 min behind.
const PLAY = [...Array(64).fill(1000), 500];
const BLOCK = 128 * H;
const CLOCK = BLOCK + 60 * MIN;
for (const [name, at, says] of [
  ['a body exactly at the margin: no minute', CLOCK - 6 * MIN, [[/by minute/, false]]],
  ['a body a second past the margin: its minute', CLOCK - 6 * MIN - 1000, [[/Points by minute 54/]]],
  ['a body from before the block has no minute of it', BLOCK - 90 * MIN, [[/by minute/, false]]],
  // No served body reaches it: every body the page keeps is stamped when it came.
  ['the score\'s time unknown: no minute', 0, [[/by minute/, false]]],
]) TREND[`playing: ${name}`] = { blocks: PLAY, at, now: CLOCK, says: [...says, [/Block 65 playing\s*60 min left/]] };
TREND['playing: the last seconds are still a minute'] = { blocks: PLAY, at: BLOCK + 2 * H - 5000, now: BLOCK + 2 * H - 5000,
  says: [[/Block 65 playing\s*1 min left/]] };
TREND['playing: the first block of the week'] = { blocks: [500], at: 30 * MIN, now: 30 * MIN,
  says: [[/First block of the week is still being played/], [/Block 1 playing\s*90 min left/], [/Last block/, false]] };
TREND['the week over: every block finished, none playing'] = { blocks: Array(84).fill(1000), at: 168 * H, now: 170 * H,
  says: [[/84 of 84 blocks/], [/playing/, false]] };

test('the skirmish trend: last block, stalled data, the finished count and the block being played (js/stat-popovers.js)', () => {
  for (const [name, c] of Object.entries(TREND)) {
    const out = trendText(c);
    for (const [re, has = true, why = ''] of c.says) {
      if (has) assert.match(out, re, `${name}: ${why}`);
      else assert.doesNotMatch(out, re, `${name}: ${why}`);
    }
  }
});

test('the skirmish chart\'s scale ends at the first round step at or above the peak (js/stat-popovers.js)', () => {
  const p = fresh();
  for (const [peak, step, top] of [[0, 1000, 1000], [1, 1000, 1000], [4000, 1000, 4000], [4001, 2000, 6000],
    [9771, 5000, 10000], [10000, 5000, 10000], [20001, 10000, 30000], [40001, 20000, 60000]]) {
    assert.deepEqual({ ...p.call('trendAxis', peak) }, { step, top }, `peak ${peak}`);
  }
});

test('a block\'s day and hours, in the visitor\'s zone, with minutes only where the zone gives some (js/stat-popovers.js)', () => {
  const p = fresh();
  const start = Date.parse('2026-10-17T02:00:00Z'); // a Saturday
  const was = process.env.TZ;
  const said = (zone, index) => {
    process.env.TZ = zone;
    return p.call('blockHours', start, index).replace(/\s/g, ' ');
  };
  try {
    assert.equal(said('America/New_York', 0), 'Fri 10 PM–12 AM');
    assert.equal(said('America/New_York', 65), 'Thu 8 AM–10 AM');
    assert.equal(said('Asia/Kolkata', 0), 'Sat 7:30 AM–9:30 AM');
  } finally {
    if (was === undefined) delete process.env.TZ; else process.env.TZ = was;
  }
});

test('a day begins at the visitor\'s midnight, also across a clock change (js/stat-popovers.js)', () => {
  const p = fresh();
  const start = Date.parse('2026-10-31T02:00:00Z');
  const was = process.env.TZ;
  const marks = (zone, count) => {
    process.env.TZ = zone;
    return Array.from(p.call('dayMarks', start, count), (d) => `${d.name} ${d.at}`);
  };
  try {
    assert.deepEqual(marks('America/New_York', 26), ['Fri 0', 'Sat 1', 'Sun 13', 'Mon 25.5'], 'the clock goes back on Sunday');
    assert.deepEqual(marks('Asia/Kolkata', 12), ['Sat 0', 'Sun 8.25']);
    assert.deepEqual(marks('America/New_York', 1), ['Fri 0'], 'a midnight at the end is the next block\'s');
  } finally {
    if (was === undefined) delete process.env.TZ; else process.env.TZ = was;
  }
});

test('the block being played ranks the sides by points, each bar against the first (js/stat-popovers.js)', () => {
  const p = fresh();
  stubDom(p);
  const race = (scores) => {
    const start = p.clock.now - H;
    const match = { ...clone(matches[0]), start_time: new Date(start).toISOString(), end_time: new Date(start + 168 * H).toISOString(),
      skirmishes: [{ scores }] };
    const pop = stubEl('div');
    p.call('renderSkirmishTrendPopoverContent', pop, 'Server', match, 'red');
    for (const n of pop.querySelectorAll('.trend-race-name')) assert.equal(n.title, n.textContent, 'a cut name, whole');
    return pop.querySelectorAll('.trend-race').map((row) => [row.querySelector('.trend-race-val').textContent,
      row.querySelectorAll('.pop-bar-fill')[0].style.width, row.className.includes('is-mine')]);
  };
  assert.deepEqual(race({ red: 500, blue: 1000, green: 250 }), [['1,000', '100%', false], ['500', '50%', true], ['250', '25%', false]]);
  assert.deepEqual(race({ red: 0, blue: 0, green: 0 }).map((x) => x[1]), ['0%', '0%', '0%'], 'before the first point');
});

test('the week by map: the side\'s points on each map and their share, or no table (js/stat-popovers.js)', () => {
  const p = fresh();
  stubDom(p);
  const week = (maps) => {
    const pop = stubEl('div');
    p.call('renderSkirmishTrendPopoverContent', pop, 'Server', { ...clone(matches[0]), maps }, 'red');
    const cells = (sel) => pop.querySelectorAll('.pop-bar-row').flatMap((r) => r.querySelectorAll(sel).map((n) => n.textContent));
    return { points: cells('.pop-bar-value'), shares: cells('.pop-bar-pct').filter(Boolean),
      bars: pop.querySelectorAll('.pop-bar-row').flatMap((r) => r.querySelectorAll('.pop-bar-fill')).map((b) => b.style.width) };
  };
  const map = (type, red) => ({ type, scores: { red, blue: 9000, green: 9000 } });
  const four = [map('RedHome', 100), map('Center', 600), map('BlueHome', 0), map('GreenHome', 300)];
  assert.deepEqual(week(four), { points: ['600', '300', '0', '100', '1,000'], shares: ['60%', '30%', '0%', '10%'],
    bars: ['100%', '50%', '0%', `${(100 / 600) * 100}%`] });
  const none = { points: [], shares: [], bars: [] };
  assert.deepEqual(week(four.map((m) => map(m.type, 0))), none, 'no points yet');
  assert.deepEqual(week(four.slice(1)), none, 'a map missing');
  assert.deepEqual(week([...four.slice(1), { type: 'RedHome' }]), none, 'a map without scores');
  assert.deepEqual(week(undefined), none, 'no maps');
});

test('Activity\'s note (js/stat-popovers.js)', () => {
  const p = fresh();
  stubDom(p);
  const pop = stubEl('div');
  p.call('renderActivityInfoPopoverContent', pop, 'Server', clone(matches[0]), 'red');
  assert.deepEqual(pop.querySelectorAll('.activity-note').map((n) => n.textContent),
    ['Activity is kills + deaths this week — how much fighting there was, not who won it; the K/D beside it says that.']);
});

test('the K/D by map: each map\'s kills, their total, and the K/D coloured as written (js/stat-popovers.js)', () => {
  const p = fresh();
  stubDom(p);
  const shown = (kills, deaths) => {
    const match = { ...clone(matches[0]), maps: ['Center', 'GreenHome', 'BlueHome', 'RedHome']
      .map((type, i) => ({ type, kills: { red: kills[i] }, deaths: { red: deaths[i] } })) };
    const pop = stubEl('div');
    p.call('renderMapKdPopoverContent', pop, 'Server', match, 'red');
    const [total, , kd] = pop.querySelectorAll('.pop-figure');
    return {
      total: total.querySelector('.pop-figure-value').textContent,
      tone: kd.className.replace('pop-figure', '').trim(),
      maps: pop.querySelectorAll('.pop-kd-row').map((r) => r.querySelector('.pop-kd-kills').innerHTML.replace(/^.*>/s, '')),
      ratios: pop.querySelectorAll('.pop-kd-row').map((r) => r.querySelector('.pop-kd-ratio').className.replace('pop-bar-pct ', '')),
    };
  };
  const { ratios: _, ...ahead } = shown([40, 30, 20, 10], [10, 10, 10, 10]);
  assert.deepEqual(ahead, { total: '100', tone: 'pop-figure--good', maps: ['40', '30', '20', '10'] });
  assert.equal(shown([10, 10, 10, 10], [40, 30, 20, 10]).tone, 'pop-figure--bad');
  assert.equal(shown([10, 20, 30, 40], [40, 30, 20, 10]).tone, '', 'level');
  assert.equal(shown([1, 2, 3, 4], [0, 0, 0, 0]).tone, '', 'no deaths, no ratio');
  const near = shown([999, 1001, 900, 1100], [1000, 1000, 1000, 1000]);
  assert.deepEqual(near.ratios, ['pop-kd-ratio', 'pop-kd-ratio', 'pop-kd-ratio kd-bad', 'pop-kd-ratio kd-good'], 'a map written 1.00');
  assert.equal(shown([999, 0, 0, 0], [1000, 0, 0, 0]).tone, '', 'a total written 1.00');
});

test('the skirmish trend\'s legend names each side by its team (js/stat-popovers.js)', () => {
  const p = fresh();
  stubDom(p);
  const match = clone(matches[0]);
  const pop = stubEl('div');
  p.call('renderSkirmishTrendPopoverContent', pop, 'Server', match, 'red');
  const items = pop.querySelectorAll('.trend-legend-item');
  assert.equal(items.length, 3);
  for (const [i, color] of ['red', 'blue', 'green'].entries()) {
    const name = p.call('getTeamName', p.call('matchTeamId', match, color));
    assert.ok(items[i].textContent.startsWith(name), `${color}: ${items[i].textContent}`);
  }
});

test('Activity against the tier: each bar is the side\'s share of the busiest one (js/stat-popovers.js, js/popover-parts.js)', () => {
  const p = fresh();
  stubDom(p);
  const pop = stubEl('div');
  const match = { ...clone(matches[0]), kills: { red: 20, blue: 5, green: 0 }, deaths: { red: 10, blue: 10, green: 0 } };
  p.call('renderActivityInfoPopoverContent', pop, 'Server', match, 'red');
  assert.deepEqual(pop.querySelectorAll('.pop-bar-fill').map((n) => n.style.width), ['100%', '50%', '0%']);
});

test('K/D by map and Activity open on the newest body and follow it under the same header; a minute redraws nothing (js/stat-popovers.js)', () => {
  const START = Date.parse(matches[0].start_time);
  // The recorded week with `more` kills of red on every map and in all.
  const body = (more) => {
    const m = clone(matches[0]);
    m.kills.red += 4 * more;
    for (const map of m.maps) map.kills.red += more;
    return m;
  };
  const red = (more) => (body(more).kills.red).toLocaleString('en-US');
  for (const build of ['buildMapKdButton', 'buildActivityInfoButton']) {
    const p = fresh();
    p.clock.now = START + 3 * 3600000;
    stubDom(p);
    let moves = 0;
    p.set('positionPopover', () => { moves++; });
    const timers = [];
    p.ctx.setInterval = (f) => timers.push(f);
    const btn = p.call(build, 'Server', body(0), 'red');
    p.call('keepNewestMatch', body(1000));
    btn.on.click({ stopPropagation() {} });
    const popover = p.run('activePopover');
    const kills = () => popover.querySelector('.pop-figure-value').textContent;
    assert.equal(kills(), red(1000), `${build}: opens on the body in hand`);

    const close = popover.querySelector('.info-popover-close');
    Object.defineProperty(popover, 'offsetHeight', { get: () => popover.textContent.length });
    moves = 0;
    p.call('offerLate', [body(2000000)]);
    assert.equal(kills(), red(2000000), `${build}: follows`);
    assert.equal(popover.querySelectorAll('.pop-figure').length, 3, `${build}: drawn once`);
    assert.equal(popover.querySelector('.info-popover-close'), close, `${build}: the same × keeps its focus`);
    assert.equal(moves, 1, `${build}: placed again for its new height`);

    const figures = popover.querySelector('.pop-figures');
    p.clock.now += 2 * 60000;
    for (const tick of timers) tick();
    assert.equal(popover.querySelector('.pop-figures'), figures, `${build}: a minute redraws nothing`);
  }
});
