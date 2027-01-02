// The Operator Notices (#293) grouped by kind (#570), in the status sheet and under a Notice Line (#492).
import React, { useState } from 'react';
import { flushSync } from 'react-dom';
import { Check, Info, ChevronDown, ExternalLink, Accessibility, Moon, CalendarClock } from 'lucide-react';
import { languageCode } from '../i18n';
import { BusBadge } from './BusBadge';
import RenfeLineBadge from './RenfeLineBadge';
import { DisruptionSign, ChangeSign } from './LineMark';
import { lineColor } from '../utils/lineColor';
import { readableText } from '../utils/readableText';
import { renfeLineStyle } from '../utils/renfeMapLayers';
import { safeLink, pickText, splitText, madridDay, noticePeriod, noticeWord } from '../utils/operatorNotices';
import './ServiceStatusBar.css';

export const KIND_ICON = { disruption: DisruptionSign, change: ChangeSign, access: Accessibility, info: Info, resolved: Check, allNight: Moon, special: CalendarClock };
const LOCALE = { en: 'en-GB', es: 'es-ES', ca: 'ca-ES' };
const formats = {};
// One set of formatters per language; building an Intl.DateTimeFormat for every notice is slow.
export const formatsFor = (language) => {
  if (!formats[language]) {
    const locale = LOCALE[language] ?? LOCALE.en;
    const day = { timeZone: 'Europe/Madrid', day: 'numeric', month: 'short' };
    formats[language] = {
      date: new Intl.DateTimeFormat(locale, day),
      dateYear: new Intl.DateTimeFormat(locale, { ...day, year: 'numeric' }),
      time: new Intl.DateTimeFormat(locale, { timeZone: 'Europe/Madrid', hour: '2-digit', minute: '2-digit' }),
    };
  }
  return formats[language];
};
const MAX_CHIPS = 6;
const SHOWN_WHOLE = 140; // characters: three or four lines on a 390 px phone

export const LineChips = ({ network, lines, t }) => {
  if (!lines?.length) return null;
  const shown = lines.slice(0, MAX_CHIPS);
  return (
    <span className="ss-chips">
      {shown.map((l) => {
        if (network === 'emt' || network === 'metrobus') return <BusBadge key={l} line={l} network={network} size="sm" />;
        if (network === 'renfe') return <RenfeLineBadge key={l} line={l} size={20} style={{ color: readableText(renfeLineStyle(l).background) }} />; // the official white on C1 is 2.4:1
        return <span key={l} className="ss-line" style={{ background: lineColor(l), color: readableText(lineColor(l)) }}>{l}</span>;
      })}
      {shown.length < lines.length && (
        <span className="ss-more" role="img" aria-label={t('serviceStatus.moreLines', { n: lines.length - shown.length, lines: lines.slice(MAX_CHIPS).join(', ') })}>+{lines.length - shown.length}</span>
      )}
    </span>
  );
};

const LangTag = ({ shown, wanted, t }) => (shown !== wanted
  ? <span className="ss-langtag" title={t('serviceStatus.langTag', { lang: shown.toUpperCase() })}>{languageCode(shown)}</span> : null);

// The operators link PDFs from a notice (MetroBus mostly); the user is told before the tap.
const isPdf = (href) => /\.pdf$/i.test(new URL(href).pathname);

export const dateOf = (iso, language, now) => {
  const ms = Date.parse(iso);
  const f = formatsFor(language);
  return (madridDay(ms).slice(0, 4) === madridDay(now).slice(0, 4) ? f.date : f.dateYear).format(ms);
};

const clock = (m) => `${String(Math.floor(m / 60) % 24).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
// The hours of each of those days, in digits only, so no language needs its own words.
export const hoursOf = (n) => {
  const h = noticePeriod(n).hours;
  return h ? `${clock(h.from)}–${h.to === null ? '' : clock(h.to)}` : '';
};

const dates = (n, language, now, t) => {
  const a = n.start && dateOf(n.start, language, now);
  const b = n.end && dateOf(n.end, language, now);
  if (a && a === b) return a;
  if (n.group === 'soon') return b ? t('serviceStatus.range', { from: a, to: b }) : t('serviceStatus.from', { date: a });
  if (a && b) return t('serviceStatus.range', { from: a, to: b });
  if (a) return t('serviceStatus.since', { date: a });
  return b ? t('serviceStatus.until', { date: b }) : '';
};

// One row of a group: the group's heading says the word (#570).
export const Notice = ({ network, n, language, now, t }) => {
  const [open, setOpen] = useState(false);
  const text = pickText(n.texts, language);
  const { head, rest } = text ? splitText(text) : { head: '', rest: '' };
  const link = safeLink(text?.link ?? n.link);
  const pdf = link && isPdf(link);
  const whole = rest ? `${head.replace(/…$/, '')}${rest.startsWith('.') ? '' : ' '}${rest}` : head;
  const folds = whole.length > SHOWN_WHOLE;
  const body = text && (
    <span lang={text.lang}>{folds && !open ? head : whole} <LangTag shown={text.lang} wanted={language} t={t} /></span>
  );
  const soon = Date.parse(n.start) > now; // group 'soon' is also a started notice outside its hours
  const date = [dates({ ...n, group: soon ? 'soon' : null }, language, now, t), hoursOf(n)].filter(Boolean).join(' · ');
  const chips = !n.special && n.lines?.length > 0; // `special`: every line of the network (#526)
  return (
    <article className={`ss-notice${chips || date ? '' : ' ss-solo'}`}>
      {folds ? (
        <button type="button" className="ss-text ss-text-btn" aria-expanded={open} onClick={() => setOpen((o) => !o)}>
          {body}<ChevronDown size={16} aria-hidden="true" className="ss-chev" />
        </button>
      ) : body && <p className="ss-text">{body}</p>}
      {(chips || date || link) && (
        <div className="ss-notice-foot">
          {(chips || date) && (
            <div className="ss-meta">
              {chips && <LineChips network={network} lines={n.lines} t={t} />}
              {date && <span className={`ss-date${soon ? ' ss-soon' : ''}`}>{date}</span>}
            </div>
          )}
          {link && (
            <a className="ss-go" href={link} target="_blank" rel="noopener noreferrer" aria-label={t(pdf ? 'serviceStatus.readAtPdf' : 'serviceStatus.readAt')}>
              {pdf && 'PDF'}<ExternalLink size={17} aria-hidden="true" />
            </a>
          )}
        </div>
      )}
    </article>
  );
};

const LONG = 4; // a longer group shows three and a button for the rest
const Group = ({ word, notices, network, language, now, t, whole }) => {
  const [all, setAll] = useState(false);
  const { kind } = notices[0];
  const Icon = KIND_ICON[kind];
  const shown = all || whole || kind === 'disruption' || notices.length <= LONG ? notices : notices.slice(0, LONG - 1);
  // The button goes away, so the focus moves to the first row it showed, or it would drop to the body.
  const showAll = (e) => {
    const section = e.currentTarget.parentElement;
    flushSync(() => setAll(true));
    const row = section.querySelectorAll('.ss-notice')[LONG - 1];
    row.tabIndex = -1;
    row.focus({ preventScroll: true });
  };
  return (
    <section className={`ss-kindgroup tone-${kind}`}>
      <h4 className="ss-kind"><Icon size={16} aria-hidden="true" />{t(word)}{notices.length > 1 && (
        <>
          <span className="ss-count" aria-hidden="true">{notices.length}</span>
          <span className="visually-hidden"> {t('serviceStatus.countN', { n: notices.length })}</span>
        </>
      )}</h4>
      {shown.map((n) => <Notice key={`${n.network ?? network}-${n.id}`} network={n.network ?? network} n={n} language={language} now={now} t={t} />)}
      {shown.length < notices.length && (
        <button type="button" className="ss-row" onClick={showAll}>
          <span>{t('serviceStatus.moreNotices', { n: notices.length - shown.length })}</span><ChevronDown size={18} aria-hidden="true" className="ss-chev" />
        </button>
      )}
    </section>
  );
};

/** Notices grouped by their word; the groups stand in the order of their first notice. `whole`: never shortened (a board's own). */
export const NoticeList = ({ notices, ...props }) => {
  const groups = new Map();
  notices.forEach((n) => groups.set(noticeWord(n), [...(groups.get(noticeWord(n)) ?? []), n]));
  return [...groups].map(([word, list]) => <Group key={word} word={word} notices={list} {...props} />);
};
