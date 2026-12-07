import * as React from "react";
import {
  detectPreferredDistanceUnit,
  type DistanceUnit,
  type GeoCoordinates,
  type GeoPlaceDto,
} from "@festita/shared";
import { getApiClient } from "./api";
import { useAuth } from "./auth";

export type LocationSource = "gps" | "home" | "ip" | null;
export type LocationStatus = "idle" | "locating" | "ready" | "denied" | "insecure" | "unavailable";

export interface SavedHomeLocation {
  label: string;
  latitude: number;
  longitude: number;
  isApproximate: boolean;
}

export const DISTANCE_UNIT_STORAGE_KEY = "festita_distance_unit";
const HOME_LOCATION_STORAGE_KEY = "festita_home_location";
const GPS_CACHE_KEY = "festita_last_coords";
const IP_CACHE_KEY = "festita_ip_location";
const GPS_CACHE_TTL_MS = 15 * 60 * 1000;
const IP_CACHE_TTL_MS = 30 * 60 * 1000;

/** Snapshot of the resolved location, mirrored to a cookie so SSR renders exactly what the client will. */
export interface InitialLocationSnapshot {
  label: string;
  latitude: number;
  longitude: number;
  source: Exclude<LocationSource, null>;
  isApproximate: boolean;
}

export const LOCATION_COOKIE_NAME = "festita_loc";
const LOCATION_COOKIE_MAX_AGE = 60 * 60 * 24 * 30;

function isFiniteNumber(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value);
}

/** Safely decodes + parses a `festita_loc` cookie value; returns null for anything malformed. */
export function parseLocationCookie(value: string | null | undefined): InitialLocationSnapshot | null {
  if (!value) return null;
  try {
    const parsed = JSON.parse(decodeURIComponent(value)) as {
      label?: unknown;
      latitude?: unknown;
      longitude?: unknown;
      source?: unknown;
      isApproximate?: unknown;
    };
    if (!parsed || typeof parsed !== "object") return null;
    const { label, latitude, longitude, source, isApproximate } = parsed;
    if (typeof label !== "string" || label.trim().length === 0) return null;
    if (!isFiniteNumber(latitude) || !isFiniteNumber(longitude)) return null;
    if (Math.abs(latitude) > 90 || Math.abs(longitude) > 180) return null;
    if (source !== "gps" && source !== "home" && source !== "ip") return null;
    return {
      label: label.trim(),
      latitude,
      longitude,
      source,
      isApproximate: source === "ip" ? true : isApproximate === true,
    };
  } catch {
    return null;
  }
}

export function readClientLocationCookie(): InitialLocationSnapshot | null {
  if (typeof document === "undefined") return null;
  try {
    const match = document.cookie.match(new RegExp(`(?:^|;\\s*)${LOCATION_COOKIE_NAME}=([^;]*)`));
    return parseLocationCookie(match?.[1]);
  } catch {
    return null;
  }
}

function serializeLocationSnapshot(snapshot: InitialLocationSnapshot): string {
  return encodeURIComponent(
    JSON.stringify({
      label: snapshot.label,
      latitude: snapshot.latitude,
      longitude: snapshot.longitude,
      source: snapshot.source,
      isApproximate: snapshot.isApproximate,
    }),
  );
}

/** Writes (or deletes, when `null`) the 30-day `festita_loc` cookie read by the next SSR render. */
export function writeLocationCookie(snapshot: InitialLocationSnapshot | null): void {
  if (typeof document === "undefined") return;
  try {
    if (!snapshot) {
      if (document.cookie.includes(`${LOCATION_COOKIE_NAME}=`)) {
        document.cookie = `${LOCATION_COOKIE_NAME}=; path=/; max-age=0; samesite=lax`;
      }
      return;
    }
    document.cookie = `${LOCATION_COOKIE_NAME}=${serializeLocationSnapshot(snapshot)}; path=/; max-age=${LOCATION_COOKIE_MAX_AGE}; samesite=lax`;
  } catch {
    // Ignore cookie write failures
  }
}

function sameSavedLocation(a: SavedHomeLocation | null, b: SavedHomeLocation | null): boolean {
  if (a === b) return true;
  if (!a || !b) return false;
  return (
    a.label === b.label &&
    a.latitude === b.latitude &&
    a.longitude === b.longitude &&
    a.isApproximate === b.isApproximate
  );
}

function sameCoords(a: GeoCoordinates | null, b: GeoCoordinates | null): boolean {
  if (a === b) return true;
  if (!a || !b) return false;
  return a.latitude === b.latitude && a.longitude === b.longitude;
}

function snapshotToSaved(snapshot: InitialLocationSnapshot): SavedHomeLocation {
  return {
    label: snapshot.label,
    latitude: snapshot.latitude,
    longitude: snapshot.longitude,
    isApproximate: snapshot.source === "ip" ? true : snapshot.isApproximate,
  };
}

export interface UserLocationContextValue {
  coords: GeoCoordinates | null;
  source: LocationSource;
  isApproximate: boolean;
  locationLabel: string | null;
  homeLocation: SavedHomeLocation | null;
  gpsCoords: GeoCoordinates | null;
  status: LocationStatus;
  unit: DistanceUnit;
  setUnit: (next: DistanceUnit) => void;
  requestLocation: () => void;
  setCoords: (coords: GeoCoordinates) => void;
  setHomeLocation: (place: SavedHomeLocation) => Promise<void>;
  clearHomeLocation: () => Promise<void>;
}

const DEFAULT_CONTEXT: UserLocationContextValue = {
  coords: null,
  source: null,
  isApproximate: false,
  locationLabel: null,
  homeLocation: null,
  gpsCoords: null,
  status: "idle",
  unit: "km",
  setUnit: () => {},
  requestLocation: () => {},
  setCoords: () => {},
  setHomeLocation: async () => {},
  clearHomeLocation: async () => {},
};

const UserLocationContext = React.createContext<UserLocationContextValue>(DEFAULT_CONTEXT);

export function geoPlaceToSavedHome(place: GeoPlaceDto): SavedHomeLocation {
  const isCityLevel =
    place.placeType === "city" || place.placeType === "state" || place.placeType === "country";
  const label =
    place.placeType === "neighborhood" && place.city && place.city.toLowerCase() !== place.title.toLowerCase()
      ? `${place.title}, ${place.city}`
      : place.title;
  return {
    label,
    latitude: place.latitude,
    longitude: place.longitude,
    isApproximate: isCityLevel,
  };
}

function readCachedGps(): { coords: GeoCoordinates; label: string | null } | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = window.sessionStorage.getItem(GPS_CACHE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as {
      latitude?: unknown;
      longitude?: unknown;
      label?: unknown;
      timestamp?: unknown;
    };
    if (
      typeof parsed.latitude === "number" &&
      typeof parsed.longitude === "number" &&
      typeof parsed.timestamp === "number" &&
      Number.isFinite(parsed.latitude) &&
      Number.isFinite(parsed.longitude) &&
      Date.now() - parsed.timestamp < GPS_CACHE_TTL_MS
    ) {
      return {
        coords: { latitude: parsed.latitude, longitude: parsed.longitude },
        label: typeof parsed.label === "string" ? parsed.label : null,
      };
    }
  } catch {
    // ignore storage errors
  }
  return null;
}

function writeCachedGps(coords: GeoCoordinates, label: string | null): void {
  if (typeof window === "undefined") return;
  try {
    window.sessionStorage.setItem(
      GPS_CACHE_KEY,
      JSON.stringify({
        latitude: coords.latitude,
        longitude: coords.longitude,
        label,
        timestamp: Date.now(),
      }),
    );
  } catch {
    // ignore storage errors
  }
}

function readCachedIp(): SavedHomeLocation | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = window.sessionStorage.getItem(IP_CACHE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as {
      label?: unknown;
      latitude?: unknown;
      longitude?: unknown;
      timestamp?: unknown;
    };
    if (
      typeof parsed.label === "string" &&
      typeof parsed.latitude === "number" &&
      typeof parsed.longitude === "number" &&
      typeof parsed.timestamp === "number" &&
      Number.isFinite(parsed.latitude) &&
      Number.isFinite(parsed.longitude) &&
      Date.now() - parsed.timestamp < IP_CACHE_TTL_MS
    ) {
      return {
        label: parsed.label,
        latitude: parsed.latitude,
        longitude: parsed.longitude,
        isApproximate: true,
      };
    }
  } catch {
    // ignore storage errors
  }
  return null;
}

function writeCachedIp(loc: SavedHomeLocation): void {
  if (typeof window === "undefined") return;
  try {
    window.sessionStorage.setItem(
      IP_CACHE_KEY,
      JSON.stringify({
        label: loc.label,
        latitude: loc.latitude,
        longitude: loc.longitude,
        timestamp: Date.now(),
      }),
    );
  } catch {
    // ignore storage errors
  }
}

function readLocalHomeLocation(): SavedHomeLocation | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = window.localStorage.getItem(HOME_LOCATION_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as {
      label?: unknown;
      latitude?: unknown;
      longitude?: unknown;
      isApproximate?: unknown;
    };
    if (
      typeof parsed.label === "string" &&
      parsed.label.trim().length > 0 &&
      typeof parsed.latitude === "number" &&
      typeof parsed.longitude === "number" &&
      Number.isFinite(parsed.latitude) &&
      Number.isFinite(parsed.longitude)
    ) {
      return {
        label: parsed.label.trim(),
        latitude: parsed.latitude,
        longitude: parsed.longitude,
        isApproximate: parsed.isApproximate !== false,
      };
    }
  } catch {
    // ignore storage errors
  }
  return null;
}

function writeLocalHomeLocation(loc: SavedHomeLocation | null): void {
  if (typeof window === "undefined") return;
  try {
    if (!loc) {
      window.localStorage.removeItem(HOME_LOCATION_STORAGE_KEY);
    } else {
      window.localStorage.setItem(HOME_LOCATION_STORAGE_KEY, JSON.stringify(loc));
    }
  } catch {
    // ignore storage errors
  }
}

function readSavedUnit(): DistanceUnit | null {
  if (typeof window === "undefined") return null;
  try {
    const saved = window.localStorage.getItem(DISTANCE_UNIT_STORAGE_KEY);
    if (saved === "km" || saved === "mi") return saved;
  } catch {
    // ignore storage errors
  }
  return null;
}

export function UserLocationProvider({
  children,
  initialLocation = null,
}: {
  children: React.ReactNode;
  /** Location snapshot from the `festita_loc` cookie, identical on server and client. */
  initialLocation?: InitialLocationSnapshot | null;
}) {
  const { user, updateProfile } = useAuth();

  // Seeded synchronously from the cookie snapshot so SSR and the hydration render agree exactly.
  const [initialSnapshot] = React.useState(initialLocation);
  const [gpsCoords, setGpsCoords] = React.useState<GeoCoordinates | null>(() =>
    initialSnapshot?.source === "gps"
      ? { latitude: initialSnapshot.latitude, longitude: initialSnapshot.longitude }
      : null,
  );
  const [gpsLabel, setGpsLabel] = React.useState<string | null>(() =>
    initialSnapshot?.source === "gps" ? initialSnapshot.label : null,
  );
  const [homeLocation, setHomeLocationState] = React.useState<SavedHomeLocation | null>(() =>
    initialSnapshot?.source === "home" ? snapshotToSaved(initialSnapshot) : null,
  );
  const [ipLocation, setIpLocation] = React.useState<SavedHomeLocation | null>(() =>
    initialSnapshot?.source === "ip" ? snapshotToSaved(initialSnapshot) : null,
  );
  const [status, setStatus] = React.useState<LocationStatus>(() =>
    initialSnapshot?.source === "gps" ? "ready" : "idle",
  );
  const [unit, setUnitState] = React.useState<DistanceUnit>("km");

  // Functional setters that skip no-op updates, so mount-time cache hydration
  // never re-renders (or shifts) values that already came from the cookie.
  const updateGpsCoords = React.useCallback((next: GeoCoordinates | null) => {
    setGpsCoords((prev) => (sameCoords(prev, next) ? prev : next));
  }, []);
  const updateHomeLocation = React.useCallback((next: SavedHomeLocation | null) => {
    setHomeLocationState((prev) => (sameSavedLocation(prev, next) ? prev : next));
  }, []);
  const updateIpLocation = React.useCallback((next: SavedHomeLocation | null) => {
    setIpLocation((prev) => (sameSavedLocation(prev, next) ? prev : next));
  }, []);

  const mountedRef = React.useRef(true);
  const hasGpsRef = React.useRef(initialSnapshot?.source === "gps");
  const ipFetchedRef = React.useRef(false);
  const geocodedLegacyCityRef = React.useRef<string | null>(null);

  const resolveGpsLabel = React.useCallback((coords: GeoCoordinates) => {
    getApiClient()
      .reverseGeocode(coords.latitude, coords.longitude)
      .then(({ place }) => {
        if (!mountedRef.current || !place) return;
        const label = place.city || place.neighborhood || place.title || null;
        if (label) {
          setGpsLabel(label);
          writeCachedGps(coords, label);
        }
      })
      .catch(() => {
        // Non-critical reverse geocode fallback
      });
  }, []);

  const fetchIpFallback = React.useCallback(() => {
    if (ipFetchedRef.current) return;
    ipFetchedRef.current = true;
    const cachedIp = readCachedIp();
    if (cachedIp) {
      updateIpLocation(cachedIp);
      return;
    }
    getApiClient()
      .getIpLocation()
      .then(({ location }) => {
        if (!mountedRef.current || !location) return;
        const resolved: SavedHomeLocation = {
          label: location.label || location.city,
          latitude: location.latitude,
          longitude: location.longitude,
          isApproximate: true,
        };
        updateIpLocation(resolved);
        writeCachedIp(resolved);
      })
      .catch(() => {
        // Ignore IP lookup errors
      });
  }, [updateIpLocation]);

  const setCoords = React.useCallback(
    (next: GeoCoordinates) => {
      setGpsCoords(next);
      setStatus("ready");
      hasGpsRef.current = true;
      writeCachedGps(next, gpsLabel);
      resolveGpsLabel(next);
    },
    [gpsLabel, resolveGpsLabel],
  );

  const setUnit = React.useCallback((next: DistanceUnit) => {
    setUnitState(next);
    if (typeof window !== "undefined") {
      try {
        window.localStorage.setItem(DISTANCE_UNIT_STORAGE_KEY, next);
      } catch {
        // Ignore storage errors
      }
    }
  }, []);

  const setHomeLocation = React.useCallback(
    async (place: SavedHomeLocation) => {
      setHomeLocationState(place);
      writeLocalHomeLocation(place);
      if (user) {
        try {
          await updateProfile({
            homeCity: place.label,
            homeLatitude: place.latitude,
            homeLongitude: place.longitude,
          });
        } catch {
          // Keep local state updated even if network save fails transiently
        }
      }
    },
    [user, updateProfile],
  );

  const clearHomeLocation = React.useCallback(async () => {
    setHomeLocationState(null);
    writeLocalHomeLocation(null);
    if (user) {
      try {
        await updateProfile({
          homeCity: null,
          homeLatitude: null,
          homeLongitude: null,
        });
      } catch {
        // Ignore transient errors
      }
    }
  }, [user, updateProfile]);

  const fetchBrowserLocation = React.useCallback(
    (silentIfCached: boolean) => {
      if (typeof window === "undefined" || typeof navigator === "undefined") return;
      if (!window.isSecureContext) {
        if (!hasGpsRef.current) setStatus("insecure");
        fetchIpFallback();
        return;
      }
      if (!navigator.geolocation) {
        if (!hasGpsRef.current) setStatus("unavailable");
        fetchIpFallback();
        return;
      }

      if (!silentIfCached) {
        setStatus("locating");
      }

      navigator.geolocation.getCurrentPosition(
        (position) => {
          if (!mountedRef.current) return;
          const next = {
            latitude: position.coords.latitude,
            longitude: position.coords.longitude,
          };
          setGpsCoords(next);
          setStatus("ready");
          hasGpsRef.current = true;
          writeCachedGps(next, null);
          resolveGpsLabel(next);
        },
        (error) => {
          if (!mountedRef.current) return;
          if (error.code === 1) {
            setStatus("denied");
          } else if (!hasGpsRef.current) {
            setStatus("unavailable");
          }
          fetchIpFallback();
        },
        {
          enableHighAccuracy: false,
          timeout: 10_000,
          maximumAge: 5 * 60 * 1000,
        },
      );
    },
    [fetchIpFallback, resolveGpsLabel],
  );

  const requestLocation = React.useCallback(() => {
    fetchBrowserLocation(false);
  }, [fetchBrowserLocation]);

  // Initial client mount: detect unit, hydrate local/cached locations, request GPS + IP fallback
  React.useEffect(() => {
    mountedRef.current = true;

    const savedUnit = readSavedUnit();
    setUnitState(savedUnit ?? detectPreferredDistanceUnit());

    const localHome = readLocalHomeLocation();
    if (localHome) {
      updateHomeLocation(localHome);
    }

    const cachedGps = readCachedGps();
    if (cachedGps) {
      hasGpsRef.current = true;
      updateGpsCoords(cachedGps.coords);
      // Keep the cookie-seeded label when the session cache hasn't resolved one yet.
      if (cachedGps.label) setGpsLabel(cachedGps.label);
      setStatus("ready");
    }
    // GPS seeded from the cookie counts as "have a fix": refresh it silently, don't flash "locating".
    const hasSeededGps = Boolean(cachedGps) || hasGpsRef.current;

    const cachedIp = readCachedIp();
    if (cachedIp) {
      updateIpLocation(cachedIp);
    }

    if (typeof window === "undefined" || typeof navigator === "undefined") {
      return () => {
        mountedRef.current = false;
      };
    }

    if (!window.isSecureContext) {
      if (!hasSeededGps) setStatus("insecure");
      fetchIpFallback();
      return () => {
        mountedRef.current = false;
      };
    }

    if (!navigator.geolocation) {
      if (!hasSeededGps) setStatus("unavailable");
      fetchIpFallback();
      return () => {
        mountedRef.current = false;
      };
    }

    if (navigator.permissions && typeof navigator.permissions.query === "function") {
      navigator.permissions
        .query({ name: "geolocation" as PermissionName })
        .then((perm) => {
          if (!mountedRef.current) return;
          if (perm.state === "granted") {
            fetchBrowserLocation(hasSeededGps);
            return;
          }
          if (perm.state === "denied") {
            // A GPS fix remembered in the cookie is no longer allowed: fall back to home/IP.
            if (hasGpsRef.current && !cachedGps) {
              hasGpsRef.current = false;
              updateGpsCoords(null);
              setGpsLabel(null);
            }
            setStatus("denied");
          }
          fetchIpFallback();
        })
        .catch(() => {
          if (!mountedRef.current) return;
          fetchIpFallback();
        });
    } else {
      fetchIpFallback();
    }

    return () => {
      mountedRef.current = false;
    };
  }, [fetchBrowserLocation, fetchIpFallback, updateGpsCoords, updateHomeLocation, updateIpLocation]);

  // Sync user's DB home location into provider (and auto-geocode legacy homeCity strings without coords)
  React.useEffect(() => {
    if (!user?.homeCity) return;
    if (
      typeof user.homeLatitude === "number" &&
      typeof user.homeLongitude === "number" &&
      Number.isFinite(user.homeLatitude) &&
      Number.isFinite(user.homeLongitude)
    ) {
      const next: SavedHomeLocation = {
        label: user.homeCity,
        latitude: user.homeLatitude,
        longitude: user.homeLongitude,
        isApproximate: !user.homeCity.includes(","),
      };
      updateHomeLocation(next);
      writeLocalHomeLocation(next);
      return;
    }

    // Legacy user with homeCity text but no stored coords: resolve once via geocoding API
    const cityKey = `${user.id}:${user.homeCity.trim().toLowerCase()}`;
    if (geocodedLegacyCityRef.current === cityKey) return;
    geocodedLegacyCityRef.current = cityKey;

    getApiClient()
      .searchPlaces(user.homeCity, { mode: "discovery", limit: 1 })
      .then(({ places }) => {
        const match = places[0];
        if (!mountedRef.current || !match) return;
        const resolved: SavedHomeLocation = {
          label: user.homeCity!,
          latitude: match.latitude,
          longitude: match.longitude,
          isApproximate: true,
        };
        updateHomeLocation(resolved);
        writeLocalHomeLocation(resolved);
      })
      .catch(() => {
        // Ignore geocoding errors
      });
  }, [user?.id, user?.homeCity, user?.homeLatitude, user?.homeLongitude, updateHomeLocation]);

  // Layered fallback: Live GPS > Saved Home Location > IP City Fallback
  const resolved = React.useMemo(() => {
    if (gpsCoords) {
      return {
        coords: gpsCoords,
        source: "gps" as LocationSource,
        isApproximate: false,
        locationLabel: gpsLabel ?? homeLocation?.label ?? ipLocation?.label ?? null,
      };
    }
    if (homeLocation) {
      return {
        coords: { latitude: homeLocation.latitude, longitude: homeLocation.longitude },
        source: "home" as LocationSource,
        isApproximate: homeLocation.isApproximate,
        locationLabel: homeLocation.label,
      };
    }
    if (ipLocation) {
      return {
        coords: { latitude: ipLocation.latitude, longitude: ipLocation.longitude },
        source: "ip" as LocationSource,
        isApproximate: true,
        locationLabel: ipLocation.label,
      };
    }
    return {
      coords: null,
      source: null as LocationSource,
      isApproximate: false,
      locationLabel: user?.homeCity ?? null,
    };
  }, [gpsCoords, gpsLabel, homeLocation, ipLocation, user?.homeCity]);

  // Mirror the resolved location to the `festita_loc` cookie so the next SSR render matches the client.
  // `undefined` = not written yet this page load, so the first run also refreshes the 30-day expiry.
  const lastCookieRef = React.useRef<string | null | undefined>(undefined);
  React.useEffect(() => {
    if (!resolved.coords || !resolved.source) {
      if (lastCookieRef.current !== null) {
        lastCookieRef.current = null;
        writeLocationCookie(null);
      }
      return;
    }
    const label = resolved.locationLabel?.trim();
    // A fresh GPS fix has no label until reverse geocoding lands; keep the previous cookie until then.
    if (!label) return;
    const snapshot: InitialLocationSnapshot = {
      label,
      latitude: resolved.coords.latitude,
      longitude: resolved.coords.longitude,
      source: resolved.source,
      isApproximate: resolved.isApproximate,
    };
    const serialized = serializeLocationSnapshot(snapshot);
    if (serialized === lastCookieRef.current) return;
    lastCookieRef.current = serialized;
    writeLocationCookie(snapshot);
  }, [resolved]);

  const value = React.useMemo<UserLocationContextValue>(
    () => ({
      coords: resolved.coords,
      source: resolved.source,
      isApproximate: resolved.isApproximate,
      locationLabel: resolved.locationLabel,
      homeLocation,
      gpsCoords,
      status,
      unit,
      setUnit,
      requestLocation,
      setCoords,
      setHomeLocation,
      clearHomeLocation,
    }),
    [
      resolved,
      homeLocation,
      gpsCoords,
      status,
      unit,
      setUnit,
      requestLocation,
      setCoords,
      setHomeLocation,
      clearHomeLocation,
    ],
  );

  return <UserLocationContext.Provider value={value}>{children}</UserLocationContext.Provider>;
}

export function useUserLocation(): UserLocationContextValue {
  return React.useContext(UserLocationContext);
}
