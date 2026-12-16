/** Train number of a Renfe tripId: `4049X24037C2` (Cercanias) and `1440412026-12-15` (regional, number + 1 + date) both give their 5 digits. */
export function trainNumber(tripId) {
  const m = /^\d{4}[A-Z](\d{5})[A-Z]\d+$/.exec(tripId ?? '') ?? /^(\d{5})\d{5}-\d{2}-\d{2}$/.exec(tripId ?? '');
  return m ? m[1] : null;
}

/** Station ids carry a `renfe:` prefix in the app; Renfe's own feeds and timetables use the bare 5 digits. */
export const renfeStopId = (raw) => `renfe:${raw}`;
export const renfeRawId = (id) => String(id).replace(/^renfe:/, '');
