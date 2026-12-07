import * as React from "react";
import {
  HeadContent,
  Link,
  Outlet,
  Scripts,
  createRootRouteWithContext,
  useRouterState,
} from "@tanstack/react-router";
import { createIsomorphicFn } from "@tanstack/react-start";
import { getCookie, getRequestHeader, getRequestHost, getRequestProtocol } from "@tanstack/react-start/server";
import { QueryClientProvider, type QueryClient } from "@tanstack/react-query";
import type { AuthUser } from "@festita/shared";
import { useFestitaLocale, useTranslation, type SupportedLocale } from "@festita/i18n";
import appCss from "@/styles/app.css?url";
import plusJakartaLatinUrl from "@fontsource-variable/plus-jakarta-sans/files/plus-jakarta-sans-latin-wght-normal.woff2?url";
import plusJakartaLatinExtUrl from "@fontsource-variable/plus-jakarta-sans/files/plus-jakarta-sans-latin-ext-wght-normal.woff2?url";
import { Header } from "@/components/Header";
import { MobileBottomNav, isFullScreenChatPath } from "@/components/MobileBottomNav";
import { FestitaLogo } from "@/components/FestitaLogo";
import { getBrowserPublicApiUrl, getPublicApiUrl } from "@/lib/api";
import { MediaOriginProvider, deriveMediaOriginFromRequest } from "@/lib/media";
import { AuthProvider, SESSION_COOKIE_NAMES, hasSessionCookieInHeader } from "@/lib/auth";
import { LOCALE_COOKIE_NAME, WebI18nProvider, parseLocaleCookie, readClientLocale } from "@/lib/i18n";
import {
  LOCATION_COOKIE_NAME,
  UserLocationProvider,
  parseLocationCookie,
  readClientLocationCookie,
  type InitialLocationSnapshot,
} from "@/lib/location";
import { buildSeoHead } from "@/lib/seo";
import {
  THEME_INIT_SCRIPT,
  THEME_STORAGE_KEY,
  ThemeProvider,
  parseTheme,
  readClientTheme,
  useTheme,
  type Theme,
} from "@/lib/theme";

const DEFAULT_TITLE = "Festita — Eventos perto de você hoje e no fim de semana";
const DEFAULT_DESCRIPTION =
  "Descubra shows, jantares, festas em casa e corridas abertos perto de você. Veja quem vai, confirme presença em dois toques e receba o endereço.";

const SSR_AUTH_TIMEOUT_MS = 1500;

const getInitialTheme = createIsomorphicFn()
  .server((): Theme => parseTheme(getCookie(THEME_STORAGE_KEY)) ?? "light")
  .client((): Theme => readClientTheme());

const getInitialLocale = createIsomorphicFn()
  .server((): SupportedLocale => parseLocaleCookie(getCookie(LOCALE_COOKIE_NAME)))
  .client((): SupportedLocale => readClientLocale());

const getInitialLocation = createIsomorphicFn()
  .server((): InitialLocationSnapshot | null => parseLocationCookie(getCookie(LOCATION_COOKIE_NAME)))
  .client((): InitialLocationSnapshot | null => readClientLocationCookie());

const getInitialMediaOrigin = createIsomorphicFn()
  .server((): string => deriveMediaOriginFromRequest(getRequestHost(), getRequestProtocol()))
  .client((): string => getBrowserPublicApiUrl().replace(/\/+$/, ""));

interface InitialAuthState {
  initialUser: AuthUser | null;
  hasSessionCookie: boolean;
}

/**
 * Resolves the signed-in user during SSR by forwarding the visitor's session cookie to the API.
 * Anonymous visitors (and crawlers) never trigger a network call; failures fail open to `null`.
 */
const getInitialAuth = createIsomorphicFn()
  .server(async (): Promise<InitialAuthState> => {
    const cookieHeader = getRequestHeader("cookie") ?? "";
    const hasSessionCookie = hasSessionCookieInHeader(cookieHeader);
    const hasApiSessionCookie = SESSION_COOKIE_NAMES.some((name) => Boolean(getCookie(name)));
    if (!hasApiSessionCookie) {
      return { initialUser: null, hasSessionCookie };
    }
    try {
      const res = await fetch(`${getPublicApiUrl().replace(/\/+$/, "")}/api/v1/auth/me`, {
        headers: { cookie: cookieHeader, accept: "application/json" },
        signal: AbortSignal.timeout(SSR_AUTH_TIMEOUT_MS),
      });
      if (!res.ok) return { initialUser: null, hasSessionCookie };
      const body = (await res.json()) as { user?: AuthUser | null };
      return { initialUser: body.user ?? null, hasSessionCookie };
    } catch {
      return { initialUser: null, hasSessionCookie };
    }
  })
  // The root loader only runs on the server for the first request (staleTime: Infinity);
  // if it ever re-runs on the client, stay unresolved and let AuthProvider verify.
  .client(async (): Promise<InitialAuthState> => ({ initialUser: null, hasSessionCookie: true }));

export interface RouterContext {
  queryClient: QueryClient;
}

export const Route = createRootRouteWithContext<RouterContext>()({
  loader: async () => {
    const auth = await getInitialAuth();
    return {
      initialTheme: getInitialTheme(),
      initialLocale: getInitialLocale(),
      initialLocation: getInitialLocation(),
      initialMediaOrigin: getInitialMediaOrigin(),
      initialUser: auth.initialUser,
      hasSessionCookie: auth.hasSessionCookie,
    };
  },
  staleTime: Infinity,
  head: ({ loaderData }) => {
    const seo = buildSeoHead({
      title: DEFAULT_TITLE,
      description: DEFAULT_DESCRIPTION,
      image: "/og-default.png",
      imageAlt: "Festita — eventos perto de você",
      locale: loaderData?.initialLocale ?? "pt-BR",
    });
    return {
      meta: [
        { charSet: "utf-8" },
        { name: "viewport", content: "width=device-width, initial-scale=1, viewport-fit=cover" },
        { name: "theme-color", content: "#0B1F1E" },
        { name: "application-name", content: "Festita" },
        ...seo.meta,
        { property: "og:image:width", content: "1200" },
        { property: "og:image:height", content: "630" },
      ],
      links: [
        { rel: "icon", type: "image/svg+xml", href: "/favicon.svg" },
        { rel: "apple-touch-icon", href: "/apple-touch-icon.png" },
        // Preload the only two font subsets we serve so they beat first paint (font-display: optional).
        {
          rel: "preload",
          as: "font",
          type: "font/woff2",
          href: plusJakartaLatinUrl,
          crossOrigin: "anonymous",
        },
        {
          rel: "preload",
          as: "font",
          type: "font/woff2",
          href: plusJakartaLatinExtUrl,
          crossOrigin: "anonymous",
        },
        { rel: "stylesheet", href: appCss },
      ],
    };
  },
  component: RootLayout,
});

const FOOTER_LABELS: Record<
  SupportedLocale,
  {
    explore: string;
    eventsAll: string;
    eventsSaoPaulo: string;
    eventsWeekend: string;
    company: string;
    about: string;
    privacy: string;
    terms: string;
  }
> = {
  "pt-BR": {
    explore: "Explorar",
    eventsAll: "Todos os eventos",
    eventsSaoPaulo: "Eventos em São Paulo",
    eventsWeekend: "Eventos no fim de semana",
    company: "Festita",
    about: "Sobre",
    privacy: "Privacidade",
    terms: "Termos de uso",
  },
  en: {
    explore: "Explore",
    eventsAll: "All events",
    eventsSaoPaulo: "Events in São Paulo",
    eventsWeekend: "Events this weekend",
    company: "Festita",
    about: "About",
    privacy: "Privacy",
    terms: "Terms of use",
  },
};

const FOOTER_LINK =
  "transition-colors hover:text-white focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white";

function Footer() {
  const { t } = useTranslation();
  const { locale } = useFestitaLocale();
  const labels = FOOTER_LABELS[locale] ?? FOOTER_LABELS["pt-BR"];
  const year = new Date().getFullYear();
  const pathname = useRouterState({ select: (s) => s.location.pathname });
  if (isFullScreenChatPath(pathname)) return null;
  return (
    <footer className="bg-[var(--stage)] pb-[calc(4.5rem+env(safe-area-inset-bottom))] text-[var(--stage-foreground)] md:pb-0">
      <div className="mx-auto flex max-w-[1440px] flex-col gap-6 px-4 py-7 sm:px-6 md:flex-row md:items-start md:justify-between md:py-10">
        <div>
          <FestitaLogo onDark />
          <p className="mt-2 max-w-sm text-xs leading-relaxed text-[var(--stage-muted)]">
            {t("footer.copyright", { year })}
          </p>
        </div>
        <nav
          aria-label={labels.explore}
          className="grid grid-cols-2 gap-x-8 gap-y-5 text-xs font-semibold text-[var(--stage-muted)] sm:grid-cols-2 md:gap-x-14"
        >
          <div>
            <p className="mb-2.5 text-[11px] font-bold uppercase tracking-wider text-[var(--stage-foreground)]">
              {labels.explore}
            </p>
            <ul className="flex flex-col gap-2">
              <li>
                <Link to="/discover" className={FOOTER_LINK}>
                  {t("common.discover")}
                </Link>
              </li>
              <li>
                <Link to="/eventos" className={FOOTER_LINK}>
                  {labels.eventsAll}
                </Link>
              </li>
              <li>
                <Link to="/eventos/$segment" params={{ segment: "sao-paulo" }} className={FOOTER_LINK}>
                  {labels.eventsSaoPaulo}
                </Link>
              </li>
              <li>
                <Link
                  to="/eventos/$segment"
                  params={{ segment: "fim-de-semana" }}
                  className={FOOTER_LINK}
                >
                  {labels.eventsWeekend}
                </Link>
              </li>
            </ul>
          </div>
          <div>
            <p className="mb-2.5 text-[11px] font-bold uppercase tracking-wider text-[var(--stage-foreground)]">
              {labels.company}
            </p>
            <ul className="flex flex-col gap-2">
              <li>
                <Link to="/create" className={FOOTER_LINK}>
                  {t("footer.hostAnEvent")}
                </Link>
              </li>
              <li>
                <Link to="/sobre" className={FOOTER_LINK}>
                  {labels.about}
                </Link>
              </li>
              <li>
                <Link to="/privacidade" className={FOOTER_LINK}>
                  {labels.privacy}
                </Link>
              </li>
              <li>
                <Link to="/termos" className={FOOTER_LINK}>
                  {labels.terms}
                </Link>
              </li>
            </ul>
          </div>
        </nav>
      </div>
    </footer>
  );
}

function RootDocument({ queryClient }: { queryClient: QueryClient }) {
  const { theme } = useTheme();
  const { initialLocale, initialLocation, initialMediaOrigin, initialUser, hasSessionCookie } =
    Route.useLoaderData();
  return (
    <html
      lang={initialLocale}
      className={theme === "dark" ? "dark" : undefined}
      suppressHydrationWarning
    >
      <head>
        <script dangerouslySetInnerHTML={{ __html: THEME_INIT_SCRIPT }} />
        <HeadContent />
      </head>
      <body className="min-h-screen bg-[var(--background)] text-[var(--foreground)]">
        <MediaOriginProvider origin={initialMediaOrigin}>
          <QueryClientProvider client={queryClient}>
            <WebI18nProvider initialLocale={initialLocale}>
              <AuthProvider
                initialUser={initialUser}
                initialAuthResolved={!hasSessionCookie || Boolean(initialUser)}
              >
                <UserLocationProvider initialLocation={initialLocation}>
                  <div className="flex min-h-screen flex-col bg-[var(--background)]">
                    <Header />
                    <main className="flex-1">
                      <Outlet />
                    </main>
                    {/* On mobile the footer pads itself so its links clear the fixed bottom nav. */}
                    <Footer />
                    <MobileBottomNav />
                  </div>
                </UserLocationProvider>
              </AuthProvider>
            </WebI18nProvider>
          </QueryClientProvider>
        </MediaOriginProvider>
        <Scripts />
      </body>
    </html>
  );
}

function RootLayout() {
  const { queryClient } = Route.useRouteContext();
  const { initialTheme } = Route.useLoaderData();
  return (
    <ThemeProvider initialTheme={initialTheme}>
      <RootDocument queryClient={queryClient} />
    </ThemeProvider>
  );
}
