// Parts of the arrivals table: ArrivalsHead and the due cell serve the Metro, EMT and MetroBus boards, BoardHead the Renfe and flight rows (BoardRow, ADR-0030).
import React from 'react';
import { countdownHeat, countdownLabel, countdownUnit } from '../utils/countdownHeat';
import RowLive from './RowLive';
import { FeedSign } from './FeedDown';

export const ARRIVAL_ROW_HEIGHT_PX = 41; // ~15% tighter than 48; keep equal to StationTimetable's ROW_HEIGHT_PX

export const ArrivalsHead = ({ t, top = 0, labels = [t('stationPanel.line'), t('stationPanel.towards'), t('stationPanel.due')] }) => (
  <thead>
    <tr style={{
      fontSize: '.68rem', letterSpacing: '.06em', textTransform: 'uppercase', color: 'var(--text-secondary)',
      position: 'sticky', top, background: 'var(--bg-panel-solid)', zIndex: 1,
    }}>
      <th scope="col" style={{ textAlign: 'left', padding: '4px 2px 3px 6px', fontWeight: 700 }}>{labels[0]}</th>
      <th scope="col" style={{ textAlign: 'left', padding: '4px 6px 3px 2px', fontWeight: 700 }}>{labels[1]}</th>
      <th scope="col" style={{ textAlign: 'right', padding: '4px 6px 3px', fontWeight: 700 }}>{labels[2]}</th>
    </tr>
  </thead>
);

// The head of a board of BoardRow rows: destination, place, time. The widths are in rem, so they follow the Font size; sentence case (ADR-0030).
export const BoardHead = ({ labels, top = 0 }) => {
  const th = { padding: '6px 4px 4px', fontSize: '.72rem', fontWeight: 600 };
  return (
    <>
      <colgroup><col /><col style={{ width: '3rem' }} /><col style={{ width: '4.9rem' }} /></colgroup>
      <thead>
        <tr style={{ color: 'var(--text-secondary)', position: 'sticky', top, background: 'var(--bg-panel-solid)', zIndex: 1 }}>
          <th scope="col" style={{ ...th, textAlign: 'left', paddingLeft: 10 }}>{labels[0]}</th>
          <th scope="col" style={{ ...th, textAlign: 'center', padding: '6px 0 4px' }}>{labels[1]}</th>
          <th scope="col" style={{ ...th, textAlign: 'right', paddingRight: 10 }}>{labels[2]}</th>
        </tr>
      </thead>
    </>
  );
};

// The due cell: heat colour, live dot under 30 s, live mark, number and unit. clock is the expected 'HH:MM', shown past 60 minutes (#278). row carries isLive (and seenAt), or scheduled for a timetable time of a down feed or of a diverted line (quiet, not the heat colour).
export const ArrivalDueCell = ({ row, dueSec, clock, theme, now, t }) => {
  const heat = row.diverted ? 'var(--text-secondary)' : countdownHeat(dueSec, theme);
  const sign = (gap) => (row.scheduled ? <FeedSign down gap={gap} diverted={row.diverted} theme={theme} /> : <RowLive row={row} now={now} gap={gap} />);
  return (
    <td
      className="station-arrival-due"
      style={{
        padding: '4px 6px', textAlign: 'right', whiteSpace: 'nowrap',
        fontWeight: 700, fontSize: '1rem', fontVariantNumeric: 'tabular-nums',
        color: heat,
      }}
    >
      {dueSec <= 30 ? (
        <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5, justifyContent: 'flex-end' }}>
          {sign()}
          <span
            className={`station-arriving-dot ${row.isLive ? 'pulse' : ''}`}
            data-testid="station-arriving-dot"
            style={{ width: 7, height: 7, borderRadius: '50%', background: heat, display: 'inline-block' }}
          />
          {countdownLabel(dueSec, t('common.due'))}
        </span>
      ) : (
        <>
          {sign(5)}
          <span className="station-arrival-num">
            {countdownLabel(dueSec, t('common.due'), clock)}
          </span>
          {countdownUnit(dueSec) && (
            <span style={{ fontSize: '.74rem', fontWeight: 600, marginLeft: 2, color: 'var(--text-secondary)' }}>
              {t(`common.${countdownUnit(dueSec)}`)}
            </span>
          )}
        </>
      )}
    </td>
  );
};
