import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';

const mapView = readFileSync(new URL('./components/MapView.jsx', import.meta.url), 'utf8');

// #364: opening a Station removes the markers of trains that do not matter and draws them again later. A second list of
// every inner element ever created kept all the removed ones (and their listeners) alive: 9 trains, 36 nodes and 18
// listeners per Station in the bench. The zoom update reads the live markers instead, so a removed marker is forgotten.
describe('train markers are kept in one place only (#364)', () => {
  it('has no list of inner elements besides markerMapRef', () => {
    expect(mapView).not.toMatch(/vehInnerElems/);
  });

  it('the zoom update walks the live markers', () => {
    const block = mapView.match(/Vehicle markers: hide below[\s\S]*?\n {4}\}\);/)?.[0] ?? '';
    expect(block).toMatch(/markerMapRef\.current\.forEach\(\(\{ inner: el \}\) =>/);
  });
});
