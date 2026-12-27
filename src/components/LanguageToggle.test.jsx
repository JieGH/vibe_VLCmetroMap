import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, it, expect, vi } from 'vitest';
import LanguageToggle from './LanguageToggle';
import { I18nProvider } from '../i18n';

describe('LanguageToggle', () => {
  it('shows the current language code and names the language a press switches to', () => {
    vi.stubGlobal('navigator', { languages: ['es-ES'], language: 'es-ES' });
    const html = renderToStaticMarkup(<I18nProvider><LanguageToggle className="topbar-icon-btn" /></I18nProvider>);
    expect(html).toContain('topbar-icon-btn');
    expect(html).toContain('>ES<');
    expect(html).toContain('Valencià');
    vi.unstubAllGlobals();
  });
});

describe('languageCode', () => {
  it('shows Valencian as VAL, not CA', async () => {
    const { languageCode } = await import('../i18n');
    expect(languageCode('ca')).toBe('VAL');
    expect(languageCode('es')).toBe('ES');
    expect(languageCode('en')).toBe('EN');
  });
});
