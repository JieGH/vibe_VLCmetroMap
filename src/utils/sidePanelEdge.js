export const SIDE_PANEL_GAP_PX = 12;
const VAR = '--side-panel-right';

/** The side panel that is really on top: the last one in the page that is not hidden. */
const topSidePanel = (root) => {
  const panels = [...root.querySelectorAll('.station-panel[data-landscape="true"]')];
  return panels.reverse().find((el) => getComputedStyle(el).visibility !== 'hidden') || null;
};

/** Puts the stack's right edge 12px left of the top side panel's resting place, or clears it. Returns that panel.
 *  The value is set on the stack's parent, so what else floats beside the panel (the bus line card) reads the same number. */
export const syncSidePanelEdge = (stack, root = document) => {
  if (!stack) return null; // the dashboard has no stack
  const host = stack.parentElement;
  const el = topSidePanel(root);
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

/** Keeps the stack (a ref: it is not always mounted) beside the top side panel while it resizes, changes, appears late or goes. Returns the cleanup. */
export const watchSidePanelEdge = (stackRef, root = document) => {
  let panel = null;
  let frame = 0;
  const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(() => sync()) : null;
  function sync() {
    const next = syncSidePanelEdge(stackRef.current, root);
    if (next === panel) return;
    if (panel) ro?.unobserve(panel);
    if (next) ro?.observe(next);
    panel = next;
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
