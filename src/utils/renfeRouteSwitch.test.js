// @vitest-environment jsdom
import { describe, it, expect, beforeEach } from 'vitest';
import { renfeRouteOn, resetRenfeRouteSwitch } from './renfeRouteSwitch';

describe('renfeRouteOn (#241)', () => {
  beforeEach(() => { localStorage.clear(); open(''); });
  const open = (search) => { window.history.replaceState({}, '', `/${search}`); resetRenfeRouteSwitch(); };

  it('is on by default', () => { expect(renfeRouteOn()).toBe(true); });

  it('?renfeRoute=0 turns it off and keeps it off on this device; ?renfeRoute=1 turns it on again', () => {
    open('?renfeRoute=0');
    expect(renfeRouteOn()).toBe(false);
    open('');
    expect(renfeRouteOn()).toBe(false);
    open('?renfeRoute=1');
    expect(renfeRouteOn()).toBe(true);
    open('');
    expect(renfeRouteOn()).toBe(true);
  });

  it('a device that opted in during the field test stays on', () => {
    localStorage.setItem('xarxa_renfe_route', '1');
    open('');
    expect(renfeRouteOn()).toBe(true);
  });
});
