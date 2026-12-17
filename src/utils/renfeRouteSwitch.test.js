// @vitest-environment jsdom
import { describe, it, expect, beforeEach } from 'vitest';
import { renfeRouteOn, resetRenfeRouteSwitch } from './renfeRouteSwitch';

describe('renfeRouteOn (#241)', () => {
  beforeEach(() => { localStorage.clear(); open(''); });
  const open = (search) => { window.history.replaceState({}, '', `/${search}`); resetRenfeRouteSwitch(); };

  it('is off by default', () => { expect(renfeRouteOn()).toBe(false); });

  it('?renfeRoute=1 turns it on and keeps it on this device; ?renfeRoute=0 turns it off again', () => {
    open('?renfeRoute=1');
    expect(renfeRouteOn()).toBe(true);
    open('');
    expect(renfeRouteOn()).toBe(true);
    open('?renfeRoute=0');
    expect(renfeRouteOn()).toBe(false);
    open('');
    expect(renfeRouteOn()).toBe(false);
  });
});
