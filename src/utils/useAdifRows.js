// The live Adif rows of an All-trains Board station (#269, ADR-0024 decisions 5, 6). rows is the Adif list once a board has arrived;
// seenAt is when the last board arrived (the live mark goes yellow 90 s after). With no row left, only a board heard within those 90 s proves the
// end of service (#340). Without one, waiting is true, so the page shows dots, until failed: the client errored or no board came within ADIF_WAIT_MS.
// stalled is true once there was no Adif row for ADIF_PATIENCE_MS: the board may then show its scheduled rows (#358). It counts from the last Adif row,
// not from the last board, so an empty board that gets old does not bring the dots back.
import { useState, useEffect } from 'react';
import { subscribeAdifBoard, adifBoardRows } from '../services/adifBoardService';
import { ROW_LIVE_MS } from './liveRow';

export const ADIF_PATIENCE_MS = 1000;
export const ADIF_WAIT_MS = 4000;

export const useAdifRows = (code, enabled, arrivals = false) => {
  const [board, setBoard] = useState(null);
  const [errored, setErrored] = useState(false); // until the next board: a retry in progress proves nothing
  const [timedOut, setTimedOut] = useState(false);
  const [stalled, setStalled] = useState(false);
  const [seenAt, setSeenAt] = useState(null);
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    if (!enabled) return undefined;
    const tick = setInterval(() => setNow(Date.now()), 10000);
    const unsub = subscribeAdifBoard(code, (b) => { setBoard(b); setErrored(false); setSeenAt(Date.now()); setNow(Date.now()); }, (s) => { if (s === 'error') setErrored(true); });
    return () => { clearInterval(tick); unsub(); };
  }, [code, enabled]);
  // A board with no trains left falls back to the Cercanías rows, not to an empty table.
  const rows = board ? adifBoardRows(board, now, arrivals) : null;
  const lost = enabled && !rows?.length && !(seenAt != null && now - seenAt < ROW_LIVE_MS);
  useEffect(() => {
    if (!lost) return undefined;
    const wait = setTimeout(() => setTimedOut(true), ADIF_WAIT_MS);
    return () => { clearTimeout(wait); setTimedOut(false); };
  }, [lost]);
  const hasRows = Boolean(rows?.length);
  useEffect(() => {
    if (!enabled || hasRows) return undefined;
    const patience = setTimeout(() => setStalled(true), ADIF_PATIENCE_MS);
    return () => { clearTimeout(patience); setStalled(false); };
  }, [code, enabled, hasRows]);
  const failed = lost && (errored || timedOut);
  // Departures and arrivals of the board together: the Timetable tab knows a cancellation from either (#466).
  const both = () => (board ? [...adifBoardRows(board, now), ...adifBoardRows(board, now, true)] : []);
  const other = () => (board ? adifBoardRows(board, now, !arrivals) : null);
  return { rows: hasRows ? rows : null, other, both, now, seenAt, failed, waiting: lost && !failed, stalled };
};
