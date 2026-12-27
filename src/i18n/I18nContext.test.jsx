import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, it, expect, beforeEach, afterAll, vi } from 'vitest';
import {
  I18nProvider,
  useTranslation,
  getStoredLanguage,
  setStoredLanguage,
  LANGUAGE_STORAGE_KEY,
  languageFromPhone,
  isValidLanguage,
} from './I18nContext';

class MockLocalStorage {
  constructor() {
    this.store = {};
  }
  getItem(key) {
    return this.store[key] !== undefined ? this.store[key] : null;
  }
  setItem(key, value) {
    this.store[key] = String(value);
  }
  clear() {
    this.store = {};
  }
}

const Probe = () => {
  const { language, t } = useTranslation();
  return <span data-lang={language}>{t('sidebar.textSize')}</span>;
};

describe('index.html', () => {
  it('sets the page language before the first paint with the same storage key and a splash line in each language', async () => {
    const { readFileSync } = await import('node:fs');
    const html = readFileSync(new URL('../../index.html', import.meta.url), 'utf8');
    expect(html).toContain(`getItem('${LANGUAGE_STORAGE_KEY}')`);
    for (const lang of ['en', 'es', 'ca']) expect(html).toContain(`<p lang="${lang}"`);
  });
});

describe('useTranslation without a Provider', () => {
  it('defaults to English so standalone component renders/tests are unaffected', () => {
    const html = renderToStaticMarkup(<Probe />);
    expect(html).toContain('data-lang="en"');
    expect(html).toContain('Text Size');
  });
});

describe('I18nProvider and language storage helpers', () => {
  let mockStorage;
  const originalWindow = global.window;

  beforeEach(() => {
    mockStorage = new MockLocalStorage();
    global.window = { localStorage: mockStorage };
  });

  afterAll(() => {
    global.window = originalWindow;
  });

  it('validates supported languages only', () => {
    expect(isValidLanguage('en')).toBe(true);
    expect(isValidLanguage('es')).toBe(true);
    expect(isValidLanguage('fr')).toBe(false);
    expect(isValidLanguage(undefined)).toBe(false);
  });

  it('round-trips a valid language through storage', () => {
    expect(setStoredLanguage('es')).toBe('es');
    expect(getStoredLanguage()).toBe('es');
  });

  it('follows the phone when nothing is stored yet (#433)', () => {
    const cases = [
      [['es-ES'], 'es'], [['ca'], 'ca'], [['ca-ES'], 'ca'], [['ca-ES-valencia'], 'ca'], [['en-GB'], 'en'],
      [['fr-FR'], 'en'], [['de', 'es'], 'es'], [['fr', 'en-US', 'es'], 'en'], [[], 'en'],
    ];
    for (const [tags, expected] of cases) expect(languageFromPhone(tags), tags.join()).toBe(expected);
  });

  it('reads navigator.languages in order, and navigator.language when that list is empty', () => {
    vi.stubGlobal('navigator', { languages: ['fr', 'ca-ES-valencia'], language: 'fr' });
    expect(getStoredLanguage()).toBe('ca');
    vi.stubGlobal('navigator', { languages: [], language: 'es-ES' });
    expect(getStoredLanguage()).toBe('es');
    vi.unstubAllGlobals();
  });

  it('a stored choice wins over the phone', () => {
    vi.stubGlobal('navigator', { languages: ['es-ES'], language: 'es-ES' });
    mockStorage.setItem(LANGUAGE_STORAGE_KEY, 'en');
    expect(getStoredLanguage()).toBe('en');
    vi.unstubAllGlobals();
  });

  it('falls back to English for an invalid language', () => {
    expect(setStoredLanguage('fr')).toBe('en');
    expect(getStoredLanguage()).toBe('en');
  });

  it('provider reads the persisted language from localStorage', () => {
    mockStorage.setItem(LANGUAGE_STORAGE_KEY, 'es');
    const html = renderToStaticMarkup(
      <I18nProvider>
        <Probe />
      </I18nProvider>
    );
    expect(html).toContain('data-lang="es"');
    expect(html).toContain('Tamaño de texto');
  });

  it('provider starts in the phone language for a first-time visitor with nothing stored', () => {
    vi.stubGlobal('navigator', { languages: ['es-ES'], language: 'es-ES' });
    const html = renderToStaticMarkup(
      <I18nProvider>
        <Probe />
      </I18nProvider>
    );
    expect(html).toContain('data-lang="es"');
    expect(html).toContain('Tamaño de texto');
    vi.unstubAllGlobals();
  });

  it('provider respects an explicit stored English preference', () => {
    mockStorage.setItem(LANGUAGE_STORAGE_KEY, 'en');
    const html = renderToStaticMarkup(
      <I18nProvider>
        <Probe />
      </I18nProvider>
    );
    expect(html).toContain('data-lang="en"');
    expect(html).toContain('Text Size');
  });
});
