// Our two mode marks, one source for the sheet headers and the journey text (#176).
// Extra props (className, data-testid, aria-label, title, onClick) pass to the root element.
import React from 'react';

/** Red circle with the italic "m". `size` is the diameter in px; `fontSize` overrides the derived letter size. */
export const MetroMark = ({ size = 14, fontSize, style, ...rest }) => (
  <span
    {...rest}
    style={{
      display: 'inline-flex', alignItems: 'center', justifyContent: 'center',
      width: size, height: size, minWidth: size, borderRadius: '50%',
      background: '#E2001A', color: '#FFFFFF', boxShadow: 'none', flexShrink: 0, verticalAlign: 'middle', ...style,
    }}
  >
    <span style={{ fontSize: fontSize ?? size * 0.62, fontWeight: 900, fontStyle: 'italic', fontFamily: 'var(--font-ui)', lineHeight: 1, transform: 'translate(-0.5px, -0.5px)', userSelect: 'none' }}>m</span>
  </span>
);

/** Red "EMT" tag, twice as wide as `size` (its height in px). */
export const EmtMark = ({ size = 14, fontSize, style, ...rest }) => (
  <span
    {...rest}
    style={{
      display: 'inline-flex', alignItems: 'center', justifyContent: 'center',
      width: size * 2, height: size, minWidth: size * 2, borderRadius: size > 16 ? 4 : 3,
      background: '#D62828', color: '#FFFFFF', boxShadow: 'none', flexShrink: 0, verticalAlign: 'middle', ...style,
    }}
  >
    <span style={{ fontSize: fontSize ?? size * 0.5, fontWeight: 800, letterSpacing: '0.04em', lineHeight: 1, fontFamily: 'var(--font-ui)', userSelect: 'none' }}>EMT</span>
  </span>
);
