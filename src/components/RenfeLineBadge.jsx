import React from 'react';
import { busBadgeBox } from '../utils/busBadgeStyle';
import { renfeLineStyle } from '../utils/renfeMapLayers';

const RenfeLineBadge = ({ line, size, style }) => (
  <span
    className="station-line-badge"
    style={{
      display: 'inline-flex', alignItems: 'center', justifyContent: 'center', ...busBadgeBox(size), borderRadius: size > 20 ? 8 : 5,
      ...renfeLineStyle(line), fontWeight: 900, lineHeight: 1, flexShrink: 0, ...style,
    }}
  >
    {line}
  </span>
);

export default RenfeLineBadge;
