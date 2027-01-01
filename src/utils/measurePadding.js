import { panelAwarePadding, restingSheetRect } from './mapCamera';
import { MOBILE_BREAKPOINT_PX, OPEN_MENU } from './layout';

// Measures the real sheet, the open menu and the search bar, then asks the pure usableArea rule (mapCamera) for the
// padding that centres a selected stop in what is left. The sheet's resting position comes from its
// layout offsets, so the slide-in animation cannot skew it.
export const measurePadding = (map, { hasPanel } = {}) => {
  const container = map?.getContainer();
  const containerRect = container ? container.getBoundingClientRect() : undefined;
  const searchBarRect = (document.querySelector('.search-bar-container') ?? document.querySelector('.quick-access'))?.getBoundingClientRect(); // the open search, else the quick buttons
  const panel = document.querySelector('.station-panel, .bus-stop-board');

  const sheetRect = panel
    ? restingSheetRect({
        rect: panel.getBoundingClientRect(),
        offsetParentRect: panel.offsetParent?.getBoundingClientRect(),
        offsetTop: panel.offsetTop,
        offsetLeft: panel.offsetLeft,
      })
    : undefined;

  // The open menu beside the map (not the bottom sheet at 768 px and below) takes its place from the left.
  // Decided from the open state and the resting place, so a closing menu counts for nothing at once.
  const menu = document.querySelector(OPEN_MENU);
  const menuRest = menu && window.innerWidth > MOBILE_BREAKPOINT_PX ? restingSheetRect({
    rect: menu.getBoundingClientRect(),
    offsetParentRect: menu.offsetParent?.getBoundingClientRect(),
    offsetTop: menu.offsetTop,
    offsetLeft: menu.offsetLeft,
  }) : undefined;

  return panelAwarePadding({
    containerRect,
    searchBarRect,
    sheetRect,
    menuRect: menuRest && { right: menuRest.left + menu.offsetWidth },
    hasPanel: hasPanel ?? Boolean(panel),
  });
};
