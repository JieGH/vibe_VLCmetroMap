// What a Ride Leg's mode means for the UI: EMT and MetroBus legs are both bus-like; only MetroBus has its own network.
export const isBusLeg = (leg) => leg.mode === 'bus' || leg.mode === 'metrobus';
export const EMT = 'emt';
export const METROBUS = 'metrobus';
/** True for a Ride Leg's mode or a leg's network when it is MetroBus. */
export const isMetrobus = (x) => x === METROBUS;
export const RENFE = 'renfe';
export const isRenfe = (x) => x === RENFE;
/** A Metro or Renfe stop: a station with a platform, not a bus stop. */
export const isStationMode = (mode) => mode === 'metro' || mode === RENFE;
export const networkOf = (leg) => (leg.mode === METROBUS ? METROBUS : leg.mode === RENFE ? RENFE : undefined);
/** Live or timetable rows that say their network; a row that already does keeps it. */
export const withNetwork = (rows, network) => rows.map((r) => ({ network, ...r }));
/** The bus network of a stop, line or Ride Leg: only MetroBus says so itself. Not for live or timetable rows, which are tagged where they arrive. */
export const busNetworkOf = (x) => (isMetrobus(x?.network) || isMetrobus(x?.mode) ? METROBUS : EMT);
