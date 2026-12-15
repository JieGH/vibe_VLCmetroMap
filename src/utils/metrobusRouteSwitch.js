// ?metrobusRoute=1 puts MetroBus lines in the journey planner (#206, ADR-0019 decision 10). Off by default, not stored.
export const metrobusRouteOn = () => {
  try { return new URLSearchParams(globalThis.location?.search ?? '').get('metrobusRoute') === '1'; } catch { return false; }
};
