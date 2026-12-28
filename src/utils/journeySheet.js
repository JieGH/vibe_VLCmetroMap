export const SHEET_MIN_FRACTION = 0.15; // minimized: the header row, or "Arrive HH:MM · N min left" on trip
export const JOURNEY_SHEET_MIN = `calc(${SHEET_MIN_FRACTION * 100}dvh + var(--sheet-gap))`;

/** Portrait sheet height while a journey screen shows: minimized is the peek; null keeps the sheet's own medium/large height. */
export const journeySheetHeight = (size) => (size === 'min' ? JOURNEY_SHEET_MIN : null);

/** --sheet-gap (index.css) in px: how far a bottom sheet reaches down, 12 px plus the bottom safe area. */
export const sheetGap = () => {
  const root = typeof document !== 'undefined' && typeof getComputedStyle === 'function' ? document.documentElement : null;
  return (root && parseFloat(getComputedStyle(root).getPropertyValue('--sheet-gap'))) || 12;
};

/**
 * Target sheet height in px for a size, so the camera can pad for it before the sheet finishes animating.
 * Mirrors COLLAPSED_SHEET_HEIGHT / EXPANDED_SHEET_HEIGHT in StationPanel (the top safe area ignored).
 */
export const sheetPx = (size, viewportHeight) => {
  const gap = sheetGap();
  if (size === 'min') return viewportHeight * SHEET_MIN_FRACTION + gap;
  if (size === 'large') return Math.min(viewportHeight * 0.82, viewportHeight - 94 - gap) + gap; // 106 = 94 + the 12 px of the gap
  return Math.min(viewportHeight * 0.5, 400) + 60 + gap;
};
