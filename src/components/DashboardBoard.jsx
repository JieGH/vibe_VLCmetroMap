// Dashboard mode: a departure board for a tablet on a shelf.
//
// No map and nothing to touch. It rotates through a few Stations on its own,
// because the thing it replaces is a board on a wall, not an app.
//
// Type is sized from the research rather than by eye. DfT Inclusive Mobility
// gives character height = viewing distance / 137.5, TCRP 45 specifies 1/4°
// for wall-mounted transit information, and tvOS body is 29 pt at ~8 ft; those
// converge on roughly 42-75 CSS px at 2 m on a tablet-class display. The
// destination row targets the middle of that band at tablet width.
// See docs/research/transit-ui-best-practice.md.
import React, { useEffect, useState } from 'react';
import arrivalStore, { NETWORK_SYNC_INTERVAL_MS } from '../services/arrivalStore';
import { getStationFocus } from '../services/stationFocus';
import { countdownHeat, countdownLabel, countdownUnit, showsClock, clockAt } from '../utils/countdownHeat';
import { lineColor } from '../utils/lineColor';
import { useTranslation } from '../i18n';
import { visibleInterval } from '../utils/visibleInterval';

const TIME_FORMAT = { timeZone: 'Europe/Madrid', hour: '2-digit', minute: '2-digit' }; // service time, not the phone's zone

const ROTATE_MS = 12000;

// Chosen for Line coverage rather than footfall: between them these three
// carry every Line on the network.
const BOARD_STATIONS = [
  { apiId: 17, name: 'Àngel Guimerà', lines: ['1', '2', '3', '5', '9'] },
  { apiId: 115, name: 'Marítim', lines: ['5', '6', '7', '8'] },
  { apiId: 34, name: 'Torrent Avinguda', lines: ['1', '2'] },
];

/**
 * Fetches every Station the board shows, after the network sweep: the sweep covers only the Major Stations
 * (Torrent Avinguda is not one), and the store's cache and in-flight dedupe skip those just fetched (#190 M5).
 * No forceRefresh, so the Rate Budget holds.
 */
export const syncBoardStations = async (store, stations, isCancelled = () => false) => {
  for (const st of stations) {
    if (isCancelled()) return;
    try { await store.getStationArrivals({ apiId: st.apiId, name: st.name }); } catch { /* one Station failing must not stop the rest */ }
  }
};

const DashboardBoard = ({ theme, onExit, onOpenAbout }) => {
  const { t, language } = useTranslation();
  // Undefined keeps the browser's own locale for English, unchanged from
  // before i18n existed; es-ES is explicit because a Spanish-language board
  // should read 24-hour clock time regardless of what locale the browser
  // itself is set to.
  const timeLocale = language === 'es' ? 'es-ES' : undefined;
  const [now, setNow] = useState(Date.now());
  const [slot, setSlot] = useState(0);
  const [progress, setProgress] = useState(0);

  useEffect(() => {
    let cancelled = false;
    const sweep = (run) => run().then(() => syncBoardStations(arrivalStore, BOARD_STATIONS, () => cancelled));
    sweep(() => arrivalStore.bootNetwork());
    const stopSync = visibleInterval(() => sweep(() => arrivalStore.syncNetwork()), NETWORK_SYNC_INTERVAL_MS);
    const stopTick = visibleInterval(() => setNow(Date.now()), 1000);
    return () => { cancelled = true; stopSync(); stopTick(); };
  }, []);

  useEffect(() => {
    const id = setInterval(() => {
      setProgress((p) => {
        if (p + 100 / (ROTATE_MS / 100) >= 100) {
          setSlot((s) => (s + 1) % BOARD_STATIONS.length);
          return 0;
        }
        return p + 100 / (ROTATE_MS / 100);
      });
    }, 100);
    return () => clearInterval(id);
  }, []);

  const station = BOARD_STATIONS[slot];
  const focus = getStationFocus(station, now);
  const rows = focus.arrivals.slice(0, 6);

  const isLight = theme === 'light';
  const bg = isLight ? '#ffffff' : '#05060a';
  const fg = isLight ? '#121212' : '#ffffff';
  const dim = isLight ? '#5f6368' : '#6b7280';
  const rule = isLight ? 'rgba(0,0,0,.10)' : '#14161c';

  return (
    <div style={{
      position: 'absolute', inset: 0, background: bg, color: fg,
      display: 'flex', flexDirection: 'column',
      padding: 'clamp(16px, 3vw, 48px)',
      paddingTop: 'calc(clamp(16px, 3vw, 48px) + env(safe-area-inset-top, 0px))',
      paddingBottom: 'calc(clamp(16px, 3vw, 48px) + env(safe-area-inset-bottom, 0px))', // a tablet's button bar
      fontFamily: 'var(--font-ui)',
    }}>
      <header style={{
        display: 'flex', alignItems: 'baseline', justifyContent: 'space-between', gap: 24,
        // Bold display type at this size needs the extra room below: at 1.02
        // line-height a descender (the "g" in "Guimerà") visually bled into
        // the first departure row, which centres in the space below and so
        // sits closer to the header the fewer rows there are.
        paddingBottom: 'clamp(8px, 1.4vh, 20px)',
      }}>
        <div style={{ minWidth: 0 }}>
          <div style={{
            fontSize: 'clamp(11px, 1.4vw, 20px)', letterSpacing: '.28em',
            textTransform: 'uppercase', color: dim, fontWeight: 700,
          }}>
            {t('dashboard.departures')}
          </div>
          <h1 style={{
            fontSize: 'clamp(32px, 7vw, 104px)', fontWeight: 800, lineHeight: 1.2,
            letterSpacing: '-.02em', margin: '.06em 0 0',
            whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis',
          }}>
            {station.name}
          </h1>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: 16, flexShrink: 0 }}>
          <div style={{
            fontSize: 'clamp(28px, 5.4vw, 82px)', fontWeight: 300, lineHeight: 1,
            fontVariantNumeric: 'tabular-nums', color: dim,
          }}>
            {new Date(now).toLocaleTimeString(timeLocale, TIME_FORMAT)}
          </div>
          {/* The only control on the board, and deliberately quiet: an
              unattended display should be hard to tap out of by accident. */}
          <button
            onClick={onExit}
            title={t('dashboard.backToMap')}
            style={{
              minWidth: 44, minHeight: 44, borderRadius: 12, cursor: 'pointer',
              background: 'transparent', border: `1px solid ${rule}`, color: dim,
              fontSize: 18, lineHeight: 1,
            }}
          >
            ×
          </button>
        </div>
      </header>

      <div style={{
        flex: 1, display: 'flex', flexDirection: 'column', justifyContent: 'flex-start',
        gap: 'clamp(6px, 1.2vh, 18px)', minHeight: 0,
        // Row type is sized by vw, so it stays glanceable regardless of
        // height, but does not shrink to fit a short, wide window on its own
        // — found by testing at 1512x809, where six rows ran past the
        // footer. Top-aligned with a hard clip: a partial last row reads as
        // "more below", the ordinary way a departure board runs out of room.
        // Centering (the alternative) clipped the FIRST row instead, which
        // reads as broken rather than as a board that goes on further.
        overflow: 'hidden',
      }}>
        {rows.length === 0 && (
          <p style={{ fontSize: 'clamp(18px, 2.6vw, 38px)', color: dim, textAlign: 'center' }}>
            {t('dashboard.noLivePredictions', { station: station.name })}
          </p>
        )}
        {rows.map((a, i) => (
          <div key={i} style={{
            display: 'grid', gridTemplateColumns: 'auto 1fr auto auto',
            alignItems: 'center', gap: 'clamp(10px, 2vw, 30px)',
            padding: 'clamp(6px, 1.2vh, 16px) 0',
            borderBottom: i === rows.length - 1 ? 'none' : `1px solid ${rule}`,
          }}>
            <span style={{
              width: 'clamp(40px, 5.4vw, 80px)', height: 'clamp(40px, 5.4vw, 80px)',
              borderRadius: 'clamp(9px, 1.3vw, 18px)',
              background: lineColor(a.line), color: '#fff',
              display: 'flex', alignItems: 'center', justifyContent: 'center',
              fontSize: 'clamp(18px, 2.8vw, 42px)', fontWeight: 900,
            }}>
              {a.line}
            </span>

            <span style={{
              // 42-75px is the band the research converges on for 2m viewing
              // distance; 3.6vw only reached the middle of it (~58px) above
              // ~1600px wide, undershooting the floor on real tablet-class
              // widths (1024-1366px landscape). 5.71vw puts 1024px exactly at
              // the band's middle and saturates at the 75px cap by ~1366px,
              // rather than missing the band on the devices it's meant for.
              fontSize: 'clamp(42px, 5.71vw, 75px)', fontWeight: 700, lineHeight: 1.1,
              whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis', minWidth: 0,
            }}>
              {a.destination}
            </span>

            {/* Clock time beside the countdown: the board convention, and what
                you plan around when you are not leaving this minute. */}
            <span style={{
              fontSize: 'clamp(15px, 2.2vw, 34px)', color: dim,
              fontVariantNumeric: 'tabular-nums', minWidth: '5ch', textAlign: 'right',
            }} data-testid="board-time-slot">
              {!showsClock(a.seconds) && new Date(a.targetTimestamp).toLocaleTimeString(timeLocale, TIME_FORMAT)}
            </span>

            <span style={{
              fontSize: 'clamp(24px, 4vw, 64px)', fontWeight: 800,
              fontVariantNumeric: 'tabular-nums', textAlign: 'right',
              minWidth: 'clamp(96px, 13vw, 210px)',
              color: countdownHeat(a.seconds, theme),
            }}>
              {countdownLabel(a.seconds, t('common.due'), clockAt(a.targetTimestamp))}
              {countdownUnit(a.seconds) && (
                <span style={{ fontSize: '.42em', fontWeight: 600, marginLeft: 4 }}>
                  {t(`common.${countdownUnit(a.seconds)}`)}
                </span>
              )}
            </span>
          </div>
        ))}
      </div>

      <footer>
        <div style={{ height: 3, background: rule, borderRadius: 2, overflow: 'hidden' }}>
          <div style={{ height: '100%', width: `${progress}%`, background: dim, opacity: .7 }} />
        </div>
        <div style={{
          display: 'flex', justifyContent: 'space-between', alignItems: 'center',
          marginTop: 10, fontSize: 'clamp(10px, 1.3vw, 17px)', color: dim,
        }}>
          <span>
            {BOARD_STATIONS.map((s, i) => (i === slot ? '●' : '○')).join(' ')}{' '}
            {t('dashboard.next', { station: BOARD_STATIONS[(slot + 1) % BOARD_STATIONS.length].name })}
          </span>
          <div style={{ display: 'flex', alignItems: 'center', gap: 16 }}>
            {onOpenAbout && (
              <button
                type="button"
                onClick={onOpenAbout}
                style={{
                  background: 'transparent',
                  border: 'none',
                  color: dim,
                  cursor: 'pointer',
                  fontSize: 'inherit',
                  textDecoration: 'underline',
                  padding: 0,
                }}
              >
                {t('dashboard.aboutLegal')}
              </button>
            )}
            <span>
              {focus.secondsUnheard === null ? t('dashboard.neverFetched')
                : focus.isFresh ? t('dashboard.live')
                  : t('dashboard.confirmedMinAgo', { min: Math.max(1, Math.round(focus.secondsUnheard / 60)) })}
            </span>
          </div>
        </div>
      </footer>
    </div>
  );
};

export default DashboardBoard;
