import { describe, expect, it } from "vitest";
import {
  HOST_CTA_DISMISS_MS,
  getHostCtaVisibility,
  isEventHostOrCohost,
  isHostCtaDismissed,
} from "@festita/shared";
import {
  HOST_CTA_STORAGE_KEY,
  dismissHostCta,
  readHostCtaDismissedAt,
} from "@/lib/host-cta";

const NOW = Date.parse("2026-12-08T12:00:00.000Z");

function makeEvent(overrides: Partial<Parameters<typeof isEventHostOrCohost>[0]> = {}) {
  return {
    canManage: false,
    host: { id: "usr_host" },
    cohosts: [{ id: "usr_cohost" }],
    ...overrides,
  };
}

function memoryStorage(): Storage {
  const data = new Map<string, string>();
  return {
    get length() {
      return data.size;
    },
    clear: () => data.clear(),
    getItem: (key) => data.get(key) ?? null,
    key: (index) => Array.from(data.keys())[index] ?? null,
    removeItem: (key) => void data.delete(key),
    setItem: (key, value) => void data.set(key, String(value)),
  };
}

function throwingStorage(): Storage {
  const fail = () => {
    throw new Error("SecurityError: storage disabled");
  };
  return {
    length: 0,
    clear: fail,
    getItem: fail,
    key: fail,
    removeItem: fail,
    setItem: fail,
  };
}

describe("host CTA visibility", () => {
  it("shows the RSVP confirmation prompt to a guest who just RSVPed", () => {
    const v = getHostCtaVisibility({
      event: makeEvent(),
      viewerId: null,
      justRsvped: true,
      dismissedAt: null,
      now: NOW,
    });
    expect(v.rsvpConfirmation).toBe(true);
  });

  it("does not repeat the footer prompt while the RSVP prompt is on screen", () => {
    const v = getHostCtaVisibility({
      event: makeEvent(),
      viewerId: "usr_guest",
      justRsvped: true,
      dismissedAt: null,
      now: NOW,
    });
    expect(v.footer).toBe(false);
  });

  it("shows only the quiet footer prompt to a visitor who has not RSVPed", () => {
    const v = getHostCtaVisibility({
      event: makeEvent(),
      viewerId: null,
      justRsvped: false,
      dismissedAt: null,
      now: NOW,
    });
    expect(v).toEqual({ rsvpConfirmation: false, footer: true });
  });

  it("never shows either prompt to the host", () => {
    const v = getHostCtaVisibility({
      event: makeEvent(),
      viewerId: "usr_host",
      justRsvped: true,
      dismissedAt: null,
      now: NOW,
    });
    expect(v).toEqual({ rsvpConfirmation: false, footer: false });
  });

  it("never shows either prompt to a co-host", () => {
    const v = getHostCtaVisibility({
      event: makeEvent(),
      viewerId: "usr_cohost",
      justRsvped: true,
      dismissedAt: null,
      now: NOW,
    });
    expect(v).toEqual({ rsvpConfirmation: false, footer: false });
  });

  it("hides both prompts from anyone who can manage the event", () => {
    const v = getHostCtaVisibility({
      event: makeEvent({ canManage: true }),
      viewerId: "usr_community_admin",
      justRsvped: true,
      dismissedAt: null,
      now: NOW,
    });
    expect(v).toEqual({ rsvpConfirmation: false, footer: false });
  });

  it("hides both prompts for 30 days after a dismissal", () => {
    const dismissedAt = NOW - (HOST_CTA_DISMISS_MS - 60_000);
    const v = getHostCtaVisibility({
      event: makeEvent(),
      viewerId: null,
      justRsvped: true,
      dismissedAt,
      now: NOW,
    });
    expect(v).toEqual({ rsvpConfirmation: false, footer: false });
  });

  it("shows the prompts again once the 30-day dismissal has expired", () => {
    expect(isHostCtaDismissed(NOW - HOST_CTA_DISMISS_MS - 1, NOW)).toBe(false);
    expect(HOST_CTA_DISMISS_MS).toBe(30 * 24 * 60 * 60 * 1000);
  });

  it("ignores a dismissal timestamp from the future (clock skew or tampering)", () => {
    expect(isHostCtaDismissed(NOW + 5 * 24 * 60 * 60 * 1000, NOW)).toBe(false);
  });
});

describe("host CTA dismissal storage", () => {
  it("remembers a dismissal in localStorage", () => {
    const storage = memoryStorage();
    dismissHostCta(storage, NOW);
    expect(storage.getItem(HOST_CTA_STORAGE_KEY)).toBe(String(NOW));
    expect(readHostCtaDismissedAt(storage)).toBe(NOW);
  });

  it("reads nothing when no dismissal was stored", () => {
    expect(readHostCtaDismissedAt(memoryStorage())).toBeNull();
  });

  it("treats a garbage value as no dismissal", () => {
    const storage = memoryStorage();
    storage.setItem(HOST_CTA_STORAGE_KEY, "not-a-number");
    expect(readHostCtaDismissedAt(storage)).toBeNull();
  });

  it("does not throw when storage is unavailable", () => {
    const storage = throwingStorage();
    expect(() => dismissHostCta(storage, NOW)).not.toThrow();
    expect(readHostCtaDismissedAt(storage)).toBeNull();
    expect(readHostCtaDismissedAt(null)).toBeNull();
  });
});
