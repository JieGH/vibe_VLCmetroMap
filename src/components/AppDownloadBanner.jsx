import React from 'react';

/** The Android robot's head, in Android green: the icon of the menu's app row. */
export const AndroidIcon = ({ size = 20 }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" aria-hidden="true" focusable="false">
    <g fill="#3DDC84">
      <path d="M6 9.5h12v8.2a1.3 1.3 0 0 1-1.3 1.3h-1v2.2a1.1 1.1 0 0 1-2.2 0V19h-3V21.2a1.1 1.1 0 0 1-2.2 0V19h-1A1.3 1.3 0 0 1 6 17.7z" />
      <path d="M3.6 9.8a1.1 1.1 0 0 1 2.2 0v5.2a1.1 1.1 0 0 1-2.2 0zM18.2 9.8a1.1 1.1 0 0 1 2.2 0v5.2a1.1 1.1 0 0 1-2.2 0z" />
      <path d="M6.2 8.6a5.8 5.8 0 0 1 11.6 0zM8.2 3.2l-1.3-1.9a.45.45 0 0 1 .75-.5l1.35 2a6.6 6.6 0 0 1 5.9 0l1.35-2a.45.45 0 1 1 .75.5l-1.3 1.9" />
    </g>
    <circle cx="9.6" cy="6.2" r=".8" fill="#fff" />
    <circle cx="14.4" cy="6.2" r=".8" fill="#fff" />
  </svg>
);
