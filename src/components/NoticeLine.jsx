// The Notice Line of a board (ADR-0033, decisions 3 and 4): icon, a few words, line badges where needed, "+2" for more. A tap opens the cards in place.
import React, { useState } from 'react';
import { ChevronRight } from 'lucide-react';
import { useTranslation } from '../i18n';
import { KIND_ICON, LineChips, Notice, hoursOf } from './NoticeCard';
import './NoticeLine.css';

// The words are about the lines, never about this stop (decision 12).
const wordsOf = (n, t, network) => {
  if (n.kind === 'allNight') return t('stationPanel.allNight');
  // Only Metro's timetable lacks the special day (decision 16a).
  if (n.kind === 'special') return t(network === 'metrovalencia' ? 'stationPanel.special' : 'serviceStatus.kind.special');
  return [t(`serviceStatus.kind.${n.kind}`), hoursOf(n)].filter(Boolean).join(' · ');
};

/** `notices`: what noticesAt says counts on this board, at least one, most serious first. `otherLines`: the board also lists lines of
 *  another network, so the badges always show. `open` and `onToggle`: for a board that moves when the cards open. */
const NoticeLine = ({ network, notices, boardLines, otherLines, now, open: held, onToggle }) => {
  const { t, language } = useTranslation();
  const [own, setOwn] = useState(false);
  const open = held ?? own;
  const [top] = notices;
  const Icon = KIND_ICON[top.kind];
  // Two nights of one kind name their lines together; the badges show only when some of the board's lines are left out.
  const same = new Set(notices.filter((n) => n.kind === top.kind).flatMap((n) => n.lines));
  const named = boardLines.map(String).filter((l) => same.has(l));
  const more = notices.length - 1;
  return (
    <div className="notice-line">
      <button type="button" className="notice-line-btn pressable" aria-expanded={open} onClick={() => (onToggle ?? setOwn)(!open)}>
        <Icon size={16} aria-hidden="true" />
        <span className="notice-line-text">{wordsOf(top, t, network)}</span>
        {(otherLines || named.length < boardLines.length) && <LineChips network={network} lines={named} t={t} />}
        {more > 0 && (
          <>
            <span className="notice-line-more" aria-hidden="true">+{more}</span>
            <span className="visually-hidden"> {t(more === 1 ? 'serviceStatus.moreNotice' : 'serviceStatus.moreNotices', { n: more })}</span>
          </>
        )}
        <ChevronRight size={18} aria-hidden="true" className="notice-line-chev" />
      </button>
      {open && <div className="notice-line-open">{notices.map((n) => <Notice key={n.id} network={network} n={n} language={language} now={now} t={t} />)}</div>}
    </div>
  );
};

export default NoticeLine;
