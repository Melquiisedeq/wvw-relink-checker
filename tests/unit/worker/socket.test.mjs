// /api/ws and the Live object (worker/index.mjs): who may upgrade, the limits per
// socket and per address, the notices, and the ingest telling the object.
// Run: node --test "tests/unit/**/*.test.mjs"
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { gunzipSync } from 'node:zlib';
import { Live } from '../../../worker/index.mjs';
import { NA_WEEK, EU_WEEK, setup, SUPA_ENV, NA_DONE, pushV2, quiet, fakeLive, liveOf, VERSION_KEY, vname } from './harness.mjs';

const wsRequest = (headers, method = 'GET', query = '') => new Request('https://wvwrelink.com/api/ws' + query, { method, headers });

const SITE = { upgrade: 'websocket', origin: 'https://wvwrelink.com' };

// The runtime's side of the object: a socket pair, the auto-response pair, a 101, and its state.
// readyState: 1 open, 2 closing (a close sent, none back yet), as the runtime's.
class FakeSocket {
  constructor(tags = []) { this.sent = []; this.closed = null; this.accepted = false; this.tags = tags; this.readyState = 1; }
  accept() { this.accepted = true; }
  send(m) { if (this.closed) throw new Error('closed'); this.sent.push(m); }
  close(code, reason) { this.closed = { code, reason }; this.readyState = 2; }
}

function fakeState() {
  const store = new Map();
  return {
    sockets: [],
    auto: null,
    acceptWebSocket(ws, tags = []) { ws.tags = tags; this.sockets.push(ws); },
    getTags(ws) { return ws.tags; },
    getWebSockets(tag) { return this.sockets.filter((ws) => tag === undefined || ws.tags.includes(tag)); },
    setWebSocketAutoResponse(pair) { this.auto = pair; },
    storage: {
      get: async (k) => (store.has(k) ? structuredClone(store.get(k)) : undefined),
      put: async (k, v) => { store.set(k, structuredClone(v)); }
    }
  };
}

async function withRuntime(fn) {
  const real = { Response: globalThis.Response, WebSocketPair: globalThis.WebSocketPair, Pair: globalThis.WebSocketRequestResponsePair };
  const RealResponse = real.Response;
  globalThis.Response = class extends RealResponse {
    constructor(body, init = {}) {
      super(body, init.status === 101 ? { ...init, status: 200 } : init);
      if (init.status === 101) Object.defineProperty(this, 'status', { value: 101 });
      this.webSocket = init.webSocket;
    }
  };
  globalThis.WebSocketPair = class { constructor() { this[0] = new FakeSocket(); this[1] = new FakeSocket(); } };
  globalThis.WebSocketRequestResponsePair = class { constructor(request, response) { this.request = request; this.response = response; } };
  try {
    return await fn();
  } finally {
    globalThis.Response = real.Response;
    globalThis.WebSocketPair = real.WebSocketPair;
    globalThis.WebSocketRequestResponsePair = real.Pair;
  }
}

const openWs = (live, peer) => live.fetch(new Request('https://live/ws', { headers: { upgrade: 'websocket', ...(peer ? { 'x-live-peer': peer } : {}) } }));

// The end the object would have kept, of the next pair it makes.
async function openedEnd(live, peer) {
  const RealPair = globalThis.WebSocketPair;
  let pair;
  globalThis.WebSocketPair = class extends RealPair { constructor() { super(); pair = this; } };
  try {
    const r = await openWs(live, peer);
    assert.equal(r.status, 101, 'the tab gets a socket, to read the close code on');
  } finally {
    globalThis.WebSocketPair = RealPair;
  }
  return pair[1];
}

const notifyLive = (live, matches) => live.notify({ matches });

const PEER_A = 'aaaaaaaaaaaaaaaa';

const PEER_B = 'bbbbbbbbbbbbbbbb';

test('the socket: anything but a GET upgrade is 426, before the object is touched', async () => {
  const live = fakeLive();
  const w = setup({ env: { LIVE: live.ns } });
  for (const [headers, method] of [
    [{ origin: SITE.origin }, 'GET'], [{ ...SITE, upgrade: 'h2c' }, 'GET'], [{ ...SITE, upgrade: '' }, 'GET'],
    [SITE, 'POST'], [SITE, 'PUT'], [SITE, 'HEAD']
  ]) {
    const r = await w.fetch(wsRequest(headers, method));
    assert.equal(r.status, 426, method + ' ' + JSON.stringify(headers));
    assert.equal(r.headers.get('upgrade'), 'websocket');
  }
  assert.equal(live.got, 0, 'the object never reached');
  // The header's case is the client's.
  assert.equal((await w.fetch(wsRequest({ ...SITE, upgrade: 'WebSocket' }))).status, 200);
  assert.equal(live.got, 1);
});

test('the socket: an Origin that is not the site is 403, before the object; the object gets none of the visitor\'s headers', async () => {
  const live = fakeLive();
  const w = setup({ env: { LIVE: live.ns } });
  for (const origin of [null, 'null', 'http://wvwrelink.com', 'https://wvwrelink.com.example.net', 'https://www.wvwrelink.com',
    'https://wvwrelink.com/', 'https://example.net', 'https://x-wvwrelink.wvwgw2.workers.dev']) {
    const headers = origin === null ? { upgrade: 'websocket' } : { upgrade: 'websocket', origin };
    assert.equal((await w.fetch(wsRequest(headers))).status, 403, String(origin));
  }
  assert.equal(live.got, 0);
  const forged = '0123456789abcdef';
  assert.equal((await w.fetch(wsRequest({ ...SITE, cookie: 'a=1', 'x-forwarded-for': '1.2.3.4', 'x-live-peer': forged }))).status, 200);
  assert.deepEqual(live.names, ['live']);
  const [req] = live.requests;
  assert.equal(req.url, 'https://live/ws');
  assert.deepEqual([...req.headers.keys()], ['upgrade', 'x-live-peer']);
  assert.match(req.headers.get('x-live-peer'), /^[0-9a-f]{16}$/);
  assert.notEqual(req.headers.get('x-live-peer'), forged, 'the visitor\'s own is never passed on');
  // Without the binding: 503, and the page peeks as before.
  assert.equal((await setup({ env: { LIVE: undefined } }).fetch(wsRequest(SITE))).status, 503);
});

test('the object: a socket is hibernatable, and "ping" is answered by the runtime, never by the object', async () => {
  await withRuntime(async () => {
    const state = fakeState();
    const live = new Live(state);
    assert.deepEqual({ ...state.auto }, { request: 'ping', response: 'pong' });
    const r = await openWs(live);
    assert.equal(r.status, 101);
    assert.equal(state.sockets.length, 1);
    assert.equal(state.sockets[0].accepted, false, 'acceptWebSocket, never ws.accept()');
    assert.ok(r.webSocket instanceof FakeSocket);
    assert.notEqual(r.webSocket, state.sockets[0], 'the tab gets the other end');
    assert.deepEqual(state.sockets[0].sent, [], 'nothing known yet, nothing sent');
  });
});

test('the object: any message from a tab closes it with 1008', async () => {
  await withRuntime(async () => {
    const state = fakeState();
    const live = new Live(state);
    await openWs(live);
    for (const m of ['hello', 'ping ', new ArrayBuffer(4), '']) {
      const ws = new FakeSocket();
      live.webSocketMessage(ws, m);
      assert.deepEqual(ws.closed, { code: 1008, reason: 'policy violation' });
    }
  });
});

test('the object: the version named by the ingest goes out with the notice and to new sockets; an older one never replaces it', async () => {
  await withRuntime(async () => {
    const state = fakeState();
    const live = new Live(state);
    const at = Math.floor(Date.now() / 1000);
    const m = (a) => ({ id: '1-1', start: NA_WEEK, score: 6000, at: a });
    const notice = (body) => live.notify(body);
    await openWs(live);
    assert.equal((await notice({ matches: [m(at)], version: vname(at) })).status, 200);
    assert.deepEqual(JSON.parse(state.sockets[0].sent[0]), { matches: [m(at)], version: vname(at) });
    // Crossed: the older notice comes second.
    await notice({ matches: [m(at + 2)], version: vname(at + 2) });
    await notice({ matches: [m(at + 1)], version: vname(at + 1) });
    // Not a version: left out of the message, the stored one kept.
    await notice({ matches: [m(at + 3)], version: '<b>' + at });
    assert.equal(state.sockets[0].sent.length, 3, 'the older notice sends nothing');
    assert.equal(JSON.parse(state.sockets[0].sent[2]).version, undefined);
    await openWs(live);
    assert.equal(JSON.parse(state.sockets[1].sent[0]).version, vname(at + 2));
  });
});

test('the object: of two crossed notices only the newer match and version are kept, and the older sends nothing', async () => {
  await withRuntime(async () => {
    const state = fakeState();
    const live = new Live(state);
    const at = Math.floor(Date.now() / 1000);
    const m = (a, score, id = '1-1') => ({ id, start: NA_WEEK, score, at: a });
    const notice = (body) => live.notify(body);
    await openWs(live);
    await notice({ matches: [m(at + 2, 6200)], version: vname(at + 2) });
    assert.equal((await notice({ matches: [m(at + 1, 6100)], version: vname(at + 1) })).status, 200);
    assert.deepEqual(state.sockets[0].sent.map((x) => JSON.parse(x)), [{ matches: [m(at + 2, 6200)], version: vname(at + 2) }]);
    assert.deepEqual((await state.storage.get('matches'))['1-1'], m(at + 2, 6200));
    assert.equal(await state.storage.get('version'), vname(at + 2));
    // The same `at` again is no newer; an older notice with one newer match sends that match alone.
    await notice({ matches: [m(at + 2, 6300)] });
    await notice({ matches: [m(at + 1, 6100), m(at + 1, 5000, '1-2')], version: vname(at + 1) });
    assert.deepEqual(state.sockets[0].sent.slice(1).map((x) => JSON.parse(x)), [{ matches: [m(at + 1, 5000, '1-2')], version: vname(at + 2) }]);
    assert.deepEqual((await state.storage.get('matches'))['1-1'], m(at + 2, 6200));
    // A newer version with no newer match: nothing sent, nor the matches written again; the
    // version is kept for the next socket.
    const put = state.storage.put;
    const wrote = [];
    state.storage.put = (k, v) => { wrote.push(k); return put(k, v); };
    await notice({ matches: [m(at + 2, 6200)], version: vname(at + 5) });
    assert.equal(state.sockets[0].sent.length, 2);
    assert.deepEqual(wrote, ['version']);
    await openWs(live);
    assert.equal(JSON.parse(state.sockets[1].sent[0]).version, vname(at + 5));
  });
});

test('the object: a request that is neither an upgrade nor a relayed message is 404', async () => {
  await withRuntime(async () => {
    const state = fakeState();
    const live = new Live(state);
    const r = await live.fetch(new Request('https://live/ws'));
    assert.equal(r.status, 404);
    assert.equal(state.sockets.length, 0);
  });
});

test('the object: past its ceiling of 300 a new socket is closed with 4013 and never joins the others', async () => {
  await withRuntime(async () => {
    const state = fakeState();
    const live = new Live(state);
    for (let i = 0; i < 299; i++) state.sockets.push(new FakeSocket([i.toString(16).padStart(16, '0')]));
    await openWs(live);
    assert.equal(state.sockets.length, 300, 'the 300th is taken');
    const refused = await openedEnd(live);
    assert.equal(state.sockets.length, 300);
    assert.deepEqual(refused.closed, { code: 4013, reason: 'try again later' });
    assert.equal(refused.accepted, true, 'accepted only to be closed, never hibernatable');
    assert.ok(state.sockets.every((ws) => ws.closed === null), 'the ones inside stay open');
    assert.equal(await notifyLive(live, [{ id: '1-1', start: NA_WEEK, score: 6000, at: 1790000000 }]).then((x) => x.status), 200);
    assert.ok(state.sockets.every((ws) => ws.sent.length === 1));
  });
});

test('the object: the 21st socket of one address is closed with 1013, and another address still enters', async () => {
  await withRuntime(async () => {
    const state = fakeState();
    const live = new Live(state);
    for (let i = 0; i < 20; i++) await openWs(live, PEER_A);
    assert.equal(state.sockets.length, 20);
    assert.ok(state.sockets.every((ws) => ws.tags.length === 1 && ws.tags[0] === PEER_A), 'tagged by its address');
    const refused = await openedEnd(live, PEER_A);
    assert.deepEqual(refused.closed, { code: 1013, reason: 'try again later' });
    assert.equal(state.sockets.length, 20);
    assert.equal((await openedEnd(live, PEER_B)).closed, null);
    assert.equal(state.getWebSockets(PEER_B).length, 1);
    // A header out of shape is not an address of its own: all such share one tag.
    for (let i = 0; i < 20; i++) await openWs(live, 'x' + i);
    assert.equal(state.getWebSockets('unknown').length, 20);
    assert.deepEqual((await openedEnd(live, 'y')).closed.code, 1013);
  });
});

test('the object: a socket still closing counts neither for its address nor for the ceiling', async () => {
  await withRuntime(async () => {
    const state = fakeState();
    const live = new Live(state);
    for (let i = 0; i < 20; i++) await openWs(live, PEER_A);
    state.sockets[0].close(1001, '');
    assert.equal((await openedEnd(live, PEER_A)).closed, null, 'the one closing left room');
    assert.equal(state.getWebSockets(PEER_A).length, 21);
    for (let i = 0; i < 280; i++) state.sockets.push(new FakeSocket([i.toString(16).padStart(16, '0')]));
    assert.equal((await openedEnd(live, PEER_B)).closed.code, 4013, '300 open, one closing');
    state.sockets[5].close(1000, '');
    assert.equal((await openedEnd(live, PEER_B)).closed, null);
  });
});

test('the socket: the address is a hash of CF-Connecting-IP, one for an IPv6 /64 however written, and one per IPv4', async () => {
  const live = fakeLive();
  const w = setup({ env: { LIVE: live.ns } });
  const peer = async (ip) => {
    const headers = { ...SITE, ...(ip === null ? {} : { 'cf-connecting-ip': ip }), 'x-forwarded-for': '9.9.9.9' };
    assert.equal((await w.fetch(wsRequest(headers))).status, 200);
    return live.requests.at(-1).headers.get('x-live-peer');
  };
  const same = ['2001:db8:0:1::1', '2001:0DB8:0000:0001:ffff:ffff:ffff:ffff', '2001:db8::1:0:0:0:2', '2001:db8:0:1:0:0:1.2.3.4',
    '2001:db8:0:01::'];
  const tags = [];
  for (const ip of same) tags.push(await peer(ip));
  for (const [i, t] of tags.entries()) {
    assert.match(t, /^[0-9a-f]{16}$/);
    assert.equal(t, tags[0], same[i]);
  }
  const all = [tags[0]];
  for (const ip of ['2001:db8:0:2::1', '2001:db8:1:1::1', '::1', '203.0.113.7', '203.0.113.8', '']) all.push(await peer(ip));
  assert.equal(new Set(all).size, all.length, 'another /64, or another IPv4, is another address');
  // No address (only off Cloudflare): one tag for all, not the forwarded one.
  assert.equal(await peer('::'), await peer('0:0:0:0:ffff::1'), 'the /64 of ::1');
  assert.equal(await peer(null), await peer(''));
  assert.notEqual(await peer(null), await peer('9.9.9.9'));
  // An IPv4 written as IPv6 is that IPv4: two of them are two addresses, not one shared /64.
  for (const ip of ['::ffff:203.0.113.7', '::FFFF:cb00:7107', '0:0:0:0:0:ffff:203.0.113.7']) {
    assert.equal(await peer(ip), await peer('203.0.113.7'), ip);
  }
  assert.notEqual(await peer('::ffff:203.0.113.7'), await peer('::ffff:203.0.113.8'));
});

test('the object: a tab\'s close is answered with its own code, 1000 for one that cannot be sent', async () => {
  await withRuntime(async () => {
    const live = new Live(fakeState());
    for (const [code, back] of [[1000, 1000], [1001, 1001], [4000, 4000], [1005, 1000], [1006, 1000]]) {
      const ws = new FakeSocket();
      live.webSocketClose(ws, code, '', code !== 1006);
      assert.deepEqual(ws.closed, { code: back, reason: 'closed' }, String(code));
    }
    const done = new FakeSocket();
    done.close = () => { throw new Error('already closed'); };
    assert.doesNotThrow(() => live.webSocketClose(done, 1001, '', true));
  });
});

test('the object: a notice goes to every socket as numbers, and a new socket gets what is known', async () => {
  await withRuntime(async () => {
    const real = Date.now;
    const now = Date.parse('2026-09-30T12:00:00Z');
    Date.now = () => now;
    try {
      const state = fakeState();
      const live = new Live(state);
      await openWs(live);
      await openWs(live);
      const at = Math.floor(now / 1000);
      const a = { id: '1-1', start: NA_WEEK, score: 6000, at };
      // Text, a forged id, a fraction and an old entry are dropped; only what is left is sent.
      const r = await notifyLive(live, [a, { id: '1-2', start: NA_WEEK, score: '<b>', at }, { id: '__proto__', start: 1, score: 1, at },
        { id: '1-3', start: NA_WEEK, score: 1.5, at }, { id: '2-1', start: EU_WEEK, score: 1, at, by: '<script>' }]);
      assert.equal(r.status, 200);
      const b = { id: '2-1', start: EU_WEEK, score: 1, at };
      for (const ws of state.sockets) assert.deepEqual(ws.sent.map((m) => JSON.parse(m)), [{ matches: [a, b] }]);
      assert.equal((await notifyLive(live, [{ id: 'x', start: 1, score: 1, at }])).status, 400);
      for (const body of ['null', '{"matches":5}', '[]']) {
        assert.equal((await live.notify(JSON.parse(body))).status, 400, body);
      }
      assert.ok(state.sockets.every((ws) => ws.sent.length === 1), 'nothing sent for nothing valid');
      // A socket that closed meanwhile does not stop the others.
      state.sockets[0].close(1000, '');
      const a2 = { ...a, score: 6100, at: at + 30 };
      await notifyLive(live, [a2]);
      assert.deepEqual(JSON.parse(state.sockets[1].sent.at(-1)), { matches: [a2] });
      const fresh = (await openWs(live), state.sockets.at(-1));
      assert.deepEqual(JSON.parse(fresh.sent[0]), { matches: [a2, b] });
      // Two hours on, with the readers stopped, a new socket is sent nothing old.
      Date.now = () => now + 2 * 3600e3 + 60e3;
      await openWs(live);
      assert.deepEqual(state.sockets.at(-1).sent, []);
      // And a notice of one match leaves the other out of what a new socket gets.
      Date.now = () => now + 2 * 3600e3 + 60e3;
      await notifyLive(live, [{ ...b, at: at + 7260 }]);
      await openWs(live);
      assert.deepEqual(JSON.parse(state.sockets.at(-1).sent[0]), { matches: [{ ...b, at: at + 7260 }] });
    } finally {
      Date.now = real;
    }
  });
});

test('the ingest tells the object after latest and history, outside the answer, only what was applied', async () => {
  const waits = [];
  const ctx = { waitUntil: (p) => waits.push(p) };
  let rowAtNotice = null;
  let release;
  const held = new Promise((r) => { release = r; });
  let w;
  let writesAtNotice = null;
  const live = fakeLive(async (req) => {
    const one = (q) => ({ ...w.sql.prepare(q).get() });
    rowAtNotice = one("SELECT score, at FROM latest WHERE id = '1-1'");
    writesAtNotice = one("SELECT n FROM history WHERE match = '1-1'").n;
    await held;
    return new Response('ok');
  });
  w = setup({ env: { ...SUPA_ENV, LIVE: live.ns }, ctx });
  const board = { vp: [500, 400, 300], skirmishes: [[NA_DONE, 100, 200, 300], [NA_DONE + 1, 1, 2, 3]] };
  const { r, lines } = await quiet(() => pushV2(w, 'latest-supa-us', [{ id: '1-1', board, hist: { n: NA_DONE } }, { id: '1-2' }]));
  assert.equal(r, 200, 'answered while the notice is still held');
  // The writes past the answer and the notice.
  assert.equal(waits.length, 2);
  await new Promise((res) => setImmediate(res));
  const at = Math.floor(w.now / 1000);
  assert.deepEqual(rowAtNotice, { score: 6000, at }, 'the row was in D1 when the object was told');
  assert.equal(writesAtNotice, NA_DONE, 'and the history');
  assert.deepEqual(await live.requests[0].json(), { matches: [
    { id: '1-1', start: NA_WEEK, score: 6000, at }, { id: '1-2', start: NA_WEEK, score: 6000, at }] });
  release();
  await Promise.all(waits);
  assert.ok(!lines.some((l) => l.push));
  // A message that applied nothing (the same score again) tells nobody: only its writes are held.
  assert.equal(await pushV2(w, 'latest-supa-eu', [{ id: '1-1' }]), 200);
  await Promise.all(waits);
  assert.equal(waits.length, 3);
  assert.equal(live.requests.length, 1);
});

test('the ingest: a notice that fails only logs, and the message is taken', async (sub) => {
  for (const [name, fetch] of [
    ['throws', async () => { throw new Error('quota'); }],
    ['answers 500', async () => new Response('x', { status: 500 })]
  ]) {
    await sub.test(name, async () => {
      const waits = [];
      const w = setup({ env: { ...SUPA_ENV, LIVE: fakeLive(fetch).ns }, ctx: { waitUntil: (p) => waits.push(p) } });
      const { r, lines } = await quiet(async () => { const s = await pushV2(w, 'latest-supa-us', [{ id: '1-1' }]); await Promise.all(waits); return s; });
      assert.equal(r, 200);
      assert.equal(w.sql.prepare("SELECT score FROM latest WHERE id = '1-1'").get().score, 6000);
      assert.equal(lines.filter((l) => l.push === 'failed').length, 1);
    });
  }
});

// ---- ?v=2: the matches a version moved, behind its notice ----

// The Worker over the real object and the fake D1. `tab(query)` opens a socket as a visitor does and gives the end
// the object keeps. `gate(sql, fn)`: the next statement with `sql` in it waits for fn.
async function pushing(fn, { env = {}, skip } = {}) {
  await withRuntime(async () => {
    const state = fakeState();
    let live = null;
    const LIVE = { idFromName: (n) => n, get: () => ({ fetch: (url, init) => live.fetch(new Request(url, init)) }) };
    const w = setup({ env: { ...SUPA_ENV, VERSION_KEY, LIVE, ...env }, skip });
    const db = w.env.DB;
    let gated = null;
    w.env.DB = { prepare: (q) => {
      const st = db.prepare(q);
      if (!gated || !q.includes(gated.sql)) return st;
      const { fn: first } = gated;
      gated = null;
      for (const k of ['all', 'first']) {
        const real = st[k].bind(st);
        st[k] = async () => { await first(); return real(); };
      }
      return st;
    } };
    live = new Live(state, w.env);
    const tab = async (query = '?v=2', headers = {}) => {
      assert.equal((await w.fetch(wsRequest({ ...SITE, ...headers }, 'GET', query))).status, 101);
      return state.sockets.at(-1);
    };
    const copy = async () => (await w.get('/api/latest')).body;
    await fn({ w, state, live, tab, copy, gate: (sql, first) => { gated = { sql, fn: first }; } });
  });
}

const US = 'latest-supa-us';
const EU = 'latest-supa-eu';
// A match `rise` points up, its tower held by `owner`.
const risen = (id, rise, owner = 'Red', extra = {}) => {
  const scores = [1000 + rise, 2000, 3000];
  const maps = [{ id: 38, objectives: [{ id: '38-20', type: 'Tower', owner, points_capture: 4 }] }];
  return { id, scores, live: { ...liveOf(id, NA_WEEK, scores), maps, ...extra } };
};
const binaries = (ws) => ws.sent.filter((m) => typeof m !== 'string');
const opened = (m) => gunzipSync(Buffer.from(m)).toString();

test('the matches of a push: only a ?v=2 socket gets them, after the notice, each entry as /api/latest serves it at that version, one gzip for all', async () => {
  await pushing(async ({ w, tab, copy }) => {
    await pushV2(w, US, [risen('1-1', 0), risen('1-2', 0), risen('1-3', 0)]);
    const first = JSON.parse(await copy()).at;
    const [old, a, b] = [await tab(''), await tab(), await tab()];
    a.sent.length = 0;
    w.advance(10e3);
    // 1-1's tower turns, so the copy carries what each team took; 1-3 comes with the score it had and moves nothing.
    assert.equal(await pushV2(w, US, [risen('1-1', 10, 'Blue'), risen('1-2', 10), risen('1-3', 0)]), 200);
    const { at } = JSON.parse(await copy());
    assert.deepEqual(a.sent.map((m) => typeof m), ['string', 'object'], 'the notice first');
    assert.equal(JSON.parse(a.sent[0]).version, vname(at));
    const text = opened(a.sent[1]);
    const head = `{"version":"${vname(at)}","prev":${first},"matches":[`;
    assert.ok(text.startsWith(head) && text.endsWith(']}'), text.slice(0, 120));
    const entries = text.slice(head.length, -2);
    assert.ok((await copy()).startsWith(`{"at":${at},"matches":[${entries},{"id":"1-3"`), 'byte for byte, and only the two that moved');
    assert.equal(JSON.parse(text).matches[0].taken.points.blue, 4);
    assert.equal(binaries(b)[0], a.sent[1], 'the same buffer to each');
    assert.equal(binaries(old).length, 0);
    // The same scores again: nothing moved, nothing sent.
    w.advance(10e3);
    await pushV2(w, US, [risen('1-1', 10, 'Blue')]);
    assert.equal(a.sent.length, 2);
  });
});

test('the matches of a push: with no ?v=2 socket open none are made', async () => {
  await pushing(async ({ w, tab }) => {
    await tab('');
    (await tab()).readyState = 2;
    let asked = 0;
    const { prepare } = w.env.DB;
    w.env.DB = { prepare: (q) => { if (q.includes('AS prev')) asked++; return prepare(q); } };
    await pushV2(w, US, [risen('1-1', 0)]);
    assert.equal(asked, 0);
  });
});

test('the matches of a push: only the exact ?v=2 asks for them, and a header of the visitor\'s does not', async () => {
  await pushing(async ({ w, state, tab }) => {
    const plain = ['', '?v=1', '?v=2&x=1', '?v=02', '?V=2', '?v=2&v=2'];
    for (const query of plain) await tab(query, { 'x-live-format': '2' });
    await tab();
    await pushV2(w, US, [risen('1-1', 0)]);
    assert.deepEqual(state.sockets.map((ws) => binaries(ws).length), [...plain.map(() => 0), 1]);
  });
});

test('the object: ?v=2 sockets and the others share each ceiling', async () => {
  for (const [n, peerOf, code] of [[300, (i) => String(i), 4013], [20, () => 'one', 1013]]) {
    await pushing(async ({ state, tab }) => {
      for (let i = 0; i < n; i++) await tab(i % 2 ? '?v=2' : '', { 'cf-connecting-ip': peerOf(i) });
      assert.equal(state.sockets.length, n);
      for (const query of ['', '?v=2']) {
        await tab(query, { 'cf-connecting-ip': peerOf(n) });
        assert.equal(state.sockets.length, n, `${code} on ${query}`);
      }
    });
  }
});

// A tab as js/api.js has it: a binary counts only over a copy held up to its `prev`.
function follow(copy, messages) {
  const from = JSON.parse(copy);
  const tab = { at: from.at, rows: new Map(from.matches.map((m) => [m.id, m])) };
  for (const { version, prev, matches } of messages) {
    if (parseInt(version, 10) <= tab.at || prev > tab.at) continue;
    for (const m of matches) tab.rows.set(m.id, m);
    tab.at = parseInt(version, 10);
  }
  return tab;
}

test('the matches of a push: two messages that cross, before the write or after it, never leave a tab at the newest version without all of it', async () => {
  for (const [name, sql, prevs] of [
    // The other message lands between this one's first read and its write: this one follows it.
    ['before', 'SELECT id, start, at, taken_red', (v0) => [v0, v0 + 10]],
    // It lands between this one's write and its `prev`, over the rows the copy had.
    ['after', 'AS prev', (v0) => [v0 + 10, 0]]
  ]) {
    await pushing(async ({ w, tab, copy, gate }) => {
      await pushV2(w, US, [risen('1-1', 0), risen('1-2', 0)]);
      const start = await copy();
      const v0 = JSON.parse(start).at;
      const ws = await tab();
      w.advance(10e3);
      gate(sql, () => pushV2(w, EU, [risen('1-2', 10)]));
      assert.equal(await pushV2(w, US, [risen('1-1', 10)]), 200);
      const got = binaries(ws).map((m) => JSON.parse(opened(m)));
      assert.deepEqual(got.map((m) => m.prev), prevs(v0), name);
      const end = JSON.parse(await copy());
      assert.equal(end.at, v0 + 11);
      const [x, y] = got;
      const whole = [[], [x], [y], [x, y], [y, x]].map((heard) => follow(start, heard)).filter((t) => t.at === end.at);
      assert.equal(whole.length, 1, 'one order brings the newest version');
      for (const t of whole) assert.deepEqual([...t.rows.values()], end.matches, name);
    });
  }
});

test('the matches of a push: a first version, with no row but its own, follows nothing', async () => {
  await pushing(async ({ w, tab }) => {
    const ws = await tab();
    await pushV2(w, US, [risen('1-1', 0)]);
    assert.equal(JSON.parse(opened(binaries(ws)[0])).prev, 0);
  });
});

test('the matches of a push: without a version, the counts, D1 or a size the page takes, the notice goes alone and the message is taken', async (sub) => {
  // 60 KB a gzip cannot close under half.
  const noise = () => ({ pad: randomBytes(30e3).toString('hex') });
  for (const [name, { opts, fail, matches = [risen('1-1', 0)], why = [] }] of Object.entries({
    'no VERSION_KEY': { opts: { env: { VERSION_KEY: undefined } } },
    'no schema-008': { opts: { skip: ['schema-008-taken.sql'] } },
    'D1 fails': { fail: () => { throw new Error('D1_ERROR'); }, why: [/D1_ERROR/] },
    'past 64 KB closed': { matches: ['1-1', '1-2', '1-3', '1-4'].map((id) => risen(id, 0, 'Red', noise())), why: [/closed: \d+ bytes/] }
  })) {
    await sub.test(name, () => pushing(async ({ w, tab, gate }) => {
      const ws = await tab();
      if (fail) gate('AS prev', fail);
      const { r, lines } = await quiet(() => pushV2(w, US, matches));
      assert.equal(r, 200);
      assert.deepEqual(ws.sent.map((m) => typeof m), ['string'], 'the notice alone');
      const said = lines.filter((l) => l.push);
      assert.equal(said.length, why.length);
      why.forEach((re, i) => assert.match(said[i].why, re));
    }, opts));
  }
});

test('the matches of a push: 512 KB open go, one byte more does not', async () => {
  await pushing(async ({ w, live, tab }) => {
    const ws = await tab();
    const version = vname(Math.floor(w.now / 1000));
    const room = 512 * 1024 - `{"version":"${version}","prev":0,"matches":[]}`.length;
    const { lines } = await quiet(async () => {
      for (const n of [room, room + 1]) await live.sendMatches(version, () => ['1'.repeat(n)]);
    });
    assert.deepEqual(binaries(ws).map((m) => opened(m).length), [512 * 1024]);
    assert.match(lines.find((l) => l.push).why, /open: 524289 bytes/);
  });
});

test('the matches of a push: outside the answer to the reader, and a socket that throws does not stop the others', async () => {
  await pushing(async ({ w, state, tab, gate }) => {
    const waits = [];
    state.waitUntil = (p) => { waits.push(p); };
    const [gone, ws] = [await tab(), await tab()];
    gone.send = () => { throw new Error('closed'); };
    let release;
    gate('AS prev', () => new Promise((r) => { release = r; }));
    assert.equal(await pushV2(w, US, [risen('1-1', 0)]), 200, 'answered with the matches still held');
    await new Promise((r) => setImmediate(r));
    assert.deepEqual(ws.sent.map((m) => typeof m), ['string'], 'the notice does not wait for them');
    release();
    await Promise.all(waits);
    assert.equal(binaries(ws).length, 1);
  });
});

test('the object: a ?v=2 socket that stopped reading, over 64 KB queued, gets the notice and no binary; over 128 KB, neither; the others get both', async () => {
  const KB = 1024;
  await pushing(async ({ w, tab }) => {
    // No number: a runtime that does not say, and nobody is passed over.
    const queued = [undefined, 0, 64 * KB, 64 * KB + 1, 128 * KB, 128 * KB + 1];
    const tabs = [];
    for (const n of queued) {
      const ws = await tab();
      if (n !== undefined) ws.bufferedAmount = n;
      tabs.push(ws);
    }
    await pushV2(w, US, [risen('1-1', 0)]);
    const both = ['string', 'object'];
    assert.deepEqual(tabs.map((ws) => ws.sent.map((m) => typeof m)), [both, both, both, ['string'], ['string'], []]);
  });
});

test('the object: a socket closing with its queue still held counts for its address and for the ceiling; with the queue gone, or not told, it does not', async () => {
  for (const [n, peerOf] of [[300, (i) => String(i)], [20, () => 'one']]) {
    for (const [left, enters] of [[1, false], [0, true], [undefined, true]]) {
      await pushing(async ({ state, tab }) => {
        for (let i = 0; i < n; i++) await tab('?v=2', { 'cf-connecting-ip': peerOf(i) });
        for (const ws of state.sockets) Object.assign(ws, { readyState: 2 }, left === undefined ? {} : { bufferedAmount: left });
        await tab('?v=2', { 'cf-connecting-ip': peerOf(n) });
        assert.equal(state.sockets.length, enters ? n + 1 : n, `${n} sockets, ${left} bytes left`);
      });
    }
  }
});

test('the object: a socket that left with its queue still held counts for its address and for the ceiling, until the queue is gone or 10 min passed', async () => {
  for (const [n, peerOf] of [[300, (i) => String(i)], [20, () => 'one']]) {
    for (const [left, after, enters] of [[1, () => {}, false], [0, () => {}, true], [undefined, () => {}, true],
      [1, ({ gone }) => { for (const ws of gone.slice(-2)) ws.bufferedAmount = 0; }, true], [1, ({ w }) => w.advance(10 * 60e3 - 1), false], [1, ({ w }) => w.advance(10 * 60e3), true]]) {
      await pushing(async ({ w, live, state, tab }) => {
        for (let i = 0; i < n; i++) await tab('?v=2', { 'cf-connecting-ip': peerOf(i) });
        // The runtime lists a socket no more once the tab's close came, and goes on sending it what is queued.
        const gone = state.sockets.splice(0);
        const real = Date.now;
        Date.now = () => w.now;
        for (const ws of gone) { if (left !== undefined) ws.bufferedAmount = left; live.webSocketClose(ws, 1000, '', true); }
        Date.now = real;
        after({ w, gone });
        await tab('?v=2', { 'cf-connecting-ip': 'two' });
        assert.equal(state.sockets.length, enters || n === 20 ? 1 : 0, `${n} left, another address`);
        await tab('?v=2', { 'cf-connecting-ip': peerOf(0) });
        assert.equal(state.sockets.length, enters ? 2 : n === 20 ? 1 : 0, `${n} left, ${left} bytes`);
      });
    }
  }
});

test('the object: whether the runtime tells a socket\'s queue is logged once per waking, with a ?v=2 socket open', async () => {
  for (const [amount, said] of [[0, 'number'], [undefined, 'undefined']]) {
    await pushing(async ({ w, tab }) => {
      const queue = async (rise) => (await quiet(() => pushV2(w, US, [risen('1-1', rise)]))).lines.filter((l) => l.queue).map((l) => l.queue);
      await tab('');
      assert.deepEqual(await queue(0), []);
      (await tab()).bufferedAmount = amount;
      w.advance(10e3);
      assert.deepEqual(await queue(10), [said]);
      w.advance(10e3);
      assert.deepEqual(await queue(20), []);
    });
  }
});
