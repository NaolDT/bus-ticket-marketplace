import { createContext, useContext, useEffect, useState } from 'react';
import { translations } from './translations';
import { apiRequest, getStoredAuth } from '../utils/api';

const LANG_KEY = 'guzo_language';
const ETH_CLOCK_KEY = 'guzo_eth_clock';

const I18nContext = createContext(null);

export function I18nProvider({ children }) {
  const [language, setLanguageState] = useState(() => {
    const saved = localStorage.getItem(LANG_KEY);
    return saved === 'am' ? 'am' : 'en';
  });

  const [useEthiopian, setUseEthiopian] = useState(() => {
    return localStorage.getItem(ETH_CLOCK_KEY) === 'true';
  });

  useEffect(() => {
    localStorage.setItem(LANG_KEY, language);
    document.documentElement.lang = language;
  }, [language]);

  useEffect(() => {
    localStorage.setItem(ETH_CLOCK_KEY, String(useEthiopian));
  }, [useEthiopian]);

  const setLanguage = async (nextLang) => {
    const normalized = nextLang === 'am' ? 'am' : 'en';
    setLanguageState(normalized);
    const { token } = getStoredAuth();
    if (token) {
      apiRequest('/api/auth/preferences', {
        method: 'PATCH',
        body: { language: normalized },
      }).catch(() => {});
    }
  };

  const toggleLanguage = () => setLanguage(language === 'en' ? 'am' : 'en');
  const toggleEthiopian = () => setUseEthiopian((prev) => !prev);

  const t = (path) => {
    const parts = path.split('.');
    let curr = translations[language];
    for (const part of parts) {
      if (curr && curr[part] !== undefined) {
        curr = curr[part];
      } else {
        curr = undefined;
        break;
      }
    }
    if (curr !== undefined) return curr;

    let fallback = translations.en;
    for (const part of parts) {
      if (fallback && fallback[part] !== undefined) {
        fallback = fallback[part];
      } else {
        return path;
      }
    }
    return fallback;
  };

  return (
    <I18nContext.Provider
      value={{ language, setLanguage, toggleLanguage, useEthiopian, toggleEthiopian, t }}
    >
      {children}
    </I18nContext.Provider>
  );
}

export function useI18n() {
  const ctx = useContext(I18nContext);
  if (!ctx) throw new Error('useI18n must be used within I18nProvider');
  return ctx;
}
