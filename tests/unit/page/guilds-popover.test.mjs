// The guild list's picture (js/guilds-popover.js copyGuildsShot): what the button says, and whether the
// PNG is saved, by what the browser offers (a clipboard write, a share) and how each ends.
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
function result(text) {
  const p = fresh();
  const doc = stubDom(p);
  doc.createElement = (tag) => Object.assign(stubEl(tag), { animate: () => ({ finished: new Promise(() => {}) }) });
  p.ctx.setTimeout = () => 0;
  const btn = Object.assign(stubEl('button'), { isConnected: true, getBoundingClientRect: () => ({ left: 0, width: 24, bottom: 24 }) });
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
});
