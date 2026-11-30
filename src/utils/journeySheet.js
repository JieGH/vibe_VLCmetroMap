export const SHEET_MIN_FRACTION = 0.15; // minimized: the header row, or "Arrive HH:MM · N min left" on trip
export const JOURNEY_SHEET_MIN = `${SHEET_MIN_FRACTION * 100}dvh`;

/** Portrait sheet height while a journey screen shows: minimized is the peek; null keeps the sheet's own medium/large height. */
export const journeySheetHeight = (size) => (size === 'min' ? JOURNEY_SHEET_MIN : null);

/**
 * Target sheet height in px for a size, so the camera can pad for it before the sheet finishes animating.
 * medium and large mirror COLLAPSED_SHEET_HEIGHT / EXPANDED_SHEET_HEIGHT in StationPanel (safe-area insets ignored).
 */
export const sheetPx = (size, viewportHeight) => {
  if (size === 'min') return viewportHeight * SHEET_MIN_FRACTION;
  if (size === 'large') return Math.min(viewportHeight * 0.82, viewportHeight - 106);
  return Math.min(viewportHeight * 0.5, 400) + 60;
};
