import { describe, it, expect } from 'vitest';
import { busMarkerTarget } from './busMarkerTarget';
import { parseMetrobusEstimations } from '../metrobusArrivalService';
import sample from '../../../docs/research/metrobus-samples/estimation-stop-760.json';

const toWall = (min) => min * 60000;
const dep = (atMin, extra = {}) => ({ atMin, line: '16', headsign: 'Vinalesa', live: false, ...extra });
const liveDep = (atMin, seenMin) => dep(atMin, { live: true, seenMs: toWall(seenMin) });
const ride = (departures, over = {}) => {
  const chosen = over.chosen ?? departures[0];
  return { type: 'ride', mode: 'bus', lines: ['16'], headsign: 'Vinalesa', stopIds: ['324', '250'], from: { id: '324' }, to: { id: '250' }, departMin: chosen.atMin, departLine: chosen.line, departHeadsign: chosen.headsign, departures, ...over };
};
const walk = () => ({ type: 'walk', from: {}, to: {}, minutes: 3 });
const metro = () => ({ type: 'ride', mode: 'metro', lines: ['5'], headsign: 'Aeroport', stopIds: ['1', '2'], from: {}, to: {}, departMin: 700, departLine: '5', departHeadsign: 'Aeroport', departures: [{ atMin: 700, line: '5', headsign: 'Aeroport', live: true, seenMs: 1 }] });
const journey = (...legs) => ({ id: 'j1', legs });
const ask = (live, { nowMin = 600, ...over } = {}) => busMarkerTarget({ live, planned: over.planned ?? live, view: 'detail', step: null, nowMs: toWall(nowMin), toWall, prev: null, ...over });

describe('which bus', () => {
  const j = journey(walk(), ride([liveDep(610, 599)]));

  it('Preview: the first Ride Leg when it is a bus', () => {
    expect(ask(j)).toMatchObject({ legIndex: 1, line: '16', headsign: 'Vinalesa', stopId: '324', atMin: 610, row: { seenMs: toWall(599), targetMs: toWall(610) } });
  });

  it('Preview: nothing when the first Ride Leg is Metro, or when there is only walking', () => {
    expect(ask(journey(walk(), metro()))).toBeNull();
    expect(ask(journey(walk()))).toBeNull();
    expect(ask(null)).toBeNull();
  });

  it('On trip, Walk step: the next Ride Leg if it is a bus', () => {
    expect(ask(j, { view: 'trip', step: { legIndex: 0, kind: 'walk' } })).toMatchObject({ legIndex: 1 });
    expect(ask(journey(walk(), metro()), { view: 'trip', step: { legIndex: 0, kind: 'walk' } })).toBeNull();
  });

  it('On trip, Board step: that Leg if it is a bus', () => {
    expect(ask(j, { view: 'trip', step: { legIndex: 1, kind: 'board' } })).toMatchObject({ legIndex: 1 });
    expect(ask(journey(metro()), { view: 'trip', step: { legIndex: 0, kind: 'board' } })).toBeNull();
  });

  it('On trip, Ride step, arrived and the final walk: none', () => {
    expect(ask(j, { view: 'trip', step: { legIndex: 1, kind: 'ride' } })).toBeNull();
    expect(ask(j, { view: 'trip', step: null })).toBeNull();
    const home = journey(ride([dep(610)]), walk());
    expect(ask(home, { view: 'trip', step: { legIndex: 1, kind: 'walk' } })).toBeNull();
  });

  it('a two-bus Journey: first bus, none while riding, second bus after the transfer walk', () => {
    const two = journey(walk(), ride([dep(610)]), walk(), ride([dep(630)], { stopIds: ['9', '8'] }), walk());
    const at = (legIndex, kind) => ask(two, { view: 'trip', step: { legIndex, kind } });
    expect(at(0, 'walk').legIndex).toBe(1);
    expect(at(1, 'ride')).toBeNull();
    expect(at(2, 'walk')).toMatchObject({ legIndex: 3, stopId: '9' });
    expect(at(3, 'board').legIndex).toBe(3);
    expect(at(3, 'ride')).toBeNull();
    expect(at(4, 'walk')).toBeNull();
  });

  it('a bus then Metro: nothing for the Metro Leg', () => {
    const mixed = journey(ride([dep(610)]), walk(), metro());
    expect(ask(mixed, { view: 'trip', step: { legIndex: 1, kind: 'walk' } })).toBeNull();
    expect(ask(mixed, { view: 'trip', step: { legIndex: 2, kind: 'board' } })).toBeNull();
  });
});

describe('the departure and its rows', () => {
  it('follows the Leg\'s chosen departure, not the first of the list', () => {
    const j = journey(ride([dep(605), dep(612)], { chosen: dep(612) }));
    expect(ask(j).atMin).toBe(612);
  });

  it('has no row for a timetable departure, nor for a live one that carries no response time', () => {
    expect(ask(journey(ride([dep(610)]))).row).toBeNull();
    expect(ask(journey(ride([dep(610, { live: true })]))).row).toBeNull();
  });

  it('falls back to the Leg\'s own departure when a locked one left the list', () => {
    const leg = ride([dep(630)], { departMin: 610, departLine: '16', departHeadsign: 'Vinalesa' });
    expect(ask(journey(leg))).toMatchObject({ atMin: 610, row: null });
  });

  it('scheduledMs is the nearest timetable departure of the planned Leg, same Line and terminus, within 3 min', () => {
    const planned = journey(ride([dep(608), dep(620), dep(611, { line: '6' })]));
    const live = journey(ride([liveDep(610, 599)]));
    expect(ask(live, { planned }).scheduledMs).toBe(toWall(608));
    expect(ask(journey(ride([liveDep(614, 599)])), { planned }).scheduledMs).toBeNull();
    expect(ask(journey(ride([{ ...liveDep(610, 599), headsign: 'Poeta Querol' }])), { planned }).scheduledMs).toBeNull();
    expect(ask(live, { planned: journey(ride([dep(608, { headsign: 'VINALESA' })])) }).scheduledMs).toBe(toWall(608));
  });
});

describe('the identity of a followed departure', () => {
  const first = (departures, over) => ask(journey(ride(departures)), over);
  const next = (prev, departures, over = {}) => ask(journey(ride(departures, over.legOver)), { prev, ...over });
  const board = { view: 'trip', step: { legIndex: 0, kind: 'board' } };
  // an answer of the feed read at `seen`: its rows
  const answer = (seen, ...atMins) => atMins.map((m) => liveDep(m, seen));
  // The Leg's departure when the card has no row for the held bus: it counts down on the minute of its last row (liveJourney's identity step)
  const onLast = (departMin) => ({ departMin, departLine: '16', departHeadsign: 'Vinalesa' });

  it('a delay is the same bus: 610 alone becomes 612 and the card shows 612', () => {
    const a = first(answer(599, 610));
    const b = next(a, answer(600, 612), { nowMin: 600 });
    expect(b.id).toBe(a.id);
    expect(b.atMin).toBe(612);
    expect(b.row.seenMs).toBe(toWall(600));
  });

  it('stays while the row drifts between polls, and an unchanged answer changes nothing', () => {
    const a = first(answer(599, 610));
    const b = next(a, answer(600, 610.9));
    const c = next(b, answer(601, 610.2));
    expect(c.id).toBe(a.id);
    const same = next(c, answer(601, 610.2, 640)); // the same answer again, nothing newer
    expect(same).toEqual(c);
  });

  it('a live row for a timetable departure up to 3 min off is the same bus', () => {
    const a = first([dep(610)]);
    const b = next(a, answer(600, 612.5));
    expect(b.id).toBe(a.id);
    expect(b.row).not.toBeNull();
  });

  it('the user choosing another departure is another bus, whatever the distance: timetable 610 to 613', () => {
    const a = first([dep(610), dep(613)], { choiceKey: null });
    const b = next(a, [dep(610), dep(613)], { choiceKey: 'j1|613|16|Vinalesa', legOver: { chosen: dep(613) } });
    expect(b.id).not.toBe(a.id);
    expect(b.atMin).toBe(613);
    const c = next(b, [dep(610), dep(613)], { choiceKey: 'j1|613|16|Vinalesa', legOver: { chosen: dep(613) } });
    expect(c.id).toBe(b.id); // the same choice again
  });

  it('610 and 612 become 612 alone: the bus vanished, the 612 is its neighbour, so the bus is kept on its last row', () => {
    const a = first(answer(599, 610, 612));
    const b = next(a, answer(600, 612), { nowMin: 600.1, legOver: onLast(610) });
    expect(b.id).toBe(a.id);
    expect(b.atMin).toBe(610);
    expect(b.row).toEqual(a.row);
    expect(b.siblings).toEqual([612]);
  });

  it('then, 20 s past due, the Journey\'s own choice takes over in Preview, as another bus', () => {
    const a = first(answer(599, 610, 612));
    const b = next(a, answer(600, 612), { nowMin: 600.1, legOver: onLast(610) });
    const c = next(b, answer(609.9, 612), { nowMin: 610.4 });
    expect(c.id).not.toBe(a.id);
    expect(c.atMin).toBe(612);
  });

  it('bunched buses never swap: 610 and 611.2 in one answer, then only 611.4', () => {
    const a = first(answer(599, 610, 611.2));
    const b = next(a, answer(600, 611.4), { nowMin: 600, legOver: onLast(610) });
    expect(b.id).toBe(a.id);
    expect(b.atMin).toBe(610);
    const c = next(a, answer(600, 610.2, 611.4));
    expect(c.id).toBe(a.id);
    expect(c.atMin).toBe(610.2);
  });

  it('is not over until judged on the matched row: a fresh row at 610.8 read at 610.4 is the same bus', () => {
    const a = first(answer(609, 610));
    const b = next(a, answer(610.4, 610.8), { nowMin: 610.4 });
    expect(b.id).toBe(a.id);
    expect(b.gone).toBeUndefined();
    expect(b.atMin).toBe(610.8);
  });

  it('an empty answer in Preview with the bus 2 min late keeps counting the last target', () => {
    const a = first(answer(599, 610));
    const b = next(a, [dep(610)], { nowMin: 601 }); // no live row any more, the timetable row is back
    expect(b.id).toBe(a.id);
    expect(b.row).toEqual(a.row);
    expect(b.atMin).toBe(610);
  });

  it('the Journey moving on to a departure more than 3 min later is another bus', () => {
    const a = first(answer(599, 610));
    const b = next(a, [dep(619)], { nowMin: 600 });
    expect(b.id).not.toBe(a.id);
    expect(b.atMin).toBe(619);
  });

  it('Board: a vanished row that is not over yet is still the followed bus, on its last row', () => {
    const a = first(answer(599, 610, 612), board);
    const b = next(a, answer(609.9, 612), { ...board, nowMin: 609.9, legOver: onLast(610) });
    expect(b.id).toBe(a.id);
    expect(b.row).toEqual(a.row);
  });

  it('Board: 20 s past due, hands over to the following departure of the Line and headsign, once', () => {
    const a = first(answer(599, 610, 618), board);
    const late = { ...board, nowMin: 610 + 21 / 60 };
    const b = next(a, answer(610.3, 618), late);
    expect(b.id).not.toBe(a.id);
    expect(b.atMin).toBe(618);
    const c = next(b, answer(610.6, 618.4), { ...late, nowMin: 610.6 });
    expect(c.id).toBe(b.id);
    expect(c.row.seenMs).toBe(toWall(610.6));
  });

  it('Board: with no following bus there is a tombstone, which keeps the ended bus away and lets a later one take over', () => {
    const a = first(answer(599, 610), board);
    const late = { ...board, nowMin: 610.4 };
    const t = next(a, [dep(615, { line: '6' })], { ...late, legOver: onLast(610) });
    expect(t).toMatchObject({ gone: true, id: a.id });
    const again = next(t, [dep(615, { line: '6' })], { ...late, nowMin: 611, legOver: onLast(610) });
    expect(again).toMatchObject({ gone: true, id: a.id });
    const back = next(t, answer(611, 610.6), { ...late, nowMin: 611 }); // the ended bus cannot come back
    expect(back.gone).toBe(true);
    const later = next(t, answer(611, 618), { ...late, nowMin: 611 });
    expect(later.gone).toBeUndefined();
    expect(later.id).not.toBe(a.id);
    expect(later.atMin).toBe(618);
  });

  it('a timetable departure 20 s past due is over: nothing, and not the next bus unless the Journey moves on', () => {
    const a = first([dep(610)]);
    const t = next(a, [dep(610)], { nowMin: 610.4 });
    expect(t).toMatchObject({ gone: true, id: a.id });
    const n = next(t, [dep(620)], { nowMin: 610.5 });
    expect(n.id).not.toBe(a.id);
    expect(n.gone).toBeUndefined();
  });

  it('uses the absolute target of a row, not a clock minute', () => {
    const a = first([{ ...liveDep(610, 599), targetMs: toWall(610) + 17000 }]);
    expect(a.row.targetMs).toBe(toWall(610) + 17000);
  });

  it('a new Leg or Journey is a new departure', () => {
    const a = first(answer(599, 610));
    const other = busMarkerTarget({ live: { ...journey(ride(answer(599, 610))), id: 'j2' }, planned: null, view: 'detail', step: null, nowMs: toWall(600), toWall, prev: a });
    expect(other.id).not.toBe(a.id);
  });
});

describe('MetroBus Ride Leg (#210)', () => {
  // The saved Softour estimations of stop 760: parsed rows, as liveArrivals turns them into live departures.
  const NOW = Date.UTC(2026, 11, 14, 21, 30);
  const rows = parseMetrobusEstimations(sample, { lines: ['170B', '161A'], now: new Date(NOW) });
  const asDep = (r) => ({ atMin: r.minutes, line: r.line, headsign: 'Val\u00e8ncia', live: true, seenMs: r.seenAt, targetMs: r.targetTimestamp, ...(r.latitude != null && { lonLat: [r.longitude, r.latitude] }) });
  const mbRide = (departures) => ride(departures, { mode: 'metrobus', lines: ['170B'], headsign: 'Val\u00e8ncia' });
  const mb = (departures, over) => ask(journey(walk(), mbRide(departures)), { nowMin: 0, ...over });
  const gpsRow = rows.find((r) => r.line === '170B' && r.latitude != null);

  it('GPS: the row carries the estimation\'s almex position, and the network', () => {
    const t = mb([asDep(gpsRow)]);
    expect(t).toMatchObject({ legIndex: 1, network: 'metrobus', row: { seenMs: NOW, lonLat: [gpsRow.longitude, gpsRow.latitude] } });
    expect(t.row.lonLat).toEqual([-0.393229, 39.467492]);
  });

  it('minutes only: a row with no almex is a plain arrival row, not an error', () => {
    const t = mb([asDep({ ...gpsRow, latitude: undefined, longitude: undefined })]);
    expect(t.row).toEqual({ seenMs: NOW, targetMs: gpsRow.targetTimestamp });
  });

  it('timetable fallback: no estimation gives a marker with no row', () => {
    expect(mb([dep(1, { headsign: 'Val\u00e8ncia' })])).toMatchObject({ network: 'metrobus', row: null });
  });

  it('EMT targets are unchanged: no network key', () => {
    expect(ask(journey(walk(), ride([liveDep(610, 599)])))).not.toHaveProperty('network');
  });
});
