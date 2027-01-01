// Heading-up (#546, ADR-0036): the map follows the dot and turns with the Device Heading.
// The camera and the cone are written straight to the map, so a heading renders nothing.
import { useCallback, useEffect, useRef, useState } from 'react';
import { createDeviceHeading, UPDATE_INTERVAL_MS } from '../services/deviceHeading';
import { headingUpOn } from '../utils/headingUpSwitch';
import { measurePadding } from '../utils/measurePadding';
import { CAMERA_EASE_MS } from '../utils/mapCamera';
import { reducedMotion } from '../utils/reducedMotion';

export const SPINNER_AFTER_MS = 200; // a compass that answers at once shows no spinner
const EASE_ID = 'heading-up'; // one ease replaces the last without a moveend between them
const linear = (t) => t;
const fingerPointer = () => Boolean(window.matchMedia?.('(pointer: coarse)').matches);

/**
 * `getDot` is where the dot is until a live fix arrives on the channel.
 * `press(centred)` is the locate button's press: true when Heading-up took it. `end()` stops at once and leaves the angle.
 * onStart / onEnd(lastFix) run as it turns on and off; onFail('noCompass' | 'refused') when it cannot.
 */
export function useHeadingUp({ map, liveFixChannel, getDot, onStart, onEnd, onFail }) {
  const [on, setOn] = useState(false);
  const [waiting, setWaiting] = useState(false); // a press is waiting for the compass
  const [ruledOut, setRuledOut] = useState(false); // not asked again until the app is reopened
  const latest = useRef(null);
  latest.current = { getDot, onStart, onEnd, onFail, map };
  const s = useRef({ phase: 'off', heading: 0, holding: false, detach: null, compass: null, ruledOut: false }).current;

  const dot = useCallback(() => liveFixChannel.get()?.coordinates ?? latest.current.getDot(), [liveFixChannel]);

  // One ease carries the dot, the bearing and the padding of this moment, so a sheet's change is never left half way.
  const turn = useCallback((duration = UPDATE_INTERVAL_MS * 2) => {
    const { map: m } = latest.current;
    const center = dot();
    // Not under a finger: a camera call would throw away the drag it is about to become.
    if (s.phase !== 'on' || s.holding || !center) return;
    m.easeTo({ center, bearing: s.heading, padding: measurePadding(m), duration, easing: linear, essential: true, easeId: EASE_ID });
  }, [s, dot]);

  const answered = useCallback(() => {
    clearTimeout(s.spinner);
    setWaiting(false);
  }, [s]);

  const end = useCallback(() => {
    if (s.phase === 'off') return;
    answered();
    const was = s.phase;
    s.phase = 'off';
    s.compass.stop();
    if (was !== 'on') return;
    s.detach();
    setOn(false);
    latest.current.onEnd?.(liveFixChannel.get());
  }, [s, liveFixChannel, answered]);

  const begin = useCallback(() => {
    const m = latest.current.map;
    const el = m.getContainer();
    // On the cone itself: a variable on the container would restyle every marker at every frame. A marker made
    // anew points up, which is right whenever the map has caught up with the heading.
    const cone = () => el.querySelectorAll('.user-location-cone')
      .forEach((n) => { n.style.transform = `rotate(${Math.round(s.heading - m.getBearing())}deg)`; });
    const hold = () => { s.holding = true; };
    const release = (e) => {
      if (e?.originalEvent?.touches?.length) return;
      s.holding = false;
      turn();
    };
    const resized = () => turn();
    const events = { move: cone, resize: resized, touchstart: hold, touchend: release, touchcancel: release, mousedown: hold, mouseup: release };
    Object.entries(events).forEach(([name, f]) => m.on(name, f));
    const unsubscribe = liveFixChannel.subscribe((fix) => { if (fix) turn(); });
    s.cone = cone;
    s.holding = false;
    s.detach = () => {
      Object.entries(events).forEach(([name, f]) => m.off(name, f));
      unsubscribe();
      delete el.dataset.headingUp;
    };
    s.phase = 'on';
    el.dataset.headingUp = 'true';
    cone();
    setOn(true);
    latest.current.onStart?.();
    turn(reducedMotion() ? 0 : CAMERA_EASE_MS);
  }, [s, liveFixChannel, turn]);

  // Without a centre the camera only turns.
  const northUp = useCallback((center) => {
    const m = latest.current.map;
    if (!m || (!center && m.getBearing() === 0)) return;
    m.easeTo({ bearing: 0, ...(center && { center, padding: measurePadding(m) }), duration: reducedMotion() ? 0 : CAMERA_EASE_MS, essential: true, easeId: EASE_ID });
  }, []);

  const press = useCallback((centred) => {
    const { map: m } = latest.current;
    if (s.phase === 'on') {
      end();
      northUp(dot());
      return true;
    }
    if (s.phase === 'starting') return true;
    if (!centred || !m || s.ruledOut || !headingUpOn() || !fingerPointer()) return false;
    s.compass ??= createDeviceHeading({
      onHeading: (heading) => { s.heading = heading; if (s.phase === 'on') { s.cone(); turn(); } },
    });
    s.phase = 'starting';
    s.spinner = setTimeout(() => setWaiting(true), SPINNER_AFTER_MS);
    // start() runs inside the press: iPhone browsers only ask for the compass there.
    s.compass.start().then((result) => {
      if (s.phase !== 'starting') return;
      answered();
      if (result === 'ready') { begin(); return; }
      s.phase = 'off';
      if (result === 'stopped') return;
      s.ruledOut = true;
      setRuledOut(true);
      latest.current.onFail?.(result);
    });
    return true;
  }, [s, end, begin, turn, dot, northUp, answered]);

  // A new map, or none (the Dashboard), ends it.
  useEffect(() => () => end(), [map, end]);

  return { on, waiting, press, end, northUp, available: !ruledOut && headingUpOn() && fingerPointer() };
}
