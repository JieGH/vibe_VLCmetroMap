// Entry and exit signs: a square box open at one side with an arrow into (entry, from below) or out of (exit, at the top) it.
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
  <Sign size={size} testId="exit-sign" color="--exit-sign" paths={['M6.5 9H5.5a2 2 0 0 0-2 2V19a2 2 0 0 0 2 2H18.5a2 2 0 0 0 2-2V11a2 2 0 0 0-2-2H17.5', 'M12 15V2M8.8 5.2L12 2L15.2 5.2']} />
);

export const EntrySign = ({ size = 14 }) => (
  <Sign size={size} testId="entry-sign" color="--entry-sign" paths={['M6.5 17.5H5.5a2 2 0 0 1-2-2V4.5a2 2 0 0 1 2-2H18.5a2 2 0 0 1 2 2V15.5a2 2 0 0 1-2 2H17.5', 'M12 22.5V9M8 13L12 9L16 13']} />
);

// Transfer: one arrow out (exit colour), one arrow in (entry colour).
export const TransferSign = ({ size = 16 }) => (
  <svg data-testid="transfer-sign" width={size} height={size} viewBox="0 0 24 24" fill="none" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" style={{ flexShrink: 0 }}>
    <path d="M3 7.5H21M16.5 3L21 7.5L16.5 12" style={{ stroke: 'var(--exit-sign)' }} />
    <path d="M21 16.5H3M7.5 12L3 16.5L7.5 21" style={{ stroke: 'var(--entry-sign)' }} />
  </svg>
);
