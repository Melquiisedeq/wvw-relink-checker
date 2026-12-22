// The `wvw` fixture: the page served from site/ (support/site.mjs), its outside
// reads answered from the recording (support/recordings.mjs), its clock started
// at the recording's instant, and every exception, console error and Content
// Security Policy violation collected and failed at the end of the test - the
// same things, seen through DevTools events.
//
//   import { test, expect } from './support/fixtures.mjs';
//   test('...', async ({ page, wvw }) => { await page.goto(wvw.url); ... });
//
// Two options, per file or describe block with test.use():
//   timeline  a timeline of support/gw2.mjs: the match URLs, /api/latest and
//             /api/kills answered from it at the page's own time, and the
//             page's clock started where it says the page opens. Default: the
//             recording as it is, /api/latest down.
//   clock     'shim' (default): the clock below, jumped with
//             wvw.skew(ms). 'playwright': no shim, page.clock installed at the
//             same instant, for tests that drive the timers (runFor,
//             fastForward); wvw.skew(ms) then jumps it with setSystemTime.
//   origin    null (default): the page at the test server's address. A URL
//             (https://wvwrelink.com): the page opened there, answered the same,
//             for code that runs only on the site's own address (the push).
//   httpCache false (default): page.route answers, the browser's cache off. true:
//             the same answers through DevTools' Fetch domain, the cache on, and
//             /api/kills and /api/relink served by the site server cacheable,
//             max-age=60 (support/faults.mjs's page.route turns it off again).
// A device clock ahead of the servers': wvw.ahead(ms) jumps the page's clock
// by ms and answers the timeline at the page's time minus the total, so the
// servers' time stays what it was (wvw.skew moves both).
import { test as base, expect } from '@playwright/test';
import { startSite } from './site.mjs';
import { BLOCKED, answerFrom, expectedTiers, recording } from './recordings.mjs';
import { addCoverage, startCoverage } from './coverage.mjs';

// The shim clock, as an init script: "live", the relink banner and the
// stale-fight cutoff read Date.now(), and recorded matches age. The page's
// clock starts at the recording's instant and runs normally from there;
// window.__skewClock(ms) jumps it. Date.parse and new Date(x) stay real.
// page.clock replaces this only where a test asks for it.
const clockShim = anchor => `(() => {
  const Real = Date;
  let off = ${Number(anchor)} - Real.now();
  const now = () => Real.now() + off;
  globalThis.__skewClock = ms => { off += ms; };
  globalThis.Date = new Proxy(Real, {
    construct: (t, a, nt) => Reflect.construct(t, a.length ? a : [now()], nt),
    apply: () => new Real(now()).toString(),
    get: (t, p) => (p === 'now' ? now : Reflect.get(t, p, t)),
  });
})();`;

// A request paused by DevTools' Fetch domain, with the part of Playwright's Route that answerFrom uses.
const devToolsRoute = (cdp, e) => {
  const go = () => cdp.send('Fetch.continueRequest', { requestId: e.requestId });
  return {
    request: () => ({ url: () => e.request.url, method: () => e.request.method }),
    continue: go,
    fallback: go,
    abort: reason => cdp.send('Fetch.failRequest', { requestId: e.requestId, errorReason: reason === 'blockedbyclient' ? 'BlockedByClient' : 'Failed' }),
    fulfill: ({ status, headers = {}, body = '' }) => cdp.send('Fetch.fulfillRequest', {
      requestId: e.requestId, responseCode: status, body: Buffer.from(body).toString('base64'),
      responseHeaders: Object.entries(headers).map(([name, value]) => ({ name, value: String(value) })),
    }),
  };
};
// A Route that hands answerFrom's answer to `done` (null when it would not answer) instead of the browser.
const capturedRoute = (url, done) => ({
  request: () => ({ url: () => url, method: () => 'GET' }),
  continue: async () => done(null),
  fallback: async () => done(null),
  abort: async () => done(null),
  fulfill: async a => done(a),
});

export const test = base.extend({
  timeline: [null, { option: true }],
  clock: ['shim', { option: true }],
  origin: [null, { option: true }],
  httpCache: [false, { option: true }],

  // One server per worker, on that worker's fixed port.
  site: [async ({}, use, workerInfo) => {
    const site = await startSite(workerInfo.parallelIndex);
    await use(site);
    await site.close();
  }, { scope: 'worker' }],

  wvw: async ({ page, context, site, timeline, clock, origin, httpCache }, use, testInfo) => {
    const problems = [];
    // One line each, whitespace folded: page text must never start a line.
    const problem = text => {
      const line = String(text).replace(/\s+/g, ' ');
      if (!problems.includes(line)) problems.push(line);
    };
    const { recordedAt, guilds } = recording();
    // Declared before the log listener below reads it.
    const server = timeline ? timeline.serve(problem) : null;
    // Addresses a test makes fail on purpose (support/faults.mjs): the browser
    // logs each refused read as an error, and that one is expected.
    const allowed = [];

    // V8 coverage of the page's scripts, only under E2E_COVERAGE (support/coverage.mjs).
    const covering = await startCoverage(page);

    const cdp = await context.newCDPSession(page);
    cdp.on('Runtime.exceptionThrown', ({ exceptionDetails: d }) => {
      problem('exception: ' + (d.exception?.description || d.text).split('\n')[0] + (d.url ? ` (${d.url}:${d.lineNumber + 1})` : ''));
    });
    cdp.on('Runtime.consoleAPICalled', p => {
      if (p.type === 'error') problem('console.error: ' + p.args.map(a => a.value ?? a.description).join(' '));
    });
    cdp.on('Log.entryAdded', ({ entry: e }) => {
      // The 503 /api/latest answers on purpose (support/recordings.mjs), or, with
      // a timeline, what it failed on purpose; and the analytics refused there.
      const url = e.url && origin && e.url.startsWith(origin + '/') ? site.url + e.url.slice(origin.length) : e.url || '';
      const expected = (!server && /\/api\/latest$/.test(url)) || (server && server.planted(url))
        || allowed.some(re => re.test(e.url || '')) || BLOCKED.test(e.url || '') || BLOCKED.test(e.text);
      if (e.level === 'error' && !expected) problem(`log error (${e.source}): ${e.text}${e.url ? ' ' + e.url : ''}`);
    });
    cdp.on('Audits.issueAdded', ({ issue: i }) => {
      if (i.code === 'ContentSecurityPolicyIssue') {
        const d = i.details.contentSecurityPolicyIssueDetails;
        problem(`CSP violation: ${d.violatedDirective} blocked ${d.blockedURL || d.violatedDirective}`);
      }
    });
    for (const domain of ['Runtime', 'Log', 'Audits']) await cdp.send(domain + '.enable');

    // Requests in flight, for settle(): "the page has gone quiet".
    // An error answer the page never reads (/api/latest's 503) is not
    // waiting on the network, and Chrome holds its end back.
    const inFlight = new Set();
    // A navigation cancels what the old document still had in flight, and
    // Playwright does not always report those as failed, so the test would
    // wait on them.
    // Each new main document starts the count again.
    page.on('framenavigated', f => { if (f === page.mainFrame()) inFlight.clear(); });
    page.on('request', r => inFlight.add(r));
    page.on('response', r => { if (r.status() >= 400) inFlight.delete(r.request()); });
    page.on('requestfinished', r => inFlight.delete(r));
    page.on('requestfailed', r => inFlight.delete(r));
    // Nothing in flight on three looks in a row, 50 ms apart: late requests
    // and late exceptions get their chance to show.
    const settle = async (timeout = 15000) => {
      const t0 = Date.now();
      for (let quiet = 0; quiet < 3; quiet = inFlight.size ? 0 : quiet + 1) {
        if (Date.now() - t0 > timeout) throw new Error(`requests never settled: ${[...inFlight].map(r => r.url()).join(' ').slice(0, 300)}`);
        await page.waitForTimeout(50);
      }
    };

    const opensAt = recordedAt + (timeline ? timeline.opensAt : 0);
    if (clock === 'playwright') await page.clock.install({ time: opensAt });
    else if (clock === 'shim') await page.addInitScript(clockShim(opensAt));
    else throw new Error(`wvw: clock '${clock}', wanted 'shim' or 'playwright'`);
    // The page's own time, asked of the page: the timeline answers at it. A
    // page between documents answers from the last offset it gave.
    let offset = opensAt - Date.now();
    const now = async () => {
      try {
        const t = await page.evaluate(() => Date.now());
        offset = t - Date.now();
        return t;
      } catch { return Date.now() + offset; }
    };
    const skew = async ms => {
      if (clock === 'shim') await page.evaluate(n => globalThis.__skewClock(n), ms);
      else await page.clock.setSystemTime(await now() + ms);
    };
    let lead = 0;
    // Requests held unanswered (httpCache only): wvw.hold(re) returns what answers them.
    const held = [];
    const hold = re => {
      const h = { re, routes: [] };
      held.push(h);
      return () => { held.splice(held.indexOf(h), 1); for (const r of h.routes.splice(0)) answer(r); };
    };
    const answer = answerFrom(site.url, problem, server && (async url => server.answer(url, await now() - lead)), origin);
    if (!httpCache) await page.route('**/*', answer);
    else {
      // page.route turns the browser's cache off; DevTools' own interception, answering the same, leaves it on.
      // /api/kills and /api/relink go on to the site server (support/site.mjs), so the cache keeps them.
      site.answerApi(url => new Promise(done => answer(capturedRoute(site.url + url, done))).then(async a => a && {
        status: a.status, type: a.headers['Content-Type'], body: a.body,
        date: a.headers.Date ? Date.parse(a.headers.Date) : await now() - lead,
      }));
      cdp.on('Fetch.requestPaused', e => {
        const route = devToolsRoute(cdp, e);
        if (site.cachedApi(e.request.url)) return route.continue();
        const hold = held.find(h => h.re.test(e.request.url));
        if (hold) return hold.routes.push(route);
        return answer(route);
      });
      await cdp.send('Fetch.enable', { patterns: [{ urlPattern: '*' }] });
    }

    const ahead = async ms => { lead += ms; await skew(ms); };

    // What the Live object would send now (worker/index.mjs): the timeline's summary.
    const told = async () => (server ? server.told(await now() - lead) : null);
    // `told` without asking the page: from the last offset it gave, so a socket's greeting leaves at once.
    const toldNow = () => (server ? server.told(Date.now() + offset - lead) : null);
    // The binary behind that message, as of the same instant.
    const toldData = async () => (server ? server.toldData(await now() - lead) : null);
    await use({ url: (origin || site.url) + '/', told, recordedAt, opensAt, guilds, tiers: expectedTiers(), toldNow, toldData, hold, problems, problem, allowLog: re => allowed.push(re), settle, now, skew, ahead, timeline });

    // A failure here must not hide the test's own: it joins the problems below.
    await addCoverage(covering).catch(e => problem('coverage: ' + (e?.message || e)));
    // The page's own timers and the reads a late answer starts would otherwise
    // ask /api/* of the static server (a 404) once the routes are gone. A failed
    // test keeps its page: Playwright's error-context snapshot is taken from it later.
    if (!testInfo.errors.length) await page.close().catch(() => {});
    await page.unrouteAll({ behavior: 'ignoreErrors' }).catch(() => {});
    site.answerApi(null);
    // The problems in the message's first line: the summary prints that line.
    expect(problems, `${problems.length} problem(s) on the page: ${problems.join(' | ')}`).toEqual([]);
  },
});

export { expect };
