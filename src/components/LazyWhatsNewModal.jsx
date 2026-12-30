import React from 'react';
import { lazyPart } from './lazyPart';
import { FloatingLoadFailed } from './LoadFailed';

// The window and its texts load when it is opened; mount it only while it is open, so each opening tries again.
export default lazyPart(
  () => import('./WhatsNewModal'),
  (props) => <FloatingLoadFailed {...props} zIndex={100} />, // the dialogs' layer
);
