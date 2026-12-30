// BusLineInspector Component for Variant B (Line-on-Demand Canvas)
// Bottom card displaying inspected bus route ribbon details, headway, and active live vehicle telemetry.
import React from 'react';
import BusBadge from './BusBadge';
import NoticeLine from './NoticeLine';
import { useCurrentNotices } from '../services/useServiceStatus';
import { METROBUS, isMetrobus } from '../services/journeyPlanner/legMode';
import { X, MapPin, ArrowRight } from 'lucide-react';
import { Live } from './journey/journeyParts';
import { MetrobusMark } from './ModeMarks';
import { useTranslation } from '../i18n';

export const BusLineInspector = ({
  line,
  liveBuses = [],
  onClose,
  onSelectStop
}) => {
  const { t } = useTranslation();
  // Every change and disruption in force for this line, older ones too: the user asked about this line (ADR-0033 decision 5).
  const network = isMetrobus(line?.network) ? METROBUS : 'emt';
  const ids = line ? [String(line.id)] : [];
  const notices = useCurrentNotices(network, ids, Date.now(), { anyAge: true }).filter((n) => n.kind === 'change' || n.kind === 'disruption');
  if (!line) return null;

  const relevantBuses = liveBuses.filter(
    (b) => String(b.line).toLowerCase() === String(line.id).toLowerCase()
  );

  return (
    <div
      className="bus-line-inspector glass-panel"
      style={{
        position: 'absolute',
        bottom: 'max(70px, calc(14px + env(safe-area-inset-bottom, 14px) + 56px))',
        left: 'var(--line-card-left, 12px)',
        right: 'var(--line-card-right, 12px)', // a sideways phone sets it beside the side panel (index.css)
        maxWidth: 520,
        margin: '0 auto',
        zIndex: 40,
        borderRadius: 'var(--radius)',
        padding: '12px 16px',
        display: 'flex',
        flexDirection: 'column',
        gap: 10,
        background: 'var(--bg-panel-solid, rgba(26, 32, 44, 0.95))',
        border: '1px solid var(--border-color, rgba(255, 255, 255, 0.18))',
        boxShadow: '0 12px 36px rgba(0,0,0,0.5)',
        color: 'var(--text-primary, #ffffff)',
        fontFamily: 'var(--font-ui)',
      }}
    >
      {/* Header */}
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10 }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 10, minWidth: 0, flex: 1 }}>
          <BusBadge line={line.id} color={line.color} type={line.type} network={line.network} size="lg" />
          <div style={{ minWidth: 0, flex: 1 }}>
            <h3
              style={{
                fontSize: '1.05rem',
                fontWeight: 800,
                margin: 0,
                lineHeight: 1.2,
                overflow: 'hidden',
                textOverflow: 'ellipsis',
                whiteSpace: 'nowrap',
              }}
            >
              {line.network === 'metrobus' && <MetrobusMark size={14} style={{ marginRight: 6 }} />}
              {line.name}
            </h3>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginTop: 2 }}>
              {line.headway && (
                <span style={{ fontSize: '0.74rem', color: 'var(--text-secondary, #a0aec0)' }}>
                  {t('bus.headway', { value: '' })}<strong>{line.headway}</strong>
                </span>
              )}
              {line.activeVehicles != null && (
              <span
                style={{
                  fontSize: '0.72rem',
                  fontWeight: 700,
                  color: '#4caf50',
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: 3,
                }}
              >
                <Live on />
                {t('bus.activeBuses', { count: line.activeVehicles })}
              </span>
              )}
            </div>
          </div>
        </div>

        <button
          type="button"
          onClick={onClose}
          aria-label={t('bus.dismissRibbon')}
          className="station-panel-close pressable"
        >
          <X size={18} />
        </button>
      </div>

      {notices.length > 0 && <NoticeLine key={`${network}-${line.id}`} network={network} notices={notices} boardLines={ids} now={Date.now()} />}

      {/* Live fleet telemetry pills */}
      {relevantBuses.length > 0 && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
          <div style={{ fontSize: '0.70rem', fontWeight: 800, letterSpacing: '0.08em', textTransform: 'uppercase', color: 'var(--text-secondary)' }}>
            {t('bus.liveTracking', { count: relevantBuses.length })}
          </div>
          <div
            style={{
              display: 'flex',
              gap: 8,
              overflowX: 'auto',
              paddingBottom: 2,
              scrollbarWidth: 'none',
            }}
          >
            {relevantBuses.map((bus) => (
              <div
                key={bus.vehicleId}
                style={{
                  flexShrink: 0,
                  background: 'rgba(0,0,0,0.22)',
                  border: '1px solid var(--border-color)',
                  borderRadius: 8,
                  padding: '6px 10px',
                  display: 'flex',
                  alignItems: 'center',
                  gap: 8,
                  fontSize: '0.78rem',
                }}
              >
                <div style={{ display: 'flex', flexDirection: 'column' }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
                    <span style={{ fontWeight: 800, color: line.color }}>{bus.vehicleId}</span>
                    <span style={{ fontSize: '0.68rem', color: 'var(--text-secondary)' }}>· {bus.speedKmh} km/h</span>
                  </div>
                  <div style={{ fontSize: '0.70rem', color: 'var(--text-secondary)', marginTop: 1 }}>
                    {t('bus.nextStopEta', { stop: bus.nextStop, min: Math.round(bus.secondsToNext / 60) })}
                  </div>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Stop Chain Horizon */}
      {line.stops && line.stops.length > 0 && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
          <div style={{ fontSize: '0.70rem', fontWeight: 800, letterSpacing: '0.08em', textTransform: 'uppercase', color: 'var(--text-secondary)' }}>
            {t('bus.stopsOnRoute')}
          </div>
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: 6,
              overflowX: 'auto',
              padding: '4px 0',
              scrollbarWidth: 'none',
            }}
          >
            {line.stops.map((st, i) => (
              <button
                key={st.code || i}
                type="button"
                onClick={() => onSelectStop && onSelectStop(st)}
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: 4,
                  padding: '4px 10px',
                  borderRadius: 'var(--radius-control)',
                  border: '1px solid var(--border-color)',
                  background: 'var(--bg-hover, rgba(255,255,255,0.06))',
                  color: 'inherit',
                  fontSize: '0.74rem',
                  fontWeight: 600,
                  whiteSpace: 'nowrap',
                  cursor: 'pointer',
                  flexShrink: 0,
                }}
              >
                <MapPin size={10} color={line.color} />
                <span>{st.code} · {st.name}</span>
                {i < line.stops.length - 1 && (
                  <ArrowRight size={10} style={{ opacity: 0.4, marginLeft: 2 }} />
                )}
              </button>
            ))}
          </div>
        </div>
      )}
    </div>
  );
};

export default BusLineInspector;
