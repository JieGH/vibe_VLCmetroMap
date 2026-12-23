/** Seconds since midnight, with the small hours (before 04:00) counted as 24:xx, the service day of the timetables. */
export const secondsOfDay = (d) => ((d.getHours() < 4 ? d.getHours() + 24 : d.getHours()) * 60 + d.getMinutes()) * 60 + d.getSeconds();

// The minutes of a Service Day as an epoch, for TrainRow: Jan 2000 has no clock change, so its clock (clockAt) and countdown equal the minutes' own on 23 and 25 hour days too.
// Read at every call, because a phone may change its time zone while the app is open.
export const serviceMs = (min) => new Date(2000, 0, 1).getTime() + min * 60000;
