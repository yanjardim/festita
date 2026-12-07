import { describe, expect, it, vi } from "vitest";

vi.mock("expo-constants", () => ({
  default: { expoConfig: { hostUri: "192.168.1.42:8081" } },
}));
vi.mock("expo-location", () => ({
  requestForegroundPermissionsAsync: vi.fn(),
  getCurrentPositionAsync: vi.fn(),
  Accuracy: { Balanced: 3 },
}));
vi.mock("expo-calendar", () => ({
  requestCalendarPermissionsAsync: vi.fn(),
  getCalendarsAsync: vi.fn(),
  createEventAsync: vi.fn(),
  EntityTypes: { EVENT: "event" },
}));
vi.mock("react-native", () => ({
  Linking: { openURL: vi.fn() },
  Platform: { OS: "ios" },
}));

import { resolveMobileApiUrl } from "../lib/config";
import { formatDistanceKm, resolveMobileLocationSource } from "../lib/location";
import { buildNativeCalendarPayload } from "../lib/calendar";

describe("@festita/mobile core helpers", () => {
  it("resolves mobile API URL from env override or Metro LAN host", () => {
    expect(resolveMobileApiUrl("https://api.festita.com/", "192.168.1.42:8081")).toBe(
      "https://api.festita.com",
    );
    expect(resolveMobileApiUrl("", "192.168.1.42:8081")).toBe("http://192.168.1.42:4000");
    expect(resolveMobileApiUrl("", "")).toBe("http://localhost:4000");
  });

  it("formats nearby distances cleanly for meters and kilometers", () => {
    expect(formatDistanceKm(null)).toBeNull();
    expect(formatDistanceKm(0.42)).toBe("420 m away");
    expect(formatDistanceKm(3.456)).toBe("3.5 km away");
  });

  it("builds native calendar event payload with default 2-hour duration and 2h reminder", () => {
    const payload = buildNativeCalendarPayload({
      id: "evt_1",
      slug: "rooftop-vinyl",
      title: "Rooftop vinyl",
      startsAt: "2026-12-12T20:00:00.000Z",
      endsAt: null,
      location: "Pinheiros",
      url: "https://festita.com/e/rooftop-vinyl",
    });

    expect(payload.title).toBe("Rooftop vinyl");
    expect(payload.endDate.getTime() - payload.startDate.getTime()).toBe(2 * 60 * 60 * 1000);
    expect(payload.alarms).toEqual([{ relativeOffset: -120 }]);
    expect(payload.notes).toContain("https://festita.com/e/rooftop-vinyl");
  });

  it("prefers a manually picked city over GPS until the user asks for current location", () => {
    const gps = { latitude: -23.55, longitude: -46.63 };
    const home = { label: "Rio de Janeiro", latitude: -22.9, longitude: -43.2, isApproximate: true };
    const base = { gpsCoords: gps, gpsLabel: "São Paulo", homeLocation: home, ipLocation: null };

    const picked = resolveMobileLocationSource({ ...base, preference: "home" });
    expect(picked.source).toBe("home");
    expect(picked.coords).toEqual({ latitude: -22.9, longitude: -43.2 });
    expect(picked.locationLabel).toBe("Rio de Janeiro");

    const live = resolveMobileLocationSource({ ...base, preference: "gps" });
    expect(live.source).toBe("gps");
    expect(live.coords).toEqual(gps);
    expect(live.locationLabel).toBe("São Paulo");

    // Preferring home with no saved home falls back to GPS.
    const noHome = resolveMobileLocationSource({ ...base, homeLocation: null, preference: "home" });
    expect(noHome.source).toBe("gps");
  });
});
