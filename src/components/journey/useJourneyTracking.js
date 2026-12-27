import { useCallback, useEffect, useRef } from 'react';

/**
 * Keeps the live tracker running while a journey screen is open, whatever `userLocation` holds (#183).
 * - The tracker lives while `liveEligible || journeyOpen`; when both end it stops and the channel clears.
 * - `getFix` wraps App's locate: a located result starts the tracker, seeded with it, only while the journey
 *   is still open. A result that arrives after close is ignored. Never starts before a fix succeeded, so the
 *   permission prompt and the Android rationale stay in locate().
 * - Opening a journey while a GPS fix already owns the map restarts a rested or stopped tracker.
 * - `onTrip` switches the tracker to its navigating cadence.
 * - On close, `onClose(lastFix)` runs before the channel clears, so the static dot does not jump back.
 */
export function useJourneyTracking({ tracker, channel, journeyOpen, liveEligible, userLocationRef, locateFix, onTrip, onClose }) {
  const openRef = useRef(false);
  const wasOpen = useRef(false);
  const onCloseRef = useRef(onClose);
  useEffect(() => { onCloseRef.current = onClose; });

  // Set on the effect, not in render: a fix that resolves after close must see false.
  useEffect(() => { openRef.current = journeyOpen; }, [journeyOpen]);

  const getFix = useCallback(async () => {
    openRef.current = true; // the journey asked; its open state reaches us a render later
    const result = await locateFix();
    if (openRef.current && result?.status === 'located' && result.coordinates) {
      const fix = { coordinates: result.coordinates, accuracy: result.accuracy ?? null, updatedAt: Date.now() };
      channel.publish(fix);
      tracker.start({ coordinates: fix.coordinates, accuracy: fix.accuracy });
    }
    // A restored trip whose first fix is outside the region still tracks: the watch takes the next fix inside it (#429).
    if (openRef.current && result?.status === 'outsideRegion') tracker.start();
    return result;
  }, [locateFix, channel, tracker]);

  // Declared before the stop effect: the last fix must be read before the channel clears.
  useEffect(() => {
    if (journeyOpen) { wasOpen.current = true; return; }
    if (!wasOpen.current) return;
    wasOpen.current = false;
    const last = channel.get();
    if (last) onCloseRef.current?.(last);
  }, [journeyOpen, channel]);

  useEffect(() => {
    if (liveEligible || journeyOpen) return;
    tracker.stop();
    channel.publish(null);
  }, [liveEligible, journeyOpen, tracker, channel]);

  // getFix covers a journey opened without a GPS fix; with one, useGetMeHere takes no fix, so seed here.
  useEffect(() => {
    if (!journeyOpen || !liveEligible) return;
    if (tracker.state !== 'stopped' && tracker.state !== 'resting') return;
    const seed = channel.get() ?? userLocationRef.current;
    tracker.start(seed?.coordinates ? { coordinates: seed.coordinates, accuracy: seed.accuracy } : undefined);
  }, [journeyOpen, liveEligible, tracker, channel, userLocationRef]);

  useEffect(() => { tracker.setNavigating(onTrip); }, [onTrip, tracker]);

  return getFix;
}
