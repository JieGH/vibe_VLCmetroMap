// A setInterval that skips its ticks while the page is hidden (ADR-0011 Rate Budget) and runs one round when it shows again.
// Call it inside an effect and return its cleanup. onReturn defaults to tick; pass a cache-friendly call when tick forces a refresh.
// A return while the last round is younger than ms runs nothing and leaves the interval alone, so quick toggles cannot flood a failing server and the next round is never late.
export const visibleInterval = (tick, ms, onReturn = tick) => {
  let last = Date.now();
  const run = () => setInterval(() => { if (!document.hidden) { last = Date.now(); tick(); } }, ms);
  let id = run();
  const onVisible = () => {
    if (document.hidden || Date.now() - last < ms) return;
    clearInterval(id); id = run(); last = Date.now(); // the next tick is a full period away
    onReturn();
  };
  document.addEventListener('visibilitychange', onVisible);
  return () => { clearInterval(id); document.removeEventListener('visibilitychange', onVisible); };
};
