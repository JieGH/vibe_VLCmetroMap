// The words of the bus marker (#192): one label beside the disc, about time, and its text alternative.
const SOURCE_KEY = { disc: 'journey.busLive', dashed: 'journey.busEstimated', hollow: 'stationPanel.tabTimetable' };

const minutesText = (t, minutes) => (minutes == null ? '' : minutes < 0.5 ? t('common.due') : t('journey.busMinutes', { n: Math.round(minutes) }));

const sourceText = (t, est) => {
  if (est.kind === 'last') {
    const min = Math.floor((est.rowAgeMs ?? 0) / 60000);
    return min < 1 ? t('journey.busLastUnder') : t('journey.busLastMin', { n: min });
  }
  return SOURCE_KEY[est.kind] ? t(SOURCE_KEY[est.kind]) : '';
};

const sourced = (est, t, between = ' · ') => {
  const source = sourceText(t, est);
  if (!source) return '';
  const when = minutesText(t, est.minutes);
  return when ? `${source}${between}${when}` : source;
};

const comingText = (t, minutes) => {
  if (minutes < 0.5) return t('common.due');
  const n = Math.round(minutes);
  return n === 1 ? t('journey.busComingOne') : t('journey.busComing', { n });
};

/** Two lines: "Bus coming in / 3 minutes", or "Timetable / 7 min" when the time may be wrong. Empty when no dot is drawn. @param {Function} t translate(key, vars) */
export const busMarkerLabel = (est, t) => (['disc', 'dashed', 'stretch'].includes(est.kind) ? comingText(t, est.minutes) : sourced(est, t, '\n'));

/** The one text alternative of the marker: "Bus 16 to Vinalesa: Live position · 3 min". It names the source, which only the disc shows. */
export const busMarkerAria = (t, { line, headsign }, est) => {
  const text = est.kind === 'stretch' ? busMarkerLabel(est, t).replace('\n', ' ') : sourced(est, t);
  return text ? t('journey.busAria', { line, dest: headsign, text }) : '';
};
