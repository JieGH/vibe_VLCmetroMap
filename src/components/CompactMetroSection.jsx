// CompactMetroSection Component for Variant A (Multimodal Hub Feeder)
// Compact high-density list of rail arrivals matching the visual rhythm and dimensions of ConnectingBusSection.
import React from 'react';
import { WalkMark } from './ModeMarks';
import RowLive from './RowLive';
import { ServiceEndedText } from './StationTimetable';
import { lineColor } from '../utils/lineColor';
import { busBadgeBox } from '../utils/busBadgeStyle';
import { clockAt, countdownHeat, countdownLabel, countdownUnit } from '../utils/countdownHeat';
import { useTranslation } from '../i18n';
import LineMark, { marked } from './LineMark';
import { useLineMarks } from '../services/useServiceStatus';
import { withRowLines } from '../utils/operatorNotices';
import { WALK_RADIUS_METRO_METRES, walkRadiusMinutes } from '../utils/walkRadius';
import { SPLIT_HEADER, splitHeaderBoxStyle, timeUnitStyle } from './splitStyles';

const CompactMetroSection = ({
  arrivals = [],
  stationName,
  theme = 'dark',
  _walkMetres,
  _walkMin,
  nearbyMetro = [],
  showDistance = true,
  onSelectStation,
  isPinMode = false,
  compact = false,
  now,
  stationProps,
  lineIds = [],
}) => {
  const { t } = useTranslation();
  // Split view: N′ instead of "N min", short due label, no status dots.
  const dueLabel = t(compact ? 'common.dueShort' : 'common.due');
  const unitText = (seconds) =>
    compact && countdownUnit(seconds) === 'min' ? '′' : t(`common.${countdownUnit(seconds)}`);

  const marks = useLineMarks('metrovalencia', withRowLines([], [...arrivals, ...nearbyMetro.flatMap((m) => m.arrivals || [])]), now ?? Date.now());
  const isPin = Boolean(
    isPinMode ||
    stationName === 'Map Ping' ||
    stationName === "Where you're at"
  );

  // When in Pin mode (multimodal transit hub from placed pin or GPS location):
  if (isPin) {
    if (!nearbyMetro || nearbyMetro.length === 0) {
      return (
        <div style={{ padding: '16px 12px', textAlign: 'center', color: 'var(--text-secondary)' }}>
          <p style={{ fontSize: '0.85rem', margin: 0 }}>
            {t('stationPanel.noNearbyMetro')}
          </p>
        </div>
      );
    }

    return (
      <div className="compact-metro-section" style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
        {/* Header */}
        <div data-drag-surface="true" style={splitHeaderBoxStyle(compact)}>
          <span
            style={{
              fontSize: compact ? SPLIT_HEADER.titleFontSize : '0.74rem',
              fontWeight: 800,
              letterSpacing: '0.04em',
              textTransform: 'uppercase',
              color: 'var(--text-secondary)',
              display: 'flex',
              alignItems: 'center',
              gap: compact ? SPLIT_HEADER.gap : 6,
            }}
          >
            <span
              style={{
                width: SPLIT_HEADER.metroBadge.size,
                height: SPLIT_HEADER.metroBadge.size,
                borderRadius: '50%',
                background: '#E2001A',
                color: '#ffffff',
                fontSize: SPLIT_HEADER.metroBadge.fontSize,
                fontWeight: 900,
                display: 'inline-flex',
                alignItems: 'center',
                justifyContent: 'center',
                lineHeight: 1,
                textTransform: 'none', // the label beside it is uppercase; the mark stays a lowercase m
              }}
            >
              m
            </span>
            <span>{t('common.trains')}</span>
          </span>
          {showDistance && (
            <span
              style={{
                fontSize: '0.68rem',
                fontWeight: 700,
                color: 'var(--text-secondary)',
              }}
            >
              {nearbyMetro.length} {t(nearbyMetro.length === 1 ? 'common.station' : 'common.stations')}
            </span>
          )}
        </div>

        {/* Nearby Metro Stations List */}
        {nearbyMetro.map((m, sIdx) => {
          const stName = m.feature?.properties?.name || m.name || t('common.metro');
          const stLines = m.lines || m.feature?.properties?.lines || [];
          const stArrivals = m.arrivals || [];
          const walkMin = m.walkMin || (m.distance ? Math.max(1, Math.round(m.distance / 80)) : 3);

          return (
            <div
              key={stName || sIdx}
              data-testid="metro-card"
              onClick={() => onSelectStation && onSelectStation(m.feature)}
              title={t('stationPanel.openStation', { station: stName })}
              style={{
                cursor: onSelectStation ? 'pointer' : 'default',
                background: 'var(--bg-hover, rgba(255, 255, 255, 0.04))',
                borderRadius: 10,
                padding: '8px 10px',
                border: '1px solid var(--border-color, rgba(255, 255, 255, 0.1))',
                display: 'flex',
                flexDirection: 'column',
                gap: 6,
              }}
            >
              {/* Station Card Header */}
              <div
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                }}
              >
                <div style={{ display: 'flex', alignItems: 'center', gap: 6, minWidth: 0, flex: 1 }}>
                  <span
                    style={{
                      width: 15,
                      height: 15,
                      borderRadius: '50%',
                      background: '#E2001A',
                      color: '#ffffff',
                      fontSize: '0.52rem',
                      fontWeight: 900,
                      display: 'inline-flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      lineHeight: 1,
                      flexShrink: 0,
                    }}
                  >
                    m
                  </span>
                  <span
                    style={{
                      fontSize: '0.84rem',
                      fontWeight: 700,
                      display: '-webkit-box',
                      WebkitLineClamp: 2,
                      WebkitBoxOrient: 'vertical',
                      overflow: 'hidden',
                      lineHeight: 1.25,
                      wordBreak: 'break-word',
                      whiteSpace: 'normal',
                      color: 'var(--text-primary)',
                      flex: 1,
                      minWidth: 0,
                    }}
                    title={stName}
                  >
                    {stName}
                  </span>
                  {/* Not in the split view: the name needs the width, and the rows below say the lines (#533). */}
                  {!compact && (
                    <div style={{ display: 'flex', gap: 3, flexShrink: 0 }}>
                      {stLines.map((l, lIdx) => {
                        const lineId = typeof l === 'object' && l !== null ? (l.line || l.id || '') : l;
                        return (
                          <span
                            key={lineId || lIdx}
                            style={{
                              ...busBadgeBox(18),
                              borderRadius: 4,
                              background: lineColor(lineId),
                              color: '#ffffff',
                              fontSize: '0.70rem',
                              fontWeight: 900,
                              display: 'inline-flex',
                              alignItems: 'center',
                              justifyContent: 'center',
                              lineHeight: 1,
                            }}
                          >
                            {lineId}
                          </span>
                        );
                      })}
                    </div>
                  )}
                </div>
                {showDistance && (
                  <span
                    style={{
                      fontSize: '0.74rem',
                      fontWeight: 700,
                      color: 'var(--text-secondary)',
                      whiteSpace: 'nowrap',
                      flexShrink: 0,
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: 3,
                      marginLeft: 6,
                    }}
                  >
                    <WalkMark size={12} />
                    {walkMin} min
                  </span>
                )}
              </div>

              {/* Departures for this station */}
              <div style={{ display: 'flex', flexDirection: 'column', gap: 4, marginTop: 2 }}>
                {stArrivals.length > 0 ? (
                  stArrivals.slice(0, 3).map((arr, aIdx) => {
                    const heat = countdownHeat(arr.seconds, theme);
                    const bg = lineColor(arr.line);
                    const isArriving = arr.seconds <= 30;
                    const clock = clockAt(arr.targetTimestamp ?? (now ?? Date.now()) + arr.seconds * 1000);

                    return (
                      <div
                        key={aIdx}
                        style={{
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'space-between',
                          padding: '3px 4px',
                          borderRadius: 6,
                          background: 'rgba(0, 0, 0, 0.14)',
                        }}
                      >
                        <div style={{ display: 'flex', alignItems: 'center', gap: 6, minWidth: 0, flex: 1 }}>
                          <span
                            style={{
                              ...(compact ? busBadgeBox(18) : { minWidth: 18, height: 18 }),
                              borderRadius: 4,
                              background: bg,
                              color: '#ffffff',
                              fontSize: compact ? '0.70rem' : '0.66rem',
                              fontWeight: 900,
                              display: 'inline-flex',
                              alignItems: 'center',
                              justifyContent: 'center',
                              padding: compact ? '0 2px' : '0 3px',
                              flexShrink: 0,
                              ...(compact ? { border: '1px solid rgba(255, 255, 255, 0.25)', boxSizing: 'border-box' } : {}),
                              ...marked(marks[arr.line]),
                            }}
                          >
                            {arr.line}
                            <LineMark kind={marks[arr.line]} small />
                          </span>
                          <span
                            style={{
                              fontSize: '0.80rem',
                              fontWeight: 600,
                              color: 'var(--text-primary)',
                              display: '-webkit-box',
                              WebkitLineClamp: 1,
                              WebkitBoxOrient: 'vertical',
                              overflow: 'hidden',
                              lineHeight: 1.2,
                              wordBreak: 'break-word',
                              whiteSpace: 'normal',
                              flex: 1,
                              minWidth: 0,
                            }}
                            title={arr.destination}
                          >
                            {arr.destination}
                          </span>
                        </div>

                        <div style={{ display: 'flex', alignItems: 'center', gap: 5, flexShrink: 0, marginLeft: 6 }}>
                          <RowLive row={arr} now={now} />
                          {isArriving && !compact ? (
                            <span
                              style={{
                                display: 'inline-flex',
                                alignItems: 'center',
                                gap: 4,
                                fontSize: '0.86rem',
                                fontWeight: 800,
                                fontVariantNumeric: 'tabular-nums',
                                color: heat,
                                whiteSpace: 'nowrap',
                              }}
                            >
                              <span
                                className="station-arriving-dot pulse"
                                style={{
                                  width: 5,
                                  height: 5,
                                  borderRadius: '50%',
                                  background: heat,
                                  display: 'inline-block',
                                  boxShadow: `0 0 5px ${heat}`,
                                }}
                              />
                              {countdownLabel(arr.seconds, t('common.due'))}
                            </span>
                          ) : (
                            <span
                              style={{
                                fontSize: '0.86rem',
                                fontWeight: 800,
                                fontVariantNumeric: 'tabular-nums',
                                color: heat,
                                whiteSpace: 'nowrap',
                              }}
                            >
                              {countdownLabel(arr.seconds, dueLabel, clock)}
                              {countdownUnit(arr.seconds) && (
                                <span style={timeUnitStyle({ compact, unit: countdownUnit(arr.seconds), baseFontSize: '0.68rem' })}>
                                  {unitText(arr.seconds)}
                                </span>
                              )}
                            </span>
                          )}
                        </div>
                      </div>
                    );
                  })
                ) : (
                  <div style={{ fontSize: '0.72rem', color: 'var(--text-secondary)', padding: '2px 4px' }}>
                    <ServiceEndedText
                      compact={compact}
                      stationProps={m.feature?.properties || { name: stName }}
                      lineIds={stLines.map((l) => String(typeof l === 'object' && l !== null ? (l.line || l.id) : l))}
                      now={now}
                    >
                      {stLines.length > 0 ? t('stationPanel.linesCheckBoard', { lines: stLines.map(l => typeof l === 'object' && l !== null ? (l.line || l.id) : l).join(', ') }) : t('stationPanel.regularSchedule')}
                    </ServiceEndedText>
                  </div>
                )}
              </div>
            </div>
          );
        })}
      </div>
    );
  }

  // Non-pin mode (individual Metro station selected):
  if (!arrivals || arrivals.length === 0) {
    return (
      <div style={{ padding: '20px 12px', textAlign: 'center', color: 'var(--text-secondary)' }}>
        <div style={{ fontSize: '0.84rem' }}>
          <ServiceEndedText stationProps={stationProps} lineIds={lineIds} now={now}>{t('stationPanel.noLiveTrains')}</ServiceEndedText>
        </div>
      </div>
    );
  }

  return (
    <div className="compact-metro-section" style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
      {/* Header */}
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          padding: '2px 4px 6px',
          borderBottom: '1px solid var(--border-color, rgba(255, 255, 255, 0.08))',
          marginBottom: 4,
        }}
      >
        <span
          style={{
            fontSize: '0.74rem',
            fontWeight: 800,
            letterSpacing: '0.04em',
            textTransform: 'uppercase',
            color: 'var(--text-secondary)',
            display: 'flex',
            alignItems: 'center',
            gap: 6,
          }}
        >
          <span
            style={{
              width: 15,
              height: 15,
              borderRadius: '50%',
              background: '#E2001A',
              color: '#ffffff',
              fontSize: '0.52rem',
              fontWeight: 900,
              display: 'inline-flex',
              alignItems: 'center',
              justifyContent: 'center',
              lineHeight: 1,
              textTransform: 'none',
            }}
          >
            m
          </span>
          <span>{stationName || t('common.metro')}</span>
        </span>
      </div>

      {/* Arrival Rows */}
      {arrivals.map((arrival, idx) => {
        const heat = countdownHeat(arrival.seconds, theme);
        const bg = lineColor(arrival.line);
        const isArriving = arrival.seconds <= 30;
        const clock = clockAt(arrival.targetTimestamp ?? (now ?? Date.now()) + arrival.seconds * 1000);

        return (
          <div
            key={arrival.vehicleId ? `${arrival.vehicleId}-${idx}` : idx}
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              padding: '3px 6px',
              borderRadius: 6,
              background: 'rgba(0, 0, 0, 0.14)',
              minHeight: 32,
              border: '1px solid var(--border-color, rgba(255, 255, 255, 0.05))',
              transition: 'background 0.15s ease',
            }}
          >
            {/* Left: Line Badge + Destination */}
            <div style={{ display: 'flex', alignItems: 'center', gap: compact ? 6 : 8, minWidth: 0, flex: 1 }}>
              <span
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  ...(compact ? busBadgeBox(18) : { minWidth: 22, height: 22, padding: '0 5px' }),
                  borderRadius: compact ? 4 : 11,
                  background: bg,
                  color: '#ffffff',
                  fontSize: compact ? '0.70rem' : '0.74rem',
                  fontWeight: 900,
                  flexShrink: 0,
                  ...(compact
                    ? { border: '1px solid rgba(255, 255, 255, 0.25)', boxSizing: 'border-box' }
                    : { boxShadow: '0 1px 3px rgba(0,0,0,0.3)' }),
                  ...marked(marks[arrival.line]),
                }}
              >
                {arrival.line}
                <LineMark kind={marks[arrival.line]} small={compact} />
              </span>

              <span
                style={{
                  fontSize: '0.82rem',
                  fontWeight: 600,
                  color: 'var(--text-primary)',
                  display: '-webkit-box',
                  WebkitLineClamp: 2,
                  WebkitBoxOrient: 'vertical',
                  overflow: 'hidden',
                  lineHeight: 1.2,
                  wordBreak: 'break-word',
                  whiteSpace: 'normal',
                  flex: 1,
                  minWidth: 0,
                }}
                title={arrival.destination}
              >
                {arrival.destination}
              </span>
            </div>

            {/* Right: Pulsing Live Indicator + Due Countdown */}
            <div style={{ display: 'flex', alignItems: 'center', gap: 5, flexShrink: 0, marginLeft: 8 }}>
              <RowLive row={arrival} now={now} />
              {isArriving && !compact ? (
                <span
                  style={{
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: 5,
                    fontSize: '0.90rem',
                    fontWeight: 800,
                    fontVariantNumeric: 'tabular-nums',
                    color: heat,
                    whiteSpace: 'nowrap',
                  }}
                >
                  <span
                    className="station-arriving-dot pulse"
                    style={{
                      width: 6,
                      height: 6,
                      borderRadius: '50%',
                      background: heat,
                      display: 'inline-block',
                      boxShadow: `0 0 6px ${heat}`,
                    }}
                  />
                  {countdownLabel(arrival.seconds, t('common.due'))}
                </span>
              ) : (
                <span
                  style={{
                    fontSize: '0.90rem',
                    fontWeight: 800,
                    fontVariantNumeric: 'tabular-nums',
                    color: heat,
                    whiteSpace: 'nowrap',
                  }}
                >
                  {countdownLabel(arrival.seconds, dueLabel, clock)}
                  {countdownUnit(arrival.seconds) && (
                    <span style={timeUnitStyle({ compact, unit: countdownUnit(arrival.seconds), baseFontSize: '0.70rem' })}>
                      {unitText(arrival.seconds)}
                    </span>
                  )}
                </span>
              )}
            </div>
          </div>
        );
      })}

      {/* Nearby Metro Stations within the walk radius */}
      {nearbyMetro && nearbyMetro.length > 0 && (
        <div style={{ marginTop: 8, paddingTop: 6, borderTop: '1px solid var(--border-color, rgba(255, 255, 255, 0.08))' }}>
          <div style={{ fontSize: '0.66rem', fontWeight: 700, color: 'var(--text-secondary)', marginBottom: 5, textTransform: 'uppercase', letterSpacing: '0.04em' }}>
            {t('stationPanel.alsoWithinWalk', { min: walkRadiusMinutes(WALK_RADIUS_METRO_METRES) })}
          </div>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
            {nearbyMetro.map((m) => {
              const lines = m.lines || m.feature?.properties?.lines || [];
              const stName = m.feature?.properties?.name || m.name;
              const walkMin = m.walkMin || (m.distance ? Math.max(1, Math.round(m.distance / 80)) : 3);
              return (
                <div
                  key={stName}
                  onClick={() => onSelectStation && onSelectStation(m.feature)}
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    padding: '4px 8px',
                    borderRadius: 6,
                    background: 'rgba(255, 255, 255, 0.03)',
                    cursor: onSelectStation ? 'pointer' : 'default',
                    border: '1px solid var(--border-color, rgba(255, 255, 255, 0.06))',
                    transition: 'background 0.15s ease',
                  }}
                  title={t('stationPanel.switchToStation', { station: stName, min: walkMin })}
                >
                  <div style={{ display: 'flex', alignItems: 'center', gap: 6, minWidth: 0 }}>
                    <span
                      style={{
                        width: 14,
                        height: 14,
                        borderRadius: '50%',
                        background: '#E2001A',
                        color: '#ffffff',
                        fontSize: '0.47rem',
                        fontWeight: 900,
                        display: 'inline-flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        lineHeight: 1,
                        flexShrink: 0,
                      }}
                    >
                      m
                    </span>
                    <span
                      style={{
                        fontSize: '0.80rem',
                        fontWeight: 700,
                        color: 'var(--text-primary)',
                        display: '-webkit-box',
                        WebkitLineClamp: 2,
                        WebkitBoxOrient: 'vertical',
                        overflow: 'hidden',
                        lineHeight: 1.2,
                        wordBreak: 'break-word',
                        whiteSpace: 'normal',
                        flex: 1,
                        minWidth: 0,
                      }}
                      title={stName}
                    >
                      {stName}
                    </span>
                    <div style={{ display: 'flex', gap: 2, flexShrink: 0 }}>
                      {lines.map((l) => (
                        <span
                          key={l}
                          style={{
                            ...busBadgeBox(18),
                            borderRadius: 4,
                            background: lineColor(l),
                            color: '#ffffff',
                            fontSize: '0.70rem',
                            fontWeight: 900,
                            display: 'inline-flex',
                            alignItems: 'center',
                            justifyContent: 'center',
                            lineHeight: 1,
                          }}
                        >
                          {l}
                        </span>
                      ))}
                    </div>
                  </div>
                  {showDistance && (
                    <span
                      style={{
                        fontSize: '0.70rem',
                        color: 'var(--text-secondary)',
                        fontWeight: 600,
                        flexShrink: 0,
                        display: 'inline-flex',
                        alignItems: 'center',
                        gap: 3,
                      }}
                    >
                      <WalkMark size={12} />
                      {walkMin} min
                    </span>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
};

export default CompactMetroSection;
