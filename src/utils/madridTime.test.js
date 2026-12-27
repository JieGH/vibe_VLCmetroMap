import { describe, it, expect, afterEach } from 'vitest';
import { serviceDayOf } from '../services/stationTimetable';
import { calculateDueSeconds } from '../services/emtArrivalService';
import { secondsOfDay, serviceMs } from './renfeBoardTime';
import { clockAt } from './countdownHeat';
import { madridWall } from './madridTime';

// Service time is Madrid time: the same instant must read the same on a phone set anywhere (#228).
const ZONES = ['Europe/Madrid', 'America/New_York', 'Asia/Tokyo', 'Pacific/Auckland', 'Asia/Katmandu'];
const realTZ = process.env.TZ;
afterEach(() => { if (realTZ === undefined) delete process.env.TZ; else process.env.TZ = realTZ; });

const at = (iso) => new Date(iso);
// [instant, Madrid clock, Service Day key, minutes into it]
const MOMENTS = [
  ['2026-01-15T22:30:00Z', '23:30', '20260115', 1410], // evening
  ['2026-01-15T23:00:00Z', '00:00', '20260115', 1440], // midnight belongs to the day before
  ['2026-01-16T00:30:00Z', '01:30', '20260115', 1530], // small hours
  ['2026-01-16T02:59:00Z', '03:59', '20260115', 1679], // last minute of the Service Day
  ['2026-01-16T03:00:00Z', '04:00', '20260116', 240], // the new Service Day starts
  ['2026-03-29T00:59:00Z', '01:59', '20260328', 1559], // before the spring clock change
  ['2026-03-29T01:00:00Z', '03:00', '20260328', 1620], // after it (02:00 never exists)
  ['2026-07-14T22:30:00Z', '00:30', '20260714', 1470], // summer, UTC+2
  ['2026-10-25T00:30:00Z', '02:30', '20261024', 1590], // first 02:30 of the autumn change
  ['2026-10-25T01:30:00Z', '02:30', '20261024', 1590], // the repeated 02:30
];
const DUE = [ // [now, clock the API sends, seconds to it]
  ['2026-01-15T22:30:00Z', '00:10', 2400], // across midnight
  ['2026-03-28T22:30:00Z', '00:10', 2400], // the evening before the spring change
  ['2026-03-29T00:30:00Z', '03:10', 2400], // over the spring change
  ['2026-10-24T21:30:00Z', '00:10', 2400], // the evening before the autumn change
];

describe.each(ZONES)('a phone in %s', (zone) => {
  it('really runs in that zone', () => {
    process.env.TZ = zone;
    expect(Intl.DateTimeFormat().resolvedOptions().timeZone).toBe(zone);
  });

  it.each(MOMENTS)('%s reads %s, Service Day %s, minute %i', (iso, clock, key, minutes) => {
    process.env.TZ = zone;
    expect(serviceDayOf(at(iso))).toEqual({ key, minutes });
    expect(clockAt(at(iso).getTime())).toBe(clock);
    const [h, m] = clock.split(':').map(Number);
    expect(secondsOfDay(at(iso))).toBe(((h < 4 ? h + 24 : h) * 60 + m) * 60);
  });

  it('serviceMs shows its minutes on the Madrid clock', () => {
    process.env.TZ = zone;
    expect(clockAt(serviceMs(1530))).toBe('01:30');
    expect(clockAt(serviceMs(8 * 60 + 5))).toBe('08:05');
  });

  it.each(DUE)('EMT clock time from %s to %s is %i s', (iso, hora, seconds) => {
    process.env.TZ = zone;
    expect(calculateDueSeconds('', hora, at(iso)).dueSeconds).toBe(seconds);
  });
});

it('madridWall is cheap enough for every row of a board', () => {
  const t0 = performance.now();
  for (let i = 0; i < 20000; i += 1) madridWall(1.7e12 + i * 60000);
  expect(performance.now() - t0).toBeLessThan(500);
});
