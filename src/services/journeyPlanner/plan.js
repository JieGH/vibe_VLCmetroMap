// Journey router (#171): RAPTOR over the network from buildNetwork, at most 3 rides (2 Transfers).
// Pure: no loading, no clock. Output follows journeyShape.js.
import { getDistance } from '../../utils/geoUtils';
import { WALKING_SPEED_MPS } from '../../utils/walking';
import { WALK_RADIUS_BUS_METRES, WALK_RADIUS_METRO_METRES } from '../../utils/walkRadius';
import { serviceDayOf } from '../stationTimetable';
import { dateOfKey, keyOf, servicesOnDay } from '../../utils/dayKey';
import { DETOUR } from './walkPace';
import { isStationMode, networkOf } from './legMode';
import { firstTrainNumber } from '../../utils/renfeTrainNumber';
import { compareJourneys, journeyScore, sameStopMin, tightCost, walkCost } from './journeyScore';

const MAX_RIDES = 3;
export const ACCESS_MAX_METRES = 800;
const TRANSFER_MAX_METRES = 400;
const WIDER_REACHES = [2500, 5000]; // first/last walk reach tried in turn when the 800 m pass finds no ride (#246, ADR-0023)
const NEXT_DEPARTURES = 4;
const WALK_FALLBACK_MAX_MIN = 45;
const WALK_LONG_MAX_MIN = 120;
const MAX_JOURNEYS = 5;
export const MAX_LATER_THAN_BEST_MIN = 20; // drop Journeys arriving this much after the earliest one
const MAX_ACCESS_STOPS = 12; // one RAPTOR run per access stop, so a bus 32 option is not hidden by a faster Metro one

const dashed = (key) => `${key.slice(0, 4)}-${key.slice(4, 6)}-${key.slice(6, 8)}`;
// MetroBus's bundled calendar (#204) has a build week of dates, then a service list per weekday.
const nextKey = (key) => { const d = dateOfKey(key); d.setDate(d.getDate() + 1); return keyOf(d); };

const lowerBound = (arr, x) => {
  let lo = 0;
  let hi = arr.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (arr[mid] < x) lo = mid + 1; else hi = mid;
  }
  return lo;
};

/** Walk metres: the graph distance when the caller has one, else the straight line x DETOUR. */
const metresOf = (straight, real) => Math.round(real ?? straight * DETOUR);

const walkOf = (metres, toStop, pace) => {
  const platformMin = sameStopMin(toStop);
  return { metres, platformMin, minutes: Math.ceil(metres / pace / 60) + platformMin, exactMin: metres / pace / 60 + platformMin };
};

const placeOf = (stop) => ({ kind: isStationMode(stop.mode) ? 'station' : 'busStop', id: stop.id, name: stop.name, coordinates: stop.coordinates, ...(networkOf(stop) && { network: networkOf(stop) }) });

/** The day's runnable routes (one per pattern with trips) and, per stop, where each route calls. Cached per day. */
const routesFor = (net, dayKey) => {
  if (net.dayRoutes.has(dayKey)) return net.dayRoutes.get(dayKey);
  const off = net.cancelledToday?.key === dayKey ? net.cancelledToday.numbers : null; // a Renfe cancellation holds for today's Service Day only (ADR-0025)
  const routes = [];
  const byStop = net.stops.map(() => []);
  for (const p of net.patterns) {
    const runs = []; // [start minute, service id, train number (Renfe)]
    const cancelledRuns = []; // [start minute, train number] of Cancelled Trains: never ridden, only listed
    for (const sid of servicesOnDay(net.calendars[p.mode], dayKey)) {
      let t = 0;
      (p.starts[sid]?.[p.idx] || []).forEach((delta, k) => {
        t += delta;
        const number = p.numbers?.[sid]?.[p.idx]?.[k];
        if (off && number?.split('|').some((n) => off.has(n))) cancelledRuns.push([t, number]);
        else runs.push([t, sid, number]);
      });
    }
    if (!runs.length && !cancelledRuns.length) continue;
    runs.sort((a, b) => a[0] - b[0]);
    p.stops.forEach((s, pos) => byStop[s].push([routes.length, pos]));
    routes.push({ pattern: p, trips: runs.map((r) => r[0]), services: runs.map((r) => r[1]), numbers: runs.map((r) => r[2]), cancelledRuns });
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
        .map((n) => ({ stop: n.stop, ...walkOf(metresOf(n.metres, net.transferMetres(stop, n.stop)), net.stops[n.stop], pace), shared: net.isSharedPair(stop, n.stop) }))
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
          const ready = arr + sameStopMin(net.stops[s]);
          if (!best[s] || ready < best[s].ready) {
            best[s] = { kind: 'ride', rides: k, arr, ready, route: r, trip, boardPos, alightPos: i, from: boardLabel, stop: s };
            improved.add(s);
          }
        }
        const here = snap[s];
        if (here && i < stops.length - 1 && (trip < 0 || here.ready <= trips[trip] + offsets[i])) {
          const j = lowerBound(trips, here.ready - offsets[i]);
          // `<=`: the same trip catchable further along is boarded there, so a Journey does not ride past a stop and come back on the bus. moveTransfers has the last word.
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

/**
 * Direct rides from every access stop: per route, the best-score and the earliest-arrival (board, alight) pair. RAPTOR runs
 * from a few seeds and keeps the earliest label per stop, so it can miss the farther stop that catches the earlier vehicle.
 */
const directScan = (day, accessAt, egressByStop, pace) => {
  const hits = [];
  day.routes.forEach(({ pattern: { stops, offsets }, trips }, route) => {
    const ends = stops.flatMap((s, pos) => {
      const egress = egressByStop.get(s);
      if (!egress) return [];
      const walks = Math.round(egress.straight) > 0; // else toJourney adds no final walk
      return [{ pos, egress, minutes: walks ? walkOf(egress.metres, null, pace).minutes : 0, metres: walks ? egress.metres : 0 }];
    });
    if (!ends.length) return;
    let best = null;
    let earliest = null;
    for (let i = 0; i < ends.at(-1).pos; i += 1) {
      const access = accessAt.get(stops[i]);
      if (!access) continue;
      const trip = lowerBound(trips, access.arr - offsets[i]);
      if (trip >= trips.length) continue;
      for (const { pos, egress, minutes, metres } of ends) {
        if (pos <= i || stops[pos] === stops[i]) continue; // a loop Line back to the boarding stop is no ride
        const arriveMin = trips[trip] + offsets[pos] + minutes;
        const score = arriveMin + walkCost(access.metres + metres);
        const pair = { arriveMin, score, trip, boardPos: i, alightPos: pos, access, egress };
        if (!best || score < best.score || (score === best.score && arriveMin < best.arriveMin)) best = pair;
        if (!earliest || arriveMin < earliest.arriveMin || (arriveMin === earliest.arriveMin && score < earliest.score)) earliest = pair;
      }
    }
    for (const { trip, boardPos, alightPos, access, egress } of new Set([best, earliest].filter(Boolean))) {
      hits.push({ egress, label: { kind: 'ride', rides: 1, arr: trips[trip] + offsets[alightPos], route, trip, boardPos, alightPos, from: access, stop: stops[alightPos] } });
    }
  });
  return hits;
};

const rideLeg = (net, day, label) => {
  const { pattern, trips } = day.routes[label.route];
  const { stops, offsets } = pattern;
  const slice = stops.slice(label.boardPos, label.alightPos + 1);
  const departMin = trips[label.trip] + offsets[label.boardPos];
  // shortcut: EMT calendars overlap (L6, L10, L12, L32, L60, L62, L73), so one vehicle appears under two service ids, also as a
  // variant a few minutes off. Same line, headsign and start minute under another service id = one vehicle. The data keeps both: fix in the build when EMT's feed says which is valid.
  const vehicles = [];
  const lines = new Set();
  const cancelled = new Map(); // by number and minute: Cancelled Trains the user could have caught, listed to explain the change (#288)
  for (const [r, pos] of day.byStop[slice[0]]) {
    const o = day.routes[r];
    const { line, headsign } = o.pattern;
    if (o.pattern.mode !== pattern.mode) continue;
    if (!slice.every((s, n) => o.pattern.stops[pos + n] === s)) continue;
    for (const [start, number] of o.cancelledRuns) {
      const atMin = start + o.pattern.offsets[pos];
      if (atMin >= label.from.arr) cancelled.set(`${number}-${atMin}`, { atMin, live: false, cancelled: true, line, headsign, number: firstTrainNumber(number) });
    }
    const first = lowerBound(o.trips, departMin - o.pattern.offsets[pos]);
    if (first >= o.trips.length) continue;
    lines.add(line);
    const own = new Set();
    for (let j = first; j < o.trips.length && own.size <= NEXT_DEPARTURES; j += 1) {
      const [start, service] = [o.trips[j], o.services[j]];
      let v = vehicles.find((x) => x.d.line === line && x.d.headsign === headsign && x.start === start && !x.services.includes(service));
      if (!v) vehicles.push(v = { start, services: [] });
      v.services.push(service);
      const number = firstTrainNumber(o.numbers[j]);
      if (!v.d || o.pattern === pattern) v.d = { atMin: start + o.pattern.offsets[pos], live: false, line, headsign, ...(number && { number }) }; // the planned variant wins
      own.add(v);
    }
  }
  const all = vehicles.map((v) => v.d).sort((x, y) => x.atMin - y.atMin); // one more than listed (the loop above): it tells a cut list from the end of the day
  const kept = all.slice(0, NEXT_DEPARTURES);
  const listEnds = all.length <= NEXT_DEPARTURES;
  const until = listEnds ? Infinity : kept.at(-1).atMin;
  const names = slice.map((s) => net.stops[s].name);
  return {
    type: 'ride', mode: pattern.mode,
    lines: [...lines].sort((a, b) => a.localeCompare(b, undefined, { numeric: true })),
    headsign: pattern.headsign,
    from: placeOf(net.stops[slice[0]]), to: placeOf(net.stops[slice.at(-1)]),
    stopIds: slice.map((s) => net.stops[s].id), stopNames: names,
    departMin, departLine: pattern.line, departHeadsign: pattern.headsign, arriveMin: trips[label.trip] + offsets[label.alightPos],
    stopOffsets: offsets.slice(label.boardPos, label.alightPos + 1).map((o) => o - offsets[label.boardPos]),
    listEnds, // the list runs to the end of the service day, so a Leg past its last row has no service left
    departures: [...kept, ...[...cancelled.values()].filter((d) => d.atMin <= until)].sort((x, y) => x.atMin - y.atMin),
  };
};

const walkLeg = (from, to, w) => ({ type: 'walk', from, to, metres: w.metres, plannedMetres: w.metres, minutes: w.minutes, exactMin: w.exactMin, platformMin: w.platformMin });

/** The labels from the access walk to the last ride. */
const chainOf = (label) => {
  const chain = [];
  for (let l = label; l; l = l.from) chain.unshift(l);
  return chain;
};

const toJourney = (net, day, origin, destination, { label, egress }, plannedAt, pace) => {
  const chain = chainOf(label);
  const legs = [];
  let prev = origin;
  for (const l of chain) {
    const stop = net.stops[l.stop];
    if (l.kind === 'ride') {
      const leg = rideLeg(net, day, l);
      legs.push(leg);
      prev = leg.to;
    } else if (!l.shared) { // a Shared Stop change has no Walk Leg
      legs.push(walkLeg(prev, placeOf(stop), l));
      prev = legs.at(-1).to;
    }
  }
  if (Math.round(egress.straight) > 0) legs.push(walkLeg(prev, destination, walkOf(egress.metres, null, pace)));
  const firstRide = legs.findIndex((l) => l.type === 'ride');
  const leaveMin = Math.max(plannedAt, legs[firstRide].departMin - (firstRide > 0 ? legs[0].minutes : 0));
  const last = legs.at(-1);
  const arriveMin = last.type === 'ride' ? last.arriveMin : legs.at(-2).arriveMin + last.minutes;
  return {
    id: legs.map((l) => (l.type === 'walk' ? 'w' : `${l.mode}:${l.lines.join(',')}:${l.from.id}>${l.to.id}`)).join('|'),
    legs, leaveMin, arriveMin, totalMin: arriveMin - plannedAt,
    transfers: legs.filter((l) => l.type === 'ride').length - 1,
    walkMetres: legs.reduce((sum, l) => sum + (l.type === 'walk' ? l.metres : 0), 0),
  };
};

/**
 * Cuts a needless start: when a later ride passes a stop the user can walk to in time for that same vehicle, board it there
 * and drop everything before. Never a worse arrival. Looks only past the boarding stop, so bus 32 to a Metro further on stays.
 * @param {Map<number, object>} accessAt stop -> its access label
 */
const walkStraightTo = (day, label, accessAt) => {
  const chain = chainOf(label);
  const firstRide = chain.findIndex((l) => l.kind === 'ride');
  for (let k = chain.length - 1; k > firstRide; k -= 1) {
    const ride = chain[k];
    if (ride.kind !== 'ride') continue;
    const { pattern, trips } = day.routes[ride.route];
    let best = null;
    for (let i = ride.boardPos; i < ride.alightPos; i += 1) {
      const access = accessAt.get(pattern.stops[i]);
      if (access && access.arr <= trips[ride.trip] + pattern.offsets[i] && !(best?.access.arr <= access.arr)) best = { i, access };
    }
    if (best) return chain.slice(k + 1).reduce((from, l) => ({ ...l, from }), { ...ride, boardPos: best.i, from: best.access });
  }
  return label;
};

/**
 * True when a ride goes past a stop and the next one comes back near it, although the rider could have changed there on foot: some
 * walk between the two is in time for that same vehicle, and its minutes plus its walk cost are less than staying aboard until that
 * call (out, change, wait and back) plus the walk cost of the change. Rides further apart need no check: RAPTOR would have dropped the one between.
 */
const ridesOutAndBack = (net, day, rides, walks, pace) => rides.slice(1).some((late, n) => {
  const early = rides[n];
  const a = day.routes[early.route];
  const b = day.routes[late.route];
  const changeCost = walkCost(walks[n]?.metres ?? 0);
  const calls = new Map(); // stop -> when the next ride calls there
  for (let pos = late.boardPos + 1; pos <= late.alightPos; pos += 1) calls.set(b.pattern.stops[pos], b.trips[late.trip] + b.pattern.offsets[pos]);
  return a.pattern.stops.slice(early.boardPos, early.alightPos).some((stop, i) => footpathsOf(net, stop, pace).some((w) => {
    if (!calls.has(w.stop)) return false;
    const aboard = calls.get(w.stop) - a.trips[early.trip] - a.pattern.offsets[early.boardPos + i];
    return w.minutes <= aboard && w.minutes + walkCost(w.metres) < aboard + changeCost;
  }));
});

/**
 * The best place to change between two fixed vehicles, rides[n - 1] and rides[n]: least walking and tightness, then most slack.
 * The wait is free: the total is the same everywhere, so charging it would only reward riding past and back.
 */
const bestTransfer = (net, day, rides, walks, n, pace) => {
  const [ride, next] = [rides[n - 1], rides[n]];
  const a = day.routes[ride.route];
  const b = day.routes[next.route];
  const start = a.pattern.stops[ride.boardPos];
  const end = b.pattern.stops[next.alightPos];
  const boardings = new Map(); // stop -> its last position before the end: a loop Line's later pass leaves more slack
  for (let pos = 0; pos < next.alightPos; pos += 1) {
    const s = b.pattern.stops[pos];
    if (s !== end) boardings.set(s, pos);
  }
  let best = null;
  const tryPair = (alightPos, boardPos, walk) => {
    const minutes = walk ? walk.minutes : sameStopMin(net.stops[a.pattern.stops[alightPos]]);
    const slack = b.trips[next.trip] + b.pattern.offsets[boardPos] - a.trips[ride.trip] - a.pattern.offsets[alightPos] - minutes;
    if (slack < 0) return;
    const cost = walkCost(walk ? walk.metres : 0) + tightCost(slack);
    if (best && !(cost < best.cost || (cost === best.cost && slack > best.slack))) return;
    const moved = [...rides.slice(0, n - 1), { ...ride, alightPos }, { ...next, boardPos }, ...rides.slice(n + 1)];
    if (best && ridesOutAndBack(net, day, moved, [...walks.slice(0, n - 1), walk, ...walks.slice(n)], pace)) return;
    best = { cost, slack, alightPos, boardPos, walk };
  };
  tryPair(ride.alightPos, next.boardPos, walks[n - 1]); // first, and always allowed: it stays when nothing is better
  for (let pos = ride.boardPos + 1; pos < a.pattern.stops.length; pos += 1) {
    const s = a.pattern.stops[pos];
    if (s === start) continue; // a loop Line back to the boarding stop is no ride
    if (boardings.has(s)) tryPair(pos, boardings.get(s), null);
    for (const f of footpathsOf(net, s, pace)) if (boardings.has(f.stop)) tryPair(pos, boardings.get(f.stop), f);
  }
  return best;
};

/** Moves each Transfer to its best stops, the first one first. The vehicles and the arrival stay. */
const moveTransfers = (net, day, label, pace) => {
  const chain = chainOf(label);
  const rides = chain.filter((l) => l.kind === 'ride');
  const firstRide = chain.indexOf(rides[0]);
  const walks = rides.slice(1).map((r) => { const l = chain[chain.indexOf(r) - 1]; return l.kind === 'walk' ? l : null; }); // walks[n - 1] leads to rides[n]
  for (let n = 1; n < rides.length; n += 1) {
    const t = bestTransfer(net, day, rides, walks, n, pace);
    const { pattern, trips } = day.routes[rides[n - 1].route];
    rides[n - 1] = { ...rides[n - 1], alightPos: t.alightPos, stop: pattern.stops[t.alightPos], arr: trips[rides[n - 1].trip] + pattern.offsets[t.alightPos] };
    rides[n] = { ...rides[n], boardPos: t.boardPos };
    walks[n - 1] = t.walk;
  }
  const moved = rides.flatMap((r, n) => (walks[n - 1] ? [{ ...walks[n - 1], kind: 'walk' }, r] : [r]));
  return [...chain.slice(0, firstRide), ...moved].reduce((from, l) => ({ ...l, from }), null);
};

/**
 * Up to 5 Journeys in score order. The lowest score, the best direct ride (when faster than walking) and the earliest
 * arrival always stay; dominated ones only fill spare slots, when they start on other Lines (bus 32 beside Metro 5/7, #171).
 */
const choose = (candidates, walkArriveMin) => {
  const byId = new Map();
  for (const j of candidates) {
    const same = byId.get(j.id);
    if (!same || j.arriveMin < same.arriveMin || (j.arriveMin === same.arriveMin && journeyScore(j) < journeyScore(same))) byId.set(j.id, j);
  }
  const earliest = Math.min(...[...byId.values()].map((j) => j.arriveMin));
  const all = [...byId.values()].filter((j) => j.arriveMin - earliest <= MAX_LATER_THAN_BEST_MIN).sort(compareJourneys);
  const noWorse = (a, b) => a.arriveMin <= b.arriveMin && a.transfers <= b.transfers && a.walkMetres <= b.walkMetres;
  const dominated = (j) => all.some((o) => noWorse(o, j) && !noWorse(j, o));
  const firstLines = (j) => { const r = j.legs.find((l) => l.type === 'ride'); return r.lines.map((line) => `${r.mode}:${line}`); };
  const reserved = [all[0], all.find((j) => j.transfers === 0 && j.arriveMin < walkArriveMin), all.find((j) => j.arriveMin === earliest)];
  const kept = new Set(reserved.filter(Boolean));
  for (const j of all) if (kept.size < MAX_JOURNEYS && !kept.has(j) && !dominated(j)) kept.add(j);
  const used = new Set([...kept].flatMap(firstLines));
  for (const j of all) {
    if (kept.size >= MAX_JOURNEYS) break;
    const lines = firstLines(j);
    if (lines.some((line) => used.has(line))) continue; // also every kept one
    kept.add(j);
    lines.forEach((line) => used.add(line));
  }
  return all.filter((j) => kept.has(j));
};

const transitJourneys = (net, dayKey, origin, destination, departMin, plannedAt, pace, walks, walkArriveMin, reach) => {
  const day = routesFor(net, dayKey);
  const egressByStop = new Map(net.near(destination.coordinates, reach).map((n) => [n.stop, { stop: n.stop, straight: n.metres, metres: metresOf(n.metres, walks?.egress?.get(n.stop)) }]));
  const near = net.near(origin.coordinates, reach);
  // Past the nearest 12, a stop still seeds when it is the nearest boardable one of some route: bus 4 westbound was the 21st stop.
  const seen = new Set();
  const access = near
    .filter((n) => day.byStop[n.stop].length)
    .sort((a, b) => a.metres - b.metres)
    .map((n) => { const w = walkOf(metresOf(n.metres, walks?.access?.get(n.stop)), net.stops[n.stop], pace); return { kind: 'access', stop: n.stop, pace, ...w, arr: departMin + w.minutes }; });
  const accessAt = new Map(access.map((a) => [a.stop, a]));
  const seeds = access.filter(({ stop }, rank) => {
    const fresh = day.byStop[stop].filter(([r, pos]) => pos < day.routes[r].pattern.stops.length - 1 && !seen.has(r));
    fresh.forEach(([r]) => seen.add(r));
    return rank < MAX_ACCESS_STOPS || fresh.length > 0;
  });
  const hits = [...seeds.flatMap((seed) => raptor(net, day, seed, egressByStop)), ...directScan(day, accessAt, egressByStop, pace)];
  const candidates = hits.map((hit) => toJourney(net, day, origin, destination, { ...hit, label: moveTransfers(net, day, walkStraightTo(day, hit.label, accessAt), pace) }, plannedAt, pace))
    .filter((j) => j.legs.every((l) => l.from.coordinates && l.to.coordinates)); // a timetable stop with no place (2313) cannot be drawn or followed
  return choose(candidates, walkArriveMin);
};

// shortcut: stops past the walk graph cap get straight line x DETOUR, no street route; upgrade when a field walk of 2.5 km+ proves far off.
/** First reach (800 m, then the wider ones) that finds a Ride; `beaten` when a wider pass found only rides slower than walking. */
const transitWithFallback = (net, dayKey, origin, destination, departMin, plannedAt, pace, walks, walkArriveMin = Infinity, reaches = [ACCESS_MAX_METRES, ...WIDER_REACHES]) => {
  let beaten = false;
  for (const reach of reaches) {
    const found = transitJourneys(net, dayKey, origin, destination, departMin, plannedAt, pace, walks, walkArriveMin, reach);
    // A wider pass rescues a failed plan: a ride slower than walking is no rescue (03:00 must still say "No service now").
    const journeys = reach === ACCESS_MAX_METRES ? found : found.filter((j) => j.arriveMin < walkArriveMin);
    if (journeys.length) return { journeys, beaten };
    beaten ||= found.length > 0;
  }
  return { journeys: [], beaten };
};

/** Why no Journey exists, or undefined: an end with no stop within the widest reach, else an end whose stops within 800 m are all regional-only. */
// Precedence: "no stop within 5 km" first (naming where the nearest is), because a regional-only station 20 km away would misread as "here"; Origin before Destination.
const noJourneyReason = (net, origin, destination) => {
  const nearest = (place) => net.stops.reduce((best, stop) => {
    const metres = stop.coordinates ? getDistance(place.coordinates, stop.coordinates) : Infinity;
    return metres < best.metres ? { stop, metres } : best;
  }, { metres: Infinity });
  const ends = [nearest(origin), nearest(destination)];
  const far = ends.find((n) => n.metres > Math.max(...WIDER_REACHES));
  if (far) return { kind: 'noStopNear', name: far.stop.name, metres: Math.round(far.metres) };
  // Every stop in walking reach must be regional-only: a bus stop 300 m away means the cause is something else (#248 review).
  const regionalOnly = (place) => { const near = net.near(place.coordinates, ACCESS_MAX_METRES); return near.length > 0 && near.every((n) => net.isRegionalOnly(n.stop)); };
  if (regionalOnly(origin) || regionalOnly(destination)) return { kind: 'regionalOnly' };
  return undefined;
};

const walkJourney = (origin, destination, plannedAt, pace, direct) => {
  const w = walkOf(metresOf(getDistance(origin.coordinates, destination.coordinates), direct), null, pace);
  const arriveMin = plannedAt + w.minutes;
  return { id: 'w', legs: [walkLeg(origin, destination, w)], leaveMin: plannedAt, arriveMin, totalMin: w.minutes, transfers: 0, walkMetres: w.metres };
};

/**
 * @param {object} net from buildNetwork
 * @param {{ cancelled?: Set<string>, walks?: { access: Map<number, number>, egress: Map<number, number>, direct: number | null } }} [options]
 *   `cancelled`: numbers of today's Cancelled Trains (cancelledTrainNumbers), left out of today's rides; tomorrow's trains of the same number stay.
 *   `walks`: real walking metres from the Origin to stops (access), from stops to the Destination (egress) and
 *   Origin to Destination (direct); any missing value falls back to the straight line x DETOUR.
 * @returns {import('./journeyShape').JourneyPlan}
 */
export const plan = (net, origin, destination, when = new Date(), { paceMps = WALKING_SPEED_MPS, walks, cancelled } = {}) => {
  const { key, minutes: plannedAt } = serviceDayOf(when);
  // With cancellations the day's routes are rebuilt on a copy of the network, so the shared cache never holds them.
  if (cancelled?.size) net = { ...net, dayRoutes: new Map(), cancelledToday: { key, numbers: cancelled } };
  const walk = walkJourney(origin, destination, plannedAt, paceMps, walks?.direct);
  const base = { origin, destination, serviceDate: dashed(key), plannedAtMin: plannedAt };
  const radius = destination.kind === 'station' ? WALK_RADIUS_METRO_METRES : WALK_RADIUS_BUS_METRES;
  if (getDistance(origin.coordinates, destination.coordinates) <= radius) return { ...base, status: 'walkOnly', journeys: [walk] };

  const { journeys, beaten } = transitWithFallback(net, key, origin, destination, plannedAt, plannedAt, paceMps, walks, walk.arriveMin);
  if (journeys.length) {
    // Walking is always an option, ranked by score among the rides.
    return { ...base, status: 'ok', journeys: [...journeys, walk].sort(compareJourneys) };
  }
  const tomorrow = nextKey(key);
  const planned = plannedAt - 1440;
  // Walking beat today's wider rides: tomorrow keeps the 800 m reach, so the plan stays as before #246 instead of "No service now".
  const { journeys: next } = transitWithFallback(net, tomorrow, origin, destination, Math.max(0, planned), planned, paceMps, walks, Infinity, beaten ? [ACCESS_MAX_METRES] : undefined);
  // No ride today or tomorrow: a 45 to 120 min walk is the answer. 'walkOnly' already renders as one walking Journey, so no new status.
  // Only here, after the next-day pass, so at 03:00 a ride tomorrow still gives "No service now" (#247).
  if (!next.length && walk.totalMin >= WALK_FALLBACK_MAX_MIN && walk.totalMin <= WALK_LONG_MAX_MIN) return { ...base, status: 'walkOnly', journeys: [walk] };
  const nextWalk = { ...walk, arriveMin: planned + walk.totalMin, leaveMin: planned };
  const nextBase = { ...base, serviceDate: dashed(tomorrow), plannedAtMin: planned };
  // No walk-fastest shortcut here: at 03:00 walking always beats a 06:00 train, and "No service now" must still show (study §5).
  const quick = walk.totalMin <= WALK_LONG_MAX_MIN ? [nextWalk] : []; // no ride today: walks up to 120 min show (#247, decision 4)
  const later = [...quick, ...next];
  if (later.length) return { ...nextBase, status: 'noServiceNow', journeys: later };
  const reason = noJourneyReason(net, origin, destination);
  return { ...nextBase, status: 'noJourney', journeys: later, ...(reason && { reason }) };
};
