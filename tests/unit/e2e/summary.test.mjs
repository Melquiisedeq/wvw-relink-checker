// The run summary (tests/e2e/support/summary.mjs): how tests are sorted, the slowest listed, every
// time kept in durations.json, and the time ceilings that warn without ever failing the run.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import Summary, { durations, overBudget, slowestTests, sort } from '../../e2e/support/summary.mjs';

const fake = (outcome, results, expectedStatus = 'passed') => ({ outcome: () => outcome, results, expectedStatus });
const ran = [{ status: 'passed' }];

test('a skipped test with no result, or one that expected to pass, did not run; only one declared skipped was skipped on purpose', () => {
  const tests = [fake('skipped', []), fake('skipped', [{ status: 'interrupted' }]), fake('skipped', [{ status: 'skipped' }]), fake('skipped', [{ status: 'skipped' }], 'skipped')];
  const { notRun, skipped } = sort(tests);
  assert.equal(notRun.length, 3);
  assert.equal(skipped.length, 1);
});

test('failed, flaky and passed tests are never counted as not run', () => {
  const { failed, flaky, passed, notRun } = sort([fake('unexpected', ran), fake('flaky', ran), fake('expected', ran)]);
  assert.deepEqual([failed.length, flaky.length, passed, notRun.length], [1, 1, 1, 0]);
});

const at = (file, line, outcome, ...ms) => ({
  location: { file, line }, titlePath: () => ['', 'chrome', file, 'group', `t${line}`], title: `t${line}`, repeatEachIndex: 0,
  outcome: () => outcome, expectedStatus: outcome === 'skipped' ? 'skipped' : 'passed',
  results: ms.map(duration => ({ duration, attachments: [], errors: [{ message: 'boom' }] })),
});

test('a test\'s time is the sum of its results, retry included, with the retry count and the title below the project', () => {
  const [d] = durations([at('/x/a.spec.mjs', 7, 'flaky', 4000, 6000)]);
  assert.deepEqual(d, { file: '/x/a.spec.mjs', line: 7, title: 'group > t7', ms: 10000, status: 'flaky', retries: 1, repeat: 0 });
});

test('the slowest tests come slowest first and are cut at 25', () => {
  const list = durations([at('a', 1, 'expected', 10), at('b', 2, 'expected', 5, 30), at('c', 3, 'expected', 20)]);
  assert.deepEqual(slowestTests(list, 2).map(t => [t.line, t.ms]), [[2, 35], [3, 20]]);
  const many = durations(Array.from({ length: 30 }, (_, i) => at('f', i, 'expected', i)));
  assert.equal(slowestTests(many).length, 25);
  assert.equal(slowestTests(many)[0].line, 29);
});

test('a test over its ceiling is over, one at the ceiling is not; the half the same', () => {
  const list = durations([at('a', 1, 'expected', 1000), at('b', 2, 'expected', 1001)]);
  const over = overBudget(list, 5000, { halfMs: 5000, testMs: 1000 });
  assert.deepEqual(over.map(o => [o.what, o.test?.line]), [['test', 2]]);
  assert.deepEqual(overBudget(list, 5001, { halfMs: 5000, testMs: 1001 }).map(o => o.what), ['half']);
});

// The reporter whole, in a folder of its own.
function run(tests, budget, env, duration = 1000, status = 'passed', shard = { current: 2, total: 2 }) {
  const dir = mkdtempSync(join(tmpdir(), 'summary-'));
  const elsewhere = mkdtempSync(join(tmpdir(), 'cwd-'));
  const cwd = process.cwd();
  const log = console.log;
  const saved = { ...process.env };
  Object.assign(process.env, { GITHUB_ACTIONS: '', GITHUB_STEP_SUMMARY: '', E2E_RESUME: '' }, env);
  const lines = [];
  console.log = line => lines.push(String(line));
  process.chdir(elsewhere);
  let returned;
  try {
    const reporter = new Summary({ budget });
    reporter.onBegin({ rootDir: dir, shard }, { allTests: () => tests });
    returned = reporter.onEnd({ status, duration });
  } finally {
    process.chdir(cwd);
    console.log = log;
    for (const k of Object.keys(process.env)) if (!(k in saved)) delete process.env[k];
    Object.assign(process.env, saved);
  }
  return { lines, returned, dir };
}
const roomy = { halfMs: 1e9, testMs: 1e9 };

test('the JSON keeps every test, the failed and the skipped too, with the half and its shard', () => {
  const tests = [at('/x/a', 1, 'expected', 10), at('/x/b', 2, 'unexpected', 20), at('/x/c', 3, 'skipped'),
    ...Array.from({ length: 30 }, (_, i) => at('/x/d', 4 + i, 'expected', 1))];
  const { dir } = run(tests, roomy, {}, 777);
  const json = JSON.parse(readFileSync(join(dir, 'test-results/durations.json'), 'utf8'));
  assert.equal(json.halfMs, 777);
  assert.equal(json.shard, 2);
  assert.equal(json.tests.length, 33);
  assert.equal(json.tests[0].file.startsWith('/'), false);
  assert.equal(json.tests[0].repeat, 0);
  assert.deepEqual(json.tests.slice(0, 3).map(t => [t.line, t.status, t.ms]), [[1, 'expected', 10], [2, 'unexpected', 20], [3, 'skipped', 0]]);
});

test('the log lists the slowest tests as SLOWTEST, 25 at most', () => {
  const tests = Array.from({ length: 30 }, (_, i) => at('/x/a', i + 1, 'expected', i * 1000));
  const { lines } = run(tests, roomy, {});
  const slow = lines.filter(l => l.startsWith('e2e SLOWTEST '));
  assert.equal(slow.length, 25);
  assert.match(slow[0], /\| 29\.0 s \| group > t30$/);
});

test('e2e OVER names a test or a half over its ceiling and none under it', () => {
  const tests = [at('/x/a', 1, 'expected', 2000)];
  assert.equal(run(tests, { halfMs: 5000, testMs: 2000 }, {}, 5000).lines.some(l => l.startsWith('e2e OVER')), false);
  const { lines } = run(tests, { halfMs: 900, testMs: 1999 }, {}, 1000);
  assert.deepEqual(lines.filter(l => l.startsWith('e2e OVER')).map(l => l.replace(/ \S*a:1 /, ' a:1 ')), [
    'e2e OVER the half took 1 s, over 1 s',
    'e2e OVER a:1 took 2.0 s, over 2 s: group > t1',
  ]);
});

test('on GitHub the overs are ::warning:: after the resume token and a line in the step summary; elsewhere neither', () => {
  const tests = [at('/x/a', 1, 'expected', 2000)];
  const dir = mkdtempSync(join(tmpdir(), 'gh-'));
  const summary = join(dir, 'summary.md');
  const on = run(tests, { halfMs: 1e9, testMs: 1000 }, { GITHUB_ACTIONS: 'true', E2E_RESUME: 'tok', GITHUB_STEP_SUMMARY: summary });
  const resume = on.lines.indexOf('::tok::');
  const warning = on.lines.findIndex(l => l.startsWith('::warning title=Over the time ceiling::'));
  assert.ok(resume >= 0 && warning > resume);
  const text = readFileSync(summary, 'utf8');
  assert.match(text, /Over the time ceiling: .*took 2\.0 s/);
  assert.match(text, /Slowest tests, half 2/);
  const off = run(tests, { halfMs: 1e9, testMs: 1000 }, { E2E_RESUME: 'tok', GITHUB_STEP_SUMMARY: summary });
  assert.equal(off.lines.some(l => l.startsWith('::')), false);
  assert.equal(existsSync(summary), true);
  assert.equal(readFileSync(summary, 'utf8'), text);
});

test('time never fails the run: a green run over every ceiling returns no status', () => {
  const r = run([at('/x/a', 1, 'expected', 9000)], { halfMs: 1, testMs: 1 }, { GITHUB_ACTIONS: 'true' }, 9000);
  assert.equal(r.returned, undefined);
});

test('a title with a pipe and a backtick stays one row of two cells in the GitHub table', () => {
  const odd = { ...at('/x/a', 1, 'expected', 3000), titlePath: () => ['', 'chrome', 'f', 'a | b `c`'] };
  const dir = mkdtempSync(join(tmpdir(), 'gh-'));
  const summary = join(dir, 'summary.md');
  run([odd], roomy, { GITHUB_ACTIONS: 'true', GITHUB_STEP_SUMMARY: summary });
  const row = readFileSync(summary, 'utf8').split('\n').find(l => l.includes('a \' b'));
  assert.equal(row.split('|').length - 2, 2);
  assert.equal(row.includes('`c`'), false);
});

test('a run with no shard (the warn job) gets no table, no OVER and no warning; the JSON is still written', () => {
  const dir = mkdtempSync(join(tmpdir(), 'gh-'));
  const summary = join(dir, 'summary.md');
  const r = run([at('/x/a', 1, 'expected', 9000)], { halfMs: 1, testMs: 1 },
    { GITHUB_ACTIONS: 'true', E2E_RESUME: 'tok', GITHUB_STEP_SUMMARY: summary }, 9000, 'passed', null);
  assert.equal(r.lines.some(l => l.startsWith('e2e OVER') || l.startsWith('::warning')), false);
  assert.equal(existsSync(summary), false);
  assert.equal(existsSync(join(r.dir, 'test-results/durations.json')), true);
});

test('a ceiling file that lacks a key says so, warns of nothing, and does not fail the run', () => {
  for (const budget of [{ halfMs: 1 }, { testMs: 1 }, { halfMs: '1', testMs: 1 }]) {
    const r = run([at('/x/a', 1, 'expected', 9000)], budget, {}, 9000);
    assert.equal(r.lines.includes('e2e: time-budget.json lacks halfMs/testMs'), true);
    assert.equal(r.lines.some(l => l.startsWith('e2e OVER')), false);
    assert.equal(r.returned, undefined);
  }
});
