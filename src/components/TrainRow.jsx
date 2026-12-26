// One Renfe train on a board in the colours of ADR-0028 (docs/design/board-colours.md): the facts of the train go in, a BoardRow comes out.
// The 5 minute limit, the 2 minute hurry and the 60 minute countdown are decided here, so every board of trains reads the same.
import React, { memo } from 'react';
import { useTranslation } from '../i18n';
import { clockAt, countdownLabel, countdownUnit, DUE_THRESHOLD_SECONDS, showsClock } from '../utils/countdownHeat';
import { delayText, LATE_MIN } from '../utils/delay';
import { HURRY_SEC, timeRole } from '../utils/boardRoles';
import { isRowLive } from '../utils/liveRow';
import RowLive from './RowLive';
import BoardRow from './BoardRow';

const expectedMs = ({ scheduledMs, delayMin }) => scheduledMs + (delayMin || 0) * 60000;
const dueSecOf = (train) => Math.max(0, (expectedMs(train) - train.now) / 1000);

// A name may break after a slash.
const breakable = (name) => name.split(/(?<=\/)/).map((part, i) => <React.Fragment key={i}>{i > 0 && <wbr />}{part}</React.Fragment>);

/**
 * node: the first column (a line badge, an operator badge). nodeKey: must change when node looks different (line, operator, theme), or the row keeps the old badge. destination, shortName (Adif's short spelling, shown instead of the destination; a screen reader still hears the full one), number (none: no label), platform, note (a Service Note).
 * scheduledMs, delayMin (null or 0: none known), cancelled. live: { isLive, seenAt }, or none for a row with no live mark. now: epoch ms.
 */
function TrainRow({ rowKey, node, destination, shortName, number, platform, note, scheduledMs, delayMin, cancelled = false, live, now }) {
  const { t } = useTranslation();
  const late = !cancelled && delayMin >= LATE_MIN;
  const dueSec = dueSecOf({ scheduledMs, delayMin, now });
  const clock = clockAt(expectedMs({ scheduledMs, delayMin }));
  const first = clockAt(scheduledMs);
  // A late train says how late on line 2; "On time" and "Scheduled" are not shown, a screen reader still hears them.
  const [role, key] = cancelled ? ['off', 'renfe.cancelled'] : late ? ['change', 'flights.status.delayed'] : [undefined, isRowLive(live ?? {}, now) ? 'renfe.train.onTime' : 'flights.status.scheduled'];
  const labels = [{ role, text: late ? `${t(key)} +${delayText(delayMin)}` : t(key), hidden: !role }];
  const place = !cancelled && platform ? { text: platform, word: platform === 'BUS' ? undefined : t('renfe.platformHead') } : undefined;

  let time;
  if (cancelled) time = { big: first };
  else {
    const showClock = showsClock(dueSec);
    const unit = countdownUnit(dueSec);
    time = {
      before: live && (
        <>
          <RowLive row={live} now={now} />
          {dueSec <= DUE_THRESHOLD_SECONDS && <span className={`station-arriving-dot ${live.isLive ? 'pulse' : ''}`} data-testid="station-arriving-dot" style={{ width: 7, height: 7, borderRadius: '50%', background: 'currentColor', display: 'inline-block' }} />}
        </>
      ),
      flag: showClock && late ? t('flights.newTime') : undefined,
      big: <span><span className="station-arrival-num">{countdownLabel(dueSec, t('common.due'), clock)}</span>{unit && <span style={{ fontSize: '.74rem', fontWeight: 600, marginLeft: 3, color: 'var(--text-secondary)' }}>{t(`common.${unit}`)}</span>}</span>,
      bigRole: timeRole(dueSec, delayMin),
      first: !showClock || first !== clock ? first : undefined,
      firstWord: t('flights.scheduled'),
      delay: delayMin > 0 && !late ? `+${delayText(delayMin)}` : undefined, // from 5 minutes the minutes are on line 2
    };
  }
  return <BoardRow rowKey={rowKey} cancelled={cancelled} node={node} name={shortName && shortName !== destination ? <><span aria-hidden="true">{breakable(shortName)}</span><span className="visually-hidden">{destination}</span></> : breakable(destination)} number={number} place={place} labels={labels} time={time} note={note} />;
}

// `now` moves every 10 s but a row changes about once a minute, so a tick skips the rows whose look did not change. nodeKey says when the node changed (the caller makes a new node each render).
const same = ['rowKey', 'nodeKey', 'destination', 'shortName', 'number', 'platform', 'note', 'scheduledMs', 'delayMin', 'cancelled'];
const look = ({ live, ...train }) => {
  const dueSec = dueSecOf(train);
  return [countdownLabel(dueSec, '', ''), dueSec <= HURRY_SEC, dueSec <= DUE_THRESHOLD_SECONDS, live && isRowLive(live, train.now)].join();
};
export default memo(TrainRow, (a, b) => same.every((k) => a[k] === b[k]) && a.live?.isLive === b.live?.isLive && look(a) === look(b));
