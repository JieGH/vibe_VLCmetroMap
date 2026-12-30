// The Notice Line of a board (ADR-0033, decisions 3 and 4): icon, a few words, line badges where needed, "+2" for more. A tap opens the cards in place.
// `block`: beside the Now | Timetable switch it is one word; the rest stays in the accessible name and at the top of the opened cards (#523).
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

/** The button and the opened cards, apart, for a board that stands them in two places. `notices`: what noticesAt says counts on this
 *  board, at least one, most serious first. `otherLines`: the board also lists lines of another network, so the badges always show.
 *  `words`: what to say in place of the kind. A board of two networks: `also` is the second one and its lines, and its notices carry `network`. */
export const noticeParts = ({ network, notices, boardLines, also, otherLines, now, open, onToggle, words, block, t, language }) => {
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
  const long = words ?? wordsOf(top, t, netOf(top), mixed);
  const short = block && t((mixed ? 'serviceStatus.kind.change' : noticeWord(top)).replace('.kind.', '.short.'));
  const chips = !top.here && (otherLines || leftOut) && named.map((b) => <LineChips key={b.network} network={b.network} lines={b.lines} t={t} />);
  // What no card says itself: that the night, or the special day, is not in the timetable.
  const unsaid = block ? [...new Set(notices.filter((n) => n.kind === 'allNight' || (n.kind === 'special' && netOf(n) === 'metrovalencia')).map((n) => wordsOf(n, t, netOf(n))))] : [];
  return {
    button: (
      <button type="button" className={`notice-line-btn pressable${block ? ' notice-block hit-area' : ''}`} aria-expanded={open} onClick={(e) => { e.stopPropagation(); onToggle(!open); }}>
        <Icon size={block ? 15 : 16} aria-hidden="true" />
        <span className="notice-line-text">{block ? short : long}</span>
        {block ? <span className="visually-hidden">{long !== short && `: ${long}`} {chips}</span> : chips}
        {more > 0 && (
          <>
            <span className="notice-line-more" aria-hidden="true">+{more}</span>
            <span className="visually-hidden"> {t(more === 1 ? 'serviceStatus.moreNotice' : 'serviceStatus.moreNotices', { n: more })}</span>
          </>
        )}
        <ChevronRight size={block ? 14 : 18} aria-hidden="true" className="notice-line-chev" />
      </button>
    ),
    cards: open && (
      <div className="notice-line-open">
        {unsaid.map((line) => <p key={line} className="notice-line-said">{line}</p>)}
        {notices.map((n) => <Notice key={`${netOf(n)}-${n.id}`} network={netOf(n)} n={n} language={language} now={now} t={t} />)}
      </div>
    ),
  };
};

/** `open` and `onToggle`: for a board that moves when the cards open. */
const NoticeLine = ({ open: held, onToggle, ...props }) => {
  const { t, language } = useTranslation();
  const [own, setOwn] = useState(false);
  const { button, cards } = noticeParts({ ...props, open: held ?? own, onToggle: onToggle ?? setOwn, t, language });
  return <div className="notice-line">{button}{cards}</div>;
};

export default NoticeLine;
