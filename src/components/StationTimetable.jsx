// The Timetable tab of the single-station panel (#165): a sticky bar of chips, a
// day strip and a time stepper above the Station Timetable list.
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from '../i18n';
import { lineColor } from '../utils/lineColor';
import BusBadge from './BusBadge';
import { busBadgeBox } from '../utils/busBadgeStyle';
import { loadStationTimetable, loadStopTimetable } from '../services/stationTimetableData';
import {
  chipStart, departuresFor, formatMinutes, isExpired, listDays, resolveStopId, timetableFill, MAX_MINUTES,
} from '../services/stationTimetable';

// Row metrics match the bus stop board (BusStopBoard); shared with the Now-tab arrivals table.
export const ROW_HEIGHT_PX = 41; // ~15% tighter than 48; keep equal to BusStopBoard's ROW_HEIGHT_PX
export const BADGE_PX = 24;
const GAP_PX = 6;

const CHIPS = [['first', 'ttFirst'], ['hour', 'ttHour'], ['last', 'ttLast']];
const BUS_CHIP_KEYS = { ttFirst: 'ttFirstBus', ttLast: 'ttLastBus' };

// kind 'bus' (#166) is an EMT stop: badge, text sizes and wording follow the bus stop board.
const BusLineBadge = ({ line }) => (
  <BusBadge line={line} className="station-line-badge" style={{ ...busBadgeBox(BADGE_PX), borderRadius: 8, fontSize: '.78rem', fontWeight: 900 }} />
);
const MetroLineBadge = ({ line }) => (
  <span
    className="station-line-badge"
    style={{
      display: 'inline-flex', alignItems: 'center', justifyContent: 'center',
      minWidth: BADGE_PX, height: BADGE_PX, padding: '0 6px', borderRadius: 8,
      background: lineColor(line), color: '#fff', fontSize: '.95rem', fontWeight: 800, lineHeight: 1,
    }}
  >
    {line}
  </span>
);
const STEPS = [[-60, '−1h', 'ttBack1h'], [60, '+1h', 'ttFwd1h']];

const buttonStyle = (selected) => ({
  padding: '6px 12px', borderRadius: 8, border: '1px solid var(--border-color)', cursor: 'pointer',
  whiteSpace: 'nowrap', fontWeight: 600, fontSize: '.8rem', fontFamily: 'inherit',
  background: selected ? 'var(--surface-selected)' : 'transparent',
  color: selected ? 'var(--accent-ui)' : 'var(--text-primary)',
});

const scrollRow = { display: 'flex', gap: GAP_PX, overflowX: 'auto', scrollbarWidth: 'none', paddingBottom: GAP_PX };

/** Lazy-loads the bundled timetable for a comma-joined list of line ids: { calendar, lines } | 'error' | null while loading. */
const useStationTimetableData = (lineKey, load = loadStationTimetable) => {
  const [data, setData] = useState(null);
  useEffect(() => {
    let live = true;
    load(lineKey ? lineKey.split(',') : []).then(
      (d) => { if (live) setData(d); },
      () => { if (live) setData('error'); },
    );
    return () => { live = false; };
  }, [lineKey]);
  return data;
};

/** Now-tab fill (#165): scheduled departures for the next 2 h, below the live rows. Renders nothing when there are none. */
export const TimetableFill = ({ stationProps, stopId: busStopId, kind = 'metro', lineIds, arrivals, now: nowMs, asRows = false }) => {
  const { t } = useTranslation();
  const bus = kind === 'bus';
  const data = useStationTimetableData(lineIds.join(','), bus ? loadStopTimetable : loadStationTimetable);
  if (!data || data === 'error') return null;
  const stopId = bus ? busStopId : resolveStopId(data.calendar, stationProps);
  const rows = timetableFill(data.lines, data.calendar, stopId, arrivals, new Date(nowMs));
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
            {bus ? <BusLineBadge line={r.line} /> : <MetroLineBadge line={r.line} />}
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

const StationTimetable = ({ stationProps, stopId: busStopId, kind = 'metro', lineIds, now: nowMs, pill }) => {
  const bus = kind === 'bus';
  const { t, language } = useTranslation();
  const lineKey = lineIds.join(',');
  const data = useStationTimetableData(lineKey, bus ? loadStopTimetable : loadStationTimetable);
  const now = useMemo(() => new Date(nowMs), [nowMs]);
  const nowMinute = Math.floor(nowMs / 60000);

  // Opens on Leave now; the parent remounts this on a station change.
  const [pick, setPick] = useState(() => chipStart('now', { deps: [], dayIndex: 0, now }));

  // Each new pick (chip, day, stepper) is a new list: start it at the top, not at the old scroll offset.
  const topRef = useRef(null);
  useEffect(() => {
    for (let el = topRef.current?.parentElement; el; el = el.parentElement) {
      if (/(auto|scroll)/.test(getComputedStyle(el).overflowY)) { el.scrollTop = 0; break; }
    }
  }, [pick]);

  const ready = data && data !== 'error';
  const days = useMemo(() => (ready ? listDays(data.calendar, now) : []), [ready, data, nowMinute]); // eslint-disable-line react-hooks/exhaustive-deps
  const stopId = ready ? (bus ? busStopId : resolveStopId(data.calendar, stationProps)) : null;
  const day = days[pick.dayIndex];
  const deps = useMemo(
    () => (ready && stopId && day ? departuresFor(data.lines, data.calendar, stopId, day.key) : []),
    [ready, data, stopId, day],
  );
  const rows = deps.filter((d) => d.min >= pick.min);

  let message = null;
  if (data === 'error') message = t('stationPanel.ttLoadError');
  else if (!ready) message = t('stationPanel.ttLoading');
  else if (isExpired(data.calendar, now) || days.length === 0) message = t('stationPanel.ttExpired');
  else if (!stopId) message = t(bus ? 'stationPanel.ttNoStop' : 'stationPanel.ttNoStation');

  const stepTo = (min) => setPick((p) => ({ ...p, min: Math.max(0, Math.min(MAX_MINUTES, min)) }));
  const dayLabel = (d, i) => (i === 0
    ? t('stationPanel.ttToday')
    : d.date.toLocaleDateString(language, { weekday: 'short' }));

  return (
    <>
      <div ref={topRef} style={{ position: 'sticky', top: 0, zIndex: 2, background: 'var(--bg-panel-solid)', paddingBottom: GAP_PX }}>
        {pill}
        {!message && (
          <>
            <div style={scrollRow}>
              {CHIPS.map(([id, key]) => (
                <button key={id} type="button" style={buttonStyle(false)} onClick={() => setPick(chipStart(id, { deps, dayIndex: pick.dayIndex, now }))}>
                  {t(`stationPanel.${bus ? BUS_CHIP_KEYS[key] || key : key}`)}
                </button>
              ))}
              <button type="button" style={{ ...buttonStyle(false), marginLeft: 'auto' }} onClick={() => setPick(chipStart('now', { deps, dayIndex: 0, now }))}>
                {t('stationPanel.ttLeaveNow')}
              </button>
            </div>
            <div style={scrollRow} role="group" aria-label={t('stationPanel.ttDaysAria')}>
              {days.map((d, i) => (
                <button
                  key={d.key}
                  type="button"
                  aria-pressed={i === pick.dayIndex}
                  onClick={() => setPick((p) => ({ ...p, dayIndex: i }))}
                  style={{ ...buttonStyle(i === pick.dayIndex), display: 'flex', flexDirection: 'column', alignItems: 'center', minWidth: 54, lineHeight: 1.2 }}
                >
                  <span style={{ fontSize: '.68rem', opacity: 0.8 }}>{dayLabel(d, i)}</span>
                  <span style={{ fontSize: '1rem', fontWeight: 800 }}>{d.date.getDate()}</span>
                </button>
              ))}
            </div>
            <div style={{ display: 'flex', gap: GAP_PX, alignItems: 'center' }} role="group" aria-label={t('stationPanel.ttStepAria')}>
              {STEPS.slice(0, 1).map(([delta, label, aria]) => (
                <button key={delta} type="button" aria-label={t(`stationPanel.${aria}`)} style={{ ...buttonStyle(false), flex: 1 }} onClick={() => stepTo(pick.min + delta)}>{label}</button>
              ))}
              <span style={{ flex: 1.4, textAlign: 'center', fontWeight: 800, fontSize: '1.2rem', fontVariantNumeric: 'tabular-nums' }}>
                {formatMinutes(pick.min)}
              </span>
              {STEPS.slice(1).map(([delta, label, aria]) => (
                <button key={delta} type="button" aria-label={t(`stationPanel.${aria}`)} style={{ ...buttonStyle(false), flex: 1 }} onClick={() => stepTo(pick.min + delta)}>{label}</button>
              ))}
            </div>
          </>
        )}
      </div>
      {message && (
        <p role="status" style={{ padding: 24, textAlign: 'center', color: 'var(--text-secondary)', fontWeight: 600 }}>{message}</p>
      )}
      {!message && rows.length === 0 && (
        <p style={{ padding: 20, textAlign: 'center', color: 'var(--text-secondary)' }}>{t(bus ? 'stationPanel.ttNoMoreBus' : 'stationPanel.ttNoMore')}</p>
      )}
      {!message && rows.map((r, i) => (
        <div
          key={`${r.min}-${r.line}-${i}`}
          className="station-timetable-row"
          style={{ display: 'flex', alignItems: 'center', gap: 8, height: ROW_HEIGHT_PX, borderTop: '1px solid var(--border-color)', padding: '0 6px' }}
        >
          {bus ? <BusLineBadge line={r.line} /> : <MetroLineBadge line={r.line} />}
          <span style={{ flex: 1, minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', fontWeight: 600, fontSize: bus ? '.98rem' : '1.08rem' }}>
            {r.headsign}
          </span>
          <span style={{ fontWeight: bus ? 700 : 800, fontSize: bus ? '1rem' : '1.08rem', fontVariantNumeric: 'tabular-nums' }}>{formatMinutes(r.min)}</span>
        </div>
      ))}
    </>
  );
};

export default StationTimetable;
