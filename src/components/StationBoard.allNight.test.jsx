// @vitest-environment jsdom
import { render, screen, act, fireEvent, cleanup, within } from '@testing-library/react';
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { I18nProvider, LANGUAGE_STORAGE_KEY } from '../i18n';
import { resetServiceStatusSwitch } from '../utils/serviceStatusSwitch';
import { POLL_MS } from '../services/useServiceStatus';
import StationTimetable, { ServiceEndedText } from './StationTimetable';
import StationPanel from './StationPanel';
import { allNight } from '../utils/__fixtures__/metroNotices.json';

vi.mock('@capacitor/core', () => ({ Capacitor: { isNativePlatform: () => false, getPlatform: () => 'web' } }));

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

const settle = () => act(async () => { await new Promise((r) => setTimeout(r, 50)); }); // the timetable is a lazy import
const show = async (iso, node) => {
  vi.setSystemTime(new Date(iso));
  render(<I18nProvider>{node(Date.now())}</I18nProvider>);
  await settle();
};
const timetable = (now) => <div style={{ overflowY: 'auto' }}><StationTimetable stationProps={station.properties} lineIds={['3', '5', '9']} now={now} pill={null} /></div>;
const lineButton = () => screen.queryByRole('button', { name: LINE });
const openDays = () => { fireEvent.click(screen.getByRole('button', { name: 'Choose day and time' })); return screen.getByRole('dialog'); };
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
    await show(noon, timetable);
    expect(lineButton()).toBeNull();
    expect(dotted(openDays()).map((b) => b.textContent)).toEqual([expect.stringContaining('31')]);
    fireEvent.keyDown(window, { key: 'Escape' });
    pickDay(31);
    fireEvent.click(lineButton());
    expect(screen.getByRole('article').textContent).toContain('All-night service');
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

describe('that night', () => {
  const card = (now) => <ServiceEndedText stationProps={station.properties} lineIds={['3', '5', '9']} now={now}>no live trains</ServiceEndedText>;
  const panel = () => <StationPanel station={station} theme="dark" onClose={() => {}} />;

  it('does not say End of service, as it does on another night', async () => {
    await show('2027-01-01T01:00:00Z', card); // 02:00 on 1 January
    expect(document.body.textContent).toBe('no live trains');
    cleanup();
    await show('2026-12-30T01:00:00Z', card);
    expect(document.body.textContent).toBe('End of service');
  });

  it('nor between two all-night days', async () => {
    notices = [twoNights];
    await show('2026-12-31T01:00:00Z', card);
    expect(document.body.textContent).toBe('no live trains');
  });

  it.each([
    ['2026-12-31T16:00:00Z', false], // 17:00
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
