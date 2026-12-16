// Live Renfe train markers (#218, ADR-0020), pure parts: snapping a fix onto the line shape, what a marker shows, when a fix
// is stale, the 30 s poll that pauses while the page is hidden, and which train a tap hit. No DOM, no map.
import { CERCANIAS_RED, RENFE_DARK_TEXT_LINES, renfeLineStyle } from './renfeMapLayers';

export const POLL_MS = 30000;
export const STALE_MS = 180000; // a fix older than this fades
export const DROP_MS = 900000; // and a train not heard of for this long is taken off the map
export const DELAY_BADGE_MIN = 5;
export const SNAP_MAX_M = 200; // a fix further from every shape of its line is drawn where the feed puts it
const REGIONAL = 'Regional';
const AMBIGUOUS_M = 25; // two shapes this close to equally near are the two directions of one track
const BACK_SLACK_M = 10;

const M_LAT = 110540;
const cumulative = new WeakMap();
const lengthsOf = (coords) => {
  let c = cumulative.get(coords);
  if (!c) {
    const mLon = Math.cos((coords[0][1] * Math.PI) / 180) * 111320;
    c = [0];
    for (let i = 1; i < coords.length; i++) c.push(c[i - 1] + Math.hypot((coords[i][0] - coords[i - 1][0]) * mLon, (coords[i][1] - coords[i - 1][1]) * M_LAT));
    cumulative.set(coords, c);
  }
  return c;
};

/** The point of `coords` (lon/lat) nearest to `point`: `{ along, distance }` in metres, along the path from its start. */
export const snapToShape = (coords, point) => {
  const cum = lengthsOf(coords);
  const mLon = Math.cos((point[1] * Math.PI) / 180) * 111320;
  let best = null;
  for (let i = 0; i < coords.length - 1; i++) {
    const [ax, ay] = [(coords[i][0] - point[0]) * mLon, (coords[i][1] - point[1]) * M_LAT];
    const [dx, dy] = [(coords[i + 1][0] - coords[i][0]) * mLon, (coords[i + 1][1] - coords[i][1]) * M_LAT];
    const len2 = dx * dx + dy * dy;
    const t = len2 === 0 ? 0 : Math.max(0, Math.min(1, (-ax * dx - ay * dy) / len2));
    const distance = Math.hypot(ax + dx * t, ay + dy * t);
    if (!best || distance < best.distance) best = { distance, along: cum[i] + Math.sqrt(len2) * t };
  }
  return best;
};

/** The lon/lat `along` metres from the start of `coords` (clamped to its ends). */
export const pointAlong = (coords, along) => {
  const cum = lengthsOf(coords);
  const a = Math.max(0, Math.min(along, cum.at(-1)));
  let i = 1;
  while (i < coords.length - 1 && cum[i] < a) i++;
  const k = cum[i] === cum[i - 1] ? 0 : (a - cum[i - 1]) / (cum[i] - cum[i - 1]);
  return [coords[i - 1][0] + (coords[i][0] - coords[i - 1][0]) * k, coords[i - 1][1] + (coords[i][1] - coords[i - 1][1]) * k];
};

/**
 * Puts a train fix on the shape of its line. The two directions of a track are two shapes at the same place, so when both
 * fit, the one the train is moving forward on wins (its last `prev` along does not go back), else the nearer one.
 * @param {Record<string, {line: string, coords: number[][]}>} shapes
 * @param {{line: string|null, lat: number, lon: number}} train
 * @param {{key: string, along: number}} [prev] where this trip was snapped last time
 * @returns {{key: string, along: number}|null} null when no shape of the line is within SNAP_MAX_M
 */
export const snapTrain = (shapes, train, prev) => {
  const own = Object.entries(shapes).filter(([, s]) => train.line === REGIONAL || s.line === train.line);
  const hits = own.map(([key, s]) => ({ key, ...snapToShape(s.coords, [train.lon, train.lat]) })).filter((h) => h.distance <= SNAP_MAX_M);
  if (!hits.length) return null;
  const nearest = Math.min(...hits.map((h) => h.distance));
  const close = hits.filter((h) => h.distance <= nearest + AMBIGUOUS_M);
  const forward = prev && close.filter((h) => h.along >= (h.key === prev.key ? prev.along - BACK_SLACK_M : prev.along));
  const pool = forward?.length ? forward : close;
  const { key, along } = (prev && pool.find((h) => h.key === prev.key)) ?? pool.reduce((a, b) => (b.distance < a.distance ? b : a));
  return { key, along };
};

/**
 * Whether a train shows while a Renfe station is selected: its line is one of the station's lines. A Regional train has no line of
 * its own, so it shows when any shape within the snap tie window of it belongs to one of them, whichever shape wins the snap
 * (on a shared trunk the nearest shape may be another line's). Without a station nothing shows.
 * @param {{line: string|null, lat: number, lon: number}} train
 * @param {string[]|null} stationLines
 * @param {Record<string, {line: string, coords: number[][]}>|null} shapes
 */
export const trainShownFor = (train, stationLines, shapes) => {
  if (!stationLines) return false;
  if (train.line !== REGIONAL) return stationLines.includes(train.line);
  const hits = Object.values(shapes ?? {}).map((s) => ({ line: s.line, d: snapToShape(s.coords, [train.lon, train.lat]).distance })).filter((h) => h.d <= SNAP_MAX_M);
  const nearest = Math.min(...hits.map((h) => h.d));
  return hits.some((h) => h.d <= nearest + AMBIGUOUS_M && stationLines.includes(h.line));
};

/** Whole minutes of delay, as the board rows show them; the badge and the panel both read this. */
export const delayMinutes = (delaySec) => Math.max(0, Math.round((delaySec ?? 0) / 60));
/** What one marker shows. `faded`: its fix is older than STALE_MS, which also covers a feed that stopped answering. */
export const trainMarkerProps = (train, nowMs) => {
  const regional = train.line === REGIONAL;
  const line = regional ? null : train.line;
  const delayMin = delayMinutes(train.delaySec);
  return {
    label: regional ? 'R' : (line ?? 'C'),
    color: regional ? CERCANIAS_RED : renfeLineStyle(line).background,
    darkText: RENFE_DARK_TEXT_LINES.has(line),
    badge: delayMin >= DELAY_BADGE_MIN ? `+${delayMin}` : '',
    faded: nowMs - train.ts > STALE_MS,
  };
};

/** Keeps the last good answer: an empty one means the feed failed (fetchRenfeTrains gives [] then), so the old fixes age and fade. */
export const mergeTrains = (previous, answer, nowMs) => {
  const fresh = answer.length ? answer : previous;
  return fresh.filter((t) => nowMs - t.ts < DROP_MS);
};

/**
 * Polls `fetchTrains` every POLL_MS while the page is visible. Hidden: no timer and no request; visible again: one fetch at once.
 * @param {{fetchTrains: () => Promise<object[]>, onTrains: (trains: object[]) => void, doc?: Document, intervalMs?: number}} o
 * @returns {{start: () => void, stop: () => void}}
 */
export const createRenfePoller = ({ fetchTrains, onTrains, doc = globalThis.document, intervalMs = POLL_MS }) => {
  let timer = null;
  let alive = false;
  const load = () => { fetchTrains().then((t) => alive && onTrains(t), () => alive && onTrains([])); };
  const run = () => { if (alive && !doc.hidden && timer == null) { load(); timer = setInterval(load, intervalMs); } };
  const pause = () => { clearInterval(timer); timer = null; };
  const onVisibility = () => (doc.hidden ? pause() : run());
  return {
    start: () => { if (alive) return; alive = true; doc.addEventListener('visibilitychange', onVisibility); run(); },
    stop: () => { alive = false; pause(); doc.removeEventListener('visibilitychange', onVisibility); },
  };
};

/** The train nearest to a tap within `radiusPx`, from where each is drawn on screen. `drawn`: [{ id, x, y }]. */
export const trainAtPoint = (drawn, point, radiusPx) => {
  let best = null;
  for (const d of drawn) {
    const dist = Math.hypot(d.x - point.x, d.y - point.y);
    if (dist <= radiusPx && (!best || dist < best.dist)) best = { id: d.id, dist };
  }
  return best?.id ?? null;
};
