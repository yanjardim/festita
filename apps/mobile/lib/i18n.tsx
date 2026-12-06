import * as React from "react";
import * as SecureStore from "expo-secure-store";
import {
  DEFAULT_LOCALE,
  I18nextProvider,
  LOCALE_STORAGE_KEY,
  festitaI18n,
  normalizeLocale,
  type SupportedLocale,
} from "@festita/i18n";

interface MobileLocaleContextValue {
  locale: SupportedLocale;
  setLocale: (next: SupportedLocale) => Promise<void>;
}

const MobileLocaleContext = React.createContext<MobileLocaleContextValue>({
  locale: DEFAULT_LOCALE,
  setLocale: async () => {},
});

export function MobileI18nProvider({ children }: { children: React.ReactNode }) {
  const [locale, setLocaleState] = React.useState<SupportedLocale>(() =>
    normalizeLocale(festitaI18n.language),
  );

  React.useEffect(() => {
    let active = true;
    SecureStore.getItemAsync(LOCALE_STORAGE_KEY)
      .then((saved) => {
        if (!active || !saved) return;
        const normalized = normalizeLocale(saved);
        if (normalized !== festitaI18n.language) {
          void festitaI18n.changeLanguage(normalized);
        }
        setLocaleState(normalized);
      })
      .catch(() => {
        // ignore secure store lookup issues
      });
    return () => {
      active = false;
    };
  }, []);

  React.useEffect(() => {
    const onChanged = (lng: string) => {
      setLocaleState(normalizeLocale(lng));
    };
    festitaI18n.on("languageChanged", onChanged);
    return () => {
      festitaI18n.off("languageChanged", onChanged);
    };
  }, []);

  const setLocale = React.useCallback(async (next: SupportedLocale) => {
    await festitaI18n.changeLanguage(next);
    setLocaleState(next);
    try {
      await SecureStore.setItemAsync(LOCALE_STORAGE_KEY, next);
    } catch {
      // ignore persistence errors
    }
  }, []);

  return (
    <I18nextProvider i18n={festitaI18n}>
      <MobileLocaleContext.Provider value={{ locale, setLocale }}>
        {children}
      </MobileLocaleContext.Provider>
    </I18nextProvider>
  );
}

export function useMobileLocale() {
  return React.useContext(MobileLocaleContext);
}
