// Entry and exit signs: a square box open at one side with an arrow into (entry, from below) or out of (exit, at the top) it.
// No dependencies, so journeyMapLayers can render them with renderToStaticMarkup.
import React from 'react';

// `size` is px at the default font size; rem, so a sign grows with the text (Font size setting).
const rem = (px) => `${px / 16}rem`;

const Sign = ({ size, testId, color, paths }) => (
  <svg
    data-testid={testId}
    viewBox="0 0 24 24"
    fill="none"
    strokeWidth="2.4"
    strokeLinecap="round"
    strokeLinejoin="round"
    aria-hidden="true"
    style={{ width: rem(size), height: rem(size), stroke: `var(${color})`, flexShrink: 0 }}
  >
    {paths.map((d) => <path key={d} d={d} />)}
  </svg>
);

export const ExitSign = ({ size = 14 }) => (
  <Sign size={size} testId="exit-sign" color="--exit-sign" paths={['M4.5 7a2.5 2.5 0 0 0-2.5 2.5V20a2.5 2.5 0 0 0 2.5 2.5H19.5a2.5 2.5 0 0 0 2.5-2.5V9.5a2.5 2.5 0 0 0-2.5-2.5', 'M12 15V1.8M8.8 5L12 1.8L15.2 5']} />
);

export const EntrySign = ({ size = 14 }) => (
  <Sign size={size} testId="entry-sign" color="--entry-sign" paths={['M4.5 17a2.5 2.5 0 0 1-2.5-2.5V4a2.5 2.5 0 0 1 2.5-2.5H19.5a2.5 2.5 0 0 1 2.5 2.5V14.5a2.5 2.5 0 0 1-2.5 2.5', 'M12 22.5V9.8M8.8 13L12 9.8L15.2 13']} />
);

// Transfer: one arrow out (exit colour), one arrow in (entry colour).
export const TransferSign = ({ size = 16 }) => (
  <svg data-testid="transfer-sign" viewBox="0 0 24 24" fill="none" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" style={{ width: rem(size), height: rem(size), flexShrink: 0 }}>
    <path d="M3 7.5H21M16.5 3L21 7.5L16.5 12" style={{ stroke: 'var(--exit-sign)' }} />
    <path d="M21 16.5H3M7.5 12L3 16.5L7.5 21" style={{ stroke: 'var(--entry-sign)' }} />
  </svg>
);
