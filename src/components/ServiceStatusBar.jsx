// The Service Status sheet (#293, ADR-0026), drawn when a board's Status button asks for it (ADR-0037).
import React, { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { Check, Construction, Info, TriangleAlert, CircleHelp, ChevronDown, ExternalLink } from 'lucide-react';
import { useTranslation } from '../i18n';
import { NoticeList, dateOf, formatsFor } from './NoticeCard';
import { MetroMark, EmtMark, RenfeMark, MetrobusMark, AirportMark } from './ModeMarks';
import { useServiceStatus, useWantEmtNotices } from '../services/useServiceStatus';
import BoardSheet from './BoardSheet';
import { useFlightBoardOff } from '../services/flightBoardOff';
import { noticeParts, statusAria } from './noticeParts';
import { closeBoardStatus, showBoardStatusTab, useBoardStatus } from '../services/boardStatus';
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
  const list = { network, language, now, t };
  return createPortal(
    <BoardSheet className="status-sheet" label={t('serviceStatus.title')} title={t('serviceStatus.title')} closeLabel={t('serviceStatus.close')} onClose={onClose}
      meta={checkedAt && t('serviceStatus.checked', { time: formatsFor(language).time.format(Date.parse(checkedAt)) })}>
      <div className="ss-panel">
        <div className="ss-tabs" role="tablist" aria-label={t('serviceStatus.networks')} onKeyDown={onTabKey}>
          {networks.map((n) => (
            <button key={n} id={`ss-tab-${n}`} type="button" role="tab" data-net={n} aria-selected={network === n} aria-controls="ss-tabpanel" tabIndex={network === n ? 0 : -1}
              className="ss-tab" aria-label={statusAria(t, n, statuses[n])} onClick={() => setNetwork(n)}>
              <span className="ss-mark"><NetMark network={n} size={22} /><LevelBadge level={statuses[n].level} size={14} /></span>
              {network === n && <span className="ss-tab-name">{t(n === 'metrovalencia' ? 'common.metro' : `serviceStatus.net.${n}`)}</span>}
            </button>
          ))}
        </div>
        <div id="ss-tabpanel" key={network} role="tabpanel" aria-labelledby={`ss-tab-${network}`}>
          {own.length > 0 && (
            <section className="ss-board" aria-label={board.name}>
              <h3 className="ss-h">{board.name}</h3>
              {noticeParts({ network, notices: own, boardLines: board.lines[network], now, open: true, block: true, t, language }).cards}
            </section>
          )}
          <h3 className="ss-h">{name}
            <span className="ss-h-level"><LevelBadge level={st.level} size={16} />{t(`serviceStatus.level.${st.level}`)}</span>
          </h3>
          {!entries[network] ? (
            <p className="ss-nodata"><LevelBadge level="nodata" size={18} />{t('serviceStatus.noData')}</p>
          ) : (
            <>
              {entries[network].partial && (listed.length > 0 || st.level === 'nodata') && <p className="ss-empty">{t('serviceStatus.partial')}</p>}
              {!st.notices.length && !own.length && st.level !== 'nodata' && <p className="ss-empty ss-nothing"><LevelBadge level="normal" size={18} />{t('serviceStatus.nothing')}</p>}
              <NoticeList notices={listed} {...list} />
              {folds.length > 0 && (
                <>
                  <button type="button" className="ss-row" aria-expanded={folded} onClick={() => setFolded((o) => !o)}>
                    <Info size={16} aria-hidden="true" />
                    <span>{folds.length === 1 ? t('serviceStatus.info1') : t('serviceStatus.infoN', { n: folds.length })}</span>
                    <ChevronDown size={18} aria-hidden="true" className="ss-chev" />
                  </button>
                  {folded && <NoticeList notices={folds} {...list} />}
                </>
              )}
            </>
          )}
          <a className="ss-row ss-official" href={officialLink(network, language)} target="_blank" rel="noopener noreferrer">
            <span>{t('serviceStatus.officialPage', { network: name })}</span><ExternalLink size={17} aria-hidden="true" />
          </a>
          <p className="ss-note">
            {entries[network]?.updatedAt && <span>{t('serviceStatus.updated', { date: dateOf(entries[network].updatedAt, language, now) })}</span>}
            <span>{t('serviceStatus.operatorTexts')}</span>
          </p>
        </div>
      </div>
    </BoardSheet>,
    document.querySelector('.app-container') ?? document.body, // inside the app, so it shares the other sheets' positioning and hide rule
  );
};

export default function ServiceStatusBar() {
  const { t, language } = useTranslation();
  const { networks: answer, now } = useServiceStatus();
  const asked = useBoardStatus();
  const flightsOff = useFlightBoardOff(); // "off" may come from the Flight Board's own routes while our status answer is an older one
  // The server leaves out `airport` when its owner switched Aena's data off: that tab is then hidden. Before the first answer all tabs show, as No data.
  const networks = flightsOff || (answer && !answer.airport) ? NETWORKS.filter((n) => n !== 'airport') : NETWORKS;
  const entries = Object.fromEntries(networks.map((n) => [n, usableEntry(answer?.[n], now)]));
  const statuses = Object.fromEntries(networks.map((n) => [n, networkStatus(entries[n]?.notices, now, entries[n]?.partial)]));
  // The answer may leave out the airport while its tab is open: the first tab then. Opened by the airport's own button, that goes too, which drops the sheet.
  const shown = asked && (networks.includes(asked.network) ? asked.network : networks[0]);
  useWantEmtNotices(shown === 'emt' ? language : null);
  return asked && (
    <Panel networks={networks} statuses={statuses} entries={entries} now={now} language={language} t={t}
      network={shown} board={asked.board} setNetwork={showBoardStatusTab} onClose={closeBoardStatus} />
  );
}
