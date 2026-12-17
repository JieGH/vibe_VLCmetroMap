// @vitest-environment jsdom
import React from 'react';
import { render, screen, cleanup, fireEvent } from '@testing-library/react';
import { describe, it, expect, vi, afterEach } from 'vitest';
import RenfeStationBoard from './RenfeStationBoard';

const hook = vi.hoisted(() => ({ useRenfeBoard: vi.fn() }));
vi.mock('../utils/useRenfeBoard', () => hook);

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

  it('marks a live row with the live dot and a timetable row as scheduled', () => {
    hook.useRenfeBoard.mockReturnValue({ rows, nowSec: 0 });
    render(<RenfeStationBoard station={station} onClose={() => {}} />);
    expect(screen.getAllByText(/Scheduled|Programad|Horari/i).length).toBe(1);
    expect(screen.getAllByTestId('live')).toHaveLength(1);
  });

  it('leaves the Timetable tab empty until #233', () => {
    hook.useRenfeBoard.mockReturnValue({ rows, nowSec: 0 });
    render(<RenfeStationBoard station={station} onClose={() => {}} />);
    fireEvent.click(screen.getAllByRole('tab')[1]);
    expect(screen.queryByText('Gandia')).toBeNull();
    expect(screen.getAllByRole('tab')).toHaveLength(2);
  });
});
