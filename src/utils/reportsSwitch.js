// The person's switch for automatic reports (ADR-0029 decision 15): usage events, error reports and API trouble.
// On by default, with no first-start question (#406). A stored "0" stays off, "1" is on. It is read at each send, so
// turning it off takes effect at once. Feedback does not use it.
const KEY = 'xarxa_reports';
let unsaved = null; // the last choice, when the browser refused to save it: it holds until the page closes

export const reportsOn = () => {
  if (unsaved !== null) return unsaved;
  try { return localStorage.getItem(KEY) !== '0'; } catch { return true; } // storage blocked: on by default
};

export const setReportsOn = (on) => {
  try {
    localStorage.setItem(KEY, on ? '1' : '0');
    unsaved = null;
  } catch {
    unsaved = on;
  }
};
