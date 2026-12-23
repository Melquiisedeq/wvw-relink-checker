// The push (js/api.js, pushOpen to pushMissed): a stand-in WebSocket the test opens, answers and closes,
// and the page's timers on the harness's clock, Math.random() at `random`. The page's side of a drop
// (pushDropped), of a landed read (pushLanded) and the read itself (startLatest, unless a test keeps the
// page's own) are counted.
import test from 'node:test';
import assert from 'node:assert/strict';
import { gzipSync } from 'node:zlib';
import { MIN, clone, fresh, matches, naTiers, state, timers, weekBody } from './harness.mjs';

const START = Date.parse('2026-11-07T02:00:00Z');

// `packed`: a browser that opens gzip, over the page's own offerLate.
function pushPage({ random = 0.5, startLatest = true, packed = false, now = 0 } = {}) {
  const p = fresh();
  p.clock.now = now || p.clock.now;
  p.clock.now = Math.floor(p.clock.now / 1000) * 1000;
  const t = timers(p);
  const doc = { visibilityState: 'visible' };
  p.ctx.document = doc;
  const sockets = [];
  p.ctx.WebSocket = class {
    constructor(url) { this.url = url; this.readyState = 0; this.sent = []; this.closed = false; this.at = p.clock.now; sockets.push(this); }
    send(m) { this.sent.push(m); }
    close() { this.closed = true; }
  };
  p.run(`Math.random = () => ${random}`);
  const seen = { drops: 0, landed: 0, reads: [], answer: [] };
  p.ctx.__seen = seen;
  p.run('pushDropped = () => { __seen.drops++; }; pushLanded = () => { __seen.landed++; };');
  if (packed) Object.assign(p.ctx, { DecompressionStream, TransformStream, Response, Blob });
  else p.run('offerLate = () => {};');
  if (startLatest) p.set('startLatest', async (url) => { seen.reads.push(url); return seen.answer; });
  const last = () => sockets.at(-1);
  const open = (ws = last()) => { ws.readyState = 1; ws.onopen(); };
  const close = (code, ws = last()) => { ws.readyState = 3; ws.onclose({ code }); };
  const say = (data, ws = last()) => ws.onmessage({ data });
  const hide = () => { doc.visibilityState = 'hidden'; p.call('pushClose'); };
  const show = () => { doc.visibilityState = 'visible'; p.call('pushShown'); };
  const secs = () => Math.floor(p.clock.now / 1000);
  const version = (at) => `${at}.${'a'.repeat(32)}`;
  const told = (at, extra = {}) => JSON.stringify({ matches: [{ id: '1-1', start: START, score: 900, at }], version: version(at), ...extra });
  // A socket opened and answered: its ping (PUSH_PING_MS and its random part on) gets its pong.
  const lasting = () => {
    p.call('pushOpen');
    open();
    t.run(30 * 1000 * (1 + random));
    assert.deepEqual(last().sent, ['ping'], 'the ping');
    say('pong');
  };
  // A version named and, before its read, brought by another read: the push is live on this socket.
  const live = (at = secs() - 10) => {
    lasting();
    say(told(at));
    p.set('latestHeldAt', at);
    t.run(3000);
    assert.equal(p.run('pushLive()'), true, 'live once a version it named is held');
  };
  // The socket made `ms` into a run of `total`, each closed as made (after its hello with `hello`).
  const refusing = (total, { hello = false, code = 1011 } = {}) => {
    const from = p.clock.now;
    const made = [];
    for (let at = 0; at < total; at += 100) {
      const n = sockets.length;
      t.run(100);
      for (const ws of sockets.slice(n)) {
        made.push(ws.at - from);
        if (hello) open(ws);
        close(code, ws);
      }
    }
    return made;
  };
  return { p, t, doc, sockets, seen, last, open, close, say, hide, show, secs, version, told, lasting, live, refusing,
    fails: () => p.run('pushFails') };
}

for (const hello of [false, true]) {
  test(`pushRetry: five sockets ${hello ? 'that say hello and hang up' : 'closed at once'} are tried at half 1, 2, 4, 8 and 16 s, then rest 10 min; a version read makes the next try short again`, async () => {
    const s = pushPage();
    s.live();
    s.close(1011);
    const tries = s.refusing(9 * MIN, { hello });
    assert.deepEqual(tries, [500, 1500, 3500, 7500, 15500]);
    const restFrom = s.last().at;
    s.t.run(restFrom + 10 * MIN - 1 - s.p.clock.now);
    assert.equal(s.sockets.length, 6, 'no try before the rest is up');
    s.t.run(1);
    assert.equal(s.sockets.length, 7, 'the try after the rest');
    s.open();
    s.say(s.told(s.secs() - 5));
    s.p.set('latestHeldAt', s.secs() - 5);
    s.t.run(3000);
    assert.equal(s.fails(), 0, 'a version read zeroes the count');
    s.close(1011);
    s.t.run(499);
    assert.equal(s.sockets.length, 7);
    s.t.run(1);
    assert.equal(s.sockets.length, 8, 'the try half a second after the drop');
  });
}

test('pushMessage: a pong zeroes the count, so six drops each after a pong are each tried half a second on', () => {
  const s = pushPage();
  s.p.call('pushOpen');
  s.open();
  for (let drop = 1; drop <= 6; drop++) {
    s.t.run(45 * 1000);
    assert.deepEqual(s.last().sent, ['ping'], `the ping before drop ${drop}`);
    s.say('pong');
    s.close(1011);
    s.t.run(500);
    assert.equal(s.sockets.length, drop + 1, `sockets 0.5 s after drop ${drop}`);
    s.open();
  }
});

// The Worker's ceilings: all its sockets (4013), or those of one address (1013).
for (const code of [4013, 1013]) {
  test(`pushGone: refused with ${code}, the next try is after the rest; showing the tab within a minute of a try waits for that minute, after it tries at once`, () => {
    const s = pushPage();
    s.lasting();
    s.close(code);
    s.t.run(10 * MIN - 1);
    assert.equal(s.sockets.length, 1, 'tries in the rest');
    s.t.run(1);
    assert.equal(s.sockets.length, 2, 'the try at the rest\'s end');
    s.close(code);
    const tried = s.p.clock.now;
    for (let i = 0; i < 5; i++) {
      s.hide();
      s.show();
      s.p.call('pushShown');   // the network back ('online')
      s.t.run(1000);
    }
    assert.equal(s.sockets.length, 2, 'tries on five shows and five networks back in 5 s');
    s.t.run(tried + MIN - 1 - s.p.clock.now);
    assert.equal(s.sockets.length, 2);
    s.t.run(1);
    assert.equal(s.sockets.length, 3, 'a minute from the last try');
    s.close(code);
    s.hide();
    s.t.run(2 * MIN);
    s.show();
    assert.equal(s.sockets.length, 4, 'shown two minutes on: at once');
  });
}

test('pushShown: the network back during the rest, the tab in sight all along, brings the next try to a minute after the last, however many times it comes back', () => {
  const s = pushPage();
  s.lasting();
  s.close(1013);
  s.t.run(10 * MIN);
  assert.equal(s.sockets.length, 2, 'the try at the first rest\'s end');
  s.close(1013);
  const tried = s.p.clock.now;
  for (let i = 0; i < 4; i++) { s.t.run(10 * 1000); s.p.call('pushShown'); }
  s.t.run(tried + MIN - 1 - s.p.clock.now);
  assert.equal(s.sockets.length, 2, 'not within a minute of the last try');
  s.t.run(1);
  assert.equal(s.sockets.length, 3, 'at the minute, not at the end of the 10 min rest');
  s.close(1013);
  s.t.run(tried + 10 * MIN - s.p.clock.now);
  assert.equal(s.sockets.length, 3, 'refused again, the first rest\'s end tries nothing: the new rest holds');
});

for (const [random, rest] of [[0, 5 * MIN], [0.999, 14.99 * MIN]]) {
  test(`pushRetry: the rest at the draw ${random} is ${rest / MIN} min`, () => {
    const s = pushPage({ random });
    s.lasting();
    s.close(4013);
    s.t.run(rest - 1);
    assert.equal(s.sockets.length, 1);
    s.t.run(1);
    assert.equal(s.sockets.length, 2);
  });
}

test('pushClose: hiding and showing a tab with its socket open, before any pong, is not a failed try', () => {
  const s = pushPage();
  s.p.call('pushOpen');
  s.open();
  for (let i = 0; i < 6; i++) {
    const ws = s.last();
    s.hide();
    assert.equal(ws.closed, true, 'closed when hidden');
    s.show();
    assert.equal(s.sockets.length, i + 2, `open at once on show ${i + 1}`);
    s.open();
  }
  assert.equal(s.fails(), 1);
});

test('pushClose: a socket hidden before it opened is a try all the same', () => {
  const s = pushPage();
  s.p.call('pushOpen');
  s.hide();
  assert.equal(s.fails(), 1);
  s.t.run(10 * MIN);
  assert.equal(s.sockets.length, 1, 'no socket while hidden');
});

test('pushOpen: a tab opened hidden, or back online while hidden, opens no socket until it is shown', () => {
  const s = pushPage();
  s.hide();
  s.p.call('pushOpen');
  s.p.call('pushShown');
  s.t.run(10 * MIN);
  assert.equal(s.sockets.length, 0);
  s.show();
  assert.equal(s.sockets.length, 1);
});

test('pushPing: a socket whose pong does not come 10 s after its ping is closed, and tried again', () => {
  const s = pushPage();
  s.lasting();
  const ws = s.last();
  s.t.run(45 * 1000);
  assert.deepEqual(ws.sent, ['ping', 'ping']);
  s.t.run(10 * 1000 - 1);
  assert.equal(ws.closed, false, 'open while its pong may come');
  s.t.run(1);
  assert.equal(ws.closed, true, 'closed when the pong is late');
  s.t.run(500);
  assert.equal(s.sockets.length, 2, 'tried again half a second on');
});

test('pushMessage: a message that is not the Worker\'s asks nothing and leaves the socket open; the real version after it is read 1.5 s on', async () => {
  const s = pushPage();
  s.lasting();
  const ws = s.last();
  const now = s.secs();
  const at = now - 40;
  const m = { id: '1-1', start: START, score: 900, at };
  const past = now + 71;   // over PUSH_AHEAD_MS (70 s) past the clock
  const bad = [
    'not json', '[]', '{"matches":{}}', JSON.stringify({ matches: [{ ...m, id: '9-9' }] }),
    JSON.stringify({ matches: [{ ...m, at: String(m.at) }] }), JSON.stringify({ matches: [{ ...m, at: m.at + 0.5 }] }),
    JSON.stringify({ matches: [{ ...m, at: -1 }] }), JSON.stringify({ matches: [m], pad: ' '.repeat(9000) }),
    '<img src=x onerror=alert(1)>',
    JSON.stringify({ matches: [{ ...m, at: m.at + 3600 }], version: s.version(m.at + 3600) }),
    JSON.stringify({ matches: [{ ...m, at: past }], version: s.version(past) }),
    JSON.stringify({ matches: [m], version: s.version(past) }),
    JSON.stringify({ matches: [m] }), JSON.stringify({ matches: [m], version: m.at + '.' + 'Z'.repeat(32) }),
    JSON.stringify({ matches: [m], version: m.at + '.' + 'a'.repeat(32) + '&x=1' }), JSON.stringify({ matches: [m], version: m.at }),
    JSON.stringify({ matches: [m], version: s.version(m.at + 3600) }),
  ];
  assert.equal(bad.length, 17);
  for (const b of bad) {
    s.say(b);
    assert.equal(s.p.run('pushReadTimer'), null, `a read due after ${b.slice(0, 60)}`);
    assert.equal(s.p.run('pushHeard'), 0);
  }
  s.t.run(3000);
  assert.deepEqual(s.seen.reads, []);
  assert.equal(ws.closed, false, 'the socket stays open');
  // A version 40 s old: the wait counts from the message, not from `at`.
  s.say(s.told(at));
  s.t.run(1499);
  assert.deepEqual(s.seen.reads, [], 'read before its wait');
  s.t.run(1);
  assert.deepEqual(s.seen.reads, [s.p.run('LATEST_URL') + '?v=' + s.version(at)]);
});

test('pushRead: a version not there drops the push; the next version read lands it live again', async () => {
  const s = pushPage();
  const at = s.secs() - 2;
  s.live(at - 10);
  s.say(s.told(at));
  s.t.run(1500);
  await new Promise((r) => setImmediate(r));
  assert.equal(s.seen.reads.length, 1);
  assert.equal(s.p.run('pushLive()'), false, 'live after a failed read');
  assert.equal(s.seen.drops, 1);
  s.seen.answer = [{ id: '1-1' }];
  const { landed } = s.seen;
  s.say(s.told(at + 1));
  s.t.run(1500);
  await new Promise((r) => setImmediate(r));
  assert.equal(s.seen.reads.length, 2);
  assert.equal(s.p.run('pushLive()'), true);
  assert.equal(s.seen.landed, landed + 1);
  assert.equal(s.fails(), 0);
});

test('pushRead: a version another read brought first is not read, is landed, and makes the push live', () => {
  const s = pushPage();
  s.live();
  assert.deepEqual(s.seen.reads, []);
  assert.equal(s.seen.landed, 1, 'its bodies may have landed after the paint');
  assert.equal(s.fails(), 0);
});

test('pushClose: a tab hidden before its read is due reads that version when the next socket names it', async () => {
  const s = pushPage();
  s.lasting();
  const at = s.secs() - 5;
  s.say(s.told(at));
  s.t.run(500);
  s.hide();
  s.t.run(MIN);
  assert.deepEqual(s.seen.reads, [], 'no read while hidden');
  s.show();
  s.open();
  s.say(s.told(at));
  s.t.run(1500);
  assert.deepEqual(s.seen.reads, [s.p.run('LATEST_URL') + '?v=' + s.version(at)]);
});

// The real startLatest over a fetch the test answers: the visit's read of /api/latest by no version is out,
// the push has named a version and its wait has ended.
function firstReadOut() {
  const s = pushPage({ startLatest: false });
  const fetched = [];
  const settle = () => new Promise((r) => setImmediate(r));
  s.p.ctx.AbortController = AbortController;
  s.p.ctx.fetch = (url) => new Promise((resolve, reject) => {
    const json = (data) => resolve({ ok: true, headers: { get: () => new Date(s.p.clock.now).toUTCString() },
      text: async () => JSON.stringify(data) });
    fetched.push({ url, fail: () => reject(new TypeError('offline')), json });
  });
  const versions = () => fetched.map((f) => f.url).filter((u) => u.startsWith('/api/latest?v='));
  const url = (at) => s.p.run('LATEST_URL') + '?v=' + s.version(at);
  // The answer with one match: `history`, one whose finished skirmish is read apart before the body is whole.
  const answer = async (read, at, { history = false } = {}) => {
    const body = { id: '1-1', start_time: new Date(START).toISOString(), all_worlds: {}, scores: {}, maps: [],
      skirmishes: history ? [{ id: 2 }] : [] };
    read.json({ at, matches: [{ v: 2, id: '1-1', start: START, at, body }] });
    await settle();
  };
  s.lasting();
  s.p.call('startLatest');
  const at = s.secs() - 5;
  s.say(s.told(at));
  s.t.run(1500);
  assert.deepEqual(versions(), [], 'a version read with the first read out');
  return { ...s, at, fetched, plain: fetched[0], answer, settle, versions, url };
}

test('pushRead: a first read still out that brings that version lands it, once its history is in, and it is not read again', async () => {
  const s = firstReadOut();
  await s.answer(s.plain, s.at, { history: true });
  assert.equal(s.seen.landed, 0, 'landed with no history');
  s.fetched[1].json({ v: 1, start: START, matches: { '1-1': [{ id: 1 }] } });
  await s.settle();
  assert.deepEqual(s.versions(), []);
  assert.equal(s.seen.landed, 1);
  assert.equal(s.p.run('pushLive()'), true);
});

test('pushRead: a first read still out that brings no match, failed or its history failed, leaves its version to be read', async () => {
  for (const fails of ['read', 'history']) {
    const s = firstReadOut();
    if (fails === 'read') s.plain.fail();
    else {
      await s.answer(s.plain, s.at, { history: true });
      s.fetched[1].fail();
    }
    await s.settle();
    assert.deepEqual(s.versions(), [s.url(s.at)], `the ${fails} failed`);
  }
});

test('pushRead: a newer version named while an older one waits, for the first read or its history, is the only one read, and waits for neither a history nor a ?v= read', async () => {
  for (const waits of ['read', 'history']) {
    const s = firstReadOut();
    if (waits === 'history') await s.answer(s.plain, s.at, { history: true });
    s.say(s.told(s.at + 1));
    if (waits === 'read') await s.answer(s.plain, s.at - 60);
    s.t.run(1500);
    await s.settle();
    assert.deepEqual(s.versions(), [s.url(s.at + 1)], `waiting for the ${waits}`);
    if (waits === 'history') {
      s.fetched[1].fail();
      await s.settle();
    }
    s.say(s.told(s.at + 2));
    s.t.run(1500);
    await s.settle();
    assert.deepEqual(s.versions(), [s.url(s.at + 1), s.url(s.at + 2)], `after the ${waits}`);
  }
});

test('pushRead: of two reads by no version, the first to end leaves the second one waited for', async () => {
  const s = firstReadOut();
  s.p.call('startLatest');
  await s.answer(s.plain, s.at - 60);
  s.say(s.told(s.at + 1));
  s.t.run(1500);
  await s.settle();
  assert.deepEqual(s.versions(), [s.url(s.at)], 'only the version the first read did not bring');
});

test('pushClose: a tab hidden with a read waiting for the first one reads nothing until a socket names the version again', async () => {
  const s = firstReadOut();
  s.hide();
  await s.answer(s.plain, s.at - 60);
  assert.deepEqual(s.versions(), [], 'a read while hidden');
  s.show();
  s.open();
  s.say(s.told(s.at));
  s.t.run(1500);
  assert.deepEqual(s.versions(), [s.url(s.at)]);
});

test('pushRead: a socket dropped while its read waits for the first one: what that read brings is landed, and the next socket has still to prove itself', async () => {
  const s = firstReadOut();
  s.close(1011);
  s.t.run(s.p.run('PUSH_RETRY_MS'));
  assert.equal(s.sockets.length, 2);
  s.open();
  await s.answer(s.plain, s.at);
  assert.equal(s.seen.landed, 1);
  assert.deepEqual(s.versions(), []);
  assert.equal(s.p.run('pushLive()'), false, 'live on a socket that named nothing');
});

test('pushMissed: a summary newer by 30 s than the newest version heard or held keeps the push live; by more, drops it', () => {
  const s = pushPage();
  const at = s.secs() - 10;
  s.live(at);
  s.p.call('pushMissed', at * 1000 + 30 * 1000);
  assert.equal(s.p.run('pushLive()'), true, 'one write missed');
  // The peek read the copy of the write after: that is the newest held.
  s.p.set('latestHeldAt', at + 30);
  s.p.call('pushMissed', (at + 60) * 1000);
  assert.equal(s.p.run('pushLive()'), true, 'one write missed past the one the peek read');
  assert.equal(s.seen.drops, 0);
  s.p.call('pushMissed', (at + 60) * 1000 + 1);
  assert.equal(s.p.run('pushLive()'), false, 'two writes missed');
  assert.equal(s.seen.drops, 1);
});

test('peekFloor: the idle pace while the push is live, the peek\'s own otherwise (js/standings.js)', () => {
  const s = pushPage();
  s.lasting();
  assert.equal(s.p.call('peekFloor'), s.p.run('PEEK_MS'), 'open, nothing read through it');
  const at = s.secs() - 10;
  s.say(s.told(at));
  s.p.set('latestHeldAt', at);
  s.t.run(3000);
  assert.equal(s.p.call('peekFloor'), s.p.run('PEEK_IDLE_MAX_MS'));
  s.close(1011);
  assert.equal(s.p.call('peekFloor'), s.p.run('PEEK_MS'));
});

test('pushMessage: a message of exactly PUSH_MESSAGE_MAX characters is read, one character more is not', () => {
  const max = pushPage().p.run('PUSH_MESSAGE_MAX');
  for (const [len, read] of [[max, 1], [max + 1, 0]]) {
    const s = pushPage();
    s.lasting();
    const at = s.secs() - 5;
    const bare = s.told(at, { pad: '' });
    const msg = s.told(at, { pad: ' '.repeat(len - bare.length) });
    assert.equal(msg.length, len);
    s.say(msg);
    s.t.run(3000);
    assert.equal(s.seen.reads.length, read, `${len} characters`);
  }
});

// ---- ?v=2: the binary behind the message, with the matches the version moved ----

// A socket that lasted, on a page that read every recorded match and holds the copy up to `held`; the next version,
// `at`, moved 1-1 and its message was heard: its read is due in PUSH_DATA_WAIT_MS. `binary` is the one behind it, by
// default the good one; `rise(id, k)` an entry of /api/latest, k steps on; `score(id)` the page's.
function packedPage({ now } = {}) {
  const s = pushPage({ random: 0, packed: true, now });
  const { p } = s;
  for (const m of matches) p.call('keepNewestMatch', clone(m));
  s.lasting();
  s.seen.landed = 0;
  const held = s.secs() - 20;
  const at = held + 15;
  p.set('latestHeldAt', held);
  const base = (id) => matches.find((m) => m.id === id);
  const sum = (m) => m.scores.red + m.scores.blue + m.scores.green;
  const rise = (id, k = 1, when = at) => {
    const body = state(base(id), k);
    return { id, start: Date.parse(body.start_time), score: sum(body), at: when, v: 2, body };
  };
  const tell = (when, ...entries) => s.say(JSON.stringify({ version: s.version(when),
    matches: entries.map(({ id, start, score, at: own }) => ({ id, start, score, at: own })) }));
  const text = (over = {}) => JSON.stringify({ version: s.version(at), prev: held, matches: [rise('1-1')], ...over });
  const binary = (over) => gzipSync(text(over));
  // As the socket gives it: an ArrayBuffer of its own.
  const send = (bytes) => s.say(new Uint8Array(bytes).buffer);
  const taken = () => p.run('pushTaking');
  const score = (id) => sum(p.run('newestMatches').get(id).match);
  tell(at, rise('1-1'));
  return { ...s, held, at, base, sum, rise, tell, text, binary, send, taken, score,
    heldAt: () => p.run('latestHeldAt'), url: (when) => p.run('LATEST_URL') + '?v=' + s.version(when) };
}

test('pushTake: the binary behind a message is on the page at once, makes the push live, and the version is not read', async () => {
  const s = packedPage();
  assert.ok(s.last().url.endsWith('?v=2'));
  s.p.set('steadyClockLead', 60 * 1000);
  s.p.set('pushFails', 3);
  const server = s.p.clock.now - 60 * 1000;
  const nows = [];
  s.p.set('regionResetting', (region, now) => { nows.push(now); return false; });
  s.send(s.binary());
  await s.taken();
  assert.deepEqual(nows.slice(0, 2), [server, server], 'the reset is asked by the server\'s time');
  assert.equal(s.score('1-1'), s.sum(s.base('1-1')) + 50);
  assert.equal(s.heldAt(), s.at);
  assert.equal(s.seen.landed, 1);
  assert.equal(s.p.run('pushLive()'), true);
  assert.equal(s.fails(), 0);
  assert.equal(s.p.run('steadyClockLead'), s.p.clock.now - s.at * 1000, 'the page\'s now is not before the version');
  s.t.run(5000);
  assert.deepEqual(s.seen.reads, []);
  assert.equal(s.seen.landed, 1, 'the read given up, not landed again');
});

test('pushMessage: with no binary behind it a version is read 1 s on at the least; a browser that cannot open one asks for none', () => {
  const s = packedPage();
  s.t.run(999);
  assert.deepEqual(s.seen.reads, []);
  s.t.run(1);
  assert.deepEqual(s.seen.reads, [s.url(s.at)]);
  const old = pushPage({ random: 0 });
  old.lasting();
  assert.ok(!old.last().url.includes('?'), old.last().url);
  old.say(old.told(old.secs() - 5));
  old.t.run(0);
  assert.equal(old.seen.reads.length, 1, 'no wait for a binary that will not come');
});

// Bytes: `n` of them closed, stored as they are; or open.
const closedAt = (s, n) => {
  const over = n - gzipSync(s.text({ pad: '' }), { level: 0 }).length;
  return gzipSync(s.text({ pad: 'x'.repeat(over) }), { level: 0 });
};
const openAt = (s, n) => s.binary({ pad: 'x'.repeat(n - Buffer.byteLength(s.text({ pad: '' }))) });

test('pushTake: a binary of exactly 64 KB closed, or 512 KB open, is taken', async () => {
  for (const make of [(s) => closedAt(s, 64 * 1024), (s) => openAt(s, 512 * 1024)]) {
    const s = packedPage();
    s.send(make(s));
    await s.taken();
    assert.equal(s.heldAt(), s.at);
  }
});

const REFUSED = {
  'one byte past 64 KB closed': (s) => closedAt(s, 64 * 1024 + 1),
  'one byte past 512 KB open': (s) => openAt(s, 512 * 1024 + 1),
  'not gzip': (s) => Buffer.from(s.text()),
  'cut short': (s) => s.binary().subarray(0, -20),
  'not JSON': () => gzipSync('{"version":'),
  'null': () => gzipSync('null'),
  'a version not as the Worker names one': (s) => s.binary({ version: s.at + '.' + 'A'.repeat(32) }),
  'a version no message named': (s) => s.binary({ version: s.version(s.at + 1) }),
  'the version held': (s) => s.binary({ version: s.version(s.held), prev: s.held - 10 }),
  'a prev past the copy held': (s) => s.binary({ prev: s.held + 1 }),
  'no prev': (s) => s.binary({ prev: undefined }),
  'a prev that is text': (s) => s.binary({ prev: String(s.held) }),
  'a prev under zero': (s) => s.binary({ prev: -1 }),
  'no matches': (s) => s.binary({ matches: [] }),
  'more matches than a copy': (s) => s.binary({ matches: Array(21).fill(s.rise('1-1')) }),
  'a match this page has not read': (s) => { s.p.run("newestMatches.delete('1-2')"); return s.binary({ matches: [s.rise('1-1'), s.rise('1-2')] }); },
  'a body of another week than its entry': (s) => s.binary({ matches: [s.rise('1-1'), { ...s.rise('1-2'), start: 1 }] }),
  'NA in its reset': (s) => { s.p.run("regionResetting = (region) => region === 'NA'"); return s.binary(); },
  'EU in its reset': (s) => { s.p.run("regionResetting = (region) => region === 'EU'"); return s.binary(); }
};
for (const [name, make] of Object.entries(REFUSED)) {
  test(`pushTake: ${name} changes nothing, and the version is read`, async () => {
    const s = packedPage();
    s.send(make(s));
    await s.taken();
    assert.equal(s.score('1-1'), s.sum(s.base('1-1')));
    assert.equal(s.heldAt(), s.held);
    assert.equal(s.seen.landed, 0);
    s.t.run(1000);
    assert.deepEqual(s.seen.reads, [s.url(s.at)]);
  });
}

test('pushTake: a small binary that opens to 40 MB is given up as it passes the ceiling', async () => {
  const s = packedPage();
  let out = 0;
  s.p.ctx.DecompressionStream = class {
    constructor(kind) {
      const real = new DecompressionStream(kind);
      this.writable = real.writable;
      this.readable = real.readable.pipeThrough(new TransformStream({ transform(part, to) { out += part.byteLength; to.enqueue(part); } }));
    }
  };
  s.send(gzipSync(Buffer.alloc(40 * 1024 * 1024)));
  await s.taken();
  assert.ok(out > 512 * 1024 && out < 4 * 1024 * 1024, `${out} bytes opened`);
});

test('pushTake: a tab hidden, or a socket lost, while a binary opens takes nothing from it', async () => {
  for (const leave of ['hide', 'close']) {
    const s = packedPage();
    s.send(s.binary());
    if (leave === 'hide') s.hide();
    else s.close(1011);
    await s.taken();
    assert.equal(s.score('1-1'), s.sum(s.base('1-1')), leave);
    assert.equal(s.heldAt(), s.held);
  }
});

test('pushTake: two versions told together are taken in their order, the first the longer to open; only the last one\'s binary gives the read up', async () => {
  for (const lost of [false, true]) {
    const s = packedPage();
    const next = s.at + 1;
    s.send(openAt(s, 512 * 1024));
    s.tell(next, s.rise('1-2', 1, next));
    if (!lost) s.send(s.binary({ version: s.version(next), prev: s.at, matches: [s.rise('1-2', 1, next)] }));
    await s.taken();
    assert.equal(s.score('1-1'), s.sum(s.base('1-1')) + 50);
    assert.equal(s.heldAt(), lost ? s.at : next);
    s.t.run(1000);
    assert.deepEqual(s.seen.reads, lost ? [s.url(next)] : []);
  }
});

test('pushTake: a live match the last copy left out, behind what the messages told, still has the version read; one whose week ended does not', async () => {
  for (const over of [false, true]) {
    const s = packedPage();
    s.tell(s.held, s.rise('1-2', 1, s.held));
    if (over) s.p.run("newestMatches.get('1-2').match.end_time = '2020-01-01T00:00:00Z'");
    s.send(s.binary());
    await s.taken();
    assert.equal(s.score('1-1'), s.sum(s.base('1-1')) + 50, 'what came is on the page');
    assert.equal(s.seen.landed, 1);
    assert.equal(s.heldAt(), over ? s.at : s.held);
    s.t.run(1000);
    assert.deepEqual(s.seen.reads, over ? [] : [s.url(s.at)]);
  }
});

test('latestJoin: a push of one region leaves the other\'s history in hand, and each region keeps only the versions its last matches needed', async () => {
  const s = pushPage();
  const asked = [];
  s.p.set('fetchOwnApi', async (url) => {
    asked.push(url);
    const [, region, n] = /history\/(\d)\?v=(\d+)/.exec(url);
    const list = Array.from({ length: Number(n) }, (_, i) => ({ id: i + 1 }));
    return JSON.stringify({ v: Number(n), start: Date.parse(matches.find((m) => m.id[0] === region).start_time), matches: { [region + '-1']: list } });
  });
  const join = async (n, ...ids) => {
    const bodies = ids.map((id) => ({ ...clone(matches.find((m) => m.id === id)), skirmishes: [{ id: n + 1 }] }));
    const out = await s.p.call('latestJoin', bodies);
    assert.deepEqual([...out].map((b) => b.skirmishes.length), ids.map(() => n + 1));
  };
  await join(2, '1-1', '2-1');
  assert.equal(asked.length, 2);
  await join(2, '1-1');
  await join(2, '2-1');
  assert.equal(asked.length, 2, 'the EU history read again');
  for (let n = 3; n < 12; n++) await join(n, n % 2 ? '1-1' : '2-1');
  assert.equal(s.p.run('latestHistory.size'), 2);
});

test('pushTake: a week the copy brought in the reset, held back, is read again once the reset ends though the next push names another match', async () => {
  const reset = pushPage().p.call('lastResetOf', 'NA', Date.parse(naTiers()[0].end_time) + 6 * 60 * MIN);
  const s = packedPage({ now: reset + 4 * MIN });
  const { p } = s;
  p.set('resetNA', reset - 7 * 24 * 60 * MIN);
  const newWeek = (id, at) => {
    const body = weekBody(s.base(id), id, reset, reset + 7 * 24 * 60 * MIN);
    return { id, start: reset, score: s.sum(body), at, v: 2, body };
  };
  const ids = naTiers().map((m) => m.id);
  // The whole copy, as the read of the version brings it: every tier's new week, held back.
  s.tell(s.at, ...ids.map((id) => newWeek(id, s.at)));
  p.set('latestHeldAt', s.at);
  p.call('offerLatest', ids.map((id) => newWeek(id, s.at).body));
  assert.equal(Date.parse(p.run("newestMatches.get('1-2').match.start_time")) < reset, true, 'held back');
  s.t.run(1000);
  // The game answers with 1-1 turned alone: the region is out of its reset.
  p.call('keepNewestMatch', newWeek('1-1', s.at).body);
  p.set('resetNA', reset);
  const next = s.at + 2;
  const moved = newWeek('1-1', next);
  moved.body.scores.red += 50;
  moved.score += 50;
  s.tell(next, moved);
  s.send(s.binary({ version: s.version(next), prev: s.at, matches: [moved] }));
  await s.taken();
  assert.equal(s.score('1-1'), moved.score);
  s.t.run(1000);
  assert.deepEqual(s.seen.reads, [s.url(next)]);
});

test('pushTake: a match no push moves is confirmed by each, as by a copy: after 10 min still, its next move has the pause note, and the game\'s "checked" time is its own', async () => {
  const s = packedPage();
  const { p } = s;
  const checked = p.run("gameAnsweredAt.get('1-2')");
  s.tell(s.held, s.rise('1-2', 0, s.held));
  p.run("newestMatches.get('1-2').at = steadyNow()");
  let prev = s.held;
  const push = async (k, id) => {
    const when = s.secs();
    const e = s.rise(id, k, when);
    if (id === '1-2') e.body.maps[0].kills.red += 30;
    s.tell(when, e);
    s.send(s.binary({ version: s.version(when), prev, matches: [e] }));
    await s.taken();
    assert.equal(s.heldAt(), when);
    prev = when;
    const n = s.last().sent.length;
    s.t.run(30 * 1000);
    if (s.last().sent.length > n) s.say('pong');
  };
  for (let k = 1; k <= 22; k++) await push(k, '1-1');
  await push(1, '1-2');
  assert.equal(p.run("(missedNotes.get('1-2') || {}).kind"), 'pause');
  assert.equal(p.run("newestMatches.get('1-2').rose"), true, 'seen rising, not a first sight after a gap');
  assert.equal(p.run("gameAnsweredAt.get('1-2')"), checked);
  assert.deepEqual(s.seen.reads, []);
});

test('pushTake: a match the push does not move keeps whose answer it is: the copy\'s at the copy\'s score, the game\'s ahead of it; one no message told is not confirmed', async () => {
  const s = packedPage();
  const { p } = s;
  s.tell(s.held, s.rise('1-2', 0, s.held), s.rise('1-3', 0, s.held));
  p.call('keepNewestMatch', state(s.base('1-3'), 1));
  p.run('matchAnsweredAt.clear()');
  s.send(s.binary());
  await s.taken();
  const ours = (id) => p.run(`latestBodyAt.has(newestMatches.get('${id}').match)`);
  assert.deepEqual([ours('1-2'), ours('1-3')], [true, false]);
  assert.deepEqual([...p.run('matchAnsweredAt').keys()].sort(), ['1-1', '1-2', '1-3']);
});

test('pushTake: the first push of a tab back in sight leaves no plain read of the copy owed; one that leaves a match behind does', async () => {
  for (const behind of [false, true]) {
    const s = packedPage();
    s.p.set('latestMissed', true);
    if (behind) s.tell(s.held, s.rise('1-2', 1, s.held));
    s.send(s.binary());
    await s.taken();
    assert.equal(s.p.run('latestMissed'), behind);
  }
});
