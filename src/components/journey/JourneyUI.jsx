// The journey planner body that replaces a sheet body (#172, design spec #175 sections 1-3).
// Look and behaviour follow the approved prototype; no map drawing in v1.
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { ChevronLeft, ChevronRight, Heart } from 'lucide-react';
import { useTranslation } from '../../i18n';
import { WalkMark } from '../ModeMarks';
import { showsClock } from '../../utils/countdownHeat';
import { formatClock, leaveWithin, firstRide, isLive, plannedDeparture, isTransferWalk } from '../../services/journeyPlanner/journeyShape';
import { sameTerminus } from '../../services/journeyPlanner/terminusName';
import { useJourneyPlan } from './useJourneyPlan';
import { useLiveJourney } from './useLiveJourney';
import { quiet, card, rowStyle } from './journeyStyles';
import { formatKm } from '../../utils/formatKm';
import { Live, WalkChip, WalkTile, CountText, PlaceMark, WalkText, WalkSize, Badges, Mins, DepartureLine, LegNotice } from './journeyParts';
import { useLegNotices } from './useLegNotices';
import NoticeLine from '../NoticeLine';
import { useLiveNotices, offTimetable } from '../StationTimetable';
import { walkMinutesShown } from '../../services/journeyPlanner/walkPace';
import OnTrip from './OnTrip';
import ToField from './ToField';
import PlanningTrain from './PlanningTrain';
import { reportRoute, reportUsage } from '../../utils/telemetry';
import { JOURNEY_BACK } from '../../utils/androidBack';
import { pendingTrip, saveTrip, clearTrip } from '../../utils/tripStore';

const REPLAN_MIN_INTERVAL_MS = 60000;

const EXERCISE_RED = 'var(--status-off-text)';

// The walking Journey is exercise: the walking figure and a heart (icons, not emoji) plus a short caption.
function Exercise() {
  const { t } = useTranslation();
  return (
    <span data-testid="journey-exercise" style={{ display: 'inline-flex', alignItems: 'center', gap: 4, padding: '1px 7px 1px 5px', borderRadius: 999, background: `color-mix(in srgb, ${EXERCISE_RED} 14%, transparent)`, color: EXERCISE_RED, fontSize: '.72rem', fontWeight: 800, whiteSpace: 'nowrap', flexShrink: 0 }}>
      <WalkMark size={14} />
      <Heart size={11} fill="currentColor" aria-hidden="true" />
      {t('journey.exercise')}
    </span>
  );
}

const Chain = ({ legs, noticesOf }) => (
  <div style={{ display: 'flex', alignItems: 'center', gap: 5, flexWrap: 'wrap' }}>
    {legs.map((leg, i) => (
      <span key={i} style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}>
        {i > 0 && <ChevronRight size={11} style={{ color: 'var(--text-secondary)', flexShrink: 0 }} />}
        {leg.type === 'walk' ? <WalkChip minutes={walkMinutesShown(leg)} /> : <Badges leg={leg} marks={noticesOf(leg).marks} />}
      </span>
    ))}
    {legs.every((leg) => leg.type === 'walk') && <Exercise />}
  </div>
);

function LeaveArrive({ journey, nowMin }) {
  const { t } = useTranslation();
  const within = leaveWithin(journey, nowMin);
  const byClock = showsClock(within * 60);
  return (
    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', fontSize: '.78rem', color: 'var(--text-secondary)' }}>
      <span style={{ display: 'inline-flex', alignItems: 'baseline', gap: 4 }}>
        {firstRide(journey)
          ? <>{t(byClock ? 'journey.leaveBy' : 'journey.leaveWithin')} <Live on={isLive(journey) || null} /><b style={{ color: 'var(--text-primary)' }}>{byClock ? formatClock(Math.floor(journey.leaveMin)) /* a deadline never rounds up */ : `${within} ${t('common.min')}`}</b></>
          : t('journey.leaveNow')}
      </span>
      <span>{t('journey.arrive')} <b style={{ color: 'var(--text-primary)' }}>{formatClock(journey.arriveMin)}</b></span>
    </div>
  );
}

// The modes and Lines of a Journey id, in order: 'w|metro:5,7:122>70|w' is 'metro:5,7'.
const linesOf = (id) => id.split('|').filter((leg) => leg !== 'w').map((leg) => leg.split(':').slice(0, 2).join(':')).join('|');

const METRO_LINES = ['1', '2', '3', '4', '5', '6', '7', '8', '9', '10'];

// The planner knows no night trains. In a night whose times are not in the timetable it does not say "No service now", and on an
// all-night one the list says Metro runs, and that its trains are missing (ADR-0033 decision 17).
function ServiceLines({ status, journeys, now }) {
  const { t } = useTranslation();
  const legs = journeys.flatMap((j) => j.legs).filter((l) => l.mode === 'metro');
  const metro = legs[0];
  const off = useLiveNotices(metro && { stop_id: metro.from.id, name: metro.from.name }, 'metrovalencia', METRO_LINES, now)
    .filter((n) => offTimetable(n, 'metrovalencia'));
  const night = off.filter((n) => n.kind === 'allNight');
  const runs = night.length > 0 || off.some((n) => legs.some((l) => l.lines.some((line) => n.lines.includes(line)))); // longer hours count only for a Line of these Journeys
  return (
    <>
      {status === 'noServiceNow' && !runs && <div role="status" style={{ ...quiet, fontSize: '.78rem' }}>{t('journey.noService')}</div>}
      {night.length > 0 && <NoticeLine network="metrovalencia" notices={night} boardLines={METRO_LINES} now={now} words={t(journeys.length ? 'journey.allNight' : 'journey.allNightOnly')} />}
    </>
  );
}

function Row({ journey, nowMin, noticesOf, onClick }) {
  return (
    <button type="button" data-testid="journey-row" onClick={onClick} style={{ ...card, borderRadius: 'var(--radius)', width: '100%', textAlign: 'left', color: 'var(--text-primary)', cursor: 'pointer' }}>
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
        <Chain legs={journey.legs} noticesOf={noticesOf} />
        <Mins value={journey.totalMin} live={firstRide(journey) ? isLive(journey) : null} />
      </div>
      <LeaveArrive journey={journey} nowMin={nowMin} />
    </button>
  );
}

// The distinct destinations of a leg's departures, the planned one first: 'A / B', at most 2, then '…'.
const destinationsOf = (leg) => {
  const names = [];
  const planned = plannedDeparture(leg);
  for (const [h, line] of [[planned?.headsign ?? leg.headsign, planned?.line ?? leg.lines[0]], ...leg.departures.map((d) => [d.headsign, d.line])]) {
    if (h && !names.some((n) => sameTerminus(n, h, line, leg.mode))) names.push(h);
  }
  return names.slice(0, 2).join(' / ') + (names.length > 2 ? ' …' : '');
};

function RideDepartures({ leg, nowMin, theme, marks, onChoose }) {
  // Up to 4 departures in time order; the planned one is highlighted. Before the planned one = missed (faded).
  const planned = plannedDeparture(leg) ?? { atMin: leg.departMin, live: false };
  // Selected by object, never by minute: two Lines can leave in the same minute.
  const stateOf = (d) => ((d.missed ?? d.atMin < leg.departMin) ? 'missed' : d === planned ? 'next' : 'later');
  // Anchor on the first catchable departure, not the chosen one, so picking a later row keeps the earlier ones on screen.
  const at = Math.max(0, leg.departures.findIndex((d) => !d.cancelled && !(d.missed ?? d.atMin < leg.departMin)));
  const shown = leg.departures.length ? leg.departures.slice(Math.max(0, at - 1), Math.max(0, at - 1) + 4) : [planned]; // one missed row for context
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
      {shown.map((d) => {
        const state = stateOf(d);
        const selected = d === planned;
        const style = { ...rowStyle, padding: '4px 6px', borderRadius: 8, ...(selected && { background: d.cancelled ? 'none' : 'color-mix(in srgb, var(--accent-ui) 12%, transparent)', outline: '1px solid var(--accent-ui)' }) }; // the red "Cancelled" drops below 4.5:1 on the tint
        const content = <DepartureLine leg={leg} d={d} nowMin={nowMin} theme={theme} state={state} marks={marks} />;
        const key = `${d.atMin}-${d.line ?? ''}-${d.headsign ?? ''}`;
        return onChoose && state !== 'missed' && !d.cancelled ? ( // a Cancelled Train is a plain row: no tap, no focus, no key
          <button key={key} type="button" data-testid="ride-departure" aria-pressed={selected} onClick={() => onChoose(d)} style={{ ...style, width: '100%', border: 'none', fontFamily: 'inherit', color: 'inherit', textAlign: 'left', cursor: 'pointer', ...(!selected && { background: 'none' }) }}>{content}</button>
        ) : (
          <div key={key} data-testid="ride-departure" style={style}>{content}</div>
        );
      })}
    </div>
  );
}

function Detail({ journey, nowMin, theme, noticesOf, now, onBack, onChoose }) {
  const { t } = useTranslation();
  const last = journey.legs.length - 1;
  return (
    <div style={{ padding: '8px 12px 12px', display: 'flex', flexDirection: 'column', gap: 8 }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
        <button type="button" className="hit-area" onClick={onBack} aria-label={t('journey.allOptions')} style={{ '--hit-r': '-4px', border: 'none', background: 'none', color: 'var(--text-secondary)', cursor: 'pointer', padding: 0, display: 'inline-flex' }}>
          <ChevronLeft size={18} />
        </button>
        <div style={{ ...card, flex: 1, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
          <Chain legs={journey.legs} noticesOf={noticesOf} />
          <Mins value={journey.totalMin} live={isLive(journey) || null} />
        </div>
      </div>
      <div style={card}><LeaveArrive journey={journey} nowMin={nowMin} /></div>
      <div style={{ position: 'relative', display: 'flex', flexDirection: 'column', gap: 10, marginTop: 4 }}>
        <div style={{ position: 'absolute', left: 24, top: 0, bottom: 0, width: 2, background: 'var(--border-color)' }} />
        {journey.legs.map((leg, i) => (
          <div key={i} data-testid="journey-step" style={{ ...card, position: 'relative' }}>
            {leg.type === 'walk' ? (
              <>
                <div style={rowStyle}>
                  <WalkTile transfer={isTransferWalk(journey.legs, i)} />
                  <WalkText leg={leg} transfer={isTransferWalk(journey.legs, i)} />
                  <span style={{ ...quiet, whiteSpace: 'nowrap', flexShrink: 0 }}><WalkSize leg={leg} /></span>
                </div>
              </>
            ) : (
              <>
                <div style={rowStyle}>
                  <Badges leg={leg} marks={noticesOf(leg).marks} />
                  <span style={{ flex: 1, minWidth: 0 }}>{destinationsOf(leg)}</span>
                  <span style={{ ...quiet, whiteSpace: 'nowrap', flexShrink: 0 }}><CountText i18nKey="journey.stops" n={leg.stopIds.length - 1} /></span>
                </div>
                <LegNotice leg={leg} said={noticesOf(leg)} now={now} />
                <RideDepartures leg={leg} nowMin={nowMin} theme={theme} marks={noticesOf(leg).marks} onChoose={leg === firstRide(journey) ? onChoose : undefined} />
              </>
            )}
            {i === last && <div style={{ fontWeight: 700, fontSize: '.85rem' }}><PlaceMark place={leg.to} /> {leg.to.name}</div>}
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
 * @param {{get: Function, subscribe: Function}} [props.fixChannel] The live fix channel (every fix, 3 s while moving).
 * @param {{kind: string, key: string, object: object}} [props.tripSheet] The sheet this body sits in: kept with a trip, so a restart can open the same sheet again (#437).
 * @param {number} [props.goSignal] Bumped by the sheet's header pill: starts the trip (or reopens On trip) for the open Journey detail.
 * @param {(overlay: {journey, onTrip: boolean, view: 'detail'|'trip', step: {legIndex: number, kind: string}, position}|null) => void} [props.onOverlayChange]
 *   What the map should draw: set on Journey detail and On trip, null on the list, when closed and on unmount.
 */
export default function JourneyUI({ origin, destination: sheetDestination, theme = 'dark', onBack, failure, onRetry, onOpenSettings, fixChannel = null, onOverlayChange, goSignal = 0, tripSheet = null }) {
  const { t, language } = useTranslation();
  const sheetKey = `${sheetDestination.kind}|${sheetDestination.id ?? ''}|${sheetDestination.coordinates?.join(',')}`;
  // A trip that was running when the app or page closed (#437), if this sheet is the one it was started from. Its planned Journey
  // comes from the phone and is not planned again (a new plan could be another Journey); live times are fetched as always.
  const [seed, setSeed] = useState(() => {
    const trip = tripSheet && pendingTrip();
    return trip && trip.sheet.kind === tripSheet.kind && trip.sheet.key === tripSheet.key ? trip : null;
  });
  const [selectedId, setSelectedId] = useState(seed?.journeyId ?? null);
  const [pinned, setPinned] = useState(null); // the Origin the opened Journey was planned from: it must not re-plan under the user
  const [tripId, setTripId] = useState(seed?.journeyId ?? null);
  const [openedTo, setOpenedTo] = useState(seed?.destination.coordinates.join() ?? null); // coordinates of the Destination of the opened Journey
  // A destination typed into the To field; the sheet's own station or stop is the default and wins again when the sheet changes.
  const [picked, setPicked] = useState(seed && { key: sheetKey, place: seed.destination });
  const destination = picked?.key === sheetKey ? picked.place : sheetDestination;
  const [showTrip, setShowTrip] = useState(Boolean(seed));
  const planned = useJourneyPlan(seed ? null : pinned ?? origin, destination);
  const { plan, plannedAtWallMs, loading, error, replan } = seed ? { plan: seed.plan, plannedAtWallMs: seed.plannedAtWallMs, loading: false, error: null } : planned;
  const live = useLiveJourney({ plan, plannedAtWallMs, origin, fixChannel, selectedId, tripId, initialChoice: seed?.choice });
  const { nowMin } = live;
  const noticesOf = useLegNotices({ plan, plannedAtWallMs, nowMs: live.wallMs, nowMin });
  const selected = live.journeys.find((j) => j.id === selectedId);
  // A re-plan can move a stop, which changes the id: stay on the option with the same Lines (adjusted while rendering, like goSignal below).
  const successor = selectedId && !selected && openedTo === destination.coordinates?.join() ? live.journeys.find((j) => linesOf(j.id) === linesOf(selectedId)) : null;
  if (successor) {
    setSelectedId(successor.id);
    if (tripId === selectedId) setTripId(successor.id);
  }
  const view = !selected ? null : showTrip ? 'trip' : 'detail';
  const progress = view === 'trip' ? live.progress : null;
  const step = progress?.steps[progress.current];
  const stepLeg = step?.legIndex;
  const stepKind = step?.kind;
  // What the bus marker needs (#192): the Journey as planned, before the live merge, the clock, and the user's choice of departure.
  // Timetable minutes are put on the wall clock from the minute the plan was made in: plannedAtWallMs is the start of plannedAtMin's minute.
  const plannedOf = selected && plan?.journeys.find((j) => j.id === selected.id);
  const plannedAtMin = plan?.plannedAtMin;
  const { wallMs, choiceKey } = live;
  const bus = useMemo(
    () => (plannedOf && plannedAtWallMs != null
      ? { planned: plannedOf, nowMs: wallMs, choiceKey, toWall: (min) => Math.floor(plannedAtWallMs / 60000) * 60000 + (min - plannedAtMin) * 60000 }
      : null),
    [plannedOf, plannedAtWallMs, plannedAtMin, wallMs, choiceKey],
  );
  useEffect(() => {
    onOverlayChange?.(selected ? { journey: selected, view, step: step ? { legIndex: stepLeg, kind: stepKind } : null, position: live.position ?? null, onTrip: tripId === selected.id, bus } : null);
  }, [onOverlayChange, selected, view, tripId, stepLeg, stepKind, live.position, bus]); // eslint-disable-line react-hooks/exhaustive-deps -- step is rebuilt from its two fields
  useEffect(() => () => onOverlayChange?.(null), [onOverlayChange]);
  // Adjust state while rendering when the sheet's pill bumps goSignal (no effect, no extra commit).
  const [seenGo, setSeenGo] = useState(goSignal);
  if (goSignal !== seenGo) {
    setSeenGo(goSignal);
    if (selected && !showTrip) { setTripId(selected.id); setShowTrip(true); }
  }
  // The trip is written when it starts and removed when it ends (or the sheet goes): nothing in it changes in between.
  // A restored trip writes itself back, which a dev double mount needs, and is not counted as a started one.
  useEffect(() => {
    if (!tripId || !selected) return undefined;
    if (tripSheet) {
      saveTrip({
        sheet: { ...tripSheet, object: { ...tripSheet.object, navigate: undefined } }, destination,
        plan: { status: plan.status, serviceDate: plan.serviceDate, plannedAtMin: plan.plannedAtMin, journeys: [plannedOf] },
        plannedAtWallMs, journeyId: tripId, choice: live.choice,
      });
    }
    if (!seed) reportRoute({ journey: selected, origin: pinned ?? origin, destination, stage: 'started' });
    return clearTrip;
  }, [Boolean(tripId)]); // eslint-disable-line react-hooks/exhaustive-deps -- once per started trip, not on every live update or re-plan
  const open = (journey) => {
    setPinned(origin); setOpenedTo(destination.coordinates?.join()); setSelectedId(journey.id); setTripId(null); setShowTrip(false);
    reportRoute({ journey, origin, destination, stage: 'opened' });
  };
  // "No journey found" is an Unmet Need (ADR-0029), once per search: a Destination whose plan came back empty, not each refresh of that plan.
  const unmetFor = useRef(null);
  const emptyKey = !loading && plan?.status === 'noJourney' ? `${destination.id ?? ''}|${destination.coordinates?.join(',')}` : null;
  useEffect(() => {
    if (!emptyKey || unmetFor.current === emptyKey) return;
    unmetFor.current = emptyKey;
    const kind = plan.reason?.kind;
    reportUsage('unmet_need', { need: 'no_journey', reason: kind === 'regionalOnly' ? 'regional_only' : kind === 'noStopNear' ? 'no_stop_near' : 'no_journey' });
  }, [emptyKey]); // eslint-disable-line react-hooks/exhaustive-deps -- the reason of this plan; a refresh of it must not count again
  const pickDestination = (place) => { setSeed(null); setPicked({ key: sheetKey, place }); setSelectedId(null); setPinned(null); setTripId(null); setShowTrip(false); };
  const close = () => { setSeed(null); setSelectedId(null); setPinned(null); setTripId(null); setShowTrip(false); };
  // Android Back: detail to list, list to the sheet body. On trip, OnTrip answers (its End your trip? dialog), so this one stays out.
  useEffect(() => {
    const onAndroidBack = (e) => {
      if (selected && showTrip) return;
      e.preventDefault();
      if (selected) close(); else onBack();
    };
    window.addEventListener(JOURNEY_BACK, onAndroidBack);
    return () => window.removeEventListener(JOURNEY_BACK, onAndroidBack);
  });

  // A stale Journey re-plans from the current fix, at most once a minute; never on a trip, where it would swap the opened Journey.
  const lastReplan = useRef(-Infinity);
  const { stale, position } = live;
  useEffect(() => {
    if (!stale || !position || tripId || Date.now() - lastReplan.current < REPLAN_MIN_INTERVAL_MS) return;
    lastReplan.current = Date.now();
    replan?.(position);
  }, [stale, position, tripId, nowMin, replan]);

  let body;
  if (error) body = <div role="status" style={{ ...quiet, padding: '0 12px' }}>{t('journey.error')}</div>;
  else if (failure && !origin && !seed) { // a restored trip shows from its stored plan and the clock without a fix
    body = (
      <div role="status" style={{ ...quiet, padding: '0 12px', display: 'flex', flexDirection: 'column', gap: 6, alignItems: 'flex-start' }}>
        <span>{t(`locate.${failure}`)}</span>
        <div style={{ display: 'flex', gap: 16 }}>
          {[[onRetry, 'journey.retry'], [onOpenSettings, 'locate.openSettings']].map(([act, key]) => act && (
            <button key={key} type="button" className="hit-area" onClick={act} style={{ '--hit-l': '-8px', '--hit-r': '-8px', border: 'none', background: 'none', padding: 0, cursor: 'pointer', color: 'var(--text-primary)', fontWeight: 800, fontSize: '.78rem' }}>{t(key)}</button>
          ))}
        </div>
      </div>
    );
  } else if (loading || !plan) body = (
    <div role="status" style={{ padding: '0 12px', fontSize: '.85rem', fontWeight: 700, color: 'var(--text-primary)' }}>
      {t(origin ? 'journey.planning' : 'journey.waitingForLocation')}
      <PlanningTrain />
    </div>
  );
  else if (selected && showTrip) {
    body = (
      <OnTrip
        journey={selected}
        progress={progress}
        nowMin={nowMin}
        position={live.position}
        fixAtMs={live.fixAtMs}
        fixAccuracy={live.fixAccuracy}
        wallMs={live.wallMs}
        paceMps={live.paceMps}
        destinationName={destination.name}
        theme={theme}
        noticesOf={noticesOf}
        onBack={close}
        onEnd={() => { if (seed) close(); else { setShowTrip(false); setTripId(null); } }} // a restored trip has no detail to go back to: its plan is old
      />
    );
  } else if (selected) {
    body = (
      <Detail
        journey={selected}
        nowMin={nowMin}
        theme={theme}
        noticesOf={noticesOf}
        now={live.wallMs}
        onBack={close}
        onChoose={(d) => live.chooseDeparture(selected.id, d)}
      />
    );
  } else {
    const r = plan.reason;
    const noJourneyText = !r ? t('journey.noJourney') : r.kind === 'regionalOnly' ? t('journey.regionalOnly') : t('journey.noStopNear', { name: r.name, km: formatKm(r.metres, language) });
    body = (
      <div style={{ display: 'flex', flexDirection: 'column', gap: 8, padding: '0 12px 12px' }}>
        {plan.status === 'noJourney' && <div role="status" style={{ ...quiet, fontSize: '.78rem' }}>{noJourneyText}</div>}
        <ServiceLines status={plan.status} journeys={live.journeys} now={live.wallMs} />
        {live.journeys.map((j) => <Row key={j.id} journey={j} nowMin={nowMin} noticesOf={noticesOf} onClick={() => open(j)} />)}
      </div>
    );
  }

  return (
    <div data-testid="journey-ui" style={{ flex: '1 1 auto', minHeight: 0, overflowY: 'auto', paddingBottom: 'var(--sheet-end, 0px)', display: 'flex', flexDirection: 'column' }}>
      {!selected && (
        <div style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '8px 12px' }}>
          <button type="button" className="hit-area" onClick={onBack} aria-label={t('journey.backToSheet')} style={{ '--hit-r': '-5px', border: 'none', background: 'none', padding: 0, cursor: 'pointer', color: 'var(--text-primary)', display: 'inline-flex' }}>
            <ChevronLeft size={16} />
          </button>
          <ToField destination={destination} onPick={pickDestination} />
        </div>
      )}
      {body}
    </div>
  );
}
