// From this width a window can have the side panel (a right-hand rail) instead of the bottom sheet.
export const LANDSCAPE_BREAKPOINT_PX = 820;

// At or below this width, Sidebar renders as a bottom sheet card instead of
// the left-hand rail.
export const MOBILE_BREAKPOINT_PX = 768;

// A phone turned sideways: wider than MOBILE_BREAKPOINT_PX and at most this high. index.css has the same
// numbers in `@media (min-width: 769px) and (max-height: 500px)` (a test in layout.test.js ties them).
export const SIDEWAYS_MAX_HEIGHT_PX = 500;
export const isSidewaysPhone = (w, h) => w > MOBILE_BREAKPOINT_PX && h <= SIDEWAYS_MAX_HEIGHT_PX;
/** The side panel is used from 820 px wide, and on a sideways phone from 769 px. */
export const hasSidePanel = (w, h) => w >= LANDSCAPE_BREAKPOINT_PX || isSidewaysPhone(w, h);
/** An open menu would cover the panel (or push the top bar to almost nothing) in these windows. */
export const menuCoversPanel = (w, h) => w < LANDSCAPE_BREAKPOINT_PX || isSidewaysPhone(w, h);
export const currentWindow = () => (typeof window === 'undefined' ? [0, 0] : [window.innerWidth, window.innerHeight]);

// The menu while it is open: a closed one is only moved out of sight.
export const OPEN_MENU = '.sidebar:not(.collapsed)';

// The side panel: one place for the position, height and width of
// Station, Bus Stop, Renfe Station and Flight/Status boards. `wide` is the "Todo" tab.
const SIDE_PANEL_HEIGHT = 'calc(100dvh - 100px - env(safe-area-inset-top, 0px))';
// top clears the search bar's row (top:30, height 52px); starting level with it let the panel paint
// over the theme and dashboard-mode buttons and made them unclickable.
export function sidePanelStyle({ isExpanded, wide = false, sideways = false }) {
  if (sideways) {
    // Full height beside the top bar, expanded or not. --top-bar-width is measured by App; --side-panel-top is lowered
    // by CSS while the menu is open, so the panel never covers the bar. Width: what is left beside the bar, at most 400px.
    return {
      top: 'var(--side-panel-top, calc(12px + env(safe-area-inset-top, 0px)))',
      bottom: 'calc(12px + env(safe-area-inset-bottom, 0px))',
      right: 'calc(12px + env(safe-area-inset-right, 0px))',
      width: 'min(400px, calc(100vw - var(--bar-left-collapsed) - var(--top-bar-width, 0px) - 24px - env(safe-area-inset-right, 0px)))',
      transition: 'all 0.36s cubic-bezier(0.32, 0.72, 0, 1)',
    };
  }
  let width = 'min(380px, 34vw)';
  if (wide) width = isExpanded ? 'min(820px, 68vw)' : 'min(680px, 55vw)';
  else if (isExpanded) width = 'min(35rem, 68vw)'; // rem: grows with the Font size
  return {
    top: 'calc(84px + env(safe-area-inset-top, 0px))',
    right: 16,
    maxHeight: SIDE_PANEL_HEIGHT,
    height: isExpanded ? SIDE_PANEL_HEIGHT : 'auto',
    width,
    transition: 'all 0.36s cubic-bezier(0.32, 0.72, 0, 1)',
  };
}
