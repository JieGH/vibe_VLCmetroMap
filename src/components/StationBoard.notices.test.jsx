// @vitest-environment jsdom
import { render, screen, act, fireEvent, cleanup, within } from '@testing-library/react';
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { I18nProvider, LANGUAGE_STORAGE_KEY } from '../i18n';
import { resetServiceStatusSwitch } from '../utils/serviceStatusSwitch';
import StationTimetable, { ServiceEndedText } from './StationTimetable';
import StationPanel from './StationPanel';
import RenfeStationBoard from './RenfeStationBoard';
import FlightBoard from './FlightBoard';
import ServiceStatusBar from './ServiceStatusBar';
import { setFlightBoardOff } from '../services/flightBoardOff';
import { noticesAt } from '../utils/operatorNotices';

vi.mock('@capacitor/core', () => ({ Capacitor: { isNativePlatform: () => false, getPlatform: () => 'web' } }));
vi.mock('../utils/operatorNotices', async (orig) => {
  const actual = await orig();
  return { ...actual, noticesAt: vi.fn(actual.noticesAt) };
});

const station = { properties: { name: 'Xàtiva', lines: ['3', '5', '9'], apiId: 10 }, geometry: { type: 'Point', coordinates: [-0.3774, 39.4667] } };
const notice = (id, title, lines) => ({ id, kind: null, lines, start: null, end: null, texts: { en: { title, body: title }, es: { title, body: title } } });
const strike = notice('strike', 'Huelga: servicio interrumpido', ['5']);
const works = notice('works', 'Desvío por obras', ['3', '5', '9']);
const special = notice('special', 'Horarios especiales del 30 al 31 de diciembre', ['3']);
const longer = notice('longer', 'Servicio nocturno hasta las 3:00 del 30 al 31 de diciembre', ['3']);
// The operators' own texts.
const emtSpecial = notice('emt', 'El 24 y el 31 de diciembre , las líneas diurnas se retirarán a partir de las 20:00 h progresivamente y se reforzará el servicio de las líneas con servicio ampliado.', ['19']);
const renfeSpecial = notice('renfe', 'Cercanías València adaptan sus horarios para los días 24, 25 y 31 de diciembre de 2026, y por el 1 de enero de 2027.', ['C1', 'C2']);
let networks;

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date', 'setInterval', 'clearInterval'] });
  vi.setSystemTime(new Date('2026-12-30T11:00:00Z'));
  localStorage.clear();
  localStorage.setItem(LANGUAGE_STORAGE_KEY, 'en');
  resetServiceStatusSwitch();
  globalThis.fetch = vi.fn(async (url) => {
    if (!String(url).includes('service-status')) throw new Error('offline');
    const answer = Object.fromEntries(Object.entries(networks).map(([k, notices]) => [k, { checkedAt: new Date().toISOString(), notices }]));
    return { ok: true, json: async () => ({ networks: answer }) };
  });
});
afterEach(() => { cleanup(); vi.useRealTimers(); });

// The boards' timetables are lazy imports: wait for them, not for a fixed time that a loaded machine outlasts. Twice: what the first brings may import more.
const loaded = async () => { for (let i = 0; i < 2; i += 1) await act(() => vi.dynamicImportSettled()); };
const show = async (node) => {
  render(<I18nProvider>{node}</I18nProvider>);
  await loaded();
};
const scrolled = (node) => <div style={{ overflowY: 'auto' }}>{node}</div>;
const metro = () => scrolled(<StationTimetable stationProps={station.properties} lineIds={['3', '5', '9']} now={Date.now()} pill={null} />);
const line = () => document.querySelector('.notice-line-btn');
const word = () => line().querySelector('.notice-line-text').textContent;
const days = () => { fireEvent.click(screen.getByRole('button', { name: /Choose day and time$/ })); return screen.getByRole('dialog'); };
const red = () => { fireEvent.click(screen.getByRole('button', { name: /Last (trains|bus)/ })); return [...document.querySelectorAll('.station-timetable-row span')].filter((el) => el.style.color.includes('last-departure')); };

describe('the notice block of a day', () => {
  it('shows the most serious one with its badges and "+2", and all of them when opened', async () => {
    networks = { metrovalencia: [works, special, strike] };
    await show(<><ServiceStatusBar open={null} setOpen={() => {}} />{metro()}</>); // the bar draws the sheet
    expect(line().querySelector('.notice-line-text').textContent).toBe('Disruption');
    expect(line().querySelector('.ss-chips').textContent).toBe('5');
    expect(line().textContent).toContain('+2');
    expect(line().textContent).toContain('2 more notices');
    expect(line().textContent).not.toMatch(/stop|station/i);
    fireEvent.click(line());
    expect(screen.getAllByRole('article').map((a) => a.querySelector('.ss-kind').textContent)).toEqual(['Disruption', 'Diversion', 'Special timetable']);
  });

  it('dots the day with words, and no other day', async () => {
    networks = { metrovalencia: [works] };
    await show(metro());
    const dotted = within(days()).getAllByRole('button').filter((b) => b.querySelector('.tt-day-dot'));
    expect(dotted.map((b) => b.textContent)).toEqual(['Today30 Diversion']);
  });

  it('says Change when the badges beside the word stand for a diversion and another change', async () => {
    networks = { metrovalencia: [notice('d', 'Desvío por obras', ['3']), notice('s', 'Parada suprimida', ['5'])] };
    await show(metro());
    expect(line().querySelector('.notice-line-text').textContent).toBe('Change');
    expect(line().querySelector('.ss-chips').textContent).toBe('35');
  });

  it('names the hours of a change', async () => {
    networks = { metrovalencia: [notice('h', 'Desvío entre las 17:00 y las 23:00 h', ['3', '5', '9'])] };
    networks.metrovalencia[0].start = '2026-12-29T23:00:00Z';
    await show(metro());
    expect(line().querySelector('.notice-line-text').textContent).toBe('Diversion');
    expect(line().textContent).toContain('Diversion · 17:00–23:00');
    expect(line().querySelector('.ss-chips')).toBeNull();
  });
});

describe('a special timetable on a Metro board', () => {
  const card = () => <ServiceEndedText stationProps={station.properties} lineIds={['3', '5', '9']} now={Date.now()}>no live trains</ServiceEndedText>;

  it('says the times may differ and keeps the last-train marks', async () => {
    networks = { metrovalencia: [{ ...special, lines: ['3', '5', '9'] }] };
    await show(metro());
    expect(line().textContent).toContain('Special timetable · the times here may differ');
    expect(red().length).toBeGreaterThan(0);
  });

  it('with longer hours marks no last train of its lines', async () => {
    networks = { metrovalencia: [{ ...longer, lines: ['3', '5', '9'] }] };
    await show(metro());
    expect(line().textContent).toContain('Special timetable · the times here may differ');
    expect(red()).toHaveLength(0);
  });

  it('says End of service unless the hours are longer', async () => {
    vi.setSystemTime(new Date('2026-12-31T01:00:00Z')); // 02:00, still the 30th
    for (const [list, text] of [[[special], 'End of service'], [[works], 'End of service'], [[longer], 'no live trains']]) {
      networks = { metrovalencia: list };
      await show(card());
      expect(document.body.textContent).toBe(text);
      cleanup();
      resetServiceStatusSwitch();
    }
  });
});

describe('a special timetable on an EMT board', () => {
  const bus = (extra) => scrolled(<StationTimetable kind="bus" stopId="20" lineIds={['19']} now={Date.now()} pill={null} extra={extra} />);

  it('says only "Special timetable" and keeps the last-bus marks', async () => {
    vi.setSystemTime(new Date('2026-12-31T11:00:00Z'));
    networks = { emt: [] };
    await show(bus());
    const marked = red().length;
    expect(marked).toBeGreaterThan(0);
    cleanup();
    networks = { emt: [emtSpecial] };
    await show(bus());
    expect(line().querySelector('.notice-line-text').textContent).toBe('Special');
    expect(line().textContent).toContain('Special timetable');
    expect(line().querySelector('.ss-chips')).toBeNull();
    expect(red()).toHaveLength(marked);
  });

  it('still says End of service', async () => {
    vi.setSystemTime(new Date('2027-01-01T02:59:00Z')); // 03:59, still the 31st
    networks = { emt: [emtSpecial] };
    await show(<ServiceEndedText kind="bus" stopId="20" lineIds={['19']} now={Date.now()}>no live buses</ServiceEndedText>);
    expect(document.body.textContent).toBe('End of service');
  });

  it('names its lines when the board also has MetroBus lines', async () => {
    vi.setSystemTime(new Date('2026-12-31T11:00:00Z'));
    networks = { emt: [emtSpecial] };
    await show(bus({ lines: ['170'], departures: [] }));
    expect(line().querySelector('.ss-chips').textContent).toBe('19');
  });
});

it('the Metro Live tab shows a notice in force now', async () => {
  networks = { metrovalencia: [works] };
  await show(<StationPanel station={station} theme="dark" onClose={() => {}} />);
  expect(line().textContent).toContain('Diversion');
});

it('an EMT line takes no notice of the MetroBus line of the same number, and the other way round', async () => {
  const departures = [{ min: 800, line: '170', headsign: 'X', network: 'metrobus' }];
  const bus = () => scrolled(<StationTimetable kind="bus" stopId="1" lineIds={['19']} now={Date.now()} pill={null} extra={{ lines: ['170'], departures }} />);
  for (const networksOf of [{ emt: [], metrobus: [notice('mb', 'Desvío por obras', ['19'])] }, { emt: [notice('e', 'Desvío por obras', ['170'])], metrobus: [] }]) {
    networks = networksOf;
    await show(bus());
    expect(word()).toBe('Status');
    cleanup();
    resetServiceStatusSwitch();
  }
  // Notices do arrive on this board: without this, the two nulls above would pass with none loaded.
  networks = { emt: [notice('e', 'Desvío por obras', ['19'])] };
  await show(bus());
  expect(line().textContent).toContain('Diversion');
});

describe('a Renfe board', () => {
  const board = () => <RenfeStationBoard station={{ id: 'renfe:65000', name: 'Valencia Nord', lines: ['C1', 'C2'] }} onClose={() => {}} />;

  it('shows a Cercanías notice on Departures and on the day of the Timetable', async () => {
    networks = { renfe: [notice('r', 'Desvío por obras', ['C1'])] };
    await show(board());
    expect(line().querySelector('.ss-chips').textContent).toBe('C1');
    fireEvent.click(screen.getByRole('tab', { name: 'Timetable' }));
    await loaded();
    expect(line().textContent).toContain('Diversion');
  });

  it('says only "Special" on its day', async () => {
    vi.setSystemTime(new Date('2026-12-31T11:00:00Z'));
    networks = { renfe: [renfeSpecial] };
    await show(board());
    expect(line().querySelector('.notice-line-text').textContent).toBe('Special');
  });

  it('has one block in the row of the tabs and the search, before the row of buttons, in all three tabs', async () => {
    networks = { renfe: [notice('r', 'Desvío por obras', ['C1'])] };
    await show(board());
    for (const name of ['Departures', 'Arrivals', 'Timetable']) {
      fireEvent.click(screen.getByRole('tab', { name }));
      await loaded();
      expect(document.querySelectorAll('.notice-line-btn')).toHaveLength(1);
      expect(line().matches('.fb-row > .notice-block')).toBe(true);
      expect(line().parentElement.contains(screen.getByRole('tablist'))).toBe(true);
      expect(line().parentElement.contains(screen.getByRole('searchbox'))).toBe(true);
      expect(line().textContent).toContain('Diversion');
      fireEvent.click(line());
      expect(screen.getByRole('article').closest('.fb-row')).toBeNull(); // the cards open under the row
      fireEvent.click(line());
    }
    expect(line().compareDocumentPosition(document.querySelector('.tt-row')) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it('speaks in the Timetable of the day shown there', async () => {
    networks = { renfe: [renfeSpecial] }; // for 31 December; today is the 30th
    await show(board());
    fireEvent.click(screen.getByRole('tab', { name: 'Timetable' }));
    await loaded();
    expect(line()).toBeNull();
    fireEvent.click(within(days()).getByRole('button', { name: /31/ }));
    fireEvent.click(within(screen.getByRole('dialog')).getAllByRole('button').at(-1));
    expect(line().matches('.fb-row > .notice-block')).toBe(true);
    expect(line().textContent).toContain('Special timetable');
  });

  it('shows nothing for another network\'s C1', async () => {
    networks = { renfe: [], emt: [notice('e', 'Desvío por obras', ['C1'])] };
    await show(board());
    expect(line()).toBeNull();
  });
});

describe('the cards in the Timetable of a train board', () => {
  const works = notice('works', 'Desvío por obras', ['C1']);
  const timetable = async () => {
    await show(<RenfeStationBoard station={{ id: 'renfe:65000', name: 'Valencia Nord', lines: ['C1', 'C2'] }} onClose={() => {}} />);
    fireEvent.click(screen.getByRole('tab', { name: 'Timetable' }));
    await loaded();
  };

  it('opened in the Timetable, the cards scroll with the board; a picked time closes them', async () => {
    networks = { renfe: [works] };
    await timetable();
    const bar = () => line().closest('[style*="sticky"], [style*="contents"]');
    expect(bar().style.position).toBe('sticky');
    fireEvent.click(line());
    expect(line().getAttribute('aria-expanded')).toBe('true');
    expect(document.querySelector('.notice-line').parentElement.style.display).toBe('contents');
    fireEvent.click(screen.getByRole('button', { name: 'First trains' }));
    expect(line().getAttribute('aria-expanded')).toBe('false');
  });

  it('when the notices go while the cards are open, the bar sticks again and a later notice starts closed', async () => {
    networks = { renfe: [works] };
    await timetable();
    const poll = async (list) => {
      networks = { renfe: list };
      await act(() => vi.advanceTimersByTimeAsync(5 * 60 * 1000));
    };
    fireEvent.click(line());
    const bar = document.querySelector('.notice-line').parentElement;
    expect(bar.style.display).toBe('contents');
    await poll([]);
    expect(line()).toBeNull();
    expect(bar.style.position).toBe('sticky');
    await poll([works]);
    expect(line().getAttribute('aria-expanded')).toBe('false');
  });

  it('a line filter tapped while the cards are open goes to the rows', async () => {
    networks = { renfe: [works] };
    await timetable();
    fireEvent.click(line());
    fireEvent.click(within(screen.getByRole('group', { name: 'Filter by line' })).getAllByRole('button')[0]);
    expect(line().getAttribute('aria-expanded')).toBe('false');
    expect(line().closest('[style*="sticky"]')).not.toBeNull();
  });
});

it('the day sheet does not read the notices of its days again on each tick', async () => {
  networks = { metrovalencia: [works] };
  const at = Date.now();
  const board = (now) => <I18nProvider>{scrolled(<StationTimetable stationProps={station.properties} lineIds={['3', '5', '9']} now={now} pill={null} />)}</I18nProvider>;
  const { rerender } = render(board(at));
  await loaded();
  days();
  const forDays = () => vi.mocked(noticesAt).mock.calls.filter((c) => c[3]?.day).length;
  const before = forDays();
  rerender(board(at + 1000));
  rerender(board(at + 2000));
  expect(forDays()).toBe(before);
});

describe('the airport board', () => {
  const disruption = { ...notice('a', 'Huelga: servicio interrumpido', []), kind: 'disruption' };
  const advice = { ...notice('i', 'Consejos para viajar en Navidad', []), kind: 'info' };
  afterEach(() => act(() => setFlightBoardOff(false)));

  it('has the block in the row of its tabs, in all three, with its full name and no folded information', async () => {
    networks = { airport: [disruption, advice] };
    await show(<FlightBoard theme="dark" />);
    for (const name of ['Departures', 'Arrivals', 'Timetable']) {
      fireEvent.click(screen.getByRole('tab', { name }));
      await loaded();
      expect(line().matches('.fb-row > .notice-block')).toBe(true);
      expect(line().textContent).not.toContain('+');
    }
    expect(screen.getByRole('button', { name: /^Disruption/ })).toBe(line());
    fireEvent.click(line());
    expect(screen.getAllByRole('article')).toHaveLength(1);
    expect(screen.getByRole('article').textContent).not.toContain('Consejos');
  });

  it('has none for folded information only, and none when switched off', async () => {
    networks = { airport: [advice] };
    await show(<FlightBoard theme="dark" />);
    expect(line()).toBeNull();
    cleanup();
    resetServiceStatusSwitch();
    networks = { airport: [disruption] };
    localStorage.setItem('xarxa_service_status', '0');
    await show(<FlightBoard theme="dark" />);
    expect(line()).toBeNull();
    expect(screen.getByRole('tablist')).toBeTruthy();
  });
});
