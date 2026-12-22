'use strict';
// LAB (never merged as it is): the page's side of a push that brings the matches it names. This is
// the draft of the final code; js/api.js calls it from pushOpen and pushMessage.
//
// On the socket asked as /api/ws?v=2 each version still comes as the text notice, which sets the
// read of /api/latest?v= as ever, and right after it as one binary message: gzip of
//   {"version": "<at>.<tag>", "prev": <at>, "matches": [the entries this version moved, as /api/latest serves them]}
// `prev` is the version it was written over. Applied, it cancels that read. Anything else (it does
// not open, is too large, follows a version this page does not hold, or fails a check) does nothing:
// the read set by the notice brings the whole copy.
const PUSH_DATA_MAX = 64 * 1024;       // bytes, as they come
const PUSH_DATA_OPEN_MAX = 512 * 1024; // bytes, opened
// The least the notice's read waits on such a socket: the binary that cancels it is right behind.
const PUSH_DATA_WAIT_MS = 1000;
let pushDataChain = Promise.resolve();

const pushDataAble = () => typeof DecompressionStream === 'function';

// One at a time, in the order they came: each one's `prev` is the one before.
function pushData(ws, data) {
  if (!(data instanceof ArrayBuffer) || !data.byteLength || data.byteLength > PUSH_DATA_MAX) return;
  pushDataChain = pushDataChain.then(() => pushDataTake(ws, data)).catch(() => { /* the read is on its way */ });
}

// The text, or throws: the size is counted as it opens, so a small message cannot fill the memory.
async function pushDataOpen(data) {
  const reader = new Blob([data]).stream().pipeThrough(new DecompressionStream('gzip')).getReader();
  const decoder = new TextDecoder();
  let text = '', size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) return text + decoder.decode();
    size += value.byteLength;
    if (size > PUSH_DATA_OPEN_MAX) {
      reader.cancel().catch(() => {});
      throw new Error('too large');
    }
    text += decoder.decode(value, { stream: true });
  }
}

async function pushDataTake(ws, data) {
  const text = await pushDataOpen(data);
  const msg = JSON.parse(text);
  const version = msg && typeof msg.version === 'string' ? PUSH_VERSION_RE.exec(msg.version) : null;
  const list = msg && Array.isArray(msg.matches) ? msg.matches : [];
  const at = version ? Number(version[1]) : 0;
  // The notice came first and passed the clock's check: a version it did not name is refused.
  if (!at || at > pushHeard || at <= latestHeldAt || !list.length || list.length > LATEST_MATCHES_MAX) return;
  if (!Number.isSafeInteger(msg.prev) || msg.prev >= at || msg.prev > latestHeldAt) return;
  // A match the page has not read yet could not be kept, and a week turning is judged over all of a
  // region's matches (copyWeekHeldBack): both take the whole copy.
  if (!list.every((e) => e && newestMatches.has(e.id))) return;
  if (['NA', 'EU'].some((region) => regionResetting(region, steadyNow()))) return;
  const bodies = await latestBodies(list, text);
  if (bodies.length !== list.length) return;
  if (pushSocket !== ws || document.visibilityState === 'hidden') return;
  latestHeldAt = Math.max(latestHeldAt, at);
  floorClock();
  latestAskedAt = Date.now();
  if (at >= pushHeard) {
    clearTimeout(pushReadTimer);
    pushReadTimer = null;
  }
  pushOk = true;
  pushFails = 0;
  offerLate(bodies);
  pushLanded();
}
