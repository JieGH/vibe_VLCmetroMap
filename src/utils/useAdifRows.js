// The live Adif rows of an All-trains Board station (#269, ADR-0024 decisions 5, 6). rows is the Adif list once a board has arrived;
// failed is true on a client error or when no board came within ADIF_WAIT_MS (a later board still switches rows to Adif).
import { useState, useEffect } from 'react';
import { subscribeAdifBoard, adifBoardRows } from '../services/adifBoardService';
import { BOARD_ROWS } from '../services/renfeBoard';

export const ADIF_WAIT_MS = 8000;

export const useAdifRows = (code, enabled) => {
  const [board, setBoard] = useState(null);
  const [errored, setErrored] = useState(false);
  const [timedOut, setTimedOut] = useState(false);
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    if (!enabled) return undefined;
    const wait = setTimeout(() => setTimedOut(true), ADIF_WAIT_MS);
    const tick = setInterval(() => setNow(Date.now()), 10000);
    const unsub = subscribeAdifBoard(code, (b) => { setBoard(b); setNow(Date.now()); }, (s) => setErrored(s === 'error'));
    return () => { clearTimeout(wait); clearInterval(tick); unsub(); };
  }, [code, enabled]);
  // A board with no departures left falls back to the Cercanías rows, not to an empty table.
  const rows = board ? adifBoardRows(board, now).slice(0, BOARD_ROWS) : null;
  return { rows: rows?.length ? rows : null, now, failed: !board && (errored || timedOut) };
};
