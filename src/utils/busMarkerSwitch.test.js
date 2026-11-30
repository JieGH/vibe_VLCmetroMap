// @vitest-environment jsdom
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { busMarkerOn, resetBusMarkerSwitch } from './busMarkerSwitch';

const open = (search) => window.history.replaceState({}, '', `/${search}`);
beforeEach(() => { localStorage.clear(); open(''); resetBusMarkerSwitch(); });

describe('the local switch of the bus marker', () => {
  it('is off by default', () => {
    expect(busMarkerOn()).toBe(false);
  });

  it('?busMarker=1 turns it on and remembers it; ?busMarker=0 clears it', () => {
    open('?busMarker=1');
    expect(busMarkerOn()).toBe(true);
    expect(localStorage.getItem('xarxa_bus_marker')).toBe('1');
    open('');
    resetBusMarkerSwitch();
    expect(busMarkerOn()).toBe(true); // kept without the parameter
    open('?busMarker=0');
    resetBusMarkerSwitch();
    expect(busMarkerOn()).toBe(false);
    expect(localStorage.getItem('xarxa_bus_marker')).toBeNull();
  });

  it('only "1" turns it on', () => {
    localStorage.setItem('xarxa_bus_marker', 'true');
    expect(busMarkerOn()).toBe(false);
    open('?busMarker=yes');
    resetBusMarkerSwitch();
    expect(busMarkerOn()).toBe(false);
  });

  it('is read once', () => {
    expect(busMarkerOn()).toBe(false);
    localStorage.setItem('xarxa_bus_marker', '1');
    expect(busMarkerOn()).toBe(false);
  });

  it('survives storage that throws', () => {
    const get = vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => { throw new Error('blocked'); });
    expect(busMarkerOn()).toBe(false);
    get.mockRestore();
    const set = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new Error('blocked'); });
    open('?busMarker=1');
    resetBusMarkerSwitch();
    expect(busMarkerOn()).toBe(true); // this session only
    set.mockRestore();
  });
});
