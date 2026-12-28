// @vitest-environment jsdom
// All-trains Board (#269, ADR-0024): the Adif rows in the Renfe Station board behind ?allTrains=1, with the Cercanías fallback.
import React from 'react';
import { render, screen, cleanup, act, within } from '@testing-library/react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import nord from '../services/fixtures/adif/nord.json';
import sorolla from '../services/fixtures/adif/sorolla.json';
import { setAdifSocketFactory, resetAdifBoardService } from '../services/adifBoardService';
import { resetAllTrainsSwitch } from '../utils/allTrainsSwitch';
import RenfeStationBoard from './RenfeStationBoard';

const hook = vi.hoisted(() => ({ useRenfeBoard: vi.fn() }));
vi.mock('../utils/useRenfeBoard', () => hook);
vi.mock('../services/stationTimetableData', () => ({ loadRenfeTimetable: vi.fn(async () => ({ calendar: { feedEnd: '20261231', dates: {} }, lines: [] })) }));

const sockets = [];
class FakeSocket {
  constructor() { this.sent = []; sockets.push(this); }
  send(s) { this.sent.push(s); }
  close() {}
  receive(obj) { this.onmessage?.({ data: `${JSON.stringify(obj)}\x1e` }); }
  board(b) { this.receive({ type: 1, target: 'ReceiveMessage', arguments: [JSON.stringify(b)] }); }
}

const cercanias = [{ key: 'a', line: 'C1', destination: 'Gandia', min: 600, live: false, delayMin: 0 }];
const nordStation = { id: 'renfe:65000', name: 'Valencia Nord', lines: ['C1', 'C2'], allTrains: true };
const sorollaStation = { id: 'renfe:03216', name: 'Joaquin Sorolla', lines: [], allTrains: true };
const show = (station) => render(<RenfeStationBoard station={station} onClose={() => {}} />);
const connect = () => act(() => { sockets.at(-1).onopen(); sockets.at(-1).receive({}); });
const hide = (hidden) => act(() => { Object.defineProperty(document, 'visibilityState', { configurable: true, value: hidden ? 'hidden' : 'visible' }); Object.defineProperty(document, 'hidden', { configurable: true, value: hidden }); document.dispatchEvent(new Event('visibilitychange')); });
const advance = (ms) => act(() => { vi.advanceTimersByTime(ms); });

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date('2026-12-22T10:00:00+01:00'));
  sockets.length = 0;
  resetAdifBoardService();
  setAdifSocketFactory(() => new FakeSocket());
  localStorage.setItem('xarxa_all_trains', '1');
  resetAllTrainsSwitch();
  hook.useRenfeBoard.mockReturnValue({ rows: cercanias, nowSec: 0 });
});
afterEach(() => {
  cleanup();
  resetAdifBoardService();
  localStorage.clear();
  resetAllTrainsSwitch();
  delete document.hidden;
  delete document.visibilityState;
  vi.useRealTimers();
});

describe('All-trains Board in the Renfe Station board (#269)', () => {
  it('shows the Adif rows with C chips, an operator badge, platform, delay and the footnote', () => {
    show(nordStation);
    connect();
    act(() => sockets[0].board(nord));
    expect(screen.queryByText('Gandia')).toBeNull();
    expect(screen.getByText('Alcoi')).toBeTruthy();
    expect(within(screen.getByTestId('adif-table')).getAllByText('C2')[0].className).toContain('station-line-badge');
    expect(screen.getAllByText('Euromed')[0].closest('.station-line-badge')).toBeTruthy();
    expect(within(screen.getByTestId('adif-table')).getAllByRole('cell').some((c) => /^Platform \d/.test(c.textContent))).toBe(true);
    expect(screen.getByText(/Delayed \+15 min/)).toBeTruthy();
    expect(screen.getByTestId('adif-footnote').textContent).toBe('Departures and arrivals: Adif station boards');
    expect(screen.queryByTestId('adif-unavailable')).toBeNull();
  });

  it('shows the loading dots for 1 s, then the scheduled rows; the unavailable line comes only after 4 s without a board (#358)', () => {
    show(nordStation);
    connect();
    advance(900);
    expect(screen.getByTestId('arrivals-loading')).toBeTruthy();
    expect(screen.queryByText('Gandia')).toBeNull();
    advance(200);
    expect(screen.getByText('Gandia')).toBeTruthy();
    expect(screen.queryByTestId('arrivals-loading')).toBeNull();
    advance(2800);
    expect(screen.getByText('Gandia')).toBeTruthy();
    expect(screen.queryByTestId('adif-unavailable')).toBeNull();
    advance(200);
    expect(screen.getByText('Gandia')).toBeTruthy();
    expect(screen.getByTestId('adif-unavailable').textContent).toBe('No live data for long-distance trains right now. Iryo and Ouigo trains are not shown.');
    expect(screen.queryByTestId('adif-footnote')).toBeNull();
  });

  it('an Adif board between 1 s and 4 s replaces the scheduled rows without the unavailable line (#358)', () => {
    show(nordStation);
    connect();
    advance(2000);
    expect(screen.getByText('Gandia')).toBeTruthy();
    act(() => sockets[0].board(nord));
    expect(screen.getByTestId('adif-table')).toBeTruthy();
    expect(screen.queryByText('Gandia')).toBeNull();
    advance(3000);
    expect(screen.queryByTestId('adif-unavailable')).toBeNull();
  });

  it('with no scheduled rows the dots stay until 4 s, never End of service while Adif is pending (#358)', () => {
    hook.useRenfeBoard.mockReturnValue({ rows: [], nowSec: 0 });
    for (const station of [nordStation, sorollaStation]) {
      cleanup();
      show(station);
      connect();
      advance(3500);
      expect(screen.getByTestId('arrivals-loading')).toBeTruthy();
      expect(screen.queryByTestId('no-live-arrivals')).toBeNull();
      advance(1000);
      expect(screen.getByTestId('adif-unavailable')).toBeTruthy();
      expect(screen.queryByTestId('arrivals-loading')).toBeNull();
    }
  });

  it.each([500, 1500])('an empty board after %i ms that gets old does not bring the dots back over scheduled rows (#358)', (at) => {
    show(nordStation);
    connect();
    advance(at);
    act(() => sockets[0].board({ ...nord, trains: [] }));
    for (let s = 0; s < 110; s++) {
      expect(screen.queryByTestId('arrivals-loading')).toBeNull();
      expect(screen.getByText('Gandia')).toBeTruthy();
      advance(1000);
    }
  });

  it('after a slow first board and a long sleep, a quick answer never shows the scheduled rows (#358)', () => {
    show(nordStation);
    connect();
    advance(2000);
    act(() => sockets[0].board(nord));
    hide(true);
    vi.setSystemTime(new Date('2026-12-23T08:00:00+01:00')); // every listed train has left
    advance(9900);
    hide(false);
    connect();
    for (let ms = 0; ms < 500; ms += 100) {
      advance(100);
      expect(screen.queryByText('Gandia')).toBeNull();
    }
    act(() => sockets.at(-1).board({ ...nord, trains: nord.trains.map((x) => ({ ...x, departure_time: '2026-12-23T09:00:00+01:00' })) }));
    expect(screen.getByTestId('adif-table')).toBeTruthy();
    expect(screen.queryByText('Gandia')).toBeNull();
  });

  it('gives a C row the live mark from the Renfe rows by technical number, and turns it not-live after 90 s without a board', () => {
    const base = nord.trains.find((x) => x.class_stop === 'intermediate' || x.class_stop === 'origin');
    const train = { ...base, class_stop: 'origin', status: 'running', announced: false, delay_out: 0, technical_number_planif: '24037', departure_time: '2026-12-22T12:00:00+01:00' };
    hook.useRenfeBoard.mockReturnValue({ rows: [{ ...cercanias[0], live: true, numbers: ['24037'] }], nowSec: 0 });
    show(nordStation);
    connect();
    act(() => sockets[0].board({ ...nord, trains: [train] }));
    expect(within(screen.getByTestId('adif-table')).getByTestId('live')).toBeTruthy();
    advance(91_000);
    expect(within(screen.getByTestId('adif-table')).getByTestId('not-live')).toBeTruthy();
    expect(within(screen.getByTestId('adif-table')).getByText(/Scheduled/i)).toBeTruthy();
  });

  it('marks an origin row not live when Renfe does not track it', () => {
    const base = nord.trains.find((x) => x.class_stop !== 'destination');
    show(nordStation);
    connect();
    act(() => sockets[0].board({ ...nord, trains: [{ ...base, class_stop: 'origin', status: 'running', announced: false, delay_out: 0, technical_number_planif: '99999' }] }));
    expect(within(screen.getByTestId('adif-table')).queryByTestId('live')).toBeNull();
  });

  it('shows the expected clock time, delay included, past 60 minutes (#278)', () => {
    vi.setSystemTime(new Date(2026, 11, 22, 19, 0));
    const base = nord.trains.find((x) => x.class_stop !== 'destination');
    const late = { ...base, status: 'running', announced: false, delay_out: 6, departure_time: new Date(2026, 11, 22, 21, 52).toISOString() };
    show(nordStation);
    connect();
    act(() => sockets[0].board({ ...nord, trains: [late] }));
    const table = within(screen.getByTestId('adif-table'));
    expect(table.getByText('21:58')).toBeTruthy(); // due cell
    expect(table.getByText(/21:52/)).toBeTruthy(); // the small line keeps the scheduled time
    expect(table.queryByText('min')).toBeNull();
  });

  describe('the whole list (#284)', () => {
    const base = nord.trains.find((x) => x.class_stop !== 'destination');
    const at = (iso, extra = {}) => ({ ...base, class_stop: 'origin', delay_out: 0, departure_time: iso, ...extra, commercial_id: [{ numbers: [String(Date.parse(iso))], product: 'REG' }] });
    const rowCount = () => within(screen.getByTestId('adif-table')).getAllByRole('row').length - 1; // minus the header
    const send = (trains) => act(() => sockets[0].board({ ...nord, trains }));

    it('shows all 90 departures with no limit', () => {
      show(nordStation);
      connect();
      send(Array.from({ length: 90 }, (_, i) => at(new Date(Date.parse('2026-12-22T10:10:00+01:00') + i * 60_000).toISOString())));
      expect(rowCount()).toBe(90);
    });

    it('puts the Tomorrow line before the first train of the next day, and a delayed train stays above it', () => {
      vi.setSystemTime(new Date('2026-12-22T23:00:00+01:00'));
      show(nordStation);
      connect();
      send([at('2026-12-22T23:50:00+01:00', { delay_out: 30 }), at('2026-12-23T00:05:00+01:00'), at('2026-12-23T06:00:00+01:00')]);
      const rows = within(screen.getByTestId('adif-table')).getAllByRole('row').slice(1);
      expect(rows.map((r) => r.textContent.includes('Tomorrow'))).toEqual([false, true, false, false]);
      expect(rows[0].textContent).toContain('23:50'); // scheduled time, delay across midnight
    });

    it('shows no Tomorrow line after midnight for a train at 00:45 the same night', () => {
      vi.setSystemTime(new Date('2026-12-23T00:30:00+01:00'));
      show(nordStation);
      connect();
      send([at('2026-12-23T00:45:00+01:00')]);
      expect(screen.queryByText('Tomorrow')).toBeNull();
    });

    it('keeps the same row elements when a new list arrives, so the scroll position stays', () => {
      show(nordStation);
      connect();
      const list = Array.from({ length: 30 }, (_, i) => at(new Date(Date.parse('2026-12-22T11:00:00+01:00') + i * 60_000).toISOString()));
      send(list);
      const before = within(screen.getByTestId('adif-table')).getAllByRole('row');
      send(list.slice(1)); // a train left
      const after = within(screen.getByTestId('adif-table')).getAllByRole('row');
      expect(after).toHaveLength(before.length - 1);
      expect(after.slice(1).every((el, i) => el === before[i + 2])).toBe(true);
    });
  });

  it('keeps the Cercanías rows when the Adif board has no departures left', () => {
    show(nordStation);
    connect();
    act(() => sockets[0].board({ ...nord, trains: [] }));
    expect(screen.getByText('Gandia')).toBeTruthy();
    expect(screen.queryByTestId('adif-table')).toBeNull();
    expect(screen.queryByTestId('adif-unavailable')).toBeNull();
  });

  it('switches to the Adif rows when a board arrives after the timeout', () => {
    show(nordStation);
    connect();
    advance(5000);
    act(() => sockets[0].board(nord));
    expect(screen.getByText('Alcoi')).toBeTruthy();
    expect(screen.queryByTestId('adif-unavailable')).toBeNull();
  });

  it('falls back at once when the client reports an error', () => {
    show(nordStation);
    // the hub closes on every try: the client gives up after its two reconnects
    for (let i = 0; i < 3; i += 1) { act(() => sockets.at(-1).onclose()); advance(3500); }
    expect(screen.getByTestId('adif-unavailable')).toBeTruthy();
    expect(screen.getByText('Gandia')).toBeTruthy();
  });

  it('shows only the unavailable line at Sorolla when there are no Cercanías rows and no board', () => {
    hook.useRenfeBoard.mockReturnValue({ rows: [], nowSec: 0 });
    show(sorollaStation);
    connect();
    advance(4500);
    expect(screen.getByTestId('adif-unavailable')).toBeTruthy();
    expect(screen.queryByTestId('arrivals-loading')).toBeNull();
    expect(screen.queryByTestId('no-live-arrivals')).toBeNull();
  });

  it('is unchanged with the flag off: no socket, no footnote', () => {
    localStorage.setItem('xarxa_all_trains', '0');
    resetAllTrainsSwitch();
    show(nordStation);
    advance(9000);
    expect(sockets).toHaveLength(0);
    expect(screen.getByText('Gandia')).toBeTruthy();
    expect(screen.queryByTestId('adif-unavailable')).toBeNull();
    expect(screen.queryByTestId('adif-footnote')).toBeNull();
  });

  it('is unchanged for a station without allTrains', () => {
    show({ id: 'renfe:64200', name: 'Silla', lines: ['C1'] });
    advance(9000);
    expect(sockets).toHaveLength(0);
    expect(screen.queryByTestId('adif-unavailable')).toBeNull();
  });

  it('unsubscribes when the board closes', () => {
    const { unmount } = show(nordStation);
    expect(sockets).toHaveLength(1);
    unmount();
    act(() => { /* service reset closes the shared socket */ });
    advance(9000);
    expect(sockets).toHaveLength(1);
  });

  describe('operator badges (#277)', () => {
    const euromed = nord.trains.find((x) => x.commercial_id[0].product === 'EUROMED');
    const row = (n, product, company) => ({ ...euromed, id: `t${n}`, company, class_stop: 'origin', delay_out: 0, departure_time: `2026-12-22T11:${String(10 + n).padStart(2, '0')}:00+01:00`, commercial_id: [{ numbers: [`9000${n}`], product }] });
    const badge = (text) => within(screen.getByTestId('adif-table')).getAllByText(text)[0].closest('.station-line-badge'); // a two-line badge has its halves, which read as the word, and the word in a hidden span
    const showTrains = (trains, theme) => {
      render(<RenfeStationBoard station={nordStation} theme={theme} onClose={() => {}} />);
      connect();
      act(() => sockets[0].board({ ...nord, trains }));
    };
    const lum = ([r, g, b]) => [r, g, b].map((v) => { const c = v / 255; return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; }).reduce((a, c, i) => a + c * [0.2126, 0.7152, 0.0722][i], 0);
    const rgbOf = (css) => css.match(/\d+/g).map(Number);
    const contrast = (a, b) => { const [hi, lo] = [lum(a), lum(b)].sort((x, y) => y - x); return (hi + 0.05) / (lo + 0.05); };

    it('fills the badge with the operator colour and writes the train name', () => {
      showTrains([row(1, 'AVE', 'Renfe'), row(2, 'AVLO', 'Renfe'), row(3, 'AVANT', 'Renfe'), row(4, 'EUROMED', 'Renfe'), row(5, 'IRYO', 'Iryo'), row(6, 'OUIGO', 'Ouigo')]);
      for (const name of ['AVE', 'Avlo', 'Avant', 'Euromed']) {
        expect(badge(name).style.backgroundColor).toBe('rgb(91, 6, 75)');
        expect(badge(name).style.color).toBe('rgb(255, 255, 255)');
      }
      expect(badge('Iryo').style.backgroundColor).toBe('rgb(226, 6, 19)');
      expect(badge('Iryo').style.color).toBe('rgb(255, 255, 255)');
      expect(badge('Ouigo').style.backgroundColor).toBe('rgb(229, 10, 112)');
      expect(badge('Ouigo').style.color).toBe('rgb(255, 255, 255)');
    });

    it('shows the Adif codes ICITY and REG as Intercity and Regional', () => {
      showTrains([row(1, 'ICITY', 'Renfe'), row(2, 'REG', 'Renfe')]);
      expect(badge('Intercity').style.backgroundColor).toBe('rgb(91, 6, 75)');
      expect(badge('Regional').style.backgroundColor).toBe('rgb(91, 6, 75)');
    });

    it('keeps the grey badge with the product name for an unknown operator', () => {
      showTrains([row(1, 'ALVIA', 'Otra')]);
      expect(badge('ALVIA').style.background).toBe('var(--bg-hover)');
    });

    it('leaves a Cercanías row with its line chip', () => {
      showTrains([row(1, 'C02RODVAL', 'Renfe')]);
      expect(badge('C2').className).toContain('station-line-badge');
      expect(badge('C2').style.backgroundColor).not.toBe('rgb(91, 6, 75)');
    });

    it('breaks Euromed, Intercity and Regional into two lines, hidden from a screen reader that hears the whole word once (#375)', () => {
      showTrains([row(1, 'EUROMED', 'Renfe'), row(2, 'ICITY', 'Renfe'), row(3, 'REG', 'Renfe')]);
      for (const [word, [top, bottom]] of [['Euromed', ['Euro', 'med']], ['Intercity', ['Inter', 'city']], ['Regional', ['Regio', 'nal']]]) {
        const b = badge(word);
        const [seen, heard] = b.children;
        expect([seen.getAttribute('aria-hidden'), seen.childNodes[0].textContent, seen.childNodes[1].tagName, seen.childNodes[2].textContent]).toEqual(['true', top, 'BR', bottom]);
        expect(heard.className).toBe('visually-hidden');
        expect(heard.textContent).toBe(word);
        expect([...screen.getByTestId('adif-table').querySelectorAll('.visually-hidden')].filter((e) => e.textContent === word)).toHaveLength(1);
        expect([b.style.minHeight, b.style.padding, b.style.fontSize, b.style.lineHeight]).toEqual(['26px', '0px 5px', '0.68rem', '1']);
      }
    });

    it('keeps every other product on one line, also one we do not know (#375)', () => {
      showTrains([row(1, 'AVE', 'Renfe'), row(2, 'AVLO', 'Renfe'), row(3, 'AVANT', 'Renfe'), row(4, 'IRYO', 'Iryo'), row(5, 'OUIGO', 'Ouigo'), row(6, 'ALVIA', 'Otra')]);
      for (const name of ['AVE', 'Avlo', 'Avant', 'Iryo', 'Ouigo', 'ALVIA']) {
        const b = badge(name);
        expect(b.textContent).toBe(name);
        expect(b.querySelector('br, [aria-hidden]')).toBeNull();
        expect([b.style.minHeight, b.style.fontSize]).toEqual(['24px', '0.7rem']);
      }
    });

    it('outlines the purple badge in the dark theme only', () => {
      showTrains([row(1, 'AVE', 'Renfe'), row(2, 'IRYO', 'Iryo')], 'dark');
      expect(badge('AVE').style.boxShadow).toContain('255, 255, 255');
      expect(badge('Iryo').style.boxShadow).toBe('');
      expect([badge('AVE').style.minHeight, badge('AVE').style.padding]).toEqual(['24px', '0px 6px']);
    });

    it('has no outline and the same size in the light theme', () => {
      showTrains([row(1, 'AVE', 'Renfe')], 'light');
      expect(badge('AVE').style.boxShadow).toBe('');
      expect([badge('AVE').style.minHeight, badge('AVE').style.padding]).toEqual(['24px', '0px 6px']);
    });

    it('has text at 4.5:1 or more on each rendered operator colour', () => {
      showTrains([row(1, 'AVE', 'Renfe'), row(2, 'IRYO', 'Iryo'), row(3, 'OUIGO', 'Ouigo'), row(4, 'EUROMED', 'Renfe'), row(5, 'ICITY', 'Renfe')]);
      for (const name of ['AVE', 'Iryo', 'Ouigo', 'Euromed', 'Intercity']) expect(contrast(rgbOf(badge(name).style.color), rgbOf(badge(name).style.backgroundColor))).toBeGreaterThanOrEqual(4.5);
    });
  });
});

describe('Service Note on the All-trains Board (#285)', () => {
  const base = nord.trains.find((x) => x.class_stop !== 'destination');
  // Real notes seen on 2026-12-22/23. The long one (194 characters) is Adif's own: three languages, runs of spaces.
  const SHORT = 'Por carretera desde Xátiva';
  const LONG = 'Por obras, el recorrido entre Almuradiel y Córdoba se hace por carretera.    Per carretera entre Almuradiel-Viso del Marqués i Córdoba · Por carretera entre Almuradiel-Viso del Marqués y Córdoba';
  const train = (n, extra) => ({ ...base, class_stop: 'origin', delay_out: 0, departure_time: '2026-12-22T11:00:00+01:00', commercial_id: [{ numbers: [n], product: 'REG' }], ...extra });
  const send = (trains) => act(() => sockets[0].board({ ...nord, trains }));
  const open = (trains) => { show(nordStation); connect(); send(trains); };
  const rowOf = (n) => within(screen.getByTestId('adif-table')).getByText(new RegExp(n)).closest('tr');

  it('shows the note inside its own train row, and a train without one has no extra line', () => {
    open([train('11111', { observation: SHORT }), train('22222'), train('33333', { observation: '   ' })]);
    expect(within(rowOf('11111')).getByText(SHORT)).toBeTruthy();
    expect(rowOf('22222').querySelectorAll('td:nth-child(1) > div')).toHaveLength(2); // line 1 and line 2
    expect(rowOf('33333').querySelectorAll('td:nth-child(1) > div')).toHaveLength(2);
  });

  it('shows a long note in full as plain text, with the extra spaces removed', () => {
    open([train('11111', { observation: LONG + '<b>x</b>' })]);
    const el = within(rowOf('11111')).getByText(/Por obras/);
    expect(el.textContent).toContain('carretera. Per carretera');
    expect(el.textContent).toContain('<b>x</b>');
    expect(el.querySelector('b')).toBeNull();
    expect([el.style.webkitLineClamp, el.style.textOverflow]).toEqual(['', '']);
  });

  it('adds the note to a train that has none yet without remounting any row', () => {
    open([train('11111'), train('22222', { departure_time: '2026-12-22T11:05:00+01:00' })]);
    const before = within(screen.getByTestId('adif-table')).getAllByRole('row');
    send([train('11111', { observation: SHORT }), train('22222', { departure_time: '2026-12-22T11:05:00+01:00' })]);
    const after = within(screen.getByTestId('adif-table')).getAllByRole('row');
    expect(screen.getByText(SHORT)).toBeTruthy();
    expect(after).toEqual(before);
  });

  it('keeps the note of a Cancelled Train, which may name the replacement', () => {
    hook.useRenfeBoard.mockReturnValue({ rows: cercanias, nowSec: 0, cancelled: new Set(['24031']) });
    open([train('24031', { observation: SHORT, commercial_id: [{ numbers: ['24031'], product: 'C2' }] })]);
    expect(screen.getByText('Cancelled')).toBeTruthy();
    expect(screen.getByText(SHORT)).toBeTruthy();
  });
});

describe('Cancelled Train on the All-trains Board (#287)', () => {
  it('marks a Cercanías row the feed cancels, today only, and leaves long-distance rows and other numbers alone', () => {
    hook.useRenfeBoard.mockReturnValue({ rows: cercanias, nowSec: 0, cancelled: new Set(['24031']) });
    show(nordStation);
    connect();
    act(() => sockets[0].board(nord));
    const table = within(screen.getByTestId('adif-table'));
    expect(table.getAllByText('Cancelled')).toHaveLength(1);
    const row = table.getByText('Cancelled').closest('tr');
    expect(row.textContent).toContain('10:35'); // its scheduled time is the big time
    expect(row.querySelector('[data-testid="live"], [data-testid="not-live"]')).toBeNull();
    expect(within(row).queryByText(/Platform/)).toBeNull();
    expect(row.querySelector('[style*="line-through"]')).toBeTruthy();
  });

  it('drops a cancelled row at its scheduled time even when Adif shows it late', () => {
    hook.useRenfeBoard.mockReturnValue({ rows: cercanias, nowSec: 0, cancelled: new Set(['24317']) });
    show(nordStation);
    connect();
    const late = nord.trains.find((x) => x.commercial_id?.[0]?.numbers?.[0] === '24317');
    act(() => sockets[0].board({ ...nord, trains: [{ ...late, class_stop: 'origin', departure_time: '2026-12-22T09:50:00+01:00', delay_out: 15 }] }));
    expect(screen.queryByText('Cancelled')).toBeNull();
  });
});

describe('Board colours on the All-trains Board (#314, ADR-0028)', () => {
  const base = nord.trains.find((x) => x.class_stop !== 'destination');
  // 10:00 now. A train in the middle of its run is live; one that starts here is not, unless it is late.
  const train = (n, time, extra = {}) => ({ ...base, class_stop: 'intermediate', status: 'running', announced: false, delay_out: 0, platform: null, observation: null, departure_time: `2026-12-22T${time}:00+01:00`, commercial_id: [{ numbers: [n], product: 'REG' }], ...extra });
  const open = (trains, props = {}) => { render(<RenfeStationBoard station={nordStation} {...props} onClose={() => {}} />); connect(); act(() => sockets[0].board({ ...nord, trains })); };
  const rowOf = (n) => within(screen.getByTestId('adif-table')).getByText(n).closest('tr');
  const big = (row) => row.querySelector('td.station-arrival-due > div');
  const small = (row) => row.querySelector('td.station-arrival-due > div:nth-child(2)');

  it('uses the shared row and the board-table class', () => {
    open([train('90001', '10:30')]);
    expect(rowOf('90001').classList.contains('board-row')).toBe(true);
    expect(screen.getByTestId('adif-table').classList.contains('board-table')).toBe(true);
  });

  it('shows the number as quiet plain text, the platform alone on yellow with its heading word hidden, and no word for On time', () => {
    open([train('90001', '10:30', { platform: '5' })]);
    const row = rowOf('90001');
    expect(screen.getByText('90001').style.color).toBe('');
    expect(row.querySelector('td:nth-child(1) > div:nth-child(2)').style.color).toBe('var(--text-secondary)');
    const place = within(row).getByText('5');
    expect([place.style.color, place.style.background]).toEqual(['var(--status-place-text)', 'var(--status-place-fill)']);
    expect(row.querySelector('td:nth-child(2)').textContent).toBe('Platform 5');
    expect(place.firstChild.className).toBe('visually-hidden');
    expect(row.querySelector('td:nth-child(1) > div:nth-child(2)').textContent).toBe('90001'); // On time is hidden: line 2 has the number only
  });

  it('shows the sector right after the platform number, also when it arrives later, and never after BUS', () => {
    open([train('90001', '10:30', { platform: '7' })]);
    const place = () => rowOf('90001').querySelector('td:nth-child(2)').textContent;
    expect(place()).toBe('Platform 7');
    act(() => sockets[0].board({ ...nord, trains: [train('90001', '10:30', { platform: '7', sectors: ['D'] })] }));
    expect(place()).toBe('Platform 7D');
    act(() => sockets[0].board({ ...nord, trains: [train('90001', '10:30', { platform: 'BUS', sectors: ['D'] })] }));
    expect(place()).toBe('BUS');
  });

  it('says On time when live, Scheduled when not, only for a screen reader', () => {
    open([train('90001', '10:30'), train('90002', '10:31', { class_stop: 'origin' })]);
    expect(within(rowOf('90001')).getByText('On time')).toBeTruthy();
    expect(within(rowOf('90002')).getAllByText('Scheduled')[0].className).toBe('visually-hidden');
    expect(within(rowOf('90001')).getByText('On time').className).toBe('visually-hidden');
  });

  it('keeps the countdown number and its unit in one piece, below the scheduled clock', () => {
    open([train('90001', '10:08')]);
    const num = rowOf('90001').querySelector('.station-arrival-num');
    expect(num.parentElement.parentElement).toBe(small(rowOf('90001')));
    expect(num.parentElement.textContent).toBe('8min');
  });

  it("shows Adif's short name and keeps the full one for a screen reader", () => {
    open([train('90001', '10:30', { destinations: [{ code: '60911' }] })]);
    expect(rowOf('90001').querySelector('[aria-hidden="true"] wbr').parentElement.textContent).toBe('Alacant/Alicante Term.');
    expect([...rowOf('90001').querySelectorAll('.visually-hidden')].map((e) => e.textContent)).toContain('Alacant/Alicante Terminal');
  });

  it('lets a destination break after a slash', () => {
    open([train('90001', '10:30', { destinations: [{ code: '60911' }] })]);
    expect(rowOf('90001').querySelector('wbr').previousSibling.textContent).toBe('Alacant/');
    expect(rowOf('90001').textContent).toContain('Alacant/Alicante Terminal');
  });

  it('keeps the row element on a tick that changes nothing it shows, and still turns the live mark off after 90 s', () => {
    open([train('90001', '10:30')]);
    const row = rowOf('90001');
    advance(10000);
    expect(rowOf('90001')).toBe(row);
    expect(within(row).getByTestId('live')).toBeTruthy();
    advance(90000);
    expect(rowOf('90001')).toBe(row);
    expect(within(row).getByTestId('not-live')).toBeTruthy();
    expect(small(row)).toBeNull(); // 28 minutes to go: no countdown yet
  });

  it('shows the scheduled clock only for an on-time train more than 10 minutes away, and a countdown under it from 10', () => {
    open([train('90001', '10:30'), train('90002', '10:10')]);
    const far = rowOf('90001');
    expect(big(far).textContent).toBe('10:30');
    expect(big(far).style.color).toBe('var(--text-primary)');
    expect(small(far)).toBeNull();
    expect(far.querySelector('[data-testid="live"]')).toBeTruthy();
    const near = rowOf('90002');
    expect(big(near).textContent).toBe('Scheduled 10:10'); // the word is for a screen reader
    expect(small(near).textContent).toBe('10min');
    expect(small(near).style.color).toBe('var(--text-secondary)');
  });

  it('shows 2 minutes late as the new clock below, quiet, with no Delayed word and no countdown', () => {
    open([train('90001', '10:30', { delay_out: 2 })]);
    const row = rowOf('90001');
    expect(small(row).textContent).toBe('Expected 10:32');
    expect(small(row).style.color).toBe('var(--text-secondary)');
    expect(big(row).style.color).toBe('var(--text-primary)');
    expect(within(row).queryByText('Delayed')).toBeNull();
    expect(within(row).queryByText('On time')).toBeNull();
  });

  it('shows 6 minutes late as Delayed, with the new clock below in the change colour and the scheduled clock big', () => {
    open([train('90001', '10:30', { delay_out: 6 })]);
    const row = rowOf('90001');
    const word = within(row).getByText('Delayed +6 min');
    expect([word.style.color, word.style.background]).toEqual(['var(--status-change-text)', '']); // coloured text, not a box
    expect(big(row).textContent).toBe('Scheduled 10:30');
    expect(big(row).style.color).toBe('var(--text-primary)');
    expect(small(row).textContent).toBe('Expected 10:36');
    expect(small(row).style.color).toBe('var(--status-change-text)');
  });

  it('shows 70 minutes late as the scheduled clock with the new clock below and +1h 10m on line 2', () => {
    open([train('90001', '11:00', { delay_out: 70 })]);
    const row = rowOf('90001');
    expect(big(row).textContent).toBe('Scheduled 11:00');
    expect(small(row).textContent).toBe('Expected 12:10');
    expect(small(row).style.color).toBe('var(--status-change-text)');
    expect(within(row).getByText('Delayed +1h 10m')).toBeTruthy();
    expect(within(row).queryByText('New time')).toBeNull();
  });

  it('turns the line below red within 2 minutes of the real departure, also for a late train, and keeps the clock instead of Arriving', () => {
    open([train('90001', '10:02'), train('90002', '09:50', { delay_out: 10 })]);
    expect(small(rowOf('90001')).textContent).toBe('2min'); // 120 s
    expect(small(rowOf('90001')).style.color).toBe('var(--status-hurry-fill)');
    expect(small(rowOf('90002')).textContent).toBe('Expected 10:00'); // 0 s, late: the clock stays, red wins over orange
    expect(small(rowOf('90002')).style.color).toBe('var(--status-hurry-fill)');
    expect(rowOf('90002').querySelector('[data-testid="station-arriving-dot"]')).toBeNull();
    expect(within(rowOf('90002')).getByText('Delayed +10 min').style.color).toBe('var(--status-change-text)'); // the word keeps its own role
  });

  it('shows a Cancelled Train struck through with a soft red word, its scheduled clock, no live mark, platform or delay', () => {
    hook.useRenfeBoard.mockReturnValue({ rows: cercanias, nowSec: 0, cancelled: new Set(['24031']) });
    open([train('24031', '10:35', { platform: '3', delay_out: 20, commercial_id: [{ numbers: ['24031'], product: 'C2' }] })]);
    const row = within(screen.getByTestId('adif-table')).getByText('Cancelled').closest('tr');
    const word = within(row).getByText('Cancelled');
    expect([word.style.color, word.style.background]).toEqual(['var(--status-off-text)', '']);
    expect(big(row).textContent).toBe('10:35');
    expect(big(row).style.color).toBe('var(--text-primary)');
    expect(small(row)).toBeNull();
    expect(row.querySelector('[data-testid="live"], [data-testid="not-live"]')).toBeNull();
    expect(within(row).queryByText(/Platform/)).toBeNull();
    expect(within(row).queryByText(/\+20/)).toBeNull();
    expect(row.querySelector('[style*="line-through"]').textContent).toBe(row.querySelector('td:nth-child(1) button, td:nth-child(1) span[style*="line-through"]').textContent);
    expect(big(row).style.textDecoration).toBe('line-through'); // the time too
  });

  it('cuts nothing with an ellipsis: destinations, labels and notes wrap whole', () => {
    open([train('90001', '10:30', { platform: '5', observation: 'Por carretera' })]);
    expect([...rowOf('90001').querySelectorAll('*')].filter((el) => el.style.textOverflow)).toHaveLength(0);
  });
});

describe('End of service needs a board that is not old (#340)', () => {
  const connectWith = (board) => act(() => { sockets.at(-1).onopen(); sockets.at(-1).receive({}); sockets.at(-1).board(board); });
  const empty = { ...sorolla, trains: [] };
  const shown = () => ['adif-table', 'arrivals-loading', 'no-live-arrivals', 'adif-unavailable'].filter((id) => screen.queryByTestId(id));
  beforeEach(() => { hook.useRenfeBoard.mockReturnValue({ rows: [], nowSec: 0 }); });
  /** Open with trains, two boards as the hub sends them, then the phone sleeps until the next morning. */
  const sleptOver = () => {
    show(sorollaStation);
    connectWith(sorolla);
    advance(30000);
    act(() => sockets[0].board(sorolla));
    expect(shown()).toEqual(['adif-table']);
    vi.setSystemTime(new Date('2026-12-23T08:00:00+01:00'));
    advance(10000);
  };

  it('a night offline: dots, then unavailable, and never End of service while it retries', () => {
    sleptOver();
    expect(shown()).toEqual(['arrivals-loading']);
    advance(5000);
    for (let n = 0; n < 5; n += 1) {
      act(() => sockets.at(-1).onclose?.());
      for (let s = 0; s < 31; s += 1) { advance(1000); expect(shown()).toEqual(['adif-unavailable']); }
    }
  });
  it('a night offline, then a new board: its trains, or End of service when it is empty', () => {
    sleptOver();
    act(() => sockets.at(-1).onclose?.());
    advance(1000);
    connectWith(empty);
    expect(shown()).toEqual(['no-live-arrivals']);
  });
  it('a connected board without trains says End of service and keeps saying it', () => {
    show(sorollaStation);
    connectWith(empty);
    for (let s = 1; s <= 120; s += 1) {
      advance(1000);
      if (s % 30 === 0) act(() => sockets[0].board(empty)); // the client asks again every 30 s
      expect(shown()).toEqual(['no-live-arrivals']);
    }
  });
  it('a short drop after the end of service changes nothing', () => {
    show(sorollaStation);
    connectWith(empty);
    act(() => sockets[0].onclose());
    advance(1000);
    expect(shown()).toEqual(['no-live-arrivals']);
    connectWith(empty);
    advance(5000);
    expect(shown()).toEqual(['no-live-arrivals']);
  });
});
