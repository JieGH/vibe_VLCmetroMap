import React from 'react';
import { busBadgeBox } from '../utils/busBadgeStyle';
import { renfeLineStyle } from '../utils/renfeMapLayers';
import LineMark, { marked } from './LineMark';

const RenfeLineBadge = ({ line, size, style, mark }) => (
  <span
    className="station-line-badge"
    style={{
      display: 'inline-flex', alignItems: 'center', justifyContent: 'center', ...busBadgeBox(size), borderRadius: size > 20 ? 8 : 5,
      ...renfeLineStyle(line), fontWeight: 900, lineHeight: 1, flexShrink: 0, ...style, ...marked(mark),
    }}
  >
    {line}
    <LineMark kind={mark} small={size < 20} />
  </span>
);

export default RenfeLineBadge;
