// The local switch of the All-trains Board (#268, ADR-0024), on by default (owner, 2026-12-22). Opening the app with
// ?allTrains=0 turns it off on this device (localStorage 'xarxa_all_trains' = '0'), ?allTrains=1 turns it on again. Read once.
const KEY = 'xarxa_all_trains';
let value = null;

export const allTrainsOn = () => {
  if (value != null) return value;
  let asked = null;
  try { asked = new URLSearchParams(globalThis.location?.search ?? '').get('allTrains'); } catch { /* no location */ }
  try {
    if (asked === '0') localStorage.setItem(KEY, '0');
    else if (asked === '1') localStorage.removeItem(KEY);
  } catch { /* storage blocked: the parameter still counts for this session */ }
  try { value = asked === '1' || (asked !== '0' && localStorage.getItem(KEY) !== '0'); } catch { value = asked !== '0'; }
  return value;
};

/** Reads the switch again on the next call (tests). */
export const resetAllTrainsSwitch = () => { value = null; };
