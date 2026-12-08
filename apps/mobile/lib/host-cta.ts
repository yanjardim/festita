import * as SecureStore from "expo-secure-store";
import { HOST_CTA_STORAGE_KEY, parseHostCtaDismissedAt } from "@festita/shared";

// AsyncStorage is not a dependency (Expo Go pins native modules), so the dismissal is kept in
// expo-secure-store like the other small device preferences, with memory as the fallback.
let memoryDismissedAt: number | null = null;

/** When this device last dismissed the "host your own plan" prompt, if it did. */
export async function readMobileHostCtaDismissedAt(): Promise<number | null> {
  try {
    const stored = parseHostCtaDismissedAt(await SecureStore.getItemAsync(HOST_CTA_STORAGE_KEY));
    return stored ?? memoryDismissedAt;
  } catch {
    return memoryDismissedAt;
  }
}

/** Remembers the dismissal for 30 days; storage failures keep it for this session only. */
export async function dismissMobileHostCta(now: number = Date.now()): Promise<void> {
  memoryDismissedAt = now;
  try {
    await SecureStore.setItemAsync(HOST_CTA_STORAGE_KEY, String(now));
  } catch {
    // Kept in memory above.
  }
}

export function resetMobileHostCtaMemoryForTests(): void {
  memoryDismissedAt = null;
}
