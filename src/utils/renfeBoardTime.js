/** Seconds since midnight, with the small hours (before 04:00) counted as 24:xx, the service day of the timetables. */
export const secondsOfDay = (d) => ((d.getHours() < 4 ? d.getHours() + 24 : d.getHours()) * 60 + d.getMinutes()) * 60 + d.getSeconds();
