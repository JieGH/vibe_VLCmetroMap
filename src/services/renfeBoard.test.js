import { describe, it, expect, vi, afterEach, beforeEach } from 'vitest';
import { fetchRenfeTrains, clearRenfeCache } from './renfeLiveService';
import { renfeBoardRows, renfeTimetableRows, isCancelledAdifRow, withTimetableDelay } from './renfeBoard';
import calendar from '../data/renfe/calendar.json';
import LC1 from '../data/renfe/LC1.json';
import LC5 from '../data/renfe/LC5.json';
import LC6 from '../data/renfe/LC6.json';

// One line, one pattern 65001 -> 65002 -> 65003, trains 10001 (10:00 at 65001) and 10002 (11:00).
const timetable = {
  calendar: { feedEnd: '20261231', dates: { '20261216': ['0'] } },
  lines: [{
    line: 'C1',
    patterns: [{ h: 'Gandia', s: '65001 65002 65003', o: '0 10 20' }],
    starts: { 0: { 0: [600, 60] } },
    numbers: { 0: { 0: ['10001', '10002'] } },
  }],
};
const now = new Date(2026, 11, 16, 9, 55); // 09:55
const rows = (extra = {}) => renfeBoardRows({ timetable, stationId: '65002', now, trains: [], salidas: [], ...extra });
const train = (number, nextStop, delaySec) => ({ tripId: `4049X${number}C1`, line: 'C1', nextStop, delaySec });

describe('renfeBoardRows', () => {
  it('lists the next departures of the station from the timetable, labelled scheduled', () => {
    expect(rows().map((r) => [r.line, r.destination, r.min, r.live])).toEqual([
      ['C1', 'Gandia', 610, false],
      ['C1', 'Gandia', 670, false],
    ]);
  });

  it('drops departures that already left and the terminus', () => {
    expect(rows({ now: new Date(2026, 11, 16, 10, 30) }).map((r) => r.min)).toEqual([670]);
    expect(renfeBoardRows({ timetable, stationId: '65003', now, trains: [], salidas: [] }).length).toBe(0);
  });

  it('shifts the departure of a train whose next stop is at or before this station', () => {
    const [first, second] = rows({ trains: [train('10001', 'renfe:65001', 300), train('10002', 'renfe:65002', 120)] });
    expect(first).toMatchObject({ min: 615, scheduledMin: 610, delayMin: 5, live: true });
    expect(second).toMatchObject({ min: 672, delayMin: 2, live: true });
  });

  it('drops a train whose next stop is after this station, it already left', () => {
    expect(rows({ trains: [train('10001', 'renfe:65003', 600)] }).map((r) => r.min)).toEqual([670]);
  });

  it('joins a live train under any of its numbers "a|b"', () => {
    const t2 = { ...timetable, lines: [{ ...timetable.lines[0], numbers: { 0: { 0: ['10001|20001', '10002'] } } }] };
    const [first] = renfeBoardRows({ timetable: t2, stationId: '65002', now, trains: [train('20001', 'renfe:65001', 300)], salidas: [{ tripId: '4049X20001C1', platform: '2' }] });
    expect(first).toMatchObject({ min: 615, live: true, platform: '2' });
  });

  it('lists every number of a merged trip on its row', () => {
    const t2 = { ...timetable, lines: [{ ...timetable.lines[0], numbers: { 0: { 0: ['10001|20001', '10002'] } } }] };
    const [first] = renfeBoardRows({ timetable: t2, stationId: '65002', now, trains: [], salidas: [] });
    expect(first.numbers).toEqual(['10001', '20001']);
  });

  it('lists every number of a merged trip and of a long-distance train in the plan of a day', () => {
    const t2 = { ...timetable, lines: [{ ...timetable.lines[0], numbers: { 0: { 0: ['10001|20001', '10002'] } } }] };
    const longDistance = { first: '20261216', rows: [{ number: '05951|34951', product: 'ICITY', to: 'Madrid', from: 'Alacant', dep: 1200, arr: 1190, days: '1' }] };
    const plan = renfeTimetableRows({ timetable: t2, stationId: '65002', dayKey: '20261216', longDistance });
    expect(plan[0].numbers).toEqual(['10001', '20001']);
    expect(plan.at(-1).numbers).toEqual(['05951', '34951']);
  });

  it('fills from the next Service Day late in the evening', () => {
    const t2 = { ...timetable, calendar: { feedEnd: '20261231', dates: { '20261216': ['0'], '20261217': ['0'] } } };
    const late = renfeBoardRows({ timetable: t2, stationId: '65002', now: new Date(2026, 11, 16, 23, 0), trains: [], salidas: [] });
    expect(late.map((r) => r.min)).toEqual([2050, 2110]);
  });

  it('stays scheduled for a train with no delay, an unknown next stop, or another number', () => {
    const live = rows({ trains: [train('10001', 'renfe:65001', null), train('10002', 'renfe:99999', 300), train('55555', 'renfe:65001', 300)] });
    expect(live.map((r) => [r.min, r.live])).toEqual([[610, false], [670, false]]);
  });

  it('works the delay out from the predicted arrival when the feed has no delay (#253)', () => {
    // 10001 is due at 65001 at 10:00; the feed predicts it there at 10:05:47 (+347 s), so it is 6 min late at 65002 too.
    const at = new Date(2026, 11, 16, 10, 5, 47).getTime();
    const t = { ...train('10001', 'renfe:65001', null), nextArrival: { stopId: 'renfe:65001', at } };
    expect(rows({ trains: [t] })[0]).toMatchObject({ min: 616, delayMin: 6, live: true });
  });

  it('shows the real 2026-12-21 train 24270 live at Sueca, 6 min late from its +347 s predicted arrival at Xeraco (#253)', () => {
    // Due at Xeraco 69107 at 22:36 and Sueca 69103 at 22:59; the feed predicted Xeraco at 22:41:47 (1797889307 in Madrid).
    const at = new Date(2026, 11, 21, 22, 41, 47);
    const t = { tripId: '4054L24270C1', line: 'C1', nextStop: 'renfe:69105', delaySec: null, nextArrival: { stopId: 'renfe:69107', at: at.getTime() } };
    const row = renfeBoardRows({ timetable: { calendar, lines: [LC1] }, stationId: '69103', now: at, trains: [t], salidas: [] }).find((r) => r.scheduledMin === 22 * 60 + 59);
    expect(row).toMatchObject({ live: true, delayMin: 6 });
  });

  it('falls back to the salidas real time when the feed has no train or delay, GTFS-RT wins when both exist (#254)', () => {
    // Real 2026-12-21: Sueca 69103, train 24270, planned 22:59:00, real 23:04:47 = +347 s.
    const at = new Date(2026, 11, 21, 22, 50);
    const sueca = (salidas, trains = []) => renfeBoardRows({ timetable: { calendar, lines: [LC1] }, stationId: '69103', now: at, trains, salidas }).find((r) => r.scheduledMin === 22 * 60 + 59);
    expect(sueca([{ tripId: '4054L24270C1', delaySec: 347 }])).toMatchObject({ live: true, delayMin: 6 });
    expect(sueca([{ tripId: '4054L24270C1', delaySec: null }])).toMatchObject({ live: false, delayMin: 0 });
    const gtfs = { tripId: '4054L24270C1', line: 'C1', nextStop: 'renfe:69105', delaySec: 120 };
    expect(sueca([{ tripId: '4054L24270C1', delaySec: 347 }], [gtfs])).toMatchObject({ live: true, delayMin: 2 });
  });

  it('keeps a train scheduled when its predicted-arrival stop or number is not in the timetable (#253)', () => {
    const at = new Date(2026, 11, 16, 10, 15, 47).getTime();
    const stray = [{ ...train('10001', 'renfe:65002', null), nextArrival: { stopId: 'renfe:99999', at } }, { ...train('55555', 'renfe:65002', null), nextArrival: { stopId: 'renfe:65002', at } }];
    expect(rows({ trains: stray }).map((r) => [r.min, r.live])).toEqual([[610, false], [670, false]]);
  });

  it('adds the platform from salidas by train number, none when salidas is empty (404)', () => {
    expect(rows({ salidas: [{ tripId: '4049X10002C1', platform: '3' }] }).map((r) => r.platform)).toEqual([undefined, '3']);
    expect(rows({ salidas: [] }).every((r) => r.platform === undefined)).toBe(true);
  });

  it('falls back to the platform of the live train label, salidas wins when both answer (#226)', () => {
    const live = { ...train('10001', 'renfe:65002', 60), platform: '5' };
    expect(rows({ trains: [live] })[0].platform).toBe('5');
    expect(rows({ trains: [live], salidas: [{ tripId: '4049X10001C1', platform: '2' }] })[0].platform).toBe('2');
  });

  it('ignores the live train label while the train is still before this station (#226)', () => {
    const live = { ...train('10001', 'renfe:65001', 60), platform: '5' };
    expect(rows({ trains: [live] })[0].platform).toBeUndefined();
  });

  it('uses the live destination of a train found in salidas, and the headsign otherwise', () => {
    const salidas = [{ tripId: '4049X10001C1', destination: 'Tortosa' }];
    expect(rows({ salidas }).map((r) => r.destination)).toEqual(['Tortosa', 'Gandia']);
  });

  it('never lists a Regional trip, whose numbers carry the build\'s "R" tag', () => {
    const regional = { ...timetable, lines: [{ ...timetable.lines[0], numbers: { 0: { 0: ['R10001', '10002|R10003'] } } }] };
    expect(renfeBoardRows({ timetable: regional, stationId: '65002', now, trains: [], salidas: [] }).map((r) => r.min)).toEqual([670]);
  });

  describe('Cancelled Train (#287)', () => {
    // Real train 24270 of LC1 passes Sueca 69103 at 22:59.
    const sueca = (at, extra = {}) => renfeBoardRows({ timetable: { calendar, lines: [LC1] }, stationId: '69103', now: at, trains: [], salidas: [], ...extra });
    const cancelled = new Set(['24270']);
    const at2250 = new Date(2026, 11, 21, 22, 50);

    it('keeps its place with its scheduled time, flagged, and no delay, live mark or platform', () => {
      const live = { tripId: '4054L24270C1', line: 'C1', nextStop: 'renfe:69105', delaySec: 600, platform: '2' };
      const all = sueca(at2250, { cancelled, trains: [live], salidas: [{ tripId: '4054L24270C1', delaySec: 600, platform: '2' }] });
      const plain = sueca(at2250);
      const row = all.find((r) => r.scheduledMin === 22 * 60 + 59);
      expect(row).toMatchObject({ cancelled: true, live: false, delayMin: 0, min: 22 * 60 + 59 });
      expect(row).not.toHaveProperty('platform');
      expect(all.map((r) => r.key)).toEqual(plain.map((r) => r.key));
    });

    it('leaves the board at its scheduled time, with no extra dwell minute, while a normal train stays one minute', () => {
      expect(sueca(new Date(2026, 11, 21, 22, 58, 30), { cancelled }).some((r) => r.cancelled)).toBe(true);
      expect(sueca(new Date(2026, 11, 21, 22, 59, 0), { cancelled }).some((r) => r.cancelled)).toBe(false);
      expect(sueca(new Date(2026, 11, 21, 23, 0, 0)).some((r) => r.scheduledMin === 22 * 60 + 59)).toBe(true);
    });

    it('does not touch the same number tomorrow', () => {
      const late = renfeBoardRows({ timetable: { calendar, lines: [LC1] }, stationId: '69103', now: new Date(2026, 11, 21, 23, 30), trains: [], salidas: [], cancelled });
      expect(late.filter((r) => r.scheduledMin >= 1440 + 22 * 60).some((r) => r.cancelled)).toBe(false);
      const t2 = { calendar: { feedEnd: '20261231', dates: { '20261216': ['0'], '20261217': ['0'] } }, lines: timetable.lines };
      const rows2 = renfeBoardRows({ timetable: t2, stationId: '65002', now: new Date(2026, 11, 16, 23, 0), trains: [], salidas: [], cancelled: new Set(['10001']) });
      expect(rows2.map((r) => [r.min, Boolean(r.cancelled)])).toEqual([[2050, false], [2110, false]]);
    });

    it('marks only the trains it is given, and none without a feed', () => {
      expect(sueca(at2250).some((r) => r.cancelled)).toBe(false);
      expect(sueca(at2250, { cancelled: new Set(['99999']) }).some((r) => r.cancelled)).toBe(false);
    });

    it('does not change what a Journey reads: it passes no cancelled set, so its rows carry no flag and keep their platform', () => {
      const withPlatform = sueca(at2250, { withPassed: true, salidas: [{ tripId: '4054L24270C1', platform: '2' }] }).find((r) => r.scheduledMin === 22 * 60 + 59);
      expect(withPlatform).toMatchObject({ platform: '2', live: false });
      expect(withPlatform).not.toHaveProperty('cancelled');
    });
  });
});

describe('Arrivals rows (#464)', () => {
  // Real train 84607 of LC5 comes in at 65200 at 17:31 and leaves at 17:35; predicted at 17:35 it is 4 min late in, on time out.
  const tt = { calendar, lines: [LC5] };
  const at = new Date(2026, 11, 29, 17, 35);
  const t = { tripId: '4054L84607C5', line: 'C5', nextStop: 'renfe:65200', delaySec: null, nextArrival: { stopId: 'renfe:65200', at: at.getTime() } };
  const row = (arrivals) => renfeBoardRows({ timetable: tt, stationId: '65200', now: new Date(2026, 11, 29, 17, 25), trains: [t], arrivals }).find((r) => r.number === '84607' && !r.tomorrow);

  it('counts the delay from the Scheduled Arrival where the train waits, departures from the departure', () => {
    expect(row(true)).toMatchObject({ scheduledMin: 17 * 60 + 31, delayMin: 4, live: true });
    expect(row(false)).toMatchObject({ scheduledMin: 17 * 60 + 35, delayMin: 0, live: true });
    expect(withTimetableDelay([t], tt)[0].delaySec).toBe(0); // the map and the train panel
  });

  it('never takes the departure delay of salidas', () => {
    const salidas = [{ tripId: '4049X10001C1', delaySec: 347 }];
    expect(rows({ arrivals: true, salidas })[0]).toMatchObject({ live: false, delayMin: 0, min: 610 });
  });

  it("gives tomorrow's row no platform of today's train with the same number", () => {
    const t2 = { ...timetable, calendar: { feedEnd: '20261231', dates: { '20261216': ['0'], '20261217': ['0'] } } };
    const late = rows({ timetable: t2, arrivals: true, now: new Date(2026, 11, 16, 23, 0), trains: [{ ...train('10001', 'renfe:65002', 300), platform: '5' }] });
    expect(late[0]).toMatchObject({ tomorrow: true, live: false, delayMin: 0 });
    expect(late[0]).not.toHaveProperty('platform');
  });
});

describe('a train that crosses midnight late', () => {
  // The 23:58 departure of 16 December, 6 min late (+360 s), is 00:04 on the clock: at 00:01 it is still on the board of the 16th and live.
  const t2 = { calendar: { feedEnd: '20261231', dates: { '20261216': ['0'] } }, lines: [{ line: 'C1', patterns: [{ h: 'Gandia', s: '65001 65002', o: '0 10' }], starts: { 0: { 0: [23 * 60 + 58] } }, numbers: { 0: { 0: ['10009'] } } }] };
  it('is still listed and live at 00:01, with its delay', () => {
    const [r] = renfeBoardRows({ timetable: t2, stationId: '65001', now: new Date(2026, 11, 17, 0, 1), trains: [train('10009', 'renfe:65001', 360)], salidas: [] });
    expect(r).toMatchObject({ scheduledMin: 1438, min: 1444, delayMin: 6, live: true, tomorrow: false });
  });
});

describe('isCancelledAdifRow (#287)', () => {
  const at = (iso) => Date.parse(iso);
  const row = (over) => ({ line: 'C1', number: '24031', technicalNumber: null, scheduledMs: at('2026-12-22T10:35:00+01:00'), ...over });
  const cancelled = new Set(['24031']);
  const now = at('2026-12-22T10:00:00+01:00');

  it('matches a Cercanías row of today by its number or its technical number', () => {
    expect(isCancelledAdifRow(row(), cancelled, now)).toBe(true);
    expect(isCancelledAdifRow(row({ number: '84031', technicalNumber: '24031' }), cancelled, now)).toBe(true);
  });

  it('leaves tomorrow\'s train of the same number, a long-distance row and other numbers alone', () => {
    expect(isCancelledAdifRow(row({ scheduledMs: at('2026-12-23T10:35:00+01:00') }), cancelled, now)).toBe(false);
    expect(isCancelledAdifRow(row({ line: null }), cancelled, now)).toBe(false);
    expect(isCancelledAdifRow(row({ number: '24032' }), cancelled, now)).toBe(false);
    expect(isCancelledAdifRow(row(), undefined, now)).toBe(false);
  });

  it('counts a train after midnight as the previous Service Day', () => {
    const lateNow = at('2026-12-22T23:30:00+01:00');
    expect(isCancelledAdifRow(row({ scheduledMs: at('2026-12-23T00:35:00+01:00') }), cancelled, lateNow)).toBe(true);
  });
});

describe('a punctual train with a 2 minute stop (#339)', () => {
  // Real GTFS row: 4061L30702C6 on 2026-12-28 arrives at Castelló 65300 at 15:15 and departs at 15:17.
  const t = { tripId: '4061L30702C6', line: 'C6', nextStop: 'renfe:65300', delaySec: null, ts: 0,
    nextArrival: { stopId: 'renfe:65300', at: new Date(2026, 11, 28, 15, 15, 0).getTime() } };
  const board = (stationId, now, trains = [t]) => renfeBoardRows({ timetable: { calendar, lines: [LC6] }, stationId, now, trains, salidas: [] }).filter((r) => r.numbers.includes('30702'));
  it('shows its timetable departure at Castelló, not its arrival', () => {
    const [r] = board('65300', new Date(2026, 11, 28, 15, 10));
    expect(r).toMatchObject({ scheduledMin: 15 * 60 + 17, live: true });
    expect(r.min).toBe(r.scheduledMin);
  });
  it('is not early at a later stop', () => {
    const next = LC6.patterns.map((p) => p.s.split(' ')).find((s) => s.includes('65300') && s.indexOf('65300') < s.length - 2 && board(s[s.indexOf('65300') + 1], new Date(2026, 11, 28, 15, 10)).length);
    const [r] = board(next[next.indexOf('65300') + 1], new Date(2026, 11, 28, 15, 10));
    expect(r.live).toBe(true);
    expect(r.min).toBe(r.scheduledMin);
  });
  it('is still listed at 15:17 while it stands there', () => {
    expect(board('65300', new Date(2026, 11, 28, 15, 17))).toHaveLength(1);
  });
});

describe('a train the feed has not heard of is not live (#339)', () => {
  const json = (b) => new Response(JSON.stringify(b), { status: 200 });
  beforeEach(() => { clearRenfeCache(); vi.useFakeTimers({ toFake: ['Date'] }); });
  afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });
  const feed = (tripId, fixAt, arrivesAt) => vi.stubGlobal('fetch', vi.fn(async (u) => (String(u).includes('vehicle')
    ? json({ header: { timestamp: String(fixAt / 1000) }, entity: [{ vehicle: { trip: { tripId }, position: { latitude: 39.1, longitude: -0.3 }, timestamp: String(fixAt / 1000), stopId: '69107', vehicle: { label: 'C1-24270' } } }] })
    : json({ header: { timestamp: String(fixAt / 1000) }, entity: [{ tripUpdate: { trip: { tripId, scheduleRelationship: 'SCHEDULED' }, stopTimeUpdate: [{ stopId: '69107', arrival: { time: String(arrivesAt / 1000) } }] } }] }))));
  const row = async (now) => { const trains = await fetchRenfeTrains(); return renfeBoardRows({ timetable: { calendar, lines: [LC1] }, stationId: '69103', now, trains, salidas: [] }).find((r) => r.scheduledMin === 22 * 60 + 59); };
  it('a feed frozen since yesterday does not make today\'s train live with yesterday\'s delay', async () => {
    const now = new Date(2026, 11, 22, 22, 30); vi.setSystemTime(now);
    feed('4054L24270C1', new Date(2026, 11, 21, 22, 30).getTime(), new Date(2026, 11, 21, 22, 41, 47).getTime()); // real train and prediction of 21 December
    expect(await row(now)).toMatchObject({ live: false, delayMin: 0 });
  });
  it('a train whose last fix is 14 minutes old is scheduled, as the map and the train panel already treat it', async () => {
    const now = new Date(2026, 11, 21, 22, 50); vi.setSystemTime(now);
    feed('4054L24270C1', now.getTime() - 14 * 60000, new Date(2026, 11, 21, 22, 36).getTime());
    expect(await row(now)).toMatchObject({ live: false });
  });
  it.each([[179, true], [181, false]])('a fix %i s old: live is %s (3 min, ADR-0020)', async (ageSec, live) => {
    const now = new Date(2026, 11, 21, 22, 50); vi.setSystemTime(now);
    feed('4054L24270C1', now.getTime() - ageSec * 1000, new Date(2026, 11, 21, 22, 52).getTime());
    expect(await row(now)).toMatchObject({ live });
  });
});

describe('renfeBoardRows, arrivals (#464)', () => {
  // The same line, with an arrival a minute before the departure at 65002.
  const tt = { ...timetable, lines: [{ ...timetable.lines[0], patterns: [{ h: 'Gandia', s: '65001 65002 65003', o: '0 10 20', a: '0 9 20' }] }] };
  const arr = (extra = {}) => renfeBoardRows({ timetable: tt, stationId: '65002', now, arrivals: true, ...extra });
  const first = renfeBoardRows({ timetable: { calendar, lines: [LC1] }, stationId: '65000', now: new Date(2026, 11, 21, 9, 0), arrivals: true });

  it('lists the trains that come in, at their arrival time, under the name of the first stop', () => {
    expect(arr().map((r) => [r.min, r.scheduledMin])).toEqual([[609, 609], [669, 669]]);
    const at = arr({ stationId: '65003' }); // the last stop
    expect(at.map((r) => r.min)).toEqual([620, 680]);
    expect(arr({ stationId: '65001' })).toEqual([]); // a train that starts here does not arrive
    expect(first.length).toBeGreaterThan(0);
    expect(first.every((r) => r.destination && r.destination !== 'València-Estació del Nord')).toBe(true);
  });

  it('applies a live delay, also at the last stop', () => {
    const due = new Date(2026, 11, 16, 10, 25).getTime(); // due 10:20 at the terminus
    const t = { ...train('10001', 'renfe:65003', null), nextArrival: { stopId: 'renfe:65003', at: due } };
    expect(arr({ stationId: '65003', trains: [t] })[0]).toMatchObject({ min: 625, delayMin: 5, live: true });
  });

  it('takes the platform from the live train only, never from the departures', () => {
    const salidas = [{ tripId: '4049X10001C1', platform: '2', delaySec: 120 }];
    expect(arr({ salidas })[0]).toMatchObject({ delayMin: 0, live: false });
    expect(arr({ salidas })[0].platform).toBeUndefined();
    expect(arr({ salidas, trains: [{ ...train('10001', 'renfe:65002', 60), platform: '4' }] })[0].platform).toBe('4');
    expect(arr({ salidas, trains: [{ ...train('10001', 'renfe:65002', null), platform: '4' }] })[0].platform).toBe('4');
  });

  it('drops a train that has gone past, and a cancelled one after its time', () => {
    expect(arr({ trains: [train('10001', 'renfe:65003', 0)] }).map((r) => r.min)).toEqual([669]);
    expect(arr({ cancelled: new Set(['10001']), now: new Date(2026, 11, 16, 10, 10) }).map((r) => r.min)).toEqual([669]);
  });
});

describe('long-distance rows without Adif (#465)', () => {
  // Real rows of src/data/renfe/avld.json.
  const longDistance = { first: '20261217', rows: [
    { number: '05951|34951', product: 'AVE', from: 'Castelló de la Plana', arr: 903, to: 'Madrid Pta. de Atocha', dep: 914, days: '1'.repeat(39) },
  ] };
  const rows = (iso, arrivals) => renfeBoardRows({ timetable: { calendar: { dates: {} }, lines: [] }, stationId: '03216', now: new Date(iso), longDistance, arrivals });

  it('gives a departure its destination and an arrival its origin, under the first number', () => {
    expect(rows('2026-12-26T13:00:00+01:00')[0]).toMatchObject({ number: '05951', product: 'AVE', destination: 'Madrid Pta. de Atocha', scheduledMin: 914, live: false, delayMin: 0 });
    expect(rows('2026-12-26T13:00:00+01:00', true)[0]).toMatchObject({ destination: 'Castelló de la Plana', scheduledMin: 903 });
  });

  it('fills from the next Service Day, which starts at 04:00', () => {
    expect(rows('2026-12-26T16:00:00+01:00').map((r) => r.scheduledMin)).toEqual([914 + 1440]);
    expect(rows('2026-12-27T03:30:00+01:00').map((r) => r.scheduledMin)).toEqual([914 + 1440]); // still the 26th
  });

  it('runs no train past its days: nothing is taken from the weekday', () => {
    expect(rows('2027-01-25T13:00:00+01:00')).toEqual([]);
  });
});
