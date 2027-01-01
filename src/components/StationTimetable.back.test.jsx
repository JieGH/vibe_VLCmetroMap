// @vitest-environment jsdom
// The day sheet is a layer of its own for Back on the Metro and bus stop timetables too (#488).
import React from 'react';
import { render, screen, act, fireEvent, cleanup } from '@testing-library/react';
import { describe, it, expect, vi, afterEach } from 'vitest';

vi.mock('../services/stationTimetableData', () => ({
  loadStationTimetable: () => new Promise(() => {}),
  loadStopTimetable: () => new Promise(() => {}),
}));
import StationTimetable from './StationTimetable';
import { JOURNEY_BACK } from '../utils/androidBack';

afterEach(cleanup);

const back = () => { const e = new Event(JOURNEY_BACK, { cancelable: true }); act(() => { window.dispatchEvent(e); }); return e.defaultPrevented; };

describe.each(['metro', 'bus'])('the day sheet of the %s timetable', (kind) => {
  it('takes one Back, and no more; Escape on a computer closes it too (#555)', () => {
    // extra: departures that show without the bundled timetable, so the bar with the day button is there.
    const departures = [{ line: '170', headsign: 'Lliria', min: 660, start: 660, lineLast: 1700, network: 'metrobus' }];
    render(<div style={{ overflowY: 'auto' }}><StationTimetable kind={kind} stopId="1" now={Date.now()} pill={null} extra={{ lines: ['170'], departures }} /></div>);
    fireEvent.click(screen.getByRole('button', { name: /Choose day and time$/ }));
    expect(screen.queryByRole('dialog')).not.toBeNull();
    const modal = document.body.appendChild(document.createElement('div')); // the search or About, over the board
    modal.setAttribute('aria-modal', 'true');
    act(() => { fireEvent.keyDown(window, { key: 'Escape' }); });
    expect(screen.queryByRole('dialog')).not.toBeNull(); // the modal answers first
    modal.remove();
    act(() => { fireEvent.keyDown(window, { key: 'Escape' }); });
    expect(screen.queryByRole('dialog')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: /Choose day and time$/ }));
    expect(back()).toBe(true);
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(back()).toBe(false); // the next one is the sheet's
  });
});
