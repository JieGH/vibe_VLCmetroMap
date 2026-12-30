// The parts of a Notice Line (ADR-0033, decisions 3 and 4) and of the block beside the Now | Timetable switch (#523): there it is one word,
// and the rest stays in the accessible name and at the top of the opened cards.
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
 *  `cards(shown)`: a day's Timetable hands in its own notices, each with its `network`. `words`: what to say in place of the kind. A board of two networks: `also` is the second one and its lines, and its notices carry `network`. */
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
  // In a Timetable only for the notices of the day it shows (`shown`), or it would speak of a day they do not cover.
  const unsaid = (shown) => (block ? [...new Set(notices
    .filter((n) => n.kind === 'allNight' || (n.kind === 'special' && netOf(n) === 'metrovalencia'))
    .filter((n) => !shown || shown.some((s) => s.id === n.id && s.kind === n.kind && s.network === netOf(n)))
    .map((n) => wordsOf(n, t, netOf(n))))] : []);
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
    cards: open && ((shown) => (
      <div className="notice-line-open">
        {block && chips && <div className="notice-line-lines">{chips}</div>}
        {unsaid(shown).map((line) => <p key={line} className="notice-line-said">{line}</p>)}
        {notices.map((n) => <Notice key={`${netOf(n)}-${n.id}`} network={netOf(n)} n={n} language={language} now={now} t={t} />)}
      </div>
    )),
  };
};

const toTop = (ref) => { if (ref.current) ref.current.scrollTop = 0; };

/** The block of a Metro Station or bus stop board (#523): its `button` for the switch's row and, while open, `cards(shown)`. Open for one
 *  `place` (station or stop, and tab), so another starts closed. `body`: the board's scrolling body. */
export const useNoticeBlock = (place, body, props) => {
  const { t, language } = useTranslation();
  const [openAt, setOpenAt] = useState(null);
  const has = props.notices.length > 0;
  if (openAt !== null && (openAt !== place || !has)) setOpenAt(null); // left, or the notices went: it starts closed
  if (!has) return { close: () => setOpenAt(null) };
  const onToggle = (open) => {
    // The cards open at the top of the list, under the row that stays: go there, or a scrolled reader sees nothing.
    if (open) toTop(body);
    setOpenAt(open ? place : null);
  };
  const { button, cards } = noticeParts({ ...props, block: true, open: openAt === place, onToggle, t, language });
  return { button, cards: cards ? (shown) => <div className="notice-line">{cards(shown)}</div> : undefined, close: () => setOpenAt(null) };
};

