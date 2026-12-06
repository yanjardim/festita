import * as React from "react";
import {
  HeadContent,
  Link,
  Outlet,
  Scripts,
  createRootRouteWithContext,
} from "@tanstack/react-router";
import { createIsomorphicFn } from "@tanstack/react-start";
import { getCookie } from "@tanstack/react-start/server";
import { QueryClientProvider, type QueryClient } from "@tanstack/react-query";
import { ptBR, useTranslation } from "@festita/i18n";
import appCss from "@/styles/app.css?url";
import { Header } from "@/components/Header";
import { MobileBottomNav } from "@/components/MobileBottomNav";
import { FestitaLogo } from "@/components/FestitaLogo";
import { AuthProvider } from "@/lib/auth";
import { WebI18nProvider } from "@/lib/i18n";
import { UserLocationProvider } from "@/lib/location";
import {
  THEME_INIT_SCRIPT,
  THEME_STORAGE_KEY,
  ThemeProvider,
  parseTheme,
  readClientTheme,
  useTheme,
  type Theme,
} from "@/lib/theme";

const getInitialTheme = createIsomorphicFn()
  .server((): Theme => parseTheme(getCookie(THEME_STORAGE_KEY)) ?? "light")
  .client((): Theme => readClientTheme());

export interface RouterContext {
  queryClient: QueryClient;
}

export const Route = createRootRouteWithContext<RouterContext>()({
  loader: () => ({
    initialTheme: getInitialTheme(),
  }),
  staleTime: Infinity,
  head: () => ({
    meta: [
      { charSet: "utf-8" },
      { name: "viewport", content: "width=device-width, initial-scale=1, viewport-fit=cover" },
      { name: "theme-color", content: "#0B1F1E" },
      { title: ptBR.landing.title },
      {
        name: "description",
        content: ptBR.landing.metaDescription,
      },
      { property: "og:image", content: "/og-default.png" },
    ],
    links: [
      { rel: "icon", type: "image/svg+xml", href: "/favicon.svg" },
      { rel: "apple-touch-icon", href: "/apple-touch-icon.png" },
      { rel: "stylesheet", href: appCss },
      { rel: "preconnect", href: "https://fonts.googleapis.com" },
      { rel: "preconnect", href: "https://fonts.gstatic.com", crossOrigin: "anonymous" },
      {
        rel: "stylesheet",
        href: "https://fonts.googleapis.com/css2?family=Plus+Jakarta+Sans:wght@400;500;600;700;800&display=swap",
      },
    ],
  }),
  component: RootLayout,
});

function Footer() {
  const { t } = useTranslation();
  const year = new Date().getFullYear();
  return (
    <footer className="hidden bg-[var(--stage)] text-[var(--stage-foreground)] md:block">
      <div className="mx-auto flex max-w-[1440px] flex-col items-start justify-between gap-6 px-4 py-10 sm:flex-row sm:items-center sm:px-6">
        <div>
          <FestitaLogo onDark />
          <p className="mt-2 max-w-sm text-xs leading-relaxed text-[var(--stage-muted)]">
            {t("footer.copyright", { year })}
          </p>
        </div>
        <nav className="flex flex-wrap items-center gap-x-6 gap-y-2 text-xs font-semibold text-[var(--stage-muted)]">
          <Link to="/discover" className="transition-colors hover:text-white">
            {t("common.discover")}
          </Link>
          <Link to="/calendar" className="transition-colors hover:text-white">
            {t("common.calendar")}
          </Link>
          <Link to="/friends" className="transition-colors hover:text-white">
            {t("common.friends")}
          </Link>
          <Link to="/create" className="transition-colors hover:text-white">
            {t("footer.hostAnEvent")}
          </Link>
          <Link to="/profile" className="transition-colors hover:text-white">
            {t("common.profileAndSettings")}
          </Link>
        </nav>
      </div>
    </footer>
  );
}

function RootDocument({ queryClient }: { queryClient: QueryClient }) {
  const { theme } = useTheme();
  return (
    <html
      lang="pt-BR"
      className={theme === "dark" ? "dark" : undefined}
      suppressHydrationWarning
    >
      <head>
        <script dangerouslySetInnerHTML={{ __html: THEME_INIT_SCRIPT }} />
        <HeadContent />
      </head>
      <body className="min-h-screen bg-[var(--background)] text-[var(--foreground)]">
        <QueryClientProvider client={queryClient}>
          <WebI18nProvider>
            <AuthProvider>
              <UserLocationProvider>
                <div className="flex min-h-screen flex-col bg-[var(--background)]">
                  <Header />
                  <main className="flex-1 pb-[calc(4.5rem+env(safe-area-inset-bottom))] md:pb-0">
                    <Outlet />
                  </main>
                  <Footer />
                  <MobileBottomNav />
                </div>
              </UserLocationProvider>
            </AuthProvider>
          </WebI18nProvider>
        </QueryClientProvider>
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
