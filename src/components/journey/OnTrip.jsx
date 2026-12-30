// The On trip view (#173, design spec #175 section 4): the opened Journey as steps with the current one marked.
// `progress` (useLiveJourney) infers boarding and alighting from the User Location and falls back to the clock (CONTEXT.md).
import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { CheckCircle2, ChevronLeft, X } from 'lucide-react';
import { useTranslation } from '../../i18n';
import { formatClock, plannedDeparture, isTransferWalk } from '../../services/journeyPlanner/journeyShape';
import { sameBus } from '../../services/journeyPlanner/liveJourney';
import { tripDot, isGoodFix } from '../../services/journeyPlanner/tripDot';
import { legStopXY, legColor } from '../../services/journeyPlanner/journeyOverlay';
import { walkTo } from '../../services/journeyPlanner/walkPace';
import { createWalkLog } from '../../services/journeyPlanner/fieldLog';
import { quiet, card, rowStyle, CARD_BG } from './journeyStyles';
import { Live, WalkTile, PlaceText, PlaceMark, WalkText, WalkSize, Badges, Countdown, LegBadge, LegNotice } from './journeyParts';
import { EntrySign, ExitSign } from './EntryExitSigns';
import EndTripDialog from './EndTripDialog';
import { useLiveNotices, offTimetable } from '../StationTimetable';
import { JOURNEY_BACK } from '../../utils/androidBack';

// "End of service" as on the boards: in a night that is not in Metro's timetable it is not said of a Metro leg (ADR-0033 decisions 15 and 16a).
function ServiceEnded({ leg, now }) {
  const { t } = useTranslation();
  const metro = leg.mode === 'metro';
  const off = useLiveNotices(metro ? { stop_id: leg.from.id, name: leg.from.name } : undefined, 'metrovalencia', metro ? leg.lines : [], now)
    .filter((n) => offTimetable(n, 'metrovalencia'));
  if (!off.length) return <div style={quiet}>{t('stationPanel.serviceEnded')}</div>;
  return off.some((n) => n.kind === 'allNight') ? <div style={quiet}>{t('stationPanel.allNight')}</div> : null;
}

function StepCard({ status, children }) {
  return (
    <div style={{ ...card, position: 'relative', borderColor: status === 'current' ? 'var(--accent-ui)' : 'var(--border-color)' }}>
      {status === 'done' && <CheckCircle2 size={14} style={{ position: 'absolute', top: 10, right: 10, color: 'var(--text-secondary)' }} />}
      {children}
    </div>
  );
}

// Stops on the ride as one plain list on a connector line (the ride's line colour for Metro): small dots for
// intermediate stops, ring dots for board and final stop, the blue GPS dot (`gps`: fractional index + weak) floats on the line at the user's place.
function StopList({ leg, gps }) {
  const { t } = useTranslation();
  const last = leg.stopNames.length - 1;
  const box = useRef(null);
  const rows = useRef([]);
  const [centres, setCentres] = useState([]);
  // Row heights differ, so centres are measured on every render and on resize (font scale).
  const measure = () => {
    const c = rows.current.map((r) => (r ? r.offsetTop + r.offsetHeight / 2 : 0));
    setCentres((prev) => (prev.length === c.length && prev.every((v, i) => v === c[i]) ? prev : c));
  };
  useLayoutEffect(measure);
  useEffect(() => {
    if (typeof ResizeObserver === 'undefined' || !box.current) return undefined;
    const ro = new ResizeObserver(measure);
    ro.observe(box.current);
    return () => ro.disconnect();
  }, []);
  const lo = gps ? Math.floor(gps.index) : 0;
  const y = gps ? (centres[lo] ?? 0) + ((centres[Math.min(last, lo + 1)] ?? 0) - (centres[lo] ?? 0)) * (gps.index - lo) : 0;
  const color = legColor(leg);
  return (
    <div data-testid="stop-list">
      <div ref={box} style={{ position: 'relative', display: 'flex', flexDirection: 'column' }}>
        <div style={{ position: 'absolute', left: 'calc(.875rem + 12px)', top: 8, bottom: 8, width: 2, background: color }} />
        {leg.stopNames.map((name, i) => {
          const end = i === 0 || i === last;
          let dot = <span style={{ width: 6, height: 6, borderRadius: '50%', background: color }} />;
          if (end) dot = <span style={{ width: 12, height: 12, borderRadius: '50%', boxSizing: 'border-box', border: `3px solid ${color}`, background: CARD_BG }} />;
          return (
            <div key={`${leg.stopIds[i]}-${i}`} ref={(el) => { rows.current[i] = el; }} data-testid="stop-row" style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '3px 0' }}>
              <span style={{ display: 'inline-flex', width: '.875rem', height: '.875rem', marginRight: -4, flexShrink: 0 }}>
                {i === 0 && <EntrySign size={14} />}
                {i === last && <ExitSign size={14} />}
              </span>
              <span style={{ width: 14, display: 'inline-flex', justifyContent: 'center', flexShrink: 0, position: 'relative' }}>
                {dot}
              </span>
              <span style={{ flex: 1, minWidth: 0, fontSize: end ? '.85rem' : '.74rem', fontWeight: end ? 800 : 600 }}>{name}</span>
            </div>
          );
        })}
        {gps && (
          <div aria-hidden="true" data-testid="trip-gps-dot" data-stop={lo} data-weak={String(gps.weak)} className={`trip-gps-dot${gps.weak ? ' weak' : ''}`} style={{ transform: `translateY(${y - 7}px)` }}>
            <span />
          </div>
        )}
      </div>
      <div data-testid="get-off-here" style={{ ...quiet, color: 'var(--exit-sign)', paddingLeft: 'calc(.875rem + 30px)' }}>{t('journey.getOffHere')}</div>
    </div>
  );
}

/**
 * @param {object} props
 * @param {object} props.journey A live Journey (liveJourney output).
 * @param {{steps: object[], current: number, arrived: boolean}} props.progress tripView of the trip state
 * @param {number} props.nowMin
 * @param {[number, number]|null} props.position
 * @param {number} props.paceMps
 * @param {string} props.destinationName
 * @param {() => void} props.onBack End the trip and leave to the Journey Option list (asked first: going back exits navigation).
 * @param {() => void} props.onEnd End the trip and go back to the detail (asked first).
 */
export default function OnTrip({ journey, progress, nowMin, position, fixAtMs = null, fixAccuracy = null, wallMs = 0, paceMps, destinationName, theme, noticesOf, onBack, onEnd }) {
  const { t } = useTranslation();
  const [confirming, setConfirming] = useState(false);
  // Android Back asks to leave the trip; with the dialog open, the dialog answers first (END_TRIP_BACK). A press used here is cancelled.
  useEffect(() => {
    const onAndroidBack = (e) => { e.preventDefault(); setConfirming('back'); };
    window.addEventListener(JOURNEY_BACK, onAndroidBack);
    return () => window.removeEventListener(JOURNEY_BACK, onAndroidBack);
  }, []);
  const { arrived } = progress;
  const lastStep = progress.steps.length - 1;
  // The arrival rests on the next departure to catch; none left: the trip follows the user, which is live.
  const toBoard = progress.steps.slice(progress.current).find((s) => s.kind === 'board');
  const live = !toBoard || Boolean(plannedDeparture(journey.legs[toBoard.legIndex])?.live);
  const left = Math.max(0, Math.ceil(journey.arriveMin - nowMin));

  // Field log: the first walk's estimate against the real walk time.
  const walkLog = useMemo(() => createWalkLog(), []);
  const firstWalk = journey.legs[0];
  const firstWalkDone = progress.steps[0]?.status === 'done';
  useEffect(() => {
    if (firstWalk.type !== 'walk') return;
    if (firstWalkDone) walkLog.finish();
    else walkLog.start(firstWalk.minutes - firstWalk.platformMin, firstWalk.metres);
  }, [walkLog, firstWalk, firstWalkDone]);

  return (
    <div style={{ padding: '8px 12px 12px', display: 'flex', flexDirection: 'column', gap: 8 }} data-testid="journey-on-trip">
      {/* Stays at the top of the sheet while the steps scroll under it; bleeds over the body padding so nothing shows through. */}
      <div data-testid="journey-trip-header" style={{ position: 'sticky', top: 0, zIndex: 2, display: 'flex', alignItems: 'center', gap: 8, margin: '-8px -12px 0', padding: '8px 12px', background: 'var(--bg-panel-solid)' }}>
        {/* Back sits outside the card, as on Journey detail */}
        <button type="button" className="hit-area" onClick={() => setConfirming('back')} aria-label={t('journey.backToDetail')} data-testid="journey-trip-back" style={{ '--hit-r': '-4px', border: 'none', background: 'none', color: 'var(--text-secondary)', cursor: 'pointer', display: 'inline-flex', padding: 0 }}>
          <ChevronLeft size={18} />
        </button>
        <div style={{ ...card, flex: 1, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
          <span style={{ flex: 1, display: 'inline-flex', alignItems: 'baseline', gap: 5, fontSize: '.9rem' }}>
            <Live on={(!arrived && live) || null} />
            {arrived ? t('journey.arrived') : <>{t('journey.arrive')} <b>{formatClock(journey.arriveMin)}</b></>}
            {!arrived && <span style={quiet}>{t('journey.minLeft', { n: left })}</span>}
          </span>
          <button type="button" className="hit-area" onClick={() => setConfirming(true)} aria-label={t('journey.endTrip')} data-testid="journey-end" style={{ border: 'none', background: 'none', color: 'var(--text-primary)', cursor: 'pointer', display: 'inline-flex', padding: 0 }}>
            <X size={18} />
          </button>
        </div>
      </div>
      <div style={{ position: 'relative', display: 'flex', flexDirection: 'column', gap: 10, marginTop: 4 }}>
        <div style={{ position: 'absolute', left: 24, top: 0, bottom: 0, width: 2, background: 'var(--border-color)' }} />
        {progress.steps.map((step, i) => {
          const leg = journey.legs[step.legIndex];
          const { status } = step;
          // Only a line still to take says its notice: on the Board card, on the Ride card once aboard.
          const said = step.kind !== 'walk' && status !== 'done' ? noticesOf?.(leg) : null;
          const tail = i === lastStep && (
            <div style={quiet}>
              {arrived
                ? t('journey.arrivedAt', { name: destinationName, time: formatClock(Math.min(nowMin, journey.arriveMin)) })
                : t('journey.arriveAt', { time: formatClock(journey.arriveMin) })}
            </div>
          );
          if (step.kind === 'walk') {
            // After Leg 0 only a good fix counts the metres down: an old one can be from before the ride.
            const here = status === 'current' && position && leg.to.coordinates && (step.legIndex === 0 || isGoodFix({ fixAtMs, accuracy: fixAccuracy }, wallMs));
            const rest = here ? walkTo(position, leg.to.coordinates, paceMps, leg.platformMin, leg) : leg;
            return (
              <div key={i} data-testid="trip-step" data-status={status}>
                <StepCard status={status}>
                  <div style={rowStyle}>
                    <WalkTile transfer={isTransferWalk(journey.legs, step.legIndex)} />
                    <WalkText leg={leg} transfer={isTransferWalk(journey.legs, step.legIndex)} />
                    {status !== 'done' && <span style={{ ...quiet, whiteSpace: 'nowrap', flexShrink: 0 }}><WalkSize leg={rest} /></span>}
                  </div>
                  {tail}
                </StepCard>
              </div>
            );
          }
          if (step.kind === 'board') {
            const departure = plannedDeparture(leg) ?? { atMin: leg.departMin, live: false };
            // Same Line and headsign: the second time has no badge of its own.
            const following = leg.departures.find((d) => d.atMin > departure.atMin && !d.cancelled && sameBus(d, departure));
            const line = departure.line ?? leg.lines[0];
            return (
              <div key={i} data-testid="trip-step" data-status={status}>
                <StepCard status={status}>
                  <div style={{ ...rowStyle, gap: 5, justifyContent: 'space-between' }}>
                    <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5, minWidth: 0, flex: 1 }}>
                      <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4, flexShrink: 0 }}><EntrySign size={14} />{t('journey.board')}</span>
                      <LegBadge leg={leg} line={line} mark={said?.marks[line]} />
                      <span data-testid="board-headsign" style={{ flex: 1, minWidth: 0, fontSize: '.76rem', lineHeight: 1.15, display: '-webkit-box', WebkitBoxOrient: 'vertical', WebkitLineClamp: 2, overflow: 'hidden' }}>{departure.headsign ?? leg.headsign}</span>
                    </span>
                    {status !== 'done' && (
                      <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4, flexShrink: 0 }}>
                        <Countdown departure={departure} state="next" compact nowMin={nowMin} theme={theme} />
                        {following && <span data-testid="next-departure" style={{ display: 'inline-flex' }}><Countdown departure={following} state="later" compact nowMin={nowMin} theme={theme} /></span>}
                      </span>
                    )}
                  </div>
                  {said && <LegNotice leg={leg} said={said} now={wallMs} />}
                  {/* The walk or the previous ride named the stop; only a first leg that is a ride has not. */}
                  {step.legIndex === 0 && <div data-testid="board-stop" style={{ ...quiet, display: 'flex', alignItems: 'center', gap: 4 }}><PlaceMark place={leg.from} />{leg.from.name}</div>}
                  {leg.missedMin != null && <div style={quiet}>{t('journey.missed', { time: formatClock(leg.missedMin) })}</div>}
                  {leg.serviceEnded && <ServiceEnded leg={leg} now={wallMs} />}
                  {tail}
                </StepCard>
              </div>
            );
          }
          // The dot lives on the current Ride, or on the next one while the user waits at its boarding stop.
          const waiting = status === 'next' && progress.steps[i - 1]?.kind === 'board' && progress.current === i - 1;
          const gps = status === 'current' || waiting
            ? tripDot(leg, { kind: waiting ? 'board' : 'ride', nowMin, wallMs, position, accuracy: fixAccuracy, fixAtMs, stopXY: legStopXY(leg) })
            : null;
          return (
            <div key={i} data-testid="trip-step" data-status={status}>
              <StepCard status={status}>
                <div style={rowStyle}>
                  <Badges leg={leg} marks={said?.marks} />
                  <span style={{ flex: 1 }}><PlaceText i18nKey="journey.rideStops" count={leg.stopIds.length - 1} param="stop" place={leg.to} /></span>
                </div>
                {said && progress.steps[i - 1]?.status === 'done' && <LegNotice leg={leg} said={said} now={wallMs} />}
                <StopList leg={leg} gps={gps} />
                {tail}
              </StepCard>
            </div>
          );
        })}
      </div>
      {confirming && <EndTripDialog onKeep={() => setConfirming(false)} onEnd={() => { const back = confirming === 'back'; setConfirming(false); (back ? onBack : onEnd)(); }} />}
    </div>
  );
}
