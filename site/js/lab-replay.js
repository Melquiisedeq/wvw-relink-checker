'use strict';
// LAB (never merged). Plays the recording (lab-recording.js) as if it were the server: the page's
// clock, its reads of /api and of the matches, and the push socket. Loaded before js/api.js, which
// then runs as it is. Nothing here is a draft of the final code: that is js/push-data.js.

// The unit tests load every script over a fake page: there the lab stands aside.
const labLive = typeof DecompressionStream === 'function' && typeof CompressionStream === 'function';

// The page lives at the time of the recording, so every age, countdown and skirmish is right.
const labRealDate = Date;
const labShift = LAB_REC.t0 - labRealDate.now();
if (labLive) globalThis.Date = new Proxy(labRealDate, {
  construct: (T, a) => (a.length ? new T(...a) : new T(T.now() + labShift)),
  apply: (T) => new T(T.now() + labShift).toString(),
  get: (T, k) => (k === 'now' ? () => T.now() + labShift : Reflect.get(T, k))
});

const LAB_KEY = 'wvw-lab-v1';
const labPrefs = { form: 'today', open: true };
try {
  const v = JSON.parse(localStorage.getItem(LAB_KEY) || 'null');
  if (v && (v.form === 'today' || v.form === 'new')) labPrefs.form = v.form;
  if (v && typeof v.open === 'boolean') labPrefs.open = v.open;
  // Another play's own readings of the fights would follow the page into this one.
  if (labLive) localStorage.removeItem('wvw-fight-v1');
} catch { /* storage off: the defaults */ }

// ---- The recording, version by version ---------------------------------------------------
const labPatch = (a, d) => {
  if (d === undefined) return a;
  if (Array.isArray(d)) return d[0];
  const o = Array.isArray(a) ? a.slice() : { ...a };
  for (const k in d) o[k] = labPatch(a[k], d[k]);
  return o;
};
// labVersions[i]: { t, at, name, size, moved: [ids], held: id -> entry }, 0 the copy the page opens on.
const labName = (at) => at + '.' + '0'.repeat(32);
const labVersions = [{ t: LAB_REC.t0, at: LAB_REC.at, size: 0, moved: [], held: new Map(LAB_REC.base.map((e) => [e.id, e])) }];
for (const v of LAB_REC.versions) {
  const held = new Map(labVersions[labVersions.length - 1].held);
  for (const id in v.m) held.set(id, labPatch(held.get(id), v.m[id]));
  labVersions.push({ t: v.t, at: v.at, size: v.size, moved: Object.keys(v.m), held });
}
const labIndex = () => {
  const now = Date.now();
  let i = 0;
  while (i + 1 < labVersions.length && labVersions[i + 1].t <= now) i++;
  return i;
};
const labEntries = (i, ids) => (ids || [...labVersions[i].held.keys()]).map((id) => labVersions[i].held.get(id)).filter(Boolean);
const labWhole = (i) => JSON.stringify({ at: labVersions[i].at, matches: labEntries(i) });
const labNotice = (i, ids) => JSON.stringify({
  matches: labEntries(i, ids).map((e) => ({ id: e.id, start: e.start, score: e.score, at: e.at })), version: labName(labVersions[i].at)
});
// What the server's object would send in the new form: the matches this version moved, as
// /api/latest serves them, and the version it follows.
async function labPacked(i) {
  const v = labVersions[i];
  const text = JSON.stringify({ version: labName(v.at), prev: labVersions[i - 1].at, matches: labEntries(i, v.moved) });
  return new Response(new Blob([text]).stream().pipeThrough(new CompressionStream('gzip'))).arrayBuffer();
}
// The game's own body: the same, with the finished skirmishes in front.
const labGameBody = (e) => {
  const past = LAB_REC.history[e.id[0]].matches[e.id] || [];
  return { ...e.body, skirmishes: past.concat(e.body.skirmishes) };
};

// ---- What the page really read, for the proof ---------------------------------------------
const labReal = { reads: 0, readBytes: 0, texts: 0, textBytes: 0, packs: 0, packBytes: 0, asked: [] };

// ---- The reads ----------------------------------------------------------------------------
function labAnswer(url) {
  const i = labIndex();
  const u = new URL(url, location.href);
  const ours = u.origin === location.origin;
  if (ours && u.pathname === '/api/latest') {
    const want = u.searchParams.get('v');
    const k = want ? labVersions.findIndex((v) => labName(v.at) === want) : i;
    if (k < 0 || k > i) return 404;
    labReal.asked.push(want ? 'version ' + k : 'plain ' + k);
    if (want) { labReal.reads++; labReal.readBytes += labVersions[k].size; }
    return labWhole(k);
  }
  if (ours && u.pathname === '/api/latest/summary') {
    return JSON.stringify(Object.fromEntries(labEntries(i).map((e) => [e.id, { start: e.start, score: e.score, at: e.at, by: e.by }])));
  }
  if (ours && /^\/api\/history\/[12]$/.test(u.pathname)) {
    const h = LAB_REC.history[u.pathname.slice(-1)];
    labReal.asked.push('history');
    return u.searchParams.get('v') === String(h.v) ? JSON.stringify(h) : 404;
  }
  if (ours && u.pathname === '/api/kills') {
    const now = Date.now();
    const k = LAB_REC.kills.filter((s) => s.t <= now).pop() || LAB_REC.kills[0];
    return JSON.stringify({ ...k.d, rows: k.d.rows.filter((r) => r[0] <= now) });
  }
  if (ours && u.pathname === '/api/relink') return JSON.stringify(LAB_REC.relink);
  if (ours && u.pathname.startsWith('/api/')) return 404;
  if (u.origin !== 'https://api.guildwars2.com') return null;
  const timer = /^\/v2\/wvw\/timers\/(lockout|teamAssignment)$/.exec(u.pathname);
  if (timer) return JSON.stringify(LAB_REC.timers[timer[1]]);
  if (!/^\/v2\/wvw\/matches(\/|$)/.test(u.pathname)) return null;
  const all = labEntries(i);
  const ids = u.searchParams.get('ids');
  const id = u.searchParams.get('id') || u.pathname.split('/')[4];
  const world = Number(u.searchParams.get('world'));
  if (ids) return JSON.stringify(all.filter((e) => ids === 'all' || ids.split(',').includes(e.id)).map(labGameBody));
  if (!id && !world) return JSON.stringify(all.map((e) => e.id));
  const one = all.find((e) => (id ? e.id === id : Object.values(e.body.all_worlds).some((l) => l.includes(world))));
  return one ? JSON.stringify(labGameBody(one)) : 404;
}
const labRealFetch = globalThis.fetch;
if (labLive) globalThis.fetch = async (url, options) => {
  const got = labAnswer(String(url));
  if (got === null) return labRealFetch.call(globalThis, url, options);
  await new Promise((r) => setTimeout(r, 120));
  const headers = { 'content-type': 'application/json', date: new Date().toUTCString() };
  return got === 404 ? new Response('not found\n', { status: 404, headers }) : new Response(got, { headers });
};

// ---- The socket ---------------------------------------------------------------------------
const labPushUrl = labLive ? 'wss://wvwrelink.com/api/ws' : null;
const labIsNew = () => labLive && labPrefs.form === 'new';
const labSockets = new Set();
let labDrop = false;       // the next version's message is lost on the way
let labLost = 0;           // the version that was lost, until the next one is told
if (labLive) globalThis.WebSocket = class LabSocket {
  constructor(url) {
    this.packed = new URL(url).searchParams.get('v') === '2';
    this.readyState = 0;
    labSockets.add(this);
    setTimeout(() => {
      if (this.readyState !== 0) return;
      this.readyState = 1;
      if (this.onopen) this.onopen({});
      this.give(labNotice(labTold));
    }, 80);
  }
  give(data) { if (this.readyState === 1 && this.onmessage) this.onmessage({ data }); }
  send(text) { if (text === 'ping') setTimeout(() => this.give('pong'), 40); }
  close() { this.readyState = 3; labSockets.delete(this); }
};

// ---- What each form spends, whichever is on -----------------------------------------------
// Today: the notice, then the whole copy. New: the notice and the packed matches; after a lost
// message, the whole copy once. Counted while the tab is visible, as the socket is open only then.
// `usual` is what the hour is worked out from: every version told, a message lost on purpose left out.
const labSpent = { today: { bytes: 0, asks: 0, usual: 0 }, new: { bytes: 0, asks: 0, usual: 0 }, ms: 0, versions: 0 };
let labTold = 0;
let labTickAt = 0;
async function labTell(i) {
  labTold = i;
  if (document.visibilityState === 'hidden') { labLost = 0; return; }
  const v = labVersions[i];
  const notice = labNotice(i, v.moved);
  const packed = await labPacked(i);
  labSpent.versions++;
  labSpent.today.usual += notice.length + v.size;
  labSpent.new.usual += notice.length + packed.byteLength;
  if (labDrop) {
    labDrop = false;
    labLost = i;
    if (typeof labSay === 'function') labSay('lost', i);
    return;
  }
  const gap = labLost > 0;
  labLost = 0;
  for (const s of labSockets) s.give(notice);
  labReal.texts++; labReal.textBytes += notice.length;
  for (const s of labSockets) if (s.packed) { s.give(packed.slice(0)); labReal.packs++; labReal.packBytes += packed.byteLength; }
  labSpent.today.bytes += notice.length + v.size;
  labSpent.today.asks++;
  labSpent.new.bytes += notice.length + packed.byteLength + (gap ? v.size : 0);
  labSpent.new.asks += gap ? 1 : 0;
  if (typeof labSay === 'function') labSay(gap ? 'after' : 'told', i, packed.byteLength);
}
let labTelling = false;
if (labLive) setInterval(async () => {
  const now = performance.now();
  if (!labTickAt) labTickAt = now;
  if (document.visibilityState !== 'hidden' && labIndex() < labVersions.length - 1) labSpent.ms += now - labTickAt;
  labTickAt = now;
  if (labTelling) return;
  labTelling = true;
  try { while (labTold < labIndex()) await labTell(labTold + 1); } finally { labTelling = false; }
}, 250);
