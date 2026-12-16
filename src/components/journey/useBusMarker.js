import { useEffect, useLayoutEffect, useRef } from 'react';
import { useTranslation } from '../../i18n';
import { busMarkerTarget } from '../../services/journeyPlanner/busMarkerTarget';
import { loadBusRoute, fixesOnRoute, fixesOfRow, slice } from '../../services/journeyPlanner/busRoute';
import { estimateBus } from '../../services/journeyPlanner/busPosition';
import { getLineGps } from '../../services/busGps';
import { createBusMarkerLayer } from '../../utils/busMarkerLayer';
import { stepMotion, newMotion, frameDtMs } from '../../utils/busMarkerMotion';
import { busMarkerLabel, busMarkerAria } from '../../utils/busMarkerText';
import { busMarkerOn } from '../../utils/busMarkerSwitch';

const GPS_EVERY_MS = 30000; // the city layer is rewritten about every 30 s; busGps itself caps at 2 requests a minute
const ROUTE_RETRY_MS = 30000; // a route load that failed (not one that found no route)
const TICK_MS = 1000; // when nothing glides, once a second is enough
const MAX_ROWS = 5;
const isDark = () => document.documentElement.getAttribute('data-theme') !== 'light';
const reducedMotion = () => { try { return Boolean(globalThis.matchMedia?.('(prefers-reduced-motion: reduce)').matches); } catch { return false; } };
const hidden = () => typeof document !== 'undefined' && document.hidden;

// Everything the marker does for one followed bus (one target id). Made when it starts, gone when `stop` runs: after that no
// answer that is still on its way draws or starts anything. `input.current` is what the hook last rendered.
const createRunner = ({ map, input, deps, camera }) => {
  const layer = createBusMarkerLayer(map, { isDark });
  const rows = []; // the live rows of this bus, oldest first
  let alive = true;
  let route = null;
  let loading = false;
  let fixes = [];
  let gpsAnswered = false; // the first draw waits for it: an estimate ahead of the bus would block its GPS (estimateBus, never backwards)
  let est = null;
  let motion = newMotion();
  let moving = false;
  let hadDot = false;
  let lastAt = null;
  let gpsTimer = null;
  let retryTimer = null;
  let tickTimer = null;
  let frame = null;

  const cancelTick = () => {
    clearTimeout(tickTimer); tickTimer = null;
    if (frame != null) { globalThis.cancelAnimationFrame?.(frame); frame = null; }
  };
  const schedule = () => {
    cancelTick();
    if (!alive || hidden()) return;
    if (moving && !reducedMotion() && globalThis.requestAnimationFrame) frame = globalThis.requestAnimationFrame(() => { frame = null; tick(); });
    else tickTimer = setTimeout(tick, TICK_MS);
  };

  const tick = () => {
    if (!alive || hidden()) return;
    const { target, position, sheetSize, reveal, t } = input.current;
    if (!target || !route || !gpsAnswered) { schedule(); return; }
    const nowMs = Date.now();
    if (target.row && rows.at(-1)?.seenMs !== target.row.seenMs) rows.push(target.row);
    if (rows.length > MAX_ROWS) rows.shift();
    if (target.network) fixes = fixesOfRow(route, target.row); // MetroBus: the estimation's own GPS, no city layer
    est = estimateBus({ route, departure: { id: target.id, scheduledMs: target.scheduledMs }, rows, fixes, nowMs, prev: est });
    const step = stepMotion(motion, est, { nowMs, dtMs: frameDtMs(lastAt == null ? null : nowMs - lastAt, moving), boardAlong: route.boardAlong, reduced: reducedMotion() });
    motion = step.mem;
    moving = step.view.moving;
    lastAt = nowMs;
    // The Route reveal owns the map's layers until it ends; it calls `tick` then.
    if (!reveal?.current?.busy) {
      const dot = est.along != null && !est.ended;
      layer.draw({
        route, est, view: dot ? step.view : { along: null }, line: target.line, position, sheetSize,
        label: dot ? busMarkerLabel(est, t) : '', aria: dot ? busMarkerAria(t, target, est) : '',
      });
      // The camera: a drawn dot (not a stretch) has an approach to frame, and tells when it first appears.
      const dotDrawn = dot && est.kind !== 'stretch';
      camera.current.approach = dotDrawn ? slice(route, step.view.along, route.boardAlong) : null;
      camera.current.targetId = target.id;
      if (dotDrawn && !hadDot) camera.current.onDot?.(target.id);
      hadDot = dotDrawn;
    }
    schedule();
  };

  const pollGps = () => {
    if (!alive || hidden() || !route) return;
    deps.getLineGps(route.line).then((gps) => {
      if (!alive) return; // closed meanwhile
      fixes = fixesOnRoute(route, gps);
      gpsAnswered = true;
      tick();
    }, () => { gpsAnswered = true; if (alive) tick(); });
  };
  // MetroBus has no fleet layer (ADR-0019): its rows bring the position, so nothing is polled and there is no GPS answer to wait
  // for: `gpsAnswered` is set at once so the first draw is not held back.
  const startGps = () => { if (input.current.target?.network) gpsAnswered = true; else if (gpsTimer == null) { pollGps(); gpsTimer = setInterval(pollGps, GPS_EVERY_MS); } };
  const stopGps = () => { clearInterval(gpsTimer); gpsTimer = null; };

  const load = () => {
    if (!alive || loading || route || hidden()) return;
    const { target } = input.current;
    if (!target) return;
    loading = true;
    deps.loadBusRoute({ stopIds: target.stopIds, network: target.network }, { line: target.line, headsign: target.headsign, atMin: target.atMin }).then((r) => {
      loading = false;
      if (!alive || !r) return; // closed, or no street shape fits: no marker
      route = r;
      if (!hidden()) { startGps(); tick(); }
    }, () => {
      loading = false;
      if (alive) retryTimer = setTimeout(load, ROUTE_RETRY_MS);
    });
  };

  const onVisibility = () => {
    if (!alive) return;
    if (hidden()) { stopGps(); cancelTick(); clearTimeout(retryTimer); return; }
    lastAt = null; // the time away is not animated: catch up at once
    if (route) { startGps(); tick(); } else load();
  };
  document.addEventListener('visibilitychange', onVisibility);
  const onStyle = () => tick(); // a theme swap: the layer put its data back, the colours follow the theme
  map.on('style.load', onStyle);
  const { reveal } = input.current;
  if (reveal) reveal.current.whenIdle = tick;
  load();

  return {
    refresh: () => { if (alive && route) tick(); },
    stop: () => {
      alive = false;
      cancelTick(); stopGps(); clearTimeout(retryTimer);
      document.removeEventListener('visibilitychange', onVisibility);
      map.off('style.load', onStyle);
      if (reveal?.current.whenIdle === tick) reveal.current.whenIdle = null;
      camera.current.approach = null; camera.current.targetId = null;
      layer.remove();
    },
  };
};

/**
 * The bus marker of the Journey Overlay (#192): draws the one bus the user will board next, from the live rows of the Journey,
 * the city's GPS and the timetable. On unless the local switch is off (busMarkerSwitch). Nothing runs while no bus is wanted.
 * One run per followed bus (target id): a hand-over to the next departure starts afresh, its GPS answer comes from busGps' cache.
 * @param {{current: object|null}} mapRef
 * @param {{journey, view, step, position, sheetSize, bus: {planned, nowMs, toWall, choiceKey}}|null} overlay
 * @param {{current: {busy: boolean, whenIdle: Function|null}}} [reveal] the Route reveal's state: while it is busy only it draws, and it calls `whenIdle` at its end
 * @param {object} [deps] test seams
 * @param {{current: {approach: number[][]|null, targetId: string|null, onDot: Function|null}}} [camera] what the camera reads: the approach of the drawn dot, and `onDot(targetId)` when a dot first appears
 */
export function useBusMarker(mapRef, overlay, reveal, deps = { getLineGps, loadBusRoute }, camera = { current: {} }) {
  const { t } = useTranslation();
  const on = busMarkerOn();
  const prev = useRef(null); // the last target, a tombstone too: the history that tells the same bus from the next one
  const input = useRef({}); // what the running marker reads
  const bus = overlay?.bus;
  const target = on && overlay && bus
    ? busMarkerTarget({ live: overlay.journey, planned: bus.planned, view: overlay.view, step: overlay.step, nowMs: bus.nowMs, toWall: bus.toWall, choiceKey: bus.choiceKey, prev: prev.current }) // oxlint-disable-line react/refs
    : null;
  const shown = target?.gone ? null : target;
  useLayoutEffect(() => { input.current = { target: shown, position: overlay?.position ?? null, sheetSize: overlay?.sheetSize ?? 'medium', reveal, t }; });
  useEffect(() => { prev.current = target; });

  const id = shown?.id ?? null;
  const runner = useRef(null);
  // Starts the run as soon as the map exists (MapView builds it later than the first render); every commit asks, one run per bus.
  useLayoutEffect(() => {
    const map = mapRef.current;
    if (on && id && map && runner.current?.id !== id) runner.current = { id, run: createRunner({ map, input, deps, camera }) };
  });
  useLayoutEffect(() => () => { runner.current?.run.stop(); runner.current = null; }, [on, id]);
  useEffect(() => { runner.current?.run.refresh(); }, [shown?.row?.seenMs, bus?.nowMs, overlay?.position, overlay?.sheetSize]);
}
