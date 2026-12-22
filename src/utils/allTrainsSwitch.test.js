// @vitest-environment jsdom
import { describe, it, expect, beforeEach } from 'vitest';
import { allTrainsOn, resetAllTrainsSwitch } from './allTrainsSwitch';

describe('allTrainsOn (#268)', () => {
  beforeEach(() => { localStorage.clear(); open(''); });
  const open = (search) => { window.history.replaceState({}, '', `/${search}`); resetAllTrainsSwitch(); };

  it('is off by default', () => { expect(allTrainsOn()).toBe(false); });

  it('?allTrains=1 turns it on and keeps it on on this device; ?allTrains=0 turns it off again', () => {
    open('?allTrains=1');
    expect(allTrainsOn()).toBe(true);
    open('');
    expect(allTrainsOn()).toBe(true);
    open('?allTrains=0');
    expect(allTrainsOn()).toBe(false);
    open('');
    expect(allTrainsOn()).toBe(false);
  });
});
