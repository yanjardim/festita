import * as React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { describe, expect, it, vi } from "vitest";
import { WebI18nProvider } from "@/lib/i18n";
import {
  THEME_INIT_SCRIPT,
  ThemeProvider,
  readCookieTheme,
  useTheme,
} from "@/lib/theme";
import { AuthProvider } from "@/lib/auth";
import { UserLocationProvider } from "@/lib/location";
import { Header } from "@/components/Header";

vi.mock("@tanstack/react-router", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@tanstack/react-router")>();
  return {
    ...actual,
    Link: ({
      children,
      to,
      className,
    }: {
      children?: React.ReactNode;
      to?: string;
      className?: string;
    }) => React.createElement("a", { href: to ?? "#", className }, children),
    useRouterState: ({ select }: { select?: (state: { location: { pathname: string } }) => unknown }) =>
      select ? select({ location: { pathname: "/discover" } }) : { location: { pathname: "/discover" } },
    useNavigate: () => vi.fn(),
  };
});

import { Route as ProfileRoute } from "../src/routes/profile";

function runInlineScript(
  script: string,
  options: { storedTheme?: string | null; cookie?: string; initialDarkClass?: boolean },
) {
  const classes = new Set<string>(options.initialDarkClass ? ["dark"] : []);
  const storage = new Map<string, string>();
  if (options.storedTheme != null) {
    storage.set("festita_theme", options.storedTheme);
  }

  let cookieJar = options.cookie ?? "";
  const docElement = {
    classList: {
      toggle(token: string, force?: boolean) {
        if (force === undefined) {
          if (classes.has(token)) {
            classes.delete(token);
            return false;
          }
          classes.add(token);
          return true;
        }
        if (force) {
          classes.add(token);
          return true;
        }
        classes.delete(token);
        return false;
      },
      contains(token: string) {
        return classes.has(token);
      },
    },
    style: {
      colorScheme: "",
    },
  };

  const mockDocument = {
    documentElement: docElement,
    get cookie() {
      return cookieJar;
    },
    set cookie(val: string) {
      cookieJar = cookieJar ? `${cookieJar}; ${val}` : val;
    },
  };

  const mockWindow = {
    localStorage: {
      getItem: (key: string) => storage.get(key) ?? null,
      setItem: (key: string, val: string) => storage.set(key, val),
    },
  };

  const fn = new Function("window", "document", "localStorage", script);
  fn(mockWindow, mockDocument, mockWindow.localStorage);

  return {
    hasDarkClass: classes.has("dark"),
    colorScheme: docElement.style.colorScheme,
    cookie: cookieJar,
  };
}

describe("@festita/web theme anti-flicker & settings placement", () => {
  it("does not render a theme toggle button in the Header", () => {
    const html = renderToStaticMarkup(
      React.createElement(
        WebI18nProvider,
        null,
        React.createElement(
          ThemeProvider,
          null,
          React.createElement(AuthProvider, null, React.createElement(Header)),
        ),
      ),
    );

    expect(html).not.toContain("Alternar tema");
    expect(html).not.toContain("Toggle color theme");
  });

  it("renders theme controls inside Profile settings", () => {
    const queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });
    const ProfileComponent = ProfileRoute.options.component!;

    const html = renderToStaticMarkup(
      React.createElement(
        QueryClientProvider,
        { client: queryClient },
        React.createElement(
          WebI18nProvider,
          null,
          React.createElement(
            ThemeProvider,
            null,
            React.createElement(
              AuthProvider,
              null,
              React.createElement(UserLocationProvider, null, React.createElement(ProfileComponent)),
            ),
          ),
        ),
      ),
    );

    expect(html).toContain('aria-label="Tema"');
    expect(html).toContain("Claro");
    expect(html).toContain("Escuro");
  });

  it("exports an inline head init script that applies dark class and color-scheme synchronously before paint", () => {
    expect(typeof THEME_INIT_SCRIPT).toBe("string");
    expect(THEME_INIT_SCRIPT.length).toBeGreaterThan(20);

    const fromStorage = runInlineScript(THEME_INIT_SCRIPT, { storedTheme: "dark" });
    expect(fromStorage.hasDarkClass).toBe(true);
    expect(fromStorage.colorScheme).toBe("dark");
    expect(fromStorage.cookie).toContain("festita_theme=dark");

    const fromCookie = runInlineScript(THEME_INIT_SCRIPT, {
      storedTheme: null,
      cookie: "foo=1; festita_theme=dark; bar=2",
    });
    expect(fromCookie.hasDarkClass).toBe(true);
    expect(fromCookie.colorScheme).toBe("dark");

    const explicitLight = runInlineScript(THEME_INIT_SCRIPT, {
      storedTheme: "light",
      initialDarkClass: true,
    });
    expect(explicitLight.hasDarkClass).toBe(false);
    expect(explicitLight.colorScheme).toBe("light");
  });

  it("respects initialTheme during SSR so dark theme renders without waiting for useEffect", () => {
    function ThemeReader() {
      const { theme } = useTheme();
      return React.createElement("span", { "data-theme": theme }, theme);
    }

    const html = renderToStaticMarkup(
      React.createElement(
        ThemeProvider,
        { initialTheme: "dark", children: React.createElement(ThemeReader) },
      ),
    );

    expect(html).toContain('data-theme="dark"');
  });

  it("parses theme preference from raw Cookie header strings", () => {
    expect(readCookieTheme("session=abc; festita_theme=dark; other=1")).toBe("dark");
    expect(readCookieTheme("festita_theme=light")).toBe("light");
    expect(readCookieTheme("festita_theme=invalid")).toBeNull();
    expect(readCookieTheme("")).toBeNull();
    expect(readCookieTheme(undefined)).toBeNull();
  });
});
