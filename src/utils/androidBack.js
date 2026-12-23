// What the Android system back button does, as a pure decision. The first
// open layer wins, top-most first, so back peels the interface one layer at a
// time and only leaves the app when nothing is left to close.
export const BACK_PRIORITY = [
  ['endTripOpen', 'keep-trip'],
  ['rationaleOpen', 'decline-rationale'],
  ['feedbackOpen', 'close-feedback'],
  ['whatsNewOpen', 'close-whats-new'],
  ['updateOpen', 'close-update'],
  ['downloadOpen', 'close-download'],
  ['aboutOpen', 'close-about'],
  ['welcomeVisible', 'dismiss-welcome'],
  ['flightBoardOpen', 'close-flight-board'], // a full-screen dialog over the map, the sheets and the menu, under the dialogs above
  ['dashboardMode', 'exit-dashboard'],
  ['searchFocused', 'close-search'],
  ['statusPanelOpen', 'close-status-panel'], // above the menu and the sheets (z-index 60), under the search and the dialogs
  ['sidebarOpen', 'close-sidebar'],
  ['busStopOpen', 'close-bus-stop'],
  ['renfeOpen', 'close-renfe'],
  ['renfeTrainOpen', 'close-renfe-train'],
  // The inspector card is drawn after the station sheet and before the stop board.
  ['busLineOpen', 'close-bus-line'],
  ['stationOpen', 'close-station'],
  ['lineFilterActive', 'clear-filter'],
];

/**
 * @param {object} state booleans named in BACK_PRIORITY
 * @returns {string} an action name, or 'exit' when nothing is open
 */
export const resolveBackAction = (state = {}) => {
  for (const [flag, action] of BACK_PRIORITY) {
    if (state[flag]) return action;
  }
  return 'exit';
};
