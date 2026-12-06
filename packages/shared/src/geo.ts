const EARTH_RADIUS_KM = 6371;
const KM_TO_MILES = 0.621371192;

export type DistanceUnit = "km" | "mi";

export interface GeoCoordinates {
  latitude: number;
  longitude: number;
}

const IMPERIAL_REGIONS = new Set(["US", "GB", "UK", "LR", "MM", "PR", "VI", "GU", "AS", "MP"]);

const IMPERIAL_TIMEZONE_EXACT = new Set([
  "America/New_York",
  "America/Chicago",
  "America/Denver",
  "America/Los_Angeles",
  "America/Phoenix",
  "America/Anchorage",
  "America/Adak",
  "America/Detroit",
  "America/Boise",
  "America/Juneau",
  "America/Sitka",
  "America/Metlakatla",
  "America/Yakutat",
  "America/Nome",
  "America/Menominee",
  "Pacific/Honolulu",
  "Europe/London",
  "Europe/Belfast",
  "Africa/Monrovia",
  "Asia/Yangon",
  "Asia/Rangoon",
]);

const IMPERIAL_TIMEZONE_PREFIXES = [
  "America/Indiana/",
  "America/Kentucky/",
  "America/North_Dakota/",
  "US/",
];

function extractRegionFromLocale(tag: string | null | undefined): string | null {
  if (!tag) return null;
  const trimmed = tag.trim();
  if (!trimmed) return null;

  try {
    if (typeof Intl !== "undefined" && typeof Intl.Locale === "function") {
      const parsed = new Intl.Locale(trimmed.replace(/_/g, "-"));
      if (parsed.region) return parsed.region.toUpperCase();
    }
  } catch {
    // Fallback to regex parsing below
  }

  const parts = trimmed.replace(/_/g, "-").split("-");
  for (let i = 1; i < parts.length; i += 1) {
    const part = parts[i];
    if (part && /^[A-Za-z]{2}$/.test(part)) {
      return part.toUpperCase();
    }
  }
  return null;
}

function isImperialTimeZone(timeZone: string | null | undefined): boolean {
  if (!timeZone) return false;
  if (IMPERIAL_TIMEZONE_EXACT.has(timeZone)) return true;
  return IMPERIAL_TIMEZONE_PREFIXES.some((prefix) => timeZone.startsWith(prefix));
}

export function kmToMiles(km: number): number {
  return km * KM_TO_MILES;
}

/**
 * Infers whether the user's computer or phone uses miles or kilometers
 * from system/browser locale tags and timezone.
 */
export function detectPreferredDistanceUnit(options?: {
  locales?: readonly string[];
  timeZone?: string | null;
}): DistanceUnit {
  const candidates: string[] = [];

  if (options?.locales) {
    candidates.push(...options.locales);
  } else {
    if (typeof navigator !== "undefined") {
      if (Array.isArray(navigator.languages)) {
        candidates.push(...navigator.languages);
      }
      if (typeof navigator.language === "string") {
        candidates.push(navigator.language);
      }
    }
    if (typeof Intl !== "undefined" && typeof Intl.DateTimeFormat === "function") {
      try {
        const resolved = Intl.DateTimeFormat().resolvedOptions();
        if (resolved.locale) candidates.push(resolved.locale);
      } catch {
        // ignore
      }
    }
  }

  for (const tag of candidates) {
    const region = extractRegionFromLocale(tag);
    if (region) {
      return IMPERIAL_REGIONS.has(region) ? "mi" : "km";
    }
  }

  let tz = options?.timeZone;
  if (tz === undefined && typeof Intl !== "undefined" && typeof Intl.DateTimeFormat === "function") {
    try {
      tz = Intl.DateTimeFormat().resolvedOptions().timeZone;
    } catch {
      tz = null;
    }
  }

  return isImperialTimeZone(tz) ? "mi" : "km";
}

/**
 * Computes event distance in km strictly from the user's device coordinates.
 * Returns null when device coordinates are unavailable so viewport-center distances
 * are never misrepresented as distance from the user.
 */
export function resolveEventDistanceKm(
  event: { latitude: number; longitude: number },
  userCoords: GeoCoordinates | null | undefined,
): number | null {
  if (
    !userCoords ||
    !Number.isFinite(userCoords.latitude) ||
    !Number.isFinite(userCoords.longitude) ||
    !Number.isFinite(event.latitude) ||
    !Number.isFinite(event.longitude)
  ) {
    return null;
  }
  return haversineKm(userCoords.latitude, userCoords.longitude, event.latitude, event.longitude);
}

function toRad(deg: number): number {
  return (deg * Math.PI) / 180;
}

const round4 = (n: number) => Math.round(n * 10000) / 10000;
const clamp = (n: number, min: number, max: number) => Math.min(max, Math.max(min, n));

export function haversineKm(lat1: number, lng1: number, lat2: number, lng2: number): number {
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) * Math.sin(dLng / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return Math.round(EARTH_RADIUS_KM * c * 100) / 100;
}

export interface GeoBounds {
  north: number;
  south: number;
  east: number;
  west: number;
}

export function boundingBoxFromCenter(lat: number, lng: number, radiusKm: number): GeoBounds {
  const latDelta = radiusKm / 111.32;
  const cosLat = Math.max(Math.cos(toRad(lat)), 0.01);
  const lngDelta = radiusKm / (111.32 * cosLat);
  return {
    north: Math.min(90, lat + latDelta),
    south: Math.max(-90, lat - latDelta),
    east: lng + lngDelta,
    west: lng - lngDelta,
  };
}

export function isPointInBounds(lat: number, lng: number, bounds: GeoBounds): boolean {
  if (lat < bounds.south || lat > bounds.north) return false;
  if (bounds.west <= bounds.east) {
    return lng >= bounds.west && lng <= bounds.east;
  }
  // Handles anti-meridian wrap (e.g. Pacific viewports where west > east)
  return lng >= bounds.west || lng <= bounds.east;
}

/**
 * Masks exact coordinates to ~550m precision for reveal-on-RSVP privacy.
 */
export function roundApproximateCoords(lat: number, lng: number): { latitude: number; longitude: number } {
  return {
    latitude: Math.round(lat * 200) / 200,
    longitude: Math.round(lng * 200) / 200,
  };
}

/**
 * Clamps and quantizes raw map viewport bounds to 4 decimal places (~11m precision)
 * so viewport queries produce stable cache keys and reject degenerate 0x0 containers.
 */
export function normalizeGeoBounds(raw: GeoBounds): GeoBounds | null {
  if (
    !Number.isFinite(raw.north) ||
    !Number.isFinite(raw.south) ||
    !Number.isFinite(raw.east) ||
    !Number.isFinite(raw.west)
  ) {
    return null;
  }

  const north = round4(clamp(raw.north, -90, 90));
  const south = round4(clamp(raw.south, -90, 90));
  if (north <= south) return null;

  const lngSpan = raw.east - raw.west;
  let west: number;
  let east: number;
  if (lngSpan >= 359.9) {
    west = -180;
    east = 180;
  } else {
    west = round4(clamp(raw.west, -180, 180));
    east = round4(clamp(raw.east, -180, 180));
  }

  if (Math.abs(east - west) < 0.0001) return null;
  return { north, south, east, west };
}

/**
 * Returns true when viewport bounds moved meaningfully (>2% of viewport span or >= 0.0005 deg)
 * to prevent duplicate network requests from minor layout / resize jitter.
 */
export function haveGeoBoundsChanged(prev: GeoBounds | null, next: GeoBounds): boolean {
  if (!prev) return true;
  const latSpan = Math.max(Math.abs(next.north - next.south), 0.001);
  const lngSpan = Math.max(Math.abs(next.east - next.west), 0.001);
  const latThreshold = Math.max(latSpan * 0.02, 0.0005);
  const lngThreshold = Math.max(lngSpan * 0.02, 0.0005);

  return (
    Math.abs(prev.north - next.north) >= latThreshold ||
    Math.abs(prev.south - next.south) >= latThreshold ||
    Math.abs(prev.east - next.east) >= lngThreshold ||
    Math.abs(prev.west - next.west) >= lngThreshold
  );
}

/**
 * Converts a React Native Maps Region into normalized north/south/east/west GeoBounds.
 */
export function regionToGeoBounds(region: {
  latitude: number;
  longitude: number;
  latitudeDelta: number;
  longitudeDelta: number;
}): GeoBounds | null {
  if (
    !Number.isFinite(region.latitude) ||
    !Number.isFinite(region.longitude) ||
    !Number.isFinite(region.latitudeDelta) ||
    !Number.isFinite(region.longitudeDelta) ||
    region.latitudeDelta <= 0 ||
    region.longitudeDelta <= 0
  ) {
    return null;
  }
  return normalizeGeoBounds({
    north: region.latitude + region.latitudeDelta / 2,
    south: region.latitude - region.latitudeDelta / 2,
    east: region.longitude + region.longitudeDelta / 2,
    west: region.longitude - region.longitudeDelta / 2,
  });
}

export interface ClusterablePoint {
  id: string;
  latitude: number;
  longitude: number;
  friendsGoing?: readonly unknown[];
}

export type MapClusterItem<T extends ClusterablePoint> =
  | {
      type: "event";
      id: string;
      event: T;
      latitude: number;
      longitude: number;
    }
  | {
      type: "cluster";
      id: string;
      events: T[];
      count: number;
      latitude: number;
      longitude: number;
      bounds: GeoBounds;
      hasFriends: boolean;
    };

/**
 * Fast viewport-aware grid clustering shared across Web and Mobile maps so overlapping
 * pins collapse cleanly into Airbnb-style cluster pills when zoomed out and split cleanly
 * into individual interactive pins as the user zooms in.
 */
export function clusterMapEvents<T extends ClusterablePoint>(
  events: readonly T[],
  bounds: GeoBounds | null,
  options?: {
    cellRatio?: number;
    minZoomSpanDeg?: number;
    keepUnclusteredId?: string | null;
  },
): MapClusterItem<T>[] {
  if (events.length === 0) return [];
  const cellRatio = options?.cellRatio ?? 0.085;
  const minZoomSpanDeg = options?.minZoomSpanDeg ?? 0.015;
  const keepUnclusteredId = options?.keepUnclusteredId ?? null;

  if (!bounds || events.length <= 1) {
    return events.map((event) => ({
      type: "event",
      id: event.id,
      event,
      latitude: event.latitude,
      longitude: event.longitude,
    }));
  }

  const latSpan = Math.abs(bounds.north - bounds.south);
  const lngSpan =
    bounds.west <= bounds.east
      ? Math.abs(bounds.east - bounds.west)
      : 360 - bounds.west + bounds.east;

  if (latSpan <= minZoomSpanDeg || lngSpan <= minZoomSpanDeg) {
    return events.map((event) => ({
      type: "event",
      id: event.id,
      event,
      latitude: event.latitude,
      longitude: event.longitude,
    }));
  }

  const latCell = Math.max(latSpan * cellRatio, 0.002);
  const lngCell = Math.max(lngSpan * cellRatio, 0.002);

  const buckets = new Map<string, T[]>();
  const pinnedOut: T[] = [];

  for (const evt of events) {
    if (keepUnclusteredId && evt.id === keepUnclusteredId) {
      pinnedOut.push(evt);
      continue;
    }
    const row = Math.floor(evt.latitude / latCell);
    const col = Math.floor(evt.longitude / lngCell);
    const key = `${row}:${col}`;
    const list = buckets.get(key);
    if (list) {
      list.push(evt);
    } else {
      buckets.set(key, [evt]);
    }
  }

  const result: MapClusterItem<T>[] = [];

  for (const evt of pinnedOut) {
    result.push({
      type: "event",
      id: evt.id,
      event: evt,
      latitude: evt.latitude,
      longitude: evt.longitude,
    });
  }

  for (const group of buckets.values()) {
    if (group.length === 1) {
      const evt = group[0]!;
      result.push({
        type: "event",
        id: evt.id,
        event: evt,
        latitude: evt.latitude,
        longitude: evt.longitude,
      });
      continue;
    }

    let latSum = 0;
    let lngSum = 0;
    let north = -90;
    let south = 90;
    let east = -180;
    let west = 180;
    let hasFriends = false;

    for (const evt of group) {
      latSum += evt.latitude;
      lngSum += evt.longitude;
      if (evt.latitude > north) north = evt.latitude;
      if (evt.latitude < south) south = evt.latitude;
      if (evt.longitude > east) east = evt.longitude;
      if (evt.longitude < west) west = evt.longitude;
      if (evt.friendsGoing && evt.friendsGoing.length > 0) hasFriends = true;
    }

    const ids = group
      .map((e) => e.id)
      .sort()
      .join(",");

    result.push({
      type: "cluster",
      id: `cluster:${ids}`,
      events: group,
      count: group.length,
      latitude: latSum / group.length,
      longitude: lngSum / group.length,
      bounds: { north, south, east, west },
      hasFriends,
    });
  }

  return result;
}
