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

export function UserLocationProvider({ children }: { children: React.ReactNode }) {
  const { user, updateProfile } = useAuth();

  // Deterministic initial values prevent SSR hydration mismatches
  const [gpsCoords, setGpsCoords] = React.useState<GeoCoordinates | null>(null);
  const [gpsLabel, setGpsLabel] = React.useState<string | null>(null);
  const [homeLocation, setHomeLocationState] = React.useState<SavedHomeLocation | null>(null);
  const [ipLocation, setIpLocation] = React.useState<SavedHomeLocation | null>(null);
  const [status, setStatus] = React.useState<LocationStatus>("idle");
  const [unit, setUnitState] = React.useState<DistanceUnit>("km");

  const mountedRef = React.useRef(true);
  const hasGpsRef = React.useRef(false);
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
      setIpLocation(cachedIp);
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
        setIpLocation(resolved);
        writeCachedIp(resolved);
      })
      .catch(() => {
        // Ignore IP lookup errors
      });
  }, []);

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
      setHomeLocationState(localHome);
    }

    const cachedGps = readCachedGps();
    if (cachedGps) {
      hasGpsRef.current = true;
      setGpsCoords(cachedGps.coords);
      setGpsLabel(cachedGps.label);
      setStatus("ready");
    }

    const cachedIp = readCachedIp();
    if (cachedIp) {
      setIpLocation(cachedIp);
    }

    if (typeof window === "undefined" || typeof navigator === "undefined") {
      return () => {
        mountedRef.current = false;
      };
    }

    if (!window.isSecureContext) {
      if (!cachedGps) setStatus("insecure");
      fetchIpFallback();
      return () => {
        mountedRef.current = false;
      };
    }

    if (!navigator.geolocation) {
      if (!cachedGps) setStatus("unavailable");
      fetchIpFallback();
      return () => {
        mountedRef.current = false;
      };
    }

    const startLookup = () => {
      if (!mountedRef.current) return;
      fetchBrowserLocation(Boolean(cachedGps));
    };

    if (navigator.permissions && typeof navigator.permissions.query === "function") {
      navigator.permissions
        .query({ name: "geolocation" as PermissionName })
        .then((perm) => {
          if (!mountedRef.current) return;
          if (perm.state === "denied") {
            setStatus("denied");
            fetchIpFallback();
            return;
          }
          startLookup();
        })
        .catch(() => {
          startLookup();
        });
    } else {
      startLookup();
    }

    return () => {
      mountedRef.current = false;
    };
  }, [fetchBrowserLocation, fetchIpFallback]);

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
      setHomeLocationState(next);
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
        setHomeLocationState(resolved);
        writeLocalHomeLocation(resolved);
      })
      .catch(() => {
        // Ignore geocoding errors
      });
  }, [user?.id, user?.homeCity, user?.homeLatitude, user?.homeLongitude]);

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
