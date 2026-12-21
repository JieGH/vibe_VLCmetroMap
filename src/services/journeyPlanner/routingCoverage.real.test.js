// @vitest-environment jsdom
import { describe, it, expect } from 'vitest';
import { getNetwork } from './index';
import { plan } from './plan';
import { getDistance } from '../../utils/geoUtils';

// #249: routing coverage on the real network, from the 2026-12-18 simulation (docs/research/routing-coverage/README.md).
// Fixed seed and a small sample, so it is the same every run. The date is a Friday at 13:00: the EMT stop calendar ends 20261216
// but has a weekdays fallback since #245, so any Friday gets bus service.
const FRI_13 = new Date(2026, 11, 18, 13, 0);
const SAMPLE = 60;
let seed = 42;
const rnd = () => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed / 2147483648; };
const pick = (a) => a[Math.floor(rnd() * a.length)];
const offset = ([lng, lat], metres) => {
  const b = rnd() * 2 * Math.PI;
  return [lng + (metres * Math.sin(b)) / (111320 * Math.cos((lat * Math.PI) / 180)), lat + (metres * Math.cos(b)) / 110540];
};
const RINGS = [0, 500, 900, 1200, 1600, 2200, 3000, 5000];
const hasRide = (j) => j.legs.some((l) => l.type === 'ride');

describe('routing coverage (#249)', () => {
  it('rides within 2.5 km of a stop, EMT buses present, 800 m plans unchanged', async () => {
    const net = await getNetwork();
    const stops = net.stops.filter((s) => s.coordinates);
    const byMode = {};
    stops.forEach((s) => (byMode[s.mode] ||= []).push(s));
    const city = byMode.bus.filter((s) => getDistance(s.coordinates, [-0.3763, 39.4699]) < 3000);
    // The 800 m pass alone: a plan whose 800 m pass finds a ride never runs a wider one, so capping every reach at 800 reproduces it.
    const only800 = { ...net, near: (c, m) => net.near(c, Math.min(m, 800)) };

    const modes = ['renfe', 'metro', 'bus', 'metrobus'].filter((m) => byMode[m]);
    let reachable = 0;
    let busLegs = 0;
    let kept = 0;
    const failed = [];
    for (let i = 0; i < SAMPLE; i += 1) {
      const anchor = pick(byMode[modes[i % modes.length]]);
      const far = { kind: 'pin', name: `${anchor.name}+`, coordinates: offset(anchor.coordinates, RINGS[i % RINGS.length]) };
      const home = { kind: 'user', name: 'city', coordinates: offset(pick(city).coordinates, 150) };
      const [from, to] = i % 2 === 0 ? [home, far] : [far, home];
      const p = plan(net, from, to, FRI_13);
      busLegs += p.journeys.flatMap((j) => j.legs).filter((l) => l.type === 'ride' && l.mode === 'bus').length;
      const base = plan(only800, from, to, FRI_13);
      const baseRides = base.journeys.filter(hasRide);
      if (baseRides.length) { // gate 3
        kept += 1;
        expect(p.journeys.map((j) => j.id)).toEqual(base.journeys.map((j) => j.id));
      }
      // Excluded: a far end whose every stop within 2.5 km is regional-only (Benigànim, Montaberner, Sarrión): ADR-0022 keeps those trips out.
      const served = net.near(far.coordinates, 2500).filter((n) => !net.isRegionalOnly(n.stop));
      if (served.length) { // gate 1
        reachable += 1;
        if (!p.journeys.some(hasRide)) failed.push(`${anchor.name} ${anchor.mode} : ${p.status} ${JSON.stringify(p.reason)}`);
      }
    }
    expect(failed).toEqual([]);
    expect(reachable).toBeGreaterThan(30);
    expect(busLegs).toBeGreaterThan(0); // gate 2
    expect(kept).toBeGreaterThan(10);
  }, 60_000); // ~5 s alone, ~9 s inside the full parallel suite
});
