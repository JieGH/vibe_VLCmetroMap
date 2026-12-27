export const FONT_SIZE_STORAGE_KEY = 'metro_valencia_font_size';

export const DEFAULT_FONT_SIZE = 'default';

export const FONT_SIZE_CONFIG = {
  small: { id: 'small', label: 'Small', shortLabel: 'S', scale: 0.9 },
  default: { id: 'default', label: 'Default', shortLabel: 'M', scale: 1.0 },
  large: { id: 'large', label: 'Large', shortLabel: 'L', scale: 1.15 },
  xlarge: { id: 'xlarge', label: 'X-Large', shortLabel: 'XL', scale: 1.3 },
  xxlarge: { id: 'xxlarge', label: 'XX-Large', shortLabel: 'XXL', scale: 1.5 },
};

export const FONT_SIZES = Object.keys(FONT_SIZE_CONFIG);

export const isValidFontSize = (size) => Boolean(size && FONT_SIZE_CONFIG[size]);

/**
 * Reads the persisted font size from localStorage, validating against supported options.
 * `fallback` is the first-launch size (no saved choice); a saved size always wins.
 */
export const getStoredFontSize = (fallback = DEFAULT_FONT_SIZE) => {
  const first = isValidFontSize(fallback) ? fallback : DEFAULT_FONT_SIZE;
  try {
    if (typeof window === 'undefined' || !window.localStorage) return first;
    const stored = window.localStorage.getItem(FONT_SIZE_STORAGE_KEY);
    if (isValidFontSize(stored)) {
      return stored;
    }
  } catch {
    // Ignore storage quota / access exceptions in sandboxed environments
  }
  return first;
};

/**
 * Applies the font size to the root document via attribute and CSS custom property.
 */
export const applyFontSize = (fontSize) => {
  const validSize = FONT_SIZES.includes(fontSize) ? fontSize : DEFAULT_FONT_SIZE;
  const config = FONT_SIZE_CONFIG[validSize] || FONT_SIZE_CONFIG[DEFAULT_FONT_SIZE];

  if (typeof document !== 'undefined' && document.documentElement) {
    document.documentElement.setAttribute('data-font-size', validSize);
    document.documentElement.style.setProperty('--font-scale', String(config.scale));
  }
  return validSize;
};

/**
 * Persists the user font size selection and updates the DOM immediately.
 */
export const setStoredFontSize = (fontSize) => {
  const validSize = FONT_SIZES.includes(fontSize) ? fontSize : DEFAULT_FONT_SIZE;
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      window.localStorage.setItem(FONT_SIZE_STORAGE_KEY, validSize);
    }
  } catch {
    // Ignore storage exceptions
  }
  applyFontSize(validSize);
  return validSize;
};

// Android's system text size (and iOS Dynamic Type) makes the WebView grow every font size while px boxes stay, so a 16 px probe that
// reads back bigger than 16 px is the system zoom. --text-zoom lets map marks shrink their text back to the box and the top bar names stop
// growing at 130% (1 at normal size); data-text-zoom="big" (system zoom times the app's Font size, 1.5 or more) stacks the board rows like the largest Font sizes do.
export const BIG_TEXT_ZOOM = 1.5;

export const applyTextZoom = (fontSize = DEFAULT_FONT_SIZE) => {
  if (typeof document === 'undefined' || !document.body) return 1;
  const probe = document.createElement('span');
  probe.style.cssText = 'position:absolute;visibility:hidden;font-size:16px';
  document.body.appendChild(probe);
  const zoom = Math.max(1, (parseFloat(getComputedStyle(probe).fontSize) || 16) / 16);
  probe.remove();
  const root = document.documentElement;
  root.style.setProperty('--text-zoom', String(zoom));
  const total = zoom * (FONT_SIZE_CONFIG[fontSize]?.scale ?? 1);
  if (total >= BIG_TEXT_ZOOM) root.setAttribute('data-text-zoom', 'big');
  else root.removeAttribute('data-text-zoom');
  return zoom;
};

/** applyTextZoom now, and again when the system text size changes while the app is open (#426). Returns the stop function. */
export const watchTextZoom = (fontSize) => {
  applyTextZoom(fontSize);
  if (typeof ResizeObserver === 'undefined' || typeof document === 'undefined') return () => {};
  const probe = document.createElement('div');
  probe.setAttribute('aria-hidden', 'true');
  probe.textContent = 'm'; // a real letter: the WebView enlarges text, not a box of 1em
  probe.style.cssText = 'position:absolute;top:0;left:0;visibility:hidden;pointer-events:none;font-size:16px';
  document.body.appendChild(probe);
  const observer = new ResizeObserver(() => applyTextZoom(fontSize));
  observer.observe(probe);
  return () => { observer.disconnect(); probe.remove(); };
};
