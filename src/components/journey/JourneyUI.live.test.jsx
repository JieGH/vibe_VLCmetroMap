// @vitest-environment jsdom
import React from 'react';
import { render, screen, fireEvent, cleanup, within, waitFor, act } from '@testing-library/react';
import { describe, it, expect, afterEach, vi } from 'vitest';
import JourneyUI from './JourneyWithPill';
import * as planHook from './useJourneyPlan';
import { createLiveFixChannel } from '../../services/liveTracking';
import { useLiveJourney } from './useLiveJourney';
import { renderHook } from '@testing-library/react';

vi.mock('../../services/emtArrivalService', () => ({ fetchStopArrivals: vi.fn(async () => []) }));
vi.mock('../../services/arrivalStore', async (importOriginal) => {
  const real = await importOriginal();
  return { ...real, default: Object.assign(Object.create(real.default), { getStationArrivals: vi.fn(async () => []) }) };
});
const { default: arrivalStore } = await import('../../services/arrivalStore');
const { fetchStopArrivals } = await import('../../services/emtArrivalService');

afterEach(() => { cleanup(); vi.restoreAllMocks(); vi.clearAllMocks(); vi.useRealTimers(); });

const AT = 18 * 60;
const ORIGIN = { kind: 'user', name: 'Me', coordinates: [-0.3437, 39.4676] };
const DEST = { kind: 'station', id: '70', name: 'Colón', coordinates: [-0.37, 39.47] };
const place = (mode, id, name, k = 0) => ({ kind: mode === 'metro' ? 'station' : 'busStop', id, name, coordinates: [-0.343 - k * 0.001, 39.4664] });
const ride = (mode, id, name, depart, k) => ({
  type: 'ride', mode, lines: [mode === 'metro' ? '5' : '32'], headsign: 'X', from: place(mode, id, name, k), to: place(mode, `${id}z`, `${name} z`, k + 1),
  stopIds: [id, `${id}z`], stopNames: [name, `${name} z`], departMin: depart, arriveMin: depart + 5,
  departures: [{ atMin: depart, live: false, line: mode === 'metro' ? '5' : '32', headsign: 'X' }],
});
const walk = (to) => ({ type: 'walk', from: ORIGIN, to, metres: 100, plannedMetres: 100, minutes: 1, platformMin: 0 });
const journey = (id, legs) => ({ id, legs, leaveMin: AT, arriveMin: AT + 40, totalMin: 40, transfers: legs.filter((l) => l.type === 'ride').length - 1, walkMetres: 100 });
const first = (mode, id, name, k) => { const r = ride(mode, id, name, AT + 10, k); return [walk(r.from), r]; };
const PLAN = {
  origin: ORIGIN, destination: DEST, serviceDate: '2026-11-28', plannedAtMin: AT, status: 'ok',
  journeys: [
    journey('j1', first('metro', '122', 'Ayora', 0)),
    journey('j2', first('bus', '1503', 'Bus A', 1)),
    journey('j3', [...first('metro', '71', 'Xàtiva', 2), ride('bus', '2001', 'Bus B', AT + 20, 3), ride('bus', '2002', 'Bus C', AT + 30, 4)]),
    journey('j4', first('metro', '70', 'Colón', 5)),
    journey('j5', first('bus', '2003', 'Bus D', 6)),
  ],
};
const calls = () => arrivalStore.getStationArrivals.mock.calls.length + fetchStopArrivals.mock.calls.length;
const mount = (fixChannel, plan = PLAN, extra = {}) => {
  vi.spyOn(planHook, 'useJourneyPlan').mockReturnValue({ plan, plannedAtWallMs: Date.now(), loading: false, error: null, ...extra });
  return render(<JourneyUI origin={ORIGIN} destination={DEST} onBack={() => {}} fixChannel={fixChannel} />);
};

describe('live request budget (#173)', () => {
  it('the list asks for the first boarding stop of the top 3 Journeys only; an opened detail adds its own first boarding and its Transfers (2)', async () => {
    mount(createLiveFixChannel());
    await waitFor(() => expect(calls()).toBe(3));
    expect(arrivalStore.getStationArrivals.mock.calls.map((c) => c[0].name)).toEqual(['Ayora', 'Xàtiva']);
    expect(fetchStopArrivals.mock.calls.map((c) => c[0])).toEqual(['1503']);

    fireEvent.click(screen.getAllByTestId('journey-row')[4]); // j3: two Transfers, ranked last
    await waitFor(() => expect(calls()).toBe(5));
    expect(fetchStopArrivals.mock.calls.map((c) => c[0]).sort()).toEqual(['1503', '2001', '2002']);

    fireEvent.click(screen.getByLabelText('All journeys'));
    fireEvent.click(screen.getAllByTestId('journey-row')[2]); // j4 (ranked 3rd by score): not in the plan's top 3, no Transfers: its own first boarding is asked (F6)
    await act(async () => {});
    expect(calls()).toBe(6);
    expect(arrivalStore.getStationArrivals.mock.calls.map((c) => c[0].name)).toContain('Colón');
  });

  it('refreshes on the 20 s cadence while open and stops when closed', async () => {
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval', 'Date'] });
    const { unmount } = mount(createLiveFixChannel());
    await act(async () => {});
    expect(calls()).toBe(3);
    await act(async () => { vi.advanceTimersByTime(20000); });
    expect(calls()).toBe(6);
    unmount();
    await act(async () => { vi.advanceTimersByTime(60000); });
    expect(calls()).toBe(6);
  });
});

describe('live rows belong to their Service Day (#332)', () => {
  it('a re-plan to the next Service Day with the same stop drops the old day\'s rows and asks for nothing more', async () => {
    const wallMs = Date.now();
    const ayora = first('metro', '122', 'Ayora', 0);
    const nextDay = { ...PLAN, status: 'noServiceNow', serviceDate: '2026-11-29', plannedAtMin: 300, journeys: [journey('j1', [ayora[0], { ...ayora[1], departMin: 321, arriveMin: 326, departures: [{ atMin: 321, live: false, line: '5', headsign: 'X' }, { atMin: 351, live: false, line: '5', headsign: 'X' }] }])] };
    arrivalStore.getStationArrivals.mockResolvedValueOnce([{ line: '5', destination: 'X', targetTimestamp: wallMs + 5 * 60000 }]);
    const { result, rerender } = renderHook(({ plan }) => useLiveJourney({ plan, plannedAtWallMs: wallMs, origin: ORIGIN, fixChannel: null, selectedId: null, tripId: null }), { initialProps: { plan: { ...PLAN, journeys: [PLAN.journeys[0]] } } });
    await waitFor(() => expect(result.current.journeys[0].legs[1].departures.some((d) => d.live)).toBe(true));
    rerender({ plan: nextDay });
    await act(async () => {});
    const { departures } = result.current.journeys[0].legs[1];
    expect(departures.map((d) => d.atMin)).toEqual([321, 351]);
    expect(departures.some((d) => d.live)).toBe(false);
    expect(arrivalStore.getStationArrivals).toHaveBeenCalledTimes(1); // a noServiceNow plan has no live targets
  });
  it('an answer for the old day that lands after the new day\'s answer does not remove the new rows', async () => {
    const wallMs = Date.now();
    const row = (min) => [{ line: '5', destination: 'X', targetTimestamp: wallMs + min * 60000 }];
    let landOld;
    arrivalStore.getStationArrivals.mockReturnValueOnce(new Promise((r) => { landOld = () => r(row(5)); })).mockResolvedValueOnce(row(6));
    const oldDay = { ...PLAN, journeys: [PLAN.journeys[0]] };
    const { result, rerender } = renderHook(({ plan }) => useLiveJourney({ plan, plannedAtWallMs: wallMs, origin: ORIGIN, fixChannel: null, selectedId: null, tripId: null }), { initialProps: { plan: oldDay } });
    const isLive = () => result.current.journeys[0].legs[1].departures.some((d) => d.live);
    rerender({ plan: { ...oldDay, serviceDate: '2026-11-29' } });
    await waitFor(() => expect(isLive()).toBe(true));
    await act(async () => { landOld(); });
    expect(isLive()).toBe(true);
    expect(arrivalStore.getStationArrivals).toHaveBeenCalledTimes(2); // one fetch for the new day
  });
});

describe('every location fix updates the first walk', () => {
  it('a fix closer to the stop shortens the walk and a fix far away lengthens it', async () => {
    const channel = createLiveFixChannel();
    mount(channel);
    fireEvent.click((await screen.findAllByTestId('journey-row'))[0]);
    const walkText = () => screen.getAllByTestId('journey-step')[0].textContent;
    const before = walkText();
    await act(async () => { channel.publish({ coordinates: [-0.3431, 39.4665], accuracy: 5, updatedAt: Date.now() }); }); // ~ at the stop
    const near = walkText();
    expect(near).not.toBe(before);
    await act(async () => { channel.publish({ coordinates: [-0.3437, 39.4776], accuracy: 5, updatedAt: Date.now() }); }); // ~1.1 km north
    expect(walkText()).not.toBe(near);
  });
});

describe('On trip follows the user', () => {
  it('moves from the walk to Board within 40 m of the boarding stop, then to Ride at the departure time', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    const channel = createLiveFixChannel();
    mount(channel);
    fireEvent.click((await screen.findAllByTestId('journey-row'))[0]);
    fireEvent.click(screen.getByTestId('get-me-here'));
    const statuses = () => screen.getAllByTestId('trip-step').map((s) => s.dataset.status);
    expect(statuses()).toEqual(['current', 'next', 'next']);
    await act(async () => { channel.publish({ coordinates: [-0.343, 39.4664], accuracy: 5, updatedAt: Date.now() }); }); // at Ayora
    expect(statuses()).toEqual(['done', 'current', 'next']);
    // The planned departure passes while the user is at the stop; the next fix is far away (on the train).
    // Without the held departure the far position would re-time the plan to the next train, and Board would return.
    vi.setSystemTime(Date.now() + 12 * 60000);
    await act(async () => { channel.publish({ coordinates: [-0.3437, 39.4776], accuracy: 5, updatedAt: Date.now() }); });
    expect(statuses()).toEqual(['done', 'done', 'current']);
    // Passed steps keep their full colour; only the ring marks the current one.
    const ui = screen.getByTestId('journey-on-trip');
    expect([...ui.querySelectorAll('[data-testid="trip-step"] > div, [data-testid="stop-row"], [data-testid="get-off-here"]')].filter((el) => el.style.opacity)).toEqual([]);
    expect([...ui.querySelectorAll('[data-testid="trip-step"] > div')].map((el) => el.style.borderColor)).toEqual(['var(--border-color)', 'var(--border-color)', 'var(--accent-ui)']);
  });
});

const AT_STOP = [-0.343, 39.4664];
const FAR = [-0.3437, 39.4776];
const PLAN_2DEP = { ...PLAN, journeys: [{ ...PLAN.journeys[0], legs: PLAN.journeys[0].legs.map((l) => (l.type === 'ride' ? { ...l, departures: [...l.departures, { ...l.departures[0], atMin: AT + 30 }] } : l)) }] };
const fix = (coordinates) => ({ coordinates, accuracy: 5, updatedAt: Date.now() });

describe('stale plans re-plan once a minute', () => {
  it('re-plans from the current fix when no departure is catchable, at most once per 60 s', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    const replan = vi.fn();
    const channel = createLiveFixChannel();
    mount(channel, PLAN, { replan });
    vi.setSystemTime(Date.now() + 45 * 60000); // past the only listed departures
    await act(async () => { channel.publish(fix(AT_STOP)); });
    expect(replan).toHaveBeenCalledTimes(1);
    expect(replan).toHaveBeenCalledWith(AT_STOP);
    vi.setSystemTime(Date.now() + 20000);
    await act(async () => { channel.publish(fix(FAR)); });
    expect(replan).toHaveBeenCalledTimes(1); // inside 60 s: no loop
    vi.setSystemTime(Date.now() + 41000);
    await act(async () => { channel.publish(fix(AT_STOP)); });
    expect(replan).toHaveBeenCalledTimes(2);
  });

  it('does not re-plan while the plan still has a catchable departure', async () => {
    const replan = vi.fn();
    const channel = createLiveFixChannel();
    mount(channel, PLAN, { replan });
    await act(async () => { channel.publish(fix(AT_STOP)); });
    expect(replan).not.toHaveBeenCalled();
  });
});

describe('a re-plan that lacks the opened Journey (#184)', () => {
  const other = (id, line, stop) => { // the same Line from another stop
    const j = journey(id, first('bus', stop, `Stop ${stop}`, 1));
    return { ...j, legs: j.legs.map((l) => (l.type === 'ride' ? { ...l, lines: [line] } : l)) };
  };
  const old = other('w|bus:32:1503>1503z', '32', '1503');
  const moved = other('w|bus:32:1504>1503z', '32', '1504');
  const alien = other('w|bus:4:1503>1503z', '4', '1503');
  const replanTo = async (next, { go, to = DEST } = {}) => {
    const spy = vi.spyOn(planHook, 'useJourneyPlan');
    const show = (journeys) => spy.mockReturnValue({ plan: { ...PLAN, journeys }, plannedAtWallMs: Date.now(), loading: false, error: null });
    show([old]);
    const ui = (destination) => <JourneyUI origin={ORIGIN} destination={destination} onBack={() => {}} fixChannel={null} />;
    const { rerender } = render(ui(DEST));
    fireEvent.click((await screen.findAllByTestId('journey-row'))[0]);
    if (go) fireEvent.click(screen.getByTestId('get-me-here'));
    show(next);
    rerender(ui(to));
    await act(async () => {});
  };

  it('keeps the detail open on the option with the same Lines', async () => {
    await replanTo([alien, moved]);
    expect(screen.queryAllByTestId('journey-row')).toHaveLength(0);
    expect(screen.getAllByTestId('journey-step')).toHaveLength(2);
    expect(screen.getByTestId('journey-ui').textContent).toContain('Stop 1504');
  });

  it('shows the list when no option has the same Lines', async () => {
    await replanTo([alien]);
    expect(screen.getAllByTestId('journey-row')).toHaveLength(1);
  });

  it('shows the list for another Destination, even with the same Lines', async () => {
    await replanTo([moved], { to: { ...DEST, id: '71', coordinates: [-0.38, 39.47] } });
    expect(screen.getAllByTestId('journey-row')).toHaveLength(1);
  });

  it('a trip that just started goes on', async () => {
    await replanTo([alien, moved], { go: true });
    expect(screen.getByTestId('journey-on-trip')).toBeTruthy();
    expect(screen.queryByTestId('journey-end')).toBeTruthy();
  });
});

describe('the held departure and the pace end with the trip / the opened Journey', () => {
  it('ending a trip releases the held departure: a second trip re-times from the position', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    const channel = createLiveFixChannel();
    mount(channel, PLAN_2DEP);
    fireEvent.click((await screen.findAllByTestId('journey-row'))[0]);
    fireEvent.click(screen.getByTestId('get-me-here'));
    await act(async () => { channel.publish(fix(AT_STOP)); }); // at the stop: AT+10 is held
    fireEvent.click(screen.getByTestId('journey-end'));
    fireEvent.click(within(screen.getByRole('alertdialog')).getByText('End trip'));
    vi.setSystemTime(Date.now() + 12 * 60000);
    await act(async () => { channel.publish(fix(FAR)); });
    fireEvent.click(screen.getByTestId('get-me-here'));
    // Held, the far position would show Ride; released, it is a walk back to the stop.
    expect(screen.getAllByTestId('trip-step')[0].dataset.status).toBe('current');
  });

  it('trip Back asks first: Keep going stays On trip; End trip exits to the list with the yellow Navigate pill', async () => {
    mount(createLiveFixChannel());
    fireEvent.click((await screen.findAllByTestId('journey-row'))[0]);
    fireEvent.click(screen.getByTestId('get-me-here'));
    fireEvent.click(screen.getByTestId('journey-trip-back'));
    fireEvent.click(within(screen.getByRole('alertdialog')).getByText('Keep going'));
    expect(screen.getByTestId('journey-on-trip')).toBeTruthy();
    fireEvent.click(screen.getByTestId('journey-trip-back'));
    fireEvent.click(within(screen.getByRole('alertdialog')).getByText('End trip'));
    expect(screen.queryByTestId('journey-on-trip')).toBeNull();
    expect(screen.getAllByTestId('journey-row').length).toBeGreaterThan(0);
    expect(screen.getByTestId('get-me-here').dataset.mode).toBe('navigate');
  });

  it('Back to the list ends the trip, so GO reads GO again on the same Journey', async () => {
    mount(createLiveFixChannel());
    fireEvent.click((await screen.findAllByTestId('journey-row'))[0]);
    fireEvent.click(screen.getByTestId('get-me-here'));
    fireEvent.click(screen.getByTestId('journey-end'));
    fireEvent.click(within(screen.getByRole('alertdialog')).getByText('End trip'));
    fireEvent.click(screen.getByLabelText('All journeys'));
    fireEvent.click(screen.getAllByTestId('journey-row')[0]);
    expect(screen.getByTestId('get-me-here').textContent).toContain('Go');
  });

  it('resets the measured pace when the opened Journey changes, even with no last fix to take', () => {
    let listener = () => {};
    const channel = { get: () => null, subscribe: (fn) => { listener = fn; return () => {}; } };
    const { result, rerender } = renderHook(({ selectedId }) => useLiveJourney({ plan: null, plannedAtWallMs: null, origin: null, fixChannel: channel, selectedId, tripId: null }), { initialProps: { selectedId: 'a' } });
    act(() => { for (let s = 0; s <= 40; s += 4) listener({ coordinates: [-0.3437, 39.4676 + (1.6 * s) / 111195], updatedAt: 5_000_000 + s * 1000 }); });
    expect(result.current.paceMps).toBeCloseTo(1.6, 1);
    rerender({ selectedId: 'b' });
    expect(result.current.paceMps).toBe(1.25);
  });
});

describe('standing still (heartbeats)', () => {
  const far = journey('far', first('metro', '70', 'Colón', 5).map((l) => ({ ...l, plannedMetres: undefined }))); // no planned detour: the remaining walk is the real ~450 m
  const farPlan = { ...PLAN, journeys: [far] };
  const setup = () => {
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval', 'Date'] });
    const channel = createLiveFixChannel();
    const hook = renderHook(() => useLiveJourney({ plan: farPlan, plannedAtWallMs: Date.now(), origin: ORIGIN, fixChannel: channel, selectedId: 'far', tripId: null }));
    return { channel, hook };
  };
  const walkOf = (hook) => hook.result.current.journeys[0].legs[0];

  it('3 minutes still with heartbeats keep the walk minutes; without them the age eats the walk', () => {
    const { channel, hook } = setup();
    const coords = [-0.3437, 39.4676];
    act(() => channel.publish({ coordinates: coords, accuracy: 8, updatedAt: Date.now() }));
    const start = walkOf(hook).exactMin;
    for (let s = 0; s < 180; s += 10) {
      act(() => { vi.advanceTimersByTime(10000); channel.publish({ coordinates: coords, accuracy: 8, updatedAt: Date.now() }); });
    }
    expect(walkOf(hook).exactMin).toBeCloseTo(start, 6);
    act(() => { vi.advanceTimersByTime(180000); }); // the fix goes silent: a real outage still ages
    expect(walkOf(hook).exactMin).toBeLessThan(start - 2.9);
  });

  it('heartbeats do not break the steady run that gives the pace', () => {
    const { channel, hook } = setup();
    let last;
    act(() => {
      for (let s = 0; s <= 40; s += 4) { last = [-0.3437, 39.4676 + (1.6 * s) / 111195]; channel.publish({ coordinates: last, updatedAt: Date.now() + s * 1000 }); }
    });
    expect(hook.result.current.paceMps).toBeCloseTo(1.6, 1);
    act(() => { for (let s = 1; s <= 6; s += 1) channel.publish({ coordinates: last, accuracy: 8, updatedAt: Date.now() + 40000 + s * 10000 }); });
    expect(hook.result.current.paceMps).toBeCloseTo(1.6, 1);
  });
});

describe('GPS dot on the On trip stop list', () => {
  const start = async (channel) => {
    mount(channel);
    fireEvent.click((await screen.findAllByTestId('journey-row'))[0]);
    fireEvent.click(screen.getByTestId('get-me-here'));
  };
  it('is absent on a walk step and there is no Navigation arrow', async () => {
    const channel = createLiveFixChannel();
    await start(channel);
    expect(screen.queryByTestId('trip-gps-dot')).toBeNull();
    expect(document.querySelector('svg.lucide-navigation')).toBeNull();
  });
  it('sits steady on the first stop of the next ride at the boarding stop, breathes with a weak fix', async () => {
    const channel = createLiveFixChannel();
    await start(channel);
    await act(async () => { channel.publish({ coordinates: AT_STOP, accuracy: 5, updatedAt: Date.now() }); });
    const dot = screen.getByTestId('trip-gps-dot');
    expect(dot.dataset.weak).toBe('false');
    expect(dot.getAttribute('aria-hidden')).toBe('true');
    expect(screen.getAllByTestId('stop-list')).toHaveLength(1);
    await act(async () => { channel.publish({ coordinates: AT_STOP, accuracy: 120, updatedAt: Date.now() }); });
    expect(screen.getByTestId('trip-gps-dot').dataset.weak).toBe('true');
  });
});
