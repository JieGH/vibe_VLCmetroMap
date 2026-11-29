// Entry and exit signs: a ring open at the bottom with an arrow into (entry) or out of (exit) it.
// No dependencies, so journeyMapLayers can render them with renderToStaticMarkup.
import React from 'react';

const Sign = ({ size, testId, color, paths }) => (
  <svg
    data-testid={testId}
    width={size}
    height={size}
    viewBox="0 0 24 24"
    fill="none"
    strokeWidth="2.4"
    strokeLinecap="round"
    strokeLinejoin="round"
    aria-hidden="true"
    style={{ stroke: `var(${color})`, flexShrink: 0 }}
  >
    {paths.map((d) => <path key={d} d={d} />)}
  </svg>
);

export const ExitSign = ({ size = 14 }) => (
  <Sign size={size} testId="exit-sign" color="--exit-sign" paths={['M5.3 8.27A8.5 8.5 0 1 0 18.7 8.27', 'M12 14.5V2.6M8 6.6L12 2.6L16 6.6']} />
);

export const EntrySign = ({ size = 14 }) => (
  <Sign size={size} testId="entry-sign" color="--entry-sign" paths={['M7 17.9A8.5 8.5 0 1 1 17 17.9', 'M12 22.5V9M8 13L12 9L16 13']} />
);

// Transfer: one arrow out (exit colour), one arrow in (entry colour).
export const TransferSign = ({ size = 16 }) => (
  <svg data-testid="transfer-sign" width={size} height={size} viewBox="0 0 24 24" fill="none" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" style={{ flexShrink: 0 }}>
    <path d="M3 7.5H21M16.5 3L21 7.5L16.5 12" style={{ stroke: 'var(--exit-sign)' }} />
    <path d="M21 16.5H3M7.5 12L3 16.5L7.5 21" style={{ stroke: 'var(--entry-sign)' }} />
  </svg>
);
