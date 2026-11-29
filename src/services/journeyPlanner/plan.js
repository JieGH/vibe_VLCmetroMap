// Journey router (#171): RAPTOR over the network from buildNetwork, at most 3 rides (2 Transfers).
// Pure: no loading, no clock. Output follows journeyShape.js.
import { getDistance } from '../../utils/geoUtils';
import { WALKING_SPEED_MPS } from '../../utils/walking';
import { WALK_RADIUS_BUS_METRES, WALK_RADIUS_METRO_METRES } from '../../utils/walkRadius';
import { serviceDayOf } from '../stationTimetable';
import { DETOUR } from './walkPace';

const MAX_RIDES = 3;
const ACCESS_MAX_METRES = 800;
const TRANSFER_MAX_METRES = 400;
const PLATFORM_MIN = 2;
const NEXT_DEPARTURES = 4;
const WALK_FALLBACK_MAX_MIN = 45;
const MAX_JOURNEYS = 5;
export const MAX_LATER_THAN_BEST_MIN = 20; // drop Journeys arriving this much after the best one
const MAX_ACCESS_STOPS = 12; // one RAPTOR run per access stop, so a bus 32 option is not hidden by a faster Metro one

const pad = (n) => String(n).padStart(2, '0');
const dayDate = (key) => new Date(Number(key.slice(0, 4)), Number(key.slice(4, 6)) - 1, Number(key.slice(6, 8)));
const keyOf = (d) => `${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}`;
const dashed = (key) => `${key.slice(0, 4)}-${key.slice(4, 6)}-${key.slice(6, 8)}`;
const nextKey = (key) => { const d = dayDate(key); d.setDate(d.getDate() + 1); return keyOf(d); };

const lowerBound = (arr, x) => {
  let lo = 0;
  let hi = arr.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (arr[mid] < x) lo = mid + 1; else hi = mid;
  }
  return lo;
};

const walkOf = (straight, toStop, pace) => {
  const metres = Math.round(straight * DETOUR);
  const platformMin = toStop?.mode === 'metro' ? PLATFORM_MIN : 0;
  return { metres, platformMin, minutes: Math.ceil(metres / pace / 60) + platformMin, exactMin: metres / pace / 60 + platformMin };
};

const placeOf = (stop) => ({ kind: stop.mode === 'metro' ? 'station' : 'busStop', id: stop.id, name: stop.name, coordinates: stop.coordinates });

/** The day's runnable routes (one per pattern with trips) and, per stop, where each route calls. Cached per day. */
const routesFor = (net, dayKey) => {
  if (net.dayRoutes.has(dayKey)) return net.dayRoutes.get(dayKey);
  const routes = [];
  const byStop = net.stops.map(() => []);
  for (const p of net.patterns) {
    const trips = [];
    for (const sid of net.calendars[p.mode]?.dates[dayKey] || []) {
      let t = 0;
      for (const delta of p.starts[sid]?.[p.idx] || []) { t += delta; trips.push(t); }
    }
    if (!trips.length) continue;
    trips.sort((a, b) => a - b);
    p.stops.forEach((s, pos) => byStop[s].push([routes.length, pos]));
    routes.push({ pattern: p, trips });
  }
  const day = { routes, byStop };
  net.dayRoutes.set(dayKey, day);
  return day;
};

const footpathsOf = (net, stop, pace) => {
  const key = `${stop}|${pace}`;
  if (!net.footpaths.has(key)) {
    const here = net.stops[stop];
    net.footpaths.set(key, here.coordinates
      ? net.near(here.coordinates, TRANSFER_MAX_METRES)
        .filter((n) => n.stop !== stop)
        .map((n) => ({ stop: n.stop, ...walkOf(n.metres, net.stops[n.stop], pace) }))
      : []);
  }
  return net.footpaths.get(key);
};

/** One RAPTOR run from a single access stop. Returns the best label per round that reaches an egress stop. */
const raptor = (net, day, seed, egressByStop) => {
  const best = new Array(net.stops.length);
  best[seed.stop] = { kind: 'access', rides: 0, arr: seed.arr, ready: seed.arr, ...seed };
  let marked = [seed.stop];
  const found = [];
  for (let k = 1; k <= MAX_RIDES && marked.length; k += 1) {
    const snap = best.slice();
    const queue = new Map();
    for (const s of marked) for (const [r, pos] of day.byStop[s]) if (!(queue.get(r) <= pos)) queue.set(r, pos);
    const improved = new Set();
    for (const [r, from] of queue) {
      const { pattern, trips } = day.routes[r];
      const { stops, offsets } = pattern;
      let trip = -1;
      let boardPos = -1;
      let boardLabel = null;
      for (let i = from; i < stops.length; i += 1) {
        const s = stops[i];
        if (trip >= 0) {
          const arr = trips[trip] + offsets[i];
          const ready = arr + (net.stops[s].mode === 'metro' ? PLATFORM_MIN : 0);
          if (!best[s] || ready < best[s].ready) {
            best[s] = { kind: 'ride', rides: k, arr, ready, route: r, trip, boardPos, alightPos: i, from: boardLabel, stop: s };
            improved.add(s);
          }
        }
        const here = snap[s];
        if (here && i < stops.length - 1 && (trip < 0 || here.ready <= trips[trip] + offsets[i])) {
          const j = lowerBound(trips, here.ready - offsets[i]);
          // `<=`: the same trip catchable further along is boarded there, so a Journey never rides past a stop and comes back on the bus.
          if (j < trips.length && (trip < 0 || j <= trip)) { trip = j; boardPos = i; boardLabel = here; }
        }
      }
    }
    const next = new Set(improved);
    for (const s of improved) {
      const label = best[s];
      if (label.kind !== 'ride' || label.rides !== k) continue;
      for (const f of footpathsOf(net, s, seed.pace)) {
        const arr = label.arr + f.minutes;
        if (!best[f.stop] || arr < best[f.stop].ready) {
          best[f.stop] = { kind: 'walk', rides: k, arr, ready: arr, from: label, stop: f.stop, ...f };
          next.add(f.stop);
        }
      }
    }
    for (const [stop, egress] of egressByStop) {
      const label = best[stop];
      if (label?.kind === 'ride' && label.rides === k) found.push({ label, egress });
    }
    marked = [...next];
  }
  return found;
};

const rideLeg = (net, day, label) => {
  const { pattern, trips } = day.routes[label.route];
  const { stops, offsets } = pattern;
  const slice = stops.slice(label.boardPos, label.alightPos + 1);
  const departMin = trips[label.trip] + offsets[label.boardPos];
  const deps = [];
  const lines = new Set();
  for (const [r, pos] of day.byStop[slice[0]]) {
    const o = day.routes[r];
    if (o.pattern.mode !== pattern.mode) continue;
    if (!slice.every((s, n) => o.pattern.stops[pos + n] === s)) continue;
    const first = lowerBound(o.trips, departMin - o.pattern.offsets[pos]);
    if (first >= o.trips.length) continue;
    lines.add(o.pattern.line);
    for (let j = first; j < Math.min(first + NEXT_DEPARTURES, o.trips.length); j += 1) {
      deps.push({ atMin: o.trips[j] + o.pattern.offsets[pos], live: false, line: o.pattern.line, headsign: o.pattern.headsign });
    }
  }
  deps.sort((a, b) => a.atMin - b.atMin);
  const names = slice.map((s) => net.stops[s].name);
  return {
    type: 'ride', mode: pattern.mode,
    lines: [...lines].sort((a, b) => a.localeCompare(b, undefined, { numeric: true })),
    headsign: pattern.headsign,
    from: placeOf(net.stops[slice[0]]), to: placeOf(net.stops[slice.at(-1)]),
    stopIds: slice.map((s) => net.stops[s].id), stopNames: names,
    departMin, arriveMin: trips[label.trip] + offsets[label.alightPos],
    stopOffsets: offsets.slice(label.boardPos, label.alightPos + 1).map((o) => o - offsets[label.boardPos]),
    departures: deps.slice(0, NEXT_DEPARTURES),
  };
};

const walkLeg = (from, to, w) => ({ type: 'walk', from, to, metres: w.metres, minutes: w.minutes, exactMin: w.exactMin, platformMin: w.platformMin });

const toJourney = (net, day, origin, destination, { label, egress }, plannedAt, pace) => {
  const chain = [];
  for (let l = label; l; l = l.from) chain.unshift(l);
  const legs = [];
  let prev = origin;
  for (const l of chain) {
    const stop = net.stops[l.stop];
    if (l.kind === 'ride') {
      const leg = rideLeg(net, day, l);
      legs.push(leg);
      prev = leg.to;
    } else {
      legs.push(walkLeg(prev, placeOf(stop), l));
      prev = legs.at(-1).to;
    }
  }
  if (egress.metres > 0) legs.push(walkLeg(prev, destination, walkOf(egress.straight, null, pace)));
  const firstRide = legs.findIndex((l) => l.type === 'ride');
  const leaveMin = Math.max(plannedAt, legs[firstRide].departMin - (firstRide > 0 ? legs[0].minutes : 0));
  const last = legs.at(-1);
  const arriveMin = last.type === 'ride' ? last.arriveMin : legs.at(-2).arriveMin + last.minutes;
  return {
    id: legs.map((l) => (l.type === 'walk' ? 'w' : `${l.mode}:${l.lines.join(',')}:${l.from.id}>${l.to.id}`)).join('|'),
    legs, leaveMin, arriveMin, totalMin: arriveMin - plannedAt,
    transfers: label.rides - 1,
    walkMetres: legs.reduce((sum, l) => sum + (l.type === 'walk' ? l.metres : 0), 0),
  };
};

/** Pareto on (arrival, transfers) within each first Ride Leg, so one fast Metro option does not hide a bus alternative. */
const choose = (candidates) => {
  const byId = new Map();
  for (const j of candidates) if (!byId.has(j.id) || j.arriveMin < byId.get(j.id).arriveMin) byId.set(j.id, j);
  const order = (a, b) => a.arriveMin - b.arriveMin || a.transfers - b.transfers || a.walkMetres - b.walkMetres;
  const first = (j) => { const r = j.legs.find((l) => l.type === 'ride'); return `${r.mode}:${r.lines}`; };
  const all = [...byId.values()].sort(order);
  const kept = all.filter((j) => !all.some((o) => o !== j && first(o) === first(j) && o.arriveMin <= j.arriveMin && o.transfers <= j.transfers && order(o, j) < 0));
  return kept.filter((j) => j.arriveMin - kept[0].arriveMin <= MAX_LATER_THAN_BEST_MIN).slice(0, MAX_JOURNEYS);
};

const transitJourneys = (net, dayKey, origin, destination, departMin, plannedAt, pace) => {
  const day = routesFor(net, dayKey);
  const egressByStop = new Map(net.near(destination.coordinates, ACCESS_MAX_METRES).map((n) => [n.stop, { stop: n.stop, metres: Math.round(n.metres), straight: n.metres }]));
  const seeds = net.near(origin.coordinates, ACCESS_MAX_METRES)
    .filter((n) => day.byStop[n.stop].length)
    .sort((a, b) => a.metres - b.metres).slice(0, MAX_ACCESS_STOPS)
    .map((n) => { const w = walkOf(n.metres, net.stops[n.stop], pace); return { stop: n.stop, pace, ...w, arr: departMin + w.minutes }; });
  const candidates = [];
  for (const seed of seeds) {
    for (const hit of raptor(net, day, seed, egressByStop)) candidates.push(toJourney(net, day, origin, destination, hit, plannedAt, pace));
  }
  return choose(candidates);
};

const walkJourney = (origin, destination, plannedAt, pace) => {
  const w = walkOf(getDistance(origin.coordinates, destination.coordinates), null, pace);
  const arriveMin = plannedAt + w.minutes;
  return { id: 'w', legs: [walkLeg(origin, destination, w)], leaveMin: plannedAt, arriveMin, totalMin: w.minutes, transfers: 0, walkMetres: w.metres };
};

/**
 * @param {object} net from buildNetwork
 * @returns {import('./journeyShape').JourneyPlan}
 */
export const plan = (net, origin, destination, when = new Date(), { paceMps = WALKING_SPEED_MPS } = {}) => {
  const { key, minutes: plannedAt } = serviceDayOf(when);
  const walk = walkJourney(origin, destination, plannedAt, paceMps);
  const base = { origin, destination, serviceDate: dashed(key), plannedAtMin: plannedAt };
  const radius = destination.kind === 'station' ? WALK_RADIUS_METRO_METRES : WALK_RADIUS_BUS_METRES;
  if (getDistance(origin.coordinates, destination.coordinates) <= radius) return { ...base, status: 'walkOnly', journeys: [walk] };

  const journeys = transitJourneys(net, key, origin, destination, plannedAt, plannedAt, paceMps);
  if (journeys.length) {
    // Walking is always an option, ranked by arrival among the rides (stable: on a tie the ride stays first).
    return { ...base, status: 'ok', journeys: [...journeys, walk].sort((a, b) => a.arriveMin - b.arriveMin) };
  }
  const tomorrow = nextKey(key);
  const planned = plannedAt - 1440;
  const next = transitJourneys(net, tomorrow, origin, destination, Math.max(0, planned), planned, paceMps);
  const nextWalk = { ...walk, arriveMin: planned + walk.totalMin, leaveMin: planned };
  const nextBase = { ...base, serviceDate: dashed(tomorrow), plannedAtMin: planned };
  // No walk-fastest shortcut here: at 03:00 walking always beats a 06:00 train, and "No service now" must still show (study §5).
  const quick = walk.totalMin < WALK_FALLBACK_MAX_MIN ? [nextWalk] : [];
  const later = [...quick, ...next].slice(0, MAX_JOURNEYS);
  return { ...nextBase, status: later.length ? 'noServiceNow' : 'noJourney', journeys: later };
};
