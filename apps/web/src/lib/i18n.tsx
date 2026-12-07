import * as React from "react";
import {
  DEFAULT_LOCALE,
  I18nextProvider,
  LOCALE_STORAGE_KEY,
  createFestitaI18n,
  festitaI18n,
  normalizeLocale,
  useTranslation,
  type SupportedLocale,
} from "@festita/i18n";

/** Cookie mirrored from `localStorage` so SSR renders the visitor's language with zero flash. */
export const LOCALE_COOKIE_NAME = LOCALE_STORAGE_KEY;
const LOCALE_COOKIE_MAX_AGE = 60 * 60 * 24 * 365;

/** Parses a `festita_locale` cookie value, falling back to pt-BR. */
export function parseLocaleCookie(value: string | null | undefined): SupportedLocale {
  if (!value) return DEFAULT_LOCALE;
  try {
    return normalizeLocale(decodeURIComponent(value));
  } catch {
    return DEFAULT_LOCALE;
  }
}

export function readClientLocale(): SupportedLocale {
  if (typeof document === "undefined") return DEFAULT_LOCALE;
  try {
    const match = document.cookie.match(/(?:^|;\s*)festita_locale=([^;]*)/);
    if (match?.[1]) return parseLocaleCookie(match[1]);
  } catch {
    // Ignore cookie read failures
  }
  return DEFAULT_LOCALE;
}

function writeLocaleCookie(locale: SupportedLocale): void {
  if (typeof document === "undefined") return;
  try {
    document.cookie = `${LOCALE_COOKIE_NAME}=${encodeURIComponent(locale)}; path=/; max-age=${LOCALE_COOKIE_MAX_AGE}; samesite=lax`;
  } catch {
    // Ignore cookie write failures
  }
}

function persistLocale(locale: SupportedLocale): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(LOCALE_STORAGE_KEY, locale);
  } catch {
    // Ignore storage failures (private mode)
  }
  writeLocaleCookie(locale);
  document.documentElement.lang = locale;
}

export function WebI18nProvider({
  children,
  initialLocale = DEFAULT_LOCALE,
}: {
  children: React.ReactNode;
  /** Locale resolved on the server from the `festita_locale` cookie. */
  initialLocale?: SupportedLocale;
}) {
  const [i18n] = React.useState(() => {
    if (typeof window === "undefined") {
      // Per-request instance on the server so concurrent SSR requests never share a language.
      return createFestitaI18n(initialLocale);
    }
    // Client: the very first (hydration) render must use the SSR locale. With inline resources
    // i18next switches language synchronously, so keep the shared singleton (used by toasts in
    // auth.tsx) in sync; fall back to a fresh, synchronously-initialised instance otherwise.
    if (festitaI18n.language !== initialLocale) {
      void festitaI18n.changeLanguage(initialLocale);
      if (festitaI18n.language !== initialLocale) {
        return createFestitaI18n(initialLocale);
      }
    }
    return festitaI18n;
  });

  React.useEffect(() => {
    if (typeof window === "undefined") return;
    let saved: string | null = null;
    try {
      saved = window.localStorage.getItem(LOCALE_STORAGE_KEY);
    } catch {
      saved = null;
    }
    // localStorage stays the source of truth for users who picked a language before the cookie existed.
    const preferred = saved ? normalizeLocale(saved) : normalizeLocale(i18n.language);
    if (saved && preferred !== i18n.language) {
      void i18n.changeLanguage(preferred);
    }
    // Write the cookie right away so every subsequent refresh is SSR-matched.
    persistLocale(preferred);
  }, [i18n]);

  return <I18nextProvider i18n={i18n}>{children}</I18nextProvider>;
}

export function useAppLocale() {
  const { i18n } = useTranslation();
  const locale = normalizeLocale(i18n.resolvedLanguage ?? i18n.language);

  const setLocale = React.useCallback(
    async (next: SupportedLocale) => {
      await i18n.changeLanguage(next);
      persistLocale(next);
    },
    [i18n],
  );

  return { locale, setLocale };
}
