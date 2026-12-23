// The top bar's search button and status strip, and the panel a mark opens (#293, ADR-0026, variant A of the prototype).
import React, { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Search, Check, Construction, Info, TriangleAlert, CircleHelp, ChevronDown, ExternalLink, X, Accessibility } from 'lucide-react';
import { useTranslation, languageCode } from '../i18n';
import { MetroMark, EmtMark, RenfeMark, MetrobusMark } from './ModeMarks';
import { BusBadge } from './BusBadge';
import RenfeLineBadge from './RenfeLineBadge';
import { lineColor } from '../utils/lineColor';
import { readableText } from '../utils/readableText';
import { renfeLineStyle } from '../utils/renfeMapLayers';
import { useServiceStatus } from '../services/useServiceStatus';
import { NETWORKS, networkStatus, usableEntry, safeLink, officialLink, pickText, splitText, madridDay } from '../utils/operatorNotices';
import './ServiceStatusBar.css';

const LEVEL_ICON = { normal: Check, new: Construction, active: Info, disrupted: TriangleAlert, nodata: CircleHelp };
const KIND_ICON = { disruption: TriangleAlert, change: Construction, access: Accessibility, info: Info, resolved: Check };
const LOCALE = { en: 'en-GB', es: 'es-ES', ca: 'ca-ES' };
const formats = {};
// One set of formatters per language; building an Intl.DateTimeFormat for every notice is slow.
const formatsFor = (language) => {
  if (!formats[language]) {
    const locale = LOCALE[language] ?? LOCALE.en;
    const day = { timeZone: 'Europe/Madrid', day: 'numeric', month: 'short' };
    formats[language] = {
      date: new Intl.DateTimeFormat(locale, day),
      dateYear: new Intl.DateTimeFormat(locale, { ...day, year: 'numeric' }),
      time: new Intl.DateTimeFormat(locale, { hour: '2-digit', minute: '2-digit' }),
    };
  }
  return formats[language];
};
const MAX_CHIPS = 6;

const NetMark = ({ network, size }) => {
  if (network === 'metrovalencia') return <MetroMark size={size} />;
  if (network === 'emt') return <EmtMark size={Math.round(size * 0.6)} />;
  if (network === 'metrobus') return <MetrobusMark size={Math.round(size * 0.6)} />;
  return <RenfeMark size={size} />;
};

/** Each level has its own glyph in its own colour, so colour is never the only signal. */
const LevelBadge = ({ level, size }) => {
  const Icon = LEVEL_ICON[level];
  return (
    <span className={`ss-level ss-level-${level}`} style={{ width: size, height: size }} aria-hidden="true">
      <Icon size={Math.round(size * 0.68)} strokeWidth={3} />
    </span>
  );
};

const LineChips = ({ network, lines, t }) => {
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

const dateOf = (iso, language, now) => {
  const ms = Date.parse(iso);
  const f = formatsFor(language);
  return (madridDay(ms).slice(0, 4) === madridDay(now).slice(0, 4) ? f.date : f.dateYear).format(ms);
};

const dates = (n, language, now, t) => {
  const a = n.start && dateOf(n.start, language, now);
  const b = n.end && dateOf(n.end, language, now);
  if (n.group === 'soon') return b ? t('serviceStatus.range', { from: a, to: b }) : t('serviceStatus.from', { date: a });
  if (a && b) return t('serviceStatus.range', { from: a, to: b });
  if (a) return t('serviceStatus.since', { date: a });
  return b ? t('serviceStatus.until', { date: b }) : '';
};

const Notice = ({ network, n, language, now, t }) => {
  const [open, setOpen] = useState(false);
  const KindIcon = KIND_ICON[n.kind];
  const text = pickText(n.texts, language);
  const { head, rest } = text ? splitText(text) : { head: '', rest: '' };
  const link = safeLink(text?.link ?? n.link);
  const body = text && (
    <span lang={text.lang}>{open && rest ? `${head.replace(/…$/, '')}${rest.startsWith('.') ? '' : ' '}${rest}` : head} <LangTag shown={text.lang} wanted={language} t={t} /></span>
  );
  return (
    <article className={`ss-notice ss-group-${n.group}`}>
      <div className="ss-notice-head">
        <span className="ss-kind"><KindIcon size={15} aria-hidden="true" />{t(`serviceStatus.kind.${n.kind}`)}</span>
        <span className="ss-date">{dates(n, language, now, t)}</span>
      </div>
      <LineChips network={network} lines={n.lines} t={t} />
      {rest ? (
        <button type="button" className="ss-text ss-text-btn" aria-expanded={open} onClick={() => setOpen((o) => !o)}>
          {body}<ChevronDown size={18} aria-hidden="true" className="ss-chev" />
        </button>
      ) : body && <p className="ss-text">{body}</p>}
      {link && <a className="ss-link" href={link} target="_blank" rel="noopener noreferrer">{t(isPdf(link) ? 'serviceStatus.readAtPdf' : 'serviceStatus.readAt')}<ExternalLink size={14} aria-hidden="true" /></a>}
    </article>
  );
};

const countText = (t, n) => (n === 1 ? t('serviceStatus.count1') : t('serviceStatus.countN', { n }));
const ariaFor = (t, network, st) => {
  const args = { network: t(`serviceStatus.net.${network}`), level: t(`serviceStatus.level.${st.level}`) };
  return st.count ? t('serviceStatus.ariaLevelCount', { ...args, count: countText(t, st.count) }) : t('serviceStatus.ariaLevel', args);
};

const Panel = ({ network, setNetwork, statuses, entries, now, language, t, onClose, inBar }) => {
  const closeBtn = useRef(null);
  const panelRef = useRef(null);
  const [folded, setFolded] = useState(false);
  const [pos, setPos] = useState({ top: 90, left: 12 });
  useEffect(() => { closeBtn.current?.focus(); }, []);
  useEffect(() => {
    const onKey = (e) => {
      if (e.key === 'Escape') onClose();
      if (e.key !== 'Tab') return;
      // The panel says aria-modal, so Tab goes round inside it instead of into the page behind.
      const items = [...panelRef.current.querySelectorAll('button:not([disabled]):not([tabindex="-1"]), a[href]')];
      const [first, last] = [items[0], items.at(-1)];
      if (!panelRef.current.contains(document.activeElement)) { e.preventDefault(); first.focus(); }
      else if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
      else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);
  useLayoutEffect(() => {
    const bar = inBar.current?.parentElement; // inBar is the strip inside the top bar; the bar is what is measured, and on desktop it slides for 300 ms when the menu opens or closes
    const measure = () => {
      const r = bar?.getBoundingClientRect();
      if (r) setPos({ top: Math.round(r.bottom + 8), left: Math.round(r.left) });
    };
    measure();
    window.addEventListener('resize', measure);
    window.addEventListener('orientationchange', measure);
    bar?.addEventListener('transitionend', measure);
    return () => {
      window.removeEventListener('resize', measure);
      window.removeEventListener('orientationchange', measure);
      bar?.removeEventListener('transitionend', measure);
    };
  }, [inBar]);
  const onTabKey = (e) => {
    const step = { ArrowRight: 1, ArrowLeft: -1 }[e.key];
    if (!step && e.key !== 'Home' && e.key !== 'End') return;
    e.preventDefault();
    const i = e.key === 'Home' ? 0 : e.key === 'End' ? NETWORKS.length - 1 : (NETWORKS.indexOf(network) + step + NETWORKS.length) % NETWORKS.length;
    setNetwork(NETWORKS[i]);
    document.getElementById(`ss-tab-${NETWORKS[i]}`)?.focus();
  };
  const st = statuses[network];
  const checkedAt = entries[network]?.checkedAt;
  const name = t(`serviceStatus.net.${network}`);
  return createPortal(
    <>
      <div className="ss-backdrop" onPointerDown={onClose} />
      <div ref={panelRef} className="ss-panel glass-panel" role="dialog" aria-modal="true" aria-label={t('serviceStatus.title')} style={{ '--ss-top': `${pos.top}px`, '--ss-left': `${pos.left}px` }}>
        <div className="ss-panel-head">
          <strong>{t('serviceStatus.title')}</strong>
          <button ref={closeBtn} type="button" className="ss-icon-btn" onClick={onClose} aria-label={t('serviceStatus.close')}><X size={20} aria-hidden="true" /></button>
        </div>
        <div className="ss-panel-body">
          <div className="ss-tabs" role="tablist" aria-label={t('serviceStatus.networks')} onKeyDown={onTabKey}>
            {NETWORKS.map((n) => (
              <button key={n} id={`ss-tab-${n}`} type="button" role="tab" aria-selected={network === n} aria-controls="ss-tabpanel" tabIndex={network === n ? 0 : -1}
                className="ss-tab" aria-label={ariaFor(t, n, statuses[n])} onClick={() => setNetwork(n)}>
                <NetMark network={n} size={20} /><LevelBadge level={statuses[n].level} size={14} />
              </button>
            ))}
          </div>
          <div id="ss-tabpanel" role="tabpanel" aria-labelledby={`ss-tab-${network}`}>
            <h2 className="ss-h"><NetMark network={network} size={22} />{name}
              <span className="ss-h-level"><LevelBadge level={st.level} size={16} />{t(`serviceStatus.level.${st.level}`)}</span>
            </h2>
            <a className="ss-link" href={officialLink(network, language)} target="_blank" rel="noopener noreferrer">{t('serviceStatus.officialPage', { network: name })}<ExternalLink size={14} aria-hidden="true" /></a>
            {st.level === 'nodata' ? (
              <p className="ss-nodata"><LevelBadge level="nodata" size={18} />{t('serviceStatus.noData')}</p>
            ) : (
              <div className="ss-list">
                {entries[network]?.partial && st.notices.length > 0 && <p className="ss-empty">{t('serviceStatus.partial')}</p>}
                {!st.notices.length && <p className="ss-empty"><LevelBadge level="normal" size={18} />{t('serviceStatus.nothing')}</p>}
                {st.notices.map((n) => <Notice key={n.id} network={network} n={n} language={language} now={now} t={t} />)}
                {st.folded.length > 0 && (
                  <>
                    <button type="button" className="ss-fold-btn" aria-expanded={folded} onClick={() => setFolded((o) => !o)}>
                      <Info size={16} aria-hidden="true" />
                      <span>{st.folded.length === 1 ? t('serviceStatus.info1') : t('serviceStatus.infoN', { n: st.folded.length })}</span>
                      <ChevronDown size={18} aria-hidden="true" className="ss-chev" />
                    </button>
                    {folded && st.folded.map((n) => <Notice key={n.id} network={network} n={{ ...n, group: 'older' }} language={language} now={now} t={t} />)}
                  </>
                )}
              </div>
            )}
          </div>
        </div>
        <div className="ss-panel-foot">
          {entries[network]?.updatedAt && <span>{t('serviceStatus.updated', { date: dateOf(entries[network].updatedAt, language, now) })}</span>}
          {checkedAt && <span>{t('serviceStatus.checked', { time: formatsFor(language).time.format(Date.parse(checkedAt)) })}</span>}
          <span>{t('serviceStatus.operatorTexts')}</span>
        </div>
      </div>
    </>,
    document.body,
  );
};

// `open` is the network whose panel is open, kept by the app so that Android Back can close it.
export default function ServiceStatusBar({ isSearchOpen, onToggleSearch, open, setOpen }) {
  const { t, language } = useTranslation();
  const { networks: answer, now } = useServiceStatus();
  const opener = useRef(null);
  const stripRef = useRef(null);
  const entries = Object.fromEntries(NETWORKS.map((n) => [n, usableEntry(answer?.[n], now)]));
  const statuses = Object.fromEntries(NETWORKS.map((n) => [n, networkStatus(entries[n]?.notices, now, entries[n]?.partial)]));
  const close = useCallback(() => {
    setOpen(null);
    opener.current?.focus();
  }, []);
  return (
    <>
      <button
        type="button"
        onClick={() => { setOpen(null); onToggleSearch(); }}
        className={`pressable search-field glass-panel ss-search ${isSearchOpen ? 'active' : ''}`}
        title={t('searchBar.ariaLabel')}
        aria-label={t('searchBar.placeholder')} // the name the old button had: its visible text
        aria-expanded={isSearchOpen}
      >
        <Search size={22} aria-hidden="true" />
      </button>
      <div ref={stripRef} className="ss-strip glass-panel" role="group" aria-label={t('serviceStatus.title')}>
        {NETWORKS.map((n) => (
          <button key={n} type="button" className="ss-strip-btn" aria-label={ariaFor(t, n, statuses[n])} aria-expanded={open === n}
            onClick={(e) => { opener.current = e.currentTarget; setOpen(open === n ? null : n); }}>
            <span className="ss-mark">
              <NetMark network={n} size={22} />
              <span className="ss-corner"><LevelBadge level={statuses[n].level} size={14} /></span>
            </span>
          </button>
        ))}
      </div>
      {open && <Panel network={open} setNetwork={setOpen} statuses={statuses} entries={entries} now={now} language={language} t={t} onClose={close} inBar={stripRef} />}
    </>
  );
}
