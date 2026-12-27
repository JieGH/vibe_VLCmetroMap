import { madridOffsetMs, madridWall } from './madridTime';

/** Seconds since midnight, with the small hours (before 04:00) counted as 24:xx, the service day of the timetables. */
export const secondsOfDay = (d) => {
  const w = madridWall(d.getTime());
  const h = w.getUTCHours();
  return ((h < 4 ? h + 24 : h) * 60 + w.getUTCMinutes()) * 60 + w.getUTCSeconds();
};

// The minutes of a Service Day as an epoch, for TrainRow: Jan 2000 has no clock change, so its Madrid clock (clockAt) and countdown equal the minutes' own on 23 and 25 hour days too.
const JAN_2000 = Date.UTC(2000, 0, 1);
const SERVICE_EPOCH = JAN_2000 - madridOffsetMs(JAN_2000);
export const serviceMs = (min) => SERVICE_EPOCH + min * 60000;
