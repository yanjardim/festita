import * as React from "react";
import { getBrowserPublicApiUrl, resolveMediaUrl } from "./api";

const MediaOriginContext = React.createContext<string | null>(null);

function extractHostname(hostHeader: string): string | null {
  const trimmed = hostHeader.trim();
  if (!trimmed) return null;
  // Bracketed IPv6, e.g. "[::1]:3000"
  if (trimmed.startsWith("[")) {
    const end = trimmed.indexOf("]");
    return end > 0 ? trimmed.slice(0, end + 1) : null;
  }
  const colonIdx = trimmed.lastIndexOf(":");
  return colonIdx > 0 ? trimmed.slice(0, colonIdx) : trimmed;
}

/**
 * Derives the browser-reachable API origin on SSR from the incoming HTTP `Host` / protocol,
 * so accessing the dev/LAN server via e.g. `http://192.168.15.105:3000` renders
 * `http://192.168.15.105:4000/avatars/...` in initial HTML (matching client hydration 100%).
 */
export function deriveMediaOriginFromRequest(
  hostHeader: string | null | undefined,
  protocol: string | null | undefined,
): string {
  const configured =
    (import.meta.env.VITE_PUBLIC_API_URL as string | undefined)?.trim() ||
    (typeof process !== "undefined"
      ? (process.env.PUBLIC_API_URL || process.env.VITE_PUBLIC_API_URL)?.trim()
      : undefined);
  if (configured) {
    return configured.replace(/\/+$/, "");
  }

  const hostname = hostHeader ? extractHostname(hostHeader) : null;
  if (hostname) {
    const cleanProto = protocol?.replace(/:$/, "").trim() || "http";
    return `${cleanProto}://${hostname}:4000`;
  }

  return getBrowserPublicApiUrl().replace(/\/+$/, "");
}

export function MediaOriginProvider({
  origin,
  children,
}: {
  origin: string;
  children: React.ReactNode;
}) {
  return <MediaOriginContext.Provider value={origin}>{children}</MediaOriginContext.Provider>;
}

export function useResolveMediaUrl(url: string | null | undefined): string | null {
  const origin = React.useContext(MediaOriginContext);
  if (!url) return null;
  if (url.startsWith("/")) {
    const base = (origin ?? getBrowserPublicApiUrl()).replace(/\/+$/, "");
    return `${base}${url}`;
  }
  return resolveMediaUrl(url);
}
