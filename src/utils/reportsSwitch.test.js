// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

let sw;
beforeEach(async () => { localStorage.clear(); vi.resetModules(); sw = await import('./reportsSwitch'); });
afterEach(() => vi.restoreAllMocks());

describe('the switch for automatic reports (#406)', () => {
  const refuseWrites = () => vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new Error('QuotaExceededError'); });

  it('is on at a fresh start, and a choice that cannot be saved holds until the page closes', () => {
    refuseWrites();
    expect(sw.reportsOn()).toBe(true);
    sw.setReportsOn(false);
    expect(sw.reportsOn()).toBe(false);
    sw.setReportsOn(true);
    expect(sw.reportsOn()).toBe(true);
  });

  it('a stored "off" stays off, a stored "on" is on', () => {
    localStorage.setItem('xarxa_reports', '0');
    expect(sw.reportsOn()).toBe(false);
    localStorage.setItem('xarxa_reports', '1');
    expect(sw.reportsOn()).toBe(true);
  });

  it('switching off counts at once, also when an "on" answer is already saved', () => {
    sw.setReportsOn(true);
    refuseWrites();
    sw.setReportsOn(false);
    expect(sw.reportsOn()).toBe(false);
  });

  it('a saved answer of another tab is followed', () => {
    sw.setReportsOn(true);
    localStorage.setItem('xarxa_reports', '0');
    expect(sw.reportsOn()).toBe(false);
  });
});
