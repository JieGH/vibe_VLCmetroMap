import { useCallback, useEffect, useRef, useState } from 'react';
import { App as CapApp } from '@capacitor/app';
import {
  autoCheck, canPrompt, checkForUpdate, getInstalledVersion, getKnownVersion, markPrompted, noteAttempt, recordResult,
} from './appUpdate';

const TAP_GUARD_MS = 10000;

/**
 * Update state for the Android app. `enabled` is false on the website and iOS: then nothing runs and nothing is
 * requested. `idle` says nothing else is on the screen; the automatic prompt waits for it.
 */
export const useAppUpdate = ({ enabled, idle }) => {
  const [installed, setInstalled] = useState(null);
  const [known, setKnown] = useState(null);
  const [phase, setPhase] = useState(null); // 'checking' | 'current' | 'error' | null
  const [cardOpen, setCardOpen] = useState(false);
  const installedRef = useRef(null);
  const knownRef = useRef(null);
  const lastTap = useRef(0);
  knownRef.current = known;

  const readInstalled = async () => {
    installedRef.current ??= await getInstalledVersion();
    setInstalled(installedRef.current);
    return installedRef.current;
  };

  useEffect(() => {
    if (!enabled) return undefined;
    let alive = true;
    const attempt = async () => {
      const inst = await readInstalled();
      if (!alive || !inst) return;
      setKnown(getKnownVersion(inst));
      const result = await autoCheck(inst);
      if (!alive || !result) return;
      if (result.status === 'update') setKnown(result.version);
      else if (result.status === 'current') setKnown(null);
    };
    attempt();
    let handle = null;
    CapApp.addListener('appStateChange', (s) => { if (s.isActive) attempt(); })
      .then((h) => { if (alive) handle = h; else h.remove(); })
      .catch(() => {});
    return () => { alive = false; handle?.remove(); };
  }, [enabled]); // eslint-disable-line react-hooks/exhaustive-deps

  // The automatic prompt: once per version, one per 3 days, only while the map is idle.
  useEffect(() => {
    if (!enabled || !idle || !known || !installed || cardOpen) return;
    const now = Date.now();
    if (canPrompt(known, now)) {
      markPrompted(known, now);
      setCardOpen(true);
    }
  }, [enabled, idle, known, installed, cardOpen]);

  const checkNow = useCallback(async () => {
    const now = Date.now();
    if (now - lastTap.current < TAP_GUARD_MS) return; // keep showing the previous result
    lastTap.current = now;
    setPhase('checking');
    const inst = await readInstalled();
    noteAttempt(now);
    const result = inst ? await checkForUpdate(inst) : { status: 'error' };
    recordResult(result);
    if (result.status === 'update') {
      setKnown(result.version);
      setPhase(null);
      markPrompted(result.version, now);
      setCardOpen(true);
    } else if (result.status === 'current') {
      setKnown(null);
      setPhase('current');
    } else {
      setPhase(knownRef.current ? null : 'error'); // a known newer version stays on offer
    }
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const closeCard = useCallback(() => setCardOpen(false), []); // stable: the card moves the focus when it changes

  if (!enabled) return null;
  return {
    status: phase === 'checking' ? 'checking' : known ? 'update' : phase || 'idle',
    version: known,
    installed,
    cardOpen,
    openCard: () => setCardOpen(true),
    closeCard,
    checkNow,
  };
};
