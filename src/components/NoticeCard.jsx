// The card of one Operator Notice (#293), in the status sheet and under a board's Notice Line (#492).
import React, { useState } from 'react';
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

export const Notice = ({ network, n, language, now, t }) => {
  const [open, setOpen] = useState(false);
  const KindIcon = KIND_ICON[n.kind];
  const text = pickText(n.texts, language);
  const { head, rest } = text ? splitText(text) : { head: '', rest: '' };
  const link = safeLink(text?.link ?? n.link);
  const whole = rest ? `${head.replace(/…$/, '')}${rest.startsWith('.') ? '' : ' '}${rest}` : head;
  const folds = whole.length > SHOWN_WHOLE;
  const body = text && (
    <span lang={text.lang}>{folds && !open ? head : whole} <LangTag shown={text.lang} wanted={language} t={t} /></span>
  );
  return (
    <article className={`ss-notice ss-group-${n.group}`}>
      <div className="ss-notice-head">
        <span className="ss-kind"><KindIcon size={15} aria-hidden="true" />{t(noticeWord(n))}</span>
        <span className="ss-date">{[dates(n, language, now, t), hoursOf(n)].filter(Boolean).join(' · ')}</span>
      </div>
      {!n.special && <LineChips network={network} lines={n.lines} t={t} />}{/* `special`: every line of the network (#526) */}
      {folds ? (
        <button type="button" className="ss-text ss-text-btn" aria-expanded={open} onClick={() => setOpen((o) => !o)}>
          {body}<ChevronDown size={18} aria-hidden="true" className="ss-chev" />
        </button>
      ) : body && <p className="ss-text">{body}</p>}
      {link && <a className="ss-link" href={link} target="_blank" rel="noopener noreferrer">{t(isPdf(link) ? 'serviceStatus.readAtPdf' : 'serviceStatus.readAt')}<ExternalLink size={14} aria-hidden="true" /></a>}
    </article>
  );
};

