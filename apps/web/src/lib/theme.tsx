import * as React from "react";

export type Theme = "light" | "dark";

export const THEME_STORAGE_KEY = "festita_theme";
export const THEME_COOKIE_MAX_AGE = 60 * 60 * 24 * 365;

/**
 * Blocking inline script placed at the top of `<head>` before stylesheets.
 * Applies `.dark` and `color-scheme` synchronously before First Paint so
 * refreshing in dark mode never flashes the light theme, and backfills the
 * theme cookie for existing `localStorage`-only users so subsequent SSR
 * responses arrive pre-styled in dark mode.
 */
export const THEME_INIT_SCRIPT = `(function(){try{var k=${JSON.stringify(THEME_STORAGE_KEY)};var s=null;try{s=window.localStorage.getItem(k);}catch(e){}var t=s==="dark"||s==="light"?s:null;if(!t){var m=document.cookie.match(/(?:^|;\\s*)festita_theme=(dark|light)(?:;|$)/);if(m)t=m[1];}var isDark=t==="dark";var d=document.documentElement;d.classList.toggle("dark",isDark);d.style.colorScheme=isDark?"dark":"light";if(t&&!/(?:^|;\\s*)festita_theme=(dark|light)(?:;|$)/.test(document.cookie)){document.cookie=k+"="+t+"; Path=/; Max-Age=${THEME_COOKIE_MAX_AGE}; SameSite=Lax";}}catch(e){}})();`;

interface ThemeContextValue {
  theme: Theme;
  setTheme: (theme: Theme) => void;
  toggleTheme: () => void;
}

const ThemeContext = React.createContext<ThemeContextValue>({
  theme: "light",
  setTheme: () => {},
  toggleTheme: () => {},
});

const listeners = new Set<() => void>();

function emitThemeChange() {
  for (const listener of listeners) {
    listener();
  }
}

export function parseTheme(value: unknown): Theme | null {
  return value === "dark" || value === "light" ? value : null;
}

export function readCookieTheme(cookieHeader?: string | null): Theme | null {
  if (!cookieHeader) return null;
  const match = cookieHeader.match(/(?:^|;\s*)festita_theme=(dark|light)(?:;|$)/);
  return match ? parseTheme(match[1]) : null;
}

export function readClientTheme(): Theme {
  if (typeof window === "undefined") return "light";
  try {
    const saved = parseTheme(window.localStorage.getItem(THEME_STORAGE_KEY));
    if (saved) return saved;
  } catch {
    // Ignore storage read failures
  }
  try {
    const fromCookie = readCookieTheme(document.cookie);
    if (fromCookie) return fromCookie;
  } catch {
    // Ignore cookie read failures
  }
  if (typeof document !== "undefined" && document.documentElement.classList.contains("dark")) {
    return "dark";
  }
  return "light";
}

function applyThemeToDocument(theme: Theme) {
  if (typeof document === "undefined") return;
  const isDark = theme === "dark";
  document.documentElement.classList.toggle("dark", isDark);
  document.documentElement.style.colorScheme = isDark ? "dark" : "light";
}

function persistTheme(theme: Theme) {
  applyThemeToDocument(theme);
  if (typeof window !== "undefined") {
    try {
      window.localStorage.setItem(THEME_STORAGE_KEY, theme);
    } catch {
      // Ignore storage write failures
    }
  }
  if (typeof document !== "undefined") {
    try {
      document.cookie = `${THEME_STORAGE_KEY}=${theme}; Path=/; Max-Age=${THEME_COOKIE_MAX_AGE}; SameSite=Lax`;
    } catch {
      // Ignore cookie write failures
    }
  }
}

function subscribeTheme(listener: () => void) {
  listeners.add(listener);
  if (typeof window === "undefined") {
    return () => {
      listeners.delete(listener);
    };
  }
  const onStorage = (event: StorageEvent) => {
    if (event.key === null || event.key === THEME_STORAGE_KEY) {
      const next = readClientTheme();
      applyThemeToDocument(next);
      emitThemeChange();
    }
  };
  window.addEventListener("storage", onStorage);
  return () => {
    listeners.delete(listener);
    window.removeEventListener("storage", onStorage);
  };
}

export function ThemeProvider({
  children,
  initialTheme = "light",
}: {
  children: React.ReactNode;
  initialTheme?: Theme;
}) {
  const theme = React.useSyncExternalStore(
    subscribeTheme,
    readClientTheme,
    () => initialTheme,
  );

  const setTheme = React.useCallback((next: Theme) => {
    persistTheme(next);
    emitThemeChange();
  }, []);

  const toggleTheme = React.useCallback(() => {
    const next: Theme = readClientTheme() === "light" ? "dark" : "light";
    persistTheme(next);
    emitThemeChange();
  }, []);

  return (
    <ThemeContext.Provider value={{ theme, setTheme, toggleTheme }}>
      {children}
    </ThemeContext.Provider>
  );
}

export function useTheme() {
  return React.useContext(ThemeContext);
}
