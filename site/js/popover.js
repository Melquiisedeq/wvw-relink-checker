'use strict';
// Popover system: one popover at a time, near its trigger, closed on Escape, an outside click, or its own button.

let activePopover = null;
let activeTrigger = null;
let activeBackdrop = null;
// The page's other top-level nodes, made inert while the backdrop stands (the popover and the backdrop live in <body> beside them).
let inertBehind = [];
// Used by maps.js, declared here because closePopover runs on Escape and on
// a resize before maps.js has loaded.
let mapPollTimer = null;
// Set while a tier's maps are open: pulls at once if the last pull is a poll interval
// old, so a hidden tab does not come back showing a stale map.
let mapCatchUp = null;
// Set while a tier's maps or a popover of a match's figures (followPopover, js/stat-popovers.js) are open: takes the newer
// body at once if /api/latest (js/standings.js, peekLatest) or a late copy (js/api.js, offerLate) shows its id further along.
let mapAhead = null;
// Separate from the poll: repaints only what ages by the clock (the tick in js/maps.js, and followPopover's).
let mapTickTimer = null;
// Where the open balloon was opened from: `top`, its place in the page, and `find` when the focus goes back to another
// control than the trigger. A repaint replaces that control, so it is looked for at the close.
let openedFrom = {};
const onScreen = (top) => top >= 0 && top < window.innerHeight;
// For a control that opened the balloon by pressing its trigger (a highlights tile, js/highlights.js).
function openedBy(el, find) { openedFrom = { top: el.getBoundingClientRect().top + window.scrollY, find }; }

function closePopover(byClick = false, byKey = false) {
  const trigger = activeTrigger;
  // Checked before the node is removed: removal moves focus to <body>. Focus
  // already on <body> (a pick that rebuilt what held it) counts as inside,
  // except after a click on an empty part of a page the popover did not hold:
  // the click put it there.
  const bodyIsInside = !byClick || !!activeBackdrop;
  const hadFocusInside = !!activePopover && (activePopover.contains(document.activeElement) || (bodyIsInside && document.activeElement === document.body));

  // Before focus goes back: an inert trigger cannot take it.
  releasePage();
  if (activePopover) activePopover.remove();
  if (activeBackdrop) activeBackdrop.remove();
  if (trigger) {
    trigger.classList.remove('active');
    trigger.setAttribute('aria-expanded', 'false');
    if (hadFocusInside) {
      const back = openedFrom.find?.() || trigger;
      back.focus({ preventScroll: true });
      // Only on the person's close, with the place it was opened from still on screen and the control gone from it: a
      // page they scrolled away stays. Centred, clear of the sticky notice.
      if ((byClick || byKey) && onScreen(openedFrom.top - window.scrollY) && !onScreen(back.getBoundingClientRect().top)) back.scrollIntoView({ block: 'center' });
    }
  }
  activePopover = null;
  activeTrigger = null;
  activeBackdrop = null;
  stopFollowing();
  // Deferred: opening another popover right after must not find a load under it.
  if (trigger) setTimeout(() => { if (!activeTrigger && !readOwed()) peekSoon(); }, 0);
}

// Nothing asks for a newer match or repaints by the clock any more.
function stopFollowing() {
  clearInterval(mapPollTimer);
  mapPollTimer = null;
  clearInterval(mapTickTimer);
  mapTickTimer = null;
  mapCatchUp = null;
  mapAhead = null;
}

function holdPage(popover) {
  popover.setAttribute('aria-modal', 'true');
  inertBehind = [...document.body.children].filter(el => el !== popover && el !== activeBackdrop && !el.inert);
  for (const el of inertBehind) el.inert = true;
}

function releasePage() {
  for (const el of inertBehind) el.inert = false;
  inertBehind = [];
  if (activePopover) activePopover.removeAttribute('aria-modal');
}

// Gives every popover a role, a reachable focus target and a way back to the trigger.
// `render` receives the empty element; returns null when the call only toggled an open popover shut.
function openPopover(triggerEl, label, render, extraClass) {
  if (activeTrigger === triggerEl) { closePopover(); return null; }
  closePopover();

  activeTrigger = triggerEl;
  triggerEl.classList.add('active');
  triggerEl.setAttribute('aria-expanded', 'true');
  openedFrom = {};

  const popover = document.createElement('div');
  popover.className = `info-popover ${extraClass}`;
  popover.setAttribute('role', 'dialog');
  popover.setAttribute('aria-label', label);
  popover.tabIndex = -1;
  document.body.appendChild(popover);
  activePopover = popover;

  render(popover);
  positionPopover(popover, triggerEl);
  popover.focus({ preventScroll: true });
  return popover;
}

function hintLine(text) {
  const p = document.createElement('p');
  p.className = 'hint';
  p.style.margin = '0';
  p.textContent = text;
  return p;
}

function markPopoverTrigger(btn) {
  btn.setAttribute('aria-haspopup', 'dialog');
  btn.setAttribute('aria-expanded', 'false');
}

// Toggles a popover between anchored and a centered "expanded" modal with its own backdrop: the guild list by
// its button, the maps always expanded.
function setPopoverExpanded(popover, triggerEl, expand) {
  popover.classList.toggle('info-popover--expanded', expand);
  const expandBtn = popover.querySelector('.info-popover-expand');
  if (expandBtn) {
    expandBtn.innerHTML = expand ? EXPAND_ICON_COLLAPSE : EXPAND_ICON_EXPAND;
    expandBtn.setAttribute('aria-label', expand ? 'Shrink back to normal size' : 'Expand for a full-list screenshot');
    expandBtn.title = expandBtn.getAttribute('aria-label');
  }
  if (expand) {
    if (!activeBackdrop) {
      const backdrop = document.createElement('div');
      backdrop.className = 'info-popover-backdrop';
      document.body.insertBefore(backdrop, popover);
      activeBackdrop = backdrop;
      holdPage(popover);
    }
  } else {
    if (activeBackdrop) { releasePage(); activeBackdrop.remove(); activeBackdrop = null; }
    positionPopover(popover, triggerEl);
  }

  const grid = popover.querySelector('.alliance-grid');
  if (grid && popover.__allianceData) layoutAllianceGrid(grid, popover.__allianceData, expand);
}

// A press that starts inside and is released outside (selecting a guild name) lands its
// click on the common ancestor, outside the popover: it must not close it.
let pressStartedInside = false;
document.addEventListener('pointerdown', (e) => {
  pressStartedInside = !!activePopover && activePopover.contains(e.target);
}, true);
// Read and cleared in capture: a button inside that stops propagation never lets the
// click reach the bubbling listener, and a stale flag would swallow a keyboard click.
let clickFromInside = false;
document.addEventListener('click', () => {
  clickFromInside = pressStartedInside;
  pressStartedInside = false;
}, true);
document.addEventListener('click', (e) => {
  if (clickFromInside) return;
  if (activePopover && !activePopover.contains(e.target) && e.target !== activeTrigger) {
    closePopover(true);
  }
});
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') closePopover(false, true);
});

function getViewportSize() {
  if (window.visualViewport) {
    return { width: window.visualViewport.width, height: window.visualViewport.height };
  }
  return { width: window.innerWidth, height: window.innerHeight };
}

// Below the trigger when it fits, else above. One redrawn at another height (`keepSide`, set by redrawInPlace,
// js/stat-popovers.js) stays on its side, held inside the screen; once it has fitted there, only while it does or the
// other side has no room either.
function positionPopover(popover, triggerEl) {
  const rect = triggerEl.getBoundingClientRect();
  openedFrom.top ??= rect.top + window.scrollY;   // the first placing is the open
  const { width: vw, height: vh } = getViewportSize();
  const maxLeft = vw - popover.offsetWidth - 12;
  const left = Math.max(12, Math.min(rect.left, maxLeft));
  const spaceBelow = vh - rect.bottom;
  const fitsBelow = spaceBelow >= popover.offsetHeight + 12;
  const fitsAbove = rect.top >= popover.offsetHeight + 18;
  let below = fitsBelow;
  if (popover.keepSide) {
    const was = popover.isBelow;
    const [fits, fitsOther] = was ? [fitsBelow, fitsAbove] : [fitsAbove, fitsBelow];
    if (fits || popover.keepSide === 'redrawn' || !fitsOther) below = was;
    if (fits) popover.keepSide = 'fitted';
  }
  popover.isBelow = below;
  const top = below ? rect.bottom + 6 : rect.top - popover.offsetHeight - 6;
  popover.style.left = `${left}px`;
  popover.style.top = `${Math.max(12, Math.min(top, vh - popover.offsetHeight - 12))}px`;
}

function closeUnlessExpanded() {
  if (activePopover && activePopover.classList.contains('info-popover--expanded')) {
    const grid = activePopover.querySelector('.alliance-grid');
    if (grid && activePopover.__allianceData) {
      layoutAllianceGrid(grid, activePopover.__allianceData, true);
    }
    return;
  }
  closePopover();
}
// Page scroll never reaches visualViewport's scroll event, so this follows it. Not
// wired to closeUnlessExpanded: that re-runs layoutAllianceGrid, reshuffling the
// alliance columns on every scroll tick.
function repositionOnScroll() {
  if (!activePopover || !activeTrigger) return;
  if (activePopover.classList.contains('info-popover--expanded')) return; // centred, follows nothing

  // Anchor out of sight: positionPopover clamps it to the screen's edge, still readable.
  positionPopover(activePopover, activeTrigger);
}

// visualViewport resize also fires for things that are not real resizes; only a
// genuine width change (a rotation) may close a popover being read. A height change
// (the address bar going) only repositions it.
let lastViewportSize = getViewportSize();
let lastViewportScale = window.visualViewport ? window.visualViewport.scale : 1;
let lastInnerSize = { width: window.innerWidth, height: window.innerHeight };
function onViewportResize() {
  const size = getViewportSize();
  const scale = window.visualViewport ? window.visualViewport.scale : 1;
  const inner = { width: window.innerWidth, height: window.innerHeight };
  // A pinch rescales visualViewport but not the layout viewport (innerWidth/Height).
  const zoomed = scale !== lastViewportScale &&
                 Math.abs(inner.width - lastInnerSize.width) <= 2 &&
                 Math.abs(inner.height - lastInnerSize.height) <= 2;
  lastViewportScale = scale;
  lastInnerSize = inner;
  const changed = !zoomed && (Math.abs(size.width - lastViewportSize.width) > 2 ||
                              Math.abs(size.height - lastViewportSize.height) > 2);
  const widthChanged = Math.abs(size.width - lastViewportSize.width) > 2;
  lastViewportSize = size;
  if (!changed) return;
  if (widthChanged || (activePopover && activePopover.classList.contains('info-popover--expanded'))) closeUnlessExpanded();
  else repositionOnScroll();
}

window.addEventListener('scroll', repositionOnScroll, { passive: true });
window.addEventListener('resize', onViewportResize);
if (window.visualViewport) {
  window.visualViewport.addEventListener('resize', onViewportResize);
  window.visualViewport.addEventListener('scroll', repositionOnScroll);
}

