// The words of the bus marker (#192): one label beside the disc, "source · minutes", and its text alternative.
const SOURCE_KEY = { disc: 'journey.busLive', dashed: 'journey.busEstimated', hollow: 'stationPanel.tabTimetable' };

const minutesText = (t, minutes) => (minutes == null ? '' : minutes < 0.5 ? t('common.due') : t('journey.busMinutes', { n: Math.round(minutes) }));

const sourceText = (t, est) => {
  if (est.kind === 'stretch') {
    if (est.stopsAway >= 2) return t('journey.busStopsAway', { n: est.stopsAway });
    return est.stopsAway === 1 ? t('journey.busStopAway') : t('journey.busEstimated'); // never "About 0 stops"
  }
  if (est.kind === 'last') {
    const min = Math.floor((est.rowAgeMs ?? 0) / 60000);
    return min < 1 ? t('journey.busLastUnder') : t('journey.busLastMin', { n: min });
  }
  return SOURCE_KEY[est.kind] ? t(SOURCE_KEY[est.kind]) : '';
};

/** "Live position · 3 min". Empty when no dot is drawn. @param {Function} t translate(key, vars) */
export const busMarkerLabel = (est, t) => {
  const source = sourceText(t, est);
  if (!source) return '';
  const when = minutesText(t, est.minutes);
  return when ? `${source} · ${when}` : source;
};

/** The one text alternative of the marker: "Bus 16 to Vinalesa: Live position · 3 min". */
export const busMarkerAria = (t, { line, headsign }, est) => {
  const text = busMarkerLabel(est, t);
  return text ? t('journey.busAria', { line, dest: headsign, text }) : '';
};
