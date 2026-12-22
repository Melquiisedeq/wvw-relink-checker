// The scripts of index.html, by what the page does without each (fault-parts.spec.mjs): one it needs makes it
// say to reload; one of QUIET it works without, without a word. tests/unit/e2e/parts.test.mjs holds the two
// lists to the scripts index.html loads.
export const NEEDED = ['config', 'dom', 'api', 'relink', 'sheet', 'popover', 'guilds-popover', 'popover-parts',
  'stat-popovers', 'standings', 'maps-early', 'panels', 'search', 'boot'];
export const QUIET = ['region', 'wvw-static', 'lab-recording', 'lab-replay', 'push-data', 'lab'];   // LAB (never merged): the last four
