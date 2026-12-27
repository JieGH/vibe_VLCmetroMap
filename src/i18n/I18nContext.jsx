import React, { createContext, useContext, useEffect, useMemo, useState } from 'react';
import { translate, SUPPORTED_LANGUAGES, FALLBACK_LANGUAGE } from './translate';

export const LANGUAGE_STORAGE_KEY = 'metro_valencia_language';

export const isValidLanguage = (lang) => SUPPORTED_LANGUAGES.includes(lang);

/**
 * The start language of a phone that has not chosen yet (#433): the phone's first language decides. Spanish, Valencian
 * ('ca', 'ca-ES-valencia') and English start in their own language; any other first language starts in English, even
 * when a later one is Spanish. The <html lang> follows through the Provider effect below.
 */
export const languageFromPhone = (tags = typeof navigator === 'undefined' ? [] : (navigator.languages?.length ? navigator.languages : [navigator.language])) => {
  const first = String(tags[0] ?? '').toLowerCase().split('-')[0];
  return isValidLanguage(first) ? first : FALLBACK_LANGUAGE;
};

/**
 * Reads the persisted UI language from localStorage. A stored choice always wins; with none (or no storage) the
 * language follows the phone.
 */
export const getStoredLanguage = () => {
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      const stored = window.localStorage.getItem(LANGUAGE_STORAGE_KEY);
      if (isValidLanguage(stored)) return stored;
    }
  } catch {
    // Ignore storage quota / access exceptions in sandboxed environments
  }
  return languageFromPhone();
};

export const setStoredLanguage = (lang) => {
  const validLang = isValidLanguage(lang) ? lang : FALLBACK_LANGUAGE;
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      window.localStorage.setItem(LANGUAGE_STORAGE_KEY, validLang);
    }
  } catch {
    // Ignore storage exceptions
  }
  return validLang;
};

// Default context value used by every component rendered without a
// surrounding <I18nProvider> (all of this app's existing component tests do
// exactly that) — it is a fully working English translator, not a stub, so
// those components keep rendering the same English copy they always have.
const defaultContextValue = {
  language: FALLBACK_LANGUAGE,
  setLanguage: () => {},
  t: (key, vars) => translate(FALLBACK_LANGUAGE, key, vars),
};

const I18nContext = createContext(defaultContextValue);

export const I18nProvider = ({ children }) => {
  const [language, setLanguageState] = useState(getStoredLanguage);

  useEffect(() => {
    if (typeof document !== 'undefined' && document.documentElement) {
      document.documentElement.lang = language;
    }
  }, [language]);

  const setLanguage = (lang) => {
    setLanguageState(setStoredLanguage(lang));
  };

  const value = useMemo(() => ({
    language,
    setLanguage,
    t: (key, vars) => translate(language, key, vars),
  }), [language]);

  return <I18nContext.Provider value={value}>{children}</I18nContext.Provider>;
};

export const useTranslation = () => useContext(I18nContext);

export default I18nContext;
