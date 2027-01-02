// The server's off switch for the Flight Board (#303), as the app last heard it: from `flightBoard: false` in the service status
// answer or `{ off: true }` from /api/flights. The ways in and the open board follow it. The apps remember it across restarts, so a
// switch turned off stays off while our server does not answer (ADR-0040 decision 7).
import { useSyncExternalStore } from 'react';
import { Capacitor } from '@capacitor/core';

const KEY = 'xarxa_flight_board_off';
const remembered = () => { try { return Capacitor.isNativePlatform() && localStorage.getItem(KEY) === '1'; } catch { return false; } };

let off = remembered();
const listeners = new Set();

export const setFlightBoardOff = (value) => {
  if (value === off) return;
  off = value;
  if (Capacitor.isNativePlatform()) {
    try { if (value) localStorage.setItem(KEY, '1'); else localStorage.removeItem(KEY); } catch { /* kept for this session */ }
  }
  listeners.forEach((l) => l());
};

export const isFlightBoardOff = () => off;

export const useFlightBoardOff = () => useSyncExternalStore((l) => { listeners.add(l); return () => listeners.delete(l); }, () => off);
