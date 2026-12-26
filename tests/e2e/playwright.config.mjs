// Playwright Test for the page in site/. The site has no dependencies; these
// tests have three (Playwright Test, monocart-coverage-reports, @axe-core/playwright), kept here, away from what is published.
//
//   cd tests/e2e && npm ci --ignore-scripts && npx playwright test
//
// No browser is downloaded. CHROME names the executable to drive; without it,
// the installed Google Chrome (channel 'chrome', which is what CI uses).
import { defineConfig } from '@playwright/test';

const executable = process.env.CHROME || '';
const CI = !!process.env.CI;

export default defineConfig({
  testDir: '.',
  testMatch: '**/*.spec.mjs',
  outputDir: 'test-results',
  fullyParallel: true,
  forbidOnly: CI,
  // Three. Re-measure when the suite grows.
  // One when recording: the live reads happen once, in order (support/record.mjs).
  workers: process.env.RECORD ? 1 : 3,
  globalSetup: './support/record.mjs',
  // On CI a big red stops early, with the e2e FAIL lines printed, instead of
  // GitHub cancelling the job with none. CI runs a quarter of the suite per job (--shard,
  // in checks.yml), so globalTimeout is one part's: it stays under that job's
  // timeout-minutes, with room for the setup and the trace upload.
  maxFailures: CI ? 10 : 0,
  globalTimeout: CI ? 14 * 60 * 1000 : 0,
  // Only on CI, and only the test that failed; a pass on the retry is a
  // warning there (support/summary.mjs), never silence.
  retries: CI ? 1 : 0,
  reporter: [
    ['dot'],
    ['json', { outputFile: 'test-results/results.json' }],
    ['./support/summary.mjs'],
  ],
  use: {
    trace: 'on-first-retry',
    ...(executable ? { launchOptions: { executablePath: executable } } : { channel: 'chrome' }),
  },
});
