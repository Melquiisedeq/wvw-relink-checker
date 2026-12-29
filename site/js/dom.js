'use strict';
// DOM handles looked up once, the in-memory caches shared across requests, and the explanation bubble.

const guildInput  = document.getElementById('guildInput');
const runBtn      = document.getElementById('runBtn');
const standingsGridNA   = document.getElementById('standingsGridNA');
const standingsGridEU   = document.getElementById('standingsGridEU');
// 'eu' when EU's column is on the left (js/region.js and the swap button).
const railFirst = () => (document.documentElement.dataset.railFirst === 'eu' ? 'eu' : 'na');
const standingsStatusNA = document.getElementById('standingsStatusNA');
const standingsStatusEU = document.getElementById('standingsStatusEU');
const relinkBanner = document.getElementById('relinkBanner');
const teamsNotice = document.getElementById('teamsNotice');

let wvwMapCache = null;              // { na: {guid: teamId}, eu: {guid: teamId} }
let wvwMapCachedAt = 0;
let wvwMapAsk = null;                // { askedAt, tables }: the request under way
const guildNameCache = new Map();    // guildId -> { ok, data } | { ok: false, error }
const teamToMatchId = new Map();     // teamId -> matchId
const matchDataCache = new Map();    // matchId -> match object from the API

// The hour in the visitor's own clock and language. Building the formatter is most of the cost of
// toLocaleTimeString, so one is kept, until the clock's offset from UTC changes with the page open. Two zones on
// the same offset today count as one.
let hourFormat = null, hourZone = null;
function hourText(ms) {
  const at = new Date(ms);
  if (Number.isNaN(at.getTime())) return String(at);
  const zone = new Date().getTimezoneOffset();
  if (!hourFormat || zone !== hourZone) {
    hourFormat = new Intl.DateTimeFormat([], { hour: '2-digit', minute: '2-digit' });
    hourZone = zone;
  }
  return hourFormat.format(at);
}

// ---- The explanation bubble ----
// A touch screen and a keyboard never show a `title`: the sentences that live in one (the relink bar's blocks, a
// tier arrow) open from the text itself. The live region is in the page before the press, so a screen reader
// reads what fills it.
const tipLive = document.createElement('div');
tipLive.className = 'explain-tip-live';
tipLive.setAttribute('role', 'status');
document.body.appendChild(tipLive);
let tipAnchor = null;

// Under the box, centred on it, held 8 px inside the window; over it when only there it fits. `blocks`: the boxes of
// its group; the bubble goes under the ones stacked below the box, where it fits there.
function tipSpot(box, w, h, vw, vh, blocks = []) {
  const left = Math.max(8, Math.min(box.left + box.width / 2 - w / 2, vw - w - 8));
  let top = Math.max(box.bottom, ...blocks.filter((b) => b.top >= box.bottom).map((b) => b.bottom)) + 8;
  if (top + h > vh - 8) top = box.bottom + 8;
  if (top + h > vh - 8 && box.top - h - 8 >= 8) top = box.top - h - 8;
  return { left: Math.round(left), top: Math.round(top) };
}

function closeTip() {
  if (tipAnchor) tipAnchor.setAttribute('aria-expanded', 'false');
  tipAnchor = null;
  tipLive.textContent = '';
}

function placeTip() {
  const tip = tipLive.firstChild;
  if (!tipAnchor || !tip) return;
  if (!tipAnchor.isConnected) { closeTip(); return; }
  const bar = tipAnchor.closest('.relink-inner');
  const blocks = bar ? Array.from(bar.querySelectorAll('.explain-target'), (b) => b.getBoundingClientRect()) : [];
  const spot = tipSpot(tipAnchor.getBoundingClientRect(), tip.offsetWidth, tip.offsetHeight,
    document.documentElement.clientWidth, window.innerHeight, blocks);
  // Through the CSSOM: the CSP refuses a style attribute, not el.style.
  tip.style.left = `${spot.left}px`;
  tip.style.top = `${spot.top}px`;
}

function openTip(anchor) {
  closeTip();
  const tip = document.createElement('div');
  tip.className = 'explain-tip';
  tip.textContent = anchor.title;
  tipLive.appendChild(tip);
  tipAnchor = anchor;
  anchor.setAttribute('aria-expanded', 'true');
  placeTip();
}

// A redrawn bar or a replaced arrow takes its bubble with it.
function dropLostTip() {
  if (tipAnchor && !tipAnchor.isConnected) closeTip();
}

function makeTipTarget(el) {
  el.classList.add('explain-target');
  el.setAttribute('role', 'button');
  el.tabIndex = 0;
  el.setAttribute('aria-expanded', 'false');
  Promise.resolve().then(dropLostTip);
}

const tipTargetOf = (node) => (node && node.closest ? node.closest('.explain-target') : null);

document.addEventListener('click', (e) => {
  const t = tipTargetOf(e.target);
  if (!t) return;
  if (tipAnchor === t) closeTip();
  else openTip(t);
});
document.addEventListener('keydown', (e) => {
  if (e.repeat) return;
  if (e.key === 'Escape' && tipAnchor) {
    const a = tipAnchor;
    closeTip();
    a.focus();
    return;
  }
  if ((e.key === 'Enter' || e.key === ' ') && e.target === tipTargetOf(e.target)) {
    e.preventDefault();
    e.target.click();
  }
});
// In capture: it closes before any button's own click listener runs.
document.addEventListener('pointerdown', (e) => {
  if (tipAnchor && !tipAnchor.contains(e.target)) closeTip();
}, true);
// Focus gone to another element (Tab); a press is the listener above's, and the window losing focus keeps it.
document.addEventListener('focusout', (e) => {
  if (e.target === tipAnchor && e.relatedTarget) closeTip();
});
let tipFrame = 0;
const followTip = () => {
  if (!tipAnchor || tipFrame) return;
  tipFrame = requestAnimationFrame(() => { tipFrame = 0; placeTip(); });
};
window.addEventListener('scroll', followTip, { passive: true });
window.addEventListener('resize', followTip);
