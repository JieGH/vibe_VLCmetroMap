import React, { lazy, Suspense, useState } from 'react';
import { isChunkLoadError, reloadOnceForNewBuild } from '../utils/chunkReload';

// Vite's preload helper skips a stylesheet it already tried, so a retry would load the JS without its CSS: request the failed ones again first.
// Noted from the error event, because browsers disagree on `link.sheet` after a failure (Chromium gives an unreadable sheet, not null).
const failedStyles = new Set();
globalThis.document?.addEventListener('error', ({ target }) => {
  if (target?.localName === 'link' && target.rel === 'stylesheet') failedStyles.add(target);
}, true); // capture: a load error does not bubble

const requestFailedStyles = () => Promise.all([...failedStyles].map((link) => new Promise((resolve, reject) => {
  failedStyles.delete(link);
  const copy = link.cloneNode();
  copy.onload = resolve;
  copy.onerror = () => reject(new Error(`Unable to preload CSS for ${link.href}`));
  link.replaceWith(copy);
})));

// A separately loaded part that cannot load shows `Failed` in its own place (with onRetryLoad) and the rest of the app keeps working (#311).
export function lazyPart(load, Failed, fallback = null) {
  let Part;
  const attempt = (afterFailure) => lazy(() => (afterFailure ? requestFailedStyles().then(load) : load()).catch((err) => {
    if (!isChunkLoadError(err)) throw err;
    if (reloadOnceForNewBuild()) return new Promise(() => {});
    Part = attempt(true); // lazy() keeps a failure for ever, so the next mount or retry starts fresh
    return { default: Failed };
  }));
  Part = attempt(false);
  return function LazyPart(props) {
    const [Current, setCurrent] = useState(() => Part);
    return <Suspense fallback={fallback}><Current {...props} onRetryLoad={() => setCurrent(() => Part)} /></Suspense>;
  };
}
