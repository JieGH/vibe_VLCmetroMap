// @vitest-environment jsdom
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { headingUpOn, resetHeadingUpSwitch } from './headingUpSwitch';

const open = (search) => { window.history.replaceState({}, '', `/${search}`); resetHeadingUpSwitch(); };
beforeEach(() => { localStorage.clear(); open(''); });

describe('the local switch of Heading-up', () => {
  it('is on by default', () => {
    expect(headingUpOn()).toBe(true);
  });

  it('?headingUp=0 turns it off and remembers it; ?headingUp=1 turns it on again', () => {
    open('?headingUp=0');
    expect(headingUpOn()).toBe(false);
    open('');
    expect(headingUpOn()).toBe(false); // kept without the parameter
    open('?headingUp=1');
    expect(headingUpOn()).toBe(true);
    open('');
    expect(headingUpOn()).toBe(true);
  });

  it('only "0" turns it off; the "1" that older versions stored stays on', () => {
    open('?headingUp=no');
    expect(headingUpOn()).toBe(true);
    localStorage.setItem('xarxa_heading_up', '1');
    open('');
    expect(headingUpOn()).toBe(true);
  });

  it('is read once', () => {
    expect(headingUpOn()).toBe(true);
    localStorage.setItem('xarxa_heading_up', '0');
    expect(headingUpOn()).toBe(true);
  });

  it('survives storage that throws', () => {
    const get = vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => { throw new Error('blocked'); });
    expect(headingUpOn()).toBe(true);
    get.mockRestore();
    const set = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new Error('blocked'); });
    open('?headingUp=0');
    expect(headingUpOn()).toBe(false); // this session only
    set.mockRestore();
  });
});
