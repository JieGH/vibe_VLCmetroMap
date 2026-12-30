// Consistent EMT Bus Badge Component
// Renders all EMT bus line badges with consistent official red branding.
import React from 'react';
import { METROBUS_COLOR } from '../utils/metrobusColor';
import { busBadgeBox } from '../utils/busBadgeStyle';
import LineMark from './LineMark';
import { EMT, METROBUS } from '../services/journeyPlanner/legMode';

/**
 * @param {{
 *   line: string,
 *   type?: 'circular' | 'radial' | 'night' | 'trunk',
 *   color?: string,
 *   network: 'emt' | 'metrobus',
 *   size?: 'sm' | 'md' | 'lg',
 *   showIcon?: boolean,
 *   className?: string,
 *   style?: React.CSSProperties
 * }} props
 */
export const BusBadge = ({
  line,
  type,
  color,
  network,
  size = 'md',
  showIcon = false,
  className = '',
  style = {},
  mark
}) => {
  const lineStr = String(line || '').trim();
  // A silent default once drew MetroBus lines in EMT red (#504). Published builds still draw: a wrong colour beats a broken board.
  if (import.meta.env.DEV && network !== EMT && network !== METROBUS) {
    throw new Error(`BusBadge: line ${lineStr} has no known network (got ${network})`);
  }
  const isCircular = type === 'circular' || lineStr.startsWith('C');

  // Font and padding dimensions based on size
  const dims = {
    sm: { ...busBadgeBox(18), fontSize: '0.70rem', iconSize: 10 },
    md: { ...busBadgeBox(24), fontSize: '0.80rem', iconSize: 12 },
    lg: { ...busBadgeBox(30), fontSize: '0.92rem', iconSize: 14 },
  }[size] || { ...busBadgeBox(24), fontSize: '0.80rem', iconSize: 12 };

  // Unified EMT red branding matching the stop marker badge on the map
  const isMetrobus = network === METROBUS;
  const badgeColor = isMetrobus ? METROBUS_COLOR : '#D62828';

  return (
    <span
      className={`bus-badge ${isCircular ? 'bus-badge-circular' : 'bus-badge-radial'} ${className}`}
      style={{
        display: 'inline-flex',
        alignItems: 'center',
        justifyContent: 'center',
        position: 'relative',
        gap: 3,
        height: dims.height,
        minWidth: dims.minWidth,
        flexShrink: 0, // a 4-character MetroBus name must not be squeezed to the minimum width
        padding: dims.padding,
        borderRadius: 4,
        background: badgeColor,
        color: isMetrobus ? '#1a1a1a' : '#ffffff',
        fontWeight: 900,
        fontSize: dims.fontSize,
        lineHeight: 1,
        fontFamily: 'var(--font-ui)',
        letterSpacing: '0.02em',
        border: '1px solid rgba(255, 255, 255, 0.25)',
        boxShadow: '0 1.5px 3px rgba(0, 0, 0, 0.35)',
        boxSizing: 'border-box',
        ...style
      }}
    >
      {showIcon && (
        <span
          style={{
            fontSize: '0.54rem',
            fontWeight: 900,
            background: '#ffffff',
            color: isMetrobus ? '#1a1a1a' : '#D62828',
            padding: '1px 3px',
            borderRadius: 2,
            letterSpacing: '0.04em',
            lineHeight: 1,
            display: 'inline-block',
          }}
        >
          {isMetrobus ? 'MB' : 'EMT'}
        </span>
      )}
      <span>{lineStr}</span>
      <LineMark kind={mark} small={size === 'sm'} />
    </span>
  );
};

export default BusBadge;
