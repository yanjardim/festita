import { FestitaClient, type TokenStore } from "@festita/api-client";

const SESSION_TOKEN_KEY = "festita_ba_token";
const LEGACY_ACCESS_KEY = "festita_access_token";
const LEGACY_REFRESH_KEY = "festita_refresh_token";
const ANON_ID_KEY = "festita_anon_id";

/** Cookie mirrored from `localStorage` so SSR loaders send the same `x-festita-anon-id` as the browser. */
export const ANON_ID_COOKIE_NAME = "festita_anon_id";
const ANON_ID_COOKIE_MAX_AGE = 60 * 60 * 24 * 365;

let syncedAnonCookieId: string | null = null;

function mirrorAnonIdCookie(id: string): void {
  if (syncedAnonCookieId === id || typeof document === "undefined") return;
  try {
    const match = document.cookie.match(new RegExp(`(?:^|;\\s*)${ANON_ID_COOKIE_NAME}=([^;]*)`));
    if (match?.[1] !== encodeURIComponent(id)) {
      document.cookie = `${ANON_ID_COOKIE_NAME}=${encodeURIComponent(id)}; path=/; max-age=${ANON_ID_COOKIE_MAX_AGE}; samesite=lax`;
    }
    syncedAnonCookieId = id;
  } catch {
    // Ignore cookie write failures
  }
}

function getOrCreateBrowserAnonId(): string | null {
  if (typeof window === "undefined") return null;
  try {
    let existing = window.localStorage.getItem(ANON_ID_KEY);
    if (!existing || existing.length < 6) {
      const rand =
        typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
          ? crypto.randomUUID().replace(/-/g, "")
          : `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 12)}`;
      existing = `web_${rand}`;
      window.localStorage.setItem(ANON_ID_KEY, existing);
    }
    mirrorAnonIdCookie(existing);
    return existing;
  } catch {
    return null;
  }
}

export function getPublicApiUrl(): string {
  if (typeof window !== "undefined") {
    const configured = import.meta.env.VITE_PUBLIC_API_URL as string | undefined;
    if (configured && configured.trim().length > 0) return configured;
    return `${window.location.protocol}//${window.location.hostname}:4000`;
  }
  return (
    process.env.API_INTERNAL_URL ||
    process.env.VITE_PUBLIC_API_URL ||
    "http://127.0.0.1:4000"
  );
}

/**
 * Browser-facing API origin, used for URLs rendered into markup (e.g. poster `<img src>`).
 * Unlike `getPublicApiUrl()`, the server branch never uses `API_INTERNAL_URL`, so SSR markup
 * matches the client on hydration and posters don't re-download/flash on refresh.
 */
export function getBrowserPublicApiUrl(): string {
  const configured = import.meta.env.VITE_PUBLIC_API_URL as string | undefined;
  if (configured && configured.trim().length > 0) return configured;
  if (typeof window !== "undefined") {
    return `${window.location.protocol}//${window.location.hostname}:4000`;
  }
  return process.env.PUBLIC_API_URL || process.env.VITE_PUBLIC_API_URL || "http://localhost:4000";
}

export function resolveMediaUrl(url: string | null | undefined): string | null {
  if (!url) return null;
  if (url.startsWith("/")) {
    return `${getBrowserPublicApiUrl().replace(/\/+$/, "")}${url}`;
  }
  return url;
}

export const browserTokenStore: TokenStore = {
  getAccessToken: () => {
    if (typeof window === "undefined") return null;
    return window.localStorage.getItem(SESSION_TOKEN_KEY);
  },
  setTokens: (access) => {
    if (typeof window === "undefined") return;
    window.localStorage.setItem(SESSION_TOKEN_KEY, access);
  },
  clearTokens: () => {
    if (typeof window === "undefined") return;
    window.localStorage.removeItem(SESSION_TOKEN_KEY);
    window.localStorage.removeItem(LEGACY_ACCESS_KEY);
    window.localStorage.removeItem(LEGACY_REFRESH_KEY);
  },
};

let cachedClient: FestitaClient | null = null;

/** Server-side client for SSR loaders; forwards the visitor's anon id (from the cookie) like the browser does. */
export function getServerApiClient(opts?: { anonId?: string | null }): FestitaClient {
  return new FestitaClient({
    baseUrl: getPublicApiUrl(),
    getAnonId: () => opts?.anonId ?? null,
  });
}

export function getApiClient(): FestitaClient {
  if (typeof window === "undefined") {
    return new FestitaClient({ baseUrl: getPublicApiUrl() });
  }
  if (!cachedClient) {
    cachedClient = new FestitaClient({
      baseUrl: getPublicApiUrl(),
      tokenStore: browserTokenStore,
      credentials: "include",
      getAnonId: getOrCreateBrowserAnonId,
    });
  }
  return cachedClient;
}
