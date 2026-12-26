// Below this width, the Station panel docks to the bottom sheet instead of a
// right-hand rail (StationPanel's own useIsLandscape) — MapView needs the same
// number to compute how much of the map that panel actually covers, so a
// focused Station centers in the space still visible above or beside it
// rather than behind it.
export const LANDSCAPE_BREAKPOINT_PX = 820;

// At or below this width, Sidebar renders as a bottom sheet card instead of
// the left-hand rail.
export const MOBILE_BREAKPOINT_PX = 768;

// The menu while it is open: a closed one is only moved out of sight.
export const OPEN_MENU = '.sidebar:not(.collapsed)';

// The side panel: one place for the position, height and width of
// Station, Bus Stop, Renfe Station and Flight/Status boards. `wide` is the "Todo" tab.
const SIDE_PANEL_HEIGHT = 'calc(100dvh - 100px - env(safe-area-inset-top, 0px))';
// top clears the search bar's row (top:30, height 52px); starting level with it let the panel paint
// over the theme and dashboard-mode buttons and made them unclickable.
export function sidePanelStyle({ isExpanded, wide = false }) {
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
