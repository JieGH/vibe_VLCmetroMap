// The live Adif rows of an All-trains Board station (#269, ADR-0024 decisions 5, 6). rows is the Adif list once a board has arrived;
// seenAt is when the last board arrived (the live mark goes yellow 90 s after); waiting is true until the first board or a failure, so the page shows dots, not timetable rows.
// failed is true on a client error or when no board came within ADIF_WAIT_MS (a later board still switches rows to Adif).
import { useState, useEffect } from 'react';
import { subscribeAdifBoard, adifBoardRows } from '../services/adifBoardService';
import { BOARD_ROWS } from '../services/renfeBoard';

export const ADIF_WAIT_MS = 4000;

export const useAdifRows = (code, enabled) => {
  const [board, setBoard] = useState(null);
  const [errored, setErrored] = useState(false);
  const [timedOut, setTimedOut] = useState(false);
  const [seenAt, setSeenAt] = useState(null);
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    if (!enabled) return undefined;
    const wait = setTimeout(() => setTimedOut(true), ADIF_WAIT_MS);
    const tick = setInterval(() => setNow(Date.now()), 10000);
    const unsub = subscribeAdifBoard(code, (b) => { setBoard(b); setSeenAt(Date.now()); setNow(Date.now()); }, (s) => setErrored(s === 'error'));
    return () => { clearTimeout(wait); clearInterval(tick); unsub(); };
  }, [code, enabled]);
  // A board with no departures left falls back to the Cercanías rows, not to an empty table.
  const rows = board ? adifBoardRows(board, now).slice(0, BOARD_ROWS) : null;
  return { rows: rows?.length ? rows : null, now, seenAt, failed: !board && (errored || timedOut), waiting: enabled && !board && !errored && !timedOut };
};
