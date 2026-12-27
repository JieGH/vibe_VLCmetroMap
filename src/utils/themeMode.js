// The Light / Dark / Auto choice, kept like the text size. index.html reads the same key before the first paint.
export const THEME_MODE_STORAGE_KEY = 'metro_valencia_theme_mode';

const MODES = ['system', 'light', 'dark'];

/** 'system' (Auto) unless a valid choice was saved. */
export const getStoredThemeMode = () => {
  try {
    const stored = window.localStorage.getItem(THEME_MODE_STORAGE_KEY);
    if (MODES.includes(stored)) return stored;
  } catch {
    // Storage can be blocked in a sandbox; Auto is the default.
  }
  return 'system';
};

export const setStoredThemeMode = (mode) => {
  try {
    window.localStorage.setItem(THEME_MODE_STORAGE_KEY, MODES.includes(mode) ? mode : 'system');
  } catch {
    // Ignore storage exceptions
  }
};
