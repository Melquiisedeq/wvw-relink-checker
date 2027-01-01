'use strict';
// LAB (never merged): made-up counts by tier, since the server does not keep them yet, and the choice of drawing
// (the strip on top of the captures window, labCaptures in js/captures.js).
const LAB_KEY = 'wvw-lab-222-11';
const labPrefs = { cap: '7', week: 'full' };
try { Object.assign(labPrefs, JSON.parse(localStorage.getItem(LAB_KEY) || '{}')); } catch { /* the defaults */ }
function labSave() { try { localStorage.setItem(LAB_KEY, JSON.stringify(labPrefs)); } catch { /* fine */ } }

const LAB_PAYS = { camp: [2, 10, 15, 25], tower: [25, 125, 200, 250], keep: [100, 200, 400, 500], castle: [200, 250, 300, 400] };
const LAB_WEEK = { camp: [2620, 114, 50, 27], tower: [497, 81, 35, 39], keep: [160, 47, 14, 14], castle: [10, 1, 1, 1] };
function labCount(match) {
  const tiers = {}, types = {}, points = { red: 0, blue: 0, green: 0 }, flips = { red: 0, blue: 0, green: 0 };
  TAKEN_TYPES.forEach((t, ti) => {
    tiers[t] = {}; types[t] = {};
    COLORS.forEach((c, ci) => {
      const seed = match.id.split('').reduce((n, ch) => n * 31 + ch.charCodeAt(0), 7 + ci * 101 + ti * 17);
      tiers[t][c] = LAB_WEEK[t].map((n, k) => Math.round(n * (labPrefs.week === 'day' ? .13 : 1) * (.72 + ((seed * (k * 13 + 7)) % 97) / 97 * .56)));
      types[t][c] = tiers[t][c].reduce((a, b) => a + b, 0);
      flips[c] += types[t][c];
      tiers[t][c].forEach((n, k) => { points[c] += n * LAB_PAYS[t][k]; });
    });
  });
  return { tiers, types, points, flips, maps: {}, by: {} };
}
latestTakenFor = (m) => (m ? { at: Date.now() / 1000, taken: labCount(m) } : null);
