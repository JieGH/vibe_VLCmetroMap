// @vitest-environment jsdom
// Operator Notices on a Journey (#500, ADR-0033 decision 17). The plan is asked for at 18:00; leg 5/7 leaves 18:11, leg 32 18:07.
import { render, renderHook, screen, act, fireEvent, cleanup, within } from '@testing-library/react';
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { I18nProvider, LANGUAGE_STORAGE_KEY } from '../../i18n';
import { resetServiceStatusSwitch } from '../../utils/serviceStatusSwitch';
import { POLL_MS } from '../../services/useServiceStatus';
import { SAMPLE_JOURNEY_PLAN } from '../../services/journeyPlanner/sampleJourneyPlan';
import JourneyUI from './JourneyWithPill';
import OnTrip from './OnTrip';
import { useLegNotices } from './useLegNotices';
import { planJourney } from '../../services/journeyPlanner';
import { allNight } from '../../utils/__fixtures__/metroNotices.json';

vi.mock('@capacitor/core', () => ({ Capacitor: { isNativePlatform: () => false, getPlatform: () => 'web' } }));
vi.mock('../../services/journeyPlanner', () => ({ planJourney: vi.fn(async () => SAMPLE_JOURNEY_PLAN) }));
vi.mock('../../services/journeyPlanner/liveArrivals', () => ({ fetchLegArrivals: vi.fn(async () => []) }));

const notice = (id, line, title, more) => ({ id, lines: [line], texts: { en: { title, body: title } }, ...more });
const cut = notice('cut', '5', 'No service on line 5.', { kind: 'disruption' });
const detour = notice('detour', '32', 'Detour on line 32 due to works.', { start: '2026-11-27T00:00:00+01:00' });
let lists;

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date', 'setInterval', 'clearInterval'] });
  localStorage.clear();
  localStorage.setItem(LANGUAGE_STORAGE_KEY, 'en');
  resetServiceStatusSwitch();
  lists = { metrovalencia: [cut], emt: [detour] };
  globalThis.fetch = vi.fn(async () => ({ ok: true, json: async () => ({ networks: Object.fromEntries(Object.entries(lists).map(([k, notices]) => [k, { checkedAt: new Date().toISOString(), notices }])) }) }));
});
afterEach(() => { cleanup(); vi.useRealTimers(); });

// The boards' timetables are lazy imports: wait for them, not for a fixed time that a loaded machine outlasts. Twice: what the first brings may import more.
const settle = async () => { for (let i = 0; i < 2; i += 1) await act(() => vi.dynamicImportSettled()); };
const station = { kind: 'station', name: 'Colón', coordinates: [-0.37, 39.47] };
const show = async (iso = '2026-11-28T17:00:00Z') => {
  vi.setSystemTime(new Date(iso));
  render(<I18nProvider><JourneyUI origin={SAMPLE_JOURNEY_PLAN.origin} destination={station} onBack={() => {}} /></I18nProvider>);
  await settle();
};
const rows = () => screen.getAllByTestId('journey-row');
const marks = (el = document) => [...el.querySelectorAll('.line-mark')].map((m) => `${m.parentElement.textContent.split(' ')[0]} ${m.dataset.kind}`);
const lineButton = (name) => screen.queryByRole('button', { name });

describe('the list and the detail', () => {
  it('marks the badge of an affected line and keeps the order', async () => {
    await show();
    expect(marks(rows()[0])).toEqual(['5 disruption']);
    expect(marks(rows()[1])).toEqual(['32 change']);
    expect(rows()).toHaveLength(2);
    expect(rows()[0].textContent).toContain('5 Disruption');
  });

  it('marks the detail and says the notice in the leg, a tap opens the card', async () => {
    await show();
    fireEvent.click(rows()[0]);
    const step = screen.getAllByTestId('journey-step')[1];
    expect(marks(step)).toContain('5 disruption');
    fireEvent.click(within(step).getByRole('button', { name: /^Disruption/ }));
    expect(within(step).getByRole('article').textContent).toContain('No service on line 5.');
  });

  it('counts for the time the leg is ridden, not for now', async () => {
    lists = {
      metrovalencia: [{ ...cut, start: '2026-11-28T18:05:00+01:00' }], // starts before the 18:11 departure
      emt: [{ ...detour, start: '2026-11-28T00:00:00+01:00', end: '2026-11-28T18:05:00+01:00' }], // over by the 18:07 one
    };
    await show();
    expect(marks()).toEqual(['5 disruption']);
  });

  it('leaves out a notice that starts after the leg', async () => {
    lists = { metrovalencia: [{ ...cut, start: '2026-11-28T18:30:00+01:00' }] };
    await show();
    expect(marks()).toEqual([]);
  });

  it('says nothing with ?serviceStatus=0', async () => {
    localStorage.setItem('xarxa_service_status', '0');
    await show();
    expect(marks()).toEqual([]);
    expect(fetch).not.toHaveBeenCalled();
  });
});

const pass = async (min) => { for (let i = 0; i < min * 6; i += 1) await act(async () => { vi.advanceTimersByTime(10_000); }); }; // the trip reads each tick
const go = () => { fireEvent.click(rows()[0]); fireEvent.click(screen.getByTestId('get-me-here')); };

describe('On Trip', () => {
  it('shows a disruption that appears during the trip on the line still to take, without a dialog', async () => {
    lists = {};
    await show();
    go();
    expect(marks()).toEqual([]);
    lists = { metrovalencia: [cut] };
    await act(async () => { vi.advanceTimersByTime(POLL_MS); });
    await settle();
    const trip = screen.getByTestId('journey-on-trip');
    expect(marks(trip)).toContain('5 disruption');
    expect(within(trip).getAllByRole('button', { name: /^Disruption/ })).toHaveLength(1);
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(screen.queryByRole('alertdialog')).toBeNull();
  });

  it.each([
    ['says it on the Ride card once aboard', ['done', 'done', 'current'], 2, [false, false, true]],
    ['says nothing on a ride that is done', ['done', 'done', 'done'], 3, [false, false, false]],
  ])('%s', (_, statuses, current, expected) => {
    const journey = SAMPLE_JOURNEY_PLAN.journeys[0];
    const steps = ['walk', 'board', 'ride'].map((kind, i) => ({ kind, legIndex: i ? 1 : 0, status: statuses[i] }));
    const said = { network: 'metrovalencia', notices: [{ ...cut, group: 'disruption' }], marks: { 5: 'disruption' } };
    render(<I18nProvider><OnTrip journey={journey} progress={{ steps, current, arrived: false }} nowMin={1093} position={null} destinationName="Colón" theme="dark" noticesOf={() => said} onBack={() => {}} onEnd={() => {}} /></I18nProvider>);
    expect(screen.getAllByTestId('trip-step').map((c) => !!within(c).queryByRole('button', { name: /^Disruption/ }))).toEqual(expected);
    expect(marks().length > 0).toBe(expected.includes(true));
  });
});

describe('the night of an All-night Service', () => {
  const LINE = /Metro runs all night · its night trains are missing from these results/;
  beforeEach(() => { lists = { metrovalencia: [allNight] }; });

  it('says so once in the list, a tap opens the card', async () => {
    await show('2026-12-31T21:00:00Z');
    fireEvent.click(lineButton(LINE));
    expect(screen.getByRole('article').closest('section').textContent).toContain('All-night service'); // the word heads the card (#570)
    expect(marks()).toEqual([]);
  });

  it('says nothing by day', async () => {
    await show('2026-12-31T11:00:00Z');
    expect(lineButton(LINE)).toBeNull();
  });
});

describe('a leg after midnight', () => {
  const LEGS = [['23:30', '2026-12-30T23:30'], ['00:45', '2026-12-31T00:45'], ['03:59', '2026-12-31T03:59'], ['04:00', '2026-12-31T04:00'], ['noon', '2026-12-31T12:00'], ['a day later', '2027-01-01T12:00']];
  const marked = async (more) => {
    const now = Date.parse('2026-12-30T23:00:00+01:00');
    vi.setSystemTime(now);
    lists = { metrovalencia: [notice('n', '5', 'n', more)] };
    const { result } = renderHook(() => useLegNotices({ plan: { plannedAtMin: 1380 }, plannedAtWallMs: now, nowMs: now, nowMin: 1380 }));
    await settle();
    return LEGS.filter(([, iso]) => result.current({ mode: 'metro', lines: ['5'], departMin: 1380 + (Date.parse(`${iso}:00+01:00`) - now) / 60_000 }).notices.length).map(([name]) => name);
  };
  const start = '2026-12-31T00:30:00+01:00';

  it.each([
    ['a disruption from 00:30', { kind: 'disruption', start }, ['00:45', '03:59', '04:00', 'noon']],
    ['a change from 00:30', { start }, ['00:45', '03:59', '04:00', 'noon', 'a day later']],
    ['a change from the date 31 December', { start: '2026-12-31T00:00:00+01:00' }, ['00:45', '03:59', '04:00', 'noon', 'a day later']],
    ['an undated change (today only)', { kind: 'change' }, ['23:30', '00:45', '03:59']],
    ['an undated disruption (not on a later day)', { kind: 'disruption' }, ['23:30', '00:45', '03:59']],
  ])('counts %s as the boards do', async (_, more, expected) => {
    expect(await marked(more)).toEqual(expected);
  });
});

describe('what a Journey says Metro does in an all-night period', () => {
  const longer = notice('long', '5', 'Special timetable on 31 December: Metro extends its hours until 3:00.', {});
  const special = async (iso, list, mode = 'metro') => {
    vi.setSystemTime(new Date(iso));
    lists = { metrovalencia: list, emt: list };
    const journey = SAMPLE_JOURNEY_PLAN.journeys[0];
    const legs = journey.legs.map((l, i) => (i === 1 ? { ...l, mode, serviceEnded: true } : l));
    const steps = ['walk', 'board', 'ride'].map((kind, i) => ({ kind, legIndex: i ? 1 : 0, status: ['done', 'current', 'next'][i] }));
    render(<I18nProvider><OnTrip journey={{ ...journey, legs }} progress={{ steps, current: 1, arrived: false }} nowMin={1500} wallMs={Date.now()} position={null} destinationName="Colón" theme="dark" onBack={() => {}} onEnd={() => {}} /></I18nProvider>);
    await settle();
    return screen.getByTestId('journey-on-trip').textContent;
  };

  it.each([
    ['says End of service on an ordinary night', '2026-12-30T01:00:00+01:00', [allNight], 'metro', true],
    ['not in the night of an All-night Service', '2027-01-01T01:00:00+01:00', [allNight], 'metro', false],
    ['not with longer hours', '2027-01-01T01:00:00+01:00', [longer], 'metro', false],
    ['still on a bus leg that night', '2027-01-01T01:00:00+01:00', [allNight], 'bus', true],
  ])('%s', async (_, iso, list, mode, ended) => {
    expect((await special(iso, list, mode)).includes('End of service')).toBe(ended);
  });

  const busOnly = { ...SAMPLE_JOURNEY_PLAN, journeys: [SAMPLE_JOURNEY_PLAN.journeys[1]] };
  const showPlan = async (plan, iso, metro = allNight) => {
    lists = { metrovalencia: [metro] };
    planJourney.mockResolvedValueOnce(plan);
    await show(iso);
    await settle();
  };

  it.each([
    ['until the first train with no Metro leg in the results', '2027-01-01T05:30:00+01:00', true],
    ['not after it', '2027-01-01T08:00:00+01:00', false],
  ])('keeps the line %s', async (_, iso, said) => {
    await showPlan(busOnly, iso);
    expect(Boolean(lineButton(/Metro runs all night/))).toBe(said);
  });

  it('with no result says only that Metro runs all night', async () => {
    await showPlan({ ...SAMPLE_JOURNEY_PLAN, status: 'noJourney', journeys: [] }, '2027-01-01T02:00:00+01:00');
    expect(lineButton(/Metro runs all night/).textContent).not.toContain('missing');
  });

  it.each([
    ['not in that night', '2027-01-01T02:00:00+01:00', false],
    ['by day', '2026-12-31T12:00:00+01:00', true],
  ])('says No service now %s', async (_, iso, said) => {
    await showPlan({ ...busOnly, status: 'noServiceNow' }, iso);
    expect(Boolean(screen.queryByText('No service now'))).toBe(said);
  });

  it.each([['5', false], ['4', true]])('longer hours on line %s only: No service now is said for a Journey on 5 and 7: %s', async (line, said) => {
    await showPlan({ ...SAMPLE_JOURNEY_PLAN, status: 'noServiceNow' }, '2027-01-01T01:00:00+01:00', { ...longer, lines: [line] });
    expect(Boolean(screen.queryByText('No service now'))).toBe(said);
  });
});
