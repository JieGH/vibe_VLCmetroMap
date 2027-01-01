export const SHEET_MIN_FRACTION = 0.15; // minimized: the header row, or "Arrive HH:MM · N min left" on trip
export const JOURNEY_SHEET_MIN = `calc(${SHEET_MIN_FRACTION * 100}dvh + var(--sheet-gap))`;

/** Portrait sheet height while a journey screen shows: minimized is the peek; null keeps the sheet's own medium/large height. */
export const journeySheetHeight = (size) => (size === 'min' ? JOURNEY_SHEET_MIN : null);

const EDGE_GAP_PX = 12; // the part of --sheet-gap that is not the safe area
const SHEET_TOP_PX = 128; // --sheet-top without a safe area
let probe;

/** A registered length of index.css in px. */
const rootPx = (name, fallback) => {
  const root = typeof document !== 'undefined' && typeof getComputedStyle === 'function' ? document.documentElement : null;
  if (!root) return fallback;
  let px = parseFloat(getComputedStyle(root).getPropertyValue(name));
  // Without @property (Safari < 16.4, Chrome < 85) the root gives the calc() text. A hidden element's padding comes
  // back in px, and it is display:none, so a drag move still costs no layout.
  if (Number.isNaN(px)) {
    probe ??= document.createElement('div');
    probe.style.cssText = `display:none;padding-bottom:var(${name})`;
    if (!probe.isConnected) root.append(probe);
    px = parseFloat(getComputedStyle(probe).paddingBottom);
  }
  return px || fallback;
};

/** --sheet-gap in px: how far a bottom sheet reaches down, 12 px plus the bottom safe area. */
export const sheetGap = () => rootPx('--sheet-gap', EDGE_GAP_PX);

/** The bottom safe area in px. */
export const safeBottomPx = () => sheetGap() - EDGE_GAP_PX;

/**
 * Target sheet height in px for a size, so the camera can pad for it before the sheet finishes animating.
 * Mirrors COLLAPSED_SHEET_HEIGHT / EXPANDED_SHEET_HEIGHT in StationPanel.
 */
export const sheetPx = (size, viewportHeight) => {
  const gap = sheetGap();
  if (size === 'min') return viewportHeight * SHEET_MIN_FRACTION + gap;
  if (size === 'large') return Math.min(viewportHeight * 0.82 + gap, viewportHeight - rootPx('--sheet-top', SHEET_TOP_PX));
  return Math.min(viewportHeight * 0.5, 400) + 60 + gap;
};
