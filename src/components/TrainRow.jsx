// One Renfe train on a board in the colours of ADR-0028 (docs/design/board-colours.md): the facts of the train go in, a BoardRow comes out.
// The 5 minute limit, the 2 minute hurry and the 60 minute countdown are decided here, so every board of trains reads the same.
import React, { memo } from 'react';
import { useTranslation } from '../i18n';
import { clockAt, countdownLabel, countdownUnit, showsClock } from '../utils/countdownHeat';
import { delayText, LATE_MIN } from '../utils/delay';
import { isRowLive } from '../utils/liveRow';
import RowLive from './RowLive';
import BoardRow from './BoardRow';

const HURRY_SEC = 120;

/**
 * node: the first column (a line badge, an operator badge). destination, number (none: no label), platform, note (a Service Note).
 * scheduledMs, delayMin (null or 0: none known), cancelled. live: { isLive, seenAt }, or none for a row with no live mark. now: epoch ms.
 */
function TrainRow({ rowKey, node, destination, number, platform, note, scheduledMs, delayMin, cancelled = false, live, now }) {
  const { t } = useTranslation();
  const late = !cancelled && delayMin >= LATE_MIN;
  const dueSec = Math.max(0, (scheduledMs + (delayMin || 0) * 60000 - now) / 1000);
  const clock = clockAt(scheduledMs + (delayMin || 0) * 60000);
  const first = clockAt(scheduledMs);
  const [role, key] = cancelled ? ['off', 'renfe.cancelled'] : late ? ['change', 'flights.status.delayed'] : [undefined, isRowLive(live ?? {}, now) ? 'renfe.train.onTime' : 'flights.status.scheduled'];
  const word = { role, text: t(key) };
  const labels = [!cancelled && platform && { role: 'place', text: t('renfe.platform', { platform }) }, word].filter(Boolean);

  let time;
  if (cancelled) time = { big: first };
  else {
    const showClock = showsClock(dueSec);
    const hurry = !showClock && dueSec <= HURRY_SEC;
    const unit = countdownUnit(dueSec);
    time = {
      before: live && (
        <>
          <RowLive row={live} now={now} />
          {dueSec <= 30 && <span className={`station-arriving-dot ${live.isLive ? 'pulse' : ''}`} data-testid="station-arriving-dot" style={{ width: 7, height: 7, borderRadius: '50%', background: 'currentColor', display: 'inline-block' }} />}
        </>
      ),
      flag: showClock && late ? t('flights.newTime') : undefined,
      big: <span><span className="station-arrival-num">{countdownLabel(dueSec, t('common.due'), clock)}</span>{unit && <span style={{ fontSize: '.74rem', fontWeight: 600, marginLeft: 3, color: 'var(--text-secondary)' }}>{t(`common.${unit}`)}</span>}</span>,
      bigRole: hurry ? 'hurry' : late ? 'change' : undefined,
      first: !showClock || first !== clock ? first : undefined,
      firstWord: t('flights.scheduled'),
      delay: delayMin > 0 ? `+${delayText(delayMin)}` : undefined,
      delayRole: late ? 'change' : undefined,
    };
  }
  return <BoardRow rowKey={rowKey} cancelled={cancelled} node={node} name={destination.split(/(?<=\/)/).map((part, i) => <React.Fragment key={i}>{i > 0 && <wbr />}{part}</React.Fragment>)} number={number} labels={labels} time={time} note={note} />;
}

// `now` moves every 10 s but a row changes about once a minute, so a tick skips the rows whose look did not change. nodeKey says when the node changed (the caller makes a new node each render).
const same = ['rowKey', 'nodeKey', 'destination', 'number', 'platform', 'note', 'scheduledMs', 'delayMin', 'cancelled'];
const look = ({ scheduledMs, delayMin, now, live }) => {
  const dueSec = Math.max(0, (scheduledMs + (delayMin || 0) * 60000 - now) / 1000);
  return [countdownLabel(dueSec, '', ''), dueSec <= HURRY_SEC, dueSec <= 30, live && isRowLive(live, now)].join();
};
export default memo(TrainRow, (a, b) => same.every((k) => a[k] === b[k]) && a.live?.isLive === b.live?.isLive && look(a) === look(b));
