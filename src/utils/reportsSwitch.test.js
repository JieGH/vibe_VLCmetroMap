// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

let sw;
beforeEach(async () => { localStorage.clear(); vi.resetModules(); sw = await import('./reportsSwitch'); });
afterEach(() => vi.restoreAllMocks());

describe('an answer that the browser refuses to save (#406)', () => {
  const refuseWrites = () => vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new Error('QuotaExceededError'); });

  it.each([['nothing stored', null], ['"on" stored before the card existed', '1']])('holds until the page closes: %s', (_, before) => {
    if (before) localStorage.setItem('xarxa_reports', before);
    refuseWrites();
    expect([sw.reportsAnswered(), sw.reportsOn()]).toEqual([false, false]);
    sw.setReportsOn(true);
    expect([sw.reportsAnswered(), sw.reportsOn()]).toEqual([true, true]);
    sw.setReportsOn(false);
    expect([sw.reportsAnswered(), sw.reportsOn()]).toEqual([true, false]);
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
