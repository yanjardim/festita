import i18next, { type i18n as I18nInstance } from "i18next";
import { I18nextProvider, initReactI18next, Trans, useTranslation } from "react-i18next";
import { ptBR } from "./locales/pt-BR";
import { en } from "./locales/en";
import { normalizeLocale } from "./format";

export const SUPPORTED_LOCALES = ["pt-BR", "en"] as const;
export type SupportedLocale = (typeof SUPPORTED_LOCALES)[number];

export const DEFAULT_LOCALE: SupportedLocale = "pt-BR";

export const LOCALE_STORAGE_KEY = "festita_locale";

export const resources = {
  "pt-BR": { translation: ptBR },
  en: { translation: en },
} as const;

export function createFestitaI18n(initialLocale: SupportedLocale = DEFAULT_LOCALE): I18nInstance {
  const instance = i18next.createInstance();
  void instance.use(initReactI18next).init({
    resources,
    lng: initialLocale,
    fallbackLng: DEFAULT_LOCALE,
    supportedLngs: [...SUPPORTED_LOCALES],
    interpolation: {
      escapeValue: false,
    },
    react: {
      useSuspense: false,
    },
  });
  return instance;
}

export const festitaI18n = createFestitaI18n(DEFAULT_LOCALE);

export function useFestitaLocale() {
  const { i18n } = useTranslation();
  const locale = normalizeLocale(i18n.resolvedLanguage ?? i18n.language);
  const setLocale = (next: SupportedLocale) => i18n.changeLanguage(next);
  return { locale, setLocale };
}

export { I18nextProvider, Trans, useTranslation, ptBR, en };
export type { TranslationResources } from "./locales/pt-BR";
export * from "./format";
