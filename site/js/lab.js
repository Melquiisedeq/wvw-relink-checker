// LAB (never merged). The day of the news timeline as a link to that day's full notes (card 133-3):
// three words for the label side by side with today's, a 44 px touch target that keeps clear of the
// neighbouring links, and the lead and the timeline's first day said once. Loaded just before js/boot.js;
// js/news.js comes later and calls the hooks below. Everything the page shows goes through textContent.

const LAB_KEY = 'wvw-lab-v1';
const LAB_VERSION = 1;          // bump when the defaults change: older saved choices are dropped
// The setups: the word after the day, and what a screen reader hears after the full day.
const LAB_SETUPS = {
  a: { word: 'Update', spoken: 'game update notes' },
  b: { word: 'Notes', spoken: 'game update notes' },
  c: { word: 'Patch notes', spoken: 'patch notes' },
  today: null,
};
const LAB_ITEMS = [
  { type: 'section', label: 'The day as a link' },
  { type: 'radio', key: 'setup', label: 'Setup', value: 'a', options: {
    a: 'A · 29 Sep · Update ↗ (recommended)', b: 'B · 29 Sep · Notes ↗', c: 'C · 29 Sep · Patch notes ↗', today: 'Today (no link)' } },
  { type: 'section', label: 'Lead and timeline on the same day' },
  { type: 'check', key: 'once', label: 'Say the day once: the lead takes the link (A/B/C)', on: true },
  { type: 'section', label: 'Data' },
  { type: 'check', key: 'copy', label: 'When /api/notes is missing: the 6 Dec copy (sim)', on: true },
];

// Inert until the panel is up: the unit tests load this file into a fake DOM.
let labOn = false;
let labCopyUsed = false;

function labRepaint() {
  if (!labOn || typeof newsPanel === 'undefined' || typeof newsRead !== 'function') return;
  if (!newsPanel && labPrefs.copy && !newsItems.length) {
    newsItems = newsRead(labNewsCopy());
    if (newsItems.length) newsMount();
    return;
  }
  if (newsPanel) newsPaint();
  if (!labPrefs.copy && labCopyUsed) labStatus('Reload to drop the copy.');
}

// ---- the hooks js/news.js calls ------------------------------------
function labNewsPage(s) { return typeof newsWikiHref === 'function' ? newsWikiHref(s) : ''; }

function labFullDay(at) {
  const d = new Date(at);
  return `${d.getUTCDate()} ${NEWS_MONTHS[d.getUTCMonth()]}` + (d.getUTCFullYear() === new Date().getUTCFullYear() ? '' : ` ${d.getUTCFullYear()}`);
}
// The link: the day muted as today, then " · ", the word and the arrow in the link colour.
function labDayLink(dayText, at, setup, page) {
  const a = labEl('a', dayText ? 'news-dt lab-dl' : 'lab-dl lab-dl-inline');
  a.href = page;
  a.target = '_blank';
  a.rel = 'noopener';
  if (dayText) a.append(labEl('span', 'lab-dl-day', dayText), labEl('span', 'lab-dl-sep', ' · '));
  a.appendChild(labEl('span', 'lab-dl-word', `${setup.word} `));
  a.appendChild(labEl('span', 'lab-dl-arrow', '↗')).setAttribute('aria-hidden', 'true');
  a.setAttribute('aria-label', `${labFullDay(at)}, ${setup.spoken}`);
  return a;
}
const labDayKey = (at) => new Date(at).toISOString().slice(0, 10);

function labNewsDay(row, list) {
  if (!labOn || !row || !list.length) return;
  row.dataset.labDay = labDayKey(list[0].at);
  const setup = LAB_SETUPS[labPrefs.setup];
  const page = (list.find((i) => i.page) || {}).page;
  if (!setup || !page) return;
  row.dataset.labPage = page;
  row.classList.add('lab-dl-row');
  row.querySelector('.news-dt').replaceWith(labDayLink(newsDayYear(list[0].at), list[0].at, setup, page));
}

function labNewsBuilt(panel, lead) {
  if (!labOn) return;
  if (labCopyUsed) {
    const head = panel.querySelector('.news-src-text');
    if (head) head.after(labEl('span', 'lab-simtag', 'sim'));
  }
  const setup = LAB_SETUPS[labPrefs.setup];
  if (!setup || !labPrefs.once || !lead) return;
  const first = panel.querySelector('.news-tl > .news-d');
  if (!first || first.dataset.labDay !== labDayKey(lead.at) || !first.dataset.labPage) return;
  const label = panel.querySelector('.news-lead-body > .news-dt');
  if (!label) return;
  first.remove();
  label.classList.add('lab-dl-lead');
  label.append(' · ', labDayLink('', lead.at, setup, first.dataset.labPage));
}

// The notes /api/notes served on 6 Dec 2026, for the preview, where /api answers 404. Behind the real
// date (the recorded page of the tests opens on 2 Oct) the days and their "until" move back together.
const LAB_COPY_DAY = Date.UTC(2026, 11, 6);
function labNewsCopy() {
  if (!labOn || !labPrefs.copy) return null;
  labCopyUsed = true;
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

const labEl = (tag, cls, text) => {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text !== undefined) e.textContent = text;
  return e;
};

function labReadPrefs() {
  const p = { open: false };
  for (const it of LAB_ITEMS) if ('key' in it) p[it.key] = it.type === 'check' ? !!it.on : it.value;
  try {
    const v = JSON.parse(localStorage.getItem(LAB_KEY) || 'null');
    if (!v || v.v !== LAB_VERSION) return p;
    if (typeof v.open === 'boolean') p.open = v.open;
    for (const it of LAB_ITEMS) {
      if (it.type === 'check' && typeof v[it.key] === 'boolean') p[it.key] = v[it.key];
      if (it.type === 'radio' && Object.prototype.hasOwnProperty.call(it.options, v[it.key])) p[it.key] = v[it.key];
    }
  } catch { /* storage off or corrupt: the defaults */ }
  return p;
}
const labPrefs = labReadPrefs();
function labSave() {
  try { localStorage.setItem(LAB_KEY, JSON.stringify({ v: LAB_VERSION, ...labPrefs })); } catch { /* fine */ }
}
function labChanged() { labSave(); labPaintPanel(); labRepaint(); }

let labPanel = null;
function labStatus(text) {
  const s = labPanel && labPanel.querySelector('.lab-status');
  if (s) s.textContent = text;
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
  toggle.addEventListener('click', () => { labPrefs.open = !labPrefs.open; labChanged(); });
  const body = labEl('div', 'lab-body');
  body.id = 'lab-body';
  const head = labEl('div', 'lab-head');
  head.append(labEl('strong', null, 'Lab'), labEl('span', 'lab-muted', ' · prototypes, preview only'));
  body.appendChild(head);
  for (const it of LAB_ITEMS) {
    if (it.type === 'section') body.appendChild(labEl('div', 'lab-section', it.label));
    if (it.type === 'button') {
      const b = labEl('button', 'lab-btn', it.label);
      b.type = 'button';
      b.addEventListener('click', it.run);
      body.appendChild(b);
    }
    if (it.type === 'check') {
      const l = labEl('label', 'lab-check');
      const c = labEl('input');
      c.type = 'checkbox';
      c.dataset.toggle = it.key;
      c.addEventListener('change', () => { labPrefs[it.key] = c.checked; labChanged(); });
      l.append(c, ` ${it.label}`);
      body.appendChild(l);
    }
    if (it.type === 'radio') {
      const fs = labEl('fieldset', 'lab-radios lab-radios-block');
      fs.appendChild(labEl('legend', null, it.label));
      for (const [k, text] of Object.entries(it.options)) {
        const rl = labEl('label');
        const r = labEl('input');
        r.type = 'radio';
        r.name = `lab-${it.key}`;
        r.value = k;
        r.addEventListener('change', () => { if (r.checked) { labPrefs[it.key] = k; labChanged(); } });
        rl.append(r, ` ${text}`);
        fs.appendChild(rl);
      }
      body.appendChild(fs);
    }
  }
  const status = labEl('p', 'lab-status');
  status.setAttribute('role', 'status');
  body.appendChild(status);
  root.append(body, toggle);
  // Out of the Tab order: un-inerted, the panel would be a way out of the map window's focus trap (map-keys.spec).
  if (typeof root.querySelectorAll === 'function') for (const c of root.querySelectorAll('button, input')) c.tabIndex = -1;
  document.body.appendChild(root);
  return root;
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
  for (const it of LAB_ITEMS) if (it.cls) document.documentElement.classList.toggle(`lab-${it.key}`, !!labPrefs[it.key]);
}

const LAB_NOTES_COPY = [{"day":"2026-11-16","update":"Update - November 16, 2026","sub":"","text":"Set the stone doors in the WvW Seared Borderlands map to be invisible during their off state.","type":"bug","hotfix":true,"page":"https://wiki.guildwars2.com/wiki/Game_updates/2026-11-16","link":"https://wiki.guildwars2.com/wiki/Gate"},{"day":"2026-11-16","update":"Update - November 16, 2026","sub":"","text":"Fixed an issue that prevented mount and gliding usage in the northwestern region of the Seared Borderlands.","type":"bug","hotfix":true,"page":"https://wiki.guildwars2.com/wiki/Game_updates/2026-11-16","link":null},{"day":"2026-11-12","update":"Update - November 12, 2026","sub":"","text":"The Seared Borderlands Garrison Waypoint has been moved to the top of the Lord's Room to make navigating the keep easier.","type":"bug","hotfix":true,"page":"https://wiki.guildwars2.com/wiki/Game_updates/2026-11-12","link":"https://wiki.guildwars2.com/wiki/Seared_Borderlands"},{"day":"2026-11-12","update":"Update - November 12, 2026","sub":"","text":"Break Enchantments: Fixed an issue that caused this skill to have two maximum ammunition instead of one in WvW. Fixed an issue that caused the Boons Removed tooltip to not be displayed properly in PvP. The ammo recharge has been reduced from 20 seconds to 15 seconds in PvE and WvW only.","type":"bug","hotfix":true,"page":"https://wiki.guildwars2.com/wiki/Game_updates/2026-11-12","link":"https://wiki.guildwars2.com/wiki/Break_Enchantments"},{"day":"2026-11-12","update":"Update - November 12, 2026","sub":"","text":"Symbol of Vengeance: Fixed an issue that caused this skill to inflict more bleeding than intended in WvW and PvP.","type":"bug","hotfix":true,"page":"https://wiki.guildwars2.com/wiki/Game_updates/2026-11-12","link":"https://wiki.guildwars2.com/wiki/Symbol_of_Vengeance"},{"day":"2026-11-12","update":"Update - November 12, 2026","sub":"","text":"Potent Haste: Fixed an issue that caused the might duration to be incorrect in WvW and PvP.","type":"bug","hotfix":true,"page":"https://wiki.guildwars2.com/wiki/Game_updates/2026-11-12","link":"https://wiki.guildwars2.com/wiki/Potent_Haste"},{"day":"2026-11-12","update":"Update - November 12, 2026","sub":"","text":"Fixed a bug that prevented players from being able to purchase Heart of Thorns items from the Heroics Notary in WvW.","type":"bug","hotfix":true,"page":"https://wiki.guildwars2.com/wiki/Game_updates/2026-11-12","link":"https://wiki.guildwars2.com/wiki/Heroics_Notary"},{"day":"2026-11-11","update":"Update - November 11, 2026","sub":"","text":"Players can no longer glide into the western keep from the northern keep in the WvW Seared Borderlands map.","type":"bug","hotfix":true,"page":"https://wiki.guildwars2.com/wiki/Game_updates/2026-11-11","link":"https://wiki.guildwars2.com/wiki/Glide"},{"day":"2026-11-11","update":"Update - November 11, 2026","sub":"","text":"Players can no longer stand on top of small gates in the WvW Seared Borderlands map.","type":"bug","hotfix":true,"page":"https://wiki.guildwars2.com/wiki/Game_updates/2026-11-11","link":null},{"day":"2026-11-11","update":"Update - November 11, 2026","sub":"","text":"The northern keep walls in the WvW Seared Borderlands map now have correct collision.","type":"bug","hotfix":true,"page":"https://wiki.guildwars2.com/wiki/Game_updates/2026-11-11","link":null},{"day":"2026-11-10","update":"Update - November 10, 2026","sub":"","text":"New WvW Borderlands map beta event begins.","type":"event","hotfix":false,"page":"https://wiki.guildwars2.com/wiki/Game_updates/2026-11-10","link":null},{"day":"2026-11-10","update":"Update - November 10, 2026","sub":"","text":"The new Seared Borderlands map has replaced the Alpine and Desert Borderlands maps in WvW! The beta for this new map will run until December 8. Please note that the map is currently in a gray-box state; the art is not final and neither is the map itself! Please post your feedback on the new borderl…","type":"event","hotfix":false,"page":"https://wiki.guildwars2.com/wiki/Game_updates/2026-11-10","link":"https://wiki.guildwars2.com/wiki/Seared_Borderlands"},{"day":"2026-11-10","update":"Update - November 10, 2026","sub":"","text":"Player kills: 5 → 6 (defending)","type":"wvw_rule","hotfix":false,"page":"https://wiki.guildwars2.com/wiki/Game_updates/2026-11-10","link":null},{"day":"2026-11-10","update":"Update - November 10, 2026","sub":"","text":"Player down: 1 → 2 (defending)","type":"wvw_rule","hotfix":false,"page":"https://wiki.guildwars2.com/wiki/Game_updates/2026-11-10","link":null},{"day":"2026-11-10","update":"Update - November 10, 2026","sub":"","text":"Player resurrect: 2 → 3 (defending)","type":"wvw_rule","hotfix":false,"page":"https://wiki.guildwars2.com/wiki/Game_updates/2026-11-10","link":null},{"day":"2026-11-10","update":"Update - November 10, 2026","sub":"","text":"Keep captures: 250 → 100 (T0), 300 → 200 (T1), 375 → 400 (T2), 450 → 500 (T3)","type":"wvw_rule","hotfix":false,"page":"https://wiki.guildwars2.com/wiki/Game_updates/2026-11-10","link":null},{"day":"2026-11-10","update":"Update - November 10, 2026","sub":"","text":"Tower captures: 50 → 25 (T0), 75 → 125 (T1), 125 → 200 (T2), 175 → 250 (T3)","type":"wvw_rule","hotfix":false,"page":"https://wiki.guildwars2.com/wiki/Game_updates/2026-11-10","link":null},{"day":"2026-11-10","update":"Update - November 10, 2026","sub":"","text":"Camp captures: 5 → 2 (T0), 8 → 10 (T1), 12 → 15 (T2), 20 → 25 (T3)","type":"wvw_rule","hotfix":false,"page":"https://wiki.guildwars2.com/wiki/Game_updates/2026-11-10","link":null},{"day":"2026-11-10","update":"Update - November 10, 2026","sub":"","text":"Keep upgrades: 150 → 200 (T1), 225 → 400 (T2), 300 → 600 (T3)","type":"wvw_rule","hotfix":false,"page":"https://wiki.guildwars2.com/wiki/Game_updates/2026-11-10","link":null},{"day":"2026-11-10","update":"Update - November 10, 2026","sub":"","text":"Tower upgrades: 50 → 75 (T1), 75 → 150 (T2), 100 → 300 (T3)","type":"wvw_rule","hotfix":false,"page":"https://wiki.guildwars2.com/wiki/Game_updates/2026-11-10","link":null},{"day":"2026-11-10","update":"Update - November 10, 2026","sub":"","text":"Camp upgrades: 15 → 20 (T1), 20 → 35 (T2), 25 → 60 (T3)","type":"wvw_rule","hotfix":false,"page":"https://wiki.guildwars2.com/wiki/Game_updates/2026-11-10","link":null},{"day":"2026-11-10","update":"Update - November 10, 2026","sub":"","text":"Keep ticks (T3): 15 → 10","type":"wvw_rule","hotfix":false,"page":"https://wiki.guildwars2.com/wiki/Game_updates/2026-11-10","link":null},{"day":"2026-11-10","update":"Update - November 10, 2026","sub":"","text":"Tower ticks (T3): 8 → 7","type":"wvw_rule","hotfix":false,"page":"https://wiki.guildwars2.com/wiki/Game_updates/2026-11-10","link":null},{"day":"2026-11-10","update":"Update - November 10, 2026","sub":"","text":"Dolyak delivery: 2 → 1","type":"wvw_rule","hotfix":false,"page":"https://wiki.guildwars2.com/wiki/Game_updates/2026-11-10","link":null},{"day":"2026-11-10","update":"Update - November 10, 2026","sub":"","text":"Dolyak kill: 6 → 2","type":"wvw_rule","hotfix":false,"page":"https://wiki.guildwars2.com/wiki/Game_updates/2026-11-10","link":null},{"day":"2026-11-10","update":"Update - November 10, 2026","sub":"","text":"Lord kill: 12 → 10","type":"wvw_rule","hotfix":false,"page":"https://wiki.guildwars2.com/wiki/Game_updates/2026-11-10","link":null},{"day":"2026-11-10","update":"Update - November 10, 2026","sub":"","text":"Build player siege: 4 → 6 (defending)","type":"wvw_rule","hotfix":false,"page":"https://wiki.guildwars2.com/wiki/Game_updates/2026-11-10","link":null},{"day":"2026-11-10","update":"Update - November 10, 2026","sub":"","text":"Build prebuilt siege Equipment: 4 → 10","type":"wvw_rule","hotfix":false,"page":"https://wiki.guildwars2.com/wiki/Game_updates/2026-11-10","link":null},{"day":"2026-11-10","update":"Update - November 10, 2026","sub":"","text":"Repair wall: 8 → 14","type":"wvw_rule","hotfix":false,"page":"https://wiki.guildwars2.com/wiki/Game_updates/2026-11-10","link":null},{"day":"2026-11-10","update":"Update - November 10, 2026","sub":"","text":"Repair gate: 12 → 20","type":"wvw_rule","hotfix":false,"page":"https://wiki.guildwars2.com/wiki/Game_updates/2026-11-10","link":null},{"day":"2026-11-10","update":"Update - November 10, 2026","sub":"","text":"Match rewards and skirmish rewards that were previously beta tested will now be fully released as well! Skirmish rewards will be enabled on release, while match rewards will turn on with WvW reset on Friday, November 13.","type":"reward","hotfix":false,"page":"https://wiki.guildwars2.com/wiki/Game_updates/2026-11-10","link":"https://wiki.guildwars2.com/wiki/Skirmish_reward"},{"day":"2026-11-10","update":"Update - November 10, 2026","sub":"","text":"As part of ongoing server performance improvements, autoloot in WvW has been reworked. The autoloot upgrade has been removed from the Provisions Master ability line, and loot will now directly enter player inventory whenever possible.","type":"wvw_rule","hotfix":false,"page":"https://wiki.guildwars2.com/wiki/Game_updates/2026-11-10","link":null},{"day":"2026-11-10","update":"Update - November 10, 2026","sub":"","text":"Added an \"Upgrade All\" button to the abilities tab of the WvW dialog that shows when players have enough points to afford every available ability upgrade.","type":"wvw_rule","hotfix":false,"page":"https://wiki.guildwars2.com/wiki/Game_updates/2026-11-10","link":null},{"day":"2026-11-10","update":"Update - November 10, 2026","sub":"","text":"Fixed a bug that caused multiple players to sometimes receive multiple instances of War Score while building siege.","type":"bug","hotfix":false,"page":"https://wiki.guildwars2.com/wiki/Game_updates/2026-11-10","link":null},{"day":"2026-11-10","update":"Update - November 10, 2026","sub":"Engineer","text":"Rocket Fist Prototype: Reduced the burning duration from 5 seconds to 1 second in PvP and WvW.","type":"nerf","hotfix":false,"page":"https://wiki.guildwars2.com/wiki/Game_updates/2026-11-10","link":"https://wiki.guildwars2.com/wiki/Rocket_Fist_Prototype"},{"day":"2026-11-10","update":"Update - November 10, 2026","sub":"Engineer","text":"Rocket Kick: This skill now breaks stun and then launches the user backwards, allowing them to evade attacks. Increased the cooldown from 15 seconds to 20 seconds in PvE and from 15 seconds to 25 seconds in WvW and PvP.","type":null,"hotfix":false,"page":"https://wiki.guildwars2.com/wiki/Game_updates/2026-11-10","link":"https://wiki.guildwars2.com/wiki/Rocket_Kick"},{"day":"2026-11-10","update":"Update - November 10, 2026","sub":"Engineer","text":"Elixir S: Reduced the cooldown from 60 seconds to 50 seconds in WvW and PvP.","type":"buff","hotfix":false,"page":"https://wiki.guildwars2.com/wiki/Game_updates/2026-11-10","link":"https://wiki.guildwars2.com/wiki/Elixir_S"},{"day":"2026-11-10","update":"Update - November 10, 2026","sub":"Engineer","text":"Toss Elixir S: Reduced the cooldown from 45 seconds to 30 seconds in PvE and from 45 seconds to 40 seconds in WvW and PvP.","type":"buff","hotfix":false,"page":"https://wiki.guildwars2.com/wiki/Game_updates/2026-11-10","link":"https://wiki.guildwars2.com/wiki/Toss_Elixir_S"},{"day":"2026-11-10","update":"Update - November 10, 2026","sub":"Engineer","text":"Modified Ammunition: This trait now scales up to 5 conditions only. Increased the damage per condition from 1% to 2% in PvE only and WvW.","type":null,"hotfix":false,"page":"https://wiki.guildwars2.com/wiki/Game_updates/2026-11-10","link":"https://wiki.guildwars2.com/wiki/Modified_Ammunition"},{"day":"2026-11-10","update":"Update - November 10, 2026","sub":"Scrapper","text":"Ex Machina: This trait no longer increases the cooldown of Function Gyro in PvP and WvW. Increased the base barrier from 1,034 to 1,500 in PvP and WvW.","type":null,"hotfix":false,"page":"https://wiki.guildwars2.com/wiki/Game_updates/2026-11-10","link":"https://wiki.guildwars2.com/wiki/Ex_Machina"},{"day":"2026-11-10","update":"Update - November 10, 2026","sub":"Guardian","text":"Smite Condition: This skill now has a casting time. Increased the damage coefficient when removing a condition from 1.9 to 2.75 in PvE and from 0.3 to 1.5 in WvW and PvP.","type":null,"hotfix":false,"page":"https://wiki.guildwars2.com/wiki/Game_updates/2026-11-10","link":"https://wiki.guildwars2.com/wiki/Smite_Condition"},{"day":"2026-11-10","update":"Update - November 10, 2026","sub":"Guardian","text":"Inspired Virtue: This trait now scales up to 5 boons only. Increased the damage per boon from 0.5% to 1.5% in PvE and from 1% to 1.5% in WvW and PvP.","type":null,"hotfix":false,"page":"https://wiki.guildwars2.com/wiki/Game_updates/2026-11-10","link":"https://wiki.guildwars2.com/wiki/Inspired_Virtue"},{"day":"2026-11-10","update":"Update - November 10, 2026","sub":"Guardian","text":"Unscathed Contender: This trait has been reworked. Deal 10% increased damage while above the health threshold or while you have aegis. Lowered the health threshold from 90% to 75%. The damage increase is 12% in PvE and 10% in PvP and WvW.","type":null,"hotfix":false,"page":"https://wiki.guildwars2.com/wiki/Game_updates/2026-11-10","link":"https://wiki.guildwars2.com/wiki/Unscathed_Contender"},{"day":"2026-11-10","update":"Update - November 10, 2026","sub":"Mesmer","text":"Shaper of Chaos: This trait no longer detonates chaos aura when gaining chaos aura and instead detonates chaos aura when shatter skill 1 is used. Increased the confusion from 4 stacks for 5 seconds to 6 stacks for 6 seconds in PvE and from 3 stacks to 4 stacks in WvW and PvP.","type":null,"hotfix":false,"page":"https://wiki.guildwars2.com/wiki/Game_updates/2026-11-10","link":"https://wiki.guildwars2.com/wiki/Shaper_of_Chaos"},{"day":"2026-11-10","update":"Update - November 10, 2026","sub":"Mesmer","text":"Signet of Inspiration: Increased the cooldown from 20 seconds to 30 seconds in WvW only","type":"nerf","hotfix":false,"page":"https://wiki.guildwars2.com/wiki/Game_updates/2026-11-10","link":"https://wiki.guildwars2.com/wiki/Signet_of_Inspiration"},{"day":"2026-11-10","update":"Update - November 10, 2026","sub":"Virtuoso","text":"Bladesong Harmony: Fixed an issue that caused this skill to deal more damage than intended with the trait Shatter Storm. Reduced the power coefficient from 0.45 to 0.4 in PvP and WvW.","type":null,"hotfix":false,"page":"https://wiki.guildwars2.com/wiki/Game_updates/2026-11-10","link":"https://wiki.guildwars2.com/wiki/Bladesong_Harmony"},{"day":"2026-11-10","update":"Update - November 10, 2026","sub":"Troubadour","text":"Tale of the August Queen: Increased the cooldown from 75 seconds to 90 seconds in WvW only.","type":"nerf","hotfix":false,"page":"https://wiki.guildwars2.com/wiki/Game_updates/2026-11-10","link":"https://wiki.guildwars2.com/wiki/Tale_of_the_August_Queen"},{"day":"2026-11-10","update":"Update - November 10, 2026","sub":"Troubadour","text":"Harmonious Harp: Increased the cooldown from 35 seconds to 45 seconds in WvW only.","type":"nerf","hotfix":false,"page":"https://wiki.guildwars2.com/wiki/Game_updates/2026-11-10","link":"https://wiki.guildwars2.com/wiki/Harmonious_Harp"},{"day":"2026-11-10","update":"Update - November 10, 2026","sub":"Troubadour","text":"Love Song: Reduced the distortion increase from 1 second to 0.5 seconds and increased the damage reduction from 7% to 10% in WvW only.","type":"mixed","hotfix":false,"page":"https://wiki.guildwars2.com/wiki/Game_updates/2026-11-10","link":"https://wiki.guildwars2.com/wiki/Love_Song"},{"day":"2026-11-10","update":"Update - November 10, 2026","sub":"Necromancer","text":"Target the Weak: This trait now scales up to 5 conditions only. Increased the critical-strike chance per condition from 2% to 4% in PvE and from 2% to 3% in WvW and PvP.","type":null,"hotfix":false,"page":"https://wiki.guildwars2.com/wiki/Game_updates/2026-11-10","link":"https://wiki.guildwars2.com/wiki/Target_the_Weak"},{"day":"2026-11-10","update":"Update - November 10, 2026","sub":"Reaper","text":"Augury of Death: Increased the life siphon base damage from 172 to 750 and life siphon base healing from 156 to 750 in PvE and from 172 to 450 and life siphon base healing from 156 to 450 in PvP and WvW. Life-siphon healing is reduced for each target beyond the first. Life-siphon healing is no long…","type":null,"hotfix":false,"page":"https://wiki.guildwars2.com/wiki/Game_updates/2026-11-10","link":"https://wiki.guildwars2.com/wiki/Augury_of_Death"},{"day":"2026-11-10","update":"Update - November 10, 2026","sub":"Ranger","text":"Unleashed Savage Shockwave: This skill's bonus damage now scales up to only 5 conditions, and striking a disabled or defiant target now grants the maximum damage increase instead of granting a separate damage increase. Increased the damage per condition from 2% to 4%. Increased the power coefficien…","type":null,"hotfix":false,"page":"https://wiki.guildwars2.com/wiki/Game_updates/2026-11-10","link":"https://wiki.guildwars2.com/wiki/Unleashed_Savage_Shock_Wave"},{"day":"2026-11-10","update":"Update - November 10, 2026","sub":"Ranger","text":"Bountiful Hunter: This trait now scales up to 5 boons only. Increased the damage per boon from 1% to 2% in PvE and from 1% to 1.5% in PvP and WvW.","type":null,"hotfix":false,"page":"https://wiki.guildwars2.com/wiki/Game_updates/2026-11-10","link":"https://wiki.guildwars2.com/wiki/Bountiful_Hunter"},{"day":"2026-11-10","update":"Update - November 10, 2026","sub":"Ranger","text":"Crossfire: This skill no longer inflicts increased bleeding duration when flanking a target. Increased the bleeding duration from 2 seconds to 5 seconds in PvE and from 2 seconds to 3 seconds in WvW and PvP.","type":null,"hotfix":false,"page":"https://wiki.guildwars2.com/wiki/Game_updates/2026-11-10","link":"https://wiki.guildwars2.com/wiki/Crossfire"},{"day":"2026-11-10","update":"Update - November 10, 2026","sub":"Ranger","text":"Quick Shot: Reduced the cooldown from 8 seconds to 6 seconds in PvE and from 12 seconds to 10 seconds in WvW and PvP.","type":"buff","hotfix":false,"page":"https://wiki.guildwars2.com/wiki/Game_updates/2026-11-10","link":"https://wiki.guildwars2.com/wiki/Quick_Shot"},{"day":"2026-11-10","update":"Update - November 10, 2026","sub":"Herald","text":"Reinforced Potency: This trait now scales up to 5 boons only. Increased the damage bonus from 1% to 2% in PvE and WvW and from 1.5% to 2% in PvP.","type":null,"hotfix":false,"page":"https://wiki.guildwars2.com/wiki/Game_updates/2026-11-10","link":"https://wiki.guildwars2.com/wiki/Reinforced_Potency"},{"day":"2026-11-10","update":"Update - November 10, 2026","sub":"Vindicator","text":"Heated Rivalry: This is a new grandmaster trait. While in Legendary Alliance stance, when you use a number of Luxon skills, Alliance Tactics is recharged, and your next-used Kurzick skill will have its energy cost refunded. When you use a number of Kurzick skills, Alliance Tactics is recharged, and…","type":null,"hotfix":false,"page":"https://wiki.guildwars2.com/wiki/Game_updates/2026-11-10","link":"https://wiki.guildwars2.com/wiki/Heated_Rivalry"},{"day":"2026-11-10","update":"Update - November 10, 2026","sub":"Warrior","text":"Arcing Arrow: This skill will now also inflict burning in PvP and WvW.","type":null,"hotfix":false,"page":"https://wiki.guildwars2.com/wiki/Game_updates/2026-11-10","link":"https://wiki.guildwars2.com/wiki/Arcing_Arrow"},{"day":"2026-11-10","update":"Update - November 10, 2026","sub":"Warrior","text":"Empowered: This trait now scales up to 5 boons only. Increased the damage increase per boon from 1% to 2% in PvE and from 1% to 1.5% in PvP and WvW.","type":null,"hotfix":false,"page":"https://wiki.guildwars2.com/wiki/Game_updates/2026-11-10","link":"https://wiki.guildwars2.com/wiki/Empowered"},{"day":"2026-11-10","update":"Update - November 10, 2026","sub":"Spellbreaker","text":"Resolute Counter: Increased the base healing from 820 to 1,250 1,300 in WvW and PvP.","type":"buff","hotfix":false,"page":"https://wiki.guildwars2.com/wiki/Game_updates/2026-11-10","link":"https://wiki.guildwars2.com/wiki/Resolute_Counter"},{"day":"2026-09-29","update":"Update - September 29, 2026","sub":"","text":"Marked will no longer apply the revealed effect to players who are in stealth for longer than 2 seconds. It will still display the position of affected players on the compass.","type":"wvw_rule","hotfix":false,"page":"https://wiki.guildwars2.com/wiki/Game_updates/2026-09-29","link":"https://wiki.guildwars2.com/wiki/Marked"},{"day":"2026-09-29","update":"Update - September 29, 2026","sub":"","text":"Enemies near keeps that have recently been captured will now be revealed in addition to being marked while Righteous Indignation is active.","type":"wvw_rule","hotfix":false,"page":"https://wiki.guildwars2.com/wiki/Game_updates/2026-09-29","link":"https://wiki.guildwars2.com/wiki/Keep"},{"day":"2026-09-29","update":"Update - September 29, 2026","sub":"Elementalist","text":"Healing Rain: Increased the healing power scaling from 0.1 to 0.3 in WvW only.","type":"buff","hotfix":false,"page":"https://wiki.guildwars2.com/wiki/Game_updates/2026-09-29","link":"https://wiki.guildwars2.com/wiki/Healing_Rain"},{"day":"2026-09-29","update":"Update - September 29, 2026","sub":"Elementalist","text":"Healing Ripple: Increased the healing power scaling from 0.5 to 0.75 in WvW only.","type":"buff","hotfix":false,"page":"https://wiki.guildwars2.com/wiki/Game_updates/2026-09-29","link":"https://wiki.guildwars2.com/wiki/Healing_Ripple"},{"day":"2026-09-29","update":"Update - September 29, 2026","sub":"Tempest","text":"Overload Water: Increased the pulse healing power scaling from 0.1 to 0.3 in WvW only.","type":"buff","hotfix":false,"page":"https://wiki.guildwars2.com/wiki/Game_updates/2026-09-29","link":"https://wiki.guildwars2.com/wiki/Overload_Water"},{"day":"2026-09-29","update":"Update - September 29, 2026","sub":"Tempest","text":"Latent Stamina: Increased the endurance amount from 10 to 15 in WvW only.","type":"buff","hotfix":false,"page":"https://wiki.guildwars2.com/wiki/Game_updates/2026-09-29","link":"https://wiki.guildwars2.com/wiki/Latent_Stamina"},{"day":"2026-09-29","update":"Update - September 29, 2026","sub":"Evoker","text":"Specialized Elements: Increased the empowered recharge from 20% to 33% in WvW only.","type":null,"hotfix":false,"page":"https://wiki.guildwars2.com/wiki/Game_updates/2026-09-29","link":"https://wiki.guildwars2.com/wiki/Specialized_Elements"},{"day":"2026-09-29","update":"Update - September 29, 2026","sub":"Engineer","text":"Essence of Animated Sand: Increased the barrier healing power scaling from 0.5 to 0.65 in WvW only.","type":"buff","hotfix":false,"page":"https://wiki.guildwars2.com/wiki/Game_updates/2026-09-29","link":"https://wiki.guildwars2.com/wiki/Essence_of_Animated_Sand"},{"day":"2026-09-29","update":"Update - September 29, 2026","sub":"Scrapper","text":"Bulwark Gyro: Increased the pulse barrier healing power scaling from 0.1 to 0.25 in WvW only.","type":"buff","hotfix":false,"page":"https://wiki.guildwars2.com/wiki/Game_updates/2026-09-29","link":"https://wiki.guildwars2.com/wiki/Bulwark_Gyro"},{"day":"2026-09-29","update":"Update - September 29, 2026","sub":"Druid","text":"Natural Mender: Reduced the outgoing healing effectiveness increase from 15% to 10% in WvW only.","type":"nerf","hotfix":false,"page":"https://wiki.guildwars2.com/wiki/Game_updates/2026-09-29","link":"https://wiki.guildwars2.com/wiki/Natural_Mender"},{"day":"2026-09-29","update":"Update - September 29, 2026","sub":"Druid","text":"Seed of Life: Reduced the number of conditions removed from 2 to 1 in WvW only.","type":"nerf","hotfix":false,"page":"https://wiki.guildwars2.com/wiki/Game_updates/2026-09-29","link":"https://wiki.guildwars2.com/wiki/Seed_of_Life"},{"day":"2026-09-29","update":"Update - September 29, 2026","sub":"Druid","text":"Cultivated Synergy: Reduced the number of conditions removed by Lesser Seed of Life from 2 to 1 in WvW only.","type":"nerf","hotfix":false,"page":"https://wiki.guildwars2.com/wiki/Game_updates/2026-09-29","link":"https://wiki.guildwars2.com/wiki/Cultivated_Synergy"},{"day":"2026-09-29","update":"Update - September 29, 2026","sub":"Druid","text":"Grace of the Land: Reduced the number of might stacks from 2 to 1 in WvW only.","type":"nerf","hotfix":false,"page":"https://wiki.guildwars2.com/wiki/Game_updates/2026-09-29","link":"https://wiki.guildwars2.com/wiki/Grace_of_the_Land"},{"day":"2026-09-29","update":"Update - September 29, 2026","sub":"Vindicator","text":"Tree Song: Reduced the energy cost from 25 to 15 in WvW only.","type":"buff","hotfix":false,"page":"https://wiki.guildwars2.com/wiki/Game_updates/2026-09-29","link":"https://wiki.guildwars2.com/wiki/Tree_Song"},{"day":"2026-09-29","update":"Update - September 29, 2026","sub":"Vindicator","text":"Drop Urn of Saint Viktor: Increased the healing power scaling from 0.22 to 0.5 in WvW only.","type":"buff","hotfix":false,"page":"https://wiki.guildwars2.com/wiki/Game_updates/2026-09-29","link":"https://wiki.guildwars2.com/wiki/Drop_Urn_of_Saint_Viktor"},{"day":"2026-09-29","update":"Update - September 29, 2026","sub":"Vindicator","text":"Saint's Shield: Increased the healing power scaling from 0.2 to 0.3 in WvW only.","type":"buff","hotfix":false,"page":"https://wiki.guildwars2.com/wiki/Game_updates/2026-09-29","link":"https://wiki.guildwars2.com/wiki/Saint's_Shield"},{"day":"2026-09-29","update":"Update - September 29, 2026","sub":"Vindicator","text":"Reaver's Curse: Increased the healing and barrier increase from 100% to 200% in WvW only.","type":"buff","hotfix":false,"page":"https://wiki.guildwars2.com/wiki/Game_updates/2026-09-29","link":"https://wiki.guildwars2.com/wiki/Reaver's_Curse"},{"day":"2026-09-29","update":"Update - September 29, 2026","sub":"Paragon","text":"Adrenal Health: Paragon chants now only grant one stack of Adrenal Health in PvP and WvW.","type":null,"hotfix":false,"page":"https://wiki.guildwars2.com/wiki/Game_updates/2026-09-29","link":"https://wiki.guildwars2.com/wiki/Adrenal_Health"},{"day":"2026-09-29","update":"Update - September 29, 2026","sub":"Paragon","text":"Cleansing Ire: Paragon chants now only cleanse one condition in PvP and WvW.","type":null,"hotfix":false,"page":"https://wiki.guildwars2.com/wiki/Game_updates/2026-09-29","link":"https://wiki.guildwars2.com/wiki/Cleansing_Ire"}];

// The unit tests' fake DOM has no MutationObserver: there the lab stays off and every hook returns at once.
if (typeof MutationObserver === 'function' && typeof document.querySelector === 'function') {
  labOn = true;
  labPanel = labBuildPanel();
  labPaintPanel();
  labRepaint();
}
