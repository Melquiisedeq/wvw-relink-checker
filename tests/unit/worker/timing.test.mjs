// The temporary timing lines (worker/index.mjs): a drawn push and a version read the cache
// misses say where their time went, and change nothing else.
// Run: node --test "tests/unit/**/*.test.mjs"
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { EU_WEEK, setup, SUPA_ENV, pushV2, SUPA, quiet, withCache, fakeLive, pinned, VERSION_KEY, vname } from './harness.mjs';

const DRAWN = 0;
const NOT_DRAWN = 0.5;

const board = { vp: [500, 400, 300], skirmishes: [[53, 100, 200, 300], [54, 1, 2, 3]] };
const entries = (us, eu) => [
  { id: '1-1', scores: [us, 2000, 3000], board, hist: { n: 53 } },
  { id: '2-1', start: EU_WEEK, scores: [eu, 2000, 3000] }
];
const push = (w, us, eu) => pushV2(w, 'latest-supa-us', entries(us, eu));

// Each query takes its kind's milliseconds of the harness clock, and says half of them were SQL.
// The history's outlasts the queries started after it.
const COST = [
  [/^UPDATE source/, 40], [/^SELECT id, start, at,/, 3], [/^INSERT INTO latest/, 50], [/^SELECT id, start, score, at FROM latest$/, 5],
  [/^INSERT INTO board/, 20], [/^INSERT INTO history/, 100], [/^INSERT OR IGNORE INTO kills/, 24],
  [/^(UPDATE|INSERT INTO) recent/, 60], [/./, 2]
];
// The Worker's own time before a query, with none in flight unless an earlier one still runs.
const GAP = [/^(INSERT OR IGNORE INTO kills|(UPDATE|INSERT INTO) recent)/, 6];
function slow(w) {
  const real = w.env.DB;
  const flying = [];
  // The query whose end comes first ends first and takes the clock there, so queries overlap.
  const land = () => {
    flying.sort((a, b) => a.end - b.end);
    const q = flying.shift();
    w.advance(q.end - w.now);
    q.done();
    if (flying.length) setImmediate(land);
  };
  const takes = (ms) => new Promise((done) => {
    if (!flying.length) setImmediate(land);
    flying.push({ end: w.now + ms, done });
  });
  const wrap = (st, ms) => {
    const go = async (how) => {
      const landed = takes(ms);
      const out = await st[how]();
      await landed;
      if (how !== 'first') out.meta.duration = ms / 2;
      return out;
    };
    return { bind: (...a) => wrap(st.bind(...a), ms), run: () => go('run'), all: () => go('all'), first: () => go('first') };
  };
  w.env.DB = {
    prepare: (q) => {
      if (GAP[0].test(q)) w.advance(GAP[1]);
      return wrap(real.prepare(q), COST.find(([re]) => re.test(q))[1]);
    }
  };
}

// A query matching `re` fails.
function failing(w, re) {
  const real = w.env.DB;
  const down = async () => { throw new Error('D1 is down'); };
  const broken = { bind: () => broken, run: down, all: down, first: down };
  w.env.DB = { prepare: (q) => (re.test(q) ? broken : real.prepare(q)) };
}

const tables = (w) => ['source', 'latest', 'board', 'history', 'kills', 'recent']
  .map((t) => [t, w.sql.prepare('SELECT * FROM ' + t).all()]);

test('timing: a drawn push answers and stores as one that is not, and only under 1 in 20 is drawn', async () => {
  const run = async (draw) => {
    const w = setup({ env: SUPA_ENV });
    w.drawing(draw);
    const out = [];
    const { lines } = await quiet(async () => {
      for (const [us, eu] of [[1000, 1000], [1100, 1000], [1100, 1000]]) {
        out.push(await push(w, us, eu));
        w.advance(120e3);
      }
    });
    return { out, rows: tables(w), said: lines.filter((l) => !l.timing), timed: lines.flatMap((l) => (l.timing ? [l.timing] : [])) };
  };
  const plain = await run(NOT_DRAWN);
  const drawn = await run(DRAWN);
  assert.deepEqual([drawn.out, drawn.rows, drawn.said], [plain.out, plain.rows, plain.said]);
  // The third push moves nothing, so tells no tab.
  assert.deepEqual([plain.timed, drawn.timed], [[], ['tell', 'push', 'tell', 'push', 'push']]);
  assert.equal((await run(0.049)).timed.length, 5);
  assert.equal((await run(0.05)).timed.length, 0);
});

test('timing: a drawn push says what each kind of query took, and the notice to the tabs on a line of its own', async () => {
  let w = null;
  const live = fakeLive(async () => { w.advance(9); return new Response('ok'); }, {
    relay: (r, pass) => {
      const read = r.arrayBuffer.bind(r);
      r.arrayBuffer = async () => { const b = await read(); w.advance(7); return b; };
      return pass();
    }
  });
  const waits = [];
  w = setup({ env: { ...SUPA_ENV, LIVE: live.ns }, ctx: { waitUntil: (p) => waits.push(p) } });
  slow(w);
  // The answer's status, then the writes and the lines past it.
  const whole = () => pinned(w, async () => { const s = await push(w, w.drawn ? 1100 : 1000, 1000); await Promise.all(waits); return s; });
  await quiet(whole);
  w.advance(120e3);
  w.drawing(DRAWN);
  w.drawn = true;
  const { r, lines } = await quiet(whole);
  assert.equal(r, 200);
  const sent = (await live.relayed[1].arrayBuffer()).byteLength;
  assert.deepEqual(lines.find((l) => l.timing === 'push'), {
    // `total` ends at the answer (`told` and the notice's 9); the kills and the rebuild past it are among the trips all the same.
    timing: 'push', source: 'latest-supa-us', woke: 0, status: 200, total: 116, told: 107, body: 7, before: 7, trips: 11, db: 168, sql: 134, payload: sent,
    taken: 3, takenSql: 1.5, latest: 50, latestSql: 25, jumps: 5, jumpsSql: 2.5,
    board: 20, boardSql: 10, history: 100, historySql: 50, kills: 24, killsSql: 12,
    // The recent row is read with first(), which gives no SQL time.
    rebuildRead: 4 * 2, rebuildReadSql: 3 * 1, rebuildWrite: 60, rebuildWriteSql: 30
  });
  assert.deepEqual(lines.filter((l) => l.timing === 'tell'), [{ timing: 'tell', source: 'latest-supa-us', ms: 9 }]);
});

test('timing: `claim` is what the replay guard took of D1, on a push that read and copied it, and absent from one that did not', async () => {
  const waits = [];
  const w = setup({ env: SUPA_ENV, ctx: { waitUntil: (p) => waits.push(p) } });
  slow(w);
  w.drawing(DRAWN);
  const claims = [];
  for (const us of [1000, 1100]) {
    const { lines } = await quiet(() => pinned(w, async () => { await push(w, us, 1000); await Promise.all(waits); }));
    const { claim, claimSql } = lines.find((l) => l.timing === 'push');
    claims.push([claim, claimSql]);
    w.advance(120e3);
  }
  // The read, 2, is a first(), which gives no SQL time; the copy is 40.
  assert.deepEqual(claims, [[2 + 40, 20], [undefined, undefined]]);
});

test('timing: a drawn push that is refused says the status it answered', async () => {
  const w = setup({ env: SUPA_ENV });
  w.drawing(DRAWN);
  const { r, lines } = await quiet(() => w.post('latest-supa-us', '{}\n', { key: SUPA['latest-supa-us'] }));
  assert.equal(r, 422);
  assert.equal(lines.find((l) => l.timing === 'push').status, 422);
});

test('timing: a drawn push does not wait for the notice to the tabs', async () => {
  let release;
  const held = new Promise((r) => { release = r; });
  const waits = [];
  const live = fakeLive(async () => { await held; return new Response('ok'); });
  const w = setup({ env: { ...SUPA_ENV, LIVE: live.ns }, ctx: { waitUntil: (p) => waits.push(p) } });
  w.drawing(DRAWN);
  await quiet(async () => {
    let answered = null;
    const pushed = push(w, 1000, 1000).then((s) => { answered = s; });
    let timer;
    await Promise.race([pushed, new Promise((r) => { timer = setTimeout(r, 5000); })]);
    clearTimeout(timer);
    const early = answered;
    release();
    await pushed;
    await Promise.all(waits);
    assert.equal(early, 200);
  });
});

test('timing: a failing query ends a drawn push as it ends any other, and is counted', async () => {
  const run = async (draw, re) => {
    const w = setup({ env: SUPA_ENV });
    w.drawing(draw);
    failing(w, re);
    const { r, lines } = await quiet(() => push(w, 1000, 1000).then(String, String));
    return { r, rows: tables(w), said: lines.filter((l) => !l.timing), line: lines.find((l) => l.timing === 'push') };
  };
  for (const re of [/^SELECT t, received FROM source/, /^SELECT id, start, at,/]) {
    const plain = await run(NOT_DRAWN, re);
    const drawn = await run(DRAWN, re);
    assert.deepEqual([drawn.r, drawn.rows, drawn.said], [plain.r, plain.rows, plain.said]);
  }
  assert.equal((await run(DRAWN, /^SELECT id, start, at,/)).line.taken, 0);
});

test('timing: woke is 1 for the first push of the object only, drawn or not', async () => {
  const woke = async (first) => {
    const w = setup({ env: SUPA_ENV });
    const said = [];
    for (const [draw, us] of [[first, 1000], [DRAWN, 1100]]) {
      w.drawing(draw);
      const { lines } = await quiet(() => push(w, us, us));
      said.push(...lines.filter((l) => l.timing === 'push').map((l) => l.woke));
      w.advance(120e3);
    }
    return said;
  };
  assert.deepEqual(await woke(DRAWN), [1, 0]);
  assert.deepEqual(await woke(NOT_DRAWN), [0]);
});

test('timing: a version read the cache misses says its colo and times, a hit says nothing, both answer alike', async () => {
  const w = setup({ env: { ...SUPA_ENV, VERSION_KEY } });
  await quiet(() => push(w, 1000, 1000));
  const url = 'https://wvwrelink.com/api/latest?v=' + vname(Math.floor(w.now / 1000));
  slow(w);
  await withCache(async (caches) => {
    const match = caches.default.match;
    caches.default.match = async (k) => { w.advance(4); return match(k); };
    const read = async (cf) => {
      const req = new Request(url);
      if (cf) Object.defineProperty(req, 'cf', { value: cf });
      const { r, lines } = await quiet(() => w.call(req));
      return { answer: [r.status, r.headers.get('cache-control'), await r.text()], lines };
    };
    const miss = await read({ colo: 'GRU' });
    assert.deepEqual(miss.lines, [{ timing: 'read', colo: 'GRU', status: 200, total: 6, match: 4, latest: 2, latestSql: 1 }]);
    const hit = await read({ colo: 'GRU' });
    assert.deepEqual(hit.lines, []);
    assert.deepEqual(hit.answer, miss.answer);
    caches.store.clear();
    assert.equal((await read()).lines[0].colo, null);
  });
});

test('timing: a line the log refuses loses only the line', async () => {
  const w = setup({ env: { ...SUPA_ENV, VERSION_KEY } });
  w.drawing(DRAWN);
  const log = console.log;
  let refused = 0;
  console.log = (x) => { if (String(x).includes('"timing"')) { refused++; throw new Error('log is down'); } };
  try {
    assert.equal(await push(w, 1000, 1000), 200);
    assert.equal((await w.get('/api/latest?v=' + vname(Math.floor(w.now / 1000)))).status, 200);
  } finally {
    console.log = log;
  }
  assert.equal(refused, 3);
});
