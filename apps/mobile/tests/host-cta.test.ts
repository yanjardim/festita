import { beforeEach, describe, expect, it, vi } from "vitest";

const { store, secureStore } = vi.hoisted(() => {
  const store = new Map<string, string>();
  const secureStore = {
    getItemAsync: vi.fn(async (key: string) => store.get(key) ?? null),
    setItemAsync: vi.fn(async (key: string, value: string) => {
      store.set(key, value);
    }),
  };
  return { store, secureStore };
});

vi.mock("expo-secure-store", () => secureStore);

import { HOST_CTA_STORAGE_KEY } from "@festita/shared";
import {
  dismissMobileHostCta,
  readMobileHostCtaDismissedAt,
  resetMobileHostCtaMemoryForTests,
} from "../lib/host-cta";

const NOW = Date.parse("2026-12-08T12:00:00.000Z");

beforeEach(() => {
  store.clear();
  secureStore.getItemAsync.mockClear();
  secureStore.setItemAsync.mockClear();
  resetMobileHostCtaMemoryForTests();
});

describe("mobile host CTA dismissal", () => {
  it("has no dismissal on a fresh device", async () => {
    expect(await readMobileHostCtaDismissedAt()).toBeNull();
  });

  it("persists a dismissal on the device", async () => {
    await dismissMobileHostCta(NOW);
    expect(store.get(HOST_CTA_STORAGE_KEY)).toBe(String(NOW));
    resetMobileHostCtaMemoryForTests();
    expect(await readMobileHostCtaDismissedAt()).toBe(NOW);
  });

  it("falls back to memory when device storage fails", async () => {
    secureStore.setItemAsync.mockRejectedValueOnce(new Error("keychain unavailable"));
    secureStore.getItemAsync.mockRejectedValueOnce(new Error("keychain unavailable"));
    await expect(dismissMobileHostCta(NOW)).resolves.toBeUndefined();
    expect(await readMobileHostCtaDismissedAt()).toBe(NOW);
  });
});
