import { useCallback, useEffect, useState } from 'react';
import { journeySheetHeight } from '../../utils/journeySheet';

/**
 * Sheet size state for BusStopBoard and StationPanel while a journey screen shows. JourneyUI reports the view
 * through `onOverlay`; the sheet reads `height` (null = its normal size) and wires `dragProps` into useDragToDismiss
 * and `handleClick` onto its drag handle. Peek is On trip only. The overlay goes on to the map with `peek` added,
 * so the camera re-frames when the sheet changes size.
 */
export function useJourneySheet({ landscape, onOverlayChange, onClose }) {
  const [overlay, setOverlay] = useState(null);
  const [peek, setPeek] = useState(false);
  const [goSignal, setGoSignal] = useState(0);
  const [pending, setPending] = useState(null); // an action waiting on the End your trip? dialog
  const view = overlay?.view ?? null;
  const trip = view === 'trip';
  const peeking = trip && peek;
  const onTripActive = Boolean(overlay?.onTrip);

  const onOverlay = useCallback((o) => {
    setOverlay(o);
    if (o?.view !== 'trip') setPeek(false);
  }, []);
  useEffect(() => { onOverlayChange?.(overlay && { ...overlay, peek: peeking }); }, [overlay, peeking, onOverlayChange]);
  useEffect(() => () => onOverlayChange?.(null), [onOverlayChange]);

  const height = landscape ? null : journeySheetHeight({ view, peek: peeking });
  // Look of the header pill: Navigate before a Journey is open, Go on its detail, On trip once a trip runs.
  const mode = !overlay ? 'navigate' : trip || overlay.onTrip ? 'onTrip' : 'go';
  return {
    onOverlay,
    mode,
    goSignal,
    go: () => setGoSignal((n) => n + 1),
    height,
    // Runs `action` at once, or after the user confirms when a trip is active. Render EndTripDialog from `endDialog`.
    guard: (action) => (onTripActive ? setPending({ run: action }) : action()),
    endDialog: pending && {
      onKeep: () => setPending(null),
      onEnd: () => { setPending(null); pending.run(); },
    },
    trip: trip && !landscape,
    // Down from half peeks (On trip), up from peek restores; a swipe-dismiss only asks, and only on a trip.
    dragProps: height
      ? { isExpanded: !peeking, onExpand: () => setPeek(false), onCollapse: () => { if (trip) setPeek(true); }, allowDismiss: onTripActive, confirmDismiss: () => setPending({ run: () => onClose?.() }) }
      : null,
    handleClick: trip && !landscape ? () => setPeek((p) => !p) : undefined,
  };
}
