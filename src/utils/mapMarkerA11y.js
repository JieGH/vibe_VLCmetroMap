// Marker elements are built once and MapLibre moves them with a style write, so this only sets attributes at creation.

/**
 * A station or stop mark is a button for a screen reader (TalkBack reaches it by touch). tabindex -1: it gets focus from a tap or a script,
 * but Tab skips the ~1,300 marks, because search is the keyboard way to a station. Enter and Space select it where it has focus.
 * Give it the inner element: that is the one the zoom hides, and a hidden mark must be silent too.
 */
export const asMapButton = (el, label, onSelect) => {
  el.setAttribute('role', 'button');
  el.setAttribute('aria-label', label);
  el.setAttribute('tabindex', '-1');
  if (onSelect) {
    el.addEventListener('keydown', (e) => {
      if (e.key !== 'Enter' && e.key !== ' ') return;
      e.preventDefault();
      e.stopPropagation();
      onSelect();
    });
  }
};

/** Vehicles and highlight rings say nothing the station sheet does not say better, so a screen reader skips them. */
export const asDecorative = (el) => el.setAttribute('aria-hidden', 'true');
