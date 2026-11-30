// @vitest-environment jsdom
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { busMarkerOn, resetBusMarkerSwitch } from './busMarkerSwitch';

const open = (search) => { window.history.replaceState({}, '', `/${search}`); resetBusMarkerSwitch(); };
beforeEach(() => { localStorage.clear(); open(''); });

describe('the local switch of the bus marker', () => {
  it('is on by default', () => {
    expect(busMarkerOn()).toBe(true);
  });

  it('?busMarker=0 turns it off and remembers it; ?busMarker=1 turns it on again', () => {
    open('?busMarker=0');
    expect(busMarkerOn()).toBe(false);
    open('');
    expect(busMarkerOn()).toBe(false); // kept without the parameter
    open('?busMarker=1');
    expect(busMarkerOn()).toBe(true);
    open('');
    expect(busMarkerOn()).toBe(true);
  });

  it('only "0" turns it off; the "1" that older versions stored stays on', () => {
    open('?busMarker=no');
    expect(busMarkerOn()).toBe(true);
    localStorage.setItem('xarxa_bus_marker', '1');
    open('');
    expect(busMarkerOn()).toBe(true);
  });

  it('is read once', () => {
    expect(busMarkerOn()).toBe(true);
    localStorage.setItem('xarxa_bus_marker', '0');
    expect(busMarkerOn()).toBe(true);
  });

  it('survives storage that throws', () => {
    const get = vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => { throw new Error('blocked'); });
    expect(busMarkerOn()).toBe(true);
    get.mockRestore();
    const set = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new Error('blocked'); });
    open('?busMarker=0');
    expect(busMarkerOn()).toBe(false); // this session only
    set.mockRestore();
  });
});
