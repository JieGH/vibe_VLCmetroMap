// Which Renfe train the Journey Overlay shows, if any (#238): the one the user will board next, from the live feed, and nothing else. Pure.
// Same moments as the bus marker (preview, walking to or waiting for the leg); no timetable-walk fallback: no live match, no marker.
import { plannedDeparture } from './journeyShape';
import { isRenfe } from './legMode';
import { legIndexOf } from './busMarkerTarget';
import { trainNumber } from '../../utils/renfeTrainNumber';

/**
 * @param {{live: object|null, view: 'detail'|'trip'|null, step?: {legIndex: number, kind: string}|null}} p
 * @returns {string[]|null} the train numbers of the departure being waited for (a merged twin "30716|14016" is two), or null
 */
export const renfeMarkerNumbers = ({ live, view, step = null }) => {
  if (!live) return null;
  const i = legIndexOf(live, view, step, (l) => l?.type === 'ride' && isRenfe(l.mode));
  const number = i < 0 ? null : plannedDeparture(live.legs[i])?.number;
  return number ? String(number).split('|') : null;
};

/** The one live train of those numbers (the freshest fix when the feed lists more than one), or null. */
export const waitedTrain = (trains, numbers) => {
  const hits = numbers ? trains.filter((t) => numbers.includes(trainNumber(t.tripId))) : [];
  return hits.reduce((a, b) => (!a || b.ts > a.ts ? b : a), null);
};
