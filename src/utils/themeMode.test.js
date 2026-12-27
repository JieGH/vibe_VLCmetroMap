import { describe, it, expect, beforeEach } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { THEME_MODE_STORAGE_KEY, getStoredThemeMode, setStoredThemeMode } from './themeMode';

const store = {};
beforeEach(() => {
  Object.keys(store).forEach((k) => delete store[k]);
  globalThis.window = {
    localStorage: { getItem: (k) => (k in store ? store[k] : null), setItem: (k, v) => { store[k] = String(v); } },
  };
});

describe('stored theme mode', () => {
  it('is Auto until a choice is saved', () => {
    expect(getStoredThemeMode()).toBe('system');
  });

  it('keeps Light and Dark', () => {
    setStoredThemeMode('light');
    expect(getStoredThemeMode()).toBe('light');
    setStoredThemeMode('dark');
    expect(getStoredThemeMode()).toBe('dark');
  });

  it('ignores a value it does not know', () => {
    store[THEME_MODE_STORAGE_KEY] = 'purple';
    expect(getStoredThemeMode()).toBe('system');
  });
});

describe('first paint', () => {
  const html = readFileSync(resolve(__dirname, '../../index.html'), 'utf8');

  it('reads the same key before the app loads', () => {
    expect(html).toContain(THEME_MODE_STORAGE_KEY);
  });

  it('has no English line on the page splash', () => {
    expect(html).not.toMatch(/<p [^>]*>Live Map/);
  });
});
