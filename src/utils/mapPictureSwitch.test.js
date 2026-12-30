// @vitest-environment jsdom
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { mapPictureOn, resetMapPictureSwitch } from './mapPictureSwitch';

const open = (search) => { window.history.replaceState({}, '', `/${search}`); resetMapPictureSwitch(); };
beforeEach(() => { localStorage.clear(); open(''); });

describe('the local switch of the Region Picture', () => {
  it('is on by default', () => {
    expect(mapPictureOn()).toBe(true);
  });

  it('?mapPicture=0 turns it off and remembers it; ?mapPicture=1 turns it on again', () => {
    open('?mapPicture=0');
    expect(mapPictureOn()).toBe(false);
    open('');
    expect(mapPictureOn()).toBe(false); // kept without the parameter
    open('?mapPicture=1');
    expect(mapPictureOn()).toBe(true);
    open('');
    expect(mapPictureOn()).toBe(true);
  });

  it('only "0" turns it off; the "1" that older versions stored stays on', () => {
    open('?mapPicture=no');
    expect(mapPictureOn()).toBe(true);
    localStorage.setItem('xarxa_map_picture', '1');
    open('');
    expect(mapPictureOn()).toBe(true);
  });

  it('is read once', () => {
    expect(mapPictureOn()).toBe(true);
    localStorage.setItem('xarxa_map_picture', '0');
    expect(mapPictureOn()).toBe(true);
  });

  it('survives storage that throws', () => {
    const get = vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => { throw new Error('blocked'); });
    expect(mapPictureOn()).toBe(true);
    get.mockRestore();
    const set = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new Error('blocked'); });
    open('?mapPicture=0');
    expect(mapPictureOn()).toBe(false); // this session only
    set.mockRestore();
  });
});
