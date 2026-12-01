import { useLayoutEffect, useRef, useState } from 'react';
import { MessageSquare } from 'lucide-react';
import { useTranslation } from '../i18n';

/** The feedback button at the right end of the search field: a sibling of the search button, never inside it.
 *  Its word shows when it fits at the current text size; otherwise only the icon shows, named by the full aria-label. */
export default function FeedbackChip({ onOpen }) {
  const { t } = useTranslation();
  const button = useRef(null);
  const word = useRef(null);
  const [bare, setBare] = useState(false);
  useLayoutEffect(() => {
    const b = button.current;
    const w = word.current;
    const fit = () => { if (b.clientWidth) setBare(w.offsetWidth > b.clientWidth - 4); }; // 0 wide: not laid out, keep the last answer
    fit();
    if (typeof ResizeObserver === 'undefined') return undefined;
    const ro = new ResizeObserver(fit); // the button's width changes with the screen, the word's with the text size
    ro.observe(b);
    ro.observe(w);
    return () => ro.disconnect();
  }, []);
  return (
    <button
      ref={button}
      type="button"
      onClick={onOpen}
      className={`feedback-chip pressable${bare ? ' is-bare' : ''}`}
      data-testid="feedback-chip"
      title={t('feedback.give')}
      aria-label={bare ? t('feedback.give') : undefined}
    >
      <MessageSquare size={16} aria-hidden="true" />
      <span ref={word} className="feedback-chip-text">{t('feedback.short')}</span>
    </button>
  );
}
