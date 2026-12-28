import { sheetGap } from './journeySheet';

export const SIDE_PANEL_GAP_PX = 12;
const SHEET_GAP_PX = 12;
const VAR = '--side-panel-right';

/** The sheet that is really on top: the last one in the page that is not hidden (a station sheet stays mounted under the Flight Board). */
const topPanel = (root, selector) => [...root.querySelectorAll(selector)].reverse().find((el) => getComputedStyle(el).visibility !== 'hidden') || null;

/** Puts the stack's right edge 12px left of the top side panel's resting place, or clears it. Returns that panel.
 *  The value is set on the stack's parent, so what else floats beside the panel (the bus line card) reads the same number. */
export const syncSidePanelEdge = (stack, root = document) => {
  if (!stack) return null; // the dashboard has no stack
  const host = stack.parentElement;
  const el = topPanel(root, '.station-panel[data-landscape="true"]');
  if (!el) {
    host.style.removeProperty(VAR);
    return null;
  }
  // The resting place from CSS `right` and width, not the rect (the panel slides in with a transform) and not offsetLeft (it rounds).
  const right = (el.offsetParent || document.documentElement).getBoundingClientRect().right - parseFloat(getComputedStyle(el).right);
  const left = right - el.getBoundingClientRect().width;
  host.style.setProperty(VAR, `${(root.documentElement?.clientWidth ?? window.innerWidth) - left + SIDE_PANEL_GAP_PX}px`);
  return el;
};

/** Keeps the stack (a ref: it is not always mounted) beside the top side panel while it resizes, changes, appears late or goes. Returns the cleanup.
 *  With `sheet` ({ lift: refs, onSide }) the same watch also lifts those nodes over a bottom sheet with --sheet-lift (the locate button, the map credit)
 *  and tells onSide where the top sheet stands: 'portrait' (bottom), 'landscape' (side) or 'none'. A board that mounts late (a lazy chunk) is found by the same observer. */
export const watchSidePanelEdge = (stackRef, root = document, sheet = null) => {
  let panel = null;
  let top = null;
  let frame = 0;
  const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(() => { if (panel) syncSidePanelEdge(stackRef.current, root); measure(); }) : null;
  function measure() {
    const nodes = sheet?.lift.map((r) => r.current) ?? [];
    if (!top) {
      nodes.forEach((n) => n?.style.removeProperty('--sheet-lift'));
      sheet?.onSide('none');
      return;
    }
    // From the top edge down to the screen edge, less the safe area: the lifted nodes add that in their own `bottom`.
    // A bottom sheet stands on the edge (bottom 0); the Renfe train card of a wide window floats above it.
    const lift = top.getBoundingClientRect().height + (parseFloat(getComputedStyle(top).bottom) || 0) - (sheetGap() - SHEET_GAP_PX);
    const landscape = top.dataset.landscape === 'true';
    nodes.forEach((n) => (landscape ? n?.style.removeProperty('--sheet-lift') : n?.style.setProperty('--sheet-lift', `${lift.toFixed(1)}px`)));
    sheet.onSide(landscape ? 'landscape' : 'portrait');
  }
  function sync() {
    const next = syncSidePanelEdge(stackRef.current, root);
    const nextTop = sheet ? topPanel(root, '.station-panel') : null;
    if (next !== panel || nextTop !== top) {
      if (panel) ro?.unobserve(panel);
      if (top) ro?.unobserve(top);
      if (next) ro?.observe(next);
      if (nextTop) ro?.observe(nextTop);
      panel = next;
      top = nextTop;
      if (sheet) measure();
    }
  }
  const later = () => { frame ||= requestAnimationFrame(() => { frame = 0; sync(); }); };
  // Every panel is a direct child of the app. No subtree: the map changes its own nodes on every frame.
  const app = root.querySelector('.app-container') ?? root.body;
  const mo = new MutationObserver(later);
  mo.observe(app, { childList: true });
  // A panel becomes a side panel only after React has handled the resize, so the resize event alone is too early.
  const turned = new MutationObserver(later);
  turned.observe(app, { subtree: true, attributeFilter: ['data-landscape'] });
  window.addEventListener('resize', later);
  sync();
  return () => {
    cancelAnimationFrame(frame);
    mo.disconnect();
    turned.disconnect();
    ro?.disconnect();
    window.removeEventListener('resize', later);
  };
};
