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
const rows = [
  { key: 'a', line: 'C1', destination: 'Gandia', min: 10, live: true, delayMin: 0, platform: '3' },
  { key: 'b', line: 'C1', destination: 'Xativa', min: 20, live: false, delayMin: 0 },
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
      rows: [59, 60, 61, 1455].map((min) => ({ key: `m${min}`, line: 'C1', destination: `D${min}`, min, live: false, delayMin: 0 })),
    });
    render(<RenfeStationBoard station={station} onClose={() => {}} />);
    expect(screen.getByText('59')).toBeTruthy();
    expect(screen.getByText('60')).toBeTruthy();
    expect(screen.getByText('01:01')).toBeTruthy();
    expect(screen.getByText('00:15')).toBeTruthy();
    expect(screen.getAllByText('min')).toHaveLength(2);
  });

  it('marks a live row with the live dot and a timetable row as scheduled', () => {
    hook.useRenfeBoard.mockReturnValue({ rows, nowSec: 0 });
    render(<RenfeStationBoard station={station} onClose={() => {}} />);
    expect(screen.getAllByText(/Scheduled|Programad|Horari/i).length).toBe(1);
    expect(screen.getAllByTestId('live')).toHaveLength(1);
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
  it('draws the destination struck through and the word in place of the time, with no live mark, delay or platform', () => {
    hook.useRenfeBoard.mockReturnValue({
      nowSec: 0,
      rows: [
        { key: 'a', line: 'C1', destination: 'Gandia', min: 10, live: false, delayMin: 0 },
        { key: 'b', line: 'C1', destination: 'Xativa', min: 20, scheduledMin: 20, live: false, delayMin: 0, cancelled: true },
      ],
    });
    render(<RenfeStationBoard station={station} onClose={() => {}} />);
    const row = screen.getByText('Xativa').closest('tr');
    expect(screen.getByText('Xativa').style.textDecoration).toBe('line-through');
    expect(within(row).getByText('Cancelled')).toBeTruthy();
    expect(row.querySelector('[data-testid="live"], [data-testid="not-live"], [data-testid="station-arriving-dot"]')).toBeNull();
    expect(screen.getByText('Gandia').style.textDecoration).not.toBe('line-through');
    expect(screen.getAllByText('Cancelled')).toHaveLength(1);
  });
});
