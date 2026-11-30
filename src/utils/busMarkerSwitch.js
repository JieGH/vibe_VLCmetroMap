// The local switch of the bus marker (#192), off by default: localStorage 'xarxa_bus_marker' === '1'. A phone cannot set
// localStorage, so opening the app with ?busMarker=1 sets it and ?busMarker=0 clears it. Read once.
const KEY = 'xarxa_bus_marker';
let value = null;

export const busMarkerOn = () => {
  if (value != null) return value;
  let asked = null;
  try { asked = new URLSearchParams(globalThis.location?.search ?? '').get('busMarker'); } catch { /* no location */ }
  try {
    if (asked === '1') localStorage.setItem(KEY, '1');
    else if (asked === '0') localStorage.removeItem(KEY);
  } catch { /* storage blocked: the parameter still counts for this session */ }
  try { value = asked === '1' || (asked !== '0' && localStorage.getItem(KEY) === '1'); } catch { value = asked === '1'; }
  return value;
};

/** Reads the switch again on the next call (tests). */
export const resetBusMarkerSwitch = () => { value = null; };
