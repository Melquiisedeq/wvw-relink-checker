// LAB (never merged): the page on the recorded hour of Dec 31 2026, 15:45 to 16:34 UTC, NA. The clock is moved there and
// the match reads answer from site/lab/.
(() => {
  const FILES = [1798731925, 1798731985, 1798732045, 1798732105, 1798732165, 1798732225, 1798732285, 1798732345, 1798732405, 1798732465, 1798732525, 1798732585, 1798732645, 1798732705, 1798732765, 1798732825, 1798732885, 1798732945, 1798733005, 1798733065, 1798733125, 1798733185, 1798733245, 1798733305, 1798733365, 1798733425, 1798733485, 1798733545, 1798733605, 1798733665, 1798733725, 1798733785, 1798733845, 1798733905, 1798733965, 1798734025, 1798734085, 1798734145, 1798734205, 1798734265, 1798734325, 1798734385, 1798734445, 1798734505, 1798734565, 1798734625, 1798734685, 1798734745, 1798734805, 1798734865];
  const q = new URLSearchParams(location.search);
  const SCENES = [
    { at: '15:52', tier: 1, map: 'Center', say: 'T1 · EBG, all normal' },
    { at: '15:52', tier: 4, map: 'Center', say: 'T4 · a zerg fight' },
    { at: '15:58', tier: 1, map: 'Center', say: 'T1 · 2 min before the turn (leave it open)' },
    { at: '16:03', tier: 1, map: 'Center', say: 'T1 · turned, no kills yet' },
    { at: '16:10', tier: 1, map: 'GreenHome', say: 'T1 · Green BL, no kills' },
    { at: '16:10', tier: 3, map: 'Center', say: 'T3 · turned, but the game data stopped' },
    { at: '16:25', tier: 4, map: 'Center', say: 'T4 · the data came back after the turn' },
    { at: '16:33', tier: 1, map: 'Center', say: 'T1 · half an hour in' },
  ];
  const n = Math.min(SCENES.length - 1, Math.max(0, Number(q.get('cena')) || 0));
  const scene = SCENES[n];
  const real = Date;
  const begin = real.parse('2026-12-31T' + scene.at + ':00Z');
  const shift = begin - real.now();
  const now = () => real.now() + shift;
  window.Date = new Proxy(real, {
    construct: (T, a) => (a.length ? new T(...a) : new T(now())),
    apply: () => new real(now()).toString(),
    get: (T, k) => (k === 'now' ? now : T[k]),
  });
  const own = window.fetch.bind(window);
  const held = new Map();
  const copy = (late = 0) => {
    const s = now() / 1000 - late;
    const at = FILES.filter((f) => f <= s).pop() || FILES[0];
    if (!held.has(at)) {
      held.set(at, own('/lab/latest-' + at + '.json.gz').then((r) => new Response(r.body.pipeThrough(new DecompressionStream('gzip'))).json())
        .then((d) => ({ ...d, matches: d.matches.filter((m) => m.id[0] === '1') })));
    }
    return held.get(at);
  };
  const history = own('/lab/history-1.json').then((r) => r.json());
  const answer = (data, status = 200) => new Response(JSON.stringify(data), {
    status, headers: { 'content-type': 'application/json', date: new real(now()).toUTCString() } });
  const total = (b) => Object.values(b.scores).reduce((a, x) => a + x, 0);
  async function whole(m) {
    const h = (await history).matches[m.id] || [];
    const first = m.body.skirmishes[0].id;
    return { ...m.body, skirmishes: [...h.filter((s) => s.id < first), ...m.body.skirmishes] };
  }
  window.fetch = async (input, init) => {
    const url = new URL(typeof input === 'string' ? input : input.url, location.href);
    if (url.hostname === 'api.guildwars2.com' && url.pathname === '/v2/wvw/matches') {
      const ids = url.searchParams.get('ids');
      // The game's own answer comes a minute behind the copy, as it often does: the page then reads the copy.
      const list = (await copy(60)).matches.filter((m) => !ids || ids === 'all' || ids.split(',').includes(m.id));
      const one = url.searchParams.get('id');
      if (one) {
        const m = list.find((e) => e.id === one);
        return m ? answer(await whole(m)) : answer({ text: 'no such id' }, 404);
      }
      return answer(await Promise.all(list.map(whole)));
    }
    if (url.origin === location.origin && url.pathname === '/api/latest') return answer(await copy());
    if (url.origin === location.origin && url.pathname === '/api/latest/summary') {
      const d = await copy();
      return answer(Object.fromEntries(d.matches.map((m) => [m.id, { start: m.start, score: m.score ?? total(m.body), at: m.at, by: m.by }])));
    }
    if (url.origin === location.origin && url.pathname === '/api/kills') {
      const rows = await own('/lab/kills.json').then((r) => r.json());
      return answer({ rows: rows.filter((r) => r[0] <= now()) });
    }
    if (url.origin === location.origin && url.pathname === '/api/history/1') {
      const h = await history;
      const v = Number(url.searchParams.get('v')) || h.v;
      return answer({ ...h, v, matches: Object.fromEntries(Object.entries(h.matches).map(([id, l]) => [id, l.filter((s) => s.id <= v)])) });
    }
    return own(input, init);
  };
  try { localStorage.setItem('wvw-rail-first', 'na'); } catch { /* no storage */ }

  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  async function open() {
    for (let i = 0; i < 100; i++) {
      const box = [...document.querySelectorAll('#standingsGridNA > .standing-match')]
        .find((b) => /tier\s*(\d)/i.exec(b.textContent)?.[1] === String(scene.tier));
      const btn = box && box.querySelector('.tier-map-btn');
      if (btn) {
        await wait(900);
        btn.click();
        await wait(700);
        const tab = document.querySelector('.wvw-tab[data-type="' + scene.map + '"]');
        if (tab && !tab.classList.contains('is-on')) tab.click();
        return;
      }
      await wait(150);
    }
  }
  addEventListener('DOMContentLoaded', () => {
    const bar = document.createElement('div');
    bar.id = 'labBar';
    const go = (i) => { const u = new URL(location.href); u.searchParams.set('cena', i); location.href = u; };
    const mk = (text, i) => {
      const b = document.createElement('button');
      b.type = 'button'; b.textContent = text; b.disabled = i < 0 || i >= SCENES.length;
      b.addEventListener('click', (e) => { e.stopPropagation(); go(i); });
      return b;
    };
    const say = document.createElement('span');
    const tell = () => { say.textContent = (n + 1) + '/' + SCENES.length + ' · ' + scene.say + ' · ' + new Date().toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' }); };
    tell(); setInterval(tell, 5000);
    bar.append(mk('◀', n - 1), say, mk('▶', n + 1));
    for (const t of ['pointerdown', 'mousedown', 'click']) bar.addEventListener(t, (e) => e.stopPropagation());
    document.body.append(bar);
    open();
  });
})();
