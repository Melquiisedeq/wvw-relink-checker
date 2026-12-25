// The guild list's popover (js/guilds-popover.js): what it says for each answer of the community sheet, how its wide
// view splits into columns, what the picture of it holds, and how copying that picture ends by what the browser offers.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fresh, stubDom, stubEl } from './harness.mjs';

const tick = () => new Promise((ok) => setImmediate(ok));

// `clipboard`: 'ok', 'refused' or none; `share`: none, 'ok', or the name of the error it fails with;
// `canvas`: 'ok', 'empty' (toBlob gives null) or 'throws'.
async function shot({ clipboard, share, canvas = 'ok' }) {
  const p = fresh();
  const seen = { said: [], saved: 0, shares: 0 };
  p.set('playShotFlash', () => {});
  p.set('showShotResult', (btn, pop, text) => { seen.said.push(text); });
  p.set('downloadShot', () => { seen.saved++; });
  p.set('guildsShotCanvas', () => {
    if (canvas === 'throws') throw new Error('canvas');
    return { toBlob: (cb) => cb(canvas === 'empty' ? null : new Blob(['png'], { type: 'image/png' })) };
  });
  const DOMErr = (name) => Object.assign(new Error(name), { name });
  p.ctx.File = File;
  p.ctx.ClipboardItem = clipboard ? class { constructor(x) { this.x = x; } } : undefined;
  p.ctx.navigator = {
    clipboard: clipboard ? { write: () => (clipboard === 'ok' ? Promise.resolve() : Promise.reject(DOMErr('NotAllowedError'))) } : undefined,
    canShare: share ? () => true : undefined,
    share: () => { seen.shares++; return share === 'ok' ? Promise.resolve() : Promise.reject(DOMErr(share)); },
  };
  p.call('copyGuildsShot', {}, { __soloData: [] }, 'Some Team');
  for (let i = 0; i < 10; i++) await tick();
  return seen;
}

test('copyGuildsShot: what the button says and whether the PNG is saved, for each thing the browser offers (js/guilds-popover.js)', async () => {
  const cases = {
    'the clipboard takes it': [{ clipboard: 'ok' }, { said: ['Copied'], saved: 0, shares: 0 }],
    'no clipboard write, no share': [{}, { said: ['Saved'], saved: 1, shares: 0 }],
    'the clipboard refuses, no share': [{ clipboard: 'refused' }, { said: ['Saved'], saved: 1, shares: 0 }],
    'no clipboard, the share taken': [{ share: 'ok' }, { said: ['Shared'], saved: 0, shares: 1 }],
    'the share failing falls back to the download': [{ share: 'NotAllowedError' }, { said: ['Saved'], saved: 1, shares: 1 }],
    'the share cancelled: nothing said, nothing saved': [{ share: 'AbortError' }, { said: [], saved: 0, shares: 1 }],
    'a canvas that gives no PNG': [{}, { said: ['Failed'], saved: 0, shares: 0 }, 'empty'],
    'a canvas that throws': [{ share: 'ok' }, { said: ['Failed'], saved: 0, shares: 0 }, 'throws'],
  };
  for (const [name, [offer, want, canvas]] of Object.entries(cases)) {
    assert.deepEqual(await shot({ ...offer, canvas }), want, name);
  }
});

// What the button and the status show for one result, the page's own showShotResult on a stand-in DOM.
function result(text, isConnected = true) {
  const p = fresh();
  const doc = stubDom(p);
  doc.createElement = (tag) => Object.assign(stubEl(tag), { animate: () => ({ finished: new Promise(() => {}) }) });
  const btn = Object.assign(stubEl('button'), { isConnected, innerHTML: '', getBoundingClientRect: () => ({ left: 0, width: 24, bottom: 24 }) });
  const status = stubEl('span');
  p.call('showShotResult', btn, { querySelector: () => status }, text);
  const icon = Object.entries(JSON.parse(JSON.stringify(p.run('SHOT_ICONS')))).find(([, svg]) => btn.innerHTML.includes(svg));
  return { done: btn.classList.contains('shot-done'), icon: icon && icon[0], status: status.textContent,
    bubble: doc.body.kids.map((b) => b.textContent) };
}

test('showShotResult: a failure says so with the fail icon and no check; the others with the check (js/guilds-popover.js)', () => {
  assert.deepEqual(result('Failed'), { done: false, icon: 'fail', status: 'Failed', bubble: ['Failed'] });
  for (const text of ['Copied', 'Saved', 'Shared']) {
    assert.deepEqual(result(text), { done: true, icon: 'ok', status: text, bubble: [text] }, text);
  }
  assert.deepEqual(result('Copied', false).bubble, [], 'the popover closed before the copy ended: no bubble');
});

// A stand-in DOM where a node has one parent, as in a browser: appending it elsewhere moves it, remove() takes it out.
function movingDom(p) {
  const doc = stubDom(p);
  const make = (tag) => {
    const n = stubEl(tag);
    n.appendChild = (x) => {
      if (x.parent) x.parent.kids = x.parent.kids.filter((k) => k !== x);
      x.parent = n;
      n.kids.push(x);
      return x;
    };
    n.remove = () => { n.parent.kids = n.parent.kids.filter((k) => k !== n); };
    return n;
  };
  doc.createElement = make;
  doc.body = make('body');
  return doc;
}
// The text of each innermost block, one line each.
const lines = (n) => {
  const blocks = n.kids.filter((k) => k.tagName === 'div' || k.tagName === 'p');
  return blocks.length ? blocks.flatMap(lines) : [n.textContent];
};

// The page with a guilds button for Some Team; `sheet` ends the read of the community sheet: answer(byTeam) or fail().
function guildsPage() {
  const p = fresh();
  const doc = movingDom(p);
  const sheet = { reads: 0 };
  p.set('loadCommunityGuilds', () => new Promise((ok, no) => {
    sheet.reads++;
    sheet.answer = (team) => ok(new Map([['Another Team', { alliances: [], solo: [{ name: 'Not Ours' }] }], ...(team ? [['Some Team', team]] : [])]));
    sheet.fail = () => no(new Error('down'));
  }));
  p.set('positionPopover', () => {});
  const btn = p.call('buildServerGuildsButton', 'Some Team');
  return { p, doc, btn, sheet, press: () => btn.on.click({ stopPropagation() {} }), popover: () => doc.body.kids[0] };
}

const ALLIANCES = [
  { tag: 'AL', name: 'First Alliance', members: [{ tag: 'AA', name: 'Alpha', region: 'NA' }, { tag: 'BB', name: 'Beta', region: null }] },
  { tag: null, name: 'Second Alliance', members: [{ tag: null, name: 'Gamma', region: null }] },
];
const SOLO = [{ tag: 'DD', name: 'Delta', region: 'OCX' }, { tag: null, name: 'Epsilon', region: null }];
const ALLIANCE_LINES = ['[AL] First Alliance', '[AA] Alpha (NA)', '[BB] Beta', 'Second Alliance', 'Gamma'];
const SOLO_LINES = ['[DD] Delta (OCX)', 'Epsilon'];
const EMPTY = ['No guilds listed for this team in the community sheet yet.'];

test('the guilds popover: what it lists and whether there is a picture to copy, for each answer of the sheet (js/guilds-popover.js)', async () => {
  const cases = {
    'alliances and solo guilds': [{ alliances: ALLIANCES, solo: SOLO }, ['Alliances', ...ALLIANCE_LINES, 'Solo guilds', ...SOLO_LINES]],
    'alliances alone': [{ alliances: ALLIANCES, solo: [] }, ['Alliances', ...ALLIANCE_LINES]],
    'solo guilds alone': [{ alliances: [], solo: SOLO }, ['Solo guilds', ...SOLO_LINES]],
    'a team with neither': [{ alliances: [], solo: [] }, EMPTY],
    'a team the sheet does not have': [null, EMPTY],
  };
  for (const [name, [team, want]] of Object.entries(cases)) {
    const g = guildsPage();
    let drawn = null;
    g.p.set('copyGuildsShot', (btn, pop) => { drawn = [pop.__allianceData || [], pop.__soloData || []]; });
    let placed = null;
    g.press();
    const pop = g.popover();
    const loading = pop.kids[0];
    const body = () => lines(pop.querySelector('.info-popover-body'));
    g.p.set('positionPopover', () => { placed = body(); });
    g.sheet.answer(team);
    await tick();
    assert.deepEqual(body(), want, name);
    assert.ok(!pop.kids.includes(loading), `${name}: the loading line gone`);
    assert.deepEqual(placed, want, `${name}: placed again at the size of the list`);
    const shot = pop.querySelector('.info-popover-shot');
    assert.equal(shot.disabled, want === EMPTY, `${name}: the picture's button disabled`);
    shot.on.click({ stopPropagation() {} });
    assert.deepEqual(drawn, team ? [team.alliances, team.solo] : [[], []], `${name}: what the picture is drawn from`);
    const footer = pop.querySelector('.info-popover-footer');
    const link = footer.kids.at(-1);
    assert.equal(footer.textContent, 'Community-maintained, may be incomplete or outdated. Open sheet', name);
    assert.deepEqual([link.textContent, link.href, link.target], ['Open sheet', g.p.run('SHEET_HUMAN_URL'), '_blank'], `${name}: the way to the sheet`);
  }
});

test('the guilds popover: a read that fails says so; one that ends after it closed changes nothing (js/guilds-popover.js)', async () => {
  const failed = guildsPage();
  failed.press();
  failed.sheet.fail();
  await tick();
  assert.deepEqual(lines(failed.popover()), ["Couldn't load the community guild list right now."]);

  for (const end of ['answer', 'fail']) {
    const g = guildsPage();
    let placed = 0;
    g.press();
    const pop = g.popover();
    const loading = pop.kids[0];
    g.press();
    assert.deepEqual([g.popover(), g.sheet.reads], [undefined, 1], 'the second press closes it and reads nothing');
    g.p.set('positionPopover', () => { placed++; });
    g.sheet[end]({ alliances: ALLIANCES, solo: SOLO });
    await tick();
    assert.deepEqual([pop.kids.length, pop.kids[0] === loading, placed], [1, true, 0], `closed before the ${end}: as it was`);
  }
});

// The columns of the wide view: names of the alliances in each, for a grid `width` px wide and [name, card height] in sheet order.
function columns(width, cards) {
  const p = fresh();
  const doc = movingDom(p);
  const make = doc.createElement;
  doc.createElement = (tag) => {
    const n = make(tag);
    n.getBoundingClientRect = () => ({ height: Object.fromEntries(cards)[n.kids[0].textContent] });
    return n;
  };
  const grid = Object.assign(make('div'), { getBoundingClientRect: () => ({ width }) });
  const alliances = cards.map(([name]) => ({ tag: null, name, members: [] }));
  p.call('layoutAllianceGrid', grid, alliances, false);
  p.call('layoutAllianceGrid', grid, alliances, true);
  return grid.kids.map((c) => c.kids.map((card) => card.kids[0].textContent).join(' '));
}

test('layoutAllianceGrid: the wide view has a column per 220 px, four at most, each card in the shortest one (js/guilds-popover.js)', () => {
  const five = [['a', 40], ['b', 100], ['c', 60], ['d', 80], ['e', 50]];
  assert.deepEqual(columns(451, five), ['a b c d e'], 'a pixel short of two columns: the order of the sheet');
  assert.deepEqual(columns(452, five), ['b e', 'd c a'], 'two columns and their gap: the tallest first');
  assert.deepEqual(columns(2000, five), ['b', 'd', 'c', 'e a'], 'four at most');
  assert.deepEqual(columns(2000, five.slice(0, 2)), ['b', 'a'], 'no more columns than alliances');
  // 100 + 12 against 46 + 12 + 46 + 12: the gaps under the cards count.
  assert.deepEqual(columns(452, [['a', 100], ['b', 46], ['c', 46], ['d', 10]]), ['a d', 'b c'], 'the gaps count');
});

// The picture drawn on a stand-in canvas where a character is half its font's size wide: its size, and each text with its box.
function picture(alliances, solo) {
  const p = fresh();
  const doc = stubDom(p);
  p.ctx.getComputedStyle = () => ({ getPropertyValue: () => '', fontFamily: '' });
  const texts = [];
  const rects = [];
  let scale = 1;
  const x = {
    font: '', textAlign: 'left', fillRect: (...box) => { rects.push(box); }, strokeRect() {}, scale(k) { scale = k; },
    px: () => Number(/(\d+)px/.exec(x.font)[1]),
    measureText: (t) => ({ width: t.length * x.px() / 2 }),
    fillText(text, at, base) {
      const w = x.measureText(text).width;
      const left = x.textAlign === 'right' ? at - w : at;
      texts.push({ text, left, right: left + w, top: base - x.px(), base });
    },
  };
  const canvas = { getContext: () => x };
  doc.createElement = () => canvas;
  p.call('guildsShotCanvas', 'Some Team', alliances, solo);
  return { w: canvas.width / scale, h: canvas.height / scale, texts, ground: rects[0] };
}
// The lines read off the picture: a text that starts where the one before it ended goes on its line.
const drawnLines = (texts) => texts.reduce((out, t, i) => {
  const last = texts[i - 1];
  if (last && last.base === t.base && last.right === t.left) out.push(out.pop() + t.text);
  else out.push(t.text);
  return out;
}, []);
// Without the spaces: a wrapped line loses the one it breaks at.
const packed = (s) => s.replace(/\s+/g, '');

test('guildsShotCanvas: the picture holds every line of the popover once, whole, none over another (js/guilds-popover.js)', () => {
  const word = 'Unbroken'.repeat(12);
  const long = { tag: 'LL', name: `The Longest Of Names That No Column Holds In One Line ${word} End`, region: 'SEA' };
  const oneWord = { tag: null, name: word, region: null };
  const many = Array.from({ length: 9 }, (_, i) => ({ tag: `T${i}`, name: `Alliance ${i}`,
    members: Array.from({ length: 1 + (i * 5) % 7 }, (_u, k) => ({ tag: `M${i}${k}`, name: `Member ${i}-${k}`, region: k % 2 ? 'NA' : null })) }));
  const cases = {
    'alliances and solo guilds': [ALLIANCES.slice(0, 1), SOLO.slice(0, 1), ['ALLIANCES', '[AL] First Alliance', '[AA] Alpha (NA)', '[BB] Beta', 'SOLO GUILDS', '[DD] Delta (OCX)']],
    'alliances alone': [ALLIANCES.slice(1), [], ['ALLIANCES', 'Second Alliance', 'Gamma']],
    'solo guilds alone': [[], SOLO.slice(1), ['SOLO GUILDS', 'Epsilon']],
    'many of each': [[...many, { tag: 'AL', name: `Long ${word} Alliance`, members: [long, { tag: 'ZZ', name: 'After', region: null }] }], [long, oneWord, ...many.flatMap((a) => a.members)], null],
  };
  for (const [name, [alliances, solo, want]] of Object.entries(cases)) {
    const { w, h, texts, ground } = picture(alliances, solo);
    assert.deepEqual(ground, [0, 0, w, h], `${name}: a ground under all of it`);
    assert.ok(texts.at(-1).right > w * 0.9, `${name}: drawn across the whole picture`);
    const all = packed(texts.map((t) => t.text).join(''));
    // A heading is spaced out with hair spaces.
    if (want) assert.deepEqual(drawnLines(texts).map((l) => l.replace(/\u200a/g, '')).slice(0, -1), ['Some Team', ...want], name);
    else {
      const full = (g) => packed(`${g.tag ? `[${g.tag}]` : ''}${g.name}${g.region ? `(${g.region})` : ''}`);
      const guilds = [...alliances, ...alliances.flatMap((a) => a.members), ...solo].map(full);
      for (const g of guilds) assert.equal(all.split(g).length - 1, guilds.filter((o) => o.includes(g)).length, `${name}: ${g}`);
    }
    assert.ok(drawnLines(texts).every((l) => l.trim()), `${name}: no blank line`);
    for (const [i, t] of texts.entries()) {
      assert.ok(t.left >= 0 && t.right <= w && t.top >= 0 && t.base <= h, `${name}: "${t.text}" inside the picture`);
      const over = texts.slice(i + 1).find((o) => o.left < t.right && t.left < o.right && o.top < t.base && t.top < o.base);
      assert.equal(over, undefined, `${name}: "${t.text}" with nothing over it`);
    }
  }
});
