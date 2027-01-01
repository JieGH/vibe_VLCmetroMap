// @vitest-environment jsdom
import { readFileSync } from 'node:fs';
import { describe, it, expect, afterEach, beforeEach, vi } from 'vitest';
import { renderHook, act, cleanup } from '@testing-library/react';
import { useHeadingUp } from './useHeadingUp';
import { createLiveFixChannel } from '../services/liveTracking';
import { resetHeadingUpSwitch } from '../utils/headingUpSwitch';

const h = vi.hoisted(() => ({ reduced: false, coarse: true }));
vi.mock('../utils/reducedMotion', () => ({ reducedMotion: () => h.reduced }));

const fakeMap = () => {
  const on = {};
  const container = document.body.appendChild(document.createElement('div'));
  const m = {
    bearing: 0, eases: [],
    on: (n, f) => { (on[n] ??= new Set()).add(f); }, off: (n, f) => on[n]?.delete(f),
    fire: (n, e = {}) => [...(on[n] ?? [])].forEach((f) => f(e)),
    getContainer: () => container, getBearing: () => m.bearing,
    easeTo: (o) => { m.eases.push(o); m.bearing = o.bearing; m.fire('move'); },
  };
  return m;
};
// alpha counts anticlockwise from north; flat phone.
const point = (heading) => act(async () => {
  const e = new Event('deviceorientationabsolute');
  Object.assign(e, { absolute: true, alpha: (360 - heading) % 360, beta: 0, gamma: 0 });
  window.dispatchEvent(e);
  await vi.advanceTimersByTimeAsync(150);
});

let map, channel, dot, onStart, onEnd, onFail;
const setup = () => renderHook(() => useHeadingUp({ map, liveFixChannel: channel, getDot: () => dot, onStart, onEnd, onFail }));
const press = (hook, centred = true) => { let used; act(() => { used = hook.result.current.press(centred); }); return used; };
const turnedOn = async (heading = 90) => { const hook = setup(); press(hook); await point(heading); return hook; };

beforeEach(() => {
  vi.useFakeTimers();
  h.reduced = false; h.coarse = true; resetHeadingUpSwitch();
  window.matchMedia = () => ({ matches: h.coarse });
  map = fakeMap(); channel = createLiveFixChannel(); dot = [-0.38, 39.47];
  onStart = vi.fn(); onEnd = vi.fn(); onFail = vi.fn();
});
afterEach(() => { cleanup(); vi.useRealTimers(); delete window.DeviceOrientationEvent.requestPermission; document.body.innerHTML = ''; });
window.DeviceOrientationEvent ??= class extends Event {};

describe('useHeadingUp', () => {
  it('a press while not centred is left to the button’s usual job', () => {
    const hook = setup();
    expect(press(hook, false)).toBe(false);
    expect(hook.result.current.on).toBe(false);
  });

  it('a press while centred turns the map to the Device Heading, around the dot, keeping the zoom', async () => {
    const hook = await turnedOn(90);
    expect(hook.result.current.on).toBe(true);
    expect(onStart).toHaveBeenCalled();
    const ease = map.eases.at(-1);
    expect(ease).toMatchObject({ bearing: 90, center: dot, easeId: 'heading-up', essential: true });
    expect(ease.padding).toHaveProperty('bottom');
    expect(ease).not.toHaveProperty('zoom');
  });

  it('follows later headings and later fixes', async () => {
    await turnedOn(90);
    await point(100); await point(100); await point(100); await point(100);
    expect(map.eases.at(-1).bearing).toBeGreaterThan(97); // the compass stops within 3 degrees
    act(() => channel.publish({ coordinates: [-0.39, 39.48] }));
    expect(map.eases.at(-1).center).toEqual([-0.39, 39.48]);
  });

  it('marks the map and turns the cone by the heading less the bearing', async () => {
    const hook = await turnedOn(90);
    const el = map.getContainer();
    const cone = el.appendChild(document.createElement('div'));
    cone.className = 'user-location-cone';
    expect(el.dataset.headingUp).toBe('true');
    map.bearing = 30; map.fire('move');
    expect(cone.style.transform).toBe('rotate(60deg)');
    act(() => hook.result.current.end());
    expect(el.dataset.headingUp).toBeUndefined();
  });

  it('a second press puts the map north up around the dot and stops the compass', async () => {
    const hook = await turnedOn(90);
    expect(press(hook)).toBe(true);
    expect(hook.result.current.on).toBe(false);
    expect(map.eases.at(-1)).toMatchObject({ bearing: 0, center: dot, duration: 400 });
    const count = map.eases.length;
    await point(200);
    expect(map.eases).toHaveLength(count);
  });

  it('northUp() only turns, and does nothing on a map that is north up', async () => {
    const hook = await turnedOn(90);
    act(() => { hook.result.current.end(); hook.result.current.northUp(); });
    expect(map.eases.at(-1)).toMatchObject({ bearing: 0 });
    expect(map.eases.at(-1)).not.toHaveProperty('center');
    const count = map.eases.length;
    act(() => hook.result.current.northUp());
    expect(map.eases).toHaveLength(count);
  });

  it('under reduced motion the turn to the heading and back is not eased', async () => {
    h.reduced = true;
    const hook = await turnedOn(90);
    expect(map.eases[0].duration).toBe(0);
    press(hook);
    expect(map.eases.at(-1).duration).toBe(0);
  });

  it('end() leaves the angle, hands over the last fix, and does nothing twice', async () => {
    const hook = await turnedOn(90);
    act(() => channel.publish({ coordinates: [-0.39, 39.48] }));
    const count = map.eases.length;
    act(() => { hook.result.current.end(); hook.result.current.end(); });
    expect(map.eases).toHaveLength(count);
    expect(map.bearing).toBe(90);
    expect(onEnd).toHaveBeenCalledTimes(1);
    expect(onEnd).toHaveBeenCalledWith({ coordinates: [-0.39, 39.48] });
  });

  it('does not turn while a finger is on the map, so a drag can start', async () => {
    await turnedOn(90);
    const count = map.eases.length;
    act(() => map.fire('touchstart'));
    await point(150);
    expect(map.eases).toHaveLength(count);
    act(() => map.fire('touchend', { originalEvent: { touches: [] } }));
    expect(map.eases.length).toBe(count + 1);
  });

  it('end() before the compass answered means it never turns', async () => {
    const hook = setup();
    press(hook);
    act(() => hook.result.current.end());
    await point(90);
    await act(() => vi.advanceTimersByTimeAsync(2000));
    expect(hook.result.current.on).toBe(false);
    expect(map.eases).toHaveLength(0);
    expect(onFail).not.toHaveBeenCalled();
  });

  it('a second press while it is still waiting is swallowed', () => {
    const hook = setup();
    press(hook);
    expect(press(hook)).toBe(true);
    expect(onFail).not.toHaveBeenCalled();
  });

  it('shows it is waiting only when the compass takes a moment', async () => {
    const hook = setup();
    press(hook);
    expect(hook.result.current.waiting).toBe(false);
    await act(() => vi.advanceTimersByTimeAsync(300));
    expect(hook.result.current.waiting).toBe(true);
    await point(90);
    expect(hook.result.current.waiting).toBe(false);
  });

  it('never shows waiting when the compass answers at once, nor after end() or no compass', async () => {
    const hook = setup();
    press(hook);
    await point(90);
    await act(() => vi.advanceTimersByTimeAsync(500));
    expect(hook.result.current.waiting).toBe(false);
    act(() => hook.result.current.end());
    press(hook);
    await act(() => vi.advanceTimersByTimeAsync(300));
    act(() => hook.result.current.end());
    expect(hook.result.current.waiting).toBe(false);
    press(hook);
    await act(() => vi.advanceTimersByTimeAsync(1100));
    expect(hook.result.current.waiting).toBe(false);
  });

  it('hides the centre pin while it is on, whose ball would cover the cone', () => {
    const css = readFileSync('src/index.css', 'utf8');
    expect(css).toMatch(/\.map-container\[data-heading-up\] \.centre-pin-overlay \{ visibility: hidden; \}/);
  });

  it('without a compass says so after a second and stays out of the way', async () => {
    const hook = setup();
    press(hook);
    await act(() => vi.advanceTimersByTimeAsync(1100));
    expect(onFail).toHaveBeenCalledWith('noCompass');
    expect(hook.result.current.available).toBe(false);
    expect(press(hook)).toBe(false);
  });

  it('asks for permission inside the press, and a refusal is not asked again', async () => {
    const ask = vi.fn(() => Promise.resolve('denied'));
    window.DeviceOrientationEvent.requestPermission = ask;
    const hook = setup();
    act(() => { hook.result.current.press(true); expect(ask).toHaveBeenCalled(); });
    await act(() => vi.advanceTimersByTimeAsync(10));
    expect(onFail).toHaveBeenCalledWith('refused');
    expect(press(hook)).toBe(false);
    expect(ask).toHaveBeenCalledTimes(1);
    expect(map.eases).toHaveLength(0);
  });

  it('is not offered with a mouse, or switched off on the device', () => {
    h.coarse = false;
    expect(setup().result.current.available).toBe(false);
    h.coarse = true;
    window.history.replaceState({}, '', '/?headingUp=0'); resetHeadingUpSwitch();
    const hook = setup();
    expect(press(hook)).toBe(false);
    localStorage.clear(); window.history.replaceState({}, '', '/'); resetHeadingUpSwitch();
  });

  it('ends when the map goes (the Dashboard)', async () => {
    const hook = await turnedOn(90);
    hook.unmount();
    expect(onEnd).toHaveBeenCalled();
  });
});
