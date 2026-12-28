// LAB (never merged). My favorite guild: its emblem behind its team's card, with something more; and the way to choose it.
// Loaded just before js/boot.js (check-structure wants boot.js last). Everything shown goes through textContent.

const LAB_KEY = 'wvw-lab-v1';
const LAB_VERSION = 5;          // bump when the defaults change: older saved choices are dropped
const LAB_ITEMS = [
  { type: 'radio', key: 'look', label: 'My favorite guild\u2019s card', value: 'comet', picked: () => labShow(),
    options: { comet: '1 \u00b7 Comets round the frame', shine: '2 \u00b7 Shine across the card', gold: '3 \u00b7 Gold frame', amber: '4 \u00b7 Gold comets' } },
  { type: 'radio', key: 'bare', label: 'Guild without an emblem', value: 'shield', picked: () => labExample('bare'),
    options: { shield: 'A \u00b7 Shield with its tag', banner: 'B \u00b7 Banner with its tag' } },
  { type: 'radio', key: 'choose', label: 'How to choose', value: '1', picked: () => labShowChoice(),
    options: { 1: '1 \u00b7 Heart', 2: '2 \u00b7 Emblem and switch' } },
  { type: 'section', label: 'Try it' },
  { type: 'button', label: 'Guild with an emblem', run: () => labExample('emblem') },
  { type: 'button', label: 'Guild without an emblem', run: () => labExample('bare') },
  { type: 'button', label: 'Simulate the relink', run: () => labSimulate() },
  { type: 'button', label: 'Reset', run: () => labReset() },
];
// The guild already chosen on a first visit.
const LAB_FIRST = { guild: 'Lion Knight', id: '0FC70DDF-8B5E-454A-B79E-728342A61782', team: '', region: 'NA' };
const LAB_BARE = { guild: 'Please Dont Swap', id: 'E343C1EF-4B98-F111-BB16-02A062328AE3', team: '', region: '' };

// Called after any change of the panel's controls.
function labRepaint() {
  document.documentElement.dataset.labLook = labPrefs.look;
  labPaintMarks(document);
  labPaintPicks();
}

const labEl = (tag, cls, text) => {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text !== undefined) e.textContent = text;
  return e;
};

function labReadPrefs() {
  const p = { open: false };
  for (const it of LAB_ITEMS) if ('key' in it) p[it.key] = it.value;
  try {
    const v = JSON.parse(localStorage.getItem(LAB_KEY) || 'null');
    if (!v || v.v !== LAB_VERSION) return p;
    if (typeof v.open === 'boolean') p.open = v.open;
    for (const it of LAB_ITEMS) {
      if (it.type === 'radio' && Object.prototype.hasOwnProperty.call(it.options, v[it.key])) p[it.key] = v[it.key];
    }
  } catch { /* storage off or corrupt: the defaults */ }
  return p;
}
// { guild, id, team, region }: null once taken off. The team is only where the guild was last seen (labFollow).
function labReadMark() {
  try {
    const v = JSON.parse(localStorage.getItem(LAB_KEY) || 'null');
    if (!v || v.v !== LAB_VERSION || !('mark' in v)) return { ...LAB_FIRST };
    const m = v.mark;
    if (!m || typeof m.guild !== 'string') return null;
    return { guild: m.guild, id: String(m.id || ''), team: String(m.team || ''), region: String(m.region || '') };
  } catch { return { ...LAB_FIRST }; }
}
let labMark = labReadMark();
let labSim = null;              // { mark, timers }: while a simulation runs its mark stands in for labMark
const labShown = () => (labSim ? labSim.mark : labMark);
const labPrefs = labReadPrefs();
function labSave() {
  try { localStorage.setItem(LAB_KEY, JSON.stringify({ v: LAB_VERSION, ...labPrefs, mark: labMark })); } catch { /* fine */ }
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
    if (it.type === 'radio') {
      const fs = labEl('fieldset', 'lab-radios lab-radios-block');
      fs.appendChild(labEl('legend', null, it.label));
      for (const [k, text] of Object.entries(it.options)) {
        const rl = labEl('label');
        const r = labEl('input');
        r.type = 'radio';
        r.name = `lab-${it.key}`;
        r.value = k;
        // click, not change: the choice already made shows its place again.
        r.addEventListener('click', () => { labPrefs[it.key] = k; labStopSim(); labChanged(); it.picked(); });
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
  for (const r of body.querySelectorAll('input[type=radio]')) r.checked = labPrefs[r.name.slice(4)] === r.value;
}

// ---- the mark on my card -----------------------------------------------------------------------

const labHeart = () => icon('lab-heart', '0 0 24 24', ['M12 20.6 10.6 19.3C5.4 14.7 2 11.6 2 7.9 2 4.9 4.4 2.6 7.4 2.6c1.7 0 3.5.9 4.6 2.2 1.1-1.3 2.9-2.2 4.6-2.2 3 0 5.4 2.3 5.4 5.3 0 3.7-3.4 6.8-8.6 11.4Z']);
const labSameGuild = (a, b) => !!a && !!b && a.toLowerCase() === b.toLowerCase();

// Only my card is touched, and it goes back to the page's own when it stops being mine.
function labPaintMarks(root) {
  if (typeof root.querySelectorAll !== 'function') return;
  const mark = labShown();
  for (const side of root.querySelectorAll('.standing-side')) {
    const mine = !!mark && !!mark.team && side.querySelector('.standing-side-name').textContent === mark.team;
    const key = mine ? `${labPrefs.look} ${labPrefs.bare} ${mark.id} ${mark.guild}` : '';
    if ((side.dataset.labMine || '') !== key) {
      labUndress(side);
      if (mine) labDress(side, mark, key);
    }
  }
}

function labUndress(side) {
  delete side.dataset.labMine;
  side.classList.remove('lab-mine', 'lab-comet', 'lab-shine', 'lab-gold', 'lab-amber', 'lab-signed');
  for (const e of side.querySelectorAll('.lab-part')) e.remove();
}

function labDress(side, mark, key) {
  const still = () => side.dataset.labMine === key;
  side.dataset.labMine = key;
  side.classList.add('lab-mine', `lab-${labPrefs.look}`);
  if (labPrefs.look === 'amber') side.classList.add('lab-comet');
  // In the dot: a child of the card itself would take a row of its grid.
  side.querySelector('.dot').appendChild(labEl('span', 'lab-part sr-only', `My favorite guild, ${mark.guild}, is on this team`));
  const crest = labEl('span', 'lab-part lab-crest');
  side.prepend(labGround(), crest);
  if (labPrefs.look === 'comet' || labPrefs.look === 'amber') {
    // The blur sits outside the ring's mask, which would cut its edge straight.
    const halo = labEl('span', 'lab-part lab-comet-halo');
    halo.appendChild(labComet('lab-comet-wide', side));
    side.append(halo, labComet('lab-comet-line', side));
  }
  if (labPrefs.look === 'shine') crest.appendChild(labEl('span', 'lab-sweep'));
  if (labPrefs.look === 'gold') {
    const metal = labEl('span', 'lab-part lab-metal');
    metal.appendChild(labEl('i'));
    side.append(metal, labEl('span', 'lab-part lab-metal-in'));
  }
  labSign(side, labHeart());
  labPicture(mark.id).then((pic) => { if (still()) crest.appendChild(pic); }, () => {});
}

// Two lights on opposite sides of a ring. The turn is a circle's: squashed to the card's own proportions, it takes the
// long sides and the short ones in the same time.
function labComet(cls, side) {
  const ring = labEl('span', `lab-part ${cls}`);
  const squash = labEl('span', 'lab-squash');
  squash.appendChild(labEl('i'));
  ring.appendChild(squash);
  const fit = () => squash.style.setProperty('--squash', String(side.offsetHeight / Math.max(1, side.offsetWidth)));
  fit();
  if (typeof ResizeObserver === 'function') new ResizeObserver(fit).observe(ring);
  return ring;
}

// A guild without an emblem: its tag on a shield or on a hanging banner, drawn here.
const LAB_ARMS = {
  shield: ['M50 4C64 12 78 15 93 15V52C93 78 76 96 50 107 24 96 7 78 7 52V15C22 15 36 12 50 4Z', 'M50 14C62 20 73 23 84 24V52C84 72 71 87 50 97 29 87 16 72 16 52V24C27 23 38 20 50 14Z', 64],
  banner: ['M8 5H92V106L50 84 8 106Z', 'M17 14H83V91L50 74 17 91Z', 53],
};
function labArms(tag) {
  const [outer, inner, y] = LAB_ARMS[labPrefs.bare];
  const svg = svgEl('svg', { class: 'lab-emblem lab-arms', viewBox: '0 0 100 111', 'aria-hidden': 'true' });
  svg.append(svgEl('path', { d: outer, class: 'lab-arms-field' }), svgEl('path', { d: inner, class: 'lab-arms-line' }));
  const size = [44, 44, 40, 32, 25][Math.min(tag.length, 4)];
  const t = svgEl('text', { x: 50, y, 'text-anchor': 'middle', 'font-size': size, class: 'lab-arms-tag' });
  t.textContent = tag;
  svg.appendChild(t);
  return svg;
}

// The guild's emblem in tones of white; for a guild without one, its tag on a shield or a banner.
async function labPicture(id) {
  try { return await labEmblem(id, true); } catch { /* no emblem */ }
  return labArms((await getGuildInfo(id)).tag);
}

// The lit card's own ground: the card clips itself to its shape, which would cut the light around it, so this layer
// carries the shape and its parent the light.
function labGround() {
  const glow = labEl('span', 'lab-part lab-glow');
  glow.appendChild(labEl('span', 'lab-ground'));
  return glow;
}

// The sign takes the colour dot's place, by the name.
function labSign(side, sign) {
  if (side.classList.contains('lab-signed')) return;
  side.classList.add('lab-signed');
  sign.classList.add('lab-part', 'lab-sign');
  side.querySelector('.dot').appendChild(sign);
}

// The guild's emblem; `mono` draws it in tones of white, so a black emblem and a white one weigh the same.
// Rejects when the guild has none.
async function labEmblem(id, mono) {
  if (!id) throw new Error('no guild id');
  await loadMapsScript();
  const { info, layers } = await guildEmblem(id);
  if (!layers.length) throw new Error('no emblem');
  const grounds = info.emblem.background && info.emblem.background.id ? 1 : 0;
  const tones = ['ffffff', '9a9a9a', 'd0d0d0'];
  const svg = svgEl('svg', { class: 'lab-emblem', viewBox: '0 0 1 1', 'aria-hidden': 'true' });
  const defs = svgEl('defs', {});
  svg.appendChild(defs);
  const filterFor = emblemFilterFactory(defs, `lab-emblem-${++plotSerial}`);
  const box = { x: 0, y: 0, w: 1, h: 1 };
  if (!mono) { paintEmblem(svg, layers, box, filterFor); return svg; }
  const ground = svgEl('g', { class: 'lab-emblem-ground' });
  const device = svgEl('g', { class: 'lab-emblem-device' });
  svg.append(ground, device);
  paintEmblem(ground, layers.slice(0, grounds).map((l) => ({ ...l, hex: 'ffffff' })), box, filterFor);
  paintEmblem(device, layers.slice(grounds).map((l, i) => ({ ...l, hex: tones[i % 3] })), box, filterFor);
  return svg;
}

// The search's sheen, without its ring, once: when my card is first in sight after the choice.
let labSeen = null;
function labSheen() {
  if (labSeen) { labSeen.disconnect(); labSeen = null; }
  const card = labShown() && cardOfTeam(labShown().team);
  if (!card || typeof IntersectionObserver !== 'function') return;
  labSeen = new IntersectionObserver((list) => {
    if (!list.some((e) => e.isIntersecting)) return;
    labSeen.disconnect();
    labSeen = null;
    const layer = labEl('span', 'found-mark is-fresh lab-once');
    layer.setAttribute('aria-hidden', 'true');
    card.appendChild(layer);
    setTimeout(() => layer.remove(), 1300);
  }, { threshold: 0.6 });
  labSeen.observe(card);
}

// ---- choosing the guild ------------------------------------------------------------------------

function labSetMark(mark) {
  labStopSim();
  labMark = mark;
  labSave();
  labRepaint();
  if (mark) labSheen();
}

// The guild's team as the game has it now: the mark goes with the guild, whatever team it is on.
async function labFollow() {
  const asked = labMark;
  if (!asked) return;
  const held = {};
  const o = await lookUp(asked.guild, held).catch(() => ({}));
  if (labMark !== asked || !o.ok) return;
  labMark = { guild: o.guild, id: held.id, team: o.team, region: o.region };
  labSave();
  labRepaint();
}

// A guild chosen by name: marked at once, its team filled in when the game answers.
function labToggleGuild(guild, o) {
  if (labMark && labSameGuild(labMark.guild, guild)) { labSetMark(null); return; }
  labSetMark({ guild, id: '', team: o ? o.team : '', region: o ? o.region : '' });
  labFollow().then(() => { if (labMark && labSameGuild(labMark.guild, guild)) labSheen(); });
}

// The line at the foot of the search's answer, and the same emblem behind the answer once its guild is the favorite.
function labAnswerMark(card, o) {
  if (typeof card.closest !== 'function') return;   // the unit tests' DOM
  const row = labEl('button', 'lab-pick');
  row.type = 'button';
  row.addEventListener('click', () => labToggleGuild(o.guild, o));
  row.dataset.guild = o.guild;
  const pic = labEl('span', 'lab-pick-pic');
  row.append(labHeart(), pic, labEl('span', 'lab-pick-text'), labEl('span', 'lab-switch'));
  card.appendChild(row);
  const zone = labEl('span', 'lab-answer-crest');
  card.prepend(zone);
  const held = {};
  lookUp(o.guild, held).then(() => labPicture(held.id)).then((back) => zone.appendChild(back), () => {});
  lookUp(o.guild, held).then(() => labEmblem(held.id, false)).then((svg) => pic.appendChild(svg), async () => {
    pic.appendChild(labArms((await getGuildInfo(held.id)).tag));
  });
  labPaintPicks(card);
  if (labMark && labSameGuild(labMark.guild, o.guild) && labMark.team !== o.team) {
    labMark = { ...labMark, team: o.team, region: o.region };
    labSave();
    labPaintMarks(document);
  }
}
function labPaintPicks(root = document) {
  if (typeof root.querySelectorAll !== 'function') return;
  for (const row of root.querySelectorAll('.lab-pick')) {
    const on = !!labMark && labSameGuild(labMark.guild, row.dataset.guild);
    row.classList.toggle('is-on', on);
    row.classList.toggle('is-switch', labPrefs.choose === '2');
    row.setAttribute('aria-pressed', String(on));
    row.querySelector('.lab-pick-text').textContent = on || labPrefs.choose === '2' ? 'My favorite guild' : 'Set as my favorite guild';
    row.closest('.search-card').classList.toggle('lab-favorite', on);
  }
}

// The way to choose, picked in the panel, opened where it is.
function labShowChoice() {
  closePopover();
  scrollTo({ top: 0, behavior: 'smooth' });
  closeRecentGuilds();
  guildInput.value = (labMark || LAB_FIRST).guild;
  run();
}

// An example guild as the favorite, its card brought in sight.
function labExample(kind) {
  closePopover();
  labSetMark({ ...(kind === 'bare' ? LAB_BARE : LAB_FIRST) });
  labFollow().then(labShow);
}

function labShow() {
  const card = labShown() && cardOfTeam(labShown().team);
  if (!card || document.querySelector('.info-popover')) return;
  const tier = card.closest('.standing-match');
  const r = tier.getBoundingClientRect();
  const floor = innerWidth < 700 && labPrefs.open ? labPanel.getBoundingClientRect().top : innerHeight;
  // The notice stays over the top of the page while it shows.
  const roof = document.getElementById('teamsNotice')?.offsetHeight || 0;
  if (r.top >= roof && r.bottom <= floor) return;
  scrollTo({ top: scrollY + r.top - roof - 12, behavior: 'smooth' });
}

// ---- the relink, simulated ---------------------------------------------------------------------

let labSay = null;
function labCaption(text) {
  if (!labSay) {
    labSay = labEl('p', 'lab-caption');
    labSay.setAttribute('role', 'status');
    document.body.appendChild(labSay);
  }
  labSay.textContent = text;
  labSay.classList.toggle('is-on', !!text);
}

function labSetSim(mark) {
  labSim.mark = mark;
  labPaintMarks(document);
}

function labStopSim() {
  if (!labSim) return;
  labSim.timers.forEach(clearTimeout);
  labSim = null;
  labCaption('');
  labPaintMarks(document);
}

const labTierOf = (card) => card.closest('.standing-match').dataset.matchId;
function labBring(card) {
  card.closest('.standing-match').scrollIntoView({ behavior: 'smooth', block: 'center' });
}

function labSimulate() {
  labStopSim();
  closePopover();
  const mine = labMark || LAB_FIRST;
  const cards = [...document.querySelectorAll('.standing-side')];
  const card = cardOfTeam(mine.team) || cards[1];
  if (!card) { labStatus('The standings are not in yet.'); return; }
  const team = card.querySelector('.standing-side-name').textContent;
  const [region, tier] = labTierOf(card).split('-');
  const others = cards.filter((c) => labTierOf(c).startsWith(`${region}-`) && labTierOf(c) !== labTierOf(card));
  // The nearest other tier: the eye follows the scroll.
  others.sort((a, b) => Math.abs(labTierOf(a).split('-')[1] - tier) - Math.abs(labTierOf(b).split('-')[1] - tier));
  const next = others[1] || others[0];
  if (!next) { labStatus('No other tier to move to.'); return; }
  const nextTeam = next.querySelector('.standing-side-name').textContent;
  const nextTier = labTierOf(next).split('-')[1];

  labPrefs.open = false;
  labSave();
  labPaintPanel();
  const at = (ms, run) => labSim.timers.push(setTimeout(run, ms));
  labSim = { timers: [], mark: null };
  labSetSim({ ...mine, team });
  labBring(cardOfTeam(team));
  labCaption(`Simulated \u00b7 ${mine.guild} is on ${team}`);
  at(2200, () => {
    labSetSim(null);
    labCaption('Relink \u00b7 the new teams are not out yet');
  });
  at(5000, () => {
    labSetSim({ ...mine, team: nextTeam });
    const now = cardOfTeam(nextTeam);
    if (now) labBring(now);
    labSheen();
    labCaption(`Teams are out \u00b7 ${mine.guild} is on ${nextTeam}, Tier ${nextTier}`);
  });
  at(11000, () => {
    labStopSim();
    labCaption('Simulation over \u00b7 back to the real team');
    setTimeout(() => { if (!labSim) labCaption(''); }, 2500);
  });
}

function labReset() {
  labStopSim();
  for (const it of LAB_ITEMS) if ('key' in it) labPrefs[it.key] = it.value;
  labMark = { ...LAB_FIRST };
  labChanged();
  labFollow().then(labShow);
  labStatus('Back to the start.');
}

labPanel = labBuildPanel();
labPaintPanel();
labRepaint();
labFollow();
