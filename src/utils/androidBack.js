// What Android Back does, in the app and in Android browsers, as a pure decision. The first
// open layer wins, top-most first, so back peels the interface one layer at a
// time. With nothing left to close the app goes to the background and the website leaves the site.
export const BACK_PRIORITY = [
  // The website's pop-ups cover everything else.
  ['inviteOpen', 'close-invite'],
  ['movedNoticeOpen', 'close-moved-notice'],
  ['rationaleOpen', 'decline-rationale'], // z-index 3000
  ['feedbackOpen', 'close-feedback'],
  ['whatsNewOpen', 'close-whats-new'],
  ['updateOpen', 'close-update'],
  ['aboutOpen', 'close-about'],
  ['welcomeVisible', 'dismiss-welcome'], // never by Back: the Android app has no welcome screen and the website opens no watcher over it
  ['dashboardMode', 'exit-dashboard'],
  ['searchOpen', 'close-search'], // the search overlay; a focused field elsewhere is no layer
  ['statusPanelOpen', 'close-status-panel'], // a sheet like the Flight Board, above the menu, under the search and the dialogs
  ['sidebarOpen', 'close-sidebar'],
  // The Flight Board is a sheet like the others, drawn over them: the menu, search, status sheet and dialogs are above it. It peels its own
  // inner layers (open flight, then search) before this closes it, so one Back never skips one.
  ['flightBoardOpen', 'close-flight-board'],
  // The line card is in front of the stop board, but whichever of the two opened last closes first (#486).
  ['busLineOnTop', 'close-bus-line'],
  ['busStopOpen', 'close-bus-stop'],
  ['renfeOpen', 'close-renfe'],
  ['renfeTrainOpen', 'close-renfe-train'],
  // The line card closes before a station sheet (#189).
  ['busLineOpen', 'close-bus-line'],
  ['stationOpen', 'close-station'],
  ['lineFilterActive', 'clear-filter'],
];

/** Android Back asks About to go one step back first (packages, sources, About); a cancelled event means it did, so it stays open. */
export const ABOUT_BACK = 'about:back';

/** Android Back asks the sheet to go one step first (journey planner list, detail, trip; day sheet of a timetable, then the train board's search): a cancelled event means it did, so the sheet stays open. */
export const JOURNEY_BACK = 'journey:back';

/** An open End your trip? dialog answers Back itself (Keep going), whoever opened it; a cancelled event means it did. */
export const END_TRIP_BACK = 'endTrip:back';

/**
 * @param {object} state booleans named in BACK_PRIORITY
 * @returns {string} an action name, or 'exit' when nothing is open: the app goes to the background, the website opens no watcher and Back leaves the site
 */
export const resolveBackAction = (state = {}) => {
  for (const [flag, action] of BACK_PRIORITY) {
    if (state[flag]) return action;
  }
  return 'exit';
};
