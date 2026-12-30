// The Notice Line of a board (ADR-0033, decisions 3 and 4): icon, a few words, line badges where needed, "+2" for more. A tap opens the cards in place.
import React, { useState } from 'react';
import { ChevronRight } from 'lucide-react';
import { useTranslation } from '../i18n';
import { noticeWord } from '../utils/operatorNotices';
import { KIND_ICON, LineChips, Notice, hoursOf } from './NoticeCard';
import './NoticeLine.css';

// The words are about the lines, never about this stop (decision 12); a notice that names this stop (`here`) says only its kind.
const wordsOf = (n, t, network, mixed) => {
  if (n.kind === 'allNight') return t('stationPanel.allNight');
  // Only Metro's timetable lacks the special day (decision 16a).
  if (n.kind === 'special') return t(network === 'metrovalencia' ? 'stationPanel.special' : 'serviceStatus.kind.special');
  return [t(mixed ? 'serviceStatus.kind.change' : noticeWord(n)), hoursOf(n)].filter(Boolean).join(' · ');
};

/** `notices`: what noticesAt says counts on this board, at least one, most serious first. `otherLines`: the board also lists lines of
 *  another network, so the badges always show. `words`: what to say in place of the kind. A board of two networks: `also` is the second one and its lines, and its notices carry `network`. `open` and `onToggle`: for a board that moves when the cards open. */
const NoticeLine = ({ network, notices, boardLines, also, otherLines, now, open: held, onToggle, words }) => {
  const { t, language } = useTranslation();
  const [own, setOwn] = useState(false);
  const open = held ?? own;
  const [top] = notices;
  const Icon = KIND_ICON[top.kind];
  // Two nights of one kind name their lines together; the badges show only when some of the board's lines are left out.
  const netOf = (n) => n.network ?? network;
  const boards = [{ network, lines: boardLines }, ...(also ? [also] : [])];
  const named = boards.map((b) => {
    const same = new Set(notices.filter((n) => n.kind === top.kind && netOf(n) === b.network).flatMap((n) => n.lines));
    return { network: b.network, lines: b.lines.map(String).filter((l) => same.has(l)) };
  });
  const leftOut = named.some((b, i) => b.lines.length < boards[i].lines.length);
  // One word for all the badges: when their notices have different ones, it is "Change".
  const mixed = !top.here && new Set(notices.filter((n) => n.kind === top.kind).map(noticeWord)).size > 1;
  const more = notices.length - 1;
  return (
    <div className="notice-line">
      <button type="button" className="notice-line-btn pressable" aria-expanded={open} onClick={() => (onToggle ?? setOwn)(!open)}>
        <Icon size={16} aria-hidden="true" />
        <span className="notice-line-text">{words ?? wordsOf(top, t, netOf(top), mixed)}</span>
        {!top.here && (otherLines || leftOut) && named.map((b) => <LineChips key={b.network} network={b.network} lines={b.lines} t={t} />)}
        {more > 0 && (
          <>
            <span className="notice-line-more" aria-hidden="true">+{more}</span>
            <span className="visually-hidden"> {t(more === 1 ? 'serviceStatus.moreNotice' : 'serviceStatus.moreNotices', { n: more })}</span>
          </>
        )}
        <ChevronRight size={18} aria-hidden="true" className="notice-line-chev" />
      </button>
      {open && <div className="notice-line-open">{notices.map((n) => <Notice key={`${netOf(n)}-${n.id}`} network={netOf(n)} n={n} language={language} now={now} t={t} />)}</div>}
    </div>
  );
};

export default NoticeLine;
