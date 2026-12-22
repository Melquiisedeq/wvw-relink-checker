// The push (js/api.js, pushOpen to pushMissed): a stand-in WebSocket the test opens, answers and closes,
// and the page's timers on the harness's clock, Math.random() at `random`. The page's side of a drop
// (pushDropped), of a landed read (pushLanded) and the read itself (startLatest, unless a test keeps the
// page's own) are counted.
import test from 'node:test';
import assert from 'node:assert/strict';
import { MIN, fresh, timers } from './harness.mjs';

const START = Date.parse('2026-11-07T02:00:00Z');

function pushPage({ random = 0.5, startLatest = true } = {}) {
  const p = fresh();
  p.clock.now = Math.floor(p.clock.now / 1000) * 1000;
  const t = timers(p);
  const doc = { visibilityState: 'visible' };
  p.ctx.document = doc;
  const sockets = [];
  p.ctx.WebSocket = class {
    constructor() { this.readyState = 0; this.sent = []; this.closed = false; this.at = p.clock.now; sockets.push(this); }
    send(m) { this.sent.push(m); }
    close() { this.closed = true; }
  };
  p.run(`Math.random = () => ${random}`);
  const seen = { drops: 0, landed: 0, reads: [], answer: [] };
  p.ctx.__seen = seen;
  p.run('pushDropped = () => { __seen.drops++; }; pushLanded = () => { __seen.landed++; }; offerLate = () => {};');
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
