// The service status button in the top bar's quick buttons (it shows the worst of the five networks), and the sheet it opens (#293, ADR-0026).
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Check, Construction, Info, TriangleAlert, CircleHelp, ChevronDown, ExternalLink } from 'lucide-react';
import { useTranslation } from '../i18n';
import { Notice, dateOf, formatsFor } from './NoticeCard';
import { MetroMark, EmtMark, RenfeMark, MetrobusMark, AirportMark } from './ModeMarks';
import { useServiceStatus } from '../services/useServiceStatus';
import BoardSheet from './BoardSheet';
import { noticeParts, statusAria } from './noticeParts';
import { closeBoardStatus, showBoardStatusTab, useBoardStatus } from '../services/boardStatus';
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

// `board`: the station or stop that asked for the sheet (ADR-0037). Its own notices stand first, under the tab of their network.
const Panel = ({ network, networks, setNetwork, statuses, entries, now, language, t, onClose, board }) => {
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
  const own = board?.notices.filter((n) => (n.network ?? board.network) === network) ?? [];
  const ownIds = new Set(own.map((n) => n.id));
  const others = (list) => list.filter((n) => !ownIds.has(n.id));
  const listed = others(st.notices);
  const folds = others(st.folded);
  return createPortal(
    <BoardSheet className="status-sheet" label={t('serviceStatus.title')} title={t('serviceStatus.title')} closeLabel={t('serviceStatus.close')} onClose={onClose}>
      <div className="ss-panel">
        <div className="ss-panel-body">
          <div className="ss-tabs" role="tablist" aria-label={t('serviceStatus.networks')} onKeyDown={onTabKey}>
            {networks.map((n) => (
              <button key={n} id={`ss-tab-${n}`} type="button" role="tab" aria-selected={network === n} aria-controls="ss-tabpanel" tabIndex={network === n ? 0 : -1}
                className="ss-tab" aria-label={statusAria(t, n, statuses[n])} onClick={() => setNetwork(n)}>
                <NetMark network={n} size={20} /><LevelBadge level={statuses[n].level} size={14} />
              </button>
            ))}
          </div>
          <div id="ss-tabpanel" role="tabpanel" aria-labelledby={`ss-tab-${network}`}>
            {own.length > 0 && (
              <section className="ss-board" aria-label={board.name}>
                <h3 className="ss-board-name">{board.name}</h3>
                {noticeParts({ network, notices: own, boardLines: board.lines[network], now, open: true, block: true, t, language }).cards}
              </section>
            )}
            <h2 className="ss-h"><NetMark network={network} size={22} />{name}
              <span className="ss-h-level"><LevelBadge level={st.level} size={16} />{t(`serviceStatus.level.${st.level}`)}</span>
            </h2>
            <a className="ss-link" href={officialLink(network, language)} target="_blank" rel="noopener noreferrer">{t('serviceStatus.officialPage', { network: name })}<ExternalLink size={14} aria-hidden="true" /></a>
            {st.level === 'nodata' ? (
              <p className="ss-nodata"><LevelBadge level="nodata" size={18} />{t('serviceStatus.noData')}</p>
            ) : (
              <div className="ss-list">
                {entries[network]?.partial && listed.length > 0 && <p className="ss-empty">{t('serviceStatus.partial')}</p>}
                {!st.notices.length && !own.length && <p className="ss-empty"><LevelBadge level="normal" size={18} />{t('serviceStatus.nothing')}</p>}
                {listed.map((n) => <Notice key={n.id} network={network} n={n} language={language} now={now} t={t} />)}
                {folds.length > 0 && (
                  <>
                    <button type="button" className="ss-fold-btn" aria-expanded={folded} onClick={() => setFolded((o) => !o)}>
                      <Info size={16} aria-hidden="true" />
                      <span>{folds.length === 1 ? t('serviceStatus.info1') : t('serviceStatus.infoN', { n: folds.length })}</span>
                      <ChevronDown size={18} aria-hidden="true" className="ss-chev" />
                    </button>
                    {folded && folds.map((n) => <Notice key={n.id} network={network} n={{ ...n, group: 'older' }} language={language} now={now} t={t} />)}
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
  const asked = useBoardStatus();
  // The server leaves out `airport` when its owner switched Aena's data off: that tab is then hidden. Before the first answer all tabs show, as No data.
  const networks = answer && !answer.airport ? NETWORKS.filter((n) => n !== 'airport') : NETWORKS;
  const entries = Object.fromEntries(networks.map((n) => [n, usableEntry(answer?.[n], now)]));
  const statuses = Object.fromEntries(networks.map((n) => [n, networkStatus(entries[n]?.notices, now, entries[n]?.partial)]));
  const close = useCallback(() => {
    setOpen(null);
    opener.current?.focus();
  }, [setOpen]);
  const worst = networks.reduce((w, n) => (WORST_FIRST.indexOf(statuses[n].level) < WORST_FIRST.indexOf(statuses[w].level) ? n : w));
  const shared = { networks, statuses, entries, now, language, t };
  return (
    <>
      <button type="button" className="quick-btn pressable" title={t('serviceStatus.title')} aria-expanded={Boolean(open)}
        aria-label={`${t('serviceStatus.title')}: ${networks.map((n) => statusAria(t, n, statuses[n])).join('; ')}`}
        onClick={(e) => { opener.current = e.currentTarget; if (!open) reportUsage('feature_open', { feature: 'network_status' }); setOpen(open ? null : worst); }}>
        <LevelBadge level={statuses[worst].level} size={20} /><span>{t('quickAccess.status')}</span>
      </button>
      {/* The answer may leave out the airport while its tab is open: the first tab then. Opened by the airport's own button, that goes too, which drops the sheet. */}
      {open
        ? <Panel {...shared} network={networks.includes(open) ? open : networks[0]} setNetwork={setOpen} onClose={close} />
        : asked && <Panel {...shared} network={networks.includes(asked.network) ? asked.network : networks[0]} board={asked.board} setNetwork={showBoardStatusTab} onClose={closeBoardStatus} />}
    </>
  );
}
