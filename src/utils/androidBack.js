// What the Android system back button does, as a pure decision. The first
// open layer wins, top-most first, so back peels the interface one layer at a
// time and only sends the app to the background when nothing is left to close.
export const BACK_PRIORITY = [
  ['reportsAskOpen', 'close-reports-ask'], // no answer: asked again next start
  ['rationaleOpen', 'decline-rationale'], // z-index 3000
  ['feedbackOpen', 'close-feedback'],
  ['whatsNewOpen', 'close-whats-new'],
  ['updateOpen', 'close-update'],
  ['downloadOpen', 'close-download'],
  ['aboutOpen', 'close-about'],
  ['welcomeVisible', 'dismiss-welcome'], // web only, where there is no Back button
  ['dashboardMode', 'exit-dashboard'],
  ['searchFocused', 'close-search'],
  ['statusPanelOpen', 'close-status-panel'], // a sheet like the Flight Board, above the menu, under the search and the dialogs
  ['sidebarOpen', 'close-sidebar'],
  // The Flight Board is a sheet like the others, drawn over them: the menu, search, status sheet and dialogs are above it. It peels its own
  // inner layers (open flight, then search) before this closes it, so one Back never skips one.
  ['flightBoardOpen', 'close-flight-board'],
  ['busStopOpen', 'close-bus-stop'],
  ['renfeOpen', 'close-renfe'],
  ['renfeTrainOpen', 'close-renfe-train'],
  // The inspector card is drawn after the station sheet and before the stop board.
  ['busLineOpen', 'close-bus-line'],
  ['stationOpen', 'close-station'],
  ['lineFilterActive', 'clear-filter'],
];

/** Android Back asks About to go one step back first (packages, sources, About); a cancelled event means it did, so it stays open. */
export const ABOUT_BACK = 'about:back';

/** Android Back asks the journey planner (list, detail, trip) to go one step first: a cancelled event means it did, so the sheet stays open. */
export const JOURNEY_BACK = 'journey:back';

/** An open End your trip? dialog answers Back itself (Keep going), whoever opened it; a cancelled event means it did. */
export const END_TRIP_BACK = 'endTrip:back';

/**
 * @param {object} state booleans named in BACK_PRIORITY
 * @returns {string} an action name, or 'exit' (the app goes to the background) when nothing is open
 */
export const resolveBackAction = (state = {}) => {
  for (const [flag, action] of BACK_PRIORITY) {
    if (state[flag]) return action;
  }
  return 'exit';
};
