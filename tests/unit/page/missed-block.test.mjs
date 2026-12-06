// The map's "What happened" block as js/maps.js paintMissedNow draws it, run in Node: a summary raised by
// missedMatchOffered after a 12-minute pause, painted into the stand-in document (harness.mjs stubDom) and read back
// as the visitor gets it: the title, its badges, a row per map with its kills and chips (the pause is `gap`).
import test from 'node:test';
import assert from 'node:assert/strict';
import { MIN, clone, happened, stubDom, stubEl, FLIP_TO } from './harness.mjs';

const HERE = 'RedHome';
const OTHER = 'Center';

const all = (n, cls) => (n.kids || []).flatMap((k) => [...(typeof k.className === 'string' && k.className.split(' ').includes(cls) ? [k] : []), ...all(k, cls)]);
const one = (n, cls) => all(n, cls)[0] || null;
const words = (n) => (n.kids || []).filter((k) => !all({ kids: [k] }, 'wvw-missed-counts').length).map((k) => k.textContent).join('');

// `shape({ take, kill, before })` writes the gap into the body after: `take(type, k, { fromNeutral })` flips the first
// `k` camps, towers or keeps held by a side on map `type` (the first from Neutral with `fromNeutral`), `kill(type, n)`
// adds red kills on it. The flips are stamped 30 min ago, before the gap, or now with `flipNow`; `gap`: the pause.
function block(shape, { narrow = false, flipNow = false, gap = 12 * MIN, setup = () => {} } = {}) {
  const h = happened();
  const before = clone(h.M0);
  const m = clone(h.M0);
  const at = new Date(flipNow ? h.now : h.now - 30 * MIN).toISOString();
  const map = (body, type) => body.maps.find((x) => x.type === type);
  const taken = [];
  const take = (type, k, { fromNeutral = false } = {}) => {
    const held = map(m, type).objectives.filter((o) => ['Camp', 'Tower', 'Keep'].includes(o.type) && FLIP_TO[o.owner]).slice(0, k);
    assert.equal(held.length, k, `the state: ${k} objectives held on ${type}`);
    held.forEach((o, i) => {
      if (fromNeutral && i === 0) { map(before, type).objectives.find((x) => x.id === o.id).owner = 'Neutral'; o.owner = 'Red'; } else o.owner = FLIP_TO[o.owner];
      o.last_flipped = at;
      taken.push(o.id);
    });
  };
  const kill = (type, n) => { map(m, type).kills.red += n; m.kills.red += n; };
  shape({ take, kill });
  m.scores.red += 1;
  h.history();
  h.reset();
  h.lastOffer(30000);
  h.p.ctx.__kept = { match: before, at: h.now - gap };
  h.p.call('missedMatchOffered', m, h.p.ctx.__kept);
  stubDom(h.p);
  h.p.ctx.matchMedia = () => ({ matches: narrow, addEventListener() {} });
  const side = stubEl('div');
  const view = { matchId: h.id, side, type: HERE, goTo() {}, spot() {}, repaint() {} };
  setup(h.p, h.now);
  h.p.call('paintMissedNow', view);
  return { taken, box: side.kids[0] || null, read: () => read(side.kids[0]) };
}

function read(box) {
  const head = one(box, 'wvw-missed-head');
  return {
    open: box.classList.contains('is-open'),
    expanded: head.getAttribute('aria-expanded'),
    headTip: [head.title, head.getAttribute('title')],
    title: words(one(box, 'wvw-missed-title')),
    time: one(box, 'wvw-missed-time').textContent,
    badges: all(box, 'wvw-missed-count').map((b) => ({ cls: b.className, text: b.textContent, label: b.getAttribute('aria-label'),
      icon: b.kids[0].tagName === 'img' ? b.kids[0].src : b.kids[0].tagName })),
    rows: all(box, 'wvw-missed-row').map((r) => {
      const k = one(r, 'wvw-missed-kills');
      const more = one(r, 'wvw-chip-more');
      return { map: one(r, 'wvw-missed-mapname').dataset.map, other: r.className.split(' ').includes('is-other'),
        kills: k && k.textContent, killsLabel: k && k.getAttribute('aria-label'),
        chips: all(r, 'wvw-chip').filter((c) => c.dataset.obj).map((c) => c.dataset.obj),
        more: more && { text: more.textContent, label: more.getAttribute('aria-label') } };
    }),
    chips: all(box, 'wvw-chip').filter((c) => c.dataset.obj).map((c) => ({ id: c.dataset.obj, map: c.dataset.map, title: c.title,
      label: c.getAttribute('aria-label'), own: c.className.split(' ').find((x) => x.startsWith('own-')) })),
  };
}

test('paintMissedNow: a row per map in the tabs\' order, each with its kills and its chips; the map not open is quieter (js/maps.js)', () => {
  const b = block(({ take, kill }) => { take(HERE, 1); take(OTHER, 1); kill(HERE, 37); kill(OTHER, 15); });
  const r = b.read();
  assert.equal(r.open, true, 'open beside the map');
  assert.equal(r.expanded, 'true');
  assert.match(r.title, /^What happened · \S/);
  assert.deepEqual(r.rows.map(({ map, other, kills, chips }) => ({ map, other, kills, chips })), [
    { map: OTHER, other: true, kills: '15 kills', chips: [b.taken[1]] },
    { map: HERE, other: false, kills: '37 kills', chips: [b.taken[0]] },
  ]);
  assert.deepEqual(r.rows.map((x) => x.killsLabel), ['15 kills on EBG', '37 kills on Red BL']);
  assert.deepEqual(r.chips.map((c) => c.map), [OTHER, HERE]);
});

test('paintMissedNow: two badges after the title, the kills first, then the objectives, each with its icon and words; no tooltip on the title (js/maps.js)', () => {
  const r = block(({ take, kill }) => { take(HERE, 1); take(OTHER, 1); kill(HERE, 37); kill(OTHER, 15); }).read();
  assert.deepEqual(r.badges, [
    { cls: 'wvw-missed-count is-kills', text: '52', label: '52 kills', icon: 'assets/icons/Event_Swords.webp' },
    { cls: 'wvw-missed-count is-objectives', text: '2', label: '2 objectives changed hands', icon: 'svg' },
  ]);
  assert.deepEqual(r.headTip, ['', null], 'no tooltip on the title, as a property or an attribute');
});

test('paintMissedNow: objectives taken and no kills: the chip, no kills line, "1 objective" (js/maps.js)', () => {
  const b = block(({ take }) => take(HERE, 1));
  const r = b.read();
  assert.deepEqual(r.rows.map((x) => [x.kills, x.chips]), [[null, b.taken]]);
  assert.deepEqual(r.badges.map((x) => [x.text, x.label]), [['1', '1 objective changed hands']]);
});

test('paintMissedNow: one kill and nothing taken: "1 kill", singular, and no chip (js/maps.js)', () => {
  const r = block(({ kill }) => kill(HERE, 1)).read();
  assert.deepEqual(r.rows.map((x) => [x.kills, x.killsLabel, x.chips]), [['1 kill', '1 kill on Red BL', []]]);
  assert.deepEqual(r.badges.map((x) => [x.cls, x.label]), [['wvw-missed-count is-kills', '1 kill']]);
});

test('paintMissedNow: two kills: "2 kills", plural (js/maps.js)', () => {
  const r = block(({ take, kill }) => { take(HERE, 1); kill(HERE, 2); }).read();
  assert.deepEqual(r.rows.map((x) => [x.kills, x.killsLabel]), [['2 kills', '2 kills on Red BL']]);
  assert.equal(r.badges[0].label, '2 kills');
});

for (const [flips, shown, more] of [[4, 4, 0], [6, 4, 2]]) {
  test(`paintMissedNow: ${flips} objectives taken on one map: ${shown} chips${more ? `, a +${more} button` : ', no button'} (js/maps.js MISSED_CHIPS_WIDE)`, () => {
    const b = block(({ take }) => take(HERE, flips));
    const [row] = b.read().rows;
    assert.deepEqual(row.chips, b.taken.slice(0, shown));
    assert.deepEqual(row.more, more ? { text: `+${more}`, label: `Show ${more} more on Red BL` } : null);
  });
}

test('paintMissedNow: a chip says who took it from whom; taken from nobody, Neutral (js/maps.js missedChip)', () => {
  const b = block(({ take }) => take(HERE, 2, { fromNeutral: true }));
  const [first, second] = b.read().chips;
  const said = (c) => /^(.+) \(Red BL\): taken by (.+) from (.+)$/.exec(c.title);
  assert.equal(first.own, 'own-red');
  assert.equal(first.label, first.title);
  assert.equal(said(first)[3], 'Neutral', first.title);
  assert.notEqual(said(first)[2], 'Neutral', first.title);
  assert.notEqual(said(second)[3], 'Neutral', second.title);
  assert.notEqual(said(second)[2], said(second)[3], second.title);
});

test('paintMissedNow: flips just made and no reading of the old total: "since before HH:MM"; flips from before the gap: a range (js/maps.js)', () => {
  const now = block(({ take, kill }) => { take(HERE, 1); kill(HERE, 5); }, { flipNow: true }).read();
  assert.match(now.time, /^since before \d{1,2}:\d{2}/);
  const old = block(({ take, kill }) => { take(HERE, 1); kill(HERE, 5); }).read();
  assert.match(old.time, /^\d{1,2}:\d{2}.*–.*\d{1,2}:\d{2}/);
  assert.doesNotMatch(old.time, /since before/);
});

test('paintMissedNow: "since before HH:MM yesterday" when the start falls on the calendar day before the end (js/maps.js)', () => {
  // The visitor's calendar day turns `ago` before now (the hour is the machine's; only the day is moved).
  const midnight = (ago) => (p, now) => {
    const shift = Math.ceil((now - ago) / 86400000) * 86400000 - (now - ago);
    p.run(`Object.assign(Date.prototype, { getFullYear() { return new Date(this.getTime() + ${shift}).getUTCFullYear(); },
      getMonth() { return new Date(this.getTime() + ${shift}).getUTCMonth(); }, getDate() { return new Date(this.getTime() + ${shift}).getUTCDate(); } })`);
  };
  const across = (ago) => block(({ take, kill }) => { take(HERE, 1); kill(HERE, 5); }, { flipNow: true, setup: midnight(ago) }).read().time;
  assert.match(across(6 * MIN), /^since before \d{1,2}:\d{2}( \S+)? yesterday$/);
  assert.doesNotMatch(across(30 * MIN), /yesterday/, 'the start on the same day');
});

test('paintMissedNow: a summary over 2 h comes folded, the title and both badges alone; on a phone any summary does (js/maps.js)', () => {
  const shape = ({ take, kill }) => { take(HERE, 1); take(OTHER, 1); kill(HERE, 3); };
  for (const [what, b] of [['wide, over 2 h', block(shape, { flipNow: true, gap: 2 * 60 * MIN + 10 * MIN })], ['a phone, 12 min', block(shape, { narrow: true })]]) {
    const r = b.read();
    assert.equal(r.open, false, what);
    assert.equal(r.expanded, 'false', what);
    assert.deepEqual([r.rows, r.chips], [[], []], `${what}: no rows, no chips`);
    assert.deepEqual(r.badges.map((x) => x.label), ['3 kills', '2 objectives changed hands'], what);
  }
  const open = block(shape, { flipNow: true, gap: 2 * 60 * MIN }).read();
  assert.equal(open.open, true, 'control: exactly 2 h opens');
});
