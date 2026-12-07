import * as Location from "expo-location";
import type { GeoCoordinates } from "@festita/shared";

export const DISTANCE_UNIT_STORAGE_KEY = "festita_distance_unit";

export function formatDistanceKm(km: number | null): string | null {
  if (km === null || Number.isNaN(km)) return null;
  if (km < 1) return `${Math.max(100, Math.round(km * 1000))} m away`;
  return `${km.toFixed(1)} km away`;
}

export async function getLastKnownUserCoords(): Promise<GeoCoordinates | null> {
  try {
    const pos = await Location.getLastKnownPositionAsync();
    if (!pos) return null;
    return {
      latitude: pos.coords.latitude,
      longitude: pos.coords.longitude,
    };
  } catch {
    return null;
  }
}

export async function requestUserCoords(): Promise<GeoCoordinates | null> {
  try {
    const { status } = await Location.requestForegroundPermissionsAsync();
    if (status !== "granted") return null;
    const pos = await Location.getCurrentPositionAsync({
      accuracy: Location.Accuracy.Balanced,
    });
    return {
      latitude: pos.coords.latitude,
      longitude: pos.coords.longitude,
    };
  } catch {
    return null;
  }
}

export type MobileLocationPreference = "gps" | "home";

export interface ResolvableSavedLocation {
  label: string;
  latitude: number;
  longitude: number;
  isApproximate: boolean;
}

export interface ResolvedMobileLocation {
  coords: GeoCoordinates | null;
  source: "gps" | "home" | "ip" | null;
  isApproximate: boolean;
  locationLabel: string | null;
}

/**
 * Picks the location discovery should use. A city the user picked by hand wins over GPS
 * (otherwise a granted GPS permission silently overrides every manual choice); GPS wins
 * again once the user explicitly asks for their current location.
 */
export function resolveMobileLocationSource(input: {
  preference: MobileLocationPreference;
  gpsCoords: GeoCoordinates | null;
  gpsLabel: string | null;
  homeLocation: ResolvableSavedLocation | null;
  ipLocation: ResolvableSavedLocation | null;
  fallbackLabel?: string | null;
}): ResolvedMobileLocation {
  const { preference, gpsCoords, gpsLabel, homeLocation, ipLocation } = input;
  const fromSaved = (
    saved: ResolvableSavedLocation,
    source: "home" | "ip",
  ): ResolvedMobileLocation => ({
    coords: { latitude: saved.latitude, longitude: saved.longitude },
    source,
    isApproximate: source === "ip" ? true : saved.isApproximate,
    locationLabel: saved.label,
  });

  if (preference === "home" && homeLocation) return fromSaved(homeLocation, "home");
  if (gpsCoords) {
    return {
      coords: gpsCoords,
      source: "gps",
      isApproximate: false,
      locationLabel: gpsLabel ?? homeLocation?.label ?? ipLocation?.label ?? null,
    };
  }
  if (homeLocation) return fromSaved(homeLocation, "home");
  if (ipLocation) return fromSaved(ipLocation, "ip");
  return {
    coords: null,
    source: null,
    isApproximate: false,
    locationLabel: input.fallbackLabel ?? null,
  };
}
