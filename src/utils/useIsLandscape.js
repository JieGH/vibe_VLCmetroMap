import { useState, useEffect } from 'react';
import { layoutKind, currentWindow } from './layout';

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

/** Both facts from one listener: `landscape` (the panel is the side panel, see hasSidePanel) and `sideways` (a phone turned sideways). */
export const useWindowLayout = () => {
  const kind = useWindowFlag(layoutKind);
  return { landscape: kind !== 'sheet', sideways: kind === 'sideways' };
};
