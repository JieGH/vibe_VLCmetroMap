// The person's switch for automatic reports (ADR-0029 decision 15): usage events, error reports and API trouble.
// On by default. It is read at each send, so turning it off takes effect at once. Feedback does not use it.
const KEY = 'xarxa_reports';
let memory = true; // used when storage is blocked, so the switch still works until the page closes

export const reportsOn = () => {
  try {
    const stored = localStorage.getItem(KEY);
    if (stored === '0') return false;
    if (stored === '1') return true;
  } catch { /* storage blocked */ }
  return memory;
};

export const setReportsOn = (on) => {
  memory = on;
  try { localStorage.setItem(KEY, on ? '1' : '0'); } catch { /* storage blocked: the choice holds for this page only */ }
};
