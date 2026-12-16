// The live Renfe train markers on the map (#218), behind ?renfe=1: polls the feed (renfeTrains), snaps each fix to its line shape and
// glides the marker between fixes with the bus marker's motion (busMarkerMotion). DOM markers, as the Metro trains; they take no
// pointer events, MapView asks `trainAt` only after a station tap found nothing, so a station is never swallowed by a train.
import { fetchRenfeTrains } from '../services/renfeLiveService';
import { stepMotion, newMotion, frameDtMs } from './busMarkerMotion';
import { renfeOn } from './renfeMapLayers';
import { createRenfePoller, mergeTrains, snapTrain, pointAlong, trainMarkerProps, trainAtPoint } from './renfeTrains';

export const TRAIN_TAP_RADIUS_PX = 22;
const TICK_MS = 1000;
const FADED_OPACITY = 0.4;
const reducedMotion = () => { try { return Boolean(globalThis.matchMedia?.('(prefers-reduced-motion: reduce)').matches); } catch { return false; } };

const buildElement = () => {
  const el = document.createElement('div');
  el.className = 'renfe-train-marker';
  el.style.cssText = 'width:28px;height:28px;overflow:visible;pointer-events:none;z-index:900;';
  el.innerHTML = '<div class="ml-vehicle-marker-inner renfe-train-disc" style="width:28px;height:28px;border-radius:50%;border:2px solid rgba(255,255,255,0.9);display:flex;align-items:center;justify-content:center;font-size:10px;font-weight:800;box-sizing:border-box;position:relative"><span class="renfe-train-label"></span><span class="renfe-train-badge" hidden style="position:absolute;top:-9px;right:-14px;background:#D62828;color:#fff;border-radius:8px;padding:0 4px;font-size:9px;line-height:14px"></span></div>';
  return el;
};

/**
 * @param {import('maplibre-gl').Map} map
 * @param {{enabled?: boolean, fetchTrains?: Function, loadShapes?: () => Promise<object>, onTrains?: Function, doc?: Document}} [o]
 * @returns {{stop: () => void, trainAt: (point: {x: number, y: number}) => object|null}}
 */
export const startRenfeTrains = (map, { enabled = renfeOn(), fetchTrains = fetchRenfeTrains, loadShapes = () => import('../data/renfe/shapes.json').then((m) => m.default), doc = globalThis.document } = {}) => {
  if (!enabled) return { stop: () => {}, trainAt: () => null };
  let alive = true;
  let shapes = null;
  let Marker = null;
  let trains = [];
  let lastAt = null;
  let moving = false;
  let timer = null;
  let frameId = null;
  const entries = new Map(); // tripId -> { train, el, marker, lngLat }
  const snaps = new Map(); // tripId -> where the trip sits on its shape
  const motions = new Map(); // tripId -> its glide memory

  const cancel = () => { clearTimeout(timer); timer = null; if (frameId != null) { globalThis.cancelAnimationFrame?.(frameId); frameId = null; } };
  const schedule = () => {
    cancel();
    if (!alive || doc.hidden) return;
    if (moving && !reducedMotion() && globalThis.requestAnimationFrame) frameId = globalThis.requestAnimationFrame(() => { frameId = null; draw(); });
    else timer = setTimeout(draw, TICK_MS);
  };

  const draw = () => {
    if (!alive || doc.hidden || !shapes || !Marker) { schedule(); return; }
    const nowMs = Date.now();
    const dtMs = frameDtMs(lastAt == null ? null : nowMs - lastAt, moving);
    lastAt = nowMs;
    const hiddenByJourney = map.getContainer?.().classList.contains('journey-overlay-on');
    const ids = new Set(trains.map((t) => t.tripId));
    for (const [id, e] of entries) if (!ids.has(id)) { e.marker.remove(); entries.delete(id); snaps.delete(id); motions.delete(id); }
    moving = false;
    for (const train of trains) {
      let e = entries.get(train.tripId);
      if (!e) {
        const el = buildElement();
        e = { el, marker: new Marker({ element: el, anchor: 'center' }).setLngLat([train.lon, train.lat]).addTo(map) };
        entries.set(train.tripId, e);
      }
      e.train = train;
      let lngLat = [train.lon, train.lat];
      const snap = snaps.get(train.tripId);
      if (snap) {
        const step = stepMotion(motions.get(train.tripId) ?? newMotion(), { depId: train.tripId, along: snap.along, held: false, kind: 'dot', stretch: null }, { nowMs, dtMs, boardAlong: Infinity, reduced: reducedMotion() });
        motions.set(train.tripId, step.mem);
        moving ||= step.view.moving;
        lngLat = pointAlong(shapes[snap.key].coords, step.view.along);
      }
      e.lngLat = lngLat;
      e.marker.setLngLat(lngLat);
      const p = trainMarkerProps(train, nowMs);
      const disc = e.el.firstChild;
      disc.style.background = p.color;
      disc.style.color = p.darkText ? '#1a1a1a' : '#fff';
      disc.firstChild.textContent = p.label;
      disc.lastChild.hidden = !p.badge;
      disc.lastChild.textContent = p.badge;
      e.el.style.opacity = hiddenByJourney ? '0' : String(p.faded ? FADED_OPACITY : 1);
    }
    schedule();
  };

  const onTrains = (answer) => {
    trains = mergeTrains(trains, answer, Date.now());
    if (shapes) {
      for (const t of trains) snaps.set(t.tripId, snapTrain(shapes, t, snaps.get(t.tripId) ?? undefined));
    }
    draw();
  };

  const poller = createRenfePoller({ fetchTrains, onTrains, doc });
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
