import Constants from "expo-constants";

export function resolveMobileApiUrl(
  envUrl = process.env.EXPO_PUBLIC_API_URL,
  hostUri = Constants.expoConfig?.hostUri,
): string {
  if (envUrl && envUrl.trim().length > 0) {
    return envUrl.replace(/\/+$/, "");
  }
  // When testing on a physical device via Expo dev server, reuse the Metro LAN IP on port 4000
  if (hostUri) {
    const host = hostUri.split(":")[0];
    if (host && host !== "localhost" && host !== "127.0.0.1") {
      return `http://${host}:4000`;
    }
  }
  return "http://localhost:4000";
}

/** Public web app (privacy page, password reset links). */
export function resolveMobileWebUrl(envUrl = process.env.EXPO_PUBLIC_WEB_URL): string {
  return (envUrl && envUrl.trim().length > 0 ? envUrl : "https://festita.com").replace(/\/+$/, "");
}

export function resolveMobileMediaUrl(url: string | null | undefined): string | null {
  if (!url) return null;
  if (url.startsWith("/")) {
    return `${resolveMobileApiUrl().replace(/\/+$/, "")}${url}`;
  }
  return url;
}

export function formatShortDate(iso: string): string {
  const date = new Date(iso);
  return new Intl.DateTimeFormat("en-US", {
    weekday: "short",
    month: "short",
    day: "numeric",
  }).format(date);
}

export function formatTime24(iso: string): string {
  const date = new Date(iso);
  return new Intl.DateTimeFormat("en-US", {
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).format(date);
}
