/**
 * Tiny i18n layer — no dependency, typed keys.
 *
 * `en` is the source of truth for keys: every other locale must provide the
 * same keys (TypeScript enforces this through the `Messages` type).
 */
import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { en, type Messages } from './locales/en';
import { ja } from './locales/ja';
import { zh } from './locales/zh';
import { ko } from './locales/ko';
import { es } from './locales/es';
import { fr } from './locales/fr';
import { de } from './locales/de';

export const LOCALES = {
  ja: { label: '日本語', messages: ja },
  en: { label: 'English', messages: en },
  zh: { label: '简体中文', messages: zh },
  ko: { label: '한국어', messages: ko },
  es: { label: 'Español', messages: es },
  fr: { label: 'Français', messages: fr },
  de: { label: 'Deutsch', messages: de },
} as const satisfies Record<string, { label: string; messages: Messages }>;

export type Locale = keyof typeof LOCALES;
export type MessageKey = keyof Messages;

const STORAGE_KEY = 'blocks-cafe.locale';

function detectLocale(): Locale {
  const saved = localStorage.getItem(STORAGE_KEY);
  if (saved && saved in LOCALES) return saved as Locale;
  for (const lang of navigator.languages ?? [navigator.language]) {
    const base = lang.toLowerCase().split('-')[0];
    if (base in LOCALES) return base as Locale;
  }
  return 'en';
}

type Vars = Record<string, string | number>;

interface I18n {
  locale: Locale;
  setLocale: (l: Locale) => void;
  t: (key: MessageKey, vars?: Vars) => string;
  /**
   * A price in the café's currency, the Japanese yen, written the way this language writes it
   * (en ¥1,480, zh JP¥1,480, de 1.480 ¥). The amount is never converted.
   */
  yen: (amount: number) => string;
}

const I18nContext = createContext<I18n | null>(null);

export function I18nProvider({ children }: { children: ReactNode }) {
  const [locale, setLocaleState] = useState<Locale>(detectLocale);

  const setLocale = useCallback((l: Locale) => {
    localStorage.setItem(STORAGE_KEY, l);
    setLocaleState(l);
  }, []);

  useEffect(() => {
    document.documentElement.lang = locale;
  }, [locale]);

  const t = useCallback(
    (key: MessageKey, vars?: Vars) => {
      const msg: string = LOCALES[locale].messages[key] ?? en[key] ?? key;
      if (!vars) return msg;
      return msg.replace(/\{(\w+)\}/g, (_, name: string) => String(vars[name] ?? `{${name}}`));
    },
    [locale],
  );

  const yen = useMemo(() => {
    const format = new Intl.NumberFormat(locale, { style: 'currency', currency: 'JPY' });
    return (amount: number) => format.format(amount);
  }, [locale]);

  const value = useMemo(() => ({ locale, setLocale, t, yen }), [locale, setLocale, t, yen]);
  return <I18nContext.Provider value={value}>{children}</I18nContext.Provider>;
}

export function useI18n(): I18n {
  const ctx = useContext(I18nContext);
  if (!ctx) throw new Error('useI18n must be used inside <I18nProvider>');
  return ctx;
}
