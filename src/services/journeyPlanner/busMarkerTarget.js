// Which bus the Journey Overlay shows, if any (#192): the one the user will board next, and nothing else. Pure.
// Spec: docs/design/live-bus-on-journey.md. The caller keeps the last result and passes it back as `prev`: a live row drifts
// between polls and can vanish, and the feeds name no vehicle, so only the history tells "the same bus" from "the next one".
//
// Who is followed:
//  - the user's explicit choice (`choiceKey`) is always a new departure;
//  - the marker and the Board card follow ONE departure, the Journey's (`plannedDeparture` of the Leg), earlier or later;
//  - each new answer of the live feed is matched to the followed bus by the identity step the card uses (liveJourney.followRow):
//    the nearest row within LOCK_MATCH_MIN, unless a sibling row of the answer before is nearer to it (then the bus vanished and
//    this is its neighbour). A drift under LOCK_MATCH_MIN is the same bus, so the Journey's departure is that row too;
//  - the Journey's departure is another bus than the followed one: it takes over;
//  - the same bus, no match: it is followed on its last row until the row is over (20 s past due);
//  - over, and the Journey still on it: a tombstone ({ gone: true }) keeps the ended bus from coming back. The Journey's next
//    departure (the card moves on once a newer answer lacks the bus) takes over from it.
import { plannedDeparture } from './journeyShape';
import { LOCK_MATCH_MIN, followRow, sameBus } from './liveJourney';
import { isBusLeg, networkOf } from './legMode';

const ROW_ENDED_MS = 20000; // the same limit as estimateBus
const SAME_ROW_MIN = 0.01; // the Journey's departure is the followed row when it is at this minute

const isBusRide = (leg) => leg?.type === 'ride' && isBusLeg(leg);

// The Ride Leg whose vehicle is wanted at this moment (`wanted`: which Ride Legs have one): its index in the Journey, or -1. The Renfe train marker asks the same (#238).
export const legIndexOf = (live, view, step, wanted = isBusRide) => {
  const { legs } = live;
  let i = -1;
  if (view === 'detail') i = legs.findIndex((l) => l.type === 'ride');
  else if (view === 'trip' && step) {
    if (step.kind === 'walk') i = legs[step.legIndex + 1]?.type === 'ride' ? step.legIndex + 1 : -1;
    else if (step.kind === 'board') i = step.legIndex;
  }
  return wanted(legs[i]) ? i : -1;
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
 *   stopId: string, stopIds: string[], scheduledMs: number|null, row: {seenMs: number, targetMs: number, lonLat?: number[]}|null, network?: 'metrobus',
 *   siblings: number[], choiceKey: string|null, seq: number}|null} `gone`: the followed bus is over and nothing replaces it
 */
export const busMarkerTarget = ({ live, planned = null, view, step = null, nowMs, toWall, choiceKey = null, prev = null }) => {
  if (!live || !toWall) return null;
  const legIndex = legIndexOf(live, view, step);
  if (legIndex < 0) return null;
  const leg = live.legs[legIndex];
  const chosen = plannedDeparture(leg) ?? { atMin: leg.departMin, line: leg.departLine, headsign: leg.departHeadsign, live: false };
  // MetroBus rows may carry the estimation's own GPS position (`lonLat`, from almex); a row without it is minutes only.
  const rowOf = (d) => (d.live && d.seenMs != null ? { seenMs: d.seenMs, targetMs: d.targetMs ?? toWall(d.atMin), ...(d.lonLat && { lonLat: d.lonLat }) } : null);
  const answerOf = (like) => leg.departures.filter((d) => d.live && d.seenMs != null && sameBus(d, like));
  const before = prev && prev.journeyId === live.id && prev.legIndex === legIndex && prev.choiceKey === choiceKey ? prev : null;

  const build = (follow, row, siblings, seq, gone) => {
    const timetable = planned?.legs?.[legIndex]?.departures
      .filter((d) => !d.live && sameBus(d, follow) && Math.abs(d.atMin - follow.atMin) <= LOCK_MATCH_MIN);
    const scheduled = nearest(timetable ?? [], follow.atMin);
    return {
      id: `${live.id}|${legIndex}|${seq}`, ...(gone && { gone: true }), journeyId: live.id, legIndex, ...(networkOf(leg) && { network: networkOf(leg) }),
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
    const hit = followRow(answer, before.atMin, before.siblings);
    if (hit) {
      followed = build(hit, rowOf(hit), answer.filter((d) => d !== hit).map((d) => d.atMin), before.seq, false);
    }
  }

  // 2. The Journey's departure is another bus than the followed one: the marker goes to it, earlier or later.
  if (!sameBus(chosen, followed) || Math.abs(chosen.atMin - followed.atMin) > SAME_ROW_MIN) return fresh(chosen, before.seq + 1);

  // 3. The same bus, over (judged on the row that is kept): a tombstone until the Journey moves on.
  const due = followed.row ? followed.row.targetMs : toWall(followed.atMin);
  if (followed.gone || nowMs > due + ROW_ENDED_MS) return followed.gone ? followed : build(followed, followed.row, followed.siblings, before.seq, true);
  return followed;
};
