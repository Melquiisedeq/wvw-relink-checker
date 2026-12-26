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
    says: [[/Last block\s*400/, false, 'a block cut off midway'], [/Last block\s*1,000/], [/63 of 84 finished/, true, 'the finished count'],
      [/stopped partway through block 64/, true, 'the text says the data stopped'], [/ArenaNet hasn't published/, false]],
  },
  'stalled: a body past the end of block 64 shows it finished': {
    blocks: [...Array(63).fill(1000), 400], at: 128 * H + 5 * MIN, now: 128.5 * H,
    says: [[/Last block\s*400/], [/64 of 84 finished/], [/stopped partway/, false]],
  },
  // Just after the turn the body is still the old one, but it rose minutes ago: the API running behind, not a stop.
  'a body that rose minutes ago, just after the turn, is not stalled': {
    blocks: [...Array(63).fill(1000), 400], at: 128 * H - MIN, now: 128 * H + 2 * MIN,
    says: [[/stopped partway/, false, 'no stop right after the turn'], [/ArenaNet hasn't published this block yet/],
      [/Last block\s*400/, true, 'the block that closed counts'], [/64 of 84 finished/]],
  },
  'a body 22 min old, just after the turn, is a real stop': {
    blocks: [...Array(63).fill(1000), 400], at: 128 * H - 20 * MIN, now: 128 * H + 2 * MIN,
    says: [[/stopped partway through block 64/]],
  },
  // The clock on the very turn into the body's last block, the body 20 min old: that block is the body's own, not
  // one the clock left behind, so nothing is cut.
  'the clock on the turn into the body\'s last block is not a stop': {
    blocks: [...Array(63).fill(1000), 400], at: 126 * H - 20 * MIN, now: 126 * H,
    says: [[/Last block\s*400/, true, 'the last entry stays'], [/64 of 84 finished/], [/stopped partway/, false]],
  },
  // Two finished blocks compare; one does not.
  'two finished blocks: average and peak': {
    blocks: [600, 1000, 300], at: 4 * H + 50 * MIN, now: 4 * H + 55 * MIN,
    says: [[/Last block\s*1,000\s*Average\s*800\s*Peak\s*1,000/], [/The chart shows finished blocks only\./]],
  },
  'one finished block: dashes, and no chart': {
    blocks: [600, 300], at: 2 * H + 50 * MIN, now: 2 * H + 55 * MIN,
    says: [[/Last block\s*600\s*Average\s*—\s*Peak\s*—/], [/Only one block done so far/], [/The chart shows finished blocks only/, false]],
  },
};
// The pace of the block being played divides by how far into it the body was, not by the clock: the clock 60 min
// into block 65, which holds 500 points (20 in a body from before it).
const PLAY = [...Array(64).fill(1000), 500];
const BLOCK = 128 * H;
const CLOCK = BLOCK + 60 * MIN;
for (const [name, at, says, blocks = PLAY] of [
  ['body 6 min behind: 500 at 54 of 120, exactly the margin: still "so far"', BLOCK + 54 * MIN,
    [[/on pace for\s*1,111/], [/500 so far · on pace/]]],
  ['body 10 min behind: the body\'s own minute', BLOCK + 50 * MIN, [[/500 by minute 50 · on pace for\s*1,200/]]],
  ['early and past the margin: the body\'s minute', BLOCK + 40 * MIN, [[/500 by minute 40 · too early to project/]]],
  ['the pace follows the minute shown, not the exact fraction', BLOCK + 48.4 * MIN, [[/500 by minute 48 · on pace for\s*1,250/]]],
  ['a second past the margin: its minute', CLOCK - 6 * MIN - 1000, [[/500 by minute 54 · on pace for/]]],
  ['body at 10 min: too early, never a division by a sliver', BLOCK + 10 * MIN, [[/too early to project/]]],
  ['a body from before the block is at its start: too early, not a low pace', BLOCK - 30 * MIN,
    [[/20 so far · too early to project/]], [...Array(64).fill(1000), 20]],
  ['a body ahead of the clock: capped at it', CLOCK + 30 * MIN, [[/so far · on pace for\s*1,000/]]],
  // No served body reaches it: every body the page keeps is stamped when it came.
  ['the score\'s time unknown: the clock\'s fraction', 0, [[/so far · on pace for\s*1,000/]]],
]) TREND[`pace: ${name}`] = { blocks, at, now: CLOCK, says: [...says, [/Block 65 playing · 60 of 120 min/]] };

// The projection starts at the page's LIVE_PROJECT_AFTER of the block, the clock on the body's time: at it, and a second before.
const PROJECT_AT = BLOCK + fresh().run('LIVE_PROJECT_AFTER') * 2 * H;
TREND['pace: exactly at the projection\'s start, it projects'] = { blocks: PLAY, at: PROJECT_AT, now: PROJECT_AT,
  says: [[/500 so far · on pace for/], [/too early to project/, false]] };
TREND['pace: a second before the projection\'s start, too early'] = { blocks: PLAY, at: PROJECT_AT - 1000, now: PROJECT_AT - 1000,
  says: [[/500 so far · too early to project/], [/on pace for/, false]] };

test('the skirmish trend: last block, stalled data, the finished count and the running block\'s pace (js/stat-popovers.js)', () => {
  for (const [name, c] of Object.entries(TREND)) {
    const out = trendText(c);
    for (const [re, has = true, why = ''] of c.says) {
      if (has) assert.match(out, re, `${name}: ${why}`);
      else assert.doesNotMatch(out, re, `${name}: ${why}`);
    }
  }
});

test('the notes: the skirmish score\'s, with the chart sentence only beside a chart, and Activity\'s (js/stat-popovers.js)', () => {
  const p = fresh();
  stubDom(p);
  const note = (fn, m) => {
    const pop = stubEl('div');
    p.call(fn, pop, 'Server', m, 'red');
    return pop.querySelectorAll('.activity-note').map((n) => n.textContent);
  };
  const skirmish = 'Skirmish score is the war score earned in a 2-hour block, from objectives taken, upgraded and defended, and from kills.';
  assert.deepEqual(note('renderSkirmishTrendPopoverContent', clone(matches[0])), [`${skirmish} The chart shows finished blocks only.`],
    'the recorded week has finished blocks');
  const start = p.clock.now - 3 * H;
  const one = { ...clone(matches[0]), start_time: new Date(start).toISOString(), end_time: new Date(start + 168 * H).toISOString(), skirmishes: [sk(600), sk(300)] };
  assert.deepEqual(note('renderSkirmishTrendPopoverContent', one), [skirmish], 'one finished block, no chart');
  assert.deepEqual(note('renderActivityInfoPopoverContent', clone(matches[0])),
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
