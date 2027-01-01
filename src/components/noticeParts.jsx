// The parts of a Notice Line (ADR-0033, decisions 3 and 4) and of the block in the row of a board's tabs (#523, #542): there it is one word or only its sign,
// and the rest stays in the accessible name and at the top of the opened cards.
import React, { useState } from 'react';
import { ChevronRight } from 'lucide-react';
import { useTranslation } from '../i18n';
import { noticeWord } from '../utils/operatorNotices';
import { KIND_ICON, LineChips, Notice, hoursOf } from './NoticeCard';
import './NoticeLine.css';

// The timetables that lack the special day (decision 16a): Metro's feed and MetroBus's API (#526).
const LACKS_SPECIAL = new Set(['metrovalencia', 'metrobus']);

// The words are about the lines, never about this stop (decision 12); a notice that names this stop (`here`) says only its kind.
const wordsOf = (n, t, network, mixed) => {
  if (n.kind === 'allNight') return t('stationPanel.allNight');
  if (n.kind === 'special') return t(LACKS_SPECIAL.has(network) ? 'stationPanel.special' : 'serviceStatus.kind.special');
  return [t(mixed ? 'serviceStatus.kind.change' : noticeWord(n)), hoursOf(n)].filter(Boolean).join(' · ');
};

/** The button and the opened cards, apart, for a board that stands them in two places. `notices`: what noticesAt says counts on this
 *  board, at least one, most serious first.
 *  `words`: what to say in place of the kind. A board of two networks: `also` is the second one and its lines, and its notices carry `network`. */
export const noticeParts = ({ network, notices, boardLines, also, now, open, onToggle, words, block, label, t, language }) => {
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
  const chips = !top.here && leftOut && named.map((b) => <LineChips key={b.network} network={b.network} lines={b.lines} t={t} />);
  // What no card says itself: that the night, or the special day, is not in the timetable.
  const unsaid = block ? [...new Set(notices
    .filter((n) => n.kind === 'allNight' || (n.kind === 'special' && LACKS_SPECIAL.has(netOf(n))))
    .map((n) => wordsOf(n, t, netOf(n))))] : [];
  return {
    button: (
      <button type="button" className={`notice-line-btn pressable${block ? ' notice-block hit-area' : ''}`} aria-expanded={open} onClick={(e) => { e.stopPropagation(); onToggle(!open, e.currentTarget); }}>
        <Icon size={block ? 15 : 16} aria-hidden="true" />
        <span className="notice-line-text">{block ? short : long}</span>
        {/* nothing left to add: no span, or its space lands before the comma */}
        {block ? (long !== short || chips) && <span className="visually-hidden">{long !== short && `: ${long}`} {chips}</span> : chips}
        {more > 0 && (
          <>
            <span className="notice-line-more" aria-hidden="true">+{more}</span>
            <span className="visually-hidden"> {t(more === 1 ? 'serviceStatus.moreNotice' : 'serviceStatus.moreNotices', { n: more })}</span>
          </>
        )}
        {label && <span className="visually-hidden">, {label}</span>}
        <ChevronRight size={block ? 14 : 18} aria-hidden="true" className="notice-line-chev" />
      </button>
    ),
    cards: open && (
      <div className="notice-line-open">
        {block && chips && <div className="notice-line-lines">{chips}</div>}
        {unsaid.map((line) => <p key={line} className="notice-line-said">{line}</p>)}
        {notices.map((n) => <Notice key={`${netOf(n)}-${n.id}`} network={netOf(n)} n={n} language={language} now={now} t={t} />)}
      </div>
    ),
  };
};

/** "Metrovalencia: Disrupted, 3 notices": a network and its status, as a screen reader hears them. */
export const statusAria = (t, network, st) => {
  const args = { network: t(`serviceStatus.net.${network}`), level: t(`serviceStatus.level.${st.level}`) };
  if (!st.count) return t('serviceStatus.ariaLevel', args);
  const count = st.count === 1 ? t('serviceStatus.count1') : t('serviceStatus.countN', { n: st.count });
  return t('serviceStatus.ariaLevelCount', { ...args, count });
};

const toTop = (ref) => { if (ref.current) ref.current.scrollTop = 0; };

/** The block of a board (#523, #542): its `button` for the tabs' row and, while open, its `cards`. Open for one
 *  `place` (station or stop and tab; in a Timetable the picked time and line), so another starts closed. `body`: the scrolling body. */
export const useNoticeBlock = (place, body, props) => {
  const { t, language } = useTranslation();
  const [openAt, setOpenAt] = useState(null);
  const has = props.notices.length > 0;
  if (openAt !== null && (openAt !== place || !has)) setOpenAt(null); // left, or the notices went: it starts closed
  if (!has) return {};
  const onToggle = (open) => {
    // The cards open at the top of the list, under the row that stays: go there, or a scrolled reader sees nothing.
    if (open) toTop(body);
    setOpenAt(open ? place : null);
  };
  const { button, cards } = noticeParts({ ...props, block: true, open: openAt === place, onToggle, t, language });
  return { button, cards: cards ? <div className="notice-line">{cards}</div> : null };
};

