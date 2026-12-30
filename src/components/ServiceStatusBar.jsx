// The service status button in the top bar's quick buttons (it shows the worst of the five networks), and the sheet it opens (#293, ADR-0026).
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Check, Construction, Info, TriangleAlert, CircleHelp, ChevronDown, ExternalLink } from 'lucide-react';
import { useTranslation } from '../i18n';
import { Notice, dateOf, formatsFor } from './NoticeCard';
import { MetroMark, EmtMark, RenfeMark, MetrobusMark, AirportMark } from './ModeMarks';
import { useServiceStatus } from '../services/useServiceStatus';
import BoardSheet from './BoardSheet';
import { reportUsage } from '../utils/telemetry';
import { NETWORKS, networkStatus, usableEntry, officialLink } from '../utils/operatorNotices';
import './ServiceStatusBar.css';

const LEVEL_ICON = { normal: Check, new: Construction, active: Info, disrupted: TriangleAlert, nodata: CircleHelp };
const NetMark = ({ network, size }) => {
  if (network === 'metrovalencia') return <MetroMark size={size} />;
  if (network === 'emt') return <EmtMark size={Math.round(size * 0.6)} />;
  if (network === 'metrobus') return <MetrobusMark size={Math.round(size * 0.6)} />;
  if (network === 'airport') return <AirportMark size={size} />;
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

const countText = (t, n) => (n === 1 ? t('serviceStatus.count1') : t('serviceStatus.countN', { n }));
const ariaFor = (t, network, st) => {
  const args = { network: t(`serviceStatus.net.${network}`), level: t(`serviceStatus.level.${st.level}`) };
  return st.count ? t('serviceStatus.ariaLevelCount', { ...args, count: countText(t, st.count) }) : t('serviceStatus.ariaLevel', args);
};

const Panel = ({ network, networks, setNetwork, statuses, entries, now, language, t, onClose }) => {
  const [folded, setFolded] = useState(false);
  useEffect(() => { document.getElementById(`ss-tab-${network}`)?.focus({ preventScroll: true }); }, []); // eslint-disable-line react-hooks/exhaustive-deps -- once, on open: keyboard and screen reader users land in the sheet
  const onTabKey = (e) => {
    const step = { ArrowRight: 1, ArrowLeft: -1 }[e.key];
    if (!step && e.key !== 'Home' && e.key !== 'End') return;
    e.preventDefault();
    const i = e.key === 'Home' ? 0 : e.key === 'End' ? networks.length - 1 : (networks.indexOf(network) + step + networks.length) % networks.length;
    setNetwork(networks[i]);
    document.getElementById(`ss-tab-${networks[i]}`)?.focus();
  };
  const st = statuses[network];
  const checkedAt = entries[network]?.checkedAt;
  const name = t(`serviceStatus.net.${network}`);
  return createPortal(
    <BoardSheet className="status-sheet" label={t('serviceStatus.title')} title={t('serviceStatus.title')} closeLabel={t('serviceStatus.close')} onClose={onClose}>
      <div className="ss-panel">
        <div className="ss-panel-body">
          <div className="ss-tabs" role="tablist" aria-label={t('serviceStatus.networks')} onKeyDown={onTabKey}>
            {networks.map((n) => (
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
    </BoardSheet>,
    document.querySelector('.app-container') ?? document.body, // inside the app, so it shares the other sheets' positioning and hide rule
  );
};

const WORST_FIRST = ['disrupted', 'new', 'active', 'nodata', 'normal']; // No data must never look like normal

// `open` is the network whose sheet is open, kept by the app so that Android Back can close it.
export default function ServiceStatusBar({ open, setOpen }) {
  const { t, language } = useTranslation();
  const { networks: answer, now } = useServiceStatus();
  const opener = useRef(null);
  // The server leaves out `airport` when its owner switched Aena's data off: that tab is then hidden. Before the first answer all tabs show, as No data.
  const networks = answer && !answer.airport ? NETWORKS.filter((n) => n !== 'airport') : NETWORKS;
  const entries = Object.fromEntries(networks.map((n) => [n, usableEntry(answer?.[n], now)]));
  const statuses = Object.fromEntries(networks.map((n) => [n, networkStatus(entries[n]?.notices, now, entries[n]?.partial)]));
  const close = useCallback(() => {
    setOpen(null);
    opener.current?.focus();
  }, [setOpen]);
  const worst = networks.reduce((w, n) => (WORST_FIRST.indexOf(statuses[n].level) < WORST_FIRST.indexOf(statuses[w].level) ? n : w));
  return (
    <>
      <button type="button" className="quick-btn pressable" title={t('serviceStatus.title')} aria-expanded={Boolean(open)}
        aria-label={`${t('serviceStatus.title')}: ${networks.map((n) => ariaFor(t, n, statuses[n])).join('; ')}`}
        onClick={(e) => { opener.current = e.currentTarget; if (!open) reportUsage('feature_open', { feature: 'network_status' }); setOpen(open ? null : worst); }}>
        <LevelBadge level={statuses[worst].level} size={20} /><span>{t('quickAccess.status')}</span>
      </button>
      {open && <Panel network={networks.includes(open) ? open : networks[0]} networks={networks} setNetwork={setOpen} statuses={statuses} entries={entries} now={now} language={language} t={t} onClose={close} />}
    </>
  );
}
