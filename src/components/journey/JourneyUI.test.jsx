// @vitest-environment jsdom
import React from 'react';
import { render, screen, fireEvent, cleanup, within, act } from '@testing-library/react';
import { describe, it, expect, afterEach, vi } from 'vitest';
import StationPanel from '../StationPanel';
import JourneyUI from './JourneyWithPill';
import { SAMPLE_JOURNEY_PLAN } from '../../services/journeyPlanner/sampleJourneyPlan';
import { DepartureLine, Countdown } from './journeyParts';
import * as planHook from './useJourneyPlan';
import { JOURNEY_BACK, END_TRIP_BACK } from '../../utils/androidBack';

vi.mock('../../services/journeyPlanner', () => ({ planJourney: vi.fn(async () => SAMPLE_JOURNEY_PLAN) }));
vi.mock('../../services/journeyPlanner/liveArrivals', () => ({ fetchLegArrivals: vi.fn(async () => []) }));

afterEach(() => { cleanup(); vi.restoreAllMocks(); });

const station = { geometry: { coordinates: [-0.37, 39.47] }, properties: { name: 'Colón', stop_id: '70', lines: ['3', '5'] } };
const fix = { status: 'located', coordinates: [-0.34, 39.46] };
const place = (name) => ({ kind: 'station', name, coordinates: [-0.37, 39.47] });
const origin = { kind: 'user', name: 'Me', coordinates: [-0.34, 39.46] };

describe('Get me here on the Station sheet', () => {
  it('shows the button on a station', () => {
    render(<StationPanel station={station} theme="dark" onClose={() => {}} userLocation={fix} />);
    expect(screen.getByTestId('get-me-here')).toBeTruthy();
  });

  it('keeps the sheet size when Navigate is tapped', () => {
    render(<StationPanel station={station} theme="dark" onClose={() => {}} userLocation={fix} />);
    expect(screen.getByTestId('station-header-icon').getAttribute('title')).toBe('Expand full view');
    fireEvent.click(screen.getByTestId('get-me-here'));
    expect(screen.getByTestId('station-header-icon').getAttribute('title')).toBe('Expand full view');
  });

  it('hides the button on "Where you\'re at"', () => {
    const here = { ...station, properties: { ...station.properties, name: "Where you're at" } };
    render(<StationPanel station={here} theme="dark" onClose={() => {}} userLocation={fix} />);
    expect(screen.queryByTestId('get-me-here')).toBeNull();
  });

  it('opens the list, then detail, and back returns step by step to the sheet', async () => {
    render(<StationPanel station={station} theme="dark" onClose={() => {}} userLocation={fix} />);
    fireEvent.click(screen.getByTestId('get-me-here'));
    expect((await screen.findAllByTestId('journey-row')).length).toBe(SAMPLE_JOURNEY_PLAN.journeys.length);
    fireEvent.click(screen.getAllByTestId('journey-row')[0]);
    expect(screen.getAllByTestId('journey-step').length).toBe(SAMPLE_JOURNEY_PLAN.journeys[0].legs.length);
    fireEvent.click(screen.getByLabelText('All journeys'));
    expect(screen.getAllByTestId('journey-row').length).toBeGreaterThan(0);
    fireEvent.click(screen.getByLabelText('Back'));
    expect(screen.queryByTestId('journey-ui')).toBeNull();
    expect(screen.getByTestId('get-me-here')).toBeTruthy();
  });

  it('takes a one-shot fix on a pin sheet, keeps the pin, and plans from it', async () => {
    const pin = { ...station, properties: { ...station.properties, name: 'Map Ping' } };
    const pinLoc = { status: 'located', isMapClick: true, coordinates: [-0.37, 39.47] };
    const getFix = vi.fn().mockResolvedValue({ status: 'located', coordinates: [-0.34, 39.46] });
    const spy = vi.spyOn(planHook, 'useJourneyPlan');
    render(<StationPanel station={pin} theme="dark" onClose={() => {}} userLocation={pinLoc} getFix={getFix} />);
    fireEvent.click(screen.getByTestId('get-me-here'));
    expect(getFix).toHaveBeenCalledTimes(1);
    expect((await screen.findAllByTestId('journey-row')).length).toBeGreaterThan(0);
    expect(spy.mock.calls.at(-1)[0].coordinates).toEqual([-0.34, 39.46]);
    expect(spy.mock.calls.at(-1)[1].kind).toBe('pin');
  });

  it('shows a message when location is denied', async () => {
    const getFix = vi.fn().mockResolvedValue({ status: 'denied' });
    render(<StationPanel station={station} theme="dark" onClose={() => {}} userLocation={null} getFix={getFix} />);
    fireEvent.click(screen.getByTestId('get-me-here'));
    expect(await screen.findByText(/Location is off for this app/)).toBeTruthy();
    expect(screen.getByText('Try again')).toBeTruthy();
    expect(screen.queryByText('Open settings')).toBeNull(); // the web has no Settings page to open
  });

  it('offers a retry on timeout', async () => {
    const getFix = vi.fn().mockResolvedValueOnce({ status: 'timeout' }).mockResolvedValueOnce({ status: 'located', coordinates: [-0.34, 39.46] });
    render(<StationPanel station={station} theme="dark" onClose={() => {}} userLocation={null} getFix={getFix} />);
    fireEvent.click(screen.getByTestId('get-me-here'));
    fireEvent.click(await screen.findByText('Try again'));
    expect((await screen.findAllByTestId('journey-row')).length).toBeGreaterThan(0);
    expect(getFix).toHaveBeenCalledTimes(2);
  });
});

describe('JourneyUI states', () => {
  const withPlan = (patch, extra = {}) => vi.spyOn(planHook, 'useJourneyPlan').mockReturnValue({ plan: { ...SAMPLE_JOURNEY_PLAN, ...patch }, loading: false, error: null, ...extra });

  it('shows "No journey found" instead of "No service now" for noJourney', () => {
    withPlan({ status: 'noJourney', journeys: [] });
    render(<JourneyUI origin={origin} destination={place('Colón')} onBack={() => {}} />);
    expect(screen.getByText('No journey found')).toBeTruthy();
    expect(screen.queryByText('No service now')).toBeNull();
    expect(screen.queryAllByTestId('journey-row')).toHaveLength(0);
  });

  it('shows the reason in the same status line', () => {
    withPlan({ status: 'noJourney', journeys: [], reason: { kind: 'noStopNear', name: 'Genovés', metres: 6340 } });
    const { unmount } = render(<JourneyUI origin={origin} destination={place('Colón')} onBack={() => {}} />);
    expect(screen.getByRole('status').textContent).toBe('No stop within 5 km. The nearest is Genovés, 6.3 km away.');
    unmount();
    withPlan({ status: 'noJourney', journeys: [], reason: { kind: 'regionalOnly' } });
    render(<JourneyUI origin={origin} destination={place('Colón')} onBack={() => {}} />);
    expect(screen.getByRole('status').textContent).toBe('Only regional trains stop here.');
  });

  it('shows the planning and error states', () => {
    vi.spyOn(planHook, 'useJourneyPlan').mockReturnValue({ plan: null, loading: true, error: null });
    const { unmount } = render(<JourneyUI origin={origin} destination={place('Colón')} onBack={() => {}} />);
    expect(screen.getByText(/Planning your journey/)).toBeTruthy();
    unmount();
    vi.spyOn(planHook, 'useJourneyPlan').mockReturnValue({ plan: null, loading: false, error: new Error('x') });
    render(<JourneyUI origin={origin} destination={place('Colón')} onBack={() => {}} />);
    expect(screen.getByText('Could not plan this journey.')).toBeTruthy();
  });

  it('runs the train while looking for the location and while planning, each with its text, not on a failure, and drops it when the plan lands', () => {
    const spy = vi.spyOn(planHook, 'useJourneyPlan').mockReturnValue({ plan: null, loading: true, error: null });
    const { container, unmount } = render(<JourneyUI origin={origin} destination={place('Colón')} onBack={() => {}} />);
    expect(container.querySelector('.planning-train')).toBeTruthy();
    expect(screen.getByRole('status').textContent).toMatch(/Planning your journey/);
    unmount();
    const none = render(<JourneyUI origin={null} destination={place('Colón')} onBack={() => {}} />);
    expect(none.container.querySelector('.planning-train')).toBeTruthy();
    expect(screen.getByRole('status').textContent).toMatch(/Looking for your location/);
    none.unmount();
    const failed = render(<JourneyUI origin={null} failure="timeout" destination={place('Colón')} onBack={() => {}} />);
    expect(failed.container.querySelector('.planning-train')).toBeNull();
    failed.unmount();
    spy.mockReturnValue({ plan: SAMPLE_JOURNEY_PLAN, loading: false, error: null });
    const done = render(<JourneyUI origin={origin} destination={place('Colón')} onBack={() => {}} />);
    expect(done.container.querySelector('.planning-train')).toBeNull();
  });

  it('shows the failure with Try again, and Open settings when given', () => {
    const retry = vi.fn();
    const settings = vi.fn();
    render(<JourneyUI origin={null} failure="denied" onRetry={retry} onOpenSettings={settings} destination={place('Colón')} onBack={() => {}} />);
    expect(screen.getByText(/off for this app/)).toBeTruthy();
    fireEvent.click(screen.getByText('Try again'));
    fireEvent.click(screen.getByText('Open settings'));
    expect(retry).toHaveBeenCalledTimes(1);
    expect(settings).toHaveBeenCalledTimes(1);
  });

  it('derives "Leave within" from the plan base, right after midnight', () => {
    // 00:30 on the previous Service Day: plan base 1470, first ride leaves at 1476, plan resolved 2 min ago.
    const ride = { ...SAMPLE_JOURNEY_PLAN.journeys[0].legs.find((l) => l.type === 'ride') };
    const j = { ...SAMPLE_JOURNEY_PLAN.journeys[0], leaveMin: 1476, legs: [{ ...ride, departMin: 1476, departures: [{ atMin: 1476, live: false }] }] };
    withPlan({ plannedAtMin: 1470, journeys: [j] }, { plannedAtWallMs: Date.now() - 2 * 60000 });
    render(<JourneyUI origin={origin} destination={place('Colón')} onBack={() => {}} />);
    expect(screen.getByText('4 min')).toBeTruthy();
  });

  it('derives "Leave by" on the next-day path (negative plan base)', () => {
    const ride = { ...SAMPLE_JOURNEY_PLAN.journeys[0].legs.find((l) => l.type === 'ride') };
    const j = { ...SAMPLE_JOURNEY_PLAN.journeys[0], leaveMin: 330, legs: [{ ...ride, departMin: 330, departures: [{ atMin: 330, live: false }] }] };
    withPlan({ status: 'noServiceNow', plannedAtMin: -360, journeys: [j] }, { plannedAtWallMs: Date.now() });
    render(<JourneyUI origin={origin} destination={place('Colón')} onBack={() => {}} />);
    expect(screen.getByText(/Leave by/)).toBeTruthy();
    expect(screen.getByText('05:30')).toBeTruthy();
  });

  it('a Station sheet destination id resolves to a station in the router network', async () => {
    const gtfs = (await import('../../data/gtfs_expanded.json')).default;
    const f = gtfs.features.find((x) => x.geometry.type === 'Point' && x.properties.stop_id === '70');
    const spy = vi.spyOn(planHook, 'useJourneyPlan');
    render(<StationPanel station={{ geometry: f.geometry, properties: f.properties }} theme="dark" onClose={() => {}} userLocation={fix} />);
    fireEvent.click(screen.getByTestId('get-me-here'));
    const dest = spy.mock.calls.at(-1)[1];
    expect(dest.kind).toBe('station');
    const { getNetwork } = await vi.importActual('../../services/journeyPlanner/index');
    const net = await getNetwork();
    const stop = net.stops.find((s) => s.mode === 'metro' && s.id === dest.id);
    expect(stop?.name).toBe(f.properties.name);
  });


  it('shows "No service now" above the journeys', () => {
    withPlan({ status: 'noServiceNow' });
    render(<JourneyUI origin={origin} destination={place('Colón')} onBack={() => {}} />);
    expect(screen.getByText('No service now')).toBeTruthy();
    expect(screen.getAllByTestId('journey-row').length).toBeGreaterThan(0);
  });

  it('renders a single walking journey when walk only', () => {
    const walk = { id: 'w', leaveMin: 1080, arriveMin: 1090, totalMin: 10, transfers: 0, walkMetres: 700, legs: [{ type: 'walk', from: origin, to: place('Colón'), metres: 700, minutes: 10, platformMin: 0 }] };
    withPlan({ status: 'walkOnly', journeys: [walk] });
    render(<JourneyUI origin={origin} destination={place('Colón')} onBack={() => {}} />);
    expect(screen.getAllByTestId('journey-row')).toHaveLength(1);
    expect(screen.getByText('Leave now')).toBeTruthy();
    expect(screen.getByTestId('journey-exercise').textContent).toBe('Walk all the way · good exercise'); // the walking Journey is labelled as exercise
  });

  it('GO opens On trip with the current step marked; End returns to the detail, where GO reads On trip while active', async () => {
    render(<JourneyUI origin={SAMPLE_JOURNEY_PLAN.origin} destination={place('Colón')} onBack={() => {}} />);
    fireEvent.click((await screen.findAllByTestId('journey-row'))[0]);
    expect(screen.getByTestId('get-me-here').textContent).toContain('Go');
    fireEvent.click(screen.getByTestId('get-me-here'));
    const steps = screen.getAllByTestId('trip-step');
    expect(steps.map((s) => s.dataset.status)).toEqual(['current', 'next', 'next']);
    expect(screen.getByText('Get off here')).toBeTruthy();
    fireEvent.click(screen.getByTestId('journey-end'));
    fireEvent.click(within(screen.getByRole('alertdialog')).getByText('End trip'));
    expect(screen.getByTestId('get-me-here').textContent).toContain('Go');
  });
});

describe('End your trip? confirmation', () => {
  const startTrip = async () => {
    render(<JourneyUI origin={SAMPLE_JOURNEY_PLAN.origin} destination={place('Colón')} onBack={() => {}} />);
    fireEvent.click((await screen.findAllByTestId('journey-row'))[0]);
    fireEvent.click(screen.getByTestId('get-me-here'));
  };
  it('End asks first; Keep going, Escape and the backdrop change nothing; End trip ends it', async () => {
    await startTrip();
    for (const dismiss of [
      () => fireEvent.click(screen.getByText('Keep going')),
      () => fireEvent.keyDown(window, { key: 'Escape' }),
      () => fireEvent.click(screen.getByTestId('end-trip-backdrop')),
    ]) {
      fireEvent.click(screen.getByTestId('journey-end'));
      const dialog = screen.getByRole('alertdialog');
      expect(dialog.getAttribute('aria-modal')).toBe('true');
      expect(document.activeElement).toBe(screen.getByText('Keep going'));
      dismiss();
      expect(screen.queryByRole('alertdialog')).toBeNull();
      expect(screen.getByTestId('journey-on-trip')).toBeTruthy();
    }
    fireEvent.click(screen.getByTestId('journey-end'));
    fireEvent.click(within(screen.getByRole('alertdialog')).getByText('End trip'));
    expect(screen.queryByTestId('journey-on-trip')).toBeNull();
  });
});

describe('Android Back in the planner (#430)', () => {
  // false: the planner used the press, so the app must not close the sheet
  // The App's order: an open End your trip? answers first, then the planner.
  const back = () => { let used; act(() => { used = !window.dispatchEvent(new Event(END_TRIP_BACK, { cancelable: true })) || !window.dispatchEvent(new Event(JOURNEY_BACK, { cancelable: true })); }); return used; };
  it('goes one step at a time: End your trip? dialog, then the trip, then the detail, then the list', async () => {
    const onBack = vi.fn();
    render(<JourneyUI origin={SAMPLE_JOURNEY_PLAN.origin} destination={place('Colón')} onBack={onBack} />);
    fireEvent.click((await screen.findAllByTestId('journey-row'))[0]);
    fireEvent.click(screen.getByTestId('get-me-here'));
    expect(back()).toBe(true); // On trip: asks first
    expect(screen.getAllByRole('alertdialog')).toHaveLength(1);
    expect(back()).toBe(true); // the dialog closes, no second one opens
    expect(screen.queryByRole('alertdialog')).toBeNull();
    expect(screen.getByTestId('journey-on-trip')).toBeTruthy();
    back();
    fireEvent.click(within(screen.getByRole('alertdialog')).getByText('End trip'));
    expect(screen.queryByTestId('journey-on-trip')).toBeNull();
    expect(screen.getAllByTestId('journey-row').length).toBeGreaterThan(0); // End trip from Back leaves to the list
    expect(back()).toBe(true); // the list goes back to the sheet body
    expect(onBack).toHaveBeenCalledTimes(1);
  });
  it('a Journey detail goes back to the list', async () => {
    render(<JourneyUI origin={SAMPLE_JOURNEY_PLAN.origin} destination={place('Colón')} onBack={() => {}} />);
    fireEvent.click((await screen.findAllByTestId('journey-row'))[0]);
    expect(back()).toBe(true);
    expect(screen.getAllByTestId('journey-row').length).toBeGreaterThan(0);
  });
});

describe('visual refinement (#176)', () => {
  const [metroJ, busJ] = SAMPLE_JOURNEY_PLAN.journeys;
  const withPlan = (journeys) => vi.spyOn(planHook, 'useJourneyPlan').mockReturnValue({ plan: { ...SAMPLE_JOURNEY_PLAN, journeys }, loading: false, error: null });
  const openFirst = () => {
    render(<JourneyUI origin={SAMPLE_JOURNEY_PLAN.origin} destination={place('Colón')} onBack={() => {}} />);
    fireEvent.click(screen.getAllByTestId('journey-row')[0]);
  };

  it('a walk into a station has the metro mark before the name and no platform row', () => {
    withPlan([metroJ]);
    openFirst();
    const walkStep = screen.getAllByTestId('journey-step')[0];
    expect(walkStep.textContent).not.toContain('platform');
    expect(walkStep.textContent).toContain('Walk to m Ayora');
  });

  it('a walk between two rides is a Transfer; first and last walks are not; bus stops get the EMT mark', () => {
    const ride = metroJ.legs[1];
    const walk = { type: 'walk', from: ride.to, to: ride.from, metres: 100, minutes: 2, platformMin: 0 };
    withPlan([{ ...metroJ, legs: [metroJ.legs[0], ride, walk, ride, { ...walk, to: place('Colón') }] }]);
    openFirst();
    const check = (steps) => {
      const walks = steps.filter((s) => s.querySelector('[data-testid="walk-tile"]'));
      expect(walks.map((s) => Boolean(s.querySelector('[data-testid="transfer-sign"]')))).toEqual([false, true, false]);
      expect(walks[1].textContent).toContain('Transfer Walk to m Ayora');
      expect(walks[2].textContent).not.toContain('Transfer');
      walks.forEach((s) => expect(s.textContent).not.toContain('Leave station'));
    };
    check(screen.getAllByTestId('journey-step'));
    fireEvent.click(screen.getByTestId('get-me-here'));
    check(screen.getAllByTestId('trip-step'));
    cleanup();
    withPlan([busJ]);
    openFirst();
    expect(screen.getAllByTestId('journey-step')[0].textContent).toContain('Walk to EMT Sants Just');
  });

  it('renders every departure as the same row; the planned one is the selected row, the clock shows on each', () => {
    withPlan([metroJ]);
    openFirst();
    const rows = screen.getAllByTestId('ride-departure');
    expect(rows.length).toBeLessThanOrEqual(4);
    expect(rows.filter((r) => r.getAttribute('aria-pressed') === 'true')).toHaveLength(1);
    rows.forEach((r) => expect(r.textContent).toMatch(/\d{1,2}:\d{2}/));
    expect(screen.queryByText(/Scheduled/)).toBeNull();
  });

  it('a Cancelled Train stays in the list, struck through with "Cancelled", and cannot be chosen (#288)', () => {
    const ride = metroJ.legs[1];
    const off = ride.departures.map((d, i) => (i === 2 ? { ...d, cancelled: true } : d));
    withPlan([{ ...metroJ, legs: [metroJ.legs[0], { ...ride, departures: off }] }]);
    openFirst();
    const row = screen.getAllByTestId('ride-departure').find((r) => r.textContent.includes('Cancelled'));
    expect(row.tagName).not.toBe('BUTTON'); // a plain row: no click, no focus, no Enter
    expect(row.getAttribute('aria-pressed')).toBeNull();
    expect(row.querySelector('span[style*="line-through"]')).not.toBeNull();
    expect(row.textContent).not.toMatch(/\d{1,2}:\d{2}/);
  });

  it('choosing a later departure on the first ride leg re-times Leave within and Arrive', () => {
    withPlan([metroJ]);
    openFirst();
    const before = screen.getAllByTestId('journey-step')[0].parentElement.parentElement.textContent;
    const later = screen.getAllByTestId('ride-departure').find((r) => r.tagName === 'BUTTON' && r.getAttribute('aria-pressed') === 'false');
    fireEvent.click(later);
    expect(later.getAttribute('aria-pressed')).toBe('true');
    expect(screen.getAllByTestId('journey-step')[0].parentElement.parentElement.textContent).not.toBe(before);
  });

  it('later ride legs have no departure buttons', () => {
    withPlan([busJ]);
    openFirst();
    const steps = screen.getAllByTestId('journey-step');
    steps.slice(2).forEach((st) => expect(st.querySelector('button')).toBeNull());
    expect(steps[1].querySelectorAll('button').length).toBeGreaterThan(0);
  });

  it('On trip: stops are one plain list, the final stop says Get off here, no stop row has a border', () => {
    withPlan([metroJ]);
    openFirst();
    fireEvent.click(screen.getByTestId('get-me-here'));
    expect(screen.getByText('Get off here')).toBeTruthy();
    const rows = screen.getAllByTestId('stop-row');
    expect(rows).toHaveLength(5);
    expect(rows[0].querySelector('[data-testid="entry-sign"]')).toBeTruthy();
    expect(rows[4].querySelector('[data-testid="exit-sign"]')).toBeTruthy();
    expect(rows[0].firstChild.querySelector('[data-testid="entry-sign"]')).toBeTruthy(); // left of the dot
    expect(rows[4].firstChild.querySelector('[data-testid="exit-sign"]')).toBeTruthy();
    expect(rows[4].textContent).not.toContain('Get off here'); // its own line under the route
    rows.forEach((r) => expect(r.style.border).toBe(''));
  });
});

describe('header mode marks', () => {
  it('Metro and EMT headers keep their class and test id', async () => {
    const { MetroMark, EmtMark } = await import('../ModeMarks');
    render(<><MetroMark className="station-header-icon" data-testid="m" size={34} /><EmtMark className="bus-stop-header-emblem" data-testid="e" size={20} /></>);
    expect(screen.getByTestId('m').className).toBe('station-header-icon');
    expect(screen.getByTestId('e').className).toBe('bus-stop-header-emblem');
    render(<StationPanel station={station} theme="dark" onClose={() => {}} userLocation={fix} />);
    expect(document.querySelector('.station-header-icon[data-testid="station-header-icon"]')).toBeTruthy();
  });

  it('stacks 3+ lines into a compact grid and keeps 1-2 lines in a flat row', async () => {
    const { Badges } = await import('./journeyParts');
    const { rerender } = render(<Badges leg={{ mode: 'bus', lines: ['32', '81'] }} />);
    expect(screen.getByTestId('leg-badges').getAttribute('data-stacked')).toBeNull();
    rerender(<Badges leg={{ mode: 'bus', lines: ['6', '11', '16', '26'] }} />);
    expect(screen.getByTestId('leg-badges').getAttribute('data-stacked')).toBe('true');
    expect(screen.getByTestId('leg-badges').style.gridTemplateColumns).toBe('repeat(2, 1fr)');
    rerender(<Badges leg={{ mode: 'bus', lines: ['6', '11', '16', '26', '31', '32'] }} />);
    expect(screen.getByTestId('leg-badges').style.gridTemplateColumns).toBe('repeat(3, 1fr)');
  });
});

describe('walk minutes and the Board card', () => {
  const [metroJ] = SAMPLE_JOURNEY_PLAN.journeys;
  const withPlan = (journeys) => vi.spyOn(planHook, 'useJourneyPlan').mockReturnValue({ plan: { ...SAMPLE_JOURNEY_PLAN, journeys }, loading: false, error: null });
  const open = () => {
    render(<JourneyUI origin={SAMPLE_JOURNEY_PLAN.origin} destination={place('Colón')} onBack={() => {}} />);
    fireEvent.click(screen.getAllByTestId('journey-row')[0]);
  };
  const rideOnly = { ...metroJ, legs: [metroJ.legs[1]] };

  it('walk rows read "m · min walk" with whole minutes, in the detail and On trip', () => {
    withPlan([metroJ]);
    open();
    const walk = screen.getAllByTestId('journey-step')[0];
    expect(walk.textContent).toMatch(/\d+ m · \d+ min walk/);
    expect(walk.textContent).not.toMatch(/\d\.\d/);
    fireEvent.click(screen.getByTestId('get-me-here'));
    const card = screen.getAllByTestId('trip-step')[0];
    expect(card.textContent).toMatch(/\d+ m · \d+ min walk/);
    expect(card.textContent).not.toMatch(/\d\.\d/);
  });

  it('Board card: one badge for the planned line, its headsign, the stop only on a first ride, and the next departure', () => {
    withPlan([rideOnly]);
    open();
    fireEvent.click(screen.getByTestId('get-me-here'));
    const card = screen.getAllByTestId('trip-step')[0];
    expect(within(card).getByTestId('entry-sign')).toBeTruthy();
    expect(within(card).queryByTestId('leg-badges')).toBeNull();
    expect(card.textContent).not.toContain('towards');
    expect(within(card).getByTestId('board-stop').textContent).toContain('Ayora');
    const next = within(card).getByTestId('next-departure');
    expect(next.textContent).toMatch(/^\d+min$/); // its own block, no clock time and no badge
  });

  it.each([[true, 0], [false, 1]])('transport with live %s: the yellow mark replaces the live icon on the row total and the departures only; "Leave within" and the headers have none', (live, marks) => {
    const leg = { ...metroJ.legs[1], departures: metroJ.legs[1].departures.map((d) => ({ ...d, live })) };
    withPlan([{ ...metroJ, legs: [metroJ.legs[0], leg, ...metroJ.legs.slice(2)] }]);
    render(<JourneyUI origin={SAMPLE_JOURNEY_PLAN.origin} destination={place('Colón')} onBack={() => {}} />);
    const check = (el, live, warn = live) => {
      expect(within(el).queryAllByTestId('not-live')).toHaveLength(warn * marks);
      expect(el.querySelectorAll('[data-testid="live"]')).toHaveLength(live * (1 - marks));
    };
    const row = screen.getAllByTestId('journey-row')[0];
    check(row, 2, 1); // the total, and "Leave within" only when live
    fireEvent.click(row);
    const departures = screen.getAllByTestId('ride-departure');
    departures.forEach((d) => check(d, 1));
    check(screen.getByTestId('journey-ui'), departures.length + 2, departures.length); // nothing in the summary cards
    check(screen.getAllByTestId('journey-step')[0], 0); // the walk
    fireEvent.click(screen.getByTestId('get-me-here'));
    check(screen.getByTestId('journey-trip-header'), 1, 0);
    check(screen.getByTestId('next-departure'), 1);
  });

  it('a walking Journey shows no mark', () => {
    withPlan([{ ...metroJ, legs: [metroJ.legs[0]] }]);
    render(<JourneyUI origin={SAMPLE_JOURNEY_PLAN.origin} destination={place('Colón')} onBack={() => {}} />);
    expect(screen.queryByTestId('not-live')).toBeNull();
    expect(document.querySelector('[data-testid="live"]')).toBeNull();
  });

  it('the second countdown skips a departure of another line', () => {
    const [a] = rideOnly.legs[0].departures;
    const leg = { ...rideOnly.legs[0], departMin: a.atMin, departures: [a, { ...a, line: 'X', atMin: a.atMin + 5 }] };
    withPlan([{ ...rideOnly, legs: [leg, ...rideOnly.legs.slice(1)] }]);
    open();
    fireEvent.click(screen.getByTestId('get-me-here'));
    expect(screen.queryByTestId('next-departure')).toBeNull();
  });

  it('no next-departure row without a later departure, and no stop row after a walk', () => {
    const ride = { ...metroJ.legs[1], departures: [metroJ.legs[1].departures[3]], departMin: metroJ.legs[1].departures[3].atMin };
    withPlan([{ ...metroJ, legs: [metroJ.legs[0], ride] }]);
    open();
    fireEvent.click(screen.getByTestId('get-me-here'));
    expect(screen.queryByTestId('next-departure')).toBeNull();
    expect(screen.queryByTestId('board-stop')).toBeNull();
  });

  it('the detail ride card shows the headsign without the line numbers', () => {
    withPlan([rideOnly]);
    open();
    const ride = screen.getAllByTestId('journey-step')[0];
    expect(ride.textContent).toContain('Aeroport');
    expect(ride.textContent).not.toContain('5, 7');
  });
});

describe('departure identity and titles', () => {
  const [metroJ] = SAMPLE_JOURNEY_PLAN.journeys;
  const A = { atMin: 1100, live: false, line: '5', headsign: 'Aeroport' };
  const B = { atMin: 1100, live: false, line: '7', headsign: 'Torrent' };
  const C = { atMin: 1110, live: false, line: '5', headsign: 'Aeroport' };
  const D = { atMin: 1120, live: false, line: '7', headsign: 'Llíria' };
  const journey = (departures) => ({ ...metroJ, legs: [metroJ.legs[0], { ...metroJ.legs[1], departMin: 1100, departLine: '5', departHeadsign: 'Aeroport', headsign: 'Aeroport', departures }] });
  const open = (departures) => {
    vi.spyOn(planHook, 'useJourneyPlan').mockReturnValue({ plan: { ...SAMPLE_JOURNEY_PLAN, plannedAtMin: 1000, journeys: [journey(departures)] }, loading: false, error: null });
    render(<JourneyUI origin={SAMPLE_JOURNEY_PLAN.origin} destination={{ kind: 'station', name: 'Colón', coordinates: [-0.37, 39.47] }} onBack={() => {}} />);
    fireEvent.click(screen.getAllByTestId('journey-row')[0]);
  };

  it('two lines at the same minute: exactly one selected row, and tapping each selects that one', () => {
    open([A, B, C]);
    const pressed = () => screen.getAllByTestId('ride-departure').map((r) => r.getAttribute('aria-pressed'));
    expect(pressed()).toEqual(['true', 'false', 'false']);
    fireEvent.click(screen.getAllByTestId('ride-departure')[1]);
    expect(pressed()).toEqual(['false', 'true', 'false']);
    fireEvent.click(screen.getAllByTestId('ride-departure')[0]);
    expect(pressed()).toEqual(['true', 'false', 'false']);
  });

  it('a chosen departure that is cancelled keeps its outline and loses the blue tint, which its red word cannot stand on', () => {
    open([{ ...A, cancelled: true }]);
    const { style } = screen.getByTestId('ride-departure');
    expect(style.outline).toContain('var(--accent-ui)');
    expect(style.background).toBe('none');
  });

  it('the ride title lists the distinct destinations, the planned one first, at most 2 then an ellipsis', () => {
    open([A, B, C]);
    expect(screen.getAllByTestId('journey-step')[1].textContent).toContain('Aeroport / Torrent');
    cleanup();
    open([A, B, D]);
    expect(screen.getAllByTestId('journey-step')[1].textContent).toContain('Aeroport / Torrent …');
  });

  it('the ride title wraps instead of cutting a destination (large Font size)', () => {
    open([A, B, C]);
    const { whiteSpace, textOverflow } = screen.getByText('Aeroport / Torrent').style;
    expect([whiteSpace, textOverflow]).not.toContain('nowrap');
    expect(textOverflow).not.toBe('ellipsis');
  });
});

describe('clock time past 60 minutes (#278)', () => {
  const leg = { type: 'ride', lines: ['5'], headsign: 'Aeroport' };
  const row = (atMin, nowMin, extra = {}) => render(<DepartureLine leg={leg} d={{ line: '5', atMin, ...extra }} nowMin={nowMin} theme="dark" state="next" />).container;
  const times = (c) => c.textContent.match(/\d{2}:\d{2}/g) ?? [];

  it('counts 59 and 60 minutes and keeps the clock beside them', () => {
    expect(row(1260 + 59, 1260).textContent).toContain('59min');
    expect(times(row(1260 + 59, 1260))).toEqual(['21:59']);
    expect(row(1260 + 60, 1260).textContent).toContain('60min');
  });

  it('from 61 minutes shows the planned time once, with no unit, whatever the real clock says', () => {
    const c = row(1318, 1257); // planned for 21:00, departs 21:58
    expect(times(c)).toEqual(['21:58']);
    expect(c.textContent).not.toContain('min');
  });

  it('a departure after midnight reads 00:15, and the Live mark stays beside it', () => {
    const c = row(1455, 1380, { live: true });
    expect(times(c)).toEqual(['00:15']);
    expect(c.querySelector('[data-testid="live"]')).toBeTruthy();
  });

  it('the Countdown alone (On trip) shows the clock from atMin and no tick in the narrow view', () => {
    const { container } = render(<Countdown departure={{ atMin: 1318 }} nowMin={1257} compact theme="dark" state="next" />);
    expect(container.textContent).toBe('21:58');
  });
});
