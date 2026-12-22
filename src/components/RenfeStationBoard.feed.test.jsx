// @vitest-environment jsdom
// Feed -> useRenfeBoard -> rendered row (#287): only fetch is faked, so the real service, hook, board rows and table run together.
import React from 'react';
import { render, screen, cleanup, waitFor, within } from '@testing-library/react';
import { describe, it, expect, vi, afterEach, beforeEach } from 'vitest';
import RenfeStationBoard from './RenfeStationBoard';
import { clearRenfeCache } from '../services/renfeLiveService';

vi.mock('../services/stationTimetableData', () => ({
  loadRenfeTimetable: vi.fn(async () => ({
    calendar: { feedEnd: '20261231', dates: { 20261217: ['S'] } },
    lines: [{
      line: 'C1',
      patterns: [{ h: 'Gandia', s: '65000 64203', o: '0 5' }, { h: 'Xativa', s: '65000 64203', o: '0 5' }],
      starts: { S: { 0: [600], 1: [610] } },
      numbers: { S: { 0: ['24200'], 1: ['24202'] } },
    }],
  })),
}));

const json = (body) => new Response(JSON.stringify(body), { status: 200, headers: { 'content-type': 'application/json' } });
const cancel = (tripId) => ({ id: tripId, tripUpdate: { trip: { tripId, scheduleRelationship: 'CANCELED' } } });

beforeEach(() => {
  clearRenfeCache();
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date(2026, 11, 17, 9, 50));
});
afterEach(() => { cleanup(); vi.useRealTimers(); vi.unstubAllGlobals(); });

describe('a Cancelled Train in the feed reaches the Station board row (#287)', () => {
  it('strikes through the cancelled Valencia trip, not a Madrid trip of the same number, and keeps its neighbour normal', async () => {
    vi.stubGlobal('fetch', vi.fn(async (url) => {
      const name = String(url).split('/').pop();
      if (name === 'vehicle_positions.json') return json({ header: {}, entity: [] });
      if (name === 'trip_updates.json') return json({ entity: [cancel('4049X24200C1'), cancel('1049X24202C1')] });
      return new Response('', { status: 404 });
    }));
    render(<RenfeStationBoard station={{ id: 'renfe:65000', name: 'Valencia Nord', lines: ['C1'] }} onClose={() => {}} />);
    const row = (await screen.findByText('Gandia')).closest('tr');
    await waitFor(() => expect(within(row).getByText('Cancelled')).toBeTruthy());
    expect(screen.getByText('Gandia').style.textDecoration).toBe('line-through');
    expect(screen.getAllByText('Cancelled')).toHaveLength(1);
    expect(screen.getByText('Xativa').style.textDecoration).not.toBe('line-through');
  });
});
