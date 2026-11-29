import { describe, it, expect } from 'vitest';
import { routeOnEdges, routeWalk, lengthsOnEdges, walkRouteOk } from './walkRoute';
import { getDistance } from '../../utils/geoUtils';

const len = (pts) => pts.slice(1).reduce((s, p, i) => s + getDistance(pts[i], p), 0);

// 3x3 grid of ~100 m blocks; the middle junction (1,1) is missing so routes go round it.
const O = [-0.4, 39.4];
const at = (i, j) => [O[0] + i * 0.0012, O[1] + j * 0.0009];
const grid = [];
for (let i = 0; i < 3; i += 1) for (let j = 0; j < 3; j += 1) {
  if (i < 2 && !(i === 1 && j === 1) && !(i + 1 === 1 && j === 1)) grid.push([at(i, j), at(i + 1, j)]);
  if (j < 2 && !(i === 1 && j === 1) && !(i === 1 && j + 1 === 1)) grid.push([at(i, j), at(i, j + 1)]);
}

describe('routeOnEdges', () => {
  it('finds the shortest path round a hole, keeping the given endpoints', () => {
    const from = at(0, 1);
    const to = at(2, 1);
    const route = routeOnEdges(grid, from, to);
    expect(route[0]).toEqual(from);
    expect(route.at(-1)).toEqual(to);
    const expected = len([at(0, 1), at(0, 0), at(1, 0), at(2, 0), at(2, 1)]);
    expect(len(route)).toBeCloseTo(expected, 0);
  });

  it('routes between two points on the same edge', () => {
    const route = routeOnEdges(grid, [O[0] + 0.0002, O[1]], [O[0] + 0.0009, O[1]]);
    expect(len(route)).toBeCloseTo(getDistance([O[0] + 0.0002, O[1]], [O[0] + 0.0009, O[1]]), 0);
  });

  it('returns null when an end is too far from any street or the graph is disconnected', () => {
    expect(routeOnEdges(grid, [O[0] + 0.05, O[1]], at(2, 2))).toBeNull();
    expect(routeOnEdges([...grid, [[-0.39, 39.4], [-0.389, 39.4]]], at(0, 0), [-0.3895, 39.4])).toBeNull();
  });
});

describe('lengthsOnEdges', () => {
  it('gives the length of the route routeOnEdges draws, the same edge included, and null beyond maxPath or the snap', () => {
    const from = [O[0] + 0.0001, O[1] + 0.0009];
    const targets = [at(2, 1), [O[0] + 0.0006, O[1] + 0.0009], [O[0] + 0.05, O[1]]];
    const [far, sameEdge, offGraph] = lengthsOnEdges(grid, from, targets, 2000);
    expect(far).toBe(Math.round(len(routeOnEdges(grid, from, targets[0]))));
    expect(sameEdge).toBe(Math.round(len(routeOnEdges(grid, from, targets[1]))));
    expect(offGraph).toBeNull();
    expect(lengthsOnEdges(grid, from, [at(2, 1)], 100)).toEqual([null]);
  });
});

describe('walkRouteOk', () => {
  it('rejects a route only when it is over 2x the straight line and over 400 m longer', () => {
    expect(walkRouteOk(250, 100)).toBe(true); // over 2x but only 150 m longer
    expect(walkRouteOk(1900, 1000)).toBe(true); // 900 m longer but under 2x
    expect(walkRouteOk(800, 300)).toBe(false); // over 2x and 400 m longer
  });
});

describe('routeWalk with the real street graph', () => {
  it('Àngel Guimerà station to the bus stop 1766 is a street route (289 m, straight 136 m), not the straight line', async () => {
    const station = (await import('../../data/gtfs_expanded.json')).default.features.find((f) => f.geometry.type === 'Point' && f.properties.stop_id === '25');
    const stop = (await import('../../data/emt_stops.json')).default.find((x) => x.stopCode === '1766');
    const route = await routeWalk(station.geometry.coordinates, stop.coordinates);
    expect(route).not.toBeNull();
    expect(Math.round(len(route))).toBe(289);
  });

  it('routes Xàtiva to Colón along streets', async () => {
    const from = [-0.3773750067, 39.4671859741];
    const to = [-0.3709277809, 39.4701461792];
    const t0 = performance.now();
    const route = await routeWalk(from, to);
    console.log(`routeWalk took ${(performance.now() - t0).toFixed(0)} ms`);
    expect(route).not.toBeNull();
    expect(route[0]).toEqual(from);
    expect(route.at(-1)).toEqual(to);
    const ratio = len(route) / getDistance(from, to);
    expect(ratio).toBeGreaterThanOrEqual(1.0);
    expect(ratio).toBeLessThanOrEqual(2.0);
  });
});
