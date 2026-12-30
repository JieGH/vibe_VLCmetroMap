import { describe, it, expect } from 'vitest';
import { summarise, allNightSeen } from './metroNightCore.mjs';

const at = (min) => Date.UTC(2026, 11, 31, 23, min);
const answer = (min, trains) => ({ t: at(min), status: 200, body: { previsiones: trains.length ? [{ line: 1, trains }] : [] } });

describe('metro night summary', () => {
  it('counts answers, trains, the smallest seconds and vehicles per line and half hour', () => {
    const rows = [
      answer(0, [{ seconds: 300, vehicle: 7 }, { seconds: 90, vehicle: 8 }]), answer(2, [{ seconds: 200, vehicle: 7 }]),
      answer(4, []), answer(32, []), { t: at(6), error: 'timeout' },
    ];
    expect(summarise(rows, [1, 2])).toEqual([
      { line: '1', slot: at(0), answers: 3, withTrains: 2, minSeconds: 90, vehicles: 2 },
      { line: '1', slot: at(30), answers: 1, withTrains: 0, minSeconds: null, vehicles: 0 },
      { line: '2', slot: at(0), answers: 3, withTrains: 0, minSeconds: null, vehicles: 0 },
      { line: '2', slot: at(30), answers: 1, withTrains: 0, minSeconds: null, vehicles: 0 },
    ]);
  });
  it('says when the all-night notice appeared and went', () => {
    const night = { texts: { es: { title: 'Servicio ininterrumpido', body: '' } } };
    expect(allNightSeen([{ t: 1, notices: [] }, { t: 2, notices: [night] }, { t: 3, notices: [] }])).toEqual({ first: 2, goneAt: 3 });
    expect(allNightSeen([{ t: 2, notices: [night] }])).toEqual({ first: 2, goneAt: null });
  });
});
