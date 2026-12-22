import { describe, it, expect, vi } from 'vitest';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import DashboardBoard, { syncBoardStations } from './DashboardBoard';
import { getStationFocus } from '../services/stationFocus';

vi.mock('../services/stationFocus', () => ({ getStationFocus: vi.fn() }));

const stations = [{ apiId: 17, name: 'Àngel Guimerà' }, { apiId: 34, name: 'Torrent Avinguda' }];

describe('syncBoardStations (#190 M5)', () => {
  it('fetches every shown Station, Torrent Avinguda included, without forcing', async () => {
    const store = { getStationArrivals: vi.fn().mockResolvedValue([]) };
    await syncBoardStations(store, stations);
    expect(store.getStationArrivals.mock.calls).toEqual([[{ apiId: 17, name: 'Àngel Guimerà' }], [{ apiId: 34, name: 'Torrent Avinguda' }]]);
  });

  it('keeps going after one fails and stops once cancelled', async () => {
    const store = { getStationArrivals: vi.fn().mockRejectedValueOnce(new Error('x')).mockResolvedValue([]) };
    await syncBoardStations(store, stations);
    expect(store.getStationArrivals).toHaveBeenCalledTimes(2);
    store.getStationArrivals.mockClear();
    await syncBoardStations(store, stations, () => true);
    expect(store.getStationArrivals).not.toHaveBeenCalled();
  });
});

describe('clock time past 60 minutes (#278)', () => {
  const at = (h, m, day = 22) => new Date(2026, 11, day, h, m).getTime();
  const row = (destination, seconds, targetTimestamp) => ({ line: '1', destination, seconds, targetTimestamp });
  const html = (arrivals) => {
    getStationFocus.mockReturnValue({ arrivals, secondsUnheard: 5, isFresh: true });
    return renderToStaticMarkup(<DashboardBoard theme="dark" onExit={() => {}} />);
  };
  const rowOf = (h, destination) => h.slice(h.indexOf(destination), h.indexOf('</div>', h.indexOf(destination) + 1));

  it('counts to 60 minutes and keeps the old time column', () => {
    const h = html([row('Near', 3600, at(21, 57))]);
    expect(h).toContain('>60<');
    expect(h).toContain('>min<');
  });

  it('shows the expected time once in the row from 61 minutes, with no unit, and a placeholder keeps the column', () => {
    const h = html([row('Far', 3660, at(21, 58)), row('Night', 5400, at(0, 15, 23))]);
    expect(h.match(/21:58/g)).toHaveLength(1);
    expect(h).toContain('>21:58<');
    expect(h).toContain('>00:15<');
    expect(h).not.toContain('>min<');
    expect(rowOf(h, 'Far')).toContain('data-testid="board-time-slot"');
    expect(rowOf(h, 'Far').match(/\d{1,2}:\d{2}/g)).toHaveLength(1);
  });
});
