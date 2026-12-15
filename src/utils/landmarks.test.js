import { describe, it, expect, vi, afterEach } from 'vitest';
import { prepareLandmarks, searchLandmarks } from './landmarks';

const index = prepareLandmarks({
  categories: ['townhall', 'market', 'nightlife'],
  items: [
    ['Ajuntament de València', -0.3774, 39.4699, 0, 1, ['Ayuntamiento de Valencia', 'City Hall']],
    ['Mercat Central', -0.3792, 39.4746, 1, 1, ['Mercado Central']],
    ['Mercat de Colón', -0.3704, 39.4688, 1, 0],
    ['Café Cañas', -0.37, 39.47, 2, 0],
    ['Bar Mercat', -0.37, 39.46, 2, 0],
    ...Array.from({ length: 20 }, (_, i) => [`Bar La Plaza ${i}`, -0.37, 39.46, 2, 0]),
  ],
});
const names = (q, cap = 6) => searchLandmarks(index, q, cap).map((r) => r.place.name);

describe('searchLandmarks', () => {
  it('ignores case and accents, and finds the Spanish and the Valencian name', () => {
    expect(names('AJUNTAMENT')).toEqual(['Ajuntament de València']);
    expect(names('ayuntamiento valencia')).toEqual(['Ajuntament de València']);
    expect(names('cafe canas')).toEqual(['Café Cañas']);
  });

  it('finds a hand alias and returns a pin with its category', () => {
    expect(searchLandmarks(index, 'city hall', 6)[0]).toEqual({
      place: { kind: 'pin', name: 'Ajuntament de València', coordinates: [-0.3774, 39.4699] },
      category: 'townhall',
    });
  });

  it('ranks the better match first, then the important place', () => {
    expect(names('mercat')).toEqual(['Mercat Central', 'Mercat de Colón', 'Bar Mercat']);
  });

  it('caps the list, needs 2 characters and drops weak subsequence matches', () => {
    expect(names('bar', 3)).toHaveLength(3);
    expect(names('m')).toEqual([]);
    expect(names('mcc')).toEqual([]); // m..c..c are in "Mercat Central" in order, which is not a match
  });

  it('is fast enough for a keystroke over thousands of places', () => {
    const big = prepareLandmarks({ categories: ['x'], items: Array.from({ length: 5000 }, (_, i) => [`Lloc de prova número ${i}`, 0, 0, 0, 0, [`Sitio ${i}`]]) });
    const t = performance.now();
    searchLandmarks(big, 'numero 42', 6);
    expect(performance.now() - t).toBeLessThan(50); // about 10 ms on a desktop; slack for a loaded CI
  });
});

describe('loadLandmarks', () => {
  it('resolves to an empty list when the file cannot be loaded', async () => {
    vi.resetModules();
    vi.doMock('../data/landmarks.json', () => { throw new Error('offline'); });
    const { loadLandmarks } = await import('./landmarks');
    expect(await loadLandmarks()).toEqual([]);
    vi.doUnmock('../data/landmarks.json');
  });
});

describe('MetroBus-only places (#207)', () => {
  afterEach(() => vi.unstubAllGlobals());
  const file = { categories: ['park'], items: [['Parc A', -0.3, 39.4, 0, 0], ['Parc Lluny', -0.5, 39.5, 0, 0, [], 1]] };
  it('drops them with the flag off and keeps them with it on', () => {
    expect(prepareLandmarks(file).map((p) => p.name)).toEqual(['Parc A']);
    vi.stubGlobal('location', { search: '?metrobusRoute=1' });
    expect(prepareLandmarks(file).map((p) => p.name)).toEqual(['Parc A', 'Parc Lluny']);
  });
});
