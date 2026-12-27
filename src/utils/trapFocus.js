const FOCUSABLE = 'a[href],button:not([disabled]),input:not([disabled]),select:not([disabled]),textarea:not([disabled]),[tabindex]:not([tabindex="-1"])';

/**
 * Ref for a dialog element (give it tabIndex={-1}): focus moves into it when it appears, Tab and Shift+Tab stay inside, and the
 * focus goes back to where it was when the dialog goes away. A field or `data-autofocus` element inside keeps the focus it has;
 * otherwise the dialog itself takes it, which never opens a phone's soft keyboard. Needs React 19 (a ref may return its cleanup).
 */
export const trapFocus = (el) => {
  if (!el) return undefined;
  const opener = document.activeElement;
  const first = el.querySelector('[data-autofocus]');
  if (first) first.focus({ preventScroll: true });
  else if (!el.contains(opener)) el.focus({ preventScroll: true });
  const onKeyDown = (e) => {
    if (e.key !== 'Tab') return;
    const items = [...el.querySelectorAll(FOCUSABLE)];
    if (!items.length) { e.preventDefault(); return; }
    const a = items[0];
    const z = items[items.length - 1];
    const at = document.activeElement;
    if (e.shiftKey && (at === a || at === el)) { e.preventDefault(); z.focus(); }
    else if (!e.shiftKey && at === z) { e.preventDefault(); a.focus(); }
  };
  el.addEventListener('keydown', onKeyDown);
  return () => {
    el.removeEventListener('keydown', onKeyDown);
    if (opener && opener !== document.body && opener.isConnected && !el.contains(opener)) opener.focus({ preventScroll: true });
  };
};
