// @vitest-environment jsdom
import { renderHook, act } from '@testing-library/react';
import { StrictMode } from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';

vi.mock('@capacitor/core', () => ({ Capacitor: { isNativePlatform: () => false } }));

import { useJourneyTracking } from './useJourneyTracking';
import { createLiveTracker, createLiveFixChannel, NAV_WATCH_OPTIONS } from '../../services/liveTracking';

// The real tracker and channel, wired the way App.jsx wires them, over a fake position provider.
const ORIGIN = [-0.3763, 39.4699];
const north = (m) => [ORIGIN[0], ORIGIN[1] + m * 0.000009];
const settle = () => act(async () => { await new Promise((r) => setTimeout(r, 0)); });

const setup = () => {
  const active = new Set();
  const opts = [];
  let cb = null;
  let n = 0;
  const provider = {
    watchPosition: vi.fn(async (o, callback) => { n += 1; active.add(n); opts.push(o); cb = callback; return n; }),
    clearWatch: vi.fn(async (id) => { active.delete(id); }),
    getCurrentPosition: vi.fn(async () => ({ coords: { longitude: ORIGIN[0], latitude: ORIGIN[1], accuracy: 8 } })),
  };
  const channel = createLiveFixChannel();
  const tracker = createLiveTracker({ onFix: (f) => channel.publish(f), provider, doc: null });
  const userLocationRef = { current: null };
  let resolveLocate;
  const locateFix = vi.fn(() => new Promise((r) => { resolveLocate = r; }));
  const onClose = vi.fn();
  const view = renderHook((props) => useJourneyTracking({ tracker, channel, userLocationRef, locateFix, onClose, ...props }), {
    initialProps: { journeyOpen: false, liveEligible: false, onTrip: false },
    wrapper: StrictMode,
  });
  const located = { status: 'located', coordinates: ORIGIN, accuracy: 8 };
  return { ...view, active, opts, provider, channel, tracker, userLocationRef, locateFix, onClose, located, resolve: (r) => resolveLocate(r), emit: (c) => cb({ coords: { longitude: c[0], latitude: c[1], accuracy: 8 } }, null) };
};

describe('useJourneyTracking (#183)', () => {
  let t;
  beforeEach(() => { t = setup(); });

  // The reported bug: no GPS fix owns the map (Map Ping or null userLocation), so nothing watched the GPS on a trip.
  it('starts a watch from the journey fix when userLocation is null or a ping, and feeds the channel', async () => {
    t.rerender({ journeyOpen: true, liveEligible: false, onTrip: false });
    expect(t.active.size).toBe(0); // never before a fix succeeded
    let p;
    act(() => { p = t.result.current(); });
    t.resolve(t.located);
    await act(async () => { await p; });
    await settle();
    expect(t.active.size).toBe(1);
    expect(t.channel.get()).toMatchObject({ coordinates: ORIGIN });
    expect(t.channel.get().updatedAt).toEqual(expect.any(Number));
    await new Promise((r) => setTimeout(r, 2100));
    act(() => t.emit(north(30)));
    expect(t.channel.get().coordinates).toEqual(north(30));
  });

  it('a failed fix starts nothing', async () => {
    t.rerender({ journeyOpen: true, liveEligible: false, onTrip: false });
    let p;
    act(() => { p = t.result.current(); });
    t.resolve({ status: 'denied', coordinates: null });
    await act(async () => { await p; });
    await settle();
    expect(t.provider.watchPosition).not.toHaveBeenCalled();
  });

  it('a first fix outside the map region still starts the watch, so a restored trip carries on (#429)', async () => {
    t.rerender({ journeyOpen: true, liveEligible: false, onTrip: true });
    let p;
    act(() => { p = t.result.current(); });
    t.resolve({ status: 'outsideRegion', coordinates: null });
    await act(async () => { await p; });
    await settle();
    expect(t.active.size).toBe(1);
  });

  it('closing the journey stops the watch and clears the channel', async () => {
    t.rerender({ journeyOpen: true, liveEligible: false, onTrip: false });
    let p;
    act(() => { p = t.result.current(); });
    t.resolve(t.located);
    await act(async () => { await p; });
    await settle();
    t.rerender({ journeyOpen: false, liveEligible: false, onTrip: false });
    await settle();
    expect(t.active.size).toBe(0);
    expect(t.channel.get()).toBeNull();
    expect(t.tracker.state).toBe('stopped');
    expect(t.onClose).toHaveBeenCalledWith(expect.objectContaining({ coordinates: ORIGIN })); // before the channel cleared
  });

  it('a late getFix result after close does not start the tracker', async () => {
    t.rerender({ journeyOpen: true, liveEligible: false, onTrip: false });
    let p;
    act(() => { p = t.result.current(); });
    t.rerender({ journeyOpen: false, liveEligible: false, onTrip: false });
    t.resolve(t.located);
    await act(async () => { await p; });
    await settle();
    expect(t.provider.watchPosition).not.toHaveBeenCalled();
    expect(t.channel.get()).toBeNull();
  });

  it('with a live GPS origin, opening the journey keeps the watch; a rested tracker restarts from the channel fix', async () => {
    t.tracker.start({ coordinates: ORIGIN, accuracy: 8 });
    t.rerender({ journeyOpen: false, liveEligible: true, onTrip: false });
    await settle();
    expect(t.active.size).toBe(1);
    t.rerender({ journeyOpen: true, liveEligible: true, onTrip: false });
    await settle();
    expect(t.active.size).toBe(1);
    t.rerender({ journeyOpen: false, liveEligible: true, onTrip: false });
    await settle();
    expect(t.active.size).toBe(1); // liveEligible still owns it
    t.tracker.stop(); // as after an error or rest
    await settle();
    t.userLocationRef.current = { status: 'located', coordinates: north(10), accuracy: 5 };
    t.rerender({ journeyOpen: true, liveEligible: true, onTrip: false });
    await settle();
    expect(t.active.size).toBe(1);
    expect(t.tracker.state).toBe('tracking');
  });

  it('userLocation becoming a ping mid-journey does not stop tracking', async () => {
    t.tracker.start({ coordinates: ORIGIN, accuracy: 8 });
    t.rerender({ journeyOpen: true, liveEligible: true, onTrip: false });
    await settle();
    t.rerender({ journeyOpen: true, liveEligible: false, onTrip: false });
    await settle();
    expect(t.active.size).toBe(1);
    expect(t.tracker.state).toBe('tracking');
  });

  it('onTrip switches the watch to the navigating options and back', async () => {
    t.tracker.start({ coordinates: ORIGIN, accuracy: 8 });
    t.rerender({ journeyOpen: true, liveEligible: true, onTrip: true });
    await settle();
    expect(t.opts.at(-1)).toEqual(NAV_WATCH_OPTIONS);
    t.rerender({ journeyOpen: true, liveEligible: true, onTrip: false });
    await settle();
    expect(t.opts.at(-1).minimumUpdateInterval).toBe(3000);
    expect(t.active.size).toBe(1);
  });
});
