'use strict';
// LAB (never merged). The panel: which form the page uses, and what both spend. The recording and
// the counters are js/lab-replay.js; the new form's page code is js/push-data.js.

const labEl = (tag, cls, text) => {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text !== undefined) e.textContent = text;
  return e;
};
const labSave = () => { try { localStorage.setItem(LAB_KEY, JSON.stringify(labPrefs)); } catch { /* fine */ } };
const labSize = (n) => (n >= 1e6 ? (n / 1e6).toFixed(1) + ' MB' : (n / 1e3).toFixed(n < 1e4 ? 1 : 0) + ' KB');
const LAB_FORMS = { today: 'Today', new: 'New' };

let labStatusEl = null;
const labCells = {};
const labStatus = (text) => { if (labStatusEl) labStatusEl.textContent = text; };

// From labTell (js/lab-replay.js), once a version was told or lost.
function labSay(what, i, bytes) {
  const v = labVersions[i];
  const names = v.moved.join(', ');
  if (what === 'lost') {
    labStatus(`Update ${i} (${names}) was lost on the way. Wait for the next one, about 10 seconds.`);
  } else if (what === 'after') {
    labStatus(labIsNew()
      ? `Update ${i} says it follows one this page never got, so the page downloads the whole copy once (${labSize(v.size)}). Nothing is missing.`
      : `Update ${i}: the page downloads the whole copy, as always (${labSize(v.size)}), and that brings the lost one too.`);
  } else {
    labStatus(labIsNew()
      ? `Update ${i}: ${names} came inside the message (${labSize(bytes)}). Nothing to download.`
      : `Update ${i}: ${names} changed. The page downloads all ${v.held.size} matches (${labSize(v.size)}).`);
  }
  labPaint();
}

function labPaint() {
  const hours = labSpent.ms / 3600000;
  const known = labSpent.versions >= 3;   // fewer say nothing about an hour; a message lost on purpose is not in it
  for (const k of Object.keys(LAB_FORMS)) {
    const s = labSpent[k];
    labCells[k].bytes.textContent = labSize(s.bytes);
    labCells[k].asks.textContent = String(s.asks);
    labCells[k].bytesHour.textContent = known ? labSize(s.usual / hours) : '…';
    labCells[k].asksHour.textContent = known ? String(k === 'today' ? Math.round(labSpent.versions / hours) : 0) : '…';
  }
  for (const c of document.querySelectorAll('.lab-table [data-form]')) c.classList.toggle('lab-on', c.dataset.form === labPrefs.form);
  if (labIndex() === labVersions.length - 1 && labTold === labIndex()) labStatus('The recording is over. Press Restart to play it again.');
}

function labTable() {
  const table = labEl('table', 'lab-table');
  const row = (label, cell) => {
    const tr = labEl('tr');
    const th = labEl('th', null, label);
    th.scope = 'row';
    tr.append(th, ...Object.keys(LAB_FORMS).map((k) => { const td = cell(k); td.dataset.form = k; return td; }));
    table.appendChild(tr);
  };
  row('', (k) => { const th = labEl('th', null, LAB_FORMS[k]); th.scope = 'col'; labCells[k] = {}; return th; });
  for (const [name, label] of [['bytes', 'Data so far'], ['asks', 'Downloads so far'], ['bytesHour', 'Data per hour'], ['asksHour', 'Downloads per hour']]) {
    row(label, (k) => (labCells[k][name] = labEl('td', null, '…')));
  }
  return table;
}

(function labBuild() {
  if (!labLive) return;
  const root = labEl('div', 'lab-panel');
  root.addEventListener('click', (e) => e.stopPropagation());
  // The map's window marks the rest of <body> inert: a press on the panel would fall through and close it.
  new MutationObserver(() => { if (root.inert) root.inert = false; }).observe(root, { attributes: true, attributeFilter: ['inert'] });
  const body = labEl('div', 'lab-body');
  body.id = 'lab-body';
  const head = labEl('div', 'lab-head');
  head.append(labEl('strong', null, 'Lab'), labEl('span', 'lab-muted', ' · how new scores reach this page'));
  const time = (t) => new Date(t).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  const last = labVersions[labVersions.length - 1].t;
  const played = labEl('p', 'lab-note', `Playing a real recording, ${new Date(LAB_REC.t0).toLocaleDateString([], { day: 'numeric', month: 'short' })}, `
    + `${time(LAB_REC.t0)} to ${time(last)}. The scores should look the same either way.`);

  const pick = labEl('fieldset', 'lab-radios');
  pick.appendChild(labEl('legend', 'lab-sr-legend', 'How new scores arrive'));
  const hint = labEl('p', 'lab-note');
  const hints = {
    today: 'Today: a message says something changed, then the page downloads all the matches.',
    new: 'New: the message itself brings the matches that changed.'
  };
  hint.textContent = hints[labPrefs.form];
  for (const [k, text] of Object.entries(LAB_FORMS)) {
    const l = labEl('label');
    const r = labEl('input');
    r.type = 'radio';
    r.name = 'lab-form';
    r.value = k;
    r.checked = labPrefs.form === k;
    r.addEventListener('change', () => {
      labPrefs.form = k;
      labSave();
      hint.textContent = hints[k];
      labStatus('Switched. It starts with the next update.');
      labPaint();
      // The form is the socket's own: another one is opened, as on showing the tab.
      if (pushSocket) { pushClose(); pushOpen(); }
    });
    l.append(r, ` ${text}`);
    pick.appendChild(l);
  }

  const button = (label, run) => {
    const b = labEl('button', 'lab-btn', label);
    b.type = 'button';
    b.addEventListener('click', run);
    return b;
  };
  const buttons = labEl('div', 'lab-buttons');
  buttons.append(
    button('Drop one message', () => { labDrop = true; labStatus('The next message will be lost on the way…'); }),
    button('Restart', () => { labSave(); location.reload(); })
  );
  labStatusEl = labEl('p', 'lab-status', 'Waiting for the first update…');
  labStatusEl.setAttribute('role', 'status');
  body.append(head, played, pick, hint, labTable(),
    labEl('p', 'lab-note', 'Both columns count all the time, whichever is on. Opening the page costs the same in both and is left out.'),
    buttons, labStatusEl);

  const toggle = labEl('button', 'lab-toggle');
  toggle.type = 'button';
  toggle.setAttribute('aria-controls', 'lab-body');
  const show = () => {
    body.hidden = !labPrefs.open;
    toggle.setAttribute('aria-expanded', String(labPrefs.open));
    toggle.textContent = labPrefs.open ? 'Lab ×' : 'Lab';
  };
  toggle.addEventListener('click', () => { labPrefs.open = !labPrefs.open; labSave(); show(); });
  root.append(body, toggle);
  // Out of the Tab order: un-inerted, the panel would be a way out of the map window's focus trap.
  for (const c of root.querySelectorAll('button, input')) c.tabIndex = -1;
  document.body.appendChild(root);
  show();
  labPaint();
})();
