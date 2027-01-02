// What one Station's metro list shows (ADR-0038): live rows, or Scheduled Departures while its feed is down.
import { useScheduledRows, useServiceEnded, useServiceOverCheck } from './StationTimetable';
import { getStationFocus } from '../services/stationFocus';
import { feedIsDown, metroSource, useFeedSeries } from '../utils/useFeedSeries';
import { isRowLive } from '../utils/liveRow';

/** `ownLines` stands before the served lines. Without `watch` no series of tries runs (a pin is no Station). */
export const useMetroFeed = (stationProps, now, { ownLines, watch = true } = {}) => {
  // Read on each render: an answer redraws a card before the sheet's clock ticks.
  const focus = getStationFocus(stationProps, now);
  const lineIds = (ownLines || focus.servedLines || []).map((l) => String(typeof l === 'object' && l !== null ? (l.line || l.id || '') : l));
  const isOver = useServiceOverCheck({ stationProps, lineIds, now });
  const series = useFeedSeries(watch && stationProps ? metroSource(stationProps) : null, isOver);
  // A row may carry the green signal if it was fresh when the series of tries started, or was heard since.
  const isFresh = (a) => isRowLive(a, series.startedAt);
  // After an empty answer the line goes once "End of service" shows, without waiting for the next try.
  const over = useServiceEnded({ stationProps, lineIds: series.empty ? lineIds : [], now });
  const feedDown = feedIsDown(series) && !(over && series.empty && !series.offline);
  const scheduled = useScheduledRows({ stationProps, lineIds, now, wanted: feedDown });
  // Live times and timetable times are never mixed.
  const rows = feedDown ? (scheduled?.rows || []) : focus.arrivals;
  return { series, focus, lineIds, isFresh, feedDown, scheduled, rows };
};
