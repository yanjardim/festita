import { FestitaClient, type TokenStore } from "@festita/api-client";

const ACCESS_KEY = "festita_access_token";
const REFRESH_KEY = "festita_refresh_token";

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

export const browserTokenStore: TokenStore = {
  getAccessToken: () => {
    if (typeof window === "undefined") return null;
    return window.localStorage.getItem(ACCESS_KEY);
  },
  getRefreshToken: () => {
    if (typeof window === "undefined") return null;
    return window.localStorage.getItem(REFRESH_KEY);
  },
  setTokens: (access, refresh) => {
    if (typeof window === "undefined") return;
    window.localStorage.setItem(ACCESS_KEY, access);
    window.localStorage.setItem(REFRESH_KEY, refresh);
  },
  clearTokens: () => {
    if (typeof window === "undefined") return;
    window.localStorage.removeItem(ACCESS_KEY);
    window.localStorage.removeItem(REFRESH_KEY);
  },
};

let cachedClient: FestitaClient | null = null;

export function getApiClient(): FestitaClient {
  if (typeof window === "undefined") {
    return new FestitaClient({ baseUrl: getPublicApiUrl() });
  }
  if (!cachedClient) {
    cachedClient = new FestitaClient({
      baseUrl: getPublicApiUrl(),
      tokenStore: browserTokenStore,
      credentials: "include",
    });
  }
  return cachedClient;
}
