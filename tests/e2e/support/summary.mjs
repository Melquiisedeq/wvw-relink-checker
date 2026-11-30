// A Playwright reporter that says, in as few lines as it can, what the run
// needs from whoever reads it: one line per failed test (file:line, test,
// step, selector, the error's first line, the trace's path), one per skipped
// test, which fails the run - a skip or fixme left in is a test nobody runs -
// one per test that passed only on its retry, a count of the tests that did
// not run, one per test among the 25 slowest, and the total when all is
// green. The dot reporter beside it keeps the full errors. Every test's time goes to
// test-results/durations.json, and a half or a test over the ceilings in
// data/time-budget.json is an "e2e OVER" line: time varies with the machine, so
// it warns and never changes the run's status.
//
// On GitHub Actions (GITHUB_ACTIONS=true) a test that passed on its retry is
// also a ::warning:: and a line in $GITHUB_STEP_SUMMARY. The workflow stops
// the runner's commands while the tests run, so nothing the page wrote can be
// read as one; E2E_RESUME is the token that turns them back on, printed here
// just before the warnings. Every line printed here starts with "e2e" or with
// a command this file wrote.
import { appendFileSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, relative } from 'node:path';

const TIME_BUDGET = new URL('../data/time-budget.json', import.meta.url);

// ANSI colour codes out, whitespace folded.
const one = text => String(text ?? '').replace(/\x1b\[[0-9;]*m/g, '').replace(/\s+/g, ' ').trim();
const firstLine = text => one(String(text ?? '').replace(/\x1b\[[0-9;]*m/g, '').split('\n').find(l => l.trim()) || '');
// Workflow command escaping (docs.github.com, "Workflow commands").
const data = s => String(s).replace(/%/g, '%25').replace(/\r/g, '%0D').replace(/\n/g, '%0A');
const prop = s => data(s).replace(/:/g, '%3A').replace(/,/g, '%2C');

// The innermost step that failed.
function failedStep(steps) {
  for (const s of steps || []) {
    if (s.error) return failedStep(s.steps) || s.title;
  }
  return null;
}

// Skipped on purpose is what the test declared (test.skip, fixme); any other skipped
// outcome never finished: a failed beforeAll, a worker that died, a run stopped by
// maxFailures or globalTimeout.
export function sort(tests) {
  const out = { failed: [], skipped: [], notRun: [], flaky: [], passed: 0 };
  for (const test of tests) {
    const outcome = test.outcome();
    if (outcome === 'skipped' && test.expectedStatus !== 'skipped') out.notRun.push(test);
    else if (outcome === 'unexpected') out.failed.push(test);
    else if (outcome === 'skipped') out.skipped.push(test);
    else if (outcome === 'flaky') out.flaky.push(test);
    else out.passed++;
  }
  return out;
}

// A test's time is the sum of its results, so a retry counts. Every test, in the order given;
// repeat tells the copies of --repeat-each apart.
export function durations(tests) {
  return tests.map(test => ({
    file: test.location.file,
    line: test.location.line,
    title: test.titlePath().slice(3).join(' > ') || test.title,
    ms: test.results.reduce((sum, r) => sum + r.duration, 0),
    status: test.outcome(),
    retries: Math.max(0, test.results.length - 1),
    repeat: test.repeatEachIndex ?? 0,
  }));
}

export function slowestTests(list, max = 25) {
  return [...list].sort((a, b) => b.ms - a.ms).slice(0, max);
}

// The ceilings that are passed: the half's wall clock and each test's time. Both only warn.
export function overBudget(list, halfMs, budget) {
  const over = [];
  if (halfMs > budget.halfMs) over.push({ what: 'half', ms: halfMs, ceilingMs: budget.halfMs });
  for (const t of list) {
    if (t.ms > budget.testMs) over.push({ what: 'test', ms: t.ms, ceilingMs: budget.testMs, test: t });
  }
  return over;
}

export default class Summary {
  // options.budget replaces the file's ceilings (the tests'); Playwright passes the reporter's options.
  constructor(options = {}) {
    this.budget = options.budget || JSON.parse(readFileSync(TIME_BUDGET, 'utf8'));
  }

  onBegin(config, suite) {
    this.suite = suite;
    this.shard = config.shard ? config.shard.current : null;
    this.root = config.rootDir;
  }

  printsToStdio() { return true; }

  where(location) {
    return location ? `${relative(process.cwd(), location.file)}:${location.line}` : '?';
  }

  title(test) {
    return test.titlePath().slice(3).join(' > ') || test.title;
  }

  onEnd(result) {
    const { failed, skipped, notRun, flaky, passed } = sort(this.suite.allTests());

    for (const test of failed) {
      const last = test.results[test.results.length - 1];
      const error = last?.errors?.[0] || last?.error || {};
      const message = error.message || error.value || last?.status || 'failed';
      const selector = (one(message).match(/(?:locator|getBy\w+)\((?:'[^']*'|"[^"]*"|[^)'"])*\)/) || [])[0];
      const trace = test.results.flatMap(r => r.attachments).filter(a => a.name === 'trace' && a.path).pop();
      console.log(`e2e FAIL ${this.where(error.location || test.location)} | ${one(this.title(test))}`
        + ` | step: ${one(failedStep(last?.steps) || '-')}`
        + ` | selector: ${selector ? one(selector) : '-'}`
        + ` | ${firstLine(message)}`
        + ` | trace: ${trace ? relative(process.cwd(), trace.path) : 'none (kept on the first retry, CI only)'}`);
    }
    for (const test of skipped) {
      console.log(`e2e SKIPPED ${this.where(test.location)} | ${one(this.title(test))} | a skipped test fails the run: fix it or delete it`);
    }
    for (const test of flaky) {
      console.log(`e2e FLAKY ${this.where(test.location)} | ${one(this.title(test))} | failed, then passed on retry ${test.results.length - 1}`);
    }
    const all = durations(this.suite.allTests());
    const slow = slowestTests(all);
    const rel = t => `${relative(process.cwd(), t.file)}:${t.line}`;
    for (const t of slow) console.log(`e2e SLOWTEST ${rel(t)} | ${(t.ms / 1000).toFixed(1)} s | ${one(t.title)}`);
    const dir = join(this.root || process.cwd(), 'test-results');
    mkdirSync(dir, { recursive: true });
    writeFileSync(join(dir, 'durations.json'), JSON.stringify({
      shard: this.shard,
      halfMs: result.duration,
      tests: all.map(t => ({ ...t, file: relative(this.root || process.cwd(), t.file) })),
    }) + '\n');
    // Only a half (--shard) is held to the ceilings and tabled: the warn job runs this reporter too.
    const budgetOk = Number.isFinite(this.budget.halfMs) && Number.isFinite(this.budget.testMs);
    if (this.shard != null && !budgetOk) console.log('e2e: time-budget.json lacks halfMs/testMs');
    const over = this.shard != null && budgetOk ? overBudget(all, result.duration, this.budget) : [];
    const overText = o => o.what === 'half'
      ? `the half took ${(o.ms / 1000).toFixed(0)} s, over ${(o.ceilingMs / 1000).toFixed(0)} s`
      : `${rel(o.test)} took ${(o.ms / 1000).toFixed(1)} s, over ${(o.ceilingMs / 1000).toFixed(0)} s: ${one(o.test.title)}`;
    for (const o of over) console.log(`e2e OVER ${overText(o)}`);
    if (notRun.length) console.log(`e2e: ${notRun.length} did not run (run ${result.status})`);
    if (!failed.length && !skipped.length && result.status === 'passed') {
      console.log(`e2e: all ${passed + flaky.length} passed in ${(result.duration / 1000).toFixed(1)} s${flaky.length ? `, ${flaky.length} only on a retry` : ''}`);
    } else if (!failed.length && !skipped.length && !notRun.length) {
      console.log(`e2e: run ${result.status}`);
    }

    if (process.env.GITHUB_ACTIONS === 'true' && (flaky.length || over.length)) {
      if (process.env.GITHUB_STEP_SUMMARY) {
        appendFileSync(process.env.GITHUB_STEP_SUMMARY, flaky.map(t =>
          `- Passed only on a retry: \`${one(this.title(t)).replace(/`/g, "'")}\` (${this.where(t.location)})\n`).join('')
          + over.map(o => `- Over the time ceiling: ${overText(o).replace(/`/g, "'")}\n`).join(''));
      }
      if (process.env.E2E_RESUME) console.log(`::${process.env.E2E_RESUME}::`);
      for (const t of flaky) {
        console.log(`::warning file=${prop(relative(process.env.GITHUB_WORKSPACE || process.cwd(), t.location.file))},line=${t.location.line},title=${prop('Passed only on a retry')}::${data(one(this.title(t)))}`);
      }
      for (const o of over) console.log(`::warning title=${prop('Over the time ceiling')}::${data(overText(o))}`);
    }
    if (process.env.GITHUB_ACTIONS === 'true' && process.env.GITHUB_STEP_SUMMARY && this.shard != null) {
      appendFileSync(process.env.GITHUB_STEP_SUMMARY, `\n#### Slowest tests, half ${this.shard}\n\n| Test | s |\n|---|---|\n`
        + slow.map(t => `| \`${rel(t)}\` ${one(t.title).replace(/[`|]/g, "'")} | ${(t.ms / 1000).toFixed(1)} |\n`).join(''));
    }

    if (skipped.length && result.status === 'passed') return { status: 'failed' };
  }
}
