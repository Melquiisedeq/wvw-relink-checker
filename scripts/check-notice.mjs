#!/usr/bin/env node
// Did the teams notice happen for the last relink?
//
// The relink tab of this project's sheet holds "window:published" in A1 (the relink
// the notice last fired for, and when), and the API holds teamAssignment (the next
// relink). In a healthy month they are one cycle apart; two cycles apart means a
// relink went by with no notice.
//
// That can only be asked once a month, so A2 holds a heartbeat: the trigger stamps
// the time there first, on every run, in and out of the window. The heartbeat asks
// whether the script RUNS (a deleted trigger, a locked account or a lapsed
// authorisation leaves no log and no email; a script that runs and fails is emailed
// by Apps Script), the gap whether a run produced the notice.
//
// Run it by hand:  node scripts/check-notice.mjs
// main() takes the fetch, the sleep and the clock, so the unit test answers without a network.

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { escape, strip, makeFetchText } from './workflow-text.mjs';

export const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
export const API = 'https://api.guildwars2.com/v2';

// Read out of js/config.js rather than repeated: the page and this check
// have to be looking at the same cell.
const SHEET_URL_LINE = /const RELINK_SHEET_URL\s*=\s*\n?\s*`([^`]+)`/;
// Must match RELINK_STATE_RE in js/relink.js: what the page will accept is what
// counts as the notice having fired.
const STATE_CELL = /^"?([0-9]{1,12}):([0-9]{1,12})"?$/;

// One relink cycle is a month, so one is about thirty days and two about sixty;
// forty-five sits between them.
export const MAX_GAP_SECONDS = 45 * 24 * 60 * 60;

// The heartbeat: one epoch in A2, as strict as the state cell: the sheet is world-readable.
const HEARTBEAT_CELL = /^"?([0-9]{1,12})"?$/;

// The trigger ticks every 5 minutes. Not tighter: GitHub's schedule decides how fast a dead one is
// caught, and a tighter limit only fails on Apps Script jitter and ticks skipped under quota.
export const MAX_SILENCE_SECONDS = 3 * 60 * 60;

// How long a missed window keeps failing after the relink it lost. By then that month's notice is
// gone, so it only tells somebody: long enough for two scheduled runs, so one failing for another
// reason does not swallow it. A dead trigger keeps failing through the heartbeat.
export const MISSED_ALARM_SECONDS = 36 * 60 * 60;

const pad = (n, width = 2) => String(n).padStart(width, '0');

export function iso(epoch) {
  const d = new Date(epoch * 1000);
  return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}T${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}:${pad(d.getUTCSeconds())}Z`;
}

const first = (text, n) => Array.from(text).slice(0, n).join('');

// The relink cell's CSV export, as js/config.js builds it: each `${NAME}` of the template is looked
// up, so a renamed constant fails here instead of checking the wrong sheet. Null when unreadable.
export function sheetUrl(root = ROOT) {
  const config = fs.readFileSync(path.join(root, 'site', 'js', 'config.js'), 'utf8');
  const found = SHEET_URL_LINE.exec(config);
  if (!found) return null;
  let url = found[1];
  for (const [, name] of url.matchAll(/\$\{([A-Z_]+)\}/g)) {
    const value = new RegExp(`const ${name}\\s*=\\s*'([^']+)'`).exec(config);
    if (!value) return null;
    url = url.split(`\${${name}}`).join(value[1]);
  }
  return url;
}

// "2025-11-23T12:00:00Z" in epoch seconds, or null for a date that is not one. Months, days and
// hours may have one digit, as the timer's own format allows; the timestamp is UTC.
export function parseTimestamp(text) {
  const m = /^([0-9]{4})-([0-9]{1,2})-([0-9]{1,2})T([0-9]{1,2}):([0-9]{1,2}):([0-9]{1,2})Z$/.exec(text);
  if (!m) return null;
  const [year, month, day, hour, minute, second] = m.slice(1).map(Number);
  if (year < 1 || hour > 23 || minute > 59 || second > 61) return null;
  const d = new Date(0);
  d.setUTCFullYear(year, month - 1, day);
  if (d.getUTCMonth() !== month - 1) return null; // a day or a month out of range rolls into another month
  return d.getTime() / 1000 + hour * 3600 + minute * 60 + second;
}

// The NA teamAssignment, in epoch seconds: [seconds, null] or [null, error].
export async function nextRelink(fetchText) {
  const [body, error] = await fetchText(`${API}/wvw/timers/teamAssignment`);
  if (error) return [null, error];
  const found = /"na"\s*:\s*"([0-9TZ:-]+)"/.exec(body);
  if (!found) return [null, 'no readable na field'];
  const epoch = parseTimestamp(found[1]);
  return epoch === null ? [null, `"${found[1]}" is not a date like 2026-01-31T12:00:00Z`] : [epoch, null];
}

// The A2 of the same tab, from the page's own URL. Null when that URL no longer asks for one cell:
// the page would then be reading a range with two rows.
export function heartbeatUrl(pageUrl) {
  if (!pageUrl.includes('range=A1:A1')) return null;
  return pageUrl.split('range=A1:A1').join('range=A2:A2');
}

// True means something is wrong. The rest of the check still runs: a dead trigger and a missed
// window are cause and effect, and one email shows both.
export async function checkHeartbeat(fetchText, pageUrl, now, out) {
  const url = heartbeatUrl(pageUrl);
  if (url === null) {
    out.push('::error::RELINK_SHEET_URL in js/config.js no longer asks for range=A1:A1, so the heartbeat cell beside it cannot be found. '
      + 'That range is not tidiness: without it the heartbeat row lands inside what the page reads, and the page refuses a body with two '
      + 'rows in it. Put it back, or teach this check where the heartbeat moved to.');
    return true;
  }

  const [body, error] = await fetchText(url);
  if (error) {
    out.push(`::error::The heartbeat cell did not answer (${escape(error)}). The state cell beside it answered a moment ago, `
      + 'so this is something about that one cell rather than the sheet being down.');
    return true;
  }

  const found = HEARTBEAT_CELL.exec(strip(body));
  if (!found) {
    const shown = first(strip(body), 80) || '(empty)';
    out.push(`::error::The heartbeat cell holds no timestamp. It holds: ${escape(shown)}. Something other than relinkTick wrote over it.`);
    return true;
  }

  const beat = Number(found[1]);
  const age = now - beat;
  out.push(`last tick      ${iso(beat)}, ${Math.floor(age / 60)} min ago`);
  if (age <= MAX_SILENCE_SECONDS) return false;

  out.push('');
  out.push(`::error::The Apps Script trigger has not run for ${Math.floor(age / 60)} minutes and is supposed to run every 5. `
    + 'It stamps that cell before it does anything else, so this is not the API failing, not the threshold '
    + 'refusing to trip and not the sheet being unwritable - it is the trigger itself not firing. A deleted trigger, a locked account, an '
    + 'authorisation that lapsed, or a project Google disabled: none of those produce an execution, a log or an email, and this cell is the '
    + 'only place any of them shows. Open the Apps Script project for the account that owns the sheet and look at Triggers, then Executions.');
  return true;
}

export async function main({ fetchFn = fetch, sleep, now = () => Date.now(), root = ROOT } = {}) {
  const fetchText = makeFetchText({ fetchFn, sleep, userAgent: 'wvwrelink-notice-check' });
  const out = [];
  const clock = Math.floor(now() / 1000);
  out.push(`read at        ${iso(clock)}`);

  const url = sheetUrl(root);
  if (url && url.includes('PASTE')) {
    out.push('::error::RELINK_SHEET_ID in js/config.js still holds PASTE, not a spreadsheet id, so the page has no cell to read.');
    return { code: 1, out };
  }
  if (url === null) {
    out.push('::error::RELINK_SHEET_URL or RELINK_SHEET_ID could not be read out of js/config.js, so this cannot tell which cell the page is '
      + 'looking at. One of the two was renamed; this check has to be taught the new name.');
    return { code: 1, out };
  }

  const [assignNa, assignError] = await nextRelink(fetchText);
  if (assignError) {
    out.push(`::error::The teamAssignment timer did not answer (${escape(assignError)}), so there is nothing to measure the notice against. `
      + 'This is about the API, not about the notice.');
    return { code: 1, out };
  }
  out.push(`next relink    ${iso(assignNa)}`);

  const [body, error] = await fetchText(url);
  if (error) {
    out.push(`::error::The relink tab of the sheet did not answer (${escape(error)}). The page reads that same cell, so while this is true `
      + 'the notice cannot appear at all.');
    // 401 and 403 mean the sheet is not published, not that it is broken.
    // The Apps Script that writes the cell runs as the owner and works
    // either way, so only the reader ever sees this failure.
    if (error.includes('HTTP 401') || error.includes('HTTP 403')) {
      out.push('::error::That is an authorisation failure, not a missing cell: the spreadsheet is not shared. Set it to "anyone with '
        + 'the link" as VIEWER - never Editor, since whoever can write that cell decides what the page tells people about their teams.');
    }
    return { code: 1, out };
  }

  const found = STATE_CELL.exec(strip(body));
  if (!found) {
    const shown = first(strip(body), 80) || '(empty)';
    out.push(`::error::The relink cell does not hold two integers separated by a colon. It holds: ${escape(shown)}. The page refuses anything else, `
      + 'so while this is true the notice cannot appear.');
    // The gviz export does not 404 a tab that is not there - it serves the
    // first sheet instead. The likeliest cause looks like data, not like an
    // error, so it is named before anybody hunts through the Apps Script.
    out.push('::error::If that looks like the kills history, the tab named in RELINK_SHEET_URL does not exist under that name: the CSV export '
      + 'answers with the first sheet rather than failing. Otherwise check what the Apps Script trigger is writing.');
    return { code: 1, out };
  }

  const window = Number(found[1]);
  const published = Number(found[2]);
  if (published) {
    out.push(`last notice    ${iso(published)}, for the relink of ${iso(window)}`);
  } else {
    // "nothing yet", not "never": the cell holds only the window it is about,
    // so a new window resets this to 0 and the earlier months are not in it.
    out.push('last notice    nothing for this window yet');
  }

  // Asked after the state cell so that the sharing diagnosis above gets first
  // word on an unreachable sheet, and before the reasoning below so that a
  // dead trigger is named before the month it is about to cost.
  const beatBad = await checkHeartbeat(fetchText, url, clock, out);

  // Nothing has fired yet. There is no earlier timestamp to measure from, so
  // the only thing that can be said is whether a relink has gone by: `window`
  // is written by the trigger the first time it runs inside a window, so a
  // zero published with a window already in the past means that window
  // produced nothing.
  if (!published) {
    if (window && window < clock) {
      const missedFor = clock - window;
      if (missedFor <= MISSED_ALARM_SECONDS) {
        out.push('');
        out.push(`::error::The relink of ${iso(window)} has gone by and the notice never fired for it. This is a bug, not a quiet month: `
          + 'the trigger was watching, so either the threshold never tripped or the assignment was published outside the '
          + 'window it watches. Check the Apps Script executions for that account.');
        return { code: 1, out };
      }
      // Past the alarm window: said plainly and without failing, since
      // the month is gone and the next window rewrites this cell. See
      // MISSED_ALARM_SECONDS.
      out.push('');
      out.push(`The relink of ${iso(window)} went by with no notice, ${Math.floor(missedFor / 86400)} days ago - reported at the time, `
        + 'and nothing can be done about that month now. The next window starts clean.');
      return { code: beatBad ? 1 : 0, out };
    }
    out.push('');
    // Deliberately not "the notice has never fired": the cell only ever
    // holds the window it is currently about, so "never" would be wrong
    // from the second month onward.
    if (window) {
      out.push(`Nothing published for the relink of ${iso(window)} yet, which is the normal state until the table moves. `
        + 'No relink has gone by unannounced.');
    } else {
      out.push('No window is being watched yet - run relinkSetup() once.');
    }
    return { code: beatBad ? 1 : 0, out };
  }

  const gap = assignNa - window;
  out.push('');
  out.push(`${Math.floor(gap / 86400)} days between the relink the notice last fired for and the next one.`);

  if (gap > MAX_GAP_SECONDS) {
    out.push(`::error::A relink has gone by without the teams notice appearing. It last fired for the relink of ${iso(window)} and the next is `
      + `${iso(assignNa)} - that is ${Math.floor(gap / 86400)} days, so at least one whole window was missed. `
      + 'This is a bug, not a quiet month. Start at the Apps Script executions for the account that owns the sheet: a stopped '
      + 'trigger is the most likely cause and it stops silently.');
    return { code: 1, out };
  }

  out.push('The notice fired for the most recent relink.');
  return { code: beatBad ? 1 : 0, out };
}

if (process.argv[1] && import.meta.url === pathToFileURL(fs.realpathSync(process.argv[1])).href) {
  const { out, code } = await main();
  for (const line of out) console.log(line);
  process.exitCode = code;
}
