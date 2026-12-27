import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Capacitor } from '@capacitor/core';
import { openAppSettings } from '../../services/openSettings';
import { useTranslation } from '../../i18n';
import { pendingTrip } from '../../utils/tripStore';

/**
 * State for the "Get me here" body swap on one sheet.
 * `sheetKey` identifies what the sheet shows, so the journey closes when the sheet moves to another stop.
 * The Origin is the User Location. A live located fix (never a dropped pin) wins; without one, start() takes a
 * one-shot fix through `getFix` (App's side-effect-free locate), which never touches the map, pin or sheet.
 * A sheet that a restored trip belongs to (#437) starts open and takes that fix at once, so tracking carries on.
 */
export function useGetMeHere(sheetKey, userLocation, getFix) {
  const { t } = useTranslation();
  const [openFor, setOpenFor] = useState(() => (pendingTrip()?.sheet.key === sheetKey ? sheetKey : null));
  const [oneShot, setOneShot] = useState(null); // { coordinates } | { status }
  const attempt = useRef(0);
  const live = userLocation?.status === 'located' && !userLocation.isMapClick ? userLocation.coordinates : null;
  const coords = live || oneShot?.coordinates;
  const lng = coords?.[0];
  const lat = coords?.[1];
  const origin = useMemo(
    () => (lng === undefined ? null : { kind: 'user', name: t('journey.yourLocation'), coordinates: [lng, lat] }),
    [lng, lat, t],
  );

  const fetchFix = useCallback(async () => {
    const mine = ++attempt.current;
    setOneShot(null);
    const result = await getFix?.();
    if (attempt.current !== mine) return; // closed or moved to another sheet meanwhile
    setOneShot(result?.status === 'located' && result.coordinates ? { coordinates: result.coordinates } : { status: result?.status || 'unavailable' });
  }, [getFix]);

  const start = useCallback(() => {
    setOpenFor(sheetKey);
    if (!live) fetchFix();
  }, [sheetKey, live, fetchFix]);
  const close = useCallback(() => { attempt.current += 1; setOpenFor(null); }, []);
  useEffect(() => { attempt.current += 1; }, [sheetKey]);
  useEffect(() => { if (openFor && !live) fetchFix(); }, []); // eslint-disable-line react-hooks/exhaustive-deps -- once, only for a restored trip: it starts open

  const failure = !origin && oneShot?.status ? oneShot.status : null;
  // Every failure can be tried again; only a refusal that the system will not ask about again needs Settings (the web has none).
  return {
    open: openFor === sheetKey, sheetKey, origin, start, close, failure,
    retry: failure ? fetchFix : null,
    openSettings: failure === 'denied' && Capacitor.isNativePlatform() ? openAppSettings : null,
  };
}
