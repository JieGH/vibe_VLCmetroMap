// The local switch of the All-trains Board (#268, ADR-0024), off by default. Opening the app with ?allTrains=1 turns it on
// on this device (localStorage 'xarxa_all_trains' = '1'), ?allTrains=0 turns it off again. Read once.
const KEY = 'xarxa_all_trains';
let value = null;

export const allTrainsOn = () => {
  if (value != null) return value;
  let asked = null;
  try { asked = new URLSearchParams(globalThis.location?.search ?? '').get('allTrains'); } catch { /* no location */ }
  try {
    if (asked === '1') localStorage.setItem(KEY, '1');
    else if (asked === '0') localStorage.removeItem(KEY);
  } catch { /* storage blocked: the parameter still counts for this session */ }
  try { value = asked === '1' || (asked !== '0' && localStorage.getItem(KEY) === '1'); } catch { value = asked === '1'; }
  return value;
};

/** Reads the switch again on the next call (tests). */
export const resetAllTrainsSwitch = () => { value = null; };
