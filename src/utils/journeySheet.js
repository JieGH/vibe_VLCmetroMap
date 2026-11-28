export const SHEET_HALF_FRACTION = 0.45;
export const SHEET_PEEK_FRACTION = 0.15; // the header plus "Arrive HH:MM · N min left"
export const JOURNEY_SHEET_HALF = `${SHEET_HALF_FRACTION * 100}dvh`;
export const JOURNEY_SHEET_PEEK = `${SHEET_PEEK_FRACTION * 100}dvh`;

/**
 * Portrait sheet height for a journey screen, or null to keep the sheet's own height: the Journey Option list
 * stays at the expanded height the sheet already has.
 */
export const journeySheetHeight = ({ view, peek }) => {
  if (view === 'trip') return peek ? JOURNEY_SHEET_PEEK : JOURNEY_SHEET_HALF;
  if (view === 'detail') return JOURNEY_SHEET_HALF;
  return null;
};
