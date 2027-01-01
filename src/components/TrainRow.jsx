// One Renfe train on a board in the colours of ADR-0028 (docs/design/board-colours.md): the facts of the train go in, a BoardRow comes out.
// The 5 minute limit, the 2 minute hurry and the 10 minute countdown are decided here, so every board of trains reads the same.
import React, { memo } from 'react';
import { useTranslation } from '../i18n';
import { clockAt, countdownLabel, countdownUnit, DUE_THRESHOLD_SECONDS } from '../utils/countdownHeat';
import { delayText, LATE_MIN } from '../utils/delay';
import { HURRY_SEC, showsCountdown, timeRole } from '../utils/boardRoles';
import { isRowLive } from '../utils/liveRow';
import RowLive from './RowLive';
import { FeedSign } from './FeedDown';
import BoardRow from './BoardRow';

const expectedMs = ({ scheduledMs, delayMin }) => scheduledMs + (delayMin || 0) * 60000;
const dueSecOf = (train) => Math.max(0, (expectedMs(train) - train.now) / 1000);

/**
 * node: the first column (a line badge, an operator badge). nodeKey: must change when node looks different (line, operator, theme), or the row keeps the old badge. destination, shortName (Adif's short spelling, shown instead of the destination; a screen reader still hears the full one), number (none: no label), platform, note (a Service Note).
 * scheduledMs, delayMin (null or 0: none known), cancelled. arrival: the train comes in, so nothing is red: red means almost too late to leave (ADR-0032).
 *  live: { isLive, seenAt }, or none for a row with no live mark. now: epoch ms. down: the feed is down (ADR-0039), so the time is a timetable time.
 */
function TrainRow({ rowKey, node, destination, shortName, number, platform, note, scheduledMs, delayMin, cancelled = false, live, now, arrival = false, down = false }) {
  const { t } = useTranslation();
  const moved = !cancelled && delayMin > 0; // from 1 minute the new clock stands below; from 5 it is orange and Delayed is on line 2
  const late = moved && delayMin >= LATE_MIN;
  const dueSec = dueSecOf({ scheduledMs, delayMin, now });
  const counts = !cancelled && !moved && showsCountdown(dueSec);
  const first = clockAt(scheduledMs);
  const unit = countdownUnit(dueSec);
  // A countdown or a new time below the clock says "Scheduled" for the clock, so the status word does not say it again.
  const showsBelow = counts || moved;
  const [role, key] = cancelled ? ['off', 'renfe.cancelled'] : late ? ['change', 'flights.status.delayed'] : [undefined, !down && isRowLive(live ?? {}, now) ? 'renfe.train.onTime' : 'flights.status.scheduled'];
  // A train 1 to 4 minutes late is neither On time nor Delayed: its new time says it.
  const silent = (moved && !late) || (showsBelow && key === 'flights.status.scheduled');
  const labels = silent ? [] : [{ role, text: late ? `${t(key)} +${delayText(delayMin)}` : t(key), hidden: !role }];
  const place = !cancelled && platform ? { text: platform, word: platform === 'BUS' ? undefined : t('renfe.platformHead') } : undefined;

  const arriving = counts && dueSec <= DUE_THRESHOLD_SECONDS;
  const time = {
    before: !cancelled && (down ? <FeedSign down /> : live && <RowLive row={live} now={now} />),
    big: first,
    bigWord: showsBelow ? t('flights.scheduled') : undefined,
    below: moved ? clockAt(expectedMs({ scheduledMs, delayMin }))
      : arriving ? t('common.due') // no blinking dot: with it the word needs a wider column ("Llegando" is the longest), and the live mark on line 1 already says live
      : counts ? <span><span className="station-arrival-num">{countdownLabel(dueSec, '')}</span><span style={{ fontSize: '.74rem', fontWeight: 600, marginLeft: 3 }}>{t(`common.${unit}`)}</span></span> : undefined,
    belowRole: !showsBelow ? undefined : arrival ? role : timeRole(dueSec, delayMin),
    belowWord: moved ? t('flights.expected') : undefined,
  };
  return <BoardRow rowKey={rowKey} cancelled={cancelled} node={node} name={shortName ?? destination} fullName={destination} number={number} place={place} labels={labels} time={time} note={note} />;
}

// `now` moves every 10 s but a row changes about once a minute, so a tick skips the rows whose look did not change. nodeKey says when the node changed (the caller makes a new node each render).
const same = ['rowKey', 'nodeKey', 'destination', 'shortName', 'number', 'platform', 'note', 'scheduledMs', 'delayMin', 'cancelled', 'arrival', 'down'];
const look = ({ live, ...train }) => {
  const dueSec = dueSecOf(train);
  const counts = !train.cancelled && !(train.delayMin > 0) && showsCountdown(dueSec); // a clock does not change with the time, a countdown does
  return [counts && countdownLabel(dueSec, ''), dueSec <= HURRY_SEC, dueSec <= DUE_THRESHOLD_SECONDS, live && isRowLive(live, train.now)].join();
};
export default memo(TrainRow, (a, b) => same.every((k) => a[k] === b[k]) && a.live?.isLive === b.live?.isLive && look(a) === look(b));
