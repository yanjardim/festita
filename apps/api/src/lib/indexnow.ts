const INDEXNOW_ENDPOINT = "https://api.indexnow.org/indexnow";
const INDEXNOW_TIMEOUT_MS = 3000;

/** Returns the public https origin for `publicWebUrl`, or null for local/non-https hosts. */
export function resolvePublicIndexNowOrigin(publicWebUrl: string): URL | null {
  let parsed: URL;
  try {
    parsed = new URL(publicWebUrl);
  } catch {
    return null;
  }
  if (parsed.protocol !== "https:") return null;
  const host = parsed.hostname.toLowerCase();
  if (
    host === "localhost" ||
    host.endsWith(".localhost") ||
    host.endsWith(".local") ||
    host === "0.0.0.0" ||
    host === "[::1]" ||
    /^127\./.test(host) ||
    /^10\./.test(host) ||
    /^192\.168\./.test(host) ||
    /^172\.(1[6-9]|2\d|3[01])\./.test(host)
  ) {
    return null;
  }
  return parsed;
}

/**
 * Best-effort IndexNow ping (Bing, Yandex, Seznam, Naver…). Never throws and never
 * blocks the caller for longer than it takes to build the request; network errors,
 * timeouts and non-2xx responses are swallowed.
 */
export async function notifyIndexNow(urls: string[], publicWebUrl: string): Promise<void> {
  try {
    const key = process.env.INDEXNOW_KEY?.trim();
    if (!key) return;
    const origin = resolvePublicIndexNowOrigin(publicWebUrl);
    if (!origin) return;

    const urlList = [...new Set(urls)].filter((u) => {
      try {
        return new URL(u).host === origin.host;
      } catch {
        return false;
      }
    });
    if (urlList.length === 0) return;

    const keyLocation = process.env.INDEXNOW_KEY_LOCATION?.trim();
    await fetch(INDEXNOW_ENDPOINT, {
      method: "POST",
      headers: { "Content-Type": "application/json; charset=utf-8" },
      body: JSON.stringify({
        host: origin.host,
        key,
        ...(keyLocation ? { keyLocation } : {}),
        urlList,
      }),
      signal: AbortSignal.timeout(INDEXNOW_TIMEOUT_MS),
    });
  } catch {
    // Intentionally silent: indexing pings must never affect API behavior.
  }
}
