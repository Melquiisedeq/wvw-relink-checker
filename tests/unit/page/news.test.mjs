// The rules of js/news.js, run in Node without a browser: what a line of /api/notes becomes, and which links are kept.
import test from 'node:test';
import assert from 'node:assert/strict';
import { fresh, clone, loadPage, recordedAt } from './harness.mjs';

const WIKI = 'https://wiki.guildwars2.com/wiki/';
const DAY = 864e5;
const MONTH_NAMES = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const MIN = 60000;
const row = (text, type, extra = {}) => ({ day: '2026-11-16', update: 'Update - November 16, 2026', section: 'World vs. World', sub: '', text, type, page: WIKI + 'Game_updates/2026-11-16', link: null, ...extra });

test('newsWikiHref: only a page of the wiki on its own host, rebuilt from its parts (js/news.js)', () => {
  const p = fresh();
  const href = (s) => p.call('newsWikiHref', s);
  assert.equal(href(WIKI + 'Stonemist_Castle#Notes'), WIKI + 'Stonemist_Castle#Notes');
  assert.equal(href(WIKI + 'Gate?x=1'), WIKI + 'Gate', 'the query is dropped');
  assert.equal(href('https://wiki.guildwars2.com@evil.example/wiki/Gate'), '');
  assert.equal(href('https://wiki.guildwars2.com.evil.example/wiki/Gate'), '');
  assert.equal(href('https://user@wiki.guildwars2.com/wiki/Gate'), WIKI + 'Gate', 'a userinfo does not survive');
  assert.equal(href('http://wiki.guildwars2.com/wiki/Gate'), '');
  assert.equal(href('https://wiki.guildwars2.com/other/Gate'), '');
  assert.equal(href('javascript:alert(1)'), '');
  assert.equal(href('//evil.example/wiki/Gate'), '');
  assert.equal(href(null), '');
  assert.equal(href(WIKI + 'x'.repeat(300)), '');
});

test('newsRead: lines out of shape are left out, the rest keep their kind (js/news.js)', () => {
  const p = fresh();
  const read = (notes) => clone(p.call('newsRead', { notes }));
  assert.deepEqual(read(null), []);
  assert.deepEqual(read([null, 7, 'x', { day: 'yesterday', text: 'x' }, { day: '2026-11-16', text: '' }, { day: '2026-11-16', text: 5 }]), []);
  const kinds = read([row('A rule.', 'wvw_rule'), row('Fixed it.', 'bug'), row('Gone: Reduced the cooldown from 5 to 4 seconds.', 'nerf'),
    row('Up: Increased the damage from 1 to 2.', 'buff'), row('Neutral thing.', 'neutral'), row('Unsure thing.', null), row('Odd.', 'surprise')]).map((i) => i.kind);
  assert.deepEqual(kinds, ['rule', 'fix', 'nerf', 'buff', '', '', '']);
});

test('newsItem: a rule that replaces a Borderlands map is a map; a value change is read as before and after (js/news.js)', () => {
  const p = fresh();
  const [map, nerf] = clone(p.call('newsRead', { notes: [
    row('The new Example Borderlands map has replaced the Seared Borderlands map in WvW! The beta will run until December 9.', 'wvw_rule'),
    row('Blazing Barrage: Reduced the power coefficient from 1.1 to 0.935 in WvW only.', 'nerf', { sub: 'Tempest' }),
  ] }));
  assert.equal(map.kind, 'map');
  assert.equal(map.until, Date.UTC(2026, 11, 9, 12));
  assert.deepEqual([nerf.before, nerf.after, nerf.desc, nerf.only, nerf.prof, nerf.name], ['1.1', '0.935', 'Power coefficient', true, 'Elementalist', 'Blazing Barrage']);
});

test('newsItem: a value split by mode is read as before and after in WvW, never the PvE one; not one value in WvW, the whole sentence (js/news.js)', () => {
  const p = fresh();
  const read = (text, type) => clone(p.call('newsItem', row(text, type)));
  const values = {
    'Reduced the cooldown from 8 seconds to 6 seconds in PvE and from 12 seconds to 10 seconds in WvW and PvP.': ['12 s', '10 s', 'Cooldown'],
    'Reduced the cooldown from 8 to 6 in PvE only, from 14 to 12 in PvP, and from 12 to 10 in WvW.': ['12', '10', 'Cooldown'],
    'Reduced the cooldown from 45 to 40 in PvP and WvW and from 30 to 25 in PvE.': ['45', '40', 'Cooldown'],
  };
  for (const [text, want] of Object.entries(values)) {
    const it = read(`Some Skill: ${text}`, 'nerf');
    assert.deepEqual([it.before, it.after, it.desc], want, text);
  }
  const whole = [
    'Increased the cooldown from 25 seconds to 30 seconds and reduced the blur duration from 2 seconds to 1 second in WvW only.',
    'Reduced the cooldown from 8 to 6 in PvE and from 14 to 12 in PvP.',
    'Reduced the cooldown from 8 to 6 in PvE and from 14 to 12 in PvP and from 12 to 10 in WvW and from 9 to 8 in WvW.',
    'Reduced the cooldown from 8 to 6 in PvE. Reduced the damage from 2 to 1 in WvW.',
    'Reduced the damage from 3 to 2 and the cooldown from 8 to 6 in PvE.',
  ];
  for (const text of whole) {
    const it = read(`Some Skill: ${text}`, 'nerf');
    assert.deepEqual([it.before, it.after, it.desc], ['', '', text], text);
  }
});

test('newsGroup: three rows of one update\'s value table are one line, two stay two (js/news.js)', () => {
  const p = fresh();
  const rows = (n) => Array.from({ length: n }, (_, i) => row(`Keep ${i}: 250 → 100 (T0)`, 'wvw_rule'));
  assert.equal(p.call('newsRead', { notes: rows(3) }).length, 1);
  assert.equal(p.call('newsRead', { notes: rows(3) })[0].name, 'Point values');
  assert.equal(p.call('newsRead', { notes: rows(2) }).length, 2, 'two rows are two lines, none lost');
  assert.equal(p.call('newsRead', { notes: [...rows(3), row('Fixed it.', 'bug'), ...rows(3)] }).length, 3);
});

test('newsItem: an "until" date before the note is the next year\'s (js/news.js)', () => {
  const p = fresh();
  const [dec, nov] = clone(p.call('newsRead', { notes: [
    row('The beta will run until January 6.', 'wvw_rule', { day: '2026-12-20' }),
    row('The beta will run until December 9.', 'wvw_rule', { day: '2026-11-20' }),
  ] }));
  assert.equal(dec.until, Date.UTC(2027, 0, 6, 12));
  assert.equal(nov.until, Date.UTC(2026, 11, 9, 12));
  const [past] = clone(p.call('newsRead', { notes: [row('The beta will run until November 18.', 'wvw_rule', { day: '2026-11-20' })] }));
  assert.equal(past.until, Date.UTC(2026, 10, 18, 12), 'two days back is past, not a year ahead');
});

test('newsRead: the map\'s title takes the beta end from the line of its update that has it, and that line is not kept (js/news.js)', () => {
  const p = fresh();
  const title = row('New WvW Borderlands map beta event begins.', 'event', { section: '' });
  const dated = row('The new Seared Borderlands map has replaced the Alpine and Desert Borderlands maps in WvW! The beta for this new map will run until December 8. Please note.', 'event', { link: WIKI + 'Seared_Borderlands' });
  const out = clone(p.call('newsRead', { notes: [title, dated, row('Player kills: 5 → 6 (defending)', 'wvw_rule')] }));
  assert.deepEqual(out.map((i) => i.kind), ['map', 'rule']);
  assert.equal(out[0].text, title.text);
  assert.equal(out[0].until, Date.UTC(2026, 11, 8, 12));
  // The date of another update, or none, leaves both lines as they are.
  const other = clone(p.call('newsRead', { notes: [title, { ...dated, update: 'Update - November 3, 2026' }] }));
  assert.deepEqual(other.map((i) => i.until), [0, Date.UTC(2026, 11, 8, 12)]);
  const none = clone(p.call('newsRead', { notes: [title, { ...dated, text: 'The new Seared Borderlands map has replaced the Alpine Borderlands map in WvW!' }] }));
  assert.deepEqual(none.map((i) => i.until), [0, 0]);
  // A dated map line alone is unchanged.
  const alone = clone(p.call('newsRead', { notes: [dated] }));
  assert.deepEqual(alone.map((i) => i.until), [Date.UTC(2026, 11, 8, 12)]);
  // Two titles without a date: the first takes it, the second stays as it is.
  const two = clone(p.call('newsRead', { notes: [title, { ...title, text: 'Another new WvW Borderlands map note.' }, dated] }));
  assert.deepEqual(two.map((i) => [i.text, i.until]), [[title.text, Date.UTC(2026, 11, 8, 12)], ['Another new WvW Borderlands map note.', 0]]);
});

// An element that keeps its text, children, class and attributes: what the panel's parts say is read back.
function el(tag) {
  const n = {
    tagName: tag, kids: [], className: '', attrs: {},
    append(...xs) { for (const x of xs) n.kids.push(typeof x === 'string' ? { textContent: x, kids: [], className: '' } : x); },
    appendChild(x) { n.append(x); return x; },
    setAttribute(k, v) { n.attrs[k] = String(v); }, getAttribute(k) { return n.attrs[k] ?? null; },
    addEventListener() {},
    // Only `.class`, the one selector the tests ask.
    querySelectorAll: (sel) => n.kids.flatMap((k) => [...(k.className.split(' ').includes(sel.slice(1)) ? [k] : []),
      ...(k.querySelectorAll ? k.querySelectorAll(sel) : [])]),
    querySelector: (sel) => n.querySelectorAll(sel)[0] || null,
  };
  Object.defineProperty(n, 'textContent', {
    get: () => n.kids.map((k) => k.textContent).join(''),
    set: (v) => { n.kids = [{ textContent: String(v), kids: [], className: '' }]; },
  });
  return n;
}
const drawn = () => { const p = fresh(); p.ctx.document = { createElement: el, createElementNS: (ns, tag) => el(tag) }; return p; };
const plain = (x) => JSON.parse(JSON.stringify(x));
// A line `ago` days before the page's now, as the Worker serves it.
const dated = (p, ago, text, type, extra = {}) => {
  const day = new Date(p.clock.now - ago * DAY).toISOString().slice(0, 10);
  return row(text, type, { day, update: `Update - ${day}`, ...extra });
};

test('newsItem: each type\'s kind and tag, the hotfix only when it is true, and a text of up to 400 characters (js/news.js)', () => {
  const p = drawn();
  const items = p.call('newsRead', { notes: [row('A match reward.', 'reward'), row('A festival.', 'event'), row('Fixed it.', 'bug', { hotfix: true }),
    row('Hot gates.', 'wvw_rule', { hotfix: 'yes' }), row('Odd camps.', 'wvw_rule', { hotfix: 1 }), row('Up: Increased the damage from 1 to 2.', 'buff'),
    row('Down: Reduced the damage from 2 to 1.', 'nerf')] });
  const lines = [...items].map((i) => [i.kind, i.hotfix, p.call('newsLine', i).textContent]);
  assert.deepEqual(plain(lines), [['reward', false, 'Reward'], ['event', false, 'Event'],
    ['fix', true, 'FixHotfix · wiki'], ['rule', false, 'Rule'], ['rule', false, 'Rule'], ['buff', false, '▲ BuffUp1→2'], ['nerf', false, '▼ NerfDown2→1']]);
  const read = (text) => p.call('newsRead', { notes: [row(text, 'wvw_rule')] }).length;
  assert.equal(read('x'.repeat(400)), 1);
  assert.equal(read('x'.repeat(401)), 0);
});

test('newsShown: WvW keeps the map, event, rule and reward and what is for WvW only, never a fix; Fixes only the fixes; All all (js/news.js)', () => {
  const p = fresh();
  const items = [['map'], ['event'], ['rule'], ['reward'], ['buff', true], ['buff'], ['nerf', true], ['fix'], ['fix', true], [''], ['', true]]
    .map(([kind, only = false]) => ({ kind, only, text: `${kind || 'none'}${only ? ' only' : ''}` }));
  const shown = (filter) => { p.set('newsFilter', filter); return plain(p.call('newsShown', items).map((i) => i.text)); };
  assert.deepEqual(shown('wvw'), ['map', 'event', 'rule', 'reward', 'buff only', 'nerf only', 'none only']);
  assert.deepEqual(shown('fix'), ['fix', 'fix only']);
  assert.deepEqual(shown('all'), items.map((i) => i.text));
});

test('the stored filter opens the panel on it; a stored value that is no filter opens WvW (js/news.js)', () => {
  const opened = (v) => loadPage(recordedAt, { storage: v === undefined ? {} : { 'wvw-relink-checker:news-filter': v } }).run('newsFilter');
  assert.deepEqual([undefined, 'all', 'fix', 'wvw'].map(opened), ['wvw', 'all', 'fix', 'wvw']);
  for (const odd of ['toString', '', 'ALL', '{"all":1}', 'constructor']) assert.equal(opened(odd), 'wvw', JSON.stringify(odd));
});

test('newsLeadOf: the newest map, event or rule of the last 45 days, the map before the event before the rule on one day; a fix never (js/news.js)', () => {
  const p = fresh();
  const lead = (...rows) => { const l = p.call('newsLeadOf', p.call('newsRead', { notes: rows })); return l ? l.text : null; };
  const map = (ago) => dated(p, ago, 'The new Example Borderlands map has replaced the Seared Borderlands map in WvW!', 'wvw_rule');
  const event = (ago) => dated(p, ago, 'The Example Festival is on in WvW.', 'event');
  const rule = (ago) => dated(p, ago, 'Keep waypoints now stay open for 30 seconds.', 'wvw_rule');
  const fix = (ago) => dated(p, ago, 'Fixed a bug with the gates.', 'bug', { hotfix: true });
  assert.equal(lead(event(1), fix(0)), 'The Example Festival is on in WvW.');
  assert.equal(lead(fix(0)), null, 'a hotfix alone is never a lead');
  assert.equal(lead(dated(p, 0, 'Up: Increased the damage from 1 to 2.', 'buff'), dated(p, 0, 'A reward.', 'reward')), null);
  assert.equal(lead(rule(1), event(1), map(1)), map(1).text);
  assert.equal(lead(rule(1), event(1)), event(1).text);
  assert.equal(lead(map(2), rule(1)), rule(1).text, 'the newest first, whatever its kind');
  // The 45 days, from the line's noon (UTC).
  const at = Date.UTC(2026, 10, 16, 12);
  const one = row('The Example Festival is on in WvW.', 'event');
  p.clock.now = at + 45 * DAY - 1;
  assert.equal(lead(one), one.text);
  p.clock.now = at + 45 * DAY;
  assert.equal(lead(one), null);
});

test('newsSpan and the pill: minutes under an hour, hours and minutes under a day, then days and hours; "Event" or "Beta" (js/news.js)', () => {
  const p = fresh();
  const span = (ms) => p.call('newsSpan', ms);
  assert.deepEqual([30e3, 59 * MIN, 60 * MIN, 24 * 60 * MIN - 1, 24 * 60 * MIN, 50 * 60 * MIN + 5 * MIN].map(span), ['1 min', '59 min', '1h 0m', '23h 59m', '1d 0h', '2d 2h']);
  const until = p.clock.now + 2 * 60 * MIN;
  assert.equal(p.call('newsPillText', { kind: 'event', until }), 'Event ends in 2h 0m');
  assert.equal(p.call('newsPillText', { kind: 'map', until }), 'Beta ends in 2h 0m');
  assert.equal(p.call('newsPillText', { kind: 'rule', until }), 'Beta ends in 2h 0m');
});

test('newsLead: a lone value row is titled with its before and after; a map, its first sentence over the second and the countdown (js/news.js)', () => {
  const p = drawn();
  const lead = (r) => {
    const box = p.call('newsLead', p.call('newsRead', { notes: [r] })[0]);
    return plain(['.news-dt', '.news-lead-title', '.news-lead-line', '.news-pill'].map((c) => box.querySelector(c)?.textContent ?? null));
  };
  const day = new Date(p.clock.now - 3 * DAY).toISOString().slice(0, 10);
  const dt = p.call('newsDay', Date.parse(`${day}T12:00:00Z`));
  assert.deepEqual(lead(dated(p, 3, 'Keep captures: 250 → 100 (T0)', 'wvw_rule')), [`${dt} · Rule change`, 'Keep captures: 250 → 100 (T0)', null, null]);
  const end = new Date(p.clock.now + 3 * DAY);
  const until = `${['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'][end.getUTCMonth()]} ${end.getUTCDate()}`;
  const [, title, line, pill] = lead(dated(p, 3, `The new Example Borderlands map has replaced the Seared Borderlands map in WvW! The beta will run until ${until}.`, 'wvw_rule'));
  assert.deepEqual([title, line], ['The new Example Borderlands map has replaced the Seared Borderlands map in WvW', `The beta will run until ${until}.`]);
  assert.match(pill, /^Beta ends in \dd \d+h$/);
});

test('newsRead: the beta event of a map\'s own update is left out beside the map; a festival of that update and an event of another stay (js/news.js)', () => {
  const p = fresh();
  const map = row('The new Example Borderlands map has replaced the Seared Borderlands map in WvW!', 'event');
  const out = p.call('newsRead', { notes: [map, row('The Example Borderlands beta event begins.', 'event'), row('A new map for the Mists.', 'event'),
    row('The Mists Festival gives every guild a banner.', 'event'), row('The Other Festival returns to the Mists.', 'event', { update: 'Update - November 3, 2026' }),
    row('The Borderlands beta event begins.', 'event', { update: 'Update - November 3, 2026' })] });
  assert.deepEqual(plain(out.map((i) => [i.kind, i.text])), [['map', map.text], ['event', 'The Mists Festival gives every guild a banner.'],
    ['event', 'The Other Festival returns to the Mists.'], ['event', 'The Borderlands beta event begins.']]);
});

test('newsRead: notes that are not a list are no lines (js/news.js)', () => {
  const p = fresh();
  for (const notes of ['abc', {}, { length: 2, 0: row('A rule.', 'wvw_rule') }, 7, null]) {
    assert.deepEqual(plain(p.call('newsRead', { notes })), [], JSON.stringify(notes));
  }
  for (const body of [null, 'x', [], 5]) assert.deepEqual(plain(p.call('newsRead', body)), [], JSON.stringify(body));
});

test('startNews: a failed, unreadable, empty or misshapen answer makes no panel; a good one makes it once (js/news.js)', async () => {
  const answers = [
    ['a server error', () => new Response('{"error":"down"}', { status: 503 }), 0],
    ['not JSON', () => new Response('<html>', { status: 200 }), 0],
    ['no notes', () => new Response('{"v":"","wiki":0,"notes":[]}'), 0],
    ['lines out of shape', () => new Response('{"v":"x","wiki":0,"notes":[{"day":"yesterday","text":"x"},null,7,{"day":"2026-01-01","text":""}]}'), 0],
    ['the network down', () => Promise.reject(new TypeError('Failed to fetch')), 0],
    ['a line', () => new Response(JSON.stringify({ v: 'x', wiki: 0, notes: [row('A rule.', 'wvw_rule')] })), 1],
  ];
  for (const [what, answer, mounts] of answers) {
    const p = fresh();
    const asked = [];
    p.ctx.AbortController = AbortController;
    p.ctx.fetch = (url) => { asked.push(url); return answer(); };
    p.run('var __mounts = 0; newsMount = () => { __mounts += 1; }');
    await p.run('startNews()');
    assert.deepEqual(asked, ['/api/notes'], what);
    assert.equal(p.run('__mounts'), mounts, what);
    assert.equal(p.run('newsItems.length'), mounts, what);
  }
});

test('newsTick: the pill follows the minute; a date past redraws the panel and stops the timer; a hidden tab does nothing (js/news.js)', () => {
  const p = fresh();
  const pill = { textContent: 'old' };
  p.ctx.__items = [{ kind: 'map', at: p.clock.now - DAY, until: p.clock.now + 2 * 60 * MIN, text: 'x' }];
  p.ctx.__pill = pill;
  p.run(`newsItems = __items; newsPainted = 1; newsTimer = 7; var __paints = 0; var __cleared = [];
    newsPaint = () => { __paints += 1; }; clearInterval = (t) => { __cleared.push(t); };
    newsPanel = { querySelector: (s) => (s === '.news-pill' ? __pill : null), querySelectorAll: () => [] };
    document = { hidden: false, activeElement: null }`);
  const state = () => plain(p.run('[__paints, __cleared, newsTimer]'));
  p.clock.now += MIN;
  p.call('newsTick');
  assert.equal(pill.textContent, 'Beta ends in 1h 59m');
  assert.deepEqual(state(), [0, [], 7]);
  p.run('document.hidden = true');
  p.clock.now += 3 * 60 * MIN;
  p.call('newsTick');
  assert.deepEqual([pill.textContent, ...state()], ['Beta ends in 1h 59m', 0, [], 7], 'hidden: nothing');
  p.run('document.hidden = false');
  p.call('newsTick');
  assert.deepEqual(state(), [1, [7], 0], 'the beta over: drawn again, the timer stopped');
});

const days = (box) => box.querySelectorAll('.news-d').length;
const said = (box) => box.querySelectorAll('.news-r').map((r) => r.textContent);

// newsItems read from the notes `notes(p)` makes, the filter set to `filter` when given.
function timelinePage(notes, filter) {
  const p = drawn();
  if (filter) p.set('newsFilter', filter);
  p.ctx.__notes = notes(p);
  p.set('newsItems', p.call('newsRead', { notes: p.ctx.__notes }));
  return p;
}

test('newsTimeline: two lines a day, of two kinds when the day has them', () => {
  const p = timelinePage((q) => [dated(q, 2, 'Keep waypoints now stay open.', 'wvw_rule'), dated(q, 2, 'Gates now hold longer.', 'wvw_rule'),
    dated(q, 2, 'A match reward.', 'reward')]);
  const lines = said(p.call('newsTimeline', p.run('newsItems'), 3));
  assert.equal(lines.length, 2);
  assert.match(lines[0], /Keep waypoints/);
  assert.match(lines[1], /A match reward/);
});

test('newsTimeline: a day with one kind shows its two best', () => {
  const p = timelinePage((q) => [dated(q, 2, 'Keep waypoints now stay open.', 'wvw_rule'), dated(q, 2, 'Gates now hold longer.', 'wvw_rule'),
    dated(q, 2, 'Camps now give more.', 'wvw_rule')]);
  assert.equal(said(p.call('newsTimeline', p.run('newsItems'), 3)).length, 2);
});

test('newsTimeline: the same day and month a year apart are two days, the older one labelled with its year', () => {
  const p = timelinePage((q) => [dated(q, 365, 'Old rule: kept.', 'wvw_rule'), dated(q, 0, 'Fixed a bug with the gates.', 'bug')], 'all');
  const box = p.call('newsTimeline', p.run('newsItems'), 3);
  const now = new Date(p.clock.now);
  const old = new Date(p.clock.now - 365 * DAY);
  const label = (d) => p.call('newsDay', d.getTime());
  assert.equal(days(box), 2);
  assert.deepEqual(box.querySelectorAll('.news-dt').map((e) => e.textContent), [`${label(now)} · Update ↗`, `${label(old)} ${old.getUTCFullYear()} · Update ↗`]);
  assert.match(said(box)[0], /Fixed a bug with the gates/);
  assert.match(said(box)[1], /Old rule/);
});

test('newsTimeline: a day carries its year only when it is not this year, at the turn of the year too', () => {
  const p = timelinePage(() => [], 'all');
  const at = (y, m, d, h) => Date.UTC(y, m, d, h);
  const labels = (now) => {
    p.clock.now = now;
    const box = p.call('newsTimeline', [{ at: at(2026, 11, 31, 12), kind: 'bug', text: 'Fixed it.' }, { at: at(2027, 0, 1, 0), kind: 'bug', text: 'Fixed that.' }], 3);
    return box.querySelectorAll('.news-dt').map((e) => e.textContent);
  };
  assert.deepEqual(labels(at(2027, 0, 1, 1)), ['1 Jan', '31 Dec 2026']);
  assert.deepEqual(labels(at(2026, 11, 31, 23)), ['1 Jan 2027', '31 Dec']);
});

test('the news panel shows 3 days, or 2 when a lead takes the top', () => {
  const rewards = (q) => [1, 2, 3, 4].map((n) => dated(q, n + 50, `Reward ${n}.`, 'reward'));
  const flat = timelinePage(rewards);
  assert.equal(days(flat.call('newsBuild')), 3);
  const led = timelinePage((q) => [...rewards(q), dated(q, 1, 'Keep waypoints now stay open.', 'wvw_rule')]);
  assert.equal(days(led.call('newsBuild')), 2);
});

test('newsRead: the rows of two updates\' value tables are two lines, not one', () => {
  const p = fresh();
  const rows = (update) => Array.from({ length: 3 }, (_, i) => row(`Keep ${i}: 250 → 100 (T0)`, 'wvw_rule', { update }));
  const out = p.call('newsRead', { notes: [...rows('Update - November 3, 2026'), ...rows('Update - November 16, 2026')] });
  assert.equal(out.length, 2);
  assert.match(out[0].desc, /^3 values changed/);
  assert.match(out[1].desc, /^3 values changed/);
});

test('newsRead: the beta event of a map\'s update is left out when it says "beta" alone', () => {
  const p = fresh();
  const map = row('The new Example Borderlands map has replaced the Seared Borderlands map in WvW!', 'event');
  const out = p.call('newsRead', { notes: [map, row('The beta starts on Tuesday.', 'event'), row('A guild banner is given.', 'event')] });
  assert.deepEqual([...out].map((i) => i.text), [map.text, 'A guild banner is given.']);
});

test('newsItem: the notes\' page is kept only when it is a page of the wiki, rebuilt from its parts; any other host, scheme or none is no page (js/news.js)', () => {
  const p = fresh();
  const page = (extra) => clone(p.call('newsRead', { notes: [row('Gates now hold longer.', 'wvw_rule', extra)] }))[0].page;
  assert.equal(page({}), WIKI + 'Game_updates/2026-11-16');
  assert.equal(page({ page: WIKI + 'Game_updates/2026-11-16?x=1' }), WIKI + 'Game_updates/2026-11-16');
  assert.equal(page({ page: 'https://evil.example/wiki/Game_updates/2026-11-16' }), '');
});

test('newsTimeline: a day with a page of notes is a link to it, named by the whole day; a day with none stays text (js/news.js)', () => {
  const p = timelinePage((q) => [dated(q, 2, 'Keep waypoints now stay open.', 'wvw_rule', { page: WIKI + 'Game_updates/2026-11-10' }),
    dated(q, 5, 'Gates now hold longer.', 'wvw_rule', { page: 'https://evil.example/wiki/x' })]);
  const box = p.call('newsTimeline', p.run('newsItems'), 3);
  const heads = box.querySelectorAll('.news-d');
  assert.equal(heads.length, 2);
  const [link] = heads[0].querySelectorAll('.news-dl');
  const at = p.clock.now - 2 * DAY;
  assert.equal(link.href, WIKI + 'Game_updates/2026-11-10');
  assert.equal(link.target, '_blank');
  assert.equal(link.rel, 'noopener');
  assert.equal(link.textContent, `${p.call('newsDay', at)} · Update ↗`);
  const spelled = (t) => `${new Date(t).getUTCDate()} ${MONTH_NAMES[new Date(t).getUTCMonth()]}, game update notes`;
  assert.equal(link.getAttribute('aria-label'), spelled(at));
  assert.equal(p.call('newsDayLink', Date.UTC(2026, 8, 29, 12), WIKI + 'Game_updates/2026-09-29', '29 Sep').getAttribute('aria-label'), '29 September, game update notes');
  assert.equal(heads[1].querySelectorAll('.news-dl').length, 0, 'no page, no link');
  assert.equal(heads[1].textContent, p.call('newsDay', p.clock.now - 5 * DAY));
});

test('newsBuild: when the lead and the timeline start on one day, the lead carries the day\'s link and the day has no heading; its lines stay (js/news.js)', () => {
  const notes = (q) => [dated(q, 1, 'Keep waypoints now stay open.', 'wvw_rule'), dated(q, 1, 'Gates now hold longer.', 'wvw_rule'),
    dated(q, 1, 'Fixed a bug with the gates.', 'bug'), dated(q, 4, 'A match reward.', 'reward')];
  const p = timelinePage(notes);
  const box = p.call('newsBuild');
  const lead = box.querySelectorAll('.news-dt-link');
  assert.equal(lead.length, 1);
  assert.equal(lead[0].querySelectorAll('.news-dl')[0].textContent, 'Update ↗');
  assert.equal(lead[0].querySelectorAll('.news-dl')[0].getAttribute('aria-label'), `${new Date(p.clock.now - DAY).getUTCDate()} ${MONTH_NAMES[new Date(p.clock.now - DAY).getUTCMonth()]}, game update notes`);
  assert.match(lead[0].textContent, / · Rule change · Update ↗$/);
  assert.equal(box.querySelectorAll('.news-dl').length, 2, 'the lead\'s and the older day\'s, the lead\'s day not twice');
  assert.deepEqual(box.querySelectorAll('.news-d').map((d) => d.textContent), [`${p.call('newsDay', p.clock.now - 4 * DAY)} · Update ↗`]);
  assert.match(said(box)[0], /Gates now hold longer/, 'the lead\'s day lines follow the lead');
  // A filter whose first day is another one: nothing joins.
  const other = timelinePage((q) => [dated(q, 1, 'Keep waypoints now stay open.', 'wvw_rule'), dated(q, 1, 'Gates now hold longer.', 'wvw_rule'), dated(q, 4, 'Fixed a bug with the gates.', 'bug')], 'fix');
  const apart = other.call('newsBuild');
  assert.equal(apart.querySelectorAll('.news-dt-link').length, 0);
  assert.equal(apart.querySelectorAll('.news-d').length, 1);
  // A first day with the lead's day but no page: the lead says nothing.
  const bare = timelinePage((q) => [dated(q, 1, 'Keep waypoints now stay open.', 'wvw_rule', { page: null }), dated(q, 1, 'Gates now hold longer.', 'wvw_rule', { page: null })]);
  assert.equal(bare.call('newsBuild').querySelectorAll('.news-dl').length, 0);
});
