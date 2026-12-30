// The Operator Notices of a Journey's Ride Legs (#500, ADR-0033 decision 17).
import { useMemo } from 'react';
import { useServiceStatus } from '../../services/useServiceStatus';
import { usableEntry, noticesAt, lineMarks } from '../../utils/operatorNotices';
import { serviceDayOf } from '../../services/stationTimetable';

const NETWORK = { metro: 'metrovalencia', bus: 'emt', metrobus: 'metrobus', renfe: 'renfe' };

/** `(leg) => { network, notices, marks }`: the disruptions and changes of its lines when it is ridden: at its departure, or now once that has passed. */
export function useLegNotices({ plan, plannedAtWallMs, nowMs, nowMin }) {
  const { networks } = useServiceStatus(Boolean(plan));
  const minute = Math.floor(nowMs / 60_000);
  const cache = useMemo(() => new Map(), [networks, minute, plan]); // eslint-disable-line react-hooks/exhaustive-deps -- read again per answer, minute and plan
  return (leg) => {
    const network = NETWORK[leg.mode];
    const at = Math.floor(((plannedAtWallMs ?? nowMs) + (Math.max(leg.departMin, nowMin) - plan.plannedAtMin) * 60_000) / 60_000) * 60_000;
    const key = `${network}|${leg.lines}|${at}`;
    if (!cache.has(key)) {
      const list = usableEntry(networks?.[network], nowMs)?.notices;
      // The day rules (a change without a date counts today only, an open disruption not on a later day) and the hours at that time: both must hold.
      // From 00:00 to 03:59 the leg belongs to two days, its Service Day and its calendar day (that of 4 hours later): a notice dated either counts, as on a board.
      const days = [at, at + 4 * 3_600_000].map((ms) => serviceDayOf(new Date(ms)).key);
      const onDay = new Set(days.flatMap((day) => noticesAt(list, leg.lines, nowMs, { day })).map((n) => n.id));
      const notices = noticesAt(list, leg.lines, at).filter((n) => onDay.has(n.id) && (n.kind === 'disruption' || n.kind === 'change'));
      cache.set(key, { network, notices, marks: lineMarks(notices) });
    }
    return cache.get(key);
  };
}
