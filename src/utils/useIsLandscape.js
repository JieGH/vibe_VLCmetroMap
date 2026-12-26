import { useState, useEffect } from 'react';
import { hasSidePanel, isSidewaysPhone, currentWindow } from './layout';

// Re-reads the window on resize and turning, width and height both: a sideways phone depends on the height.
const useWindowFlag = (flag) => {
  const [value, setValue] = useState(() => flag(...currentWindow()));
  useEffect(() => {
    const onResize = () => setValue(flag(...currentWindow()));
    window.addEventListener('resize', onResize);
    window.addEventListener('orientationchange', onResize);
    return () => {
      window.removeEventListener('resize', onResize);
      window.removeEventListener('orientationchange', onResize);
    };
  }, [flag]);
  return value;
};

/** True when the panel is the side panel (see hasSidePanel). */
export const useIsLandscape = () => useWindowFlag(hasSidePanel);
/** True on a phone turned sideways. */
export const useIsSidewaysPhone = () => useWindowFlag(isSidewaysPhone);
