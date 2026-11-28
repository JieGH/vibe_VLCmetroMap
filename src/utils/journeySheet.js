export const JOURNEY_SHEET_HALF = '45dvh';
export const JOURNEY_SHEET_PEEK = '15dvh'; // the header plus "Arrive HH:MM · N min left"

/**
 * Portrait sheet height for a journey screen, or null to keep the sheet's own height: the Journey Option list
 * stays at the expanded height the sheet already has.
 */
export const journeySheetHeight = ({ view, peek }) => {
  if (view === 'trip') return peek ? JOURNEY_SHEET_PEEK : JOURNEY_SHEET_HALF;
  if (view === 'detail') return JOURNEY_SHEET_HALF;
  return null;
};
