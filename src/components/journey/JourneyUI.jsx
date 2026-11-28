// The journey planner body that replaces a sheet body (#172, design spec #175 sections 1-3).
// Look and behaviour follow the approved prototype; no map drawing in v1.
import React, { useEffect, useState } from 'react';
import { ChevronLeft, ChevronRight, Footprints, Navigation, Radio } from 'lucide-react';
import { useTranslation } from '../../i18n';
import { MetroLineBadge, BusLineBadge } from '../StationTimetable';
import { countdownHeat, countdownLabel, countdownUnit } from '../../utils/countdownHeat';
import { timeUnitStyle } from '../splitStyles';
import { formatClock, leaveWithin } from '../../services/journeyPlanner/journeyShape';
import { useJourneyPlan } from './useJourneyPlan';

const TICK_MS = 30000;
const minutesNow = () => { const d = new Date(); return d.getHours() * 60 + d.getMinutes() + d.getSeconds() / 60; };

// "Now" in service-day minutes, refreshed every 30 s.
function useNowMin() {
  const [now, setNow] = useState(minutesNow);
  useEffect(() => {
    const id = setInterval(() => setNow(minutesNow()), TICK_MS);
    return () => clearInterval(id);
  }, []);
  return now;
}

const quiet = { fontSize: '.7rem', color: 'var(--text-secondary)', fontWeight: 700 };
const card = {
  background: 'color-mix(in srgb, var(--bg-panel-solid), white 9%)', border: '1px solid var(--border-color)', borderRadius: 12,
  boxShadow: '0 1px 3px rgba(0,0,0,.12)', padding: '10px 12px', display: 'flex', flexDirection: 'column', gap: 8,
};
const rowStyle = { display: 'flex', alignItems: 'center', gap: 8, fontSize: '.85rem', fontWeight: 700 };

const Live = ({ on }) => on && <Radio size={11} className="pulse" style={{ color: '#4CAF50', flexShrink: 0 }} />;

const WalkChip = ({ minutes }) => {
  const { t } = useTranslation();
  return (
    <span style={{ fontSize: '0.74rem', fontWeight: 700, color: 'var(--text-secondary)', whiteSpace: 'nowrap', flexShrink: 0, display: 'inline-flex', alignItems: 'center', gap: 3 }}>
      <Footprints size={11} />{minutes} {t('common.min')}
    </span>
  );
};

const Badges = ({ leg }) => (
  <span style={{ display: 'inline-flex', gap: 3 }}>
    {leg.lines.map((line) => (leg.mode === 'bus' ? <BusLineBadge key={line} line={line} /> : <MetroLineBadge key={line} line={line} />))}
  </span>
);

const Mins = ({ value, live }) => {
  const { t } = useTranslation();
  return (
    <span style={{ display: 'inline-flex', alignItems: 'baseline', gap: 3, whiteSpace: 'nowrap' }}>
      <Live on={live} />
      <span style={{ fontSize: '1.15rem', fontWeight: 800, fontVariantNumeric: 'tabular-nums' }}>{value}</span>
      <span style={{ fontSize: '.68rem', color: 'var(--text-secondary)', fontWeight: 700 }}>{t('common.min')}</span>
    </span>
  );
};

const Chain = ({ legs }) => (
  <div style={{ display: 'flex', alignItems: 'center', gap: 5, flexWrap: 'wrap' }}>
    {legs.map((leg, i) => (
      <React.Fragment key={i}>
        {i > 0 && <ChevronRight size={11} style={{ color: 'var(--text-secondary)', flexShrink: 0 }} />}
        {leg.type === 'walk' ? <WalkChip minutes={leg.minutes} /> : <Badges leg={leg} />}
      </React.Fragment>
    ))}
  </div>
);

const firstRide = (journey) => journey.legs.find((l) => l.type === 'ride');
const plannedDeparture = (ride) => ride?.departures.find((d) => d.atMin === ride.departMin);
const isLive = (journey) => Boolean(plannedDeparture(firstRide(journey))?.live);

function LeaveArrive({ journey, nowMin }) {
  const { t } = useTranslation();
  return (
    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', fontSize: '.78rem', color: 'var(--text-secondary)' }}>
      <span style={{ display: 'inline-flex', alignItems: 'baseline', gap: 4 }}>
        {firstRide(journey)
          ? <>{t('journey.leaveWithin')} <Live on={isLive(journey)} /><b style={{ color: 'var(--text-primary)' }}>{leaveWithin(journey, nowMin)} {t('common.min')}</b></>
          : t('journey.leaveNow')}
      </span>
      <span>{t('journey.arrive')} <b style={{ color: 'var(--text-primary)' }}>{formatClock(journey.arriveMin)}</b></span>
    </div>
  );
}

// The existing departure look: heat colour, number, unit; Radio marks a live value.
function Countdown({ departure, state, first, nowMin, theme }) {
  const { t } = useTranslation();
  const seconds = Math.max(0, (departure.atMin - nowMin) * 60);
  const unit = countdownUnit(seconds);
  return (
    <span
      data-state={state}
      style={{
        display: 'inline-flex', alignItems: 'center', gap: 4, padding: '3px 6px', borderRadius: 6,
        background: 'rgba(0, 0, 0, 0.14)', opacity: state === 'missed' ? 0.45 : 1,
        outline: state === 'next' ? '1px solid var(--accent-ui)' : 'none',
      }}
    >
      <Live on={departure.live} />
      <span style={{ fontSize: '0.86rem', fontWeight: 800, fontVariantNumeric: 'tabular-nums', color: countdownHeat(seconds, theme), whiteSpace: 'nowrap' }}>
        {first && unit ? `${t('journey.inPrefix')} ` : ''}{countdownLabel(seconds, t('common.due'))}
        {unit && <span style={timeUnitStyle({ compact: false, unit, baseFontSize: '0.68rem' })}>{t(`common.${unit}`)}</span>}
      </span>
    </span>
  );
}

function Row({ journey, nowMin, onClick }) {
  return (
    <button type="button" data-testid="journey-row" onClick={onClick} style={{ ...card, width: '100%', textAlign: 'left', color: 'var(--text-primary)', cursor: 'pointer' }}>
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
        <Chain legs={journey.legs} />
        <Mins value={journey.totalMin} live={isLive(journey)} />
      </div>
      <LeaveArrive journey={journey} nowMin={nowMin} />
    </button>
  );
}

function RideDepartures({ leg, nowMin, theme }) {
  // Live departures first, then timetable ones; before the planned departure = missed, the planned one is outlined.
  const shown = [...leg.departures.filter((d) => d.live), ...leg.departures.filter((d) => !d.live)].slice(0, 5);
  return (
    <div style={{ display: 'flex', gap: 5, flexWrap: 'wrap', justifyContent: 'flex-end' }}>
      {shown.map((d, i) => (
        <Countdown
          key={`${d.atMin}-${d.line ?? ''}`}
          departure={d}
          first={i === 0}
          nowMin={nowMin}
          theme={theme}
          state={d.atMin < leg.departMin ? 'missed' : d.atMin === leg.departMin ? 'next' : 'later'}
        />
      ))}
    </div>
  );
}

function Detail({ journey, nowMin, theme, onBack, onGo }) {
  const { t } = useTranslation();
  const last = journey.legs.length - 1;
  return (
    <div style={{ padding: '0 12px 12px', display: 'flex', flexDirection: 'column', gap: 8 }}>
      {onGo && (
        <div style={{ alignSelf: 'flex-end' }}>
          <button
            type="button"
            onClick={() => onGo(journey)}
            data-testid="journey-go"
            style={{
              display: 'inline-flex', alignItems: 'center', gap: 8, height: 48, padding: '0 22px', borderRadius: 24, border: 'none',
              background: 'var(--accent-ui)', color: 'var(--bg-base)', fontSize: '1.05rem', fontWeight: 900, cursor: 'pointer',
              boxShadow: '0 4px 14px rgba(0,0,0,.35)',
            }}
          >
            <Navigation size={18} /> {t('journey.go')}
          </button>
        </div>
      )}
      <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
        <button type="button" onClick={onBack} aria-label={t('journey.allOptions')} style={{ border: 'none', background: 'none', color: 'var(--text-secondary)', cursor: 'pointer', padding: 0, display: 'inline-flex' }}>
          <ChevronLeft size={18} />
        </button>
        <div style={{ ...card, flex: 1, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
          <Chain legs={journey.legs} />
          <Mins value={journey.totalMin} live={isLive(journey)} />
        </div>
      </div>
      <div style={card}><LeaveArrive journey={journey} nowMin={nowMin} /></div>
      <div style={{ position: 'relative', display: 'flex', flexDirection: 'column', gap: 10, marginTop: 4 }}>
        <div style={{ position: 'absolute', left: 24, top: 0, bottom: 0, width: 2, background: 'var(--border-color)' }} />
        {journey.legs.map((leg, i) => (
          <div key={i} data-testid="journey-step" style={{ ...card, position: 'relative' }}>
            {leg.type === 'walk' ? (
              <div style={rowStyle}>
                <WalkChip minutes={leg.minutes} />
                <span style={{ flex: 1 }}>{t('journey.walkTo', { name: leg.to.name })}</span>
                <span style={quiet}>{leg.minutes} {t('common.min')}</span>
              </div>
            ) : (
              <>
                <div style={rowStyle}>
                  <Badges leg={leg} />
                  <span style={{ flex: 1, minWidth: 0 }}>{leg.lines.join(', ')} – {leg.headsign}</span>
                  <span style={quiet}>{t('journey.stops', { n: leg.stopIds.length - 1 })}</span>
                </div>
                <RideDepartures leg={leg} nowMin={nowMin} theme={theme} />
              </>
            )}
            {i === last && <div style={{ fontWeight: 700, fontSize: '.85rem' }}>{leg.to.name}</div>}
          </div>
        ))}
      </div>
    </div>
  );
}

/**
 * @param {object} props
 * @param {object|null} props.origin Place of the User Location, null until a fix arrives.
 * @param {object} props.destination Place
 * @param {() => void} props.onBack Back to the normal sheet body.
 * @param {(journey: object) => void} [props.onGo] GO shows only when given.
 */
export default function JourneyUI({ origin, destination, theme = 'dark', onBack, onGo, failure, onRetry }) {
  const { t } = useTranslation();
  const { plan, loading, error } = useJourneyPlan(origin, destination);
  const nowMin = useNowMin();
  const [selectedId, setSelectedId] = useState(null);
  const selected = plan?.journeys.find((j) => j.id === selectedId);

  let body;
  if (error) body = <div role="status" style={{ ...quiet, padding: '0 12px' }}>{t('journey.error')}</div>;
  else if (failure && !origin) {
    body = (
      <div role="status" style={{ ...quiet, padding: '0 12px', display: 'flex', flexDirection: 'column', gap: 6, alignItems: 'flex-start' }}>
        <span>{t(`locate.${failure}`)}</span>
        {onRetry && <button type="button" onClick={onRetry} style={{ border: 'none', background: 'none', padding: 0, cursor: 'pointer', color: 'var(--text-primary)', fontWeight: 800, fontSize: '.78rem' }}>{t('journey.retry')}</button>}
      </div>
    );
  } else if (loading || !plan) body = <div role="status" style={{ ...quiet, padding: '0 12px' }}>{t(origin ? 'journey.planning' : 'journey.waitingForLocation')}</div>;
  else if (selected) body = <Detail journey={selected} nowMin={nowMin} theme={theme} onBack={() => setSelectedId(null)} onGo={onGo} />;
  else {
    body = (
      <div style={{ display: 'flex', flexDirection: 'column', gap: 8, padding: '0 12px 12px' }}>
        {plan.status === 'noServiceNow' && <div role="status" style={{ ...quiet, fontSize: '.78rem' }}>{t('journey.noService')}</div>}
        {plan.journeys.map((j) => <Row key={j.id} journey={j} nowMin={nowMin} onClick={() => setSelectedId(j.id)} />)}
      </div>
    );
  }

  return (
    <div data-testid="journey-ui" style={{ flex: '1 1 auto', minHeight: 0, overflowY: 'auto', display: 'flex', flexDirection: 'column' }}>
      {!selected && (
        <div style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '8px 12px' }}>
          <button type="button" onClick={onBack} aria-label={t('journey.backToSheet')} style={{ border: 'none', background: 'none', padding: 0, cursor: 'pointer', color: 'var(--text-primary)', display: 'inline-flex' }}>
            <ChevronLeft size={16} />
          </button>
          <span style={{ fontWeight: 700, fontSize: '.85rem', minWidth: 0, flex: 1, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
            {t('journey.to', { name: destination.name })}
          </span>
        </div>
      )}
      {body}
    </div>
  );
}
