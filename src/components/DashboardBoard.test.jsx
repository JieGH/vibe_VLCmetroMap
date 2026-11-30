import { describe, it, expect, vi } from 'vitest';
import { syncBoardStations } from './DashboardBoard';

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
