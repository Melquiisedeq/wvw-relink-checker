'use strict';
// The news panel under the search: the WvW lines of the game's update notes (/api/notes), read
// after the standings are painted and again when the tab comes back (newsOnShow). Everything in the answer is a stranger's text: it goes in by
// textContent, and a link is used only when it is a page of the wiki's own host. With no usable
// answer the panel is never made. A line that came after this browser's first visit is new until it has
// been on screen for NEWS_SEEN_MS: the "New" badge on it, the dot on another filter that draws it, the
// bell in the header and the pill at the top all read that one rule (newsUnseen).

const NEWS_URL = '/api/notes';
const NEWS_WIKI = 'https://wiki.guildwars2.com';
const NEWS_WIKI_UPDATES = NEWS_WIKI + '/wiki/Game_updates';
const NEWS_SVG = 'http://www.w3.org/2000/svg';
const NEWS_MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September',
  'October', 'November', 'December'];
const NEWS_MONTH_RE = NEWS_MONTHS.join('|');
const NEWS_DAY_RE = /^(\d{4})-(\d\d)-(\d\d)$/;
const NEWS_KIND_WEIGHT = { map: 6, event: 5, rule: 4, reward: 3, buff: 3, nerf: 3, fix: 1 };
const NEWS_KIND_OF_TYPE = { buff: 'buff', nerf: 'nerf', bug: 'fix', wvw_rule: 'rule', event: 'event', reward: 'reward' };
const NEWS_TAGS = { buff: 'Buff', nerf: 'Nerf', map: 'Map', rule: 'Rule', fix: 'Fix', event: 'Event', reward: 'Reward' };
const NEWS_ARROWS = { buff: '▲', nerf: '▼' };
const NEWS_FILTERS = { wvw: 'WvW', all: 'All', fix: 'Fixes' };
const NEWS_LEAD_DAYS = 45;
const NEWS_MAX_ITEMS = 200;
const NEWS_MAX_TEXT = 400;
const NEWS_TICK_MS = 60 * 1000;
let newsItems = [];
const NEWS_FILTER_KEY = 'wvw-relink-checker:news-filter';
let newsFilter = 'wvw';
try {
  const saved = localStorage.getItem(NEWS_FILTER_KEY);
  if (saved !== null && Object.hasOwn(NEWS_FILTERS, saved)) newsFilter = saved;
} catch { /* storage off: the choice just won't stay */ }
let newsPanel = null;
let newsTimer = 0;
let newsPainted = 0;   // how many dates were ahead when the panel was last drawn
const NEWS_SEEN_KEY = 'wvw-relink-checker:news-seen';
const NEWS_SEEN_MS = 2000;
const NEWS_REREAD_MS = 10 * 60 * 1000;
const NEWS_SHEEN_EVERY_MS = 4000;
const NEWS_SHEEN_MS = 1100;
// The keys of the lines seen in this browser; null on a first visit (nothing kept, storage off, or a broken value).
let newsSeen = null;
try {
  const kept = JSON.parse(localStorage.getItem(NEWS_SEEN_KEY));
  if (Array.isArray(kept)) newsSeen = new Set(kept.filter((k) => typeof k === 'string'));
} catch { /* a first visit: every line is taken as seen */ }
let newsReadAt = 0;
let newsWaiting = false;   // the last drawing had an unseen line in some filter
let newsFresh = [];        // [element, key] of the unseen lines the last drawing holds
let newsIO = null;
const newsInView = new Set();
const newsSeenTimers = new Map();
let newsAlert = null;
let newsAlertFrame = 0;
let newsSheenTimer = 0;

// The profession icons are the game's own (/v2/professions, icon); the page picks one by the
// profession's name, never by an address the answer carries. The elite specialisations name their profession.
const NEWS_PROFESSION_ICONS = {
  Guardian: 'https://render.guildwars2.com/file/C32BE61FC55C962524624F643897ECF1A9C80462/156634.png',
  Warrior: 'https://render.guildwars2.com/file/0A97E13F29B3597A447EEC04A09BE5BD699A2250/156643.png',
  Engineer: 'https://render.guildwars2.com/file/5CCB361F44CCC7256132405D31E3A24DACCF440A/156632.png',
  Ranger: 'https://render.guildwars2.com/file/49B10316B424F4E20139EB5E51ADCF24A8724E9B/156640.png',
  Thief: 'https://render.guildwars2.com/file/F9EC00E23F630D6DB20CDA985592EC010E2A5705/156641.png',
  Elementalist: 'https://render.guildwars2.com/file/77B793123251931AFF9FCA24C07E0F704BC4DA49/156630.png',
  Mesmer: 'https://render.guildwars2.com/file/E43730AD49A903C3A1B4F27E41DE04EA51A775EC/156636.png',
  Necromancer: 'https://render.guildwars2.com/file/AE56F8670807B87CF6EEE3FC7E6CB9710959E004/156638.png',
  Revenant: 'https://render.guildwars2.com/file/7C9309BE7A2A48C6A9FBCC70CC1EBEBFD7593C05/961390.png',
};
const NEWS_ELITE_PROFESSION = {
  Amalgam: 'Engineer', Antiquary: 'Thief', Berserker: 'Warrior', Bladesworn: 'Warrior',
  Catalyst: 'Elementalist', Chronomancer: 'Mesmer', Conduit: 'Revenant', Daredevil: 'Thief',
  Deadeye: 'Thief', Dragonhunter: 'Guardian', Druid: 'Ranger', Evoker: 'Elementalist',
  Firebrand: 'Guardian', Galeshot: 'Ranger', Harbinger: 'Necromancer', Herald: 'Revenant',
  Holosmith: 'Engineer', Luminary: 'Guardian', Mechanist: 'Engineer', Mirage: 'Mesmer', Paragon: 'Warrior',
  Reaper: 'Necromancer', Renegade: 'Revenant', Ritualist: 'Necromancer', Scourge: 'Necromancer',
  Scrapper: 'Engineer', Soulbeast: 'Ranger', Specter: 'Thief', Spellbreaker: 'Warrior',
  Tempest: 'Elementalist', Troubadour: 'Mesmer', Untamed: 'Ranger', Vindicator: 'Revenant',
  Virtuoso: 'Mesmer', Weaver: 'Elementalist', Willbender: 'Guardian',
};

// A page of the wiki as the wiki's own host, or '': the one place a href is made from the answer.
function newsWikiHref(s) {
  if (typeof s !== 'string' || s.length > 300) return '';
  let u;
  try { u = new URL(s); } catch { return ''; }
  if (u.origin !== NEWS_WIKI || !u.pathname.startsWith('/wiki/')) return '';
  return NEWS_WIKI + u.pathname + u.hash;
}

const newsDay = (t) => `${new Date(t).getUTCDate()} ${NEWS_MONTHS[new Date(t).getUTCMonth()].slice(0, 3)}`;
const newsDayYear = (t) => newsDay(t) + (new Date(t).getUTCFullYear() === new Date().getUTCFullYear() ? '' : ` ${new Date(t).getUTCFullYear()}`);
const newsFullDay = (t) => `${new Date(t).getUTCDate()} ${NEWS_MONTHS[new Date(t).getUTCMonth()]}`
  + (new Date(t).getUTCFullYear() === new Date().getUTCFullYear() ? '' : ` ${new Date(t).getUTCFullYear()}`);
const newsDayKey = (t) => new Date(t).toISOString().slice(0, 10);
const newsSeconds = (s) => s.replace(/\s+seconds?$/, ' s').replace(/[.,]$/, '');

// "until January 6" in a December note is the next year's; a date a few days back is simply past.
function newsUntil(at, m) {
  const year = new Date(at).getUTCFullYear();
  const t = Date.UTC(year, NEWS_MONTHS.indexOf(m[1]), Number(m[2]), 12);
  return at - t > 180 * 864e5 ? Date.UTC(year + 1, NEWS_MONTHS.indexOf(m[1]), Number(m[2]), 12) : t;
}

// The one "from A to B" that holds in WvW, or null. After each but the last only its modes may stand:
// anything else there makes the next pair another value's, and the name before the first is not its own.
const NEWS_PAIR_RE = /\bfrom\s+([\d.,%]*[\d%](?:\s+seconds?)?)\s+to\s+([\d.,%]*[\d%](?:\s+seconds?)?)/g;
const NEWS_MODES_RE = /^\s+in\s+(?:(?:PvE|PvP|WvW|and|only)[\s,]*)+$/;
function newsPair(text) {
  const pairs = [...text.matchAll(NEWS_PAIR_RE)];
  const tails = pairs.map((m, i) => text.slice(m.index + m[0].length, pairs[i + 1]?.index));
  if (!tails.slice(0, -1).every((t) => NEWS_MODES_RE.test(t))) return null;
  const ours = pairs.filter((m, i) => {
    const modes = tails[i].split(/[.;]/)[0];
    return /\bWvW\b/.test(modes) || !/\bPv[EP]\b/.test(modes);
  });
  return ours.length === 1 ? ours[0] : null;
}

function newsItem(r) {
  const day = NEWS_DAY_RE.exec(r.day);
  if (!day || typeof r.text !== 'string' || !r.text || r.text.length > NEWS_MAX_TEXT) return null;
  const at = Date.UTC(Number(day[1]), Number(day[2]) - 1, Number(day[3]), 12);
  const text = r.text;
  const sub = typeof r.sub === 'string' ? r.sub : '';
  const head = /^([^.:!?]{2,48}):\s+(.+)$/.exec(text);
  const name = head ? head[1] : '';
  const rest = head ? head[2] : text;
  let kind = NEWS_KIND_OF_TYPE[r.type] || '';
  if ((kind === 'rule' || kind === 'event') && /\bmap\b/i.test(text) && /Borderlands/.test(text) && /\b(new|replaced)\b/i.test(text)) kind = 'map';
  let before = '';
  let after = '';
  let desc = '';
  const fromTo = newsPair(rest);
  if ((kind === 'buff' || kind === 'nerf') && fromTo) {
    before = newsSeconds(fromTo[1]);
    after = newsSeconds(fromTo[2]);
    const what = /^(?:Increased|Reduced|Decreased)\s+(?:the\s+)?(.+?)\s+from\b/.exec(rest);
    desc = what ? what[1].charAt(0).toUpperCase() + what[1].slice(1) : rest;
  } else if (name && /^[\d,.]+\s*→\s*[\d,.]+(\s*\([^)]*\))?$/.test(rest)) {
    const sides = rest.split('→');
    before = sides[0].trim();
    after = sides[1].trim();
  } else desc = rest;
  const until = new RegExp(`until\\s+(${NEWS_MONTH_RE})\\s+(\\d{1,2})`).exec(text);
  const page = newsWikiHref(r.page);
  const prof = Object.hasOwn(NEWS_PROFESSION_ICONS, sub) ? sub
    : (Object.hasOwn(NEWS_ELITE_PROFESSION, sub) ? NEWS_ELITE_PROFESSION[sub] : '');
  return {
    at, update: typeof r.update === 'string' ? r.update : '', kind, name, before, after, desc, text, prof,
    page,
    link: newsWikiHref(r.link) || page,
    only: /\bin WvW only\b/i.test(text),
    hotfix: r.hotfix === true,
    until: until ? newsUntil(at, until) : 0,
  };
}

// The rows of one value table ("Keep captures: 250 → 100 (T0), …") read as one item, not eighteen.
function newsGroup(items) {
  const out = [];
  let table = null;
  for (const it of items) {
    const isRow = it.kind === 'rule' && it.name && /→/.test(it.text) && it.text.length < 120;
    if (isRow && table && table.update === it.update) { table.rows.push(it); continue; }
    if (isRow) { table = { ...it, rows: [it] }; out.push(table); continue; }
    table = null;
    out.push(it);
  }
  return out.flatMap((t) => {
    if (!t.rows) return [t];
    if (t.rows.length < 3) return t.rows;
    const first = t.rows[0];
    return [{ ...t, name: 'Point values', before: '', after: '', desc: `${t.rows.length} values changed, starting with ${first.name}: ${first.text.split(': ')[1]}` }];
  });
}

function newsRead(body) {
  const list = body && Array.isArray(body.notes) ? body.notes.slice(0, NEWS_MAX_ITEMS) : [];
  const items = newsGroup(list.map((r) => (r && typeof r === 'object' ? newsItem(r) : null)).filter(Boolean));
  // The wiki may give the map's title and its beta date as two lines of one update: the title takes the
  // date and the line that carried it is not drawn again.
  const donors = new Set();
  const takers = new Set();
  for (const m of items) {
    if (m.kind !== 'map' || m.until) continue;
    const donor = items.find((o) => o !== m && o.kind === 'map' && o.until && o.update === m.update && !donors.has(o) && !takers.has(o));
    if (donor) { m.until = donor.until; donors.add(donor); takers.add(m); }
  }
  // The map's own update already says its beta event; a festival of the same update stays.
  const maps = new Set(items.filter((i) => i.kind === 'map').map((i) => i.update));
  return items.filter((i) => !donors.has(i)).filter((i) => !(i.kind === 'event' && maps.has(i.update) && /\bmap\b|Borderlands|\bbeta\b/i.test(i.text)));
}

const newsLive = (i) => i.until > Date.now();

function newsEl(tag, cls, text) {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text != null) e.textContent = text;
  return e;
}
function newsLink(cls, text, href) {
  const a = newsEl('a', cls, text);
  a.href = href;
  a.target = '_blank';
  a.rel = 'noopener';
  return a;
}
function newsIcon(paths, cls) {
  const svg = document.createElementNS(NEWS_SVG, 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('aria-hidden', 'true');
  svg.setAttribute('class', cls);
  for (const d of paths) {
    const p = document.createElementNS(NEWS_SVG, 'path');
    p.setAttribute('d', d);
    svg.appendChild(p);
  }
  return svg;
}
// Our own drawings: a castle for a map, a flag for an event, a shield for a rule, the notes' page for the header
// (the bell while something is new).
const NEWS_ICONS = {
  map: ['M4 20V9l4-3 4 3 4-3 4 3v11', 'M9 20v-5h6v5'],
  event: ['M5 21V4', 'M5 4h11l-2 4 2 4H5'],
  rule: ['M12 3 5 6v6c0 4 3 7 7 9 4-2 7-5 7-9V6Z', 'M9 12l2 2 4-4'],
  notes: ['M6 3h9l4 4v14H6Z', 'M14 3v5h5', 'M9 12h7', 'M9 16h7'],
  bell: ['M18 8a6 6 0 0 0-12 0c0 7-3 9-3 9h18s-3-2-3-9', 'M13.73 21a2 2 0 0 1-3.46 0'],
};

function newsTag(i) {
  if (!i.kind) return null;
  if (newsLive(i)) return newsEl('span', 'news-tag news-tag-date', `Until ${newsDay(i.until)}`);
  const tag = newsEl('span', `news-tag news-tag-${i.kind}`);
  // The triangle is a drawing: a screen reader says the word.
  if (NEWS_ARROWS[i.kind]) tag.appendChild(newsEl('span', null, NEWS_ARROWS[i.kind])).setAttribute('aria-hidden', 'true');
  tag.append(`${NEWS_ARROWS[i.kind] ? ' ' : ''}${NEWS_TAGS[i.kind]}`);
  return tag;
}

function newsLine(i) {
  const line = newsEl('span', 'news-line');
  const tag = newsTag(i);
  if (tag) line.appendChild(tag);
  if (i.prof && (i.kind === 'buff' || i.kind === 'nerf')) {
    const img = newsEl('img', 'news-prof');
    img.src = NEWS_PROFESSION_ICONS[i.prof];
    img.alt = i.prof;
    img.title = i.prof;
    img.width = 18;
    img.height = 18;
    line.appendChild(img);
  }
  if (i.name) line.appendChild(i.link ? newsLink('news-name', i.name, i.link) : newsEl('span', 'news-name', i.name));
  if (i.before) {
    const ba = newsEl('span', 'news-ba');
    ba.append(newsEl('s', null, i.before), newsEl('i', null, '→'), newsEl('b', null, i.after));
    line.appendChild(ba);
  }
  if (i.only) line.appendChild(newsEl('span', 'news-only', 'WvW only'));
  if (i.hotfix) line.appendChild(newsEl('span', 'news-hotfix', 'Hotfix · wiki'));
  return line;
}
function newsDesc(i) {
  if (!i.desc) return null;
  if (i.name || !i.link) return newsEl('span', 'news-desc', i.desc);
  return newsLink('news-desc news-desc-link', i.desc, i.link);
}

function newsHead() {
  const h = newsEl('div', 'news-src');
  if (newsWaiting) {
    const bell = h.appendChild(newsEl('span', 'news-bell'));
    bell.append(newsIcon(NEWS_ICONS.bell, 'news-mark'), newsDot());
  } else h.appendChild(newsIcon(NEWS_ICONS.notes, 'news-mark'));
  const t = newsEl('span', 'news-src-text');
  t.append(newsEl('b', null, 'Guild Wars 2 Wiki'), ' · Game updates · WvW');
  h.appendChild(t);
  h.appendChild(newsLink('news-src-link', 'wiki ↗', NEWS_WIKI_UPDATES));
  return h;
}

function newsLeadOf(items) {
  const big = items.filter((i) => (i.kind === 'map' || i.kind === 'event' || i.kind === 'rule') && Date.now() - i.at < NEWS_LEAD_DAYS * 864e5);
  if (!big.length) return null;
  return big.sort((a, b) => b.at - a.at || NEWS_KIND_WEIGHT[b.kind] - NEWS_KIND_WEIGHT[a.kind])[0];
}
function newsSpan(ms) {
  const m = Math.floor(ms / 60000);
  if (m < 60) return `${Math.max(1, m)} min`;
  const h = Math.floor(m / 60);
  return h < 24 ? `${h}h ${m % 60}m` : `${Math.floor(h / 24)}d ${h % 24}h`;
}
const newsPillText = (lead) => `${lead.kind === 'event' ? 'Event' : 'Beta'} ends in ${newsSpan(lead.until - Date.now())}`;
const NEWS_LEAD_LABEL = { map: 'New map', event: 'Event', rule: 'Rule change' };
// "Update ↗", the link to the day's notes; with a day before it, the whole label is the link (a 44 px target by css).
function newsDayLink(at, page, dayText) {
  const a = newsLink(dayText ? 'news-dt news-dl' : 'news-dl', '', page);
  if (dayText) a.append(`${dayText} · `);
  a.appendChild(newsEl('span', 'news-dl-go', 'Update ↗'));
  a.setAttribute('aria-label', `${newsFullDay(at)}, game update notes`);
  return a;
}
// The days of the timeline, newest first, each a list of lines; and the page of a day's notes, if any line has it.
function newsByDay(items, filter = newsFilter) {
  const byDay = new Map();
  for (const i of newsShown(items, filter).sort((a, b) => b.at - a.at)) {
    const k = newsDayKey(i.at);
    if (!byDay.has(k)) byDay.set(k, []);
    byDay.get(k).push(i);
  }
  return [...byDay.values()];
}
const newsDayPage = (list) => (list.find((i) => i.page) || {}).page || '';
// The page of the lead's day when the timeline starts on that day too: the lead says the day once, with the link.
function newsLeadPage(lead, items) {
  const first = lead && newsByDay(items)[0];
  return first && newsDayKey(first[0].at) === newsDayKey(lead.at) ? newsDayPage(first) : '';
}
function newsLead(lead, page) {
  const box = newsEl('div', `news-lead news-lead-${lead.kind}`);
  box.appendChild(newsEl('div', 'news-lead-ic')).appendChild(newsIcon(NEWS_ICONS[lead.kind], 'news-lead-svg'));
  const body = newsEl('div', 'news-lead-body');
  const dt = body.appendChild(newsEl('span', page ? 'news-dt news-dt-link' : 'news-dt', `${newsDay(lead.at)} · ${NEWS_LEAD_LABEL[lead.kind]}`));
  if (page) dt.append(' · ', newsDayLink(lead.at, page, ''));
  const sentences = lead.text.split(/(?<=[.!])\s+/);
  const titleText = lead.name ? `${lead.name}: ${lead.desc || `${lead.before} → ${lead.after}`}` : sentences[0].replace(/[.!]$/, '');
  body.appendChild(lead.link ? newsLink('news-lead-title', titleText, lead.link) : newsEl('span', 'news-lead-title', titleText));
  if (!lead.name && sentences[1]) body.appendChild(newsEl('p', 'news-lead-line', sentences[1]));
  if (newsLive(lead)) body.appendChild(newsEl('span', 'news-pill', newsPillText(lead)));
  box.appendChild(body);
  if (newsUnseen(lead)) newsMarkNew(box, dt, lead);
  return box;
}

function newsShown(items, filter = newsFilter) {
  if (filter === 'fix') return items.filter((i) => i.kind === 'fix');
  if (filter === 'wvw') return items.filter((i) => i.kind !== 'fix' && (i.kind === 'map' || i.kind === 'event' || i.kind === 'rule' || i.kind === 'reward' || i.only));
  return items;
}
// Two a day, of two kinds when the day has them: a balance line under a rule, not two rules.
function newsTwo(list) {
  const ranked = list.slice().sort((a, b) => (NEWS_KIND_WEIGHT[b.kind] || 0) - (NEWS_KIND_WEIGHT[a.kind] || 0));
  return ranked.slice(0, 1).concat(ranked.slice(1).find((i) => i.kind !== ranked[0].kind) || ranked.slice(1, 2));
}
function newsTimeline(items, days, leadPage) {
  const byDay = newsByDay(items);
  const box = newsEl('div', 'news-c');
  const tl = newsEl('div', 'news-tl');
  for (const list of byDay.slice(0, days)) {
    const page = newsDayPage(list);
    // The lead's day has no heading of its own: its lines follow the lead.
    if (!(leadPage && list === byDay[0])) {
      const d = tl.appendChild(newsEl('div', page ? 'news-d news-d-link' : 'news-d'));
      if (page) d.appendChild(newsDayLink(list[0].at, page, newsDayYear(list[0].at)));
      else d.appendChild(newsEl('span', 'news-dt', newsDayYear(list[0].at)));
    }
    for (const i of newsTwo(list)) {
      const r = newsEl('div', 'news-r');
      const line = r.appendChild(newsLine(i));
      if (newsUnseen(i)) newsMarkNew(r, line, i);
      const desc = newsDesc(i);
      if (desc) r.appendChild(desc);
      tl.appendChild(r);
    }
  }
  if (!byDay.length) tl.appendChild(newsEl('p', 'news-empty', 'Nothing of this kind in the recent updates.'));
  box.appendChild(tl);
  const group = newsEl('div', 'news-filters');
  group.setAttribute('role', 'group');
  group.setAttribute('aria-label', 'Show');
  for (const [k, label] of Object.entries(NEWS_FILTERS)) {
    const b = newsEl('button', 'news-filter', label);
    b.type = 'button';
    b.setAttribute('aria-pressed', newsFilter === k ? 'true' : 'false');
    if (k !== newsFilter && newsDrawn(k).some(newsUnseen)) b.appendChild(newsDot());
    b.addEventListener('click', () => {
      newsFilter = k;
      try { localStorage.setItem(NEWS_FILTER_KEY, k); } catch { /* the choice just won't stay */ }
      newsPaint();
      newsPanel.querySelector('[aria-pressed="true"]').focus();
    });
    group.appendChild(b);
  }
  box.appendChild(group);
  return box;
}

function newsBuild() {
  newsPainted = newsItems.filter(newsLive).length;
  newsFresh = [];
  newsWaiting = Object.keys(NEWS_FILTERS).some((k) => newsDrawn(k).some(newsUnseen));
  const panel = newsEl('section', 'news-panel frame-a');
  panel.setAttribute('aria-label', 'Game updates for WvW');
  panel.appendChild(newsHead());
  const lead = newsLeadOf(newsItems);
  const rest = newsItems.filter((i) => i !== lead);
  const leadPage = newsLeadPage(lead, rest);
  if (lead) panel.appendChild(newsLead(lead, leadPage));
  panel.appendChild(newsTimeline(rest, newsDays(lead), leadPage));
  return panel;
}
const newsDays = (lead) => (lead ? 2 : 3);
function newsPaint() {
  const next = newsBuild();
  newsPanel.replaceChildren(...next.childNodes);
  newsWatch();
  newsAlertUpdate();
}
// Drawn again where it stands: what had the focus gets it back, found by its link and words (a read may
// add lines above it), by its place when it is gone.
function newsRedraw() {
  const was = document.activeElement;
  const spot = [...newsPanel.querySelectorAll('a, button')].indexOf(was);
  newsPaint();
  if (spot < 0) return;
  const now = [...newsPanel.querySelectorAll('a, button')];
  const same = (e) => e.tagName === was.tagName && e.getAttribute('href') === was.getAttribute('href')
    && e.firstChild?.textContent === was.firstChild?.textContent;
  (now.find(same) || now[spot])?.focus();
}

// ---- what is new -------------------------------------------------------------------------------------
// A line's key: its day and its words (each row of a value table), hashed (FNV-1a) to keep the storage small.
function newsKey(i) {
  const s = `${newsDayKey(i.at)}|${(i.rows || [i]).map((r) => r.text).join('|')}`;
  let h = 0x811c9dc5;
  for (let n = 0; n < s.length; n++) h = Math.imul(h ^ s.charCodeAt(n), 0x01000193);
  return (h >>> 0).toString(36);
}
// What another tab saw is read in before writing, so it is not lost. A line the answer leaves out stays seen: the
// wiki may drop it and put it back unchanged. The listed lines are stored last, so of the others the NEWS_MAX_ITEMS that left the
// answers last are kept.
function newsSave() {
  const listed = new Set(newsItems.map(newsKey));
  try {
    const kept = JSON.parse(localStorage.getItem(NEWS_SEEN_KEY));
    if (Array.isArray(kept)) for (const k of kept) newsSeen.add(k);
  } catch { /* a broken value: this tab's lines alone */ }
  const all = [...newsSeen];
  newsSeen = new Set(all.filter((k) => !listed.has(k)).slice(-NEWS_MAX_ITEMS).concat(all.filter((k) => listed.has(k))));
  try { localStorage.setItem(NEWS_SEEN_KEY, JSON.stringify([...newsSeen])); } catch { /* lines seen here will be new again */ }
}
// After each read: a first visit takes every line as seen.
function newsKnow() {
  if (newsSeen === null) newsSeen = new Set(newsItems.map(newsKey));
  newsSave();
}
const newsUnseen = (i) => newsSeen !== null && !newsSeen.has(newsKey(i));
// The lines filter `k` draws: the lead, then the first days, two lines a day (newsBuild, newsTimeline).
function newsDrawn(k) {
  const lead = newsLeadOf(newsItems);
  const days = newsByDay(newsItems.filter((i) => i !== lead), k).slice(0, newsDays(lead));
  return (lead ? [lead] : []).concat(...days.map(newsTwo));
}
function newsDot() {
  const dot = newsEl('span', 'news-dot');
  dot.appendChild(newsEl('span', 'sr-only', ' (new)'));
  return dot;
}
function newsMarkNew(host, where, i) {
  where.prepend(newsEl('span', 'news-new', 'New'));
  newsFresh.push([host, newsKey(i)]);
}

// Half of an unseen line or more on screen, with the tab visible, for NEWS_SEEN_MS: then it is seen, and the
// panel is drawn again (badge, dots, bell and pill follow). A timer outlives a drawing while its line is
// drawn again, so switching filters does not start the count over.
function newsWatch() {
  if (newsIO) newsIO.disconnect();
  const host = new Map(newsFresh);
  const keys = new Set(host.values());
  for (const [k, t] of newsSeenTimers) if (!keys.has(k)) { clearTimeout(t); newsSeenTimers.delete(k); }
  for (const k of newsInView) if (!keys.has(k)) newsInView.delete(k);
  if (!host.size || typeof IntersectionObserver !== 'function') return;
  newsIO = new IntersectionObserver((entries) => {
    for (const e of entries) {
      const k = host.get(e.target);
      if (e.isIntersecting && e.intersectionRatio >= 0.5) { newsInView.add(k); newsSeenSoon(k); }
      else { newsInView.delete(k); clearTimeout(newsSeenTimers.get(k)); newsSeenTimers.delete(k); }
    }
  }, { threshold: 0.5 });
  for (const el of host.keys()) newsIO.observe(el);
}
function newsSeenSoon(k) {
  if (document.hidden || newsSeenTimers.has(k)) return;
  newsSeenTimers.set(k, setTimeout(() => {
    newsSeenTimers.delete(k);
    newsSeen.add(k);
    newsSave();
    newsRedraw();
  }, NEWS_SEEN_MS));
}

// The pill at the top while something is new and the panel is off screen; a tap brings the panel.
function newsNoticeBottom() {
  const r = document.getElementById('teamsNotice')?.getBoundingClientRect();
  return r && r.height > 0 && r.bottom > 0 ? r.bottom : 0;
}
function newsAlertMake() {
  const b = newsEl('button', 'news-alert');
  b.type = 'button';
  b.hidden = true;
  const glint = b.appendChild(newsEl('span', 'news-alert-glint'));
  glint.setAttribute('aria-hidden', 'true');
  glint.appendChild(newsEl('span', 'news-alert-band'));
  b.append(newsIcon(NEWS_ICONS.notes, 'news-alert-ic'), newsEl('span', 'news-alert-text'));
  b.addEventListener('click', () => {
    scrollTo({ top: scrollY + newsPanel.getBoundingClientRect().top - newsNoticeBottom() - 12, behavior: 'smooth' });
    newsPanel.setAttribute('tabindex', '-1');
    newsPanel.focus({ preventScroll: true });
  });
  // Next to the teams notice, the first element: early in the Tab order.
  const notice = document.getElementById('teamsNotice');
  if (notice) notice.after(b);
  else document.body.prepend(b);
  return b;
}
const newsAlertSoon = () => {
  if (!newsAlertFrame) newsAlertFrame = requestAnimationFrame(() => { newsAlertFrame = 0; newsAlertUpdate(); });
};
function newsAlertUpdate() {
  if (!newsWaiting && !newsAlert) return;
  if (!newsAlert) {
    newsAlert = newsAlertMake();
    addEventListener('scroll', newsAlertSoon, { passive: true });
    addEventListener('resize', newsAlertSoon, { passive: true });
  }
  const r = newsPanel.getBoundingClientRect();
  const top = newsNoticeBottom();
  const need = Math.min(80, r.height);
  const below = r.top >= innerHeight - need;
  const show = newsWaiting && (below || r.bottom <= top + need);
  if (!show) {
    newsAlert.hidden = true;
    clearTimeout(newsSheenTimer);
    return;
  }
  const bar = document.getElementById('relinkBanner')?.getBoundingClientRect();
  newsAlert.style.top = `${Math.round(Math.max(top + 8, bar && bar.height > 0 ? bar.bottom + 4 : 0))}px`;
  newsAlert.querySelector('.news-alert-text').textContent = `New game update ${below ? '↓' : '↑'}`;
  if (newsAlert.hidden) {
    newsAlert.hidden = false;
    newsSheen();
  }
}
// A pass of light over the pill every NEWS_SHEEN_EVERY_MS while it shows: a looping effect, so none with
// reduced motion, and stopped while the tab is hidden (newsOnShow stops it and starts it again).
function newsSheen() {
  clearTimeout(newsSheenTimer);
  if (!newsAlert || newsAlert.hidden || matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  newsAlert.querySelector('.news-alert-band').animate([{ transform: 'translateX(-100%)' }, { transform: 'translateX(100%)' }],
    { duration: NEWS_SHEEN_MS, easing: 'ease-in-out' });
  newsSheenTimer = setTimeout(newsSheen, NEWS_SHEEN_EVERY_MS);
}

// The tab seen again: the countdown, the lines on screen, the sheen, and the notes once more when the last
// read is NEWS_REREAD_MS old. Hidden, nothing counts towards "seen".
function newsOnShow() {
  if (document.hidden) {
    for (const t of newsSeenTimers.values()) clearTimeout(t);
    newsSeenTimers.clear();
    clearTimeout(newsSheenTimer);
    return;
  }
  if (newsTimer) newsTick();
  for (const k of newsInView) newsSeenSoon(k);
  newsSheen();
  if (Date.now() - newsReadAt >= NEWS_REREAD_MS) newsReadAgain();
}
async function newsReadAgain() {
  newsReadAt = Date.now();
  let items;
  try { items = newsRead(await fetchOwnApi(NEWS_URL, 'no-store')); } catch { return; }
  if (!items.length) return;
  newsItems = items;
  newsKnow();
  newsRedraw();
  if (!newsTimer && newsItems.some(newsLive)) newsTimer = setInterval(newsTick, NEWS_TICK_MS);
}

// The countdown follows the clock, a minute at a time, by its text alone: no node is replaced and the focus
// is not touched. The panel is drawn again only when a date has passed since it was drawn, and then what
// had the focus gets it back. A hidden tab skips its minute and is brought up to date when seen again; the
// timer stops after a drawing that found no date ahead.
function newsTick() {
  if (document.hidden) return;
  const live = newsItems.filter(newsLive).length;
  if (live < newsPainted) newsRedraw();
  else {
    const lead = newsLeadOf(newsItems);
    const pill = newsPanel.querySelector('.news-pill');
    if (pill && lead && newsLive(lead)) pill.textContent = newsPillText(lead);
  }
  if (!live) { clearInterval(newsTimer); newsTimer = 0; }
}

// The panel's styles are read with the panel, not with the page: the opening carries nothing of them.
function newsMount() {
  const sheet = document.createElement('link');
  sheet.rel = 'stylesheet';
  sheet.href = 'css/news.css';
  sheet.addEventListener('load', () => {
    newsPanel = newsBuild();
    document.querySelector('.search-panel').after(newsPanel);
    newsWatch();
    newsAlertUpdate();
    if (newsItems.some(newsLive)) newsTimer = setInterval(newsTick, NEWS_TICK_MS);
    document.addEventListener('visibilitychange', newsOnShow);
  }, { once: true });
  document.head.appendChild(sheet);
}

async function startNews() {
  newsReadAt = Date.now();
  try {
    newsItems = newsRead(await fetchOwnApi(NEWS_URL, 'no-store'));
  } catch { return; }
  if (!newsItems.length) return;
  newsKnow();
  newsMount();
}
