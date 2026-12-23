// What the checks share: the log's text, the retried request and a few helpers.
//
// Text from the game's API or the spreadsheets is written by strangers: a newline
// followed by "::" in it would start a second command in the log, so everything that
// goes after "::error::" passes through escape().
import { setTimeout as pause } from 'node:timers/promises';

export function escape(text) {
  return String(text).replace(/%/g, '%25').replace(/\r/g, '%0D').replace(/\n/g, '%0A');
}

// Something is there: an empty list, object or string counts as nothing, as 0 and null do.
export function filled(value) {
  if (Array.isArray(value)) return value.length > 0;
  if (value && typeof value === 'object') return Object.keys(value).length > 0;
  return Boolean(value);
}

// `key in value` for a parsed object: false for anything that is not one.
export function has(value, key) {
  return value !== null && typeof value === 'object' && !Array.isArray(value) && Object.hasOwn(value, key);
}

export const isObject = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);

// "TypeError: fetch failed (ENOTFOUND)": what went wrong, with the cause fetch hides in it.
export function describe(error) {
  const cause = error && error.cause;
  const why = cause && (cause.code || cause.message);
  return `${error && error.name}: ${error && error.message}${why ? ` (${why})` : ''}`;
}

// Trims what \s matches, except that a BOM stays (a cell that starts with one is wrong) and the separators
// \x1c-\x1f and \x85 go. Walked from both ends: a regex over the ends is quadratic on a long run of spaces inside.
const isSpace = (c) => c !== '\ufeff' && /[\s\x1c-\x1f\x85]/.test(c);
export function strip(text) {
  const s = String(text);
  let start = 0;
  let end = s.length;
  while (start < end && isSpace(s[start])) start++;
  while (end > start && isSpace(s[end - 1])) end--;
  return s.slice(start, end);
}

// The text of a body with a leading BOM kept and bad bytes replaced: the cells are judged as they came, and a BOM is not whitespace.
export const decode = (bytes) => new TextDecoder('utf-8', { ignoreBOM: true }).decode(bytes);

// The one retried request of the checks: up to 3 attempts 5 seconds apart, 30 seconds each, any status outside 2xx
// retried. get(url) answers [value, null], value being what read(res) gave, or [null, "HTTP 403 after 3 attempts"].
// A read that throws { why } words its own failure.
export function makeGet({ fetchFn = fetch, sleep = (s) => pause(s * 1000), userAgent = 'wvwrelink-health-check' } = {}) {
  return async function get(url, { method = 'GET', read = (res) => res.json() } = {}) {
    let last = null;
    for (let attempt = 0; attempt < 3; attempt++) {
      if (attempt) await sleep(5);
      try {
        const res = await fetchFn(url, { method, headers: { 'User-Agent': userAgent }, signal: AbortSignal.timeout(30000) });
        if (!res.ok) {
          last = `HTTP ${res.status}`;
          await res.body?.cancel();
          continue;
        }
        return [await read(res), null];
      } catch (error) { // timeout, DNS, truncated body, what read refuses
        last = error?.why ?? describe(error);
      }
    }
    return [null, `${last} after 3 attempts`];
  };
}

// GET a url as text, retried: [text, error].
export function makeFetchText(deps) {
  const get = makeGet(deps);
  return (url) => get(url, { read: async (res) => decode(await res.arrayBuffer()) });
}
