// @vitest-environment jsdom
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { serviceStatusOn, resetServiceStatusSwitch } from './serviceStatusSwitch';

const open = (search) => { window.history.replaceState({}, '', `/${search}`); resetServiceStatusSwitch(); };
beforeEach(() => { localStorage.clear(); open(''); });

describe('the local switch of the service status bar', () => {
  it('is on by default', () => {
    expect(serviceStatusOn()).toBe(true);
  });

  it('?serviceStatus=0 turns it off and remembers it; ?serviceStatus=1 turns it on again', () => {
    open('?serviceStatus=0');
    expect(serviceStatusOn()).toBe(false);
    open('');
    expect(serviceStatusOn()).toBe(false); // kept without the parameter
    open('?serviceStatus=1');
    expect(serviceStatusOn()).toBe(true);
    open('');
    expect(serviceStatusOn()).toBe(true);
  });

  it('only "0" turns it off; the "1" that older versions stored stays on', () => {
    open('?serviceStatus=no');
    expect(serviceStatusOn()).toBe(true);
    localStorage.setItem('xarxa_service_status', '1');
    open('');
    expect(serviceStatusOn()).toBe(true);
  });

  it('is read once', () => {
    expect(serviceStatusOn()).toBe(true);
    localStorage.setItem('xarxa_service_status', '0');
    expect(serviceStatusOn()).toBe(true);
  });

  it('survives storage that throws', () => {
    const get = vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => { throw new Error('blocked'); });
    expect(serviceStatusOn()).toBe(true);
    get.mockRestore();
    const set = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new Error('blocked'); });
    open('?serviceStatus=0');
    expect(serviceStatusOn()).toBe(false); // this session only
    set.mockRestore();
  });
});
