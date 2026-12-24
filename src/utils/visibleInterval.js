// A setInterval that skips its ticks while the page is hidden (ADR-0011 Rate Budget) and runs one round when it shows again.
// Call it inside an effect and return its cleanup. onReturn defaults to tick; pass a cache-friendly call when tick forces a refresh.
export const visibleInterval = (tick, ms, onReturn = tick) => {
  const id = setInterval(() => { if (!document.hidden) tick(); }, ms);
  const onVisible = () => { if (!document.hidden) onReturn(); };
  document.addEventListener('visibilitychange', onVisible);
  return () => { clearInterval(id); document.removeEventListener('visibilitychange', onVisible); };
};
