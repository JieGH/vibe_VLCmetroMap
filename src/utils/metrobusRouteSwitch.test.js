import { describe, it, expect, afterEach } from 'vitest';
import { metrobusRouteOn } from './metrobusRouteSwitch';

describe('metrobusRouteOn', () => {
  afterEach(() => { delete globalThis.location; });
  it('is on only with ?metrobusRoute=1', () => {
    expect(metrobusRouteOn()).toBe(false);
    globalThis.location = { search: '?metrobusRoute=1' };
    expect(metrobusRouteOn()).toBe(true);
    globalThis.location = { search: '?metrobusRoute=0' };
    expect(metrobusRouteOn()).toBe(false);
  });
});
