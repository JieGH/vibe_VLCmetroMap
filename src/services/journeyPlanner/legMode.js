// What a Ride Leg's mode means for the UI: EMT and MetroBus legs are both bus-like; only MetroBus has its own network.
export const isBusLeg = (leg) => leg.mode === 'bus' || leg.mode === 'metrobus';
export const networkOf = (leg) => (leg.mode === 'metrobus' ? 'metrobus' : undefined);
