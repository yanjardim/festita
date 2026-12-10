import { HOST_CTA_STORAGE_KEY, parseHostCtaDismissedAt } from "@festita/shared";

export { HOST_CTA_STORAGE_KEY };

/** The browser's localStorage, or null when it is blocked (private mode, SSR, disabled site data). */
export function getBrowserStorage(): Storage | null {
  try {
    return typeof window !== "undefined" ? window.localStorage : null;
  } catch {
    return null;
  }
}

/** When this device last dismissed the "host your own plan" prompt, if it did. */
export function readHostCtaDismissedAt(storage: Storage | null): number | null {
  if (!storage) return null;
  try {
    return parseHostCtaDismissedAt(storage.getItem(HOST_CTA_STORAGE_KEY));
  } catch {
    return null;
  }
}

/** Remembers the dismissal on this device. Storage failures are ignored. */
export function dismissHostCta(storage: Storage | null, now: number = Date.now()): void {
  if (!storage) return;
  try {
    storage.setItem(HOST_CTA_STORAGE_KEY, String(now));
  } catch {
    // Blocked storage: the prompt simply comes back on the next visit.
  }
}
