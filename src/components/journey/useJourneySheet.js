import { useCallback, useEffect, useState } from 'react';
import { journeySheetHeight } from '../../utils/journeySheet';

/**
 * Sheet size state for BusStopBoard and StationPanel while a journey screen shows. The sheet owns `isExpanded`
 * (large = expanded, medium = normal); this adds minimized. JourneyUI reports the view through `onOverlay`; the sheet
 * reads `height` (null = its own medium/large height), wires `dragProps` into useDragToDismiss and `handleClick`
 * onto its drag handle. The overlay goes on to the map with `sheetSize` ('large'|'medium'|'min') added, so the
 * camera pads for the target size and re-frames when the user changes it.
 */
export function useJourneySheet({ landscape, isExpanded, setIsExpanded, onOverlayChange, onClose }) {
  const [overlay, setOverlay] = useState(null);
  const [min, setMin] = useState(false);
  const [goSignal, setGoSignal] = useState(0);
  const [pending, setPending] = useState(null); // an action waiting on the End your trip? dialog
  const onTripActive = Boolean(overlay?.onTrip);
  const active = Boolean(overlay) && !landscape;
  const size = min ? 'min' : isExpanded ? 'large' : 'medium';

  const onOverlay = useCallback((o) => {
    setOverlay(o);
    if (!o) setMin(false);
  }, []);
  useEffect(() => { onOverlayChange?.(overlay && { ...overlay, sheetSize: size }); }, [overlay, size, onOverlayChange]);
  useEffect(() => () => onOverlayChange?.(null), [onOverlayChange]);

  const up = () => { if (min) setMin(false); else setIsExpanded(true); };
  const down = () => { if (isExpanded) setIsExpanded(false); else setMin(true); };
  // Mode of the header pill: Navigate before a Journey is open, Go on its detail, On trip once a trip runs.
  const mode = !overlay ? 'navigate' : overlay.view === 'trip' || onTripActive ? 'onTrip' : 'go';
  return {
    onOverlay,
    mode,
    goSignal,
    go: () => setGoSignal((n) => n + 1),
    height: active ? journeySheetHeight(size) : null,
    // Runs `action` at once, or after the user confirms when a trip is active. Render EndTripDialog from `endDialog`.
    guard: (action) => (onTripActive ? setPending({ run: action }) : action()),
    endDialog: pending && {
      onKeep: () => setPending(null),
      onEnd: () => { setPending(null); pending.run(); },
    },
    snappable: active,
    // Drag moves one step (min, medium, large). A swipe-dismiss only asks, only on a trip, and only from minimized.
    dragProps: active
      ? { isExpanded: size === 'large', canCollapse: size !== 'min', onExpand: up, onCollapse: down, allowDismiss: onTripActive, confirmDismiss: () => setPending({ run: () => onClose?.() }) }
      : onTripActive ? { confirmDismiss: () => setPending({ run: () => onClose?.() }) } : null, // landscape: one swipe still asks before it ends a trip
    // Tap (or Enter) walks all three sizes, up one at a time and from large back to minimized: the handle is the only way up without a drag.
    handleClick: active ? () => { if (!isExpanded || min) up(); else { setIsExpanded(false); setMin(true); } } : undefined,
  };
}
