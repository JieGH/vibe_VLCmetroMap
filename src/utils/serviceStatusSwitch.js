// The local switch of the service status bar (#293), on by default. Opening the app with ?serviceStatus=0 turns it off on this device
// (localStorage 'xarxa_service_status' = '0'), ?serviceStatus=1 turns it on again. Read once.
const KEY = 'xarxa_service_status';
let value = null;

export const serviceStatusOn = () => {
  if (value != null) return value;
  let asked = null;
  try { asked = new URLSearchParams(globalThis.location?.search ?? '').get('serviceStatus'); } catch { /* no location */ }
  try {
    if (asked === '0') localStorage.setItem(KEY, '0');
    else if (asked === '1') localStorage.removeItem(KEY);
  } catch { /* storage blocked: the parameter still counts for this session */ }
  try { value = asked === '1' || (asked !== '0' && localStorage.getItem(KEY) !== '0'); } catch { value = asked !== '0'; }
  return value;
};

/** Reads the switch again on the next call (tests). */
export const resetServiceStatusSwitch = () => { value = null; };
