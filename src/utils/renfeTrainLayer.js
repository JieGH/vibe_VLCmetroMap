// The live Renfe train markers on the map (#218): polls the feed (renfeTrains), snaps each fix to its line shape and
// glides the marker between fixes with the bus marker's motion (busMarkerMotion). DOM markers, as the Metro trains; they take no
// pointer events, MapView asks `trainAt` only after a station tap found nothing, so a station is never swallowed by a train.
import { fetchRenfeTrains } from '../services/renfeLiveService';
import { withTimetableDelay } from '../services/renfeBoard';
import { loadRenfeTimetable } from '../services/stationTimetableData';
import { RENFE_COLORS } from './renfeMapLayers';
import { stepMotion, newMotion, frameDtMs } from './busMarkerMotion';
import { reducedMotion } from './reducedMotion';
import { createRenfePoller, mergeTrains, snapTrain, trainShownFor, pointAlong, trainMarkerProps, trainAtPoint } from './renfeTrains';

export const TRAIN_TAP_RADIUS_PX = 22;
const TICK_MS = 1000;
const FADED_OPACITY = 0.4;

const buildElement = () => {
  const el = document.createElement('div');
  el.className = 'renfe-train-marker';
  el.setAttribute('aria-hidden', 'true');
  el.style.cssText = 'width:28px;height:28px;overflow:visible;pointer-events:none;z-index:900;';
  el.innerHTML = '<div class="ml-vehicle-marker-inner renfe-train-disc" style="width:28px;height:28px;border-radius:50%;border:2px solid rgba(255,255,255,0.9);display:flex;align-items:center;justify-content:center;font-size:calc(10px / var(--text-zoom, 1));font-weight:800;box-sizing:border-box;position:relative"><span class="renfe-train-label"></span><span class="renfe-train-badge" hidden style="position:absolute;top:-9px;right:-14px;background:#D62828;color:#fff;border-radius:8px;padding:0 4px;font-size:calc(9px / var(--text-zoom, 1));line-height:14px"></span></div>';
  const disc = el.firstChild;
  return { el, disc, label: disc.firstChild, badge: disc.lastChild };
};

/**
 * @param {import('maplibre-gl').Map} map
 * @param {{stationLines?: string[]|null, fetchTrains?: Function, loadShapes?: () => Promise<object>, loadTimetable?: () => Promise<object>, onTrains?: (trains: object[]) => void, doc?: Document}} [o]
 * @returns {{stop: () => void, trainAt: (point: {x: number, y: number}) => object|null}}
 */
// `stationLines`: the lines of the selected Renfe station. Without them nothing is polled or drawn; the caller restarts the layer on a new selection.
// `onlyTrains(trains)` (the Journey Overlay's waited-for train, #238) shows just the trains it returns instead, on the overlay too; it needs no station.
export const startRenfeTrains = (map, { stationLines = null, onlyTrains = null, fetchTrains = fetchRenfeTrains, onTrains: onTrainsChange, loadShapes = () => import('../data/renfe/shapes.json').then((m) => m.default), loadTimetable = () => loadRenfeTimetable(Object.keys(RENFE_COLORS)), doc = globalThis.document } = {}) => {
  if (!stationLines && !onlyTrains) return { stop: () => {}, trainAt: () => null };
  let alive = true;
  let shapes = null;
  let Marker = null;
  let trains = [];
  let lastAt = null;
  let moving = false;
  let timer = null;
  let frameId = null;
  const entries = new Map(); // tripId -> { train, el, disc, label, badge, marker, lngLat, snap, motion, sig }
  let styledAt = 0;

  const cancel = () => { clearTimeout(timer); timer = null; if (frameId != null) { globalThis.cancelAnimationFrame?.(frameId); frameId = null; } };
  const schedule = () => {
    cancel();
    if (!alive || doc.hidden) return;
    if (moving && !reducedMotion() && globalThis.requestAnimationFrame) frameId = globalThis.requestAnimationFrame(() => { frameId = null; draw(); });
    else timer = setTimeout(draw, TICK_MS);
  };

  // The look of a marker changes with a poll, a fix going stale or the journey overlay: not every frame. `sig` skips the DOM writes of an unchanged look.
  const restyle = (nowMs) => {
    const hiddenByJourney = !onlyTrains && map.getContainer?.().classList.contains('journey-overlay-on');
    for (const e of entries.values()) {
      const p = trainMarkerProps(e.train, nowMs);
      const opacity = hiddenByJourney ? '0' : String(p.faded ? FADED_OPACITY : 1);
      const sig = `${p.color}|${p.darkText}|${p.label}|${p.badge}|${opacity}`;
      if (sig === e.sig) continue;
      e.sig = sig;
      e.disc.style.background = p.color;
      e.disc.style.color = p.darkText ? '#1a1a1a' : '#fff';
      e.label.textContent = p.label;
      e.badge.hidden = !p.badge;
      e.badge.textContent = p.badge;
      e.el.style.opacity = opacity;
    }
    styledAt = nowMs;
  };

  const draw = () => {
    if (!alive || doc.hidden || !shapes || !Marker) { schedule(); return; }
    const nowMs = Date.now();
    const dtMs = frameDtMs(lastAt == null ? null : nowMs - lastAt, moving);
    lastAt = nowMs;
    moving = false;
    for (const e of entries.values()) {
      let lngLat = [e.train.lon, e.train.lat];
      if (e.snap) {
        const step = stepMotion(e.motion ?? newMotion(), { depId: e.train.tripId, along: e.snap.along, held: false, kind: 'dot', stretch: null }, { nowMs, dtMs, boardAlong: Infinity, reduced: reducedMotion() });
        e.motion = step.mem;
        moving ||= step.view.moving;
        lngLat = pointAlong(shapes[e.snap.key].coords, step.view.along);
      }
      e.lngLat = lngLat;
      e.marker.setLngLat(lngLat);
    }
    if (nowMs - styledAt >= TICK_MS) restyle(nowMs);
    schedule();
  };

  const onTrains = (answer) => {
    const nowMs = Date.now();
    trains = mergeTrains(trains, answer, nowMs);
    onTrainsChange?.(trains);
    if (shapes && Marker) {
      const shown = new Map();
      const picked = onlyTrains && new Set(onlyTrains(trains).map((t) => t.tripId));
      for (const train of trains) {
        const e = entries.get(train.tripId);
        const snap = snapTrain(shapes, train, e?.snap ?? undefined);
        if (picked ? picked.has(train.tripId) : trainShownFor(train, stationLines, shapes)) shown.set(train.tripId, { train, snap });
      }
      for (const [id, e] of entries) if (!shown.has(id)) { e.marker.remove(); entries.delete(id); }
      for (const { train, snap } of shown.values()) {
        let e = entries.get(train.tripId);
        if (!e) {
          const built = buildElement();
          if (onlyTrains) built.disc.classList.add('journey-waited'); // src/index.css keeps it out of the overlay's hiding
          e = { ...built, marker: new Marker({ element: built.el, anchor: 'center' }).setLngLat([train.lon, train.lat]).addTo(map) };
          entries.set(train.tripId, e);
        }
        e.train = train;
        e.snap = snap;
      }
      restyle(nowMs);
    }
    draw();
  };

  // The feed gives no delay (#257): work it out from the predicted arrival, once, for the markers and the train panel. No timetable, trains pass unchanged.
  const timetable = Promise.resolve().then(loadTimetable).catch(() => null);
  const onAnswer = async (answer) => {
    const tt = await timetable;
    if (!alive) return;
    let trains = answer;
    try { if (tt) trains = withTimetableDelay(answer, tt); } catch { /* a malformed predicted arrival: show the trains without the worked-out delay */ }
    onTrains(trains);
  };
  const poller = createRenfePoller({ fetchTrains, onTrains: onAnswer, doc });
  Promise.all([loadShapes(), import('maplibre-gl')]).then(([s, ml]) => {
    if (!alive) return;
    shapes = s; Marker = ml.Marker;
    poller.start();
  }).catch(() => {}); // no shapes, no markers: the rest of the map is untouched
  const onVisibility = () => { if (!doc.hidden) { lastAt = null; draw(); } };
  doc.addEventListener('visibilitychange', onVisibility);

  return {
    stop: () => {
      alive = false; cancel(); poller.stop();
      doc.removeEventListener('visibilitychange', onVisibility);
      for (const e of entries.values()) e.marker.remove();
      entries.clear();
    },
    trainAt: (point) => {
      const drawn = [...entries.values()].filter((e) => e.train && e.lngLat && e.el.style.opacity !== '0')
        .map((e) => { const q = map.project(e.lngLat); return { id: e.train.tripId, x: q.x, y: q.y }; });
      const id = trainAtPoint(drawn, point, TRAIN_TAP_RADIUS_PX);
      return id ? entries.get(id).train : null;
    },
  };
};
