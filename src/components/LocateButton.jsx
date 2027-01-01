// The locate button.
//
// It reports the press and renders what it is told: `state` is the fix in flight, `mode` is Heading-up's (#546);
// the fix itself belongs to `userLocation`, and what to do with the answer
// belongs to App.
//
// Fixed at middle-right of the screen for stable one-handed thumb accessibility,
// eliminating dynamic repositioning stutters and avoiding clashes with floating cards.
import React, { useCallback, useEffect, useRef } from 'react';
import { LocateFixed, LocateOff, LoaderCircle, Navigation2 } from 'lucide-react';
import { useTranslation } from '../i18n';

// Long enough not to fire on a slow tap, short enough not to feel like the
// button has stopped responding. The platform convention on both iOS and
// Android is around half a second.
const LONG_PRESS_MS = 500;

// How far the pointer may drift before the hold is treated as abandoned.
// Distance rather than pointerleave, because a touch pointer is implicitly
// captured by the element it went down on: slide a finger off the button and
// no leave event ever arrives, only the eventual pointerup. Watching how far
// it has moved is the only thing that catches that — and it also catches the
// press that turned into a drag of the map.
const LONG_PRESS_SLOP_PX = 10;

const LABEL_KEYS = {
  idle: 'locate.idle',
  locating: 'locate.locating',
  unavailable: 'locate.unavailableLabel',
};
// A press turns the map with the viewer, or puts it back north up.
const MODE_LABEL_KEYS = { centred: 'locate.turnWithMe', headingUp: 'locate.northUp' };

const LocateButton = ({ state = 'idle', showingLocation = false, mode, onLocate, onHide }) => {
  const { t } = useTranslation();
  const pressTimer = useRef(null);
  const pressOrigin = useRef(null);
  // Set when the hold has already acted, so the click that follows releasing
  // the finger does not then go and re-locate — which would undo the hide in
  // the same gesture that asked for it.
  const longPressActed = useRef(false);

  const cancelPress = useCallback(() => {
    if (pressTimer.current) {
      clearTimeout(pressTimer.current);
      pressTimer.current = null;
    }
    pressOrigin.current = null;
  }, []);

  const beginPress = useCallback((event) => {
    if (state === 'locating' || !showingLocation) return;
    longPressActed.current = false;
    cancelPress();
    pressOrigin.current = { x: event.clientX, y: event.clientY };
    pressTimer.current = setTimeout(() => {
      pressTimer.current = null;
      longPressActed.current = true;
      onHide();
    }, LONG_PRESS_MS);
  }, [state, showingLocation, cancelPress, onHide]);

  const trackPress = useCallback((event) => {
    if (!pressOrigin.current) return;
    const dx = event.clientX - pressOrigin.current.x;
    const dy = event.clientY - pressOrigin.current.y;
    if (Math.hypot(dx, dy) > LONG_PRESS_SLOP_PX) cancelPress();
  }, [cancelPress]);

  const handleClick = useCallback(() => {
    if (longPressActed.current) {
      longPressActed.current = false;
      return;
    }
    onLocate();
  }, [onLocate]);

  useEffect(() => cancelPress, [cancelPress]);

  const shownMode = state === 'idle' ? mode : undefined;
  const label = t(MODE_LABEL_KEYS[shownMode] || LABEL_KEYS[state] || LABEL_KEYS.idle) + (showingLocation ? t('locate.hideHint') : '');
  const Icon = state === 'locating'
    ? LoaderCircle
    : state === 'unavailable' ? LocateOff : shownMode ? Navigation2 : LocateFixed;

  return (
    <button
      type="button"
      className="locate-button glass-panel"
      data-state={state}
      aria-pressed={shownMode === 'headingUp' || undefined}
      // A press while a fix is already in flight is ignored rather than queued:
      // the spinner already says what is happening, and a second fix would
      // land on top of the first for no gain.
      disabled={state === 'locating'}
      onClick={handleClick}
      // Pointer events rather than touch or mouse ones, so the same handful of
      // handlers covers finger, mouse and stylus. Every way the press can end
      // has to cancel the timer, or the hide fires for a gesture the viewer had
      // already abandoned — including the finger sliding off, which on touch
      // shows up as movement rather than as a leave.
      onPointerDown={beginPress}
      onPointerMove={trackPress}
      onPointerUp={cancelPress}
      onPointerLeave={cancelPress}
      onPointerCancel={cancelPress}
      // iOS raises its own callout on a long press, which would cover the map
      // and swallow the gesture.
      onContextMenu={(event) => event.preventDefault()}
      title={label}
      aria-label={label}
    >
      <Icon size={21} className={state === 'locating' ? 'spin' : undefined} fill={shownMode === 'headingUp' ? 'currentColor' : 'none'} />
    </button>
  );
};

export default LocateButton;

