import { useCallback, useEffect, useState } from 'react';
import { journeySheetHeight } from '../../utils/journeySheet';

/**
 * Sheet size state for BusStopBoard and StationPanel while a journey screen shows. JourneyUI reports the view
 * through `onOverlay`; the sheet reads `height` (null = its normal size) and wires `dragProps` into useDragToDismiss
 * and `handleClick` onto its drag handle. Peek is On trip only. The overlay goes on to the map with `peek` added,
 * so the camera re-frames when the sheet changes size.
 */
export function useJourneySheet({ landscape, onOverlayChange }) {
  const [overlay, setOverlay] = useState(null);
  const [peek, setPeek] = useState(false);
  const [goSignal, setGoSignal] = useState(0);
  const view = overlay?.view ?? null;
  const trip = view === 'trip';
  const peeking = trip && peek;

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
    trip: trip && !landscape,
    // Down from half peeks (On trip), up from peek restores; the sheet never dismisses under a journey.
    dragProps: height
      ? { isExpanded: !peeking, onExpand: () => setPeek(false), onCollapse: () => { if (trip) setPeek(true); }, allowDismiss: false }
      : null,
    handleClick: trip && !landscape ? () => setPeek((p) => !p) : undefined,
  };
}
