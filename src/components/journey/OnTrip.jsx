// The On trip view (#173, design spec #175 section 4): the opened Journey as steps with the current one marked.
// Progress comes from position and the clock, never from detecting that the user boarded (CONTEXT.md).
import React, { useEffect, useMemo } from 'react';
import { CheckCircle2, MapPin, Navigation, X } from 'lucide-react';
import { useTranslation } from '../../i18n';
import { formatClock, plannedDeparture } from '../../services/journeyPlanner/journeyShape';
import { tripProgress } from '../../services/journeyPlanner/tripProgress';
import { walkTo } from '../../services/journeyPlanner/walkPace';
import { createWalkLog } from '../../services/journeyPlanner/fieldLog';
import { quiet, card, rowStyle } from './journeyStyles';
import { Live, WalkChip, Badges, Mins, Countdown } from './journeyParts';

function StepCard({ status, children }) {
  return (
    <div style={{ ...card, position: 'relative', opacity: status === 'done' ? 0.55 : 1, borderColor: status === 'current' ? 'var(--accent-ui)' : 'var(--border-color)' }}>
      {status === 'done' && <CheckCircle2 size={14} style={{ position: 'absolute', top: 10, right: 10, color: 'var(--text-secondary)' }} />}
      {children}
    </div>
  );
}

// "Stops on route" chips (BusLineInspector look), stacked: the vehicle's stop carries the Navigation marker.
function StopList({ leg, at }) {
  const { t } = useTranslation();
  const last = leg.stopNames.length - 1;
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
      {leg.stopNames.map((name, i) => (
        <div
          key={`${leg.stopIds[i]}-${i}`}
          style={{
            display: 'flex', alignItems: 'center', gap: 6, padding: '4px 8px', borderRadius: 6,
            border: `1px solid ${i === at ? 'var(--accent-ui)' : 'var(--border-color)'}`, background: 'var(--bg-hover, rgba(255,255,255,0.06))',
            fontSize: '0.74rem', fontWeight: i === at || i === last ? 800 : 600, opacity: i < at ? 0.5 : 1,
          }}
        >
          {i === at ? <Navigation size={10} style={{ color: 'var(--accent-ui)' }} /> : <MapPin size={10} style={{ color: 'var(--text-secondary)' }} />}
          <span style={{ flex: 1, minWidth: 0 }}>{name}</span>
          {i === last && <span style={{ ...quiet, color: 'var(--accent-ui)' }}>{t('journey.getOffHere')}</span>}
        </div>
      ))}
    </div>
  );
}

/**
 * @param {object} props
 * @param {object} props.journey A live Journey (liveJourney output).
 * @param {number} props.nowMin
 * @param {[number, number]|null} props.position
 * @param {number} props.paceMps
 * @param {string} props.destinationName
 * @param {() => void} props.onEnd Back to the detail.
 */
export default function OnTrip({ journey, nowMin, position, paceMps, destinationName, theme, onEnd }) {
  const { t } = useTranslation();
  const progress = useMemo(() => tripProgress(journey, { nowMin, position }), [journey, nowMin, position]);
  const { arrived } = progress;
  const lastStep = progress.steps.length - 1;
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
    <div style={{ padding: '0 12px 12px', display: 'flex', flexDirection: 'column', gap: 8 }} data-testid="journey-on-trip">
      <div style={{ ...card, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
        <span style={{ display: 'inline-flex', alignItems: 'baseline', gap: 5, fontSize: '.9rem' }}>
          <Live on={!arrived} />
          {arrived ? t('journey.arrived') : <>{t('journey.arrive')} <b>{formatClock(journey.arriveMin)}</b></>}
          {!arrived && <span style={quiet}>{t('journey.minLeft', { n: left })}</span>}
        </span>
        <button type="button" onClick={onEnd} aria-label={t('journey.endTrip')} data-testid="journey-end" style={{ border: 'none', background: 'none', color: 'var(--text-primary)', cursor: 'pointer', display: 'inline-flex', padding: 0 }}>
          <X size={18} />
        </button>
      </div>
      <div style={{ position: 'relative', display: 'flex', flexDirection: 'column', gap: 10, marginTop: 4 }}>
        <div style={{ position: 'absolute', left: 24, top: 0, bottom: 0, width: 2, background: 'var(--border-color)' }} />
        {progress.steps.map((step, i) => {
          const leg = journey.legs[step.legIndex];
          const { status } = step;
          const tail = i === lastStep && (
            <div style={quiet}>
              {arrived
                ? t('journey.arrivedAt', { name: destinationName, time: formatClock(Math.min(nowMin, journey.arriveMin)) })
                : t('journey.arriveAt', { time: formatClock(journey.arriveMin) })}
            </div>
          );
          if (step.kind === 'walk') {
            const rest = status === 'current' && position ? walkTo(position, leg.to.coordinates, paceMps, leg.platformMin) : leg;
            return (
              <div key={i} data-testid="trip-step" data-status={status}>
                <StepCard status={status}>
                  <div style={rowStyle}>
                    <WalkChip minutes={rest.minutes} />
                    <span style={{ flex: 1 }}>{t('journey.walkTo', { name: leg.to.name })}</span>
                    {status !== 'done' && <><span style={quiet}>{rest.metres} m</span><Mins value={rest.minutes} live={status === 'current'} /></>}
                  </div>
                  {tail}
                </StepCard>
              </div>
            );
          }
          if (step.kind === 'board') {
            const departure = plannedDeparture(leg) ?? { atMin: leg.departMin, live: false };
            return (
              <div key={i} data-testid="trip-step" data-status={status}>
                <StepCard status={status}>
                  <div style={{ ...rowStyle, flexWrap: 'wrap' }}>
                    <span>{t('journey.board')}</span>
                    <Badges leg={leg} />
                    <span style={{ flex: 1, minWidth: 0 }}>{t('journey.boardTowardsAt', { headsign: departure.headsign ?? leg.headsign, stop: leg.from.name })}</span>
                    {status !== 'done' && <Countdown departure={departure} state="next" first nowMin={nowMin} theme={theme} />}
                  </div>
                  {leg.missedMin != null && <div style={quiet}>{t('journey.missed', { time: formatClock(leg.missedMin) })}</div>}
                  {tail}
                </StepCard>
              </div>
            );
          }
          return (
            <div key={i} data-testid="trip-step" data-status={status}>
              <StepCard status={status}>
                <div style={rowStyle}>
                  <Badges leg={leg} />
                  <span style={{ flex: 1 }}>{t('journey.rideStops', { n: leg.stopIds.length - 1, stop: leg.to.name })}</span>
                </div>
                <StopList leg={leg} at={status === 'current' ? progress.stopIndex : status === 'done' ? leg.stopIds.length : -1} />
                {tail}
              </StepCard>
            </div>
          );
        })}
      </div>
    </div>
  );
}
