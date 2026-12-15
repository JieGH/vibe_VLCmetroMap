// @vitest-environment jsdom
// #197: a MetroBus-only stop's rows arrive late through `extra`; the list must still scroll to now once they do.
import React from 'react';
import { render, cleanup } from '@testing-library/react';
import { describe, it, expect, afterEach, vi } from 'vitest';

vi.mock('../services/stationTimetableData', () => ({
  loadStationTimetable: () => new Promise(() => {}),
  loadStopTimetable: () => new Promise(() => {}),
}));
import StationTimetable from './StationTimetable';

afterEach(cleanup);

describe('StationTimetable scroll to now', () => {
  it('scrolls once the late MetroBus rows first appear', () => {
    const now = new Date(2026, 5, 15, 12, 0).getTime();
    const ui = (departures) => (
      <div data-host style={{ overflowY: 'auto' }}>
        <StationTimetable kind="bus" stopId="9001" lineIds={[]} now={now} pill={null} extra={{ lines: ['170'], departures }} />
      </div>
    );
    const { container, rerender } = render(ui([]));
    const host = container.querySelector('[data-host]');
    Object.defineProperty(host, 'scrollHeight', { value: 999, configurable: true });
    expect(host.scrollTop).toBe(0);
    rerender(ui([{ line: '170', headsign: 'Lliria', min: 11 * 60, start: 11 * 60, lineLast: 1700, network: 'metrobus' }]));
    expect(host.scrollTop).toBe(999);
  });
});
