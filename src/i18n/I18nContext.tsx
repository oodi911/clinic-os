import React, { createContext, useContext } from 'react';
import { AppLocale } from './translations';

interface I18nContextValue {
  locale: AppLocale;
  isRtl: boolean;
  setLocale: (locale: AppLocale) => void;
  tx: (en: string, ar: string) => string;
}

const I18nContext = createContext<I18nContextValue>({
  locale: 'en',
  isRtl: false,
  setLocale: () => {},
  tx: (en) => en,
});

export function I18nProvider({
  locale,
  setLocale,
  children,
}: {
  locale: AppLocale;
  setLocale: (locale: AppLocale) => void;
  children: React.ReactNode;
}) {
  const isRtl = locale === 'ar';
  const tx = (en: string, ar: string) => (locale === 'ar' ? ar : en);

  return (
    <I18nContext.Provider value={{ locale, isRtl, setLocale, tx }}>
      {children}
    </I18nContext.Provider>
  );
}

export function useI18n(): I18nContextValue {
  return useContext(I18nContext);
}
