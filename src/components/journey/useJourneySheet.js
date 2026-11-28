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
  return {
    onOverlay,
    height,
    trip: trip && !landscape,
    // Down from half peeks (On trip), up from peek restores; the sheet never dismisses under a journey.
    dragProps: height
      ? { isExpanded: !peeking, onExpand: () => setPeek(false), onCollapse: () => { if (trip) setPeek(true); }, allowDismiss: false }
      : null,
    handleClick: trip && !landscape ? () => setPeek((p) => !p) : undefined,
  };
}
