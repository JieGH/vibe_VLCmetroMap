// The local switch of the bus marker (#192), on by default. Opening the app with ?busMarker=0 turns it off on this device
// (localStorage 'xarxa_bus_marker' = '0'), ?busMarker=1 turns it on again. Read once.
const KEY = 'xarxa_bus_marker';
let value = null;

export const busMarkerOn = () => {
  if (value != null) return value;
  let asked = null;
  try { asked = new URLSearchParams(globalThis.location?.search ?? '').get('busMarker'); } catch { /* no location */ }
  try {
    if (asked === '0') localStorage.setItem(KEY, '0');
    else if (asked === '1') localStorage.removeItem(KEY);
  } catch { /* storage blocked: the parameter still counts for this session */ }
  try { value = asked === '1' || (asked !== '0' && localStorage.getItem(KEY) !== '0'); } catch { value = asked !== '0'; }
  return value;
};

/** Reads the switch again on the next call (tests). */
export const resetBusMarkerSwitch = () => { value = null; };
