import { describe, it, expect } from 'vitest';
import { targetsOf } from './useLiveJourney';

const ride = (id) => ({ type: 'ride', mode: 'bus', from: { id } });
const walk = { type: 'walk' };
const plan = { status: 'ok', journeys: [...'ABCDEF'].map((x) => ({ id: x, legs: [walk, ride(x), ride(`${x}2`), ride(`${x}3`), ride(`${x}4`)] })) };
const ids = (open) => targetsOf(plan, open).map((l) => l.from.id);

describe('which stops ask live arrivals (F6)', () => {
  it('asks the first boarding of the top 3 Journeys when none is open', () => {
    expect(ids(null)).toEqual(['A', 'B', 'C']);
  });
  it('asks the opened Journey outside the top 3 for its own first boarding too', () => {
    expect(ids('E')).toEqual(['A', 'B', 'C', 'E', 'E2', 'E3']);
  });
  it('asks no stop twice when the opened Journey is one of the top 3', () => {
    expect(ids('A')).toEqual(['A', 'B', 'C', 'A2', 'A3']);
  });
  it('asks nothing for a plan that is not ok', () => {
    expect(targetsOf({ status: 'none', journeys: [] }, 'A')).toEqual([]);
  });
});
