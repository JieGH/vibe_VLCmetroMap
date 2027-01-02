// @vitest-environment jsdom
import { render, screen, act, fireEvent, cleanup, within } from '@testing-library/react';
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { I18nProvider, LANGUAGE_STORAGE_KEY } from '../i18n';
import { resetServiceStatusSwitch } from '../utils/serviceStatusSwitch';
import { POLL_MS } from '../services/useServiceStatus';
import StationTimetable, { ServiceEndedText, useLiveNotices } from './StationTimetable';
import CompactMetroSection from './CompactMetroSection';
import { loadStationTimetable } from '../services/stationTimetableData';
import StationPanel from './StationPanel';
import arrivalStore from '../services/arrivalStore';
import ServiceStatusBar from './ServiceStatusBar';
import { allNight } from '../utils/__fixtures__/metroNotices.json';

vi.mock('@capacitor/core', () => ({ Capacitor: { isNativePlatform: () => false, getPlatform: () => 'web' } }));

vi.mock('../services/stationTimetableData', async (original) => {
  const real = await original();
  return { ...real, loadStationTimetable: vi.fn(real.loadStationTimetable) };
});

const LINE = /Runs all night · night times are not in the timetable/;
const station = { properties: { name: 'Xàtiva', lines: ['3', '5', '9'], apiId: 10 }, geometry: { type: 'Point', coordinates: [-0.3774, 39.4667] } };
const twoNights = (() => {
  const text = 'Non-stop service from the evening of 30 December until the morning of 1 January.';
  return { ...allNight, texts: { en: { title: text, body: text } } };
})();
let notices;

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date', 'setInterval', 'clearInterval'] });
  localStorage.clear();
  localStorage.setItem(LANGUAGE_STORAGE_KEY, 'en');
  resetServiceStatusSwitch();
  notices = [allNight];
  globalThis.fetch = vi.fn(async (url) => {
    if (!String(url).includes('service-status')) throw new Error('offline');
    return { ok: true, json: async () => ({ networks: { metrovalencia: { checkedAt: new Date().toISOString(), notices } } }) };
  });
});
afterEach(() => { cleanup(); vi.useRealTimers(); });

// The boards' timetables are lazy imports: wait for them, not for a fixed time that a loaded machine outlasts. Twice: what the first brings may import more.
const loaded = async () => { for (let i = 0; i < 2; i += 1) await act(() => vi.dynamicImportSettled()); };
const show = async (iso, node) => {
  vi.setSystemTime(new Date(iso));
  render(<I18nProvider>{node(Date.now())}</I18nProvider>);
  await loaded();
};
const timetable = (now) => <div style={{ overflowY: 'auto' }}><StationTimetable stationProps={station.properties} lineIds={['3', '5', '9']} now={now} pill={null} /></div>;
const lineButton = () => screen.queryByRole('button', { name: LINE });
const openDays = () => { fireEvent.click(screen.getByRole('button', { name: /Choose day and time$/ })); return screen.getByRole('dialog'); };
const dotted = (sheet) => within(sheet).getAllByRole('button').filter((b) => b.textContent.includes('Runs all night'));
const pickDay = (n) => {
  const sheet = openDays();
  fireEvent.click(within(sheet).getByRole('button', { name: new RegExp(`(^|\\D)${n}(\\D|$)`) }));
  fireEvent.click(within(sheet).getAllByRole('button').at(-1));
};
const red = () => [...document.querySelectorAll('.station-timetable-row span')].filter((el) => el.style.color.includes('last-departure'));
const last = () => { fireEvent.click(screen.getByRole('button', { name: 'Last trains' })); return red(); };
const noon = '2026-12-30T11:00:00Z';

describe('Timetable tab', () => {
  it('dots 31 December only, with words, and says it under the controls on that day; a tap opens the card', async () => {
    await show(noon, (now) => <><ServiceStatusBar />{timetable(now)}</>); // ServiceStatusBar draws the sheet
    expect(lineButton()).toBeNull();
    expect(dotted(openDays()).map((b) => b.textContent)).toEqual([expect.stringContaining('31')]);
    fireEvent.keyDown(window, { key: 'Escape' });
    pickDay(31);
    fireEvent.click(lineButton());
    expect(screen.getByRole('article').closest('section').textContent).toContain('All-night service'); // the word heads the card (#570)
    expect(screen.getByRole('article').textContent).toContain('Non-stop service');
  });

  it('has no red last-train marks on the named lines that night, and keeps them the next day', async () => {
    await show(noon, timetable);
    pickDay(31);
    expect(last()).toHaveLength(0);
    pickDay(1);
    expect(last().length).toBeGreaterThan(0);
  });

  it('dots each of two consecutive nights and marks no last train on either', async () => {
    notices = [twoNights];
    await show(noon, timetable);
    expect(dotted(openDays())).toHaveLength(2);
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(last()).toHaveLength(0);
    pickDay(31);
    expect(last()).toHaveLength(0);
  });

  it('marks only the lines the notice names, and then names them on the line', async () => {
    notices = [{ ...allNight, lines: ['3'] }];
    await show(noon, timetable);
    pickDay(31);
    expect(lineButton().textContent).toContain('3');
    expect(last().length).toBeGreaterThan(0);
  });

  it('says nothing with ?serviceStatus=0', async () => {
    localStorage.setItem('xarxa_service_status', '0');
    await show('2026-12-31T21:00:00Z', timetable);
    expect(lineButton()).toBeNull();
  });
});

it('dots the nights of every listed notice, in either order', async () => {
  const text = 'Non-stop service from the evening of 2 January until the morning of 3 January.';
  const other = { ...allNight, id: 'second', texts: { en: { title: text, body: text } } };
  for (const list of [[allNight, other], [other, allNight]]) {
    notices = list;
    await show(noon, timetable);
    expect(dotted(openDays()).map((b) => b.textContent.match(/\d+/)[0])).toEqual(['31', '2']);
    cleanup();
  }
});

describe('useLiveNotices', () => {
  const Probe = ({ now }) => (useLiveNotices(station.properties, 'metrovalencia', ['3', '5', '9'], now).length ? 'all night' : 'nothing');
  const probe = (now) => <Probe now={now} />;

  it('does not load the timetable on an ordinary day, though the notice is listed', async () => {
    loadStationTimetable.mockClear();
    await show('2027-01-05T03:00:00Z', probe);
    expect(document.body.textContent).toBe('nothing');
    expect(loadStationTimetable).not.toHaveBeenCalled();
  });

  it('loads it the morning after, up to the first train', async () => {
    loadStationTimetable.mockClear();
    await show('2027-01-01T03:30:00Z', probe);
    expect(loadStationTimetable).toHaveBeenCalled();
    expect(document.body.textContent).toBe('all night');
  });
});

describe('the board of a map pin', () => {
  beforeEach(() => { vi.spyOn(arrivalStore, 'getStationArrivals').mockResolvedValue([]); }); // a feed that answers, with no trains
  afterEach(() => vi.restoreAllMocks());
  const onSelect = vi.fn();
  const pin = (now, compact = false) => (
    <CompactMetroSection isPinMode compact={compact} now={now} onSelectStation={onSelect}
      nearbyMetro={[{ feature: station, lines: ['3', '5', '9'], arrivals: [], walkMin: 2 }]} />
  );

  it('says All-night Service where End of service would have stood, and a tap stays on the board', async () => {
    await show('2027-01-01T00:30:00Z', pin); // 01:30
    expect(document.body.textContent).not.toContain('End of service');
    fireEvent.click(lineButton());
    expect(screen.getByRole('article').closest('section').textContent).toContain('All-night service'); // the word heads the card (#570)
    fireEvent.click(screen.getByRole('article'));
    expect(onSelect).not.toHaveBeenCalled();
  });

  it('says it as plain text in the narrow column of the All tab', async () => {
    await show('2027-01-01T00:30:00Z', (now) => pin(now, true));
    expect(document.body.textContent).toMatch(LINE);
    expect(lineButton()).toBeNull();
  });

  it('adds nothing while trains still run that evening', async () => {
    await show('2026-12-31T18:00:00Z', pin);
    expect(lineButton()).toBeNull();
    expect(document.body.textContent).toContain('No live trains'); // no trains by day (#563)
  });
});

describe('that night', () => {
  const card = (now) => <ServiceEndedText stationProps={station.properties} lineIds={['3', '5', '9']} now={now}>no live trains</ServiceEndedText>;
  const panel = () => <StationPanel station={station} theme="dark" onClose={() => {}} />;

  it('does not say End of service, as it does on another night', async () => {
    await show('2027-01-01T01:00:00Z', card); // 02:00 on 1 January
    expect(document.body.textContent).toBe('Runs all night · night times are not in the timetable');
    cleanup();
    await show('2026-12-30T01:00:00Z', card);
    expect(document.body.textContent).toBe('End of service');
  });

  it('nor between two all-night days', async () => {
    notices = [twoNights];
    await show('2026-12-31T01:00:00Z', card);
    expect(lineButton()).not.toBeNull();
  });

  it.each([
    ['2026-12-31T16:00:00Z', true], // 17:00
    ['2026-12-31T17:30:00Z', true],
    ['2027-01-01T03:30:00Z', true], // 04:30, before the first train
    ['2027-01-01T11:00:00Z', false],
  ])('the Live tab at %s shows the line: %s', async (iso, shown) => {
    await show(iso, panel);
    expect(lineButton() !== null).toBe(shown);
  });

  it('the line comes and goes on an open board as the polled answer changes', async () => {
    notices = [];
    await show('2026-12-31T21:00:00Z', panel);
    expect(lineButton()).toBeNull();
    for (const [next, shown] of [[[allNight], true], [[], false]]) {
      notices = next;
      await act(async () => { await vi.advanceTimersByTimeAsync(POLL_MS); });
      expect(lineButton() !== null).toBe(shown);
    }
  });
});
