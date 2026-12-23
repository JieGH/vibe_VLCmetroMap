// The server's off switch for the Flight Board (#303), as the app last heard it: from `flightBoard: false` in the service status
// answer or `{ off: true }` from /api/flights. The ways in and the open board follow it.
import { useSyncExternalStore } from 'react';

let off = false;
const listeners = new Set();

export const setFlightBoardOff = (value) => {
  if (value === off) return;
  off = value;
  listeners.forEach((l) => l());
};

export const useFlightBoardOff = () => useSyncExternalStore((l) => { listeners.add(l); return () => listeners.delete(l); }, () => off);
