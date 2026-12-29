// @vitest-environment jsdom
// The day sheet is a layer of its own for Back and Escape on the Metro and bus stop timetables too (#488).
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
const escape = () => { let free; act(() => { free = fireEvent.keyDown(window, { key: 'Escape' }); }); return !free; };

describe.each(['metro', 'bus'])('the day sheet of the %s timetable', (kind) => {
  it.each([['Android Back', back], ['Escape', escape]])('takes one %s, and no more', (_, press) => {
    // extra: departures that show without the bundled timetable, so the bar with the day button is there.
    const departures = [{ line: '170', headsign: 'Lliria', min: 660, start: 660, lineLast: 1700 }];
    render(<div style={{ overflowY: 'auto' }}><StationTimetable kind={kind} stopId="1" now={Date.now()} pill={null} extra={{ lines: ['170'], departures }} /></div>);
    fireEvent.click(screen.getByRole('button', { name: 'Choose day and time' }));
    expect(screen.queryByRole('dialog')).not.toBeNull();
    expect(press()).toBe(true);
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(press()).toBe(false); // the next one is the sheet's
  });
});
