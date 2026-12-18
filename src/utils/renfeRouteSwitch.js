// The local switch of Renfe in the journey planner (#220), on by default. Opening the app with ?renfeRoute=0
// turns it off on this device (localStorage 'xarxa_renfe_route' = '0'), ?renfeRoute=1 turns it on again. Read once.
const KEY = 'xarxa_renfe_route';
let value = null;

export const renfeRouteOn = () => {
  if (value != null) return value;
  let asked = null;
  try { asked = new URLSearchParams(globalThis.location?.search ?? '').get('renfeRoute'); } catch { /* no location */ }
  try {
    if (asked === '0') localStorage.setItem(KEY, '0');
    else if (asked === '1') localStorage.removeItem(KEY);
  } catch { /* storage blocked: the parameter still counts for this session */ }
  try { value = asked !== '0' && (asked === '1' || localStorage.getItem(KEY) !== '0'); } catch { value = asked !== '0'; }
  return value;
};

/** Forces the switch for this run, without a URL or storage (scripts/build_walk_transfers.mjs). */
export const setRenfeRoute = (on) => { value = on; };

/** Reads the switch again on the next call (tests). */
export const resetRenfeRouteSwitch = () => { value = null; };
