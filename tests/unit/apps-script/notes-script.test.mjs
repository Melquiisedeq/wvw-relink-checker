// The Apps Script apps-script/notes/notes.gs in a node:vm: its parser over the recorded wiki pages
// (tests/unit/worker/fixtures/notes/), and notesTick() and notesSeed() whole, its push handed to the real Worker.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import zlib from 'node:zlib';
import { readScript, loadScript, fakeProps, fakeLogger, fakeUtilities, httpResponse, answered, fakeClock } from './harness.mjs';
import { workerHarness } from '../worker/harness.mjs';
import { checkNotes } from '../../../worker/notes.mjs';

const src = readScript('notes/notes.gs');
const fixture = (name) => zlib.gunzipSync(fs.readFileSync(new URL('../worker/fixtures/notes/' + name + '.gz', import.meta.url))).toString('utf8');
const PAGES = ['2026-04-14', '2026-07-15', '2026-08-11', '2026-08-17', '2026-09-29', '2026-11-10', '2026-11-11', '2026-11-12', '2026-11-16'];
const lab = JSON.parse(fs.readFileSync(new URL('../worker/fixtures/notes/lab-lines-2026.json', import.meta.url)));
const KEY = 'n'.repeat(128);
const NOW = Date.parse('2026-11-24T12:00:00Z');

function load({ props = { ingest: KEY }, answer } = {}) {
  const calls = [];
  const sleeps = [];
  const clock = fakeClock(NOW);
  const logger = fakeLogger();
  const ctx = loadScript(src, {
    UrlFetchApp: { fetch: (url, opt) => { calls.push({ url, opt }); return answered(answer(url, opt, calls.length), opt); } },
    // A wait moves the clock, as a real one does.
    Utilities: { ...fakeUtilities(), sleep: (ms) => { sleeps.push(ms); clock.advance(ms); } }, Logger: logger, Date: clock.Date,
    PropertiesService: { getScriptProperties: () => fakeProps(props) }
  }, 'Notes_');
  return { ctx, calls, sleeps, logger, clock, run: () => ctx.notesTick() };
}

test('the parser gives the lab\'s WvW lines of the 2026 pages, the wiki\'s later moves of one update apart', () => {
  const { ctx } = load({ answer: () => null });
  const got = PAGES.flatMap((p) => ctx.out.notes(fixture(p + '.html'), [p]).flatMap((n) => n.lines.map((l) => ({ ...l, update: n.update, page: n.page }))));
  const key = (r) => [r.section, r.sub, r.text].join('|');
  assert.deepEqual(got.map(key).sort(), lab.map(key).sort());
  // Four lines the wiki now files under another update than the recorded table does.
  const moved = ['Augury of Death: Fixed', 'Players can no longer glide', 'Players can no longer stand', 'The northern keep walls'];
  const where = (rows) => new Map(rows.filter((r) => !moved.some((m) => r.text.startsWith(m))).map((r) => [key(r), r.update]));
  assert.deepEqual(where(got), where(lab));
  assert.equal(got.find((r) => r.text.startsWith('Splinter Weapon')).link, 'Splinter Weapon');
  assert.equal(got.find((r) => r.text.startsWith('Splinter Weapon')).icon, true);
});

test('the index page: each update of the five pages it shows, on its page, an update with no WvW line included', () => {
  const { ctx } = load({ answer: () => null });
  const notes = ctx.out.notes(fixture('index-2026-11-24.html'));
  assert.deepEqual(JSON.parse(JSON.stringify(notes.map((n) => [n.page, n.update, n.lines.length]))), [
    ['2026-11-17', 'Update - November 17, 2026', 0], ['2026-11-16', 'Update - November 16, 2026', 2],
    ['2026-11-12', 'Update - November 12, 2026', 5], ['2026-11-11', 'Update 2 - November 11, 2026', 3],
    ['2026-11-11', 'Update - November 11, 2026', 1], ['2026-11-10', 'Update - November 10, 2026', 50]]);
});

test('each update\'s lead: the text under its heading before its first section, without the edit link, the first with text when the heading repeats', () => {
  const { ctx } = load({ answer: () => null });
  const lead = (notes, update) => notes.find((n) => n.update === update).lead;
  const index = ctx.out.notes(fixture('index-2026-11-24.html'));
  assert.match(lead(index, 'Update - November 10, 2026'), /^Note to users of third-party programs: The game may not launch/);
  assert.equal([...lead(index, 'Update - November 10, 2026')].length, 200);
  assert.equal(lead(index, 'Update - November 11, 2026'), '');
  // Its list sits right under the heading, with no section: not its lead.
  assert.equal(lead(ctx.out.notes(fixture('2026-04-14.html'), ['2026-04-14']), 'Late Notes - April 14, 2026'), 'Bug Fix:');
  const h2 = (t) => '<div class="mw-heading mw-heading2"><h2>' + t + '</h2><span class="mw-editsection"><span class="mw-editsection-bracket">[</span>' +
    '<a href="/w/index.php?title=Game_updates&amp;action=edit&amp;section=1">edit</a><span class="mw-editsection-bracket">]</span></span></div>';
  const li = '<h3>World vs. World</h3><ul><li>A WvW line.</li></ul>';
  const page = '<div class="mw-parser-output"><a href="/wiki/Game_updates/2026-11-10">x</a>' +
    h2('Update - November 12, 2026') + li + '<p>Note to users of third-party programs: under a section.</p>' +
    h2('Update - November 10, 2026') + li + h2('Update - November 10, 2026') + '<p><b>Note to users of third-party programs:</b> a release.</p>' + li +
    h2('Update - November 10, 2026') + '<p>Later text.</p>' + li + '<!-- NewPP limit report --></div>';
  const notes = ctx.out.notes(page);
  assert.deepEqual(JSON.parse(JSON.stringify(notes.map((n) => [n.update, n.lead, n.lines.length]))), [
    ['Update - November 12, 2026', '', 1], ['Update - November 10, 2026', 'Note to users of third-party programs: a release.', 3]]);
});

test('what anyone can write on the page is read as text, bounded, and never stops the reading', () => {
  const { ctx } = load({ answer: () => null });
  const read = (html, before = '') => plain(ctx.out.notes('<a href="/wiki/Game_updates/2026-11-10">x</a>' + before + '<div class="mw-parser-output">' + html + '</div>'));
  const h2 = '<h2>Update - November 10, 2026</h2>';
  const lines = (html, before) => read(h2 + html, before)[0].lines;
  const texts = (html, before) => lines(html, before).map((l) => l.text);
  for (const [entity, text] of [['&amp;&lt;&quot;', '&<"'], ['&#65;&#x42;&#x1F600;&#x10FFFF;', 'AB\u{1F600}\u{10FFFF}'], ['&foo;&toString;', '&foo;&toString;'],
    ['a&#0;b&#xD800;c&#xDFFF;d&#x110000;e', 'abcde'], ['&#xD7FF;&#xE000;', '\uD7FF\uE000']]) {
    assert.deepEqual(texts('<ul><li>WvW ' + entity + '</li></ul>'), ['WvW ' + text], entity);
  }
  // Neither what is not the article's text nor what comes before or after the article is a line.
  assert.deepEqual(texts('<ul><li>WvW<!-- hidden --> one<style>.x{}</style><script>if (a) "<li>WvW script</li>"</script></li></ul>' +
    '<UL><LI>WvW two</LI></UL><!-- NewPP limit report --><ul><li>WvW after</li></ul>', h2 + '<ul><li>WvW before</li></ul>'), ['WvW one', 'WvW two']);
  assert.deepEqual(texts('<ul><li>WvW ' + '\u{1F600}'.repeat(1996) + '</li><li>WvW ' + '\u{1F600}'.repeat(1997) + '</li></ul>'),
    ['WvW ' + '\u{1F600}'.repeat(1996), 'WvW ' + '\u{1F600}'.repeat(1995) + '\u2026']);
  assert.equal(texts('<li>WvW</li>'.repeat(61)).length, 60);
  // The line's link is its first one to the wiki; one that does not decode is none.
  const links = (html) => lines('<ul><li>WvW ' + html + '</li></ul>')[0];
  assert.equal(links('<a href="https://example.com/">x</a><a href="/wiki/Siege_golem#Use">y</a><a href="/wiki/Dolyak">z</a>').link, 'Siege golem');
  assert.equal(links('<a href="/wiki/%E0%A4%A">x</a>').link, null);
  assert.deepEqual([links('x').link, links('<b>x</b>').icon, links('<img src="x">').icon], [null, false, true]);
  assert.deepEqual(read('<a href="/wiki/Game_updates/2025-12-10">x</a><h2>Update - Smarch 10, 2026</h2><ul><li>WvW x</li></ul>'), []);
  // An update up to three days from the page it sits on is that page's; one further has none.
  assert.deepEqual(read('<h2>Update - November 13, 2026</h2><ul><li>WvW x</li></ul><h2>Update - November 14, 2026</h2><ul><li>WvW x</li></ul>')
    .map((n) => [n.page, n.update]), [['2026-11-10', 'Update - November 13, 2026']]);
  // A page cut short gives what it had.
  for (const tail of ['text', '<!-- open', '<a href="', '<script>open']) assert.deepEqual(texts('<ul><li>WvW x</li></ul>' + tail), ['WvW x'], tail);
});

test('the script\'s WvW words and the Worker\'s let the same lines through, word by word', () => {
  const { ctx } = load({ answer: () => null });
  const terms = (code, name) => new RegExp('const ' + name + ' = /(.*)/;|var ' + name + ' = /(.*)/;').exec(code).slice(1).find(Boolean).split('|');
  const worker = fs.readFileSync(new URL('../../../worker/notes.mjs', import.meta.url), 'utf8');
  // Every word of either list, with and without its optional letter.
  const words = [...new Set([...terms(src, 'WVW_RE'), ...terms(worker, 'WVW_WORDS')].map((t) => t.replaceAll('\\b', ''))
    .flatMap((t) => (t.includes('?') ? [t.replace(/.\?/, ''), t.replace('?', '')] : [t])))];
  const script = (text) => ctx.out.notes('<a href="/wiki/Game_updates/2026-11-10">x</a><div class="mw-parser-output">' +
    '<h2>Update - November 10, 2026</h2><ul><li>' + text + '</li></ul></div>')[0].lines.length === 1;
  const door = (text) => checkNotes({ v: 1, notes: [{ page: '2026-11-10', update: 'Update - November 10, 2026', lead: '',
    lines: [{ section: '', sub: '', text, link: null, icon: false }] }] }, NOW).notes[0].lines.length === 1;
  for (const w of words) {
    const text = 'About ' + w + ' here';
    assert.deepEqual([script(text), door(text)], [true, true], text);
    // 'WvW' is a whole word to the script only.
    if (w === 'WvW') continue;
    for (const glued of ['About x' + w + ' here', 'About ' + w + 'x here']) assert.equal(script(glued), door(glued), glued);
  }
});

test('notesTick: one GET of the wiki\'s index with our User-Agent, then one signed push the Worker takes', async () => {
  const html = fixture('index-2026-11-24.html');
  const s = load({ answer: (url) => (url.endsWith('/api/ingest/notes') ? httpResponse(200, 'ok') : httpResponse(200, html)) });
  s.run();
  assert.deepEqual(s.calls.map((c) => c.url), ['https://wiki.guildwars2.com/wiki/Game_updates', 'https://wvwrelink.com/api/ingest/notes']);
  assert.equal(s.calls[0].opt.headers['User-Agent'], 'wvwrelink-notes (+https://wvwrelink.com)');
  assert.ok(s.calls.every((c) => c.opt.followRedirects === false));
  const w = workerHarness({ start: NOW, secrets: { INGEST_NOTES: KEY } });
  const push = s.calls[1];
  const r = await w.call(new Request(push.url, { method: 'POST', body: push.opt.payload, headers: push.opt.headers }));
  assert.equal(r.status, 200);
  assert.equal(w.sql.prepare('SELECT count(*) n FROM note_group').get().n, 6);
});

test('a huge page is read as its first 60 dated pages and 60 updates', () => {
  const { ctx } = load({ answer: () => null });
  const day = (i) => new Date(Date.UTC(2026, 0, 1 + 7 * i));
  const name = (d) => d.toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric', timeZone: 'UTC' });
  const link = (d) => `<a href="/wiki/Game_updates/${d.toISOString().slice(0, 10)}">x</a>`;
  const update = (title) => `<h2>${title}</h2><ul><li>WvW x</li></ul>`;
  const page = (s) => '<div class="mw-parser-output">' + s + '</div>';
  const days = Array.from({ length: 61 }, (_, i) => day(i));
  // Each link twice: a page counts once. The 61st page is not counted, so its update has none to sit on.
  const manyPages = page(days.map((d) => link(d) + link(d)).join('') + update('Update - ' + name(days[60])) + update('Update - ' + name(days[59])));
  assert.deepEqual(Array.from(ctx.out.notes(manyPages), (n) => n.update), ['Update - ' + name(days[59])]);
  const titles = ['Update', 'Update 2', 'Late Notes'].flatMap((t) => days.slice(0, 21).map((d) => t + ' - ' + name(d)));
  const got = ctx.out.notes(page(days.slice(0, 21).map(link).join('') + titles.map(update).join('')));
  assert.deepEqual(Array.from(got, (n) => n.update), titles.slice(0, 60));
});

test('notesTick: a push answered 500 and then 200 is signed again, and the Worker takes both', async () => {
  const html = fixture('index-2026-11-24.html');
  let pushes = 0;
  const s = load({ answer: (url) => (url.endsWith('/api/ingest/notes') ? httpResponse(pushes++ ? 200 : 500, '') : httpResponse(200, html)) });
  s.run();
  assert.equal(pushes, 2);
  // The first try reached the Worker and only its answer was lost.
  const w = workerHarness({ start: NOW + 3000, secrets: { INGEST_NOTES: KEY } });
  for (const push of s.calls.slice(1)) {
    const r = await w.call(new Request(push.url, { method: 'POST', body: push.opt.payload, headers: push.opt.headers }));
    assert.equal(r.status, 200);
  }
  assert.ok(s.calls.every((c) => c.opt.timeoutSeconds === 30), 'every request gives up after 30 s');
});

test('a message over 60 KB loses its oldest pages, each whole', () => {
  const { ctx } = load({ answer: () => null });
  const line = (i) => ({ section: 'World vs. World', sub: '', text: 'WvW ' + 'x'.repeat(290) + i, link: null, icon: false });
  const note = (page, update) => ({ page, update, lines: Array.from({ length: 60 }, (_, i) => line(i)) });
  const list = [note('2026-11-12', 'Update - November 12, 2026'), note('2026-11-11', 'Update 2 - November 11, 2026'),
    note('2026-11-11', 'Update - November 11, 2026'), note('2026-11-10', 'Update - November 10, 2026')];
  const got = ctx.out.fit(list);
  // About 22 KB a note: 2026-11-10 leaves, then the whole of 2026-11-11, never one of its two.
  assert.deepEqual(got.list.map((n) => n.update), ['Update - November 12, 2026']);
  assert.equal(got.body, JSON.stringify({ v: 1, notes: got.list }));
  const small = ctx.out.fit(list.slice(0, 1));
  assert.equal(small.list.length, 1);
  // One page alone over the limit goes as it is, for the Worker to refuse aloud, never as an empty message.
  const single = Array.from({ length: 4 }, (_, i) => note('2026-11-12', 'Update ' + (i + 2) + ' - November 12, 2026'));
  assert.equal(ctx.out.fit(single).list.length, 4);
});

test('notesTick: a wiki answering 5xx is tried three times, waiting longer each time; a 403 throws and sends nothing', () => {
  const html = fixture('index-2026-11-24.html');
  const s = load({ answer: (url, opt, n) => (url.endsWith('/api/ingest/notes') ? httpResponse(200, 'ok') : httpResponse(n < 3 ? 503 : 200, html)) });
  s.run();
  assert.equal(s.calls.length, 4);
  assert.deepEqual(s.sleeps, [3000, 6000]);
  const refused = load({ answer: () => httpResponse(403, 'no') });
  assert.throws(() => refused.run(), /wiki: HTTP 403/);
  assert.equal(refused.calls.length, 1);
  const down = load({ answer: () => httpResponse(502, 'no') });
  assert.throws(() => down.run(), /wiki: HTTP 502/);
  assert.equal(down.calls.length, 3);
});

test('notesTick: a push the Worker refuses throws, so the trigger\'s e-mail says so; with no secret nothing is read', () => {
  const html = fixture('index-2026-11-24.html');
  const s = load({ answer: (url) => (url.endsWith('/api/ingest/notes') ? httpResponse(422, 'refused') : httpResponse(200, html)) });
  assert.throws(() => s.run(), /push: 422/);
  assert.equal(s.calls.length, 2);
  const none = load({ props: {}, answer: () => httpResponse(200, html) });
  none.run();
  assert.equal(none.calls.length, 0);
  assert.match(none.logger.lines.join(), /run notesSecret\(\) first/);
  const empty = load({ answer: () => httpResponse(200, '<html></html>') });
  assert.throws(() => empty.run(), /no update found/);
  assert.equal(empty.calls.length, 1);
});

test('notesSecret: 128 hex characters in the ingest property, made once, logged once and not made of the clock', () => {
  const clock = fakeClock(NOW);
  const logger = fakeLogger();
  const make = (fake) => loadScript(src, { Date: clock.Date, Utilities: fakeUtilities(), Logger: logger, PropertiesService: { getScriptProperties: () => fake } }, 'Notes_');
  const fake = fakeProps();
  const ctx = make(fake);
  ctx.notesSecret();
  const v = fake.getProperty('ingest');
  assert.match(v, /^[0-9a-f]{128}$/);
  ctx.notesSecret();
  assert.equal(fake.getProperty('ingest'), v);
  assert.equal(logger.lines.filter((l) => l === v).length, 1);
  const other = fakeProps();
  make(other).notesSecret();
  assert.notEqual(other.getProperty('ingest'), v);
});

// ---- notesSeed: the pages the wiki's index no longer lists --------------------------------

const NOW_SEED = Date.parse('2026-11-28T12:00:00Z');
const MONTHS_URL = 'https://wiki.guildwars2.com/wiki/Game_updates/';
// The wiki as recorded: its index shows five pages, 2026-11-10 not among them; each month
// page shows every update of its month.
function wiki({ index = fixture('index-2026-11-28.html'), months = {} } = {}) {
  const pages = { [MONTHS_URL.slice(0, -1)]: index, [MONTHS_URL + 'November_2026']: fixture('month-2026-11.html'),
    [MONTHS_URL + 'October_2026']: fixture('month-2026-10.html'), [MONTHS_URL + 'September_2026']: fixture('month-2026-09.html'), ...months };
  return (url) => {
    if (url.endsWith('/api/ingest/notes')) return httpResponse(200, 'ok');
    return typeof pages[url] === 'string' ? httpResponse(200, pages[url]) : httpResponse(typeof pages[url] === 'number' ? pages[url] : 404, 'no');
  };
}
function seeded(opt) {
  const s = load({ answer: wiki(opt) });
  s.clock.now = NOW_SEED;
  s.ctx.notesSeed();
  return s;
}
const sentNotes = (s) => JSON.parse(s.calls.at(-1).opt.payload).notes;
const plain = (x) => JSON.parse(JSON.stringify(x));

test('notesSeed: one signed push of the index\'s pages and the month pages\' updates of the last 60 days, the newest page first', () => {
  const s = seeded();
  assert.deepEqual(s.calls.map((c) => c.url), [MONTHS_URL.slice(0, -1), MONTHS_URL + 'November_2026', MONTHS_URL + 'October_2026',
    MONTHS_URL + 'September_2026', 'https://wvwrelink.com/api/ingest/notes']);
  assert.ok(s.calls.slice(0, 4).every((c) => c.opt.headers['User-Agent'] === 'wvwrelink-notes (+https://wvwrelink.com)' && c.opt.followRedirects === false));
  const notes = sentNotes(s);
  assert.deepEqual(notes.map((n) => n.page), notes.map((n) => n.page).sort().reverse());
  assert.equal(new Set(notes.map((n) => n.update)).size, notes.length);
  assert.deepEqual(notes.map((n) => [n.page, n.update.replace(/, 2026$/, '')]), [
    ['2026-11-24', 'Update - November 24'], ['2026-11-17', 'Update - November 17'], ['2026-11-16', 'Update - November 16'],
    ['2026-11-12', 'Update - November 12'], ['2026-11-11', 'Update - November 11'], ['2026-11-10', 'Update 2 - November 10'],
    ['2026-11-10', 'Update - November 10'], ['2026-10-20', 'Update - October 20'], ['2026-10-15', 'Update - October 15'],
    ['2026-10-14', 'Update - October 14'], ['2026-10-13', 'Late Notes - October 13'], ['2026-10-13', 'Update - October 13'],
    ['2026-10-01', 'Update - October 1'], ['2026-09-30', 'Update - September 30'], ['2026-09-30', 'Late Notes - September 30'],
    ['2026-09-29', 'Update 2 - September 29'], ['2026-09-29', 'Update - September 29']]);
  assert.equal(notes.find((n) => n.update === 'Update - November 10, 2026').lines.length, 50);
  assert.deepEqual(s.logger.lines, ['seeded 17 updates, the index\'s and those since 2026-09-29']);
});

test('notesSeed: a month that ended before the window is not read, nor a name that is no month; a wiki that fails, or an index with no update, sends nothing', () => {
  const index = fixture('index-2026-11-28.html').replace('<a href="/wiki/Game_updates/September_2026"', '<a href="/wiki/Game_updates/November_2026">n</a><a href="/wiki/Game_updates/August_2026">a</a><a href="/wiki/Game_updates/Smarch_2026">b</a><a href="/wiki/Game_updates/January_2027">j</a>$&');
  const s = seeded({ index, months: { [MONTHS_URL + 'January_2027']: '<html></html>' } });
  assert.ok(s.calls.every((c) => !/August|Smarch/.test(c.url)));
  assert.ok(s.calls.some((c) => c.url === MONTHS_URL + 'January_2027'), 'the first month of a year is one too');
  assert.equal(s.calls.length, 6);
  const down = load({ answer: wiki({ months: { [MONTHS_URL + 'October_2026']: 503 } }) });
  down.clock.now = NOW_SEED;
  assert.throws(() => down.ctx.notesSeed(), /wiki: HTTP 503/);
  assert.ok(down.calls.every((c) => !c.url.endsWith('/api/ingest/notes')));
  const empty = load({ answer: wiki({ index: '<html></html>' }) });
  assert.throws(() => empty.ctx.notesSeed(), /no update found/);
  assert.equal(empty.calls.length, 1);
  const none = load({ props: {}, answer: wiki() });
  none.ctx.notesSeed();
  assert.equal(none.calls.length, 0);
});

test('notesSeed: a page the month page has newer than the index\'s newest still comes first, an update both show once, from the index', () => {
  const s = seeded({ index: fixture('index-2026-11-24.html') });
  const notes = sentNotes(s);
  assert.equal(notes[0].page, '2026-11-24');
  assert.deepEqual(notes.map((n) => n.page), notes.map((n) => n.page).sort().reverse());
  assert.equal(new Set(notes.map((n) => n.update)).size, notes.length);
  // The index's own copy of the update, with its lead, not a second one.
  assert.equal(notes.filter((n) => n.update === 'Update - November 10, 2026').length, 1);
  assert.equal(notes.find((n) => n.update === 'Update - November 11, 2026').lines.length, 1);
  // An update two month pages show goes once too.
  const twice = sentNotes(seeded({ months: { [MONTHS_URL + 'October_2026']: fixture('month-2026-11.html') } }));
  assert.equal(new Set(twice.map((n) => n.update)).size, twice.length);
});

test('a message of more than 20 notes loses its oldest page, whole', () => {
  const { ctx } = load({ answer: () => null });
  const day = (i) => '2026-11-' + String(30 - i).padStart(2, '0');
  const list = Array.from({ length: 19 }, (_, i) => ({ page: day(i), update: 'Update - November ' + (30 - i) + ', 2026', lead: '', lines: [] }));
  // The oldest page has two notes: both leave, not one.
  list.push({ page: '2026-11-10', update: 'Update 2 - November 10, 2026', lead: '', lines: [] }, { page: '2026-11-10', update: 'Update - November 10, 2026', lead: '', lines: [] });
  const got = ctx.out.fit(list);
  assert.equal(got.list.length, 19);
  assert.deepEqual(plain(got.list.map((n) => n.page)), list.slice(0, 19).map((n) => n.page));
  assert.equal(ctx.out.fit(list.slice(0, 20)).list.length, 20);
});

test('notesSeed, then notesTick: the Worker serves 2026-11-10, the release\'s lines at once, the beta of the new map an event; without the seed it never sees it', async () => {
  const w = workerHarness({ start: NOW_SEED, secrets: { INGEST_NOTES: KEY } });
  const deliver = async (call) => {
    const r = await w.call(new Request(call.url, { method: 'POST', body: call.opt.payload, headers: call.opt.headers }));
    return r.status;
  };
  const served = async () => JSON.parse(await (await w.call(new Request('https://wvwrelink.com/api/notes'))).text());
  // A tick alone: the index has lost the update.
  const plainTick = load({ answer: wiki() });
  plainTick.clock.now = NOW_SEED;
  plainTick.run();
  assert.equal(await deliver(plainTick.calls.at(-1)), 200);
  assert.ok(!(await served()).notes.some((n) => n.update === 'Update - November 10, 2026'));
  w.advance(6 * 3600e3);
  const seed = load({ answer: wiki() });
  seed.clock.now = w.now;
  seed.ctx.notesSeed();
  assert.equal(await deliver(seed.calls.at(-1)), 200);
  const own = (data) => data.notes.filter((n) => n.update === 'Update - November 10, 2026');
  const first = own(await served());
  assert.ok(first.length > 0 && first.every((n) => n.hotfix === false));
  const beta = first.find((n) => /beta/i.test(n.text) && n.type === 'event');
  assert.ok(beta, 'the beta line is an event');
  // The next ordinary reading, six hours on, the same index as before.
  w.advance(6 * 3600e3);
  const tick = load({ answer: wiki() });
  tick.clock.now = w.now;
  tick.run();
  assert.equal(await deliver(tick.calls.at(-1)), 200);
  assert.deepEqual(own(await served()), first);
  assert.ok((await served()).notes.some((n) => n.update === 'Update - September 29, 2026'));
});
