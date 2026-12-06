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
