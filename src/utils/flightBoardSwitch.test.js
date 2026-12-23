// @vitest-environment jsdom
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { flightBoardOn, resetFlightBoardSwitch } from './flightBoardSwitch';

const open = (search) => { window.history.replaceState({}, '', `/${search}`); resetFlightBoardSwitch(); };
beforeEach(() => { localStorage.clear(); open(''); });

describe('the local switch of the Flight Board', () => {
  it('is on by default', () => {
    expect(flightBoardOn()).toBe(true);
  });

  it('?flightBoard=0 turns it off and remembers it; ?flightBoard=1 turns it on again', () => {
    open('?flightBoard=0');
    expect(flightBoardOn()).toBe(false);
    open('');
    expect(flightBoardOn()).toBe(false); // kept without the parameter
    open('?flightBoard=1');
    expect(flightBoardOn()).toBe(true);
    open('');
    expect(flightBoardOn()).toBe(true);
  });

  it('only "0" turns it off; a stored "1" stays on', () => {
    open('?flightBoard=no');
    expect(flightBoardOn()).toBe(true);
    localStorage.setItem('xarxa_flight_board', '1');
    open('');
    expect(flightBoardOn()).toBe(true);
  });

  it('is read once', () => {
    expect(flightBoardOn()).toBe(true);
    localStorage.setItem('xarxa_flight_board', '0');
    expect(flightBoardOn()).toBe(true);
  });

  it('survives storage that throws', () => {
    const get = vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => { throw new Error('blocked'); });
    expect(flightBoardOn()).toBe(true);
    get.mockRestore();
    const set = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new Error('blocked'); });
    open('?flightBoard=0');
    expect(flightBoardOn()).toBe(false); // this session only
    set.mockRestore();
  });
});
