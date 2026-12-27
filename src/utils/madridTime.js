// Service time is Europe/Madrid whatever zone the phone is set to (#228). Plain JS, no imports.
const madridFormat = new Intl.DateTimeFormat('en-US', { // built once: a board of 90 rows asks for each row
  timeZone: 'Europe/Madrid', hourCycle: 'h23', year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric', second: 'numeric',
});
const offsetByHour = new Map();
const HOUR_MS = 3600000;

/** Europe/Madrid UTC offset in ms at a UTC instant (3600000 or 7200000). */
export const madridOffsetMs = (utcMs) => {
  if (!Number.isFinite(utcMs)) return NaN; // an Invalid Date stays invalid, as with the local getters
  const hour = Math.floor(utcMs / HOUR_MS); // a clock change falls on the hour (01:00 UTC), so one hour has one offset
  let offset = offsetByHour.get(hour);
  if (offset === undefined) {
    const parts = madridFormat.formatToParts(new Date(hour * HOUR_MS));
    const get = (type) => Number(parts.find((p) => p.type === type).value);
    offset = Date.UTC(get('year'), get('month') - 1, get('day'), get('hour'), get('minute'), get('second')) - hour * HOUR_MS;
    if (offsetByHour.size > 2000) offsetByHour.clear();
    offsetByHour.set(hour, offset);
  }
  return offset;
};

/** A Date whose getUTC* fields read the Madrid wall clock at that instant: the way to ask "what time is it in Valencia". */
export const madridWall = (ms) => new Date(ms + madridOffsetMs(ms));
