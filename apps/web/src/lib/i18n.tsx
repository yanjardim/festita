import * as React from "react";
import {
  DEFAULT_LOCALE,
  I18nextProvider,
  LOCALE_STORAGE_KEY,
  festitaI18n,
  normalizeLocale,
  useTranslation,
  type SupportedLocale,
} from "@festita/i18n";

export function WebI18nProvider({ children }: { children: React.ReactNode }) {
  React.useEffect(() => {
    if (typeof window === "undefined") return;
    const saved = window.localStorage.getItem(LOCALE_STORAGE_KEY);
    if (saved) {
      const normalized = normalizeLocale(saved);
      if (normalized !== festitaI18n.language) {
        void festitaI18n.changeLanguage(normalized);
      }
      document.documentElement.lang = normalized;
    } else {
      document.documentElement.lang = DEFAULT_LOCALE;
    }
  }, []);

  return <I18nextProvider i18n={festitaI18n}>{children}</I18nextProvider>;
}

export function useAppLocale() {
  const { i18n } = useTranslation();
  const locale = normalizeLocale(i18n.resolvedLanguage ?? i18n.language);

  const setLocale = React.useCallback(
    async (next: SupportedLocale) => {
      await i18n.changeLanguage(next);
      if (typeof window !== "undefined") {
        window.localStorage.setItem(LOCALE_STORAGE_KEY, next);
        document.documentElement.lang = next;
      }
    },
    [i18n],
  );

  return { locale, setLocale };
}
