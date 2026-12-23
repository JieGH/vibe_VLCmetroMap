// @vitest-environment jsdom
import React from 'react';
import { render, screen, cleanup, fireEvent, waitFor, within } from '@testing-library/react';
import { describe, it, expect, vi, afterEach } from 'vitest';
import { setRenfeRoute, resetRenfeRouteSwitch } from '../utils/renfeRouteSwitch';
import RenfeStationBoard from './RenfeStationBoard';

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
vi.mock('./journey/JourneyUI', () => ({ default: ({ destination }) => <div data-testid="journey-ui">{JSON.stringify(destination)}</div> }));

afterEach(() => cleanup());

const station = { id: 'renfe:65000', name: 'Valencia Nord', lines: ['C1'] };
// A row as renfeBoardRows makes it: min is the new time, scheduledMin the timetable's, both in minutes of the Service Day.
const row = (min, over = {}) => ({ key: `m${min}`, line: 'C1', destination: `D${min}`, min, scheduledMin: min, live: false, delayMin: 0, ...over });
const rows = [
  row(10, { key: 'a', destination: 'Gandia', live: true, platform: '3' }),
  row(20, { key: 'b', destination: 'Xativa' }),
];

describe('RenfeStationBoard (#232)', () => {
  it('shows the Now/Timetable tab pair of the EMT stop board, on Now', () => {
    hook.useRenfeBoard.mockReturnValue({ rows, nowSec: 0 });
    render(<RenfeStationBoard station={station} onClose={() => {}} />);
    expect(screen.getByRole('tab', { name: /now|ara|ahora/i }).getAttribute('aria-selected')).toBe('true');
    expect(screen.getAllByRole('tab')).toHaveLength(2);
    expect(screen.getByText('Gandia')).toBeTruthy();
  });

  it('Timetable expands the sheet and Now restores the previous size', () => {
    hook.useRenfeBoard.mockReturnValue({ rows, nowSec: 0 });
    render(<RenfeStationBoard station={station} onClose={() => {}} />);
    const sizeBtn = () => screen.getByRole('button', { name: /expand station panel|collapse station panel/i });
    expect(sizeBtn().getAttribute('aria-label')).toBe('Expand station panel');
    fireEvent.click(screen.getAllByRole('tab')[1]);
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

  it('switching back to Now starts the list at the top (#242)', () => {
    hook.useRenfeBoard.mockReturnValue({ rows, nowSec: 0 });
    const { container } = render(<RenfeStationBoard station={station} onClose={() => {}} />);
    fireEvent.click(screen.getAllByRole('tab')[1]);
    const body = container.querySelector('.station-panel-body');
    body.scrollTop = 500;
    fireEvent.click(screen.getAllByRole('tab')[0]);
    expect(body.scrollTop).toBe(0);
  });

  it('counts 59 and 60 minutes, then shows the clock from 61, wrapping after midnight (#278)', () => {
    hook.useRenfeBoard.mockReturnValue({
      nowSec: 0,
      rows: [59, 60, 61, 1455].map((min) => row(min)),
    });
    render(<RenfeStationBoard station={station} onClose={() => {}} />);
    expect(screen.getByText('59')).toBeTruthy();
    expect(screen.getByText('60')).toBeTruthy();
    expect(screen.getByText('01:01')).toBeTruthy();
    expect(screen.getByText('00:15')).toBeTruthy();
    expect(screen.getAllByText('min')).toHaveLength(2);
  });

  it('marks a live row with the live dot and On time, a timetable row as Scheduled, the platform in its own label (#315)', () => {
    hook.useRenfeBoard.mockReturnValue({ rows, nowSec: 0 });
    render(<RenfeStationBoard station={station} onClose={() => {}} />);
    const [live, timetable] = screen.getAllByRole('row').filter((r) => r.classList.contains('board-row'));
    expect(within(live).getByText('On time')).toBeTruthy();
    expect(within(live).getByText('Platform 3')).toBeTruthy();
    expect(within(live).getAllByTestId('live')).toHaveLength(1);
    expect(within(timetable).getByText('Scheduled', { selector: 'span:not(.visually-hidden)' })).toBeTruthy();
    expect(within(timetable).queryByTestId('live')).toBeNull();
  });

  it('shows a delay as the Adif boards do: orange +N min and Delayed from 5 minutes, +N min only below, nothing for an early train (#315)', () => {
    hook.useRenfeBoard.mockReturnValue({
      nowSec: 0,
      rows: [row(12, { scheduledMin: 10, delayMin: 2, live: true }), row(26, { scheduledMin: 20, delayMin: 6, live: true }), row(29, { scheduledMin: 30, delayMin: -1, live: true })],
    });
    render(<RenfeStationBoard station={station} onClose={() => {}} />);
    const [two, six, early] = screen.getAllByRole('row').filter((r) => r.classList.contains('board-row'));
    expect(within(two).getByText(/\+2 min/).style.color).not.toBe('var(--status-change-text)');
    expect(within(two).queryByText('Delayed')).toBeNull();
    expect(within(six).getByText(/\+6 min/).style.color).toBe('var(--status-change-text)');
    expect(within(six).getByText('Delayed')).toBeTruthy();
    expect(within(six).getByText('26')).toBeTruthy(); // the countdown is to the new time
    expect(early.textContent).not.toMatch(/[+-]\d/);
    expect(within(early).getByText('On time')).toBeTruthy();
  });

  it('counts and writes the clock across midnight like the old board: the scheduled time under a late train, the new time big (#315)', () => {
    hook.useRenfeBoard.mockReturnValue({
      nowSec: 23 * 3600, // 23:00
      rows: [row(1420, { destination: 'Soon' }), row(1465, { destination: 'Late', scheduledMin: 1440, delayMin: 25, live: true })],
    });
    render(<RenfeStationBoard station={station} onClose={() => {}} />);
    const soon = screen.getByText('Soon').closest('tr');
    expect(within(soon).getByText('40')).toBeTruthy(); // 23:40
    const late = screen.getByText('Late').closest('tr');
    expect(within(late).getByText('00:25')).toBeTruthy(); // 65 min away: the clock, past midnight
    expect(within(late).getByText('00:00')).toBeTruthy();
    expect(within(late).getByText(/\+25 min/)).toBeTruthy();
  });

  const openTimetable = () => {
    hook.useRenfeBoard.mockReturnValue({ rows, nowSec: 0 });
    render(<RenfeStationBoard station={station} onClose={() => {}} />);
    fireEvent.click(screen.getAllByRole('tab')[1]);
  };

  it('fills the Timetable tab from the bundled data and drops Regional-only trips (#233)', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date(2026, 11, 17, 9, 0));
    openTimetable();
    await waitFor(() => expect(screen.getByText('Gandia')).toBeTruthy());
    expect(screen.queryByText('Regional Only')).toBeNull();
    expect(screen.getByLabelText('Choose day and time')).toBeTruthy();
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
