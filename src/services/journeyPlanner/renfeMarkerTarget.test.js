// #238: the one Renfe train the overlay shows.
import { describe, it, expect } from 'vitest';
import { renfeMarkerNumbers, waitedTrain } from './renfeMarkerTarget';

const dep = (number) => ({ atMin: 610, live: true, line: 'C1', headsign: 'Silla', number });
const renfe = { type: 'ride', mode: 'renfe', departMin: 610, departLine: 'C1', departHeadsign: 'Silla', departures: [dep('10001')] };
const walk = { type: 'walk' };
const live = { id: 'j', legs: [walk, renfe, walk] };

describe('renfeMarkerNumbers', () => {
  it('previewing: the numbers of the departure of the Renfe leg', () => {
    expect(renfeMarkerNumbers({ live, view: 'detail' })).toEqual(['10001']);
  });
  it('a merged twin is both numbers', () => {
    const twin = { ...renfe, departures: [dep('30716|14016')] };
    expect(renfeMarkerNumbers({ live: { ...live, legs: [walk, twin] }, view: 'detail' })).toEqual(['30716', '14016']);
  });
  it('on trip: walking to or waiting for the leg, not riding it', () => {
    expect(renfeMarkerNumbers({ live, view: 'trip', step: { legIndex: 0, kind: 'walk' } })).toEqual(['10001']);
    expect(renfeMarkerNumbers({ live, view: 'trip', step: { legIndex: 1, kind: 'board' } })).toEqual(['10001']);
    expect(renfeMarkerNumbers({ live, view: 'trip', step: { legIndex: 1, kind: 'ride' } })).toBeNull();
  });
  it('no Renfe leg, or a departure without a number: nothing', () => {
    expect(renfeMarkerNumbers({ live: { id: 'j', legs: [walk, { ...renfe, mode: 'metro' }] }, view: 'detail' })).toBeNull();
    expect(renfeMarkerNumbers({ live: { ...live, legs: [walk, { ...renfe, departures: [dep(undefined)] }] }, view: 'detail' })).toBeNull();
    expect(renfeMarkerNumbers({ live: null, view: 'detail' })).toBeNull();
  });
});

describe('waitedTrain', () => {
  const t = (tripId, ts = 1) => ({ tripId, ts });
  it('exactly one train: the one of the leg, not its neighbours', () => {
    expect(waitedTrain([t('4049X10002C1'), t('4049X10001C1'), t('4049X10003C1')], ['10001'])).toEqual(t('4049X10001C1'));
  });
  it('the freshest fix when the feed lists the number twice', () => {
    expect(waitedTrain([t('4049X10001C1', 1), t('4050X10001C1', 5)], ['10001']).ts).toBe(5);
  });
  it('no match in the feed: no train', () => {
    expect(waitedTrain([t('4049X10002C1')], ['10001'])).toBeNull();
    expect(waitedTrain([], ['10001'])).toBeNull();
    expect(waitedTrain([t('4049X10001C1')], null)).toBeNull();
  });
});
