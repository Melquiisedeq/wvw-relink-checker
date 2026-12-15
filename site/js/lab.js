// LAB (never merged). Card 163-0: telling the visitor that the game-updates panel has
// something new. Everything here is a prototype on the preview; js/news.js only calls in
// through one-line hooks. Loaded just before js/boot.js. Everything shown goes through
// textContent.

const LAB_KEY = 'wvw-lab-v1';
const LAB_VERSION = 5;          // bump when the defaults change: older saved choices are dropped
const LAB_SEEN_MS = 2000;       // on screen this long (half of it or more, tab visible) = seen
const LAB_FADE_MS = 2000;       // option (i): the badge fades this long after the line was seen
const LAB_DAYS_MS = 3 * 864e5;  // option (iii)
const LAB_COPY_DAY = Date.UTC(2026, 11, 15);
const LAB_SHEEN_EVERY_MS = 4000; // the solid notice's sheen, again while it stays (the relink title's period)
const LAB_SHEEN_MS = 1100;
const LAB_AWAY_READ_MS = 30 * 60000; // box 4: a hidden tab reads the notes again this often
const LAB_TAB_TITLE = '\u{1F514} New game update';
const LAB_TAB_FLIP_MS = 2000;

// The ready-made setups; a box changed by hand shows "Custom".
const LAB_SETUPS = {
  quiet: { mark: true, place: 'line', dot: true, notice: false, style: 's4', reread: true, after: '0', fade: 'seen', where: 'top' },
  notice: { mark: true, place: 'line', dot: true, notice: true, style: 's4', reread: true, after: '0', fade: 'seen', where: 'top' },
  day: { mark: true, place: 'day', dot: true, notice: true, style: 's4', reread: true, after: '0', fade: 'visit', where: 'top' },
  today: { mark: false, place: 'line', dot: false, notice: false, style: 's4', reread: false, after: '0', fade: 'seen', where: 'top' },
};

const LAB_ITEMS = [
  { type: 'button', label: 'Simulate', big: true, close: true, run: () => labSimulateAll() },
  { type: 'note', label: 'A new WvW line, a fix and a balance change of today: everything ticked below shows.' },
  { type: 'section', label: 'Setups' },
  { type: 'radio', key: 'setup', label: 'Setup', block: true, value: 'notice',
    options: { quiet: 'A · Quiet: badge on the line, dot on the filter, re-read', notice: 'B · Notice: A + the strip (S4)',
      day: 'C · Day: badge on the day, gone next visit, the strip (S4)', today: 'D · Today: the site now, nothing new', custom: 'Custom' } },
  { type: 'section', label: '1 · The "New" badge' },
  { type: 'check', key: 'mark', label: 'New badge', on: true },
  { type: 'radio', key: 'place', label: 'Where', sub: true, value: 'line', options: { line: 'On the line', day: 'On the day', both: 'Both' } },
  { type: 'radio', key: 'badge', label: 'Badge style', sub: true, value: 'solid', options: { outline: 'Outline', solid: 'Solid' } },
  { type: 'check', key: 'dot', label: 'Dot on a filter that hides something new', on: true },
  { type: 'radio', key: 'fade', label: 'The badge goes', block: true, value: 'seen',
    options: { seen: '(i) 2 s after it is seen', visit: '(ii) next visit, once seen', days: '(iii) 3 days after the note' } },
  { type: 'section', label: '2 · Notice when the panel is off screen' },
  { type: 'check', key: 'notice', label: 'Notice when the panel is off screen', on: true },
  { type: 'radio', key: 'style', label: 'Notice style', block: true, value: 's4',
    options: { s1: 'S1 · Pill (round 4)', s2: 'S2 · Solid pill', s3: 'S3 · Solid + sparks', s4: 'S4 · Strip like the teams notice' } },
  { type: 'radio', key: 'where', label: 'Where', sub: true, value: 'top', options: { top: 'Top', bottom: 'Bottom of the screen' } },
  { type: 'section', label: '3 · Read again on tab return' },
  { type: 'check', key: 'reread', label: 'Read the notes again when the tab comes back', on: true },
  { type: 'radio', key: 'after', label: 'If the last read is older than', sub: true, value: '0', options: { 0: '0 min (lab)', 10: '10 min', 30: '30 min' } },
  { type: 'section', label: '4 · Mark the tab when an update comes while you are away' },
  { type: 'check', key: 'tab', label: 'Mark the tab (dot on the icon, title flips)', on: true },
  { type: 'more', label: 'More' },
  { type: 'button', label: 'Simulate hotfix on a day already seen', close: true, run: () => labSimulate('hotfix') },
  { type: 'button', label: 'Simulate first visit', close: true, run: () => labFirstVisit() },
  { type: 'button', label: 'Simulate next visit', close: true, run: () => labNextVisit() },
  { type: 'button', label: 'Queue a note for the next tab return', close: true, show: () => labPrefs.reread, run: () => labQueue() },
  { type: 'button', label: 'Back to real', run: () => labBackToReal() },
];

// The invented lines, shaped as /api/notes serves them; n, the press, makes each one a new line.
const LAB_MAPS = ['Eternal Battlegrounds', 'Red Desert Borderlands', 'Green Alpine Borderlands', 'Blue Alpine Borderlands', 'Edge of the Mists'];
const labMap = (n) => `${LAB_MAPS[(n - 1) % LAB_MAPS.length]}${n > LAB_MAPS.length ? ` (${n})` : ''}`;
const LAB_SIMS = {
  all: [
    { section: 'World vs. World', type: 'wvw_rule', text: (n) => `Stonemist Castle: Now awards ${5 * n} more war score per tick while fully upgraded.` },
    { section: 'Bug Fixes', type: 'bug', text: (n) => `Fixed an issue that could stop siege golems from moving after being knocked off a ledge in the ${labMap(n)}.` },
    { section: 'Profession Skills', sub: 'Guardian', type: 'buff', text: (n) => `Shield of Absorption: Increased the barrier from 1,200 to ${(1200 + 300 * n).toLocaleString('en-US')} in WvW only.` },
  ],
  hotfix: [{ section: 'Bug Fixes', type: 'bug', text: (n) => `Fixed an issue that caused the Watchtower mastery to reveal enemies inside allied towers in the ${labMap(n)}.`, hotfix: true }],
  queued: [{ section: 'World vs. World', type: 'reward', text: (n) => `Skirmish chest: Now also awards ${n} Memor${n === 1 ? 'y' : 'ies'} of Battle for each tier reached.` }],
};
const LAB_SIM_NAMES = { all: 'a new update (WvW, fix, balance)', hotfix: 'a hotfix on a day already seen', queued: 'the queued note' };

let labOn = false;
let labPanel = null;
let labPill = null;
let labRealBody = null;     // the last answer (or the copy) before the invented lines
let labCopyUsed = false;
let labQueued = false;
let labLastRead = Date.now();
let labRec = { hosts: [], filters: [] };   // what the hooks saw while the panel was built
let labHosts = [];          // { el, keys, badge, fading }
let labFilterBtns = [];
let labVisibleKeys = new Set();
const labAnnounced = new Set();
let labIO = null;
const labTimers = new Map();
const labOnScreen = new Set();
let labPanelOnScreen = false;

const labEl = (tag, cls, text) => {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text !== undefined) e.textContent = text;
  return e;
};

// ---- preferences and the "seen" record --------------------------------
function labReadAll() {
  const p = { open: false };
  for (const it of LAB_ITEMS) if ('key' in it) p[it.key] = it.type === 'check' ? !!it.on : it.value;
  let news = { visit: 0, started: false, seen: {} };
  try {
    const v = JSON.parse(localStorage.getItem(LAB_KEY) || 'null');
    if (v && v.v === LAB_VERSION) {
      if (typeof v.open === 'boolean') p.open = v.open;
      for (const it of LAB_ITEMS) {
        if (it.type === 'check' && typeof v[it.key] === 'boolean') p[it.key] = v[it.key];
        if (it.type === 'radio' && Object.prototype.hasOwnProperty.call(it.options, v[it.key])) p[it.key] = v[it.key];
      }
      const n = v.news;
      if (n && typeof n === 'object' && n.seen && typeof n.seen === 'object') {
        news = { visit: Number(n.visit) || 0, started: n.started === true, seen: n.seen };
      }
    }
  } catch { /* storage off or corrupt: the defaults */ }
  return { p, news };
}
const labLoaded = labReadAll();
const labPrefs = labLoaded.p;
// seen[key] = [came after the first visit (0/1), when seen (0 = not yet), the visit it was seen in]
const labNews = labLoaded.news;
// The invented lines live in the page only: neither they nor their "seen" reach the storage.
let labSims = [];
let labSimCount = 0;
const labSimTexts = new Set();
const labSimKeys = new Set();
function labSave() {
  const seen = {};
  for (const [k, r] of Object.entries(labNews.seen)) if (!labSimKeys.has(k)) seen[k] = r;
  try { localStorage.setItem(LAB_KEY, JSON.stringify({ v: LAB_VERSION, ...labPrefs, news: { ...labNews, seen } })); } catch { /* fine */ }
}

function labSet(key, value) {
  labPrefs[key] = value;
  if (key === 'style') labPrefs.notice = true;
  if (key === 'setup') {
    if (Object.hasOwn(LAB_SETUPS, value)) Object.assign(labPrefs, LAB_SETUPS[value]);
  } else {
    const match = Object.entries(LAB_SETUPS).find(([, s]) => Object.entries(s).every(([k, v]) => labPrefs[k] === v));
    labPrefs.setup = match ? match[0] : 'custom';
  }
  labChanged();
}
function labChanged() { labSave(); labPaintPanel(); labRepaint(); }

// ---- the key of a line: its day and its text ---------------------------
function labHash(s) {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 0x01000193); }
  return (h >>> 0).toString(36);
}
const labKeysOf = (i) => (i.rows || [i]).map((r) => labHash(`${newsDayKey(r.at)}|${r.text}`));
const labIsNew = (k) => !!(labNews.seen[k] && labNews.seen[k][0]);
const labUnseen = (k) => labIsNew(k) && !labNews.seen[k][1];

// Every line now in the panel's list gets a record; the first visit records them all as seen.
function labSync() {
  const now = Date.now();
  const keys = new Set(newsItems.flatMap(labKeysOf));
  const first = !labNews.started;
  for (const k of keys) if (!labNews.seen[k]) labNews.seen[k] = first ? [0, now, labNews.visit] : [1, 0, 0];
  for (const k of Object.keys(labNews.seen)) if (!keys.has(k)) delete labNews.seen[k];
  labNews.started = true;
  labSave();
}

// Does a line carry the badge now, by the chosen way of it going?
function labBadged(i) {
  return labKeysOf(i).some((k) => {
    const r = labNews.seen[k];
    if (!r || !r[0]) return false;
    if (labPrefs.fade === 'days') return Date.now() - i.at < LAB_DAYS_MS;
    if (labPrefs.fade === 'visit') return !r[1] || r[2] === labNews.visit;
    return !r[1];
  });
}

// ---- the copy the preview reads (it has no /api) -----------------------
const labDayKey = (at) => new Date(at).toISOString().slice(0, 10);
function labNewsCopy() {
  if (!labOn) return null;
  labCopyUsed = true;
  // A page clock before the copy's day (the recorded tests) moves the copy back with it.
  const shift = Math.min(0, Math.floor((Date.now() - LAB_COPY_DAY) / 864e5)) * 864e5;
  const until = new RegExp(`until\\s+(${NEWS_MONTH_RE})\\s+(\\d{1,2})`, 'g');
  return { notes: LAB_NOTES_COPY.map((n) => {
    const [y, m, d] = n.day.split('-').map(Number);
    const text = shift ? n.text.replace(until, (s, mo, dd) => {
      const u = new Date(Date.UTC(y, NEWS_MONTHS.indexOf(mo), Number(dd)) + shift);
      return `until ${NEWS_MONTHS[u.getUTCMonth()]} ${u.getUTCDate()}`;
    }) : n.text;
    return { ...n, day: labDayKey(Date.UTC(y, m - 1, d) + shift), text };
  }) };
}

// ---- the hooks js/news.js calls ------------------------------------------
// newsRead: the invented lines go on top of the real ones.
function labNewsBody(body) {
  // An empty answer stays empty: the start falls back to the copy, and the lines go on that.
  if (!labOn || !body || !Array.isArray(body.notes) || !body.notes.length) return body;
  labRealBody = body;
  const sims = labSimNotes();
  return sims.length ? { ...body, notes: sims.concat(body.notes) } : body;
}
function labNewsMark(el, what, where) {
  if (!labOn || !el) return;
  if (where === 'filter') labRec.filters.push({ el, key: what });
  else labRec.hosts.push({ el, items: what, where });
}
function labNewsBuilt(panel, lead, rest, leadPage) {
  const rec = labRec;
  labRec = { hosts: [], filters: [] };
  if (!labOn || typeof panel.querySelector !== 'function') return;
  labSync();
  labHosts = [];
  labFilterBtns = rec.filters;
  if (labCopyUsed) {
    const head = panel.querySelector('.news-src-text');
    if (head) head.after(labSimTag());
  }
  const place = labPrefs.mark ? labPrefs.place : 'off';
  const onLine = place === 'line' || place === 'both';
  const onDay = place === 'day' || place === 'both';
  // The day each host belongs to: the lead's when it is the day's label (leadPage), then each heading's.
  const groups = [];
  let g = null;
  const leadDay = lead && leadPage ? (newsByDay(rest)[0] || []) : [];
  for (const h of rec.hosts) {
    if (h.where === 'lead') { g = { host: h, list: [lead, ...leadDay], rows: [] }; groups.push(g); if (!leadPage) g = null; }
    else if (h.where === 'day') { g = { host: h, list: h.items, rows: [] }; groups.push(g); }
    else if (g) g.rows.push(h);
    else groups.push({ host: null, list: [], rows: [h] });
  }
  labVisibleKeys = new Set();
  for (const gr of groups) for (const i of gr.list.concat(gr.rows.flatMap((r) => r.items))) for (const k of labKeysOf(i)) labVisibleKeys.add(k);
  for (const gr of groups) {
    // The rows: a badge each when on the line.
    for (const r of gr.rows) {
      const keys = r.items.flatMap(labKeysOf);
      const badge = onLine && r.items.some(labBadged) ? labBadge() : null;
      if (badge) { const line = r.el.querySelector('.news-line'); (line || r.el).prepend(badge); }
      if (r.items.some((i) => labSimTexts.has(i.text))) (r.el.querySelector('.news-line') || r.el).appendChild(labSimTag());
      labHosts.push({ el: r.el, keys, badge, fading: false });
    }
    if (!gr.host) continue;
    if (gr.host.where === 'lead') {
      const leadNew = labBadged(lead);
      const dayNew = onDay && leadDay.some(labBadged);
      const leadKeys = labKeysOf(lead).concat(onDay ? leadDay.flatMap(labKeysOf) : []);
      const badge = place !== 'off' && (leadNew || dayNew) ? labBadge() : null;
      if (badge) (gr.host.el.querySelector('.news-dt') || gr.host.el).prepend(badge);
      if (labSimTexts.has(lead.text)) (gr.host.el.querySelector('.news-dt') || gr.host.el).appendChild(labSimTag());
      labHosts.push({ el: gr.host.el, keys: leadKeys, badge, fading: false });
      continue;
    }
    // A day's heading: its badge when on the day, or, on the line, for new lines the two shown leave out.
    const shown = new Set(gr.rows.flatMap((r) => r.items));
    const hidden = gr.list.filter((i) => !shown.has(i));
    const dayItems = onDay ? gr.list : hidden;
    const badge = place !== 'off' && dayItems.some(labBadged) ? labBadge() : null;
    if (badge) gr.host.el.appendChild(badge);
    labHosts.push({ el: gr.host.el, keys: (onDay || place === 'off' ? gr.list : hidden).flatMap(labKeysOf), badge, fading: false });
  }
  setTimeout(labAfterPaint, 0);
}

const labBadge = () => labEl('span', labPrefs.badge === 'solid' ? 'lab-new lab-new-solid' : 'lab-new', 'New');
function labSimTag() { return labEl('span', 'lab-simtag', 'sim'); }

// Once the panel is on the page: watch what is new, put the dots, place the notice.
function labAfterPaint() {
  if (typeof IntersectionObserver !== 'function') return;
  if (labIO) labIO.disconnect();
  for (const t of labTimers.values()) clearTimeout(t);
  labTimers.clear();
  labOnScreen.clear();
  labIO = new IntersectionObserver(labSeenWatch, { threshold: [0, 0.5, 1] });
  for (const h of labHosts) if (h.keys.some(labUnseen)) labIO.observe(h.el);
  labLive();
}
function labSeenWatch(entries) {
  for (const e of entries) {
    if (e.intersectionRatio >= 0.5) { labOnScreen.add(e.target); labStartTimer(e.target); }
    else { labOnScreen.delete(e.target); clearTimeout(labTimers.get(e.target)); labTimers.delete(e.target); }
  }
}
function labStartTimer(el) {
  if (document.hidden || labPrefs.open || labTimers.has(el)) return;
  labTimers.set(el, setTimeout(() => { labTimers.delete(el); labMarkSeen(el); }, LAB_SEEN_MS));
}
function labMarkSeen(el) {
  const now = Date.now();
  let any = false;
  for (const h of labHosts) {
    if (h.el !== el) continue;
    for (const k of h.keys) if (labUnseen(k)) { labNews.seen[k][1] = now; labNews.seen[k][2] = labNews.visit; any = true; }
  }
  if (labIO) labIO.unobserve(el);
  labOnScreen.delete(el);
  if (any) { labSave(); labLive(); }
}

// What follows the seen lines without drawing the panel again: badges that go, the dots, the notice.
function labLive() {
  if (labPrefs.fade === 'seen') {
    for (const h of labHosts) {
      if (!h.badge || h.fading || h.keys.some(labUnseen)) continue;
      h.fading = true;
      setTimeout(() => {
        h.badge.classList.add('lab-out');
        setTimeout(() => h.badge.remove(), 650);
      }, LAB_FADE_MS);
    }
  }
  labDots();
  labPillUpdate();
  labReadout();
}

function labShownKeys(filter, rest) {
  const was = newsFilter;
  newsFilter = filter;
  try { return new Set(newsShown(rest).flatMap(labKeysOf)); } finally { newsFilter = was; }
}
function labDots() {
  if (typeof newsItems === 'undefined') return;
  const lead = newsLeadOf(newsItems);
  const rest = newsItems.filter((i) => i !== lead);
  const here = labShownKeys(newsFilter, rest);
  for (const { el, key } of labFilterBtns) {
    const dot = labPrefs.dot && key !== newsFilter && [...labShownKeys(key, rest)].some((k) => labUnseen(k) && !here.has(k));
    const had = el.querySelector('.lab-dot');
    if (dot && !had) {
      el.classList.add('lab-has-dot');
      const d = labEl('span', 'lab-dot');
      d.setAttribute('aria-hidden', 'true');
      el.append(d, labEl('span', 'lab-sr', ' (new)'));
    } else if (!dot && had) {
      el.classList.remove('lab-has-dot');
      had.remove();
      el.querySelector('.lab-sr')?.remove();
    }
  }
}

// ---- 2 · the notice: S1-S3 a pill (labPill), S4 a strip (labStrip) --------
function labBuildPill() {
  const b = labEl('button', 'lab-pill');
  b.type = 'button';
  b.hidden = true;
  b.addEventListener('click', labPillGo);
  document.body.appendChild(b);
  addEventListener('scroll', labPillSoon, { passive: true });
  addEventListener('resize', labPillSoon, { passive: true });
  return b;
}
const LAB_BELL = ['M18 8a6 6 0 0 0-12 0c0 7-3 9-3 9h18s-3-2-3-9', 'M13.73 21a2 2 0 0 1-3.46 0'];
function labBuildStrip() {
  const strip = labEl('div', 'lab-strip');
  strip.hidden = true;
  const go = labEl('button', 'lab-strip-go');
  go.type = 'button';
  go.addEventListener('click', labPillGo);
  const mark = labEl('span', 'lab-strip-mark');
  mark.appendChild(newsIcon(LAB_BELL, 'lab-strip-svg'));
  const text = labEl('span', 'lab-strip-text');
  text.append(labEl('strong', null, 'New game update'), labEl('span', 'lab-strip-sep', '·'),
    labEl('span', 'lab-strip-what'), labEl('span', 'lab-strip-sep', '·'), labEl('span', 'lab-strip-see', 'See ↓'));
  go.append(mark, text);
  const close = labEl('button', 'lab-strip-close');
  close.type = 'button';
  close.setAttribute('aria-label', 'Dismiss this notice');
  close.appendChild(newsIcon(['M6 6l12 12', 'M18 6L6 18'], 'lab-strip-x'));
  close.addEventListener('click', () => { labStripShut = true; labPillUpdate(); });
  strip.append(go, close);
  document.body.appendChild(strip);
  return strip;
}
let labStrip = null;
let labStripShut = false;   // x: gone for this visit (page memory only)
let labShownAs = '';        // the style on screen now, '' for none
let labPillFrame = 0;
function labPillSoon() {
  if (labPillFrame) return;
  labPillFrame = requestAnimationFrame(() => { labPillFrame = 0; labPillUpdate(); });
}
// Under the relink bar while it is on screen, in the gap above the title; then under the teams notice.
function labPillTop() {
  const bar = document.querySelector('.relink-banner');
  const r = bar && bar.getBoundingClientRect();
  return Math.max(labNoticeBottom() + 8, r && r.height > 0 ? r.bottom + 4 : 0);
}
function labNoticeBottom() {
  const n = document.getElementById('teamsNotice');
  const r = n && n.getBoundingClientRect();
  return r && r.height > 0 && r.bottom > 0 ? r.bottom : 0;
}
// What the strip names: the weightiest of the new lines not seen yet, the newest first.
function labNewestTitle() {
  if (typeof newsItems === 'undefined') return '';
  const fresh = newsItems.filter((i) => labKeysOf(i).some(labUnseen));
  const top = newsLeadOf(fresh) || fresh.sort((a, b) => b.at - a.at || (NEWS_KIND_WEIGHT[b.kind] || 0) - (NEWS_KIND_WEIGHT[a.kind] || 0))[0];
  return top ? top.text : '';
}
function labPillUpdate() {
  if (!labPill || typeof newsPanel === 'undefined' || !newsPanel || !newsPanel.isConnected) return;
  // Built here, not at the start: its icons are js/news.js's, which loads after the first standings.
  if (!labStrip) labStrip = labBuildStrip();
  const r = newsPanel.getBoundingClientRect();
  const top = labNoticeBottom();
  const need = Math.min(80, r.height);
  const on = r.top < innerHeight - need && r.bottom > top + need;
  if (on && !labPanelOnScreen) for (const k of Object.keys(labNews.seen)) if (labUnseen(k)) labAnnounced.add(k);
  labPanelOnScreen = on;
  const waiting = Object.keys(labNews.seen).some((k) => labUnseen(k) && (labVisibleKeys.has(k) || !labAnnounced.has(k)));
  const style = labPrefs.style;
  const show = labPrefs.notice && waiting && !on && !(style === 's4' && labStripShut);
  const as = show ? style : '';
  if (labShownAs && labShownAs !== as) labNoticeHide();
  if (!show) return;
  const low = labPrefs.where === 'bottom';
  const arrow = r.top >= innerHeight - need ? '↓' : '↑';
  if (style === 's4') {
    labStrip.classList.toggle('lab-strip-low', low);
    labStrip.style.top = low ? '' : `${Math.round(top)}px`;
    labStrip.querySelector('.lab-strip-what').textContent = labNewestTitle();
    labStrip.querySelector('.lab-strip-see').textContent = `See ${arrow}`;
  } else {
    labPill.classList.toggle('lab-pill-low', low);
    labPill.style.top = low ? '' : `${Math.round(labPillTop())}px`;
    const label = style === 's1' ? `New in game updates ${arrow}` : `New game update ${arrow}`;
    if (labShownAs === style) (labPill.querySelector('.lab-pill-text') || labPill).textContent = label;
    else labPillDraw(style, label);
  }
  if (labShownAs !== style) labNoticeShow(style);
  labShownAs = style;
}
function labPillDraw(style, label) {
  labPill.textContent = '';
  labPill.className = 'lab-pill';
  if (style === 's1') { labPill.textContent = label; return; }
  labPill.classList.add('lab-pill-solid');
  const glint = labEl('span', 'lab-glint');
  glint.setAttribute('aria-hidden', 'true');
  glint.appendChild(labEl('span', 'lab-glint-band'));
  labPill.append(glint, newsIcon(NEWS_ICONS.notes, 'lab-pill-ic'), labEl('span', 'lab-pill-text', label));
}
function labNoticeShow(style) {
  const el = style === 's4' ? labStrip : labPill;
  el.hidden = false;
  const cls = style === 's4' ? 'lab-strip-in' : style === 's1' ? 'lab-pill-in' : '';
  if (cls) { el.classList.remove(cls); void el.offsetWidth; el.classList.add(cls); }
  if (style === 's3') labStrike();
  if (style === 's2' || style === 's3') {
    labSheenK = -1;
    labPill.dataset.passes = '0';
    // S3: the strike first, the sheen right after it, as the swords and their shine.
    labSheenSince = performance.now() + (style === 's3' ? 450 : 100);
    labSheenRun();
  }
}
function labNoticeHide() {
  clearTimeout(labSheenTimer);
  if (labSheenAnim) { labSheenAnim.cancel(); labSheenAnim = null; }
  labPill.hidden = true;
  if (labStrip) labStrip.hidden = true;
  labShownAs = '';
}
// S3's strike as it appears: the pill punches, sparks fly off the icon (the map's clash sparks, larger). Runs once.
function labStrike() {
  labPill.classList.remove('lab-pill-strike');
  void labPill.offsetWidth;
  labPill.classList.add('lab-pill-strike');
  const ic = labPill.querySelector('.lab-pill-ic');
  const box = labEl('span', 'lab-sparks');
  box.setAttribute('aria-hidden', 'true');
  box.appendChild(labEl('span', 'lab-spark-flash'));
  for (let i = 0; i < 7; i++) box.appendChild(labEl('span', `lab-spark lab-spark-${i}`));
  (ic ? ic.parentNode : labPill).insertBefore(box, ic ? ic.nextSibling : null);
  setTimeout(() => box.remove(), 900);
}
// The sheen of S2/S3: a pass at the start, then one every LAB_SHEEN_EVERY_MS counted from it, by the page's
// clock; with the tab hidden none starts and none is scheduled (labOnReturn calls this again); with reduced
// motion only the first.
let labSheenSince = 0;
let labSheenTimer = 0;
let labSheenAnim = null;
let labSheenK = -1;
function labSheenRun() {
  clearTimeout(labSheenTimer);
  if (!labPill || labPill.hidden || !labPill.classList.contains('lab-pill-solid')) return;
  const phase = performance.now() - labSheenSince;
  if (phase < 0) { labSheenTimer = setTimeout(labSheenRun, -phase); return; }
  const k = Math.floor(phase / LAB_SHEEN_EVERY_MS);
  const within = phase % LAB_SHEEN_EVERY_MS;
  const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
  if (reduced && k > 0) return;
  const band = labPill.querySelector('.lab-glint-band');
  if (!document.hidden && within < LAB_SHEEN_MS && k !== labSheenK && band) {
    labSheenK = k;
    labPill.dataset.passes = String(Number(labPill.dataset.passes || 0) + 1);
    labSheenAnim = band.animate([{ transform: 'translateX(-100%)' }, { transform: 'translateX(100%)' }],
      { duration: LAB_SHEEN_MS, delay: -within, easing: 'ease-in-out' });
  }
  if (document.hidden || reduced) return;
  labSheenTimer = setTimeout(labSheenRun, LAB_SHEEN_EVERY_MS - within);
}
function labPillGo() {
  if (!newsPanel) return;
  const r = newsPanel.getBoundingClientRect();
  scrollTo({ top: scrollY + r.top - labNoticeBottom() - 12, behavior: 'smooth' });
  newsPanel.setAttribute('tabindex', '-1');
  newsPanel.focus({ preventScroll: true });
}

// ---- 4 · the tab marked while away (a copy of js/relink.js's markTab, its own title) ----
// The icon links are swapped, not their href changed (Firefox for Android ignores a changed href); the old
// links leave before the new one goes in (Chromium redraws on an insert, not on a removal).
let labTab = null;
function labMarkTab() {
  if (labTab || (typeof tabMark !== 'undefined' && tabMark)) return;
  const icons = [...document.querySelectorAll('link[rel="icon"]')];
  const dot = document.createElement('link');
  dot.rel = 'icon';
  dot.type = 'image/png';
  dot.href = 'assets/favicon-dot.png';
  labTab = { title: document.title, icons, dot, flip: null };
  icons.forEach((l) => l.remove());
  document.head.append(dot);
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) {
    document.title = `${LAB_TAB_TITLE} — ${labTab.title}`;
  } else {
    let showing = true;
    document.title = LAB_TAB_TITLE;
    labTab.flip = setInterval(() => {
      showing = !showing;
      document.title = showing ? LAB_TAB_TITLE : labTab.title;
    }, LAB_TAB_FLIP_MS);
  }
}
function labUnmarkTab() {
  if (!labTab) return;
  const { title, icons, dot, flip } = labTab;
  labTab = null;
  clearInterval(flip);
  dot.remove();
  document.head.append(...icons);
  document.title = title;
}
// Hidden, with box 4 on: one read of the notes every LAB_AWAY_READ_MS, counted from the last read.
let labAwayTimer = 0;
function labAwaySchedule() {
  clearTimeout(labAwayTimer);
  if (!document.hidden || !labPrefs.tab || typeof newsPanel === 'undefined' || !newsPanel) return;
  labAwayTimer = setTimeout(async () => { await labReread(); labAwaySchedule(); },
    Math.max(0, labLastRead + LAB_AWAY_READ_MS - Date.now()));
}
let labAwayArmed = null;
function labAwayArm(within) {
  if (labAwayArmed) document.removeEventListener('visibilitychange', labAwayArmed);
  const until = within ? Date.now() + within : Infinity;
  labAwayArmed = () => {
    if (Date.now() > until) { document.removeEventListener('visibilitychange', labAwayArmed); labAwayArmed = null; return; }
    if (document.visibilityState !== 'hidden') return;
    document.removeEventListener('visibilitychange', labAwayArmed);
    labAwayArmed = null;
    setTimeout(labAwayArrive, 5000);
  };
  document.addEventListener('visibilitychange', labAwayArmed);
  if (within) return;
  labStatus('Armed. Switch to another tab now and wait 10 s: this tab gets the dot and the title flips. Then come back.');
}
function labAwayArrive() {
  labAddSim('all');
  const before = new Set(Object.keys(labNews.seen));
  if (!labReadAgainNow()) return;
  const fresh = Object.keys(labNews.seen).some((k) => !before.has(k));
  if (fresh && document.hidden && labPrefs.tab) labMarkTab();
  labStatus(`A new note came in while away (sim)${labTab ? ': the tab was marked' : document.hidden ? ': box 4 is off, the tab stays as it is' : ', but the tab was already back'}.`);
}

// ---- 3 · reading again on the tab's return -------------------------------
async function labReread() {
  labLastRead = Date.now();
  let body = null;
  try { body = await fetchOwnApi(NEWS_URL); } catch { body = null; }
  let copy = false;
  if (!body || !Array.isArray(body.notes) || !body.notes.length) { body = labNewsCopy(); copy = true; }
  if (labQueued) { labQueued = false; labAddSim('queued'); }
  const before = new Set(Object.keys(labNews.seen));
  newsItems = newsRead(body);
  labRefreshNews();
  const fresh = Object.keys(labNews.seen).filter((k) => !before.has(k)).length;
  if (fresh && document.hidden && labPrefs.tab) labMarkTab();
  labStatus(`Read again at ${new Date().toTimeString().slice(0, 5)}${copy ? ' (the copy: no /api here)' : ''}: ${fresh} new line${fresh === 1 ? '' : 's'}.`);
}
function labOnReturn() {
  if (document.hidden) {
    for (const t of labTimers.values()) clearTimeout(t);
    labTimers.clear();
    clearTimeout(labSheenTimer);
    labAwaySchedule();
    return;
  }
  clearTimeout(labAwayTimer);
  labUnmarkTab();
  labSheenRun();
  for (const el of labOnScreen) labStartTimer(el);
  if (!labPrefs.reread || typeof newsRead !== 'function' || !newsPanel) return;
  if (Date.now() - labLastRead >= Number(labPrefs.after) * 60000) labReread();
  else if (labQueued) labStatus(`Queued note waits: the last read is under ${labPrefs.after} min old.`);
}

// ---- the panel of the news, drawn again by the site's own path -----------
let labMountAsked = false;
function labRefreshNews() {
  if (!newsItems.length) return;
  if (newsPanel) {
    const spot = [...newsPanel.querySelectorAll('a, button')].indexOf(document.activeElement);
    newsPaint();
    // The focus comes back without moving the page: a simulation or a re-read never scrolls.
    if (spot >= 0) newsPanel.querySelectorAll('a, button')[spot]?.focus({ preventScroll: true });
  } else if (!labMountAsked) { labMountAsked = true; newsMount(); }
}
function labRepaint() {
  if (typeof newsRead !== 'function' || !newsPanel) { labPillUpdate(); return; }
  labRefreshNews();
}

// ---- the simulations -------------------------------------------------------
function labRealDays() {
  const days = (labRealBody && Array.isArray(labRealBody.notes) ? labRealBody.notes : []).map((n) => n && n.day).filter((d) => typeof d === 'string').sort();
  return days[days.length - 1] || labDayKey(Date.now());
}
// "Today", or the day after the newest real line when the page's clock is behind the lines (the recorded tests).
function labSimDay() {
  const today = labDayKey(Date.now());
  const next = labDayKey(Date.parse(`${labRealDays()}T12:00:00Z`) + 864e5);
  return today > labRealDays() ? today : next;
}
function labAddSim(id) {
  labSimCount += 1;
  labSims.unshift({ id, n: labSimCount, day: id === 'hotfix' ? labRealDays() : labSimDay() });
}
function labSimNotes() {
  return labSims.flatMap((s) => LAB_SIMS[s.id].map((t) => {
    const [y, m, d] = s.day.split('-').map(Number);
    const name = `${NEWS_MONTHS[m - 1]} ${d}, ${y}`;
    const text = t.text(s.n);
    labSimTexts.add(text);
    labSimKeys.add(labHash(`${s.day}|${text}`));
    return { day: s.day, update: `Update - ${name}`, section: t.section, sub: t.sub || '', text, type: t.type,
      hotfix: t.hotfix === true, page: `${NEWS_WIKI}/wiki/Game_updates/${s.day}`, link: null };
  }));
}
function labReadAgainNow() {
  if (typeof newsRead !== 'function' || !labRealBody) { labStatus('The news panel is not loaded yet.'); return false; }
  newsItems = newsRead(labRealBody);
  labRefreshNews();
  return true;
}
function labSimulate(id) {
  labAddSim(id);
  if (labReadAgainNow()) labStatus(`Simulated ${LAB_SIM_NAMES[id]} (sim). The page did not scroll.`);
}
// The one button: to the top (the panel off screen, so the notice shows), then a new update of today
// that every ticked box answers; with box 4 on, leaving the tab in the next minute brings another and marks it.
function labSimulateAll() {
  scrollTo({ top: 0, behavior: 'smooth' });
  labAddSim('all');
  if (!labReadAgainNow()) return;
  if (labPrefs.tab) labAwayArm(60000);
  labStatus(`Simulated ${LAB_SIM_NAMES.all} (sim).${labPrefs.tab ? ' Leave this tab within a minute: 5 s later another update comes and the tab is marked.' : ''}`);
}
function labFirstVisit() {
  labNews.seen = {};
  labNews.started = false;
  labAnnounced.clear();
  labSave();
  if (labReadAgainNow()) labStatus('First visit: everything recorded as seen, nothing marked.');
}
// The panel as the next load would draw it, the invented lines kept: only the visit number moves.
function labNextVisit() {
  labNews.visit += 1;
  labSave();
  if (labReadAgainNow()) labStatus(`Visit ${labNews.visit}: drawn as the next visit sees it.`);
}
function labQueue() {
  labQueued = true;
  labStatus('Queued. Switch to another app or tab, then come back.');
}
function labBackToReal() {
  labSims = [];
  labQueued = false;
  labSave();
  if (labReadAgainNow()) labStatus('Back to real: the invented lines are gone.');
}

// ---- the Lab panel -----------------------------------------------------------
function labStatus(text) {
  const s = labPanel && labPanel.querySelector('.lab-status');
  if (s) s.textContent = text;
}
function labReadout() {
  const s = labPanel && labPanel.querySelector('.lab-readout');
  if (!s) return;
  const rows = Object.values(labNews.seen);
  const fresh = rows.filter((r) => r[0]);
  s.textContent = `Visit ${labNews.visit} · new lines: ${fresh.filter((r) => !r[1]).length} not seen, ${fresh.filter((r) => r[1]).length} seen · ${rows.length} kept${labCopyUsed ? ' · the copy of 15 Dec (sim)' : ''}`;
}

function labBuildPanel() {
  const root = labEl('div', 'lab-panel');
  root.addEventListener('click', (e) => e.stopPropagation());
  // The site's map pop-over marks every other child of <body> inert while it is open, the
  // panel included: a press then falls through to the backdrop and closes the pop-over.
  if (typeof MutationObserver === 'function') new MutationObserver(() => { if (root.inert) root.inert = false; })
    .observe(root, { attributes: true, attributeFilter: ['inert'] });
  const toggle = labEl('button', 'lab-toggle', 'Lab');
  toggle.type = 'button';
  toggle.setAttribute('aria-controls', 'lab-body');
  toggle.addEventListener('click', () => labOpen(!labPrefs.open));
  const body = labEl('div', 'lab-body');
  body.id = 'lab-body';
  const head = labEl('div', 'lab-head');
  head.append(labEl('strong', null, 'Lab'), labEl('span', 'lab-muted', ' · what is new in game updates'));
  body.appendChild(head);
  let into = body;
  for (const it of LAB_ITEMS) {
    if (it.type === 'section') into.appendChild(labEl('div', 'lab-section', it.label));
    if (it.type === 'note') into.appendChild(labEl('p', 'lab-note', it.label));
    if (it.type === 'more') {
      const d = labEl('details', 'lab-more');
      d.appendChild(labEl('summary', null, it.label));
      body.appendChild(d);
      into = d;
    }
    if (it.type === 'button') {
      const b = labEl('button', it.big ? 'lab-btn lab-btn-big' : 'lab-btn', it.label);
      b.type = 'button';
      b.addEventListener('click', () => { if (it.close) labOpen(false); it.run(); });
      if (it.show) b.dataset.show = it.label;
      into.appendChild(b);
    }
    if (it.type === 'check') {
      const l = labEl('label', 'lab-check');
      const c = labEl('input');
      c.type = 'checkbox';
      c.dataset.toggle = it.key;
      c.addEventListener('change', () => labSet(it.key, c.checked));
      l.append(c, ` ${it.label}`);
      into.appendChild(l);
    }
    if (it.type === 'radio') {
      const fs = labEl('fieldset', `lab-radios${it.block ? ' lab-radios-block' : ''}${it.sub ? ' lab-sub lab-sub-row' : ''}`);
      fs.appendChild(labEl('legend', it.sub ? 'lab-legend-inline' : null, it.label));
      for (const [k, text] of Object.entries(it.options)) {
        const rl = labEl('label');
        const r = labEl('input');
        r.type = 'radio';
        r.name = `lab-${it.key}`;
        r.value = k;
        r.addEventListener('change', () => { if (r.checked) labSet(it.key, k); });
        rl.append(r, ` ${text}`);
        fs.appendChild(rl);
      }
      into.appendChild(fs);
    }
  }
  body.appendChild(labEl('p', 'lab-readout'));
  const status = labEl('p', 'lab-status');
  status.setAttribute('role', 'status');
  body.appendChild(status);
  root.append(body, toggle);
  // Out of the Tab order: un-inerted, the panel would be a way out of the map window's focus trap (map-keys.spec).
  for (const c of root.querySelectorAll('button, input')) c.tabIndex = -1;
  document.body.appendChild(root);
  return root;
}

// Open, the Lab covers the screen on a phone: nothing behind it counts as seen until it closes.
function labOpen(open) {
  labPrefs.open = open;
  labSave();
  labPaintPanel();
  if (open) { for (const t of labTimers.values()) clearTimeout(t); labTimers.clear(); }
  else for (const el of labOnScreen) labStartTimer(el);
}

function labPaintPanel() {
  if (!labPanel) return;
  const body = labPanel.querySelector('.lab-body');
  const toggle = labPanel.querySelector('.lab-toggle');
  body.hidden = !labPrefs.open;
  toggle.setAttribute('aria-expanded', labPrefs.open ? 'true' : 'false');
  toggle.textContent = labPrefs.open ? 'Lab ×' : 'Lab';
  for (const c of body.querySelectorAll('input[data-toggle]')) c.checked = !!labPrefs[c.dataset.toggle];
  for (const r of body.querySelectorAll('input[type=radio]')) r.checked = labPrefs[r.name.slice(4)] === r.value;
  for (const it of LAB_ITEMS) {
    if (!it.show) continue;
    for (const b of body.querySelectorAll('button[data-show]')) if (b.dataset.show === it.label) b.hidden = !it.show();
  }
  labReadout();
}

// The unit tests' fake DOM has no MutationObserver: there the lab stays off and every hook returns at once.
if (typeof MutationObserver === 'function' && typeof document.querySelector === 'function') {
  labOn = true;
  labNews.visit += 1;
  labSave();
  labPanel = labBuildPanel();
  labPill = labBuildPill();
  labPaintPanel();
  document.addEventListener('visibilitychange', labOnReturn);
}

// /api/notes on 15 Dec 2026, the fields the panel reads: what the preview shows (it has no /api).
const LAB_NOTES_COPY = [
  {"day":"2026-12-10","update":"Update - December 10, 2026","section":"Bug Fixes","sub":"","text":"Fixed an issue that prevented the east and west keeps on the Green Alpine Borderlands from having their waypoints unlock properly when controlled by their respective teams.","type":"bug","hotfix":true,"page":"https://wiki.guildwars2.com/wiki/Game_updates/2026-12-10","link":null},
  {"day":"2026-12-08","update":"Update - December 8, 2026","section":"Wizard's Vault","sub":"","text":"PvP and WvW objectives that previously rewarded a reward track booster item when the Daily Completion Chest was acquired now reward their booster immediately on the completion of each daily objective.","type":null,"hotfix":false,"page":"https://wiki.guildwars2.com/wiki/Game_updates/2026-12-08","link":null},
  {"day":"2026-12-08","update":"Update - December 8, 2026","section":"Wizard's Vault","sub":"","text":"The Enchanted Turtle siege turtle skin.","type":null,"hotfix":false,"page":"https://wiki.guildwars2.com/wiki/Game_updates/2026-12-08","link":"https://wiki.guildwars2.com/wiki/Enchanted_Turtle_Skin"},
  {"day":"2026-12-08","update":"Update - December 8, 2026","section":"Rewards","sub":"","text":"The Ancient Champion's Sword and Gladiator's Shield have a chance to drop from players or objective lords in WvW.","type":null,"hotfix":false,"page":"https://wiki.guildwars2.com/wiki/Game_updates/2026-12-08","link":"https://wiki.guildwars2.com/wiki/Ancient_Champion's_Sword"},
  {"day":"2026-12-08","update":"Update - December 8, 2026","section":"World vs. World","sub":"","text":"WvW server hardware has been upgraded for improved performance.","type":"wvw_rule","hotfix":false,"page":"https://wiki.guildwars2.com/wiki/Game_updates/2026-12-08","link":null},
  {"day":"2026-12-08","update":"Update - December 8, 2026","section":"Profession Skills","sub":"Amalgam","text":"Plasmatic State: Fixed an issue that caused the second hit to deal incorrect damage in PvE and WvW.","type":"bug","hotfix":false,"page":"https://wiki.guildwars2.com/wiki/Game_updates/2026-12-08","link":"https://wiki.guildwars2.com/wiki/Plasmatic_State"},
  {"day":"2026-12-08","update":"Update - December 8, 2026","section":"Profession Skills","sub":"Firebrand","text":"Stalwart Speed: Reduced the quickness duration from 2 seconds to 1.5 seconds in WvW only.","type":"nerf","hotfix":false,"page":"https://wiki.guildwars2.com/wiki/Game_updates/2026-12-08","link":"https://wiki.guildwars2.com/wiki/Stalwart_Speed"},
  {"day":"2026-11-16","update":"Update - November 16, 2026","section":"Bug Fixes","sub":"","text":"Set the stone doors in the WvW Seared Borderlands map to be invisible during their off state.","type":"bug","hotfix":true,"page":"https://wiki.guildwars2.com/wiki/Game_updates/2026-11-16","link":"https://wiki.guildwars2.com/wiki/Gate"},
  {"day":"2026-11-16","update":"Update - November 16, 2026","section":"Bug Fixes","sub":"","text":"Fixed an issue that prevented mount and gliding usage in the northwestern region of the Seared Borderlands.","type":"bug","hotfix":true,"page":"https://wiki.guildwars2.com/wiki/Game_updates/2026-11-16","link":null},
  {"day":"2026-11-12","update":"Update - November 12, 2026","section":"Bug Fixes","sub":"","text":"The Seared Borderlands Garrison Waypoint has been moved to the top of the Lord's Room to make navigating the keep easier.","type":"bug","hotfix":true,"page":"https://wiki.guildwars2.com/wiki/Game_updates/2026-11-12","link":"https://wiki.guildwars2.com/wiki/Seared_Borderlands"},
  {"day":"2026-11-12","update":"Update - November 12, 2026","section":"Bug Fixes","sub":"","text":"Break Enchantments: Fixed an issue that caused this skill to have two maximum ammunition instead of one in WvW. Fixed an issue that caused the Boons Removed tooltip to not be displayed properly in PvP. The ammo recharge has been reduced from 20 seconds to 15 seconds in PvE and WvW only.","type":"bug","hotfix":true,"page":"https://wiki.guildwars2.com/wiki/Game_updates/2026-11-12","link":"https://wiki.guildwars2.com/wiki/Break_Enchantments"},
  {"day":"2026-11-12","update":"Update - November 12, 2026","section":"Bug Fixes","sub":"","text":"Symbol of Vengeance: Fixed an issue that caused this skill to inflict more bleeding than intended in WvW and PvP.","type":"bug","hotfix":true,"page":"https://wiki.guildwars2.com/wiki/Game_updates/2026-11-12","link":"https://wiki.guildwars2.com/wiki/Symbol_of_Vengeance"},
  {"day":"2026-11-12","update":"Update - November 12, 2026","section":"Bug Fixes","sub":"","text":"Potent Haste: Fixed an issue that caused the might duration to be incorrect in WvW and PvP.","type":"bug","hotfix":true,"page":"https://wiki.guildwars2.com/wiki/Game_updates/2026-11-12","link":"https://wiki.guildwars2.com/wiki/Potent_Haste"},
  {"day":"2026-11-12","update":"Update - November 12, 2026","section":"Bug Fixes","sub":"","text":"Fixed a bug that prevented players from being able to purchase Heart of Thorns items from the Heroics Notary in WvW.","type":"bug","hotfix":true,"page":"https://wiki.guildwars2.com/wiki/Game_updates/2026-11-12","link":"https://wiki.guildwars2.com/wiki/Heroics_Notary"},
  {"day":"2026-11-11","update":"Update - November 11, 2026","section":"Bug Fixes","sub":"","text":"Players can no longer glide into the western keep from the northern keep in the WvW Seared Borderlands map.","type":"bug","hotfix":true,"page":"https://wiki.guildwars2.com/wiki/Game_updates/2026-11-11","link":"https://wiki.guildwars2.com/wiki/Glide"},
  {"day":"2026-11-11","update":"Update - November 11, 2026","section":"Bug Fixes","sub":"","text":"Players can no longer stand on top of small gates in the WvW Seared Borderlands map.","type":"bug","hotfix":true,"page":"https://wiki.guildwars2.com/wiki/Game_updates/2026-11-11","link":null},
  {"day":"2026-11-11","update":"Update - November 11, 2026","section":"Bug Fixes","sub":"","text":"The northern keep walls in the WvW Seared Borderlands map now have correct collision.","type":"bug","hotfix":true,"page":"https://wiki.guildwars2.com/wiki/Game_updates/2026-11-11","link":null},
  {"day":"2026-11-10","update":"Update - November 10, 2026","section":"","sub":"","text":"New WvW Borderlands map beta event begins.","type":"event","hotfix":false,"page":"https://wiki.guildwars2.com/wiki/Game_updates/2026-11-10","link":null},
  {"day":"2026-11-10","update":"Update - November 10, 2026","section":"World vs. World","sub":"","text":"The new Seared Borderlands map has replaced the Alpine and Desert Borderlands maps in WvW! The beta for this new map will run until December 8. Please note that the map is currently in a gray-box state; the art is not final and neither is the map itself! Please post your feedback on the new borderl…","type":"event","hotfix":false,"page":"https://wiki.guildwars2.com/wiki/Game_updates/2026-11-10","link":"https://wiki.guildwars2.com/wiki/Seared_Borderlands"},
  {"day":"2026-11-10","update":"Update - November 10, 2026","section":"World vs. World","sub":"","text":"Player kills: 5 → 6 (defending)","type":"wvw_rule","hotfix":false,"page":"https://wiki.guildwars2.com/wiki/Game_updates/2026-11-10","link":null},
  {"day":"2026-11-10","update":"Update - November 10, 2026","section":"World vs. World","sub":"","text":"Player down: 1 → 2 (defending)","type":"wvw_rule","hotfix":false,"page":"https://wiki.guildwars2.com/wiki/Game_updates/2026-11-10","link":null},
  {"day":"2026-11-10","update":"Update - November 10, 2026","section":"World vs. World","sub":"","text":"Player resurrect: 2 → 3 (defending)","type":"wvw_rule","hotfix":false,"page":"https://wiki.guildwars2.com/wiki/Game_updates/2026-11-10","link":null},
  {"day":"2026-11-10","update":"Update - November 10, 2026","section":"World vs. World","sub":"","text":"Keep captures: 250 → 100 (T0), 300 → 200 (T1), 375 → 400 (T2), 450 → 500 (T3)","type":"wvw_rule","hotfix":false,"page":"https://wiki.guildwars2.com/wiki/Game_updates/2026-11-10","link":null},
  {"day":"2026-11-10","update":"Update - November 10, 2026","section":"World vs. World","sub":"","text":"Tower captures: 50 → 25 (T0), 75 → 125 (T1), 125 → 200 (T2), 175 → 250 (T3)","type":"wvw_rule","hotfix":false,"page":"https://wiki.guildwars2.com/wiki/Game_updates/2026-11-10","link":null},
  {"day":"2026-11-10","update":"Update - November 10, 2026","section":"World vs. World","sub":"","text":"Camp captures: 5 → 2 (T0), 8 → 10 (T1), 12 → 15 (T2), 20 → 25 (T3)","type":"wvw_rule","hotfix":false,"page":"https://wiki.guildwars2.com/wiki/Game_updates/2026-11-10","link":null},
  {"day":"2026-11-10","update":"Update - November 10, 2026","section":"World vs. World","sub":"","text":"Keep upgrades: 150 → 200 (T1), 225 → 400 (T2), 300 → 600 (T3)","type":"wvw_rule","hotfix":false,"page":"https://wiki.guildwars2.com/wiki/Game_updates/2026-11-10","link":null},
  {"day":"2026-11-10","update":"Update - November 10, 2026","section":"World vs. World","sub":"","text":"Tower upgrades: 50 → 75 (T1), 75 → 150 (T2), 100 → 300 (T3)","type":"wvw_rule","hotfix":false,"page":"https://wiki.guildwars2.com/wiki/Game_updates/2026-11-10","link":null},
  {"day":"2026-11-10","update":"Update - November 10, 2026","section":"World vs. World","sub":"","text":"Camp upgrades: 15 → 20 (T1), 20 → 35 (T2), 25 → 60 (T3)","type":"wvw_rule","hotfix":false,"page":"https://wiki.guildwars2.com/wiki/Game_updates/2026-11-10","link":null},
  {"day":"2026-11-10","update":"Update - November 10, 2026","section":"World vs. World","sub":"","text":"Keep ticks (T3): 15 → 10","type":"wvw_rule","hotfix":false,"page":"https://wiki.guildwars2.com/wiki/Game_updates/2026-11-10","link":null},
  {"day":"2026-11-10","update":"Update - November 10, 2026","section":"World vs. World","sub":"","text":"Tower ticks (T3): 8 → 7","type":"wvw_rule","hotfix":false,"page":"https://wiki.guildwars2.com/wiki/Game_updates/2026-11-10","link":null},
  {"day":"2026-11-10","update":"Update - November 10, 2026","section":"World vs. World","sub":"","text":"Dolyak delivery: 2 → 1","type":"wvw_rule","hotfix":false,"page":"https://wiki.guildwars2.com/wiki/Game_updates/2026-11-10","link":null},
  {"day":"2026-11-10","update":"Update - November 10, 2026","section":"World vs. World","sub":"","text":"Dolyak kill: 6 → 2","type":"wvw_rule","hotfix":false,"page":"https://wiki.guildwars2.com/wiki/Game_updates/2026-11-10","link":null},
  {"day":"2026-11-10","update":"Update - November 10, 2026","section":"World vs. World","sub":"","text":"Lord kill: 12 → 10","type":"wvw_rule","hotfix":false,"page":"https://wiki.guildwars2.com/wiki/Game_updates/2026-11-10","link":null},
  {"day":"2026-11-10","update":"Update - November 10, 2026","section":"World vs. World","sub":"","text":"Build player siege: 4 → 6 (defending)","type":"wvw_rule","hotfix":false,"page":"https://wiki.guildwars2.com/wiki/Game_updates/2026-11-10","link":null},
  {"day":"2026-11-10","update":"Update - November 10, 2026","section":"World vs. World","sub":"","text":"Build prebuilt siege Equipment: 4 → 10","type":"wvw_rule","hotfix":false,"page":"https://wiki.guildwars2.com/wiki/Game_updates/2026-11-10","link":null},
  {"day":"2026-11-10","update":"Update - November 10, 2026","section":"World vs. World","sub":"","text":"Repair wall: 8 → 14","type":"wvw_rule","hotfix":false,"page":"https://wiki.guildwars2.com/wiki/Game_updates/2026-11-10","link":null},
  {"day":"2026-11-10","update":"Update - November 10, 2026","section":"World vs. World","sub":"","text":"Repair gate: 12 → 20","type":"wvw_rule","hotfix":false,"page":"https://wiki.guildwars2.com/wiki/Game_updates/2026-11-10","link":null},
  {"day":"2026-11-10","update":"Update - November 10, 2026","section":"World vs. World","sub":"","text":"Match rewards and skirmish rewards that were previously beta tested will now be fully released as well! Skirmish rewards will be enabled on release, while match rewards will turn on with WvW reset on Friday, November 13.","type":"reward","hotfix":false,"page":"https://wiki.guildwars2.com/wiki/Game_updates/2026-11-10","link":"https://wiki.guildwars2.com/wiki/Skirmish_reward"},
  {"day":"2026-11-10","update":"Update - November 10, 2026","section":"World vs. World","sub":"","text":"As part of ongoing server performance improvements, autoloot in WvW has been reworked. The autoloot upgrade has been removed from the Provisions Master ability line, and loot will now directly enter player inventory whenever possible.","type":"wvw_rule","hotfix":false,"page":"https://wiki.guildwars2.com/wiki/Game_updates/2026-11-10","link":null},
  {"day":"2026-11-10","update":"Update - November 10, 2026","section":"World vs. World","sub":"","text":"Added an \"Upgrade All\" button to the abilities tab of the WvW dialog that shows when players have enough points to afford every available ability upgrade.","type":"wvw_rule","hotfix":false,"page":"https://wiki.guildwars2.com/wiki/Game_updates/2026-11-10","link":null},
  {"day":"2026-11-10","update":"Update - November 10, 2026","section":"World vs. World","sub":"","text":"Fixed a bug that caused multiple players to sometimes receive multiple instances of War Score while building siege.","type":"bug","hotfix":false,"page":"https://wiki.guildwars2.com/wiki/Game_updates/2026-11-10","link":null},
  {"day":"2026-11-10","update":"Update - November 10, 2026","section":"Profession Skills","sub":"Engineer","text":"Rocket Fist Prototype: Reduced the burning duration from 5 seconds to 1 second in PvP and WvW.","type":"nerf","hotfix":false,"page":"https://wiki.guildwars2.com/wiki/Game_updates/2026-11-10","link":"https://wiki.guildwars2.com/wiki/Rocket_Fist_Prototype"},
  {"day":"2026-11-10","update":"Update - November 10, 2026","section":"Profession Skills","sub":"Engineer","text":"Rocket Kick: This skill now breaks stun and then launches the user backwards, allowing them to evade attacks. Increased the cooldown from 15 seconds to 20 seconds in PvE and from 15 seconds to 25 seconds in WvW and PvP.","type":null,"hotfix":false,"page":"https://wiki.guildwars2.com/wiki/Game_updates/2026-11-10","link":"https://wiki.guildwars2.com/wiki/Rocket_Kick"},
  {"day":"2026-11-10","update":"Update - November 10, 2026","section":"Profession Skills","sub":"Engineer","text":"Elixir S: Reduced the cooldown from 60 seconds to 50 seconds in WvW and PvP.","type":"buff","hotfix":false,"page":"https://wiki.guildwars2.com/wiki/Game_updates/2026-11-10","link":"https://wiki.guildwars2.com/wiki/Elixir_S"},
  {"day":"2026-11-10","update":"Update - November 10, 2026","section":"Profession Skills","sub":"Engineer","text":"Toss Elixir S: Reduced the cooldown from 45 seconds to 30 seconds in PvE and from 45 seconds to 40 seconds in WvW and PvP.","type":"buff","hotfix":false,"page":"https://wiki.guildwars2.com/wiki/Game_updates/2026-11-10","link":"https://wiki.guildwars2.com/wiki/Toss_Elixir_S"},
  {"day":"2026-11-10","update":"Update - November 10, 2026","section":"Profession Skills","sub":"Engineer","text":"Modified Ammunition: This trait now scales up to 5 conditions only. Increased the damage per condition from 1% to 2% in PvE only and WvW.","type":null,"hotfix":false,"page":"https://wiki.guildwars2.com/wiki/Game_updates/2026-11-10","link":"https://wiki.guildwars2.com/wiki/Modified_Ammunition"},
  {"day":"2026-11-10","update":"Update - November 10, 2026","section":"Profession Skills","sub":"Scrapper","text":"Ex Machina: This trait no longer increases the cooldown of Function Gyro in PvP and WvW. Increased the base barrier from 1,034 to 1,500 in PvP and WvW.","type":null,"hotfix":false,"page":"https://wiki.guildwars2.com/wiki/Game_updates/2026-11-10","link":"https://wiki.guildwars2.com/wiki/Ex_Machina"},
  {"day":"2026-11-10","update":"Update - November 10, 2026","section":"Profession Skills","sub":"Guardian","text":"Smite Condition: This skill now has a casting time. Increased the damage coefficient when removing a condition from 1.9 to 2.75 in PvE and from 0.3 to 1.5 in WvW and PvP.","type":null,"hotfix":false,"page":"https://wiki.guildwars2.com/wiki/Game_updates/2026-11-10","link":"https://wiki.guildwars2.com/wiki/Smite_Condition"},
  {"day":"2026-11-10","update":"Update - November 10, 2026","section":"Profession Skills","sub":"Guardian","text":"Inspired Virtue: This trait now scales up to 5 boons only. Increased the damage per boon from 0.5% to 1.5% in PvE and from 1% to 1.5% in WvW and PvP.","type":null,"hotfix":false,"page":"https://wiki.guildwars2.com/wiki/Game_updates/2026-11-10","link":"https://wiki.guildwars2.com/wiki/Inspired_Virtue"},
  {"day":"2026-11-10","update":"Update - November 10, 2026","section":"Profession Skills","sub":"Guardian","text":"Unscathed Contender: This trait has been reworked. Deal 10% increased damage while above the health threshold or while you have aegis. Lowered the health threshold from 90% to 75%. The damage increase is 12% in PvE and 10% in PvP and WvW.","type":null,"hotfix":false,"page":"https://wiki.guildwars2.com/wiki/Game_updates/2026-11-10","link":"https://wiki.guildwars2.com/wiki/Unscathed_Contender"},
  {"day":"2026-11-10","update":"Update - November 10, 2026","section":"Profession Skills","sub":"Mesmer","text":"Shaper of Chaos: This trait no longer detonates chaos aura when gaining chaos aura and instead detonates chaos aura when shatter skill 1 is used. Increased the confusion from 4 stacks for 5 seconds to 6 stacks for 6 seconds in PvE and from 3 stacks to 4 stacks in WvW and PvP.","type":null,"hotfix":false,"page":"https://wiki.guildwars2.com/wiki/Game_updates/2026-11-10","link":"https://wiki.guildwars2.com/wiki/Shaper_of_Chaos"},
  {"day":"2026-11-10","update":"Update - November 10, 2026","section":"Profession Skills","sub":"Mesmer","text":"Signet of Inspiration: Increased the cooldown from 20 seconds to 30 seconds in WvW only","type":"nerf","hotfix":false,"page":"https://wiki.guildwars2.com/wiki/Game_updates/2026-11-10","link":"https://wiki.guildwars2.com/wiki/Signet_of_Inspiration"},
  {"day":"2026-11-10","update":"Update - November 10, 2026","section":"Profession Skills","sub":"Virtuoso","text":"Bladesong Harmony: Fixed an issue that caused this skill to deal more damage than intended with the trait Shatter Storm. Reduced the power coefficient from 0.45 to 0.4 in PvP and WvW.","type":null,"hotfix":false,"page":"https://wiki.guildwars2.com/wiki/Game_updates/2026-11-10","link":"https://wiki.guildwars2.com/wiki/Bladesong_Harmony"},
  {"day":"2026-11-10","update":"Update - November 10, 2026","section":"Profession Skills","sub":"Troubadour","text":"Tale of the August Queen: Increased the cooldown from 75 seconds to 90 seconds in WvW only.","type":"nerf","hotfix":false,"page":"https://wiki.guildwars2.com/wiki/Game_updates/2026-11-10","link":"https://wiki.guildwars2.com/wiki/Tale_of_the_August_Queen"},
  {"day":"2026-11-10","update":"Update - November 10, 2026","section":"Profession Skills","sub":"Troubadour","text":"Harmonious Harp: Increased the cooldown from 35 seconds to 45 seconds in WvW only.","type":"nerf","hotfix":false,"page":"https://wiki.guildwars2.com/wiki/Game_updates/2026-11-10","link":"https://wiki.guildwars2.com/wiki/Harmonious_Harp"},
  {"day":"2026-11-10","update":"Update - November 10, 2026","section":"Profession Skills","sub":"Troubadour","text":"Love Song: Reduced the distortion increase from 1 second to 0.5 seconds and increased the damage reduction from 7% to 10% in WvW only.","type":"mixed","hotfix":false,"page":"https://wiki.guildwars2.com/wiki/Game_updates/2026-11-10","link":"https://wiki.guildwars2.com/wiki/Love_Song"},
  {"day":"2026-11-10","update":"Update - November 10, 2026","section":"Profession Skills","sub":"Necromancer","text":"Target the Weak: This trait now scales up to 5 conditions only. Increased the critical-strike chance per condition from 2% to 4% in PvE and from 2% to 3% in WvW and PvP.","type":null,"hotfix":false,"page":"https://wiki.guildwars2.com/wiki/Game_updates/2026-11-10","link":"https://wiki.guildwars2.com/wiki/Target_the_Weak"},
  {"day":"2026-11-10","update":"Update - November 10, 2026","section":"Profession Skills","sub":"Reaper","text":"Augury of Death: Increased the life siphon base damage from 172 to 750 and life siphon base healing from 156 to 750 in PvE and from 172 to 450 and life siphon base healing from 156 to 450 in PvP and WvW. Life-siphon healing is reduced for each target beyond the first. Life-siphon healing is no long…","type":null,"hotfix":false,"page":"https://wiki.guildwars2.com/wiki/Game_updates/2026-11-10","link":"https://wiki.guildwars2.com/wiki/Augury_of_Death"},
  {"day":"2026-11-10","update":"Update - November 10, 2026","section":"Profession Skills","sub":"Ranger","text":"Unleashed Savage Shockwave: This skill's bonus damage now scales up to only 5 conditions, and striking a disabled or defiant target now grants the maximum damage increase instead of granting a separate damage increase. Increased the damage per condition from 2% to 4%. Increased the power coefficien…","type":null,"hotfix":false,"page":"https://wiki.guildwars2.com/wiki/Game_updates/2026-11-10","link":"https://wiki.guildwars2.com/wiki/Unleashed_Savage_Shock_Wave"},
  {"day":"2026-11-10","update":"Update - November 10, 2026","section":"Profession Skills","sub":"Ranger","text":"Bountiful Hunter: This trait now scales up to 5 boons only. Increased the damage per boon from 1% to 2% in PvE and from 1% to 1.5% in PvP and WvW.","type":null,"hotfix":false,"page":"https://wiki.guildwars2.com/wiki/Game_updates/2026-11-10","link":"https://wiki.guildwars2.com/wiki/Bountiful_Hunter"},
  {"day":"2026-11-10","update":"Update - November 10, 2026","section":"Profession Skills","sub":"Ranger","text":"Crossfire: This skill no longer inflicts increased bleeding duration when flanking a target. Increased the bleeding duration from 2 seconds to 5 seconds in PvE and from 2 seconds to 3 seconds in WvW and PvP.","type":null,"hotfix":false,"page":"https://wiki.guildwars2.com/wiki/Game_updates/2026-11-10","link":"https://wiki.guildwars2.com/wiki/Crossfire"},
  {"day":"2026-11-10","update":"Update - November 10, 2026","section":"Profession Skills","sub":"Ranger","text":"Quick Shot: Reduced the cooldown from 8 seconds to 6 seconds in PvE and from 12 seconds to 10 seconds in WvW and PvP.","type":"buff","hotfix":false,"page":"https://wiki.guildwars2.com/wiki/Game_updates/2026-11-10","link":"https://wiki.guildwars2.com/wiki/Quick_Shot"},
  {"day":"2026-11-10","update":"Update - November 10, 2026","section":"Profession Skills","sub":"Herald","text":"Reinforced Potency: This trait now scales up to 5 boons only. Increased the damage bonus from 1% to 2% in PvE and WvW and from 1.5% to 2% in PvP.","type":null,"hotfix":false,"page":"https://wiki.guildwars2.com/wiki/Game_updates/2026-11-10","link":"https://wiki.guildwars2.com/wiki/Reinforced_Potency"},
  {"day":"2026-11-10","update":"Update - November 10, 2026","section":"Profession Skills","sub":"Vindicator","text":"Heated Rivalry: This is a new grandmaster trait. While in Legendary Alliance stance, when you use a number of Luxon skills, Alliance Tactics is recharged, and your next-used Kurzick skill will have its energy cost refunded. When you use a number of Kurzick skills, Alliance Tactics is recharged, and…","type":null,"hotfix":false,"page":"https://wiki.guildwars2.com/wiki/Game_updates/2026-11-10","link":"https://wiki.guildwars2.com/wiki/Heated_Rivalry"},
  {"day":"2026-11-10","update":"Update - November 10, 2026","section":"Profession Skills","sub":"Warrior","text":"Arcing Arrow: This skill will now also inflict burning in PvP and WvW.","type":null,"hotfix":false,"page":"https://wiki.guildwars2.com/wiki/Game_updates/2026-11-10","link":"https://wiki.guildwars2.com/wiki/Arcing_Arrow"},
  {"day":"2026-11-10","update":"Update - November 10, 2026","section":"Profession Skills","sub":"Warrior","text":"Empowered: This trait now scales up to 5 boons only. Increased the damage increase per boon from 1% to 2% in PvE and from 1% to 1.5% in PvP and WvW.","type":null,"hotfix":false,"page":"https://wiki.guildwars2.com/wiki/Game_updates/2026-11-10","link":"https://wiki.guildwars2.com/wiki/Empowered"},
  {"day":"2026-11-10","update":"Update - November 10, 2026","section":"Profession Skills","sub":"Spellbreaker","text":"Resolute Counter: Increased the base healing from 820 to 1,250 1,300 in WvW and PvP.","type":"buff","hotfix":false,"page":"https://wiki.guildwars2.com/wiki/Game_updates/2026-11-10","link":"https://wiki.guildwars2.com/wiki/Resolute_Counter"},
  {"day":"2026-09-29","update":"Update - September 29, 2026","section":"World vs. World","sub":"","text":"Marked will no longer apply the revealed effect to players who are in stealth for longer than 2 seconds. It will still display the position of affected players on the compass.","type":"wvw_rule","hotfix":false,"page":"https://wiki.guildwars2.com/wiki/Game_updates/2026-09-29","link":"https://wiki.guildwars2.com/wiki/Marked"},
  {"day":"2026-09-29","update":"Update - September 29, 2026","section":"World vs. World","sub":"","text":"Enemies near keeps that have recently been captured will now be revealed in addition to being marked while Righteous Indignation is active.","type":"wvw_rule","hotfix":false,"page":"https://wiki.guildwars2.com/wiki/Game_updates/2026-09-29","link":"https://wiki.guildwars2.com/wiki/Keep"},
  {"day":"2026-09-29","update":"Update - September 29, 2026","section":"Profession Skills","sub":"Elementalist","text":"Healing Rain: Increased the healing power scaling from 0.1 to 0.3 in WvW only.","type":"buff","hotfix":false,"page":"https://wiki.guildwars2.com/wiki/Game_updates/2026-09-29","link":"https://wiki.guildwars2.com/wiki/Healing_Rain"},
  {"day":"2026-09-29","update":"Update - September 29, 2026","section":"Profession Skills","sub":"Elementalist","text":"Healing Ripple: Increased the healing power scaling from 0.5 to 0.75 in WvW only.","type":"buff","hotfix":false,"page":"https://wiki.guildwars2.com/wiki/Game_updates/2026-09-29","link":"https://wiki.guildwars2.com/wiki/Healing_Ripple"},
  {"day":"2026-09-29","update":"Update - September 29, 2026","section":"Profession Skills","sub":"Tempest","text":"Overload Water: Increased the pulse healing power scaling from 0.1 to 0.3 in WvW only.","type":"buff","hotfix":false,"page":"https://wiki.guildwars2.com/wiki/Game_updates/2026-09-29","link":"https://wiki.guildwars2.com/wiki/Overload_Water"},
  {"day":"2026-09-29","update":"Update - September 29, 2026","section":"Profession Skills","sub":"Tempest","text":"Latent Stamina: Increased the endurance amount from 10 to 15 in WvW only.","type":"buff","hotfix":false,"page":"https://wiki.guildwars2.com/wiki/Game_updates/2026-09-29","link":"https://wiki.guildwars2.com/wiki/Latent_Stamina"},
  {"day":"2026-09-29","update":"Update - September 29, 2026","section":"Profession Skills","sub":"Evoker","text":"Specialized Elements: Increased the empowered recharge from 20% to 33% in WvW only.","type":null,"hotfix":false,"page":"https://wiki.guildwars2.com/wiki/Game_updates/2026-09-29","link":"https://wiki.guildwars2.com/wiki/Specialized_Elements"},
  {"day":"2026-09-29","update":"Update - September 29, 2026","section":"Profession Skills","sub":"Engineer","text":"Essence of Animated Sand: Increased the barrier healing power scaling from 0.5 to 0.65 in WvW only.","type":"buff","hotfix":false,"page":"https://wiki.guildwars2.com/wiki/Game_updates/2026-09-29","link":"https://wiki.guildwars2.com/wiki/Essence_of_Animated_Sand"},
  {"day":"2026-09-29","update":"Update - September 29, 2026","section":"Profession Skills","sub":"Scrapper","text":"Bulwark Gyro: Increased the pulse barrier healing power scaling from 0.1 to 0.25 in WvW only.","type":"buff","hotfix":false,"page":"https://wiki.guildwars2.com/wiki/Game_updates/2026-09-29","link":"https://wiki.guildwars2.com/wiki/Bulwark_Gyro"},
  {"day":"2026-09-29","update":"Update - September 29, 2026","section":"Profession Skills","sub":"Druid","text":"Natural Mender: Reduced the outgoing healing effectiveness increase from 15% to 10% in WvW only.","type":"nerf","hotfix":false,"page":"https://wiki.guildwars2.com/wiki/Game_updates/2026-09-29","link":"https://wiki.guildwars2.com/wiki/Natural_Mender"},
  {"day":"2026-09-29","update":"Update - September 29, 2026","section":"Profession Skills","sub":"Druid","text":"Seed of Life: Reduced the number of conditions removed from 2 to 1 in WvW only.","type":"nerf","hotfix":false,"page":"https://wiki.guildwars2.com/wiki/Game_updates/2026-09-29","link":"https://wiki.guildwars2.com/wiki/Seed_of_Life"},
  {"day":"2026-09-29","update":"Update - September 29, 2026","section":"Profession Skills","sub":"Druid","text":"Cultivated Synergy: Reduced the number of conditions removed by Lesser Seed of Life from 2 to 1 in WvW only.","type":"nerf","hotfix":false,"page":"https://wiki.guildwars2.com/wiki/Game_updates/2026-09-29","link":"https://wiki.guildwars2.com/wiki/Cultivated_Synergy"},
  {"day":"2026-09-29","update":"Update - September 29, 2026","section":"Profession Skills","sub":"Druid","text":"Grace of the Land: Reduced the number of might stacks from 2 to 1 in WvW only.","type":"nerf","hotfix":false,"page":"https://wiki.guildwars2.com/wiki/Game_updates/2026-09-29","link":"https://wiki.guildwars2.com/wiki/Grace_of_the_Land"},
  {"day":"2026-09-29","update":"Update - September 29, 2026","section":"Profession Skills","sub":"Vindicator","text":"Tree Song: Reduced the energy cost from 25 to 15 in WvW only.","type":"buff","hotfix":false,"page":"https://wiki.guildwars2.com/wiki/Game_updates/2026-09-29","link":"https://wiki.guildwars2.com/wiki/Tree_Song"},
  {"day":"2026-09-29","update":"Update - September 29, 2026","section":"Profession Skills","sub":"Vindicator","text":"Drop Urn of Saint Viktor: Increased the healing power scaling from 0.22 to 0.5 in WvW only.","type":"buff","hotfix":false,"page":"https://wiki.guildwars2.com/wiki/Game_updates/2026-09-29","link":"https://wiki.guildwars2.com/wiki/Drop_Urn_of_Saint_Viktor"},
  {"day":"2026-09-29","update":"Update - September 29, 2026","section":"Profession Skills","sub":"Vindicator","text":"Saint's Shield: Increased the healing power scaling from 0.2 to 0.3 in WvW only.","type":"buff","hotfix":false,"page":"https://wiki.guildwars2.com/wiki/Game_updates/2026-09-29","link":"https://wiki.guildwars2.com/wiki/Saint's_Shield"},
  {"day":"2026-09-29","update":"Update - September 29, 2026","section":"Profession Skills","sub":"Vindicator","text":"Reaver's Curse: Increased the healing and barrier increase from 100% to 200% in WvW only.","type":"buff","hotfix":false,"page":"https://wiki.guildwars2.com/wiki/Game_updates/2026-09-29","link":"https://wiki.guildwars2.com/wiki/Reaver's_Curse"},
  {"day":"2026-09-29","update":"Update - September 29, 2026","section":"Profession Skills","sub":"Paragon","text":"Adrenal Health: Paragon chants now only grant one stack of Adrenal Health in PvP and WvW.","type":null,"hotfix":false,"page":"https://wiki.guildwars2.com/wiki/Game_updates/2026-09-29","link":"https://wiki.guildwars2.com/wiki/Adrenal_Health"},
  {"day":"2026-09-29","update":"Update - September 29, 2026","section":"Profession Skills","sub":"Paragon","text":"Cleansing Ire: Paragon chants now only cleanse one condition in PvP and WvW.","type":null,"hotfix":false,"page":"https://wiki.guildwars2.com/wiki/Game_updates/2026-09-29","link":"https://wiki.guildwars2.com/wiki/Cleansing_Ire"},
];
