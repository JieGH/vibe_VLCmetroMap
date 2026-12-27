// The person's answer on automatic reports (ADR-0029 decision 15): usage events, error reports and API trouble.
// Nothing goes out until the person has answered the first-start card: an unanswered question counts as off.
// A switch stored before the card existed is no answer, except "off", which stays off and is not asked again.
// It is read at each send, so a change takes effect at once. Feedback does not use it.
const KEY = 'xarxa_reports';
const ANSWERED = 'xarxa_reports_answered';
let memory = { on: false, answered: false }; // used when storage is blocked, so the answer holds until the page closes

const read = (key) => { try { return localStorage.getItem(key); } catch { return undefined; } };

/** True once the person has answered, or had switched reports off before the card existed. */
export const reportsAnswered = () => {
  const stored = read(KEY);
  if (stored === undefined) return memory.answered;
  return stored === '0' || read(ANSWERED) === '1';
};

export const reportsOn = () => {
  const stored = read(KEY);
  if (stored === undefined) return memory.on;
  return stored === '1' && read(ANSWERED) === '1';
};

export const setReportsOn = (on) => {
  memory = { on, answered: true };
  try {
    localStorage.setItem(KEY, on ? '1' : '0');
    localStorage.setItem(ANSWERED, '1');
  } catch { /* storage blocked: the answer holds for this page only */ }
};
