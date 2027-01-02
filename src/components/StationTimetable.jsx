// The Timetable tab of the single-station panel (#165): a sticky bar with one row of buttons (first, now, last, calendar with the day shown;
// the airport keeps a chip and a ±1h stepper), a day+time pick sheet and a line filter above the Station Timetable list.
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { DWELL_GRACE_PERIOD_MS } from '../services/arrivalStore';
import { createPortal } from 'react-dom';
import { CalendarDays, Check, Clock, ListFilter, Sunrise, Sunset } from 'lucide-react';
import { useTranslation } from '../i18n';
import { lineColor } from '../utils/lineColor';
import BusBadge from './BusBadge';
import { EMT, METROBUS, withNetwork } from '../services/journeyPlanner/legMode';
import { busBadgeBox } from '../utils/busBadgeStyle';
import { loadStationTimetable, loadStopTimetable } from '../services/stationTimetableData';
import { trapFocus } from '../utils/trapFocus';
import './StationTimetable.css';
import { useNotices, useCurrentNotices } from '../services/useServiceStatus';
import NoticeLine, { SwitchRow } from './NoticeLine';
import BoardStatusButton from './BoardStatusButton';
import { noticesAt, noticesBySeriousness, noticeWord, withStopNotices } from '../utils/operatorNotices';
import { stopNoticesAt } from '../utils/stopNotices';
import LineMark, { marked } from './LineMark';
import { JOURNEY_BACK } from '../utils/androidBack';
import {
  chipStart, departuresFor, lastDepartures, targetIndex, formatMinutes, isExpired, listDays, resolveStopId, timetableFill, serviceEnded, HOURS, hourToMin, stepHour, serviceDayOf, dateOfKey,
} from '../services/stationTimetable';

// Bundled bus times are EMT's; MetroBus rows come in already tagged (`extra`).
const asEmt = (rows) => withNetwork(rows, EMT);

// Row metrics match the bus stop board (BusStopBoard); shared with the Now-tab arrivals table.
export const ROW_HEIGHT_PX = 41; // ~15% tighter than 48; keep equal to BusStopBoard's ROW_HEIGHT_PX
export const BADGE_PX = 24;
const GAP_PX = 6;

const CHIPS = [['first', 'ttFirst', Sunrise], ['now', 'tabNow', Clock], ['last', 'ttLast', Sunset]];
const DAY_HOURS = [...Array(24).keys()]; // a calendar day, for a plan of flights
const BUS_CHIP_KEYS = { ttFirst: 'ttFirstBus', ttLast: 'ttLastBus' };

// kind 'bus' (#166) is an EMT stop: badge, text sizes and wording follow the bus stop board.
export const BusLineBadge = ({ line, size = BADGE_PX, network, mark }) => (
  <BusBadge
    line={line}
    mark={mark}
    size={size < 20 ? 'sm' : undefined}
    network={network}
    className="station-line-badge"
    style={{
      ...busBadgeBox(size),
      borderRadius: size < 20 ? 5 : 8,
      fontSize: size < 20 ? '.66rem' : '.78rem',
      fontWeight: 900,
    }}
  />
);
export const MetroLineBadge = ({ line, size = BADGE_PX, mark }) => (
  <span
    className="station-line-badge"
    style={{
      display: 'inline-flex', alignItems: 'center', justifyContent: 'center',
      minWidth: size, height: size, padding: size < 20 ? '0 4px' : '0 6px',
      borderRadius: size < 20 ? 5 : 8,
      background: lineColor(line), color: '#fff',
      fontSize: size < 20 ? '.72rem' : '.95rem', fontWeight: 800, lineHeight: 1,
      ...marked(mark),
    }}
  >
    {line}
    <LineMark kind={mark} small={size < 20} />
  </span>
);

const buttonStyle = (selected) => ({
  padding: '6px 12px', borderRadius: 'var(--radius-control)', border: '1px solid var(--border-color)', cursor: 'pointer',
  whiteSpace: 'nowrap', fontWeight: 600, fontSize: '.8rem', fontFamily: 'inherit',
  background: selected ? 'var(--accent-ui)' : 'transparent',
  color: selected ? 'var(--bg-panel-solid)' : 'var(--text-primary)',
});

const scrollRow = { display: 'flex', gap: GAP_PX, overflowX: 'auto', scrollbarWidth: 'none', paddingBottom: GAP_PX };

/** Lazy-loads the bundled timetable for a comma-joined list of line ids: { calendar, lines } | 'error' | null while loading. */
const useStationTimetableData = (lineKey, load = loadStationTimetable) => {
  const [data, setData] = useState(null);
  useEffect(() => {
    if (!load) return undefined; // the caller needs nothing (yet)
    let live = true;
    load(lineKey ? lineKey.split(',') : []).then(
      (d) => { if (live) setData(d); },
      () => { if (live) setData('error'); },
    );
    return () => { live = false; };
  }, [lineKey, load]);
  return data;
};

// These nights' times are not in the timetable, so no "End of service" and no last-train marks (ADR-0033, decisions 15 and 16a).
// EMT and Renfe have their special days in theirs; Metro's feed does not. Nor does MetroBus, whose rows this never touches.
export const offTimetable = (n, network) => n.kind === 'allNight' || (network === 'metrovalencia' && n.longer);

/** The notices to tell a board of these lines about right now (ADR-0033). Without `stationProps` (a Journey with no Metro leg) the morning
 *  lasts until the network's first train. */
export const useLiveNotices = (stationProps, network, lines, nowMs) => {
  const { key } = serviceDayOf(new Date(nowMs));
  const all = useCurrentNotices(network, lines, nowMs, { firstTrain: Infinity });
  // The morning after an All-night Service: it stays until the first timetabled train here, so only then is the Metro timetable read.
  const morning = network === 'metrovalencia'
    && all.some((n) => n.kind === 'allNight' && !n.days.includes(key));
  const data = useStationTimetableData(morning ? lines.join(',') : '', morning ? loadStationTimetable : null);
  const first = useMemo(
    () => {
      if (!morning || !data || data === 'error') return undefined;
      const stops = stationProps ? [resolveStopId(data.calendar, stationProps)] : Object.keys(data.calendar.stops);
      return stops.flatMap((id) => departuresFor(data.lines, data.calendar, id, key).slice(0, 1)).map((d) => d.min).sort((a, b) => a - b)[0];
    },
    [morning, data, key, stationProps?.name], // eslint-disable-line react-hooks/exhaustive-deps -- once a day, not per second tick
  );
  return useCurrentNotices(network, lines, nowMs, { firstTrain: first });
};

// Trains run beyond the timetable on an All-night Service or a night with longer service, so service is never over then.
const extraService = (notices) => ({ allNight: notices.some((n) => n.kind === 'allNight') ? notices : null, longer: notices.some((n) => n.longer) });
const overRule = ({ ended, allNight, longer }) => ended && !allNight && !longer;

const useEnded = ({ kind = 'metro', stationProps, stopId: busStopId, lineIds, now: nowMs }) => {
  const bus = kind === 'bus';
  const data = useStationTimetableData(lineIds.join(','), lineIds.length === 0 ? null : bus ? loadStopTimetable : loadStationTimetable);
  const minute = Math.floor(nowMs / 60000);
  const live = useLiveNotices(stationProps, bus ? 'emt' : 'metrovalencia', lineIds, nowMs);
  const ended = useMemo(() => {
    if (!data || data === 'error' || lineIds.length === 0) return false;
    const stopId = bus ? busStopId : resolveStopId(data.calendar, stationProps);
    return serviceEnded(data.lines, data.calendar, stopId, new Date(minute * 60000));
  // eslint-disable-next-line react-hooks/exhaustive-deps -- recompute per minute, not per second tick
  }, [data, minute, busStopId, stationProps?.name, bus, lineIds.join(',')]);
  return { ended, ...(bus ? {} : extraService(live)) }; // bus boards keep their own words
};

/** For an open metro list that got an answer without trains: resolves true once the timetable says service is over, by the rule of
 *  `useServiceEnded`. Asked when the answer comes, so nothing loads while trains show. */
export const useServiceOverCheck = ({ stationProps, lineIds, now }) => {
  const live = useLiveNotices(stationProps, 'metrovalencia', lineIds, now);
  return async () => {
    const extra = extraService(live);
    if (!overRule({ ended: true, ...extra })) return false; // nothing to load
    const data = await loadStationTimetable(lineIds);
    return serviceEnded(data.lines, data.calendar, resolveStopId(data.calendar, stationProps), new Date());
  };
};

/** Departures shaped like live rows, counting down. A departure leaves as a live train does. */
export const countdownRows = (departures, now) => {
  const { minutes } = serviceDayOf(new Date(now));
  return departures
    .map((d) => {
      const seconds = Math.round((d.min - minutes) * 60 - (now % 60000) / 1000);
      return { line: d.line, destination: d.headsign, seconds: Math.max(0, seconds), targetTimestamp: now + seconds * 1000 };
    })
    .filter((r) => r.targetTimestamp + DWELL_GRACE_PERIOD_MS > now);
};

/** The list of a down feed: the departures of the next 2 h (`soon`), else the next 5 of the Service Day. */
export const soonOrNextFive = (soon, ofDay, now) => {
  const { minutes } = serviceDayOf(new Date(now));
  return soon.length ? soon : ofDay.filter((d) => d.min >= minutes).slice(0, 5);
};

/** Scheduled Departures for a metro list or an EMT stop (`kind` 'bus') whose feed is down (ADR-0038, ADR-0039). null while the timetable
 *  loads; `emptyKey` words an empty list. Loads nothing unless `wanted`. */
export const useScheduledRows = ({ kind = 'metro', stationProps, stopId: busStopId, lineIds, now, wanted }) => {
  const bus = kind === 'bus';
  const data = useStationTimetableData(lineIds.join(','), wanted ? (bus ? loadStopTimetable : loadStationTimetable) : null);
  const live = useLiveNotices(stationProps, bus ? 'emt' : 'metrovalencia', lineIds, now);
  if (data === 'error') return { rows: [], emptyKey: 'stationPanel.ttLoadError' };
  if (!data) return null;
  const { key } = serviceDayOf(new Date(now));
  const stopId = bus ? busStopId : resolveStopId(data.calendar, stationProps);
  const expired = isExpired(data.calendar, new Date(now));
  let departures = timetableFill(data.lines, data.calendar, stopId, [], new Date(now));
  if (stopId && !expired) departures = soonOrNextFive(departures, departures.length ? [] : departuresFor(data.lines, data.calendar, stopId, key), now);
  // On these nights trains run that the timetable does not have (ADR-0033).
  const noMore = bus ? 'stationPanel.ttNoMoreBus' : live.some((n) => n.kind === 'allNight') ? 'stationPanel.allNight' : live.some((n) => n.longer) ? 'stationPanel.special' : 'stationPanel.ttNoMore';
  return { rows: countdownRows(departures, now), emptyKey: !stopId ? 'stationPanel.ttNoStation' : expired ? 'stationPanel.ttExpired' : noMore };
};

/** True once the timetable says nothing more leaves this stop today. Loads nothing for an empty `lineIds`: callers pass [] while live arrivals exist. */
export const useServiceEnded = (args) => {
  return overRule(useEnded(args));
};

/** The text for a card with no live rows: "End of service" once the timetable says so, else `children`.
 *  On an all-night night the All-night Notice Line stands where "End of service" would. */
export const ServiceEndedText = ({ children, compact, ...args }) => {
  const { t } = useTranslation();
  const { ended, allNight, longer } = useEnded(args);
  if (!ended || (longer && !allNight)) return children;
  if (!allNight) return t('stationPanel.serviceEnded');
  if (compact) return t('stationPanel.allNight'); // the narrow column of the All tab cannot hold the line's box
  // Its own taps: a card around it opens the station.
  return <div onClick={(e) => e.stopPropagation()}><NoticeLine network="metrovalencia" notices={allNight} boardLines={args.lineIds} now={args.now} /></div>;
};

/** Now-tab fill (#165): scheduled departures for the next 2 h, below the live rows. Renders nothing when there are none. */
export const TimetableFill = ({ stationProps, stopId: busStopId, kind = 'metro', lineIds, arrivals, now: nowMs, asRows = false, extraRows = [], markOf }) => {
  const { t } = useTranslation();
  const bus = kind === 'bus';
  const data = useStationTimetableData(lineIds.join(','), bus ? loadStopTimetable : loadStationTimetable);
  const ready = data && data !== 'error';
  const stopId = ready ? (bus ? busStopId : resolveStopId(data.calendar, stationProps)) : null;
  // extraRows: MetroBus departures (#197), from the API rather than the bundle, so they show even without bundled data.
  const bundled = ready ? timetableFill(data.lines, data.calendar, stopId, arrivals, new Date(nowMs)) : [];
  const rows = [...(bus ? asEmt(bundled) : bundled), ...extraRows].sort((a, b) => a.min - b.min);
  if (rows.length === 0) return null;
  // Cell styles mirror the live arrival rows (StationPanel or BusStopBoard) so both line up.
  const text = { fontWeight: 600, fontSize: bus ? '.98rem' : '1.08rem', color: 'var(--text-primary)' };
  const body = (
    <>
      <tr>
        <th colSpan={3} scope="colgroup" style={{
          textAlign: 'left', padding: '6px 6px 3px', fontSize: '.68rem', letterSpacing: '.06em',
          textTransform: 'uppercase', color: 'var(--text-secondary)', fontWeight: 700,
        }}>
          {t('stationPanel.ttFillDivider')}
        </th>
      </tr>
      {rows.map((r, i) => (
        <tr key={`${r.min}-${r.line}-${i}`} className="station-timetable-row" style={{ borderTop: '1px solid var(--border-color)', height: ROW_HEIGHT_PX }}>
          <td style={{ padding: '4px 2px 4px 6px', width: 1 }}>
            {bus ? <BusLineBadge line={r.line} network={r.network} mark={markOf?.(r)} /> : <MetroLineBadge line={r.line} mark={markOf?.(r)} />}
          </td>
          <td style={{ padding: '4px 6px 4px 2px', width: '100%', maxWidth: 0 }}>
            <div style={{ ...text, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{r.headsign}</div>
          </td>
          <td style={{ ...text, padding: '4px 6px', textAlign: 'right', whiteSpace: 'nowrap', fontWeight: bus ? 700 : 800, fontSize: bus ? '1rem' : undefined, fontVariantNumeric: 'tabular-nums' }}>
            {formatMinutes(r.min)}
          </td>
        </tr>
      ))}
    </>
  );
  if (asRows) return body; // rendered inside the live arrivals <tbody>
  return (
    <table className="station-arrivals-table station-timetable-fill" style={{ width: '100%', borderCollapse: 'collapse', fontSize: '.98rem' }}>
      <tbody>{body}</tbody>
    </table>
  );
};

// The Departures / Arrivals switch of a plan, in its heading line, with the heading of the time column at the far end.
export const TimetableSwitch = ({ arrivals, onChange }) => {
  const { t } = useTranslation();
  return (
    <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: 8, fontSize: '.72rem', fontWeight: 600, color: 'var(--text-secondary)' }}>
      <div role="group" aria-label={t('flights.showAria')} style={{ display: 'flex', flexWrap: 'wrap', gap: 4 }}>
        {[false, true].map((value) => (
          <button key={String(value)} type="button" className="hit-area" aria-pressed={arrivals === value} onClick={() => onChange(value)}
            style={{ '--hit-t': '-2px', '--hit-b': '-7px', minHeight: 26, padding: '2px 10px', borderRadius: 'var(--radius-control)', fontFamily: 'inherit', fontSize: '.8rem', fontWeight: 700, cursor: 'pointer', color: 'var(--text-primary)', background: arrivals === value ? 'var(--bg-hover-active)' : 'transparent', border: `1px solid ${arrivals === value ? 'var(--accent-ui)' : 'var(--border-color)'}` }}>
            {t(value ? 'flights.arrivals' : 'flights.departures')}
          </button>
        ))}
      </div>
      <span aria-hidden="true">{t('flights.time')}</span>
    </div>
  );
};

// One size for every control in the bar, matching the Now | Timetable pill (.86rem / 700).
const ctrl = (sel = false) => ({ ...buttonStyle(sel), padding: '7px 12px', fontSize: '.86rem', fontWeight: 700 });

const pad = (n) => String(n).padStart(2, '0');

// plan: the caller's own rows per day, used by the Renfe boards instead of the Metro and bus data (#466). It brings the compact bar.
// `pill`: the tabs. For a plan it is a function that takes the Board Status Button and puts it in its row (#542).
//   { days: [{ key, date }], message: string | null, rows(dayKey) => every row of the day in time order, the same array for the same day
//     ({ min, line: what the filter and Last trains group by }), filters: [keys], badge(key), list(dayKey, rows, lastSet) => node whose
//     row elements carry data-tt-row={index}, listKey: changes when the list does, heading: node below the filter,
//     allRows(dayKey): where rows() is searched, the whole day with the same row objects, for Last (#473) }
//   For flights (#468): chips: the chips shown, over a ±1h stepper in place of the one row (#524); nowMin: now in minutes of a calendar day, so the days run from 00:00 and not from
//     the Service Day's 04:00; back: the event of Escape and Android Back, which then close the day sheet first.
const StationTimetable = ({ stationProps, stopId: busStopId, kind = 'metro', lineIds = [], now: nowMs, pill, name, extra, plan }) => {
  const bus = kind === 'bus';
  const { t, language } = useTranslation();
  const badge = (line, network) => {
    if (plan) return plan.badge(line);
    if (bus) return <BusLineBadge line={line} network={network} />;
    return <MetroLineBadge line={line} />;
  };
  const allLines = plan ? plan.filters : [...lineIds, ...(extra?.lines || [])];
  const lineKey = lineIds.join(',');
  const data = useStationTimetableData(lineKey, plan ? null : bus ? loadStopTimetable : undefined);
  const now = useMemo(() => new Date(nowMs), [nowMs]);
  const nowMinute = Math.floor(nowMs / 60000);
  const calendarNow = plan?.nowMin;
  const nowPick = () => (calendarNow === undefined ? chipStart('now', { deps: [], dayIndex: 0, now }) : { dayIndex: 0, min: calendarNow });
  const hours = calendarNow === undefined ? HOURS : DAY_HOURS;
  const toMin = calendarNow === undefined ? hourToMin : (h) => h * 60;
  // A plan names its network and lines (the Renfe boards); the flights name none.
  const network = plan ? plan.network : bus ? 'emt' : 'metrovalencia';
  const boardLines = (plan ? plan.lines : lineIds) ?? [];
  // The stop or Station of this board; a MetroBus stop's number is not an EMT one.
  const place = plan ? plan.place : bus ? (lineIds.length ? busStopId : null) : stationProps?.name;
  const notices = useNotices(network, boardLines, nowMs, boardLines.length > 0 || Boolean(place));
  const noticesOn = (day) => noticesAt(notices, boardLines, nowMs, { day });
  const [pick, setPick] = useState(() => ({ ...nowPick(), chip: 'now' })); // `chip` = highlighted chip; any other pick drops it
  const [picked, setPicked] = useState(() => new Set()); // empty = every line, else the one picked line
  const [draft, setDraft] = useState(null); // non-null = sheet open

  const topRef = useRef(null);
  const [host, setHost] = useState(null); // the panel's scrolling body
  // Capture, and stopped here: the board under the day sheet must not peel a layer of its own for the same press.
  const sheetOpen = draft !== null;
  useEffect(() => {
    if (!sheetOpen) return undefined;
    const close = (e) => {
      // The status sheet over the board, the End trip dialog, the search and the other modals answer first.
      if (e.type === 'keydown' && (e.key !== 'Escape' || document.querySelector('.status-sheet, [role="alertdialog"], [aria-modal="true"]'))) return;
      e.preventDefault();
      e.stopImmediatePropagation();
      setDraft(null);
    };
    const types = [plan?.back ?? JOURNEY_BACK, 'keydown'];
    types.forEach((type) => window.addEventListener(type, close, true));
    return () => types.forEach((type) => window.removeEventListener(type, close, true));
  }, [sheetOpen, plan?.back]);
  useEffect(() => {
    for (let el = topRef.current?.parentElement; el; el = el.parentElement) {
      if (/(auto|scroll)/.test(getComputedStyle(el).overflowY)) { setHost(el); break; }
    }
  }, [pick]);

  const ready = plan ? !plan.message : data && data !== 'error';
  const days = useMemo(() => (plan ? plan.days : ready ? listDays(data.calendar, now) : []), [ready, data, nowMinute, plan?.days]); // eslint-disable-line react-hooks/exhaustive-deps
  const stopId = ready && !plan ? (bus ? busStopId : resolveStopId(data.calendar, stationProps)) : null;
  const shown = (list) => (picked.size === 0 ? list : list.filter((d) => picked.has(String(d.line))));
  const visibleOn = (i) => {
    if (plan) return ready && days[i] ? shown(plan.rows(days[i].key)) : null;
    // extra (#197): today's MetroBus departures, fetched for today only, so later days list EMT alone. They do not wait for, or depend on, the bundled EMT timetable.
    const ex = i === 0 && extra ? extra.departures : [];
    const emtOk = ready && stopId && days[i];
    if (!emtOk && !ex.length) return null;
    const found = emtOk ? departuresFor(data.lines, data.calendar, stopId, days[i].key) : [];
    const base = bus ? asEmt(found) : found;
    return shown(ex.length ? [...base, ...ex].sort((a, b) => a.min - b.min) : base);
  };
  const deps = useMemo(() => visibleOn(pick.dayIndex) || [], [ready, data, stopId, days, pick.dayIndex, picked, extra, plan?.rows]); // eslint-disable-line react-hooks/exhaustive-deps
  const rows = deps; // whole day; a pick only scrolls
  const dayKey = days[pick.dayIndex]?.key;
  // A plan whose rows are searched names the last of every line from the whole day, or a found train would pass for the last one (#473).
  const lastSet = useMemo(() => (pick.last ? new Set(lastDepartures(plan?.allRows && dayKey ? shown(plan.allRows(dayKey)) : deps)) : null), [pick.last, deps]); // eslint-disable-line react-hooks/exhaustive-deps
  // A two-tab board with no days yet (loading, no timetable) shows today: MetroBus rows do.
  const noticeDay = dayKey ?? (plan ? undefined : serviceDayOf(now).key);
  const mbLines = extra?.lines ?? [];
  const mbList = useNotices(METROBUS, mbLines, nowMs);
  const lineKeys = `${boardLines.join()}|${mbLines.join()}`;
  // The shown day's notices of this board's own network, and for the block those with MetroBus's (#523).
  const [dayNotices, blockNotices] = useMemo(() => {
    if (!noticeDay) return [[], []];
    const own = noticesOn(noticeDay);
    const here = stopNoticesAt(notices, network, place, nowMs, { day: noticeDay });
    const line = withStopNotices(own, here);
    if (plan) return [line, line];
    const tag = (list, net) => list.map((n) => ({ ...n, network: net }));
    const both = noticesBySeriousness([...tag(own, network), ...tag(noticesAt(mbList, mbLines, nowMs, { day: noticeDay }), METROBUS)]);
    return [line, withStopNotices(both, tag(here, network))];
  }, [notices, mbList, noticeDay, nowMinute, lineKeys, place]); // eslint-disable-line react-hooks/exhaustive-deps
  const networksShown = boardLines.length || !mbLines.length
    ? { network, boardLines, also: mbLines.length ? { network: METROBUS, lines: mbLines } : undefined }
    : { network: METROBUS, boardLines: mbLines };
  const statusButton = () => <BoardStatusButton key={place} name={name} {...networksShown} notices={blockNotices} />; // of the day shown
  // The day sheet's dots: not read again on each one-second tick.
  const dayKeys = days.map((d) => d.key).join();
  const sheetNotices = useMemo(() => (sheetOpen ? days.map((d) => noticesOn(d.key)) : []), [sheetOpen, notices, dayKeys, boardLines.join()]); // eslint-disable-line react-hooks/exhaustive-deps
  const offLines = dayNotices.filter((n) => offTimetable(n, network)).flatMap((n) => n.lines).join();
  // No last-train mark on a line whose times may differ; a MetroBus row on a mixed stop is another network's line.
  const marks = useMemo(() => {
    if (!lastSet || !offLines) return lastSet;
    const off = new Set(offLines.split(','));
    return new Set([...lastSet].filter((r) => r.network === 'metrobus' || !off.has(String(r.line))));
  }, [lastSet, offLines]);
  // A day of a train station is long: the list is drawn again only when its rows change.
  const planList = useMemo(() => (plan && dayKey ? plan.list(dayKey, rows, marks) : null), [plan?.list, dayKey, rows, marks]); // eslint-disable-line react-hooks/exhaustive-deps
  // A compact bar that would leave no full row under it gives way (#466, ADR-0032 decision 4): the tabs always stay, the row of buttons
  // (the airport's hour stepper: `data-tt-keep`) with them where a row still shows under both, and the rest scrolls away with the list.
  const [keep, setKeep] = useState('all'); // 'all' | 'stepper' | 'tabs'
  const [tabsHeight, setTabsHeight] = useState(0);
  useEffect(() => {
    if (!plan || !host || typeof ResizeObserver === 'undefined') return undefined;
    const parts = [...topRef.current.children];
    const [tabs] = parts;
    const stepper = topRef.current.querySelector('[data-tt-keep]');
    let timer;
    const decide = () => {
      const row = host.querySelector('[data-tt-row]');
      if (!row || !stepper) return;
      // The end of a bottom sheet lies behind the home indicator (#476): no room for a row there.
      const room = host.clientHeight - (parseFloat(getComputedStyle(host).scrollPaddingBottom) || 0) - row.offsetHeight;
      const full = parts.reduce((h, el) => h + el.offsetHeight + (parseFloat(el.style.marginTop) || 0), GAP_PX);
      setTabsHeight(tabs.offsetHeight);
      setKeep(full <= room ? 'all' : tabs.offsetHeight + stepper.offsetHeight <= room ? 'stepper' : 'tabs');
    };
    // Once the sizes rest: a sheet that is still growing would answer for a smaller one.
    const ro = new ResizeObserver(() => { clearTimeout(timer); timer = setTimeout(decide, 100); });
    [host, ...parts].forEach((el) => ro.observe(el));
    return () => { ro.disconnect(); clearTimeout(timer); };
  }, [host, ready, rows.length > 0, plan?.listKey, dayNotices.length > 0]); // eslint-disable-line react-hooks/exhaustive-deps
  // Scroll the target row just under the sticky bar (also re-runs on a line toggle). When only the bar changed (a rotation, a resize),
  // a user who has scrolled since stays where they are (#466 review).
  const placed = useRef(null); // { why: what a scroll was for, top: where it went }
  useEffect(() => {
    if (!rows.length) { placed.current = null; return; } // an emptied list is at the top: go to Now again when rows return
    if (!host || !topRef.current) return;
    const why = [pick, picked, host, ready, plan?.listKey];
    const last = placed.current;
    if (plan && last && why.every((v, n) => v === last.why[n]) && Math.abs(host.scrollTop - last.top) > 1) return;
    const done = () => { placed.current = { why, top: host.scrollTop }; };
    const i = targetIndex(rows, pick);
    if (i < 0) { host.scrollTop = host.scrollHeight; done(); return; }
    const row = host.querySelector(`[data-tt-row="${i}"]`);
    if (!row) return;
    const bar = topRef.current;
    const under = keep === 'all' ? bar.getBoundingClientRect().bottom
      : host.getBoundingClientRect().top + tabsHeight + (keep === 'stepper' ? bar.querySelector('[data-tt-keep]').offsetHeight : 0);
    host.scrollTop += row.getBoundingClientRect().top - under;
    done();
  }, [pick, picked, host, ready, rows.length > 0, plan?.listKey, keep, tabsHeight, dayNotices.length > 0, blockNotices.length > 0]); // eslint-disable-line react-hooks/exhaustive-deps

  const stepper = Boolean(plan?.chips); // the airport
  const nextVis = stepper ? visibleOn(pick.dayIndex + 1) : null;
  const prevVis = stepper ? visibleOn(pick.dayIndex - 1) : null;
  const fwd = stepper ? stepHour(1, pick, deps, nextVis, prevVis, now) : null;
  const back = stepper ? stepHour(-1, pick, deps, nextVis, prevVis, now) : null;

  let message = null;
  if (plan) message = plan.message;
  else if (extra?.departures.length) message = null; // MetroBus departures show whatever the bundled EMT timetable did
  else if (data === 'error') message = t('stationPanel.ttLoadError');
  else if (!ready) message = t('stationPanel.ttLoading');
  else if (isExpired(data.calendar, now) || days.length === 0) message = t('stationPanel.ttExpired');
  else if (!stopId) message = t(bus ? 'stationPanel.ttNoStop' : 'stationPanel.ttNoStation');

  // One line or all: tap a line to show only it, tap another to switch, tap it again for all.
  const toggle = (l) => {
    setPicked((s) => (s.has(l) ? new Set() : new Set([l])));
  };
  const when = (dayIndex, min) => `${dayIndex === 0
    ? t('stationPanel.ttToday')
    : days[dayIndex]?.date.toLocaleDateString(language, { weekday: 'short', day: 'numeric' })} · ${formatMinutes(min)}${min >= 1440 ? ' +1' : ''}`;

  const hitClass = plan ? ' hit-area' : '';
  const sheet = draft && host?.parentElement && createPortal(
    <div className={plan ? 'tt-day-wrap' : undefined} style={{ position: 'absolute', left: 0, right: 0, bottom: 0, top: host.offsetTop, zIndex: 5, overflow: 'hidden' }}>
      <div onClick={() => setDraft(null)} style={{ position: 'absolute', inset: 0, background: 'rgba(0,0,0,.45)' }} />
      <div role="dialog" ref={trapFocus} tabIndex={-1} aria-label={t('stationPanel.ttPickAria')} className={plan ? 'tt-day' : undefined} style={{
        position: 'absolute', left: 0, right: 0, bottom: 0, maxHeight: '100%', overflowY: 'auto', padding: '12px 12px calc(12px + var(--sheet-end, 0px))',
        display: 'flex', flexDirection: 'column', gap: 10, background: 'var(--bg-panel-solid)',
        borderTop: '1px solid var(--border-color)', borderRadius: 'var(--radius) var(--radius) 0 0', animation: 'tt-sheet-up .2s ease-out',
      }}>
        <style>{'@keyframes tt-sheet-up{0%{transform:translateY(100%)}100%{transform:none}}'}</style>
        <div style={scrollRow}>
          {days.map((d, i) => {
            // The dot's words, once per kind.
            const said = [...new Set((sheetNotices[i] ?? []).map((n) => t(n.kind === 'allNight' ? 'stationPanel.allNightDot' : noticeWord(n))))].join(', ');
            return (
            <button
              key={d.key} type="button" className="pressable" aria-pressed={i === draft.dayIndex}
              onClick={() => setDraft((p) => ({ ...p, dayIndex: i }))}
              style={{ ...ctrl(i === draft.dayIndex), display: 'flex', flexDirection: 'column', alignItems: 'center', minWidth: 54, lineHeight: 1.2, borderRadius: 'var(--radius)', position: 'relative' }}
            >
              <span style={{ fontSize: '.68rem', opacity: 0.8 }}>{i === 0 ? t('stationPanel.ttToday') : d.date.toLocaleDateString(language, { weekday: 'short' })}</span>
              <span style={{ fontSize: '1rem', fontWeight: 800 }}>{d.date.getDate()}</span>
              {said && (
                <>
                  <span aria-hidden="true" className="tt-day-dot" style={{ position: 'absolute', top: 5, right: 7, width: 6, height: 6, borderRadius: '50%', background: 'currentColor' }} />
                  <span className="visually-hidden"> {said}</span>
                </>
              )}
            </button>
            );
          })}
        </div>
        {/* Rough planning: hour slider, snaps to whole hours, labelled every 2 h. */}
        {/* A point on a ruler, not a filled bar: ticks every hour, labels every 2 h, one marker at the start hour.
            An invisible native range on top takes touch and keyboard input. */}
        {(() => {
          const idx = Math.max(0, hours.indexOf(Math.floor(draft.min / 60) % 24));
          const at = (i) => `calc(10px + (100% - 20px) * ${i / (hours.length - 1)})`; // 10px = half the native thumb
          return (
            <div style={{ position: 'relative', height: 64, margin: '0 4px', fontVariantNumeric: 'tabular-nums' }}>
              <span style={{
                position: 'absolute', top: 0, left: at(idx), transform: 'translateX(-50%)', padding: '2px 8px', borderRadius: 6,
                background: 'var(--accent-ui)', color: 'var(--bg-panel-solid)', fontSize: '.8rem', fontWeight: 800,
              }}>{formatMinutes(toMin(hours[idx]))}</span>
              <div style={{ position: 'absolute', top: 30, left: 10, right: 10, height: 2, background: 'var(--border-color)' }} />
              {hours.map((h, i) => (
                <span key={h} style={{
                  position: 'absolute', left: at(i), top: i % 2 === 0 ? 24 : 27, width: 1, height: i % 2 === 0 ? 14 : 8,
                  background: 'var(--text-secondary)', opacity: 0.6,
                }} />
              ))}
              <span style={{ position: 'absolute', left: at(idx), top: 22, width: 3, height: 18, marginLeft: -1.5, borderRadius: 2, background: 'var(--accent-ui)' }} />
              {hours.map((h, i) => i % 2 === 0 && (
                <span key={h} style={{ position: 'absolute', top: 44, left: at(i), transform: 'translateX(-50%)', fontSize: '.7rem', color: i === idx ? 'var(--accent-ui)' : 'var(--text-secondary)', fontWeight: i === idx ? 800 : 500 }}>{pad(h)}</span>
              ))}
              <input
                type="range" min={0} max={hours.length - 1} step={1} value={idx}
                onChange={(e) => setDraft((p) => ({ ...p, min: toMin(hours[Number(e.target.value)]) }))}
                aria-label={t('stationPanel.ttHourAria')}
                style={{ position: 'absolute', inset: 0, width: '100%', height: '100%', margin: 0, opacity: 0, cursor: 'pointer' }}
              />
            </div>
          );
        })()}
        <button
          type="button" className={`pressable${hitClass}`} onClick={() => { setPick({ dayIndex: draft.dayIndex, min: draft.min }); setDraft(null); }}
          style={{ ...ctrl(true), width: '100%', padding: '9px 0', display: 'flex', justifyContent: 'center', alignItems: 'center', gap: 6 }}
        >
          <Check size={18} />{when(draft.dayIndex, draft.min)}
        </button>
      </div>
    </div>,
    host.parentElement,
  );

  // The compact bar of a plan leaves room for more rows (#466). Its edges reach the sheet's, as the rows below it do.
  const barCtrl = plan ? (sel) => ({ ...ctrl(sel), padding: '3px 12px' }) : ctrl;
  // Touch areas of the compact bar, up to the middle of the gap to each neighbour (principles.md). Insets start inside a 1 px border.
  const hit = (top, bottom, side) => (plan ? { '--hit-t': top, '--hit-b': bottom, ...(side && { '--hit-l': side, '--hit-r': side }) } : null);
  const stuck = (top, zIndex) => ({ position: 'sticky', top, zIndex, background: 'var(--bg-panel-solid)', margin: '0 -10px', padding: '0 10px' });

  const chipWords = (key) => t(`stationPanel.${bus ? BUS_CHIP_KEYS[key] || key : key}`);
  const pickChip = (id) => setPick({ ...(id === 'now' ? nowPick() : chipStart(id, { deps, dayIndex: pick.dayIndex, now })), chip: id });
  const chipBorder = (id) => (pick.chip === id ? 'var(--accent-ui)' : 'var(--border-color)');

  const chips = stepper && CHIPS.filter(([id]) => plan.chips.includes(id)).map(([id, key, Icon]) => (
    <button
      key={id} type="button" className={`pressable${hitClass}`} aria-pressed={pick.chip === id}
      style={{ ...barCtrl(pick.chip === id), display: 'inline-flex', alignItems: 'center', gap: 5, borderColor: chipBorder(id), ...hit('-4px', '-2px', '-4px') }}
      onClick={() => pickChip(id)}
    >
      <Icon size={14} aria-hidden="true" />
      {chipWords(key)}
    </button>
  ));

  // The one row of a station's board (#524): icons, and the day shown on the calendar. Weekday then number in every language.
  const shownDay = noticeDay ? dateOfKey(noticeDay) : null;
  const dayText = shownDay && `${shownDay.toLocaleDateString(language, { weekday: 'short' })} ${shownDay.getDate()}`;
  // Stays with the tabs as the airport's stepper does; its own padding holds the 48px touch areas.
  const buttonRow = !stepper && (
    <div data-tt-keep className="tt-row" role="group" aria-label={t(plan ? 'flights.time' : 'stationPanel.ttStepAria')} style={keep === 'stepper' ? { ...stuck(tabsHeight, 2), padding: undefined, paddingInline: 10 } : undefined}>
      {CHIPS.map(([id, key, Icon]) => (
        <button
          key={id} type="button" className="pressable hit-area" aria-pressed={pick.chip === id} aria-label={chipWords(key)}
          style={{ ...ctrl(pick.chip === id), padding: '4px', borderColor: chipBorder(id) }} onClick={() => pickChip(id)}
        >
          <Icon size={18} aria-hidden="true" />
        </button>
      ))}
      <button type="button" className="pressable hit-area" aria-label={[dayText, t('stationPanel.ttPickAria')].filter(Boolean).join(', ')} style={{ ...ctrl(), padding: '4px' }} onClick={() => setDraft(pick)}>
        <CalendarDays size={18} aria-hidden="true" />
        <span>{dayText}</span>
      </button>
    </div>
  );

  return (
    <>
      {/* display contents: the tabs and the row of buttons (or the stepper) then stick on their own, and the rest scrolls away. */}
      <div ref={topRef} style={keep !== 'all' ? { display: 'contents' } : { position: 'sticky', top: 0, zIndex: 2, background: 'var(--bg-panel-solid)', paddingBottom: GAP_PX, ...(plan && { display: 'flow-root', margin: '0 -10px', padding: '0 10px' }) }}>
        <div style={{ display: 'flow-root', ...(keep !== 'all' && stuck(0, 3)) }}>{plan ? pill?.(statusButton()) : <SwitchRow pill={pill} block={statusButton()} />}</div>
        {!message && (
          <>
            {buttonRow}
            {stepper && (
              <>
                <div className="tt-chips" style={{ marginTop: -3 }}><div>{chips}</div></div>
                <div data-tt-keep style={{ display: 'flex', gap: GAP_PX, alignItems: 'center', ...(keep === 'stepper' && stuck(tabsHeight, 2)) }} role="group" aria-label={t('flights.time')}>{/* a plan may list arrivals */}
                  <button type="button" className="pressable hit-area" aria-label={t('stationPanel.ttBack1h')} style={{ ...barCtrl(), flex: 1, ...hit('-2px', '-1.5px') }} onClick={() => setPick(back)}>−1h</button>
                  <button
                    type="button" className="hit-area" aria-label={t('stationPanel.ttPickAria')} onClick={() => setDraft(pick)}
                    style={{ alignSelf: 'stretch', ...hit('-1px', '-0.5px'), flex: 2, display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 6, background: 'none', border: 'none', cursor: 'pointer', color: 'var(--text-primary)', fontFamily: 'inherit', fontWeight: 800, fontSize: '1.08rem', fontVariantNumeric: 'tabular-nums' }}
                  >
                    <CalendarDays size={15} />{when(pick.dayIndex, pick.min)}
                  </button>
                  <button type="button" className="pressable hit-area" aria-label={t('stationPanel.ttFwd1h')} aria-disabled={!fwd || undefined} style={{ ...barCtrl(), flex: 1, opacity: fwd ? 1 : 0.4, ...hit('-2px', '-1.5px') }} onClick={() => fwd && setPick(fwd)}>+1h</button>
                </div>
              </>
            )}
            {allLines.length > 1 && (
              <div className={plan ? 'tt-lines' : undefined} style={{ ...scrollRow, gap: 4, padding: plan ? '1px 2px' : '4px 2px 2px', ...(plan && { position: 'relative' }) }} role="group" aria-label={t('stationPanel.ttLinesAria')}>{/* room for the ring: the scroll row clips overflow. relative: a badge's hidden word stays inside it */}
                <ListFilter size={15} aria-hidden="true" style={{ flexShrink: 0, alignSelf: 'center', marginRight: 2, color: 'var(--text-secondary)' }} />
                {allLines.map((l) => (
                  <button
                    key={l} type="button" className={plan ? 'hit-area' : undefined} aria-pressed={picked.has(String(l))} onClick={() => toggle(String(l))}
                    style={{
                      background: 'none', border: 'none', padding: 2, borderRadius: 10, cursor: 'pointer', flexShrink: 0,
                      opacity: picked.size === 0 || picked.has(String(l)) ? 1 : 0.35,
                      boxShadow: picked.has(String(l)) ? '0 0 0 2px var(--accent-ui)' : 'none',
                      ...hit('-0.5px', '-0.5px', '-2px'),
                    }}
                  >
                    {badge(l, extra?.lines.includes(l) ? METROBUS : EMT)}
                  </button>
                ))}
              </div>
            )}
            {/* A plan's bar has no bottom padding: this gap holds the switch's touch area. Always the same, so the rows do not move when the bar gives way. */}
            {plan && <div style={{ marginBottom: GAP_PX }}>{plan.heading}</div>}
          </>
        )}
      </div>
      {sheet}
      {message && (
        <p role="status" style={{ padding: 24, textAlign: 'center', color: 'var(--text-secondary)', fontWeight: 600 }}>{message}</p>
      )}
      {!message && planList}
      {!plan && !message && rows.length === 0 && (
        <p style={{ padding: 20, textAlign: 'center', color: 'var(--text-secondary)' }}>{t(bus ? 'stationPanel.ttNoMoreBus' : 'stationPanel.ttNoMore')}</p>
      )}
      {!plan && !message && rows.map((r, i) => (
        <div
          key={`${r.min}-${r.line}-${i}`}
          className="station-timetable-row" data-tt-row={i}
          style={{ display: 'flex', alignItems: 'center', gap: 4, height: ROW_HEIGHT_PX, borderTop: '1px solid var(--border-color)', padding: '0 6px' }}
        >
          {badge(r.line, r.network)}
          <span style={{ flex: 1, minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', fontWeight: 600, fontSize: bus ? '.98rem' : '1.08rem' }}>
            {r.headsign}
          </span>
          <span style={{ fontWeight: bus ? 700 : 800, fontSize: bus ? '1rem' : '1.08rem', fontVariantNumeric: 'tabular-nums', color: marks?.has(r) ? 'var(--last-departure)' : undefined }}>
            {formatMinutes(r.min)}
            {r.min >= 1440 && <sup style={{ fontSize: '.62em', marginLeft: 2, fontWeight: 700 }}>+1</sup>}{/* past midnight: next calendar day */}
          </span>
        </div>
      ))}
    </>
  );
};

export default StationTimetable;
