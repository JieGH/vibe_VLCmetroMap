// @vitest-environment jsdom
import { describe, it, expect, beforeEach, vi } from 'vitest';

const NOW = Date.parse('2026-12-27T10:00:00Z');
const trip = (over = {}) => ({
  sheet: { kind: 'station', key: 'Colón', object: { properties: { name: 'Colón' }, geometry: { type: 'Point', coordinates: [-0.37, 39.47] } } },
  destination: { kind: 'station', id: '70', name: 'Colón', coordinates: [-0.37, 39.47] },
  plan: { status: 'ok', serviceDate: '2026-12-27', plannedAtMin: 600, journeys: [{ id: 'j1', arriveMin: 640, legs: [] }] },
  plannedAtWallMs: NOW,
  journeyId: 'j1',
  choice: null,
  ...over,
});

let store;
beforeEach(async () => {
  localStorage.clear();
  sessionStorage.clear();
  vi.resetModules();
  store = await import('./tripStore');
});

describe('a trip in progress on the phone', () => {
  it('comes back after a restart, as it was saved', () => {
    store.saveTrip(trip());
    vi.resetModules();
    return import('./tripStore').then((fresh) => {
      expect(fresh.pendingTrip(NOW + 5 * 60000)).toMatchObject({ journeyId: 'j1', sheet: { key: 'Colón' } });
    });
  });

  it.each([
    ['a null journey', { plan: { ...trip().plan, journeys: [null] } }],
    ['a null journey beside the right one', { plan: { ...trip().plan, journeys: [null, trip().plan.journeys[0]] } }, true],
    ['a destination without a place', { destination: { kind: 'station', id: '70', name: 'Colón' } }],
  ])('a damaged record never stops the start: %s', async (_, over, kept = false) => {
    store.saveTrip(trip(over));
    vi.resetModules();
    const fresh = await import('./tripStore');
    expect(Boolean(fresh.pendingTrip(NOW))).toBe(kept);
    expect(localStorage.getItem('xarxa_trip') !== null).toBe(kept);
  });

  it('is too old once the journey is over by more than the margin', async () => {
    store.saveTrip(trip()); // arrives at minute 640: 40 min after it was planned
    vi.resetModules();
    const late = await import('./tripStore');
    expect(late.pendingTrip(NOW + (40 + 120 + 1) * 60000)).toBeNull();
    expect(localStorage.length).toBe(0);
  });

  it('is kept while a delayed trip is still within the margin', async () => {
    store.saveTrip(trip());
    vi.resetModules();
    const soon = await import('./tripStore');
    expect(soon.pendingTrip(NOW + (40 + 100) * 60000)).not.toBeNull();
  });

  it('is gone once the person ended it', async () => {
    store.saveTrip(trip());
    store.clearTrip();
    expect(localStorage.length).toBe(0);
    vi.resetModules();
    expect((await import('./tripStore')).pendingTrip(NOW)).toBeNull();
  });

  it.each([
    ['text that is no JSON', 'not json{'],
    ['an older shape', JSON.stringify({ v: 0, tab: 'x' })],
    ['a record without its journey', JSON.stringify({ v: 1, tab: 'x', sheet: {}, plan: { journeys: [] } })],
  ])('is dropped silently for %s', async (_name, text) => {
    localStorage.setItem('xarxa_trip', text);
    expect(store.pendingTrip(NOW)).toBeNull();
    expect(localStorage.getItem('xarxa_trip')).toBeNull();
  });

  it('belongs to its tab: another tab neither restores it nor ends it', async () => {
    store.saveTrip(trip());
    sessionStorage.clear(); // a new tab has its own session
    vi.resetModules();
    const other = await import('./tripStore');
    expect(other.pendingTrip(NOW)).toBeNull();
    other.clearTrip();
    expect(localStorage.getItem('xarxa_trip')).not.toBeNull();
  });

  it('of a closed tab is removed by the next start once it is too old', async () => {
    store.saveTrip(trip());
    sessionStorage.clear();
    vi.resetModules();
    expect((await import('./tripStore')).pendingTrip(NOW + (40 + 120 + 1) * 60000)).toBeNull();
    expect(localStorage.getItem('xarxa_trip')).toBeNull();
  });

  it('is dropped after a crash only when the page started from it', async () => {
    store.saveTrip(trip());
    store.dropRestoredTrip(); // a crash in the page that started the trip
    expect(localStorage.getItem('xarxa_trip')).not.toBeNull();
    vi.resetModules();
    const fresh = await import('./tripStore');
    fresh.pendingTrip(NOW);
    fresh.dropRestoredTrip();
    expect(localStorage.getItem('xarxa_trip')).toBeNull();
  });
});
