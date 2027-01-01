// The Board Status Button (ADR-0037): always at the right of a board's switch. It opens the Service Status sheet above the board.
import React, { useEffect, useId } from 'react';
import { ChevronRight, CircleHelp, Info } from 'lucide-react';
import { useTranslation } from '../i18n';
import { useServiceStatus } from '../services/useServiceStatus';
import { dropBoardStatus, openBoardStatus, updateBoardStatus, useBoardStatusOpen } from '../services/boardStatus';
import { serviceStatusOn } from '../utils/serviceStatusSwitch';
import { networkStatus, usableEntry } from '../utils/operatorNotices';
import { reportUsage } from '../utils/telemetry';
import { noticeParts, statusAria } from './noticeParts';

/** `notices`: what counts on this board, most serious first. `also`: the second network of a stop, and its lines. `name`: the stop or Station. */
export default function BoardStatusButton({ name, network, boardLines, also, notices }) {
  const { t, language } = useTranslation();
  const id = useId();
  const open = useBoardStatusOpen(id);
  const { networks: answer, now } = useServiceStatus();
  const board = { name, network, notices, lines: { [network]: boardLines, ...(also && { [also.network]: also.lines }) } };
  useEffect(() => { updateBoardStatus(id, board); }); // the open sheet follows the board
  useEffect(() => () => dropBoardStatus(id), [id]);
  if (!serviceStatusOn()) return null;

  const statuses = Object.keys(board.lines).map((net) => {
    const entry = usableEntry(answer?.[net], now);
    return [net, networkStatus(entry?.notices, now, entry?.partial)];
  });
  const label = statuses.map(([net, st]) => statusAria(t, net, st)).join('; ');
  const press = (opener) => {
    reportUsage('feature_open', { feature: 'network_status' });
    openBoardStatus({ id, opener, network: notices[0]?.network ?? network, board });
  };
  if (notices.length) return noticeParts({ network, notices, boardLines, also, now, open, onToggle: (_, opener) => press(opener), block: true, label, t, language }).button;

  const unread = statuses.every(([, st]) => st.level === 'nodata');
  const Icon = unread ? CircleHelp : Info; // never a check mark: other lines may be disrupted
  return (
    <button type="button" className={`notice-line-btn notice-block pressable hit-area${unread ? ' tone-nodata' : ''}`} aria-expanded={open} onClick={(e) => { e.stopPropagation(); press(e.currentTarget); }}>
      <Icon size={15} aria-hidden="true" />
      <span className="notice-line-text">{t('quickAccess.status')}</span>
      <span className="visually-hidden">, {label}</span>
      <ChevronRight size={14} aria-hidden="true" className="notice-line-chev" />
    </button>
  );
}
