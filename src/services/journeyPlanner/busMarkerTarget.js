// Which bus the Journey Overlay shows, if any (#192): the one the user will board next, and nothing else. Pure.
// Spec: docs/design/live-bus-on-journey.md. The caller keeps the last result and passes it back as `prev`: a live row drifts
// between polls and can vanish, and the feeds name no vehicle, so only the history tells "the same bus" from "the next one".
//
// Who is followed:
//  - the user's explicit choice (`choiceKey`) is always a new departure;
//  - otherwise each new answer of the live feed is matched to the followed bus: the nearest row within LOCK_MATCH_MIN, unless a
//    sibling row of the answer before is nearer to it than the followed one (then the bus vanished and this is its neighbour);
//  - no match: the bus is followed on its last row, in every view, until the row is over (20 s past due) or the Journey moves on to
//    a departure more than LOCK_MATCH_MIN later;
//  - over: at Board the following departure of the Line takes over; elsewhere the Journey's own choice, if it is another one; else
//    a tombstone ({ gone: true }) that keeps the ended bus from coming back. A later departure can still take over from it.
import { plannedDeparture } from './journeyShape';
import { sameTerminus } from './terminusName';
import { LOCK_MATCH_MIN } from './liveJourney';

const DRIFT_MIN = 1.5; // another departure of the same Line is at least this much later
const ROW_ENDED_MS = 20000; // the same limit as estimateBus

const isBus = (leg) => leg?.type === 'ride' && leg.mode === 'bus';
const sameBus = (a, b) => a.line === b.line && sameTerminus(a.headsign, b.headsign);

// The Ride Leg whose bus is wanted at this moment: its index in the Journey, or -1.
const legIndexOf = (live, view, step) => {
  const { legs } = live;
  let i = -1;
  if (view === 'detail') i = legs.findIndex((l) => l.type === 'ride');
  else if (view === 'trip' && step) {
    if (step.kind === 'walk') i = legs[step.legIndex + 1]?.type === 'ride' ? step.legIndex + 1 : -1;
    else if (step.kind === 'board') i = step.legIndex;
  }
  return isBus(legs[i]) ? i : -1;
};

const nearest = (list, min) => list.reduce((best, d) => (!best || Math.abs(d.atMin - min) < Math.abs(best.atMin - min) ? d : best), null);

/**
 * @param {object} p
 * @param {object|null} p.live the live Journey (liveJourney's output); its live rows carry `seenMs` (the response time) and `targetMs`
 * @param {object|null} p.planned the same Journey before the live merge: its departures are the timetable
 * @param {'detail'|'trip'|null} p.view
 * @param {{legIndex: number, kind: 'walk'|'board'|'ride'}|null} p.step
 * @param {number} p.nowMs
 * @param {(min: number) => number} p.toWall service-day minutes (the timetable) to wall ms
 * @param {string|null} p.choiceKey the user's explicit choice of departure; a different key is a different departure
 * @param {object|null} p.prev the last result of this function
 * @returns {{id: string, gone?: true, journeyId: string, legIndex: number, line: string, headsign: string, atMin: number,
 *   stopId: string, stopIds: string[], scheduledMs: number|null, row: {seenMs: number, targetMs: number}|null,
 *   siblings: number[], choiceKey: string|null, seq: number}|null} `gone`: the followed bus is over and nothing replaces it
 */
export const busMarkerTarget = ({ live, planned = null, view, step = null, nowMs, toWall, choiceKey = null, prev = null }) => {
  if (!live || !toWall) return null;
  const legIndex = legIndexOf(live, view, step);
  if (legIndex < 0) return null;
  const leg = live.legs[legIndex];
  const chosen = plannedDeparture(leg) ?? { atMin: leg.departMin, line: leg.departLine, headsign: leg.departHeadsign, live: false };
  const rowOf = (d) => (d.live && d.seenMs != null ? { seenMs: d.seenMs, targetMs: d.targetMs ?? toWall(d.atMin) } : null);
  const answerOf = (like) => leg.departures.filter((d) => d.live && d.seenMs != null && sameBus(d, like));
  const atBoard = view === 'trip' && step?.kind === 'board';
  const before = prev && prev.journeyId === live.id && prev.legIndex === legIndex && prev.choiceKey === choiceKey ? prev : null;

  const build = (follow, row, siblings, seq, gone) => {
    const timetable = planned?.legs?.[legIndex]?.departures
      .filter((d) => !d.live && sameBus(d, follow) && Math.abs(d.atMin - follow.atMin) <= LOCK_MATCH_MIN);
    const scheduled = nearest(timetable ?? [], follow.atMin);
    return {
      id: `${live.id}|${legIndex}|${seq}`, ...(gone && { gone: true }), journeyId: live.id, legIndex,
      line: String(follow.line), headsign: follow.headsign, atMin: follow.atMin, stopId: String(leg.stopIds[0]), stopIds: leg.stopIds,
      scheduledMs: scheduled ? toWall(scheduled.atMin) : null, row, siblings, choiceKey, seq,
    };
  };
  // A departure taken fresh from the Journey: the row of its own answer, and the other rows of that answer as siblings.
  const fresh = (d, seq) => {
    const row = rowOf(d);
    const siblings = row ? answerOf(d).filter((x) => x.seenMs === d.seenMs && x.atMin !== d.atMin).map((x) => x.atMin) : [];
    return build(d, row, siblings, seq, false);
  };
  const seqAfter = prev && prev.journeyId === live.id && prev.legIndex === legIndex ? prev.seq + 1 : 0;
  if (!before) return fresh(chosen, seqAfter);

  // 1. Match the followed bus to the newest answer, when there is one newer than the row it has.
  let followed = before;
  const seenBefore = before.row?.seenMs ?? -Infinity;
  const rows = answerOf(before);
  const newest = Math.max(-Infinity, ...rows.map((d) => d.seenMs));
  if (newest > seenBefore) {
    const answer = rows.filter((d) => d.seenMs === newest);
    const hit = nearest(answer.filter((d) => Math.abs(d.atMin - before.atMin) <= LOCK_MATCH_MIN), before.atMin);
    const neighbour = hit && before.siblings.some((s) => Math.abs(s - hit.atMin) < Math.abs(before.atMin - hit.atMin));
    if (hit && !neighbour) {
      followed = build(hit, rowOf(hit), answer.filter((d) => d !== hit).map((d) => d.atMin), before.seq, false);
    }
  }

  // 2. Over, judged on the row that is kept.
  const due = followed.row ? followed.row.targetMs : toWall(followed.atMin);
  const over = followed.gone || nowMs > due + ROW_ENDED_MS;
  const later = (d) => !sameBus(d, followed) || d.atMin > followed.atMin + DRIFT_MIN;
  if (!over) {
    // The Journey moved on to a departure well after this one: that is the bus now.
    if (later(chosen) && chosen.atMin > followed.atMin + LOCK_MATCH_MIN) return fresh(chosen, before.seq + 1);
    return followed;
  }
  const following = atBoard ? leg.departures.find((d) => sameBus(d, followed) && d.atMin > followed.atMin + DRIFT_MIN) : null;
  const next = atBoard ? following : later(chosen) && chosen.atMin > followed.atMin ? chosen : null;
  if (next) return fresh(next, before.seq + 1);
  return followed.gone ? followed : build(followed, followed.row, followed.siblings, before.seq, true);
};
