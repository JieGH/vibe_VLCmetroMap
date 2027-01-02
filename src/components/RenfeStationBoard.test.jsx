// @vitest-environment jsdom
import React from 'react';
import { render, screen, cleanup, fireEvent, waitFor, within } from '@testing-library/react';
import { describe, it, expect, vi, afterEach } from 'vitest';
import { setRenfeRoute, resetRenfeRouteSwitch } from '../utils/renfeRouteSwitch';
import RenfeStationBoard from './RenfeStationBoard';
import { keepTap } from './SheetHandle';

const hook = vi.hoisted(() => ({ useRenfeBoard: vi.fn() }));
vi.mock('../utils/useRenfeBoard', () => hook);
const timetable = vi.hoisted(() => ({
  loadRenfeTimetable: vi.fn(async () => ({
    calendar: { feedEnd: '20261231', dates: { 20261217: ['S'], 20261218: ['S'] } },
    lines: [{
      line: 'C1',
      patterns: [{ h: 'Gandia', s: '65000 64203', o: '0 5' }, { h: 'Regional Only', s: '65000 64203', o: '0 5' }],
      starts: { S: { 0: [600], 1: [660] } },
      numbers: { S: { 0: ['24200'], 1: ['R14419'] } },
    }],
  })),
}));
vi.mock('../services/stationTimetableData', () => timetable);
const status = vi.hoisted(() => ({ notices: [] }));
vi.mock('../services/useServiceStatus', async () => {
  const { noticesAt } = await import('../utils/operatorNotices');
  return { useServiceStatus: () => ({ networks: null, now: 0 }), useStopNotices: () => [], useNotices: () => status.notices, useTodayNotices: (network, lines, now, current) => current, useCurrentNotices: (network, lines, now, opts) => noticesAt(status.notices, lines, now, opts) };
});
vi.mock('./journey/JourneyUI', () => ({ default: ({ destination }) => <div data-testid="journey-ui">{JSON.stringify(destination)}</div> }));

afterEach(() => { cleanup(); hook.useRenfeBoard.mockReset(); }); // the reset after the unmount: a late render would read it

const station = { id: 'renfe:65000', name: 'Valencia Nord', lines: ['C1'] };
// A row as renfeBoardRows makes it: min is the new time, scheduledMin the timetable's, both in minutes of the Service Day.
const row = (min, over = {}) => ({ key: `m${min}`, line: 'C1', destination: `D${min}`, min, scheduledMin: min, live: false, delayMin: 0, ...over });
const rows = [
  row(10, { key: 'a', destination: 'Gandia', live: true, platform: '3' }),
  row(20, { key: 'b', destination: 'Xativa' }),
];

describe('RenfeStationBoard (#232)', () => {
  it('has the tabs Departures, Arrivals and Timetable, on Departures (#464)', () => {
    hook.useRenfeBoard.mockReturnValue({ rows, nowSec: 0 });
    render(<RenfeStationBoard station={station} onClose={() => {}} />);
    expect(screen.getAllByRole('tab').map((b) => b.textContent)).toEqual(['Departures', 'Arrivals', 'Timetable']);
    expect(screen.getByRole('tab', { name: 'Departures' }).getAttribute('aria-selected')).toBe('true');
    expect(screen.getByText('Gandia')).toBeTruthy();
    expect(screen.getByRole('columnheader', { name: 'Towards' })).toBeTruthy();
    expect(screen.getByRole('table', { name: 'Departures at Valencia Nord' })).toBeTruthy();
  });

  it('Arrivals lists under From, keeps the size of the sheet and starts at the top (#464)', () => {
    hook.useRenfeBoard.mockImplementation((id, lines, { arrivals }) => ({ rows: arrivals ? [row(5, { destination: 'Origin Town' })] : rows, nowSec: 0 }));
    const { container } = render(<RenfeStationBoard station={station} onClose={() => {}} />);
    const sizeBtn = () => screen.getByRole('button', { name: /expand station panel|collapse station panel/i });
    for (const expanded of [false, true]) {
      if (expanded) fireEvent.click(sizeBtn());
      const before = sizeBtn().getAttribute('aria-label');
      const body = container.querySelector('.station-panel-body');
      body.scrollTop = 500;
      fireEvent.click(screen.getByRole('tab', { name: 'Arrivals' }));
      expect(body.scrollTop).toBe(0);
      expect(sizeBtn().getAttribute('aria-label')).toBe(before);
      expect(screen.getByText('Origin Town')).toBeTruthy();
      expect(screen.getByRole('columnheader', { name: 'From' })).toBeTruthy();
      expect(screen.getByRole('table', { name: 'Arrivals at Valencia Nord' })).toBeTruthy();
      fireEvent.click(screen.getByRole('tab', { name: 'Departures' }));
      expect(sizeBtn().getAttribute('aria-label')).toBe(before);
    }
  });

  it('says there are no arrivals, not End of service, when the arrivals are done (#464)', () => {
    hook.useRenfeBoard.mockImplementation((id, lines, { arrivals }) => ({ rows: arrivals ? [] : rows, nowSec: 0 }));
    render(<RenfeStationBoard station={station} onClose={() => {}} />);
    fireEvent.click(screen.getByRole('tab', { name: 'Arrivals' }));
    expect(screen.getByText('No arrivals to show')).toBeTruthy();
    expect(screen.queryByText('End of service')).toBeNull();
  });

  // Just after midnight the Service Day is still the day before.
  it.each([[17, 12, 0], [18, 0, 3]])('says End of service on a special timetable day too (December %i, %i:%i)', (day, hour, min) => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date(2026, 11, day, hour, min));
    status.notices = [{ id: 's', kind: null, lines: ['C1'], start: null, end: null, texts: { es: { title: 'Horario especial del 17 de diciembre', body: '' } } }];
    hook.useRenfeBoard.mockReturnValue({ rows: [], nowSec: 0 });
    render(<RenfeStationBoard station={station} onClose={() => {}} />);
    expect(screen.getByRole('button', { name: /Special timetable/ })).toBeTruthy();
    expect(screen.getByText('End of service')).toBeTruthy();
    status.notices = [];
    vi.useRealTimers();
  });

  it('a tap on the name in the header does not resize the sheet, and the header takes the tap itself', () => {
    hook.useRenfeBoard.mockReturnValue({ rows: [], nowSec: 0 });
    const width = window.innerWidth;
    window.innerWidth = 390; // a bottom sheet, which has the handle
    const { container } = render(<RenfeStationBoard station={station} onClose={() => {}} />);
    window.innerWidth = width;
    const head = container.querySelector('.station-panel-header');
    const props = head[Object.keys(head).find((k) => k.startsWith('__reactProps'))];
    expect(props.onClick).toBe(keepTap); // all jsdom can show of it: Chrome's touch targeting is not there
    const handle = screen.getByTestId('station-drag-handle');
    const before = handle.getAttribute('aria-expanded');
    fireEvent.click(head.querySelector('h2'));
    expect(handle.getAttribute('aria-expanded')).toBe(before);
  });

  it('has the Renfe mark before the name, silent for a screen reader (#380)', () => {
    hook.useRenfeBoard.mockReturnValue({ rows: [], nowSec: 0 });
    render(<RenfeStationBoard station={station} onClose={() => {}} />);
    const mark = screen.getByTestId('station-header-icon');
    expect(mark.nextElementSibling.querySelector('h2').textContent).toBe(station.name);
    expect(mark.textContent).toBe('');
    expect(mark.querySelector('svg').getAttribute('aria-hidden')).toBe('true');
  });

  it('Timetable expands the sheet and Departures restores the previous size', () => {
    hook.useRenfeBoard.mockReturnValue({ rows, nowSec: 0 });
    render(<RenfeStationBoard station={station} onClose={() => {}} />);
    const sizeBtn = () => screen.getByRole('button', { name: /expand station panel|collapse station panel/i });
    expect(sizeBtn().getAttribute('aria-label')).toBe('Expand station panel');
    fireEvent.click(screen.getAllByRole('tab')[2]);
    expect(sizeBtn().getAttribute('aria-label')).toBe('Collapse station panel');
    fireEvent.click(screen.getAllByRole('tab')[0]);
    expect(sizeBtn().getAttribute('aria-label')).toBe('Expand station panel');
  });

  it('opens expanded with station.expanded; collapsed by the user, a new station object with expanded expands it again', () => {
    hook.useRenfeBoard.mockReturnValue({ rows, nowSec: 0 });
    const { rerender } = render(<RenfeStationBoard station={{ ...station, expanded: true }} onClose={() => {}} />);
    const sizeBtn = () => screen.getByRole('button', { name: /expand station panel|collapse station panel/i });
    expect(sizeBtn().getAttribute('aria-label')).toBe('Collapse station panel');
    fireEvent.click(sizeBtn());
    expect(sizeBtn().getAttribute('aria-label')).toBe('Expand station panel');
    rerender(<RenfeStationBoard station={{ ...station }} onClose={() => {}} />); // a re-tap without expanded leaves it as it is
    expect(sizeBtn().getAttribute('aria-label')).toBe('Expand station panel');
    rerender(<RenfeStationBoard station={{ ...station, expanded: true }} onClose={() => {}} />);
    expect(sizeBtn().getAttribute('aria-label')).toBe('Collapse station panel');
  });

  it('switching back to Departures starts the list at the top (#242)', () => {
    hook.useRenfeBoard.mockReturnValue({ rows, nowSec: 0 });
    const { container } = render(<RenfeStationBoard station={station} onClose={() => {}} />);
    fireEvent.click(screen.getAllByRole('tab')[2]);
    const body = container.querySelector('.station-panel-body');
    body.scrollTop = 500;
    fireEvent.click(screen.getAllByRole('tab')[0]);
    expect(body.scrollTop).toBe(0);
  });

  it('counts a train on time from 10 minutes, shows only the scheduled clock from 11, wrapping after midnight (#278, #374)', () => {
    hook.useRenfeBoard.mockReturnValue({
      nowSec: 0,
      rows: [10, 11, 1455].map((min) => row(min)),
    });
    render(<RenfeStationBoard station={station} onClose={() => {}} />);
    const [ten, eleven, tomorrow] = screen.getAllByRole('row').filter((r) => r.classList.contains('board-row')).map((r) => r.querySelectorAll('.station-arrival-due > div'));
    expect(ten[0].textContent).toContain('00:10');
    expect(ten[1].textContent).toBe('10min');
    expect(eleven).toHaveLength(1); // no countdown yet
    expect(tomorrow[0].textContent).toContain('00:15');
  });

  it('marks a live row with the live dot and On time, a timetable row as Scheduled, the platform in its own cell (#315, #373)', () => {
    hook.useRenfeBoard.mockReturnValue({ rows, nowSec: 0 });
    render(<RenfeStationBoard station={station} onClose={() => {}} />);
    const [live, timetable] = screen.getAllByRole('row').filter((r) => r.classList.contains('board-row'));
    expect(within(live).getByText('On time')).toBeTruthy();
    expect(within(live).getAllByRole('cell')[1].textContent).toBe('Platform 3');
    expect(within(live).getAllByTestId('live')).toHaveLength(1);
    expect(within(timetable).getAllByText('Scheduled')[0].className).toBe('visually-hidden');
    expect(within(timetable).queryByTestId('live')).toBeNull();
  });

  it('shows a delay as the Adif boards do: the new clock below, orange and Delayed from 5 minutes, nothing for an early train (#315, #374)', () => {
    hook.useRenfeBoard.mockReturnValue({
      nowSec: 0,
      rows: [row(12, { scheduledMin: 10, delayMin: 2, live: true }), row(26, { scheduledMin: 20, delayMin: 6, live: true }), row(29, { scheduledMin: 30, delayMin: -1, live: true })],
    });
    render(<RenfeStationBoard station={station} onClose={() => {}} />);
    const [two, six, early] = screen.getAllByRole('row').filter((r) => r.classList.contains('board-row'));
    expect(within(two).getByText('00:12').style.color).toBe('var(--text-secondary)'); // the new clock, quiet
    expect(within(two).queryByText('Delayed')).toBeNull();
    expect(within(six).getByText('Delayed +6 min').style.color).toBe('var(--status-change-text)');
    expect(within(six).getByText('00:26').style.color).toBe('var(--status-change-text)'); // the new clock, not a countdown
    expect(early.textContent).not.toMatch(/[+-]\d/);
    expect(within(early).getByText('On time')).toBeTruthy();
  });

  it('lists the rows by scheduled time, not by new time, so the big times run in order (#374)', () => {
    hook.useRenfeBoard.mockReturnValue({ nowSec: 0, rows: [row(20, { key: 'b', destination: 'Xativa' }), row(25, { key: 'a', destination: 'Late', scheduledMin: 10, delayMin: 15, live: true })] });
    render(<RenfeStationBoard station={station} onClose={() => {}} />);
    expect(screen.getAllByRole('row').filter((r) => r.classList.contains('board-row')).map((r) => r.dataset.key)).toEqual(['a', 'b']);
  });

  it('counts and writes the clock across midnight like the old board: the scheduled time big and the new time under a late train (#315, #374)', () => {
    hook.useRenfeBoard.mockReturnValue({
      nowSec: 23 * 3600, // 23:00
      rows: [row(1420, { destination: 'Soon' }), row(1465, { destination: 'Late', scheduledMin: 1440, delayMin: 25, live: true })],
    });
    render(<RenfeStationBoard station={station} onClose={() => {}} />);
    const soon = screen.getByText('Soon').closest('tr');
    expect(within(soon).getByText('23:40')).toBeTruthy(); // 20 min away: the clock only
    const late = screen.getByText('Late').closest('tr');
    expect(within(late).getByText('00:25')).toBeTruthy(); // the new clock, past midnight
    expect(within(late).getByText('00:00')).toBeTruthy();
    expect(within(late).getByText(/\+25 min/)).toBeTruthy();
  });

  const openTimetable = () => {
    hook.useRenfeBoard.mockReturnValue({ rows, nowSec: 0 });
    render(<RenfeStationBoard station={station} onClose={() => {}} />);
    fireEvent.click(screen.getAllByRole('tab')[2]);
  };

  it('fills the Timetable tab from the bundled data and drops Regional-only trips (#233)', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date(2026, 11, 17, 9, 0));
    openTimetable();
    await waitFor(() => expect(screen.getByText('Gandia')).toBeTruthy());
    expect(screen.queryByText('Regional Only')).toBeNull();
    expect(screen.getByLabelText(/Choose day and time$/)).toBeTruthy();
    vi.useRealTimers();
  });

  it('says the timetable is out of date past the last day of the data (#233)', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date(2027, 1, 1, 9, 0));
    openTimetable();
    await waitFor(() => expect(screen.getByText('Timetable out of date')).toBeTruthy());
    vi.useRealTimers();
  });

  it('Get me here opens a Journey to the Renfe Station coordinates (#234)', () => {
    hook.useRenfeBoard.mockReturnValue({ rows, nowSec: 0 });
    const located = { status: 'located', coordinates: [-0.37, 39.46] };
    render(<RenfeStationBoard station={{ ...station, coordinates: [-0.3774, 39.4669] }} userLocation={located} onClose={() => {}} />);
    fireEvent.click(screen.getByTestId('get-me-here'));
    expect(JSON.parse(screen.getByTestId('journey-ui').textContent)).toMatchObject({ name: 'Valencia Nord', coordinates: [-0.3774, 39.4669] });
  });

  it('with ?renfeRoute=1 Get me here plans to the station, not a pin (#239)', () => {
    setRenfeRoute(true);
    hook.useRenfeBoard.mockReturnValue({ rows, nowSec: 0 });
    render(<RenfeStationBoard station={{ ...station, coordinates: [-0.3774, 39.4669] }} userLocation={{ status: 'located', coordinates: [-0.37, 39.46] }} onClose={() => {}} />);
    fireEvent.click(screen.getByTestId('get-me-here'));
    expect(JSON.parse(screen.getByTestId('journey-ui').textContent)).toMatchObject({ kind: 'station', network: 'renfe', id: station.id, coordinates: [-0.3774, 39.4669] });
    resetRenfeRouteSwitch();
  });
});

describe('Cancelled Train on the Renfe Station board (#287)', () => {
  it('draws the destination struck through, the word and the scheduled time, with no live mark, delay or platform', () => {
    hook.useRenfeBoard.mockReturnValue({
      nowSec: 0,
      rows: [
        row(10, { key: 'a', destination: 'Gandia' }),
        row(20, { key: 'b', destination: 'Xativa', cancelled: true, number: '24031', numbers: ['24031'] }),
      ],
    });
    render(<RenfeStationBoard station={station} onClose={() => {}} />);
    const tr = screen.getByText('Xativa').closest('tr');
    expect(screen.getByText('Xativa').style.textDecoration).toBe('line-through');
    expect(within(tr).getByText('Cancelled')).toBeTruthy();
    expect(tr.querySelector('.station-arrival-due').textContent).toBe('00:20');
    expect(tr.textContent).not.toContain('24031'); // no train number on this list
    expect(tr.querySelector('[data-testid="live"], [data-testid="not-live"], [data-testid="station-arriving-dot"]')).toBeNull();
    expect(screen.getByText('Gandia').style.textDecoration).not.toBe('line-through');
    expect(screen.getAllByText('Cancelled')).toHaveLength(1);
  });
});
