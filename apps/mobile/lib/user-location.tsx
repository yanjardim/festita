import * as React from "react";
import * as Location from "expo-location";
import * as SecureStore from "expo-secure-store";
import {
  detectPreferredDistanceUnit,
  type DistanceUnit,
  type GeoCoordinates,
  type GeoPlaceDto,
} from "@festita/shared";
import { mobileApi, useMobileAuth } from "./auth";
import {
  DISTANCE_UNIT_STORAGE_KEY,
  getLastKnownUserCoords,
  resolveMobileLocationSource,
  type MobileLocationPreference,
} from "./location";

export type MobileLocationSource = "gps" | "home" | "ip" | null;
export type MobileLocationStatus = "idle" | "locating" | "ready" | "denied" | "unavailable";

export interface MobileSavedHomeLocation {
  label: string;
  latitude: number;
  longitude: number;
  isApproximate: boolean;
}

const HOME_LOCATION_STORAGE_KEY = "festita_home_location";
const LOCATION_PREFERENCE_STORAGE_KEY = "festita_location_preference";

export interface MobileLocationContextValue {
  coords: GeoCoordinates | null;
  source: MobileLocationSource;
  isApproximate: boolean;
  locationLabel: string | null;
  homeLocation: MobileSavedHomeLocation | null;
  gpsCoords: GeoCoordinates | null;
  status: MobileLocationStatus;
  unit: DistanceUnit;
  setUnit: (next: DistanceUnit) => Promise<void>;
  requestLocation: () => Promise<GeoCoordinates | null>;
  setCoords: (coords: GeoCoordinates) => void;
  setHomeLocation: (place: MobileSavedHomeLocation) => Promise<void>;
  clearHomeLocation: () => Promise<void>;
}

const DEFAULT_CONTEXT: MobileLocationContextValue = {
  coords: null,
  source: null,
  isApproximate: false,
  locationLabel: null,
  homeLocation: null,
  gpsCoords: null,
  status: "idle",
  unit: "km",
  setUnit: async () => {},
  requestLocation: async () => null,
  setCoords: () => {},
  setHomeLocation: async () => {},
  clearHomeLocation: async () => {},
};

const MobileLocationContext = React.createContext<MobileLocationContextValue>(DEFAULT_CONTEXT);

export function geoPlaceToMobileSavedHome(place: GeoPlaceDto): MobileSavedHomeLocation {
  const isCityLevel =
    place.placeType === "city" || place.placeType === "state" || place.placeType === "country";
  const label =
    place.placeType === "neighborhood" &&
    place.city &&
    place.city.toLowerCase() !== place.title.toLowerCase()
      ? `${place.title}, ${place.city}`
      : place.title;
  return {
    label,
    latitude: place.latitude,
    longitude: place.longitude,
    isApproximate: isCityLevel,
  };
}

export function MobileLocationProvider({ children }: { children: React.ReactNode }) {
  const { user, updateProfile } = useMobileAuth();

  const [gpsCoords, setGpsCoords] = React.useState<GeoCoordinates | null>(null);
  const [gpsLabel, setGpsLabel] = React.useState<string | null>(null);
  const [homeLocation, setHomeLocationState] = React.useState<MobileSavedHomeLocation | null>(null);
  const [ipLocation, setIpLocation] = React.useState<MobileSavedHomeLocation | null>(null);
  const [status, setStatus] = React.useState<MobileLocationStatus>("idle");
  // "home" once the user picks a city by hand, so GPS stops overriding it.
  const [preference, setPreferenceState] = React.useState<MobileLocationPreference>("gps");
  const [unit, setUnitState] = React.useState<DistanceUnit>(() => detectPreferredDistanceUnit());
  const mountedRef = React.useRef(true);
  const ipFetchedRef = React.useRef(false);
  const geocodedLegacyCityRef = React.useRef<string | null>(null);

  const fetchIpFallback = React.useCallback(() => {
    if (ipFetchedRef.current) return;
    ipFetchedRef.current = true;
    mobileApi
      .getIpLocation()
      .then(({ location }) => {
        if (!mountedRef.current || !location) return;
        setIpLocation({
          label: location.label || location.city,
          latitude: location.latitude,
          longitude: location.longitude,
          isApproximate: true,
        });
      })
      .catch(() => {
        // ignore IP lookup failures
      });
  }, []);

  const resolveGpsLabel = React.useCallback((coords: GeoCoordinates) => {
    mobileApi
      .reverseGeocode(coords.latitude, coords.longitude)
      .then(({ place }) => {
        if (!mountedRef.current || !place) return;
        const label = place.city || place.neighborhood || place.title || null;
        if (label) setGpsLabel(label);
      })
      .catch(() => {
        // ignore reverse geocode failures
      });
  }, []);

  const setCoords = React.useCallback(
    (next: GeoCoordinates) => {
      setGpsCoords(next);
      setStatus("ready");
      resolveGpsLabel(next);
    },
    [resolveGpsLabel],
  );

  const setUnit = React.useCallback(async (next: DistanceUnit) => {
    setUnitState(next);
    try {
      await SecureStore.setItemAsync(DISTANCE_UNIT_STORAGE_KEY, next);
    } catch {
      // Ignore secure store persistence errors
    }
  }, []);

  const setPreference = React.useCallback((next: MobileLocationPreference) => {
    setPreferenceState(next);
    SecureStore.setItemAsync(LOCATION_PREFERENCE_STORAGE_KEY, next).catch(() => {});
  }, []);

  const setHomeLocation = React.useCallback(
    async (place: MobileSavedHomeLocation) => {
      setHomeLocationState(place);
      setPreference("home");
      try {
        await SecureStore.setItemAsync(HOME_LOCATION_STORAGE_KEY, JSON.stringify(place));
      } catch {
        // Ignore persistence errors
      }
      if (user) {
        try {
          await updateProfile({
            homeCity: place.label,
            homeLatitude: place.latitude,
            homeLongitude: place.longitude,
          });
        } catch {
          // Keep local selection
        }
      }
    },
    [user, updateProfile, setPreference],
  );

  const clearHomeLocation = React.useCallback(async () => {
    setHomeLocationState(null);
    setPreference("gps");
    try {
      await SecureStore.deleteItemAsync(HOME_LOCATION_STORAGE_KEY);
    } catch {
      // Ignore persistence errors
    }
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
  }, [user, updateProfile, setPreference]);

  // Fetches GPS without changing which source the user prefers (used on startup).
  const acquireGps = React.useCallback(async (): Promise<GeoCoordinates | null> => {
    try {
      setStatus("locating");
      const { status: permStatus } = await Location.requestForegroundPermissionsAsync();
      if (!mountedRef.current) return null;
      if (permStatus !== "granted") {
        setStatus("denied");
        fetchIpFallback();
        return null;
      }

      const lastKnown = await getLastKnownUserCoords();
      if (mountedRef.current && lastKnown) {
        setGpsCoords(lastKnown);
        setStatus("ready");
        resolveGpsLabel(lastKnown);
      }

      const pos = await Location.getCurrentPositionAsync({
        accuracy: Location.Accuracy.Balanced,
      });
      if (!mountedRef.current) return null;

      const fresh: GeoCoordinates = {
        latitude: pos.coords.latitude,
        longitude: pos.coords.longitude,
      };
      setGpsCoords(fresh);
      setStatus("ready");
      resolveGpsLabel(fresh);
      return fresh;
    } catch {
      if (mountedRef.current) {
        setStatus((prev) => (prev === "ready" ? "ready" : "unavailable"));
        fetchIpFallback();
      }
      return null;
    }
  }, [fetchIpFallback, resolveGpsLabel]);

  // Explicit "use my current location": GPS takes over from a manually picked city.
  const requestLocation = React.useCallback(async (): Promise<GeoCoordinates | null> => {
    setPreference("gps");
    return acquireGps();
  }, [acquireGps, setPreference]);

  React.useEffect(() => {
    mountedRef.current = true;

    SecureStore.getItemAsync(LOCATION_PREFERENCE_STORAGE_KEY)
      .then((saved) => {
        if (!mountedRef.current) return;
        if (saved === "gps" || saved === "home") setPreferenceState(saved);
      })
      .catch(() => {});

    SecureStore.getItemAsync(DISTANCE_UNIT_STORAGE_KEY)
      .then((saved) => {
        if (!mountedRef.current) return;
        if (saved === "km" || saved === "mi") {
          setUnitState(saved);
        }
      })
      .catch(() => {});

    SecureStore.getItemAsync(HOME_LOCATION_STORAGE_KEY)
      .then((raw) => {
        if (!mountedRef.current || !raw) return;
        try {
          const parsed = JSON.parse(raw) as Partial<MobileSavedHomeLocation>;
          if (
            typeof parsed.label === "string" &&
            typeof parsed.latitude === "number" &&
            typeof parsed.longitude === "number"
          ) {
            setHomeLocationState({
              label: parsed.label,
              latitude: parsed.latitude,
              longitude: parsed.longitude,
              isApproximate: parsed.isApproximate !== false,
            });
          }
        } catch {
          // ignore invalid JSON
        }
      })
      .catch(() => {});

    void acquireGps();

    return () => {
      mountedRef.current = false;
    };
  }, [acquireGps]);

  React.useEffect(() => {
    if (!user?.homeCity) return;
    if (
      typeof user.homeLatitude === "number" &&
      typeof user.homeLongitude === "number" &&
      Number.isFinite(user.homeLatitude) &&
      Number.isFinite(user.homeLongitude)
    ) {
      const next: MobileSavedHomeLocation = {
        label: user.homeCity,
        latitude: user.homeLatitude,
        longitude: user.homeLongitude,
        isApproximate: !user.homeCity.includes(","),
      };
      setHomeLocationState(next);
      SecureStore.setItemAsync(HOME_LOCATION_STORAGE_KEY, JSON.stringify(next)).catch(() => {});
      return;
    }

    const cityKey = `${user.id}:${user.homeCity.trim().toLowerCase()}`;
    if (geocodedLegacyCityRef.current === cityKey) return;
    geocodedLegacyCityRef.current = cityKey;

    mobileApi
      .searchPlaces(user.homeCity, { mode: "discovery", limit: 1 })
      .then(({ places }) => {
        const match = places[0];
        if (!mountedRef.current || !match) return;
        const resolved: MobileSavedHomeLocation = {
          label: user.homeCity!,
          latitude: match.latitude,
          longitude: match.longitude,
          isApproximate: true,
        };
        setHomeLocationState(resolved);
        SecureStore.setItemAsync(HOME_LOCATION_STORAGE_KEY, JSON.stringify(resolved)).catch(() => {});
      })
      .catch(() => {});
  }, [user?.id, user?.homeCity, user?.homeLatitude, user?.homeLongitude]);

  const resolved = React.useMemo(
    () =>
      resolveMobileLocationSource({
        preference,
        gpsCoords,
        gpsLabel,
        homeLocation,
        ipLocation,
        fallbackLabel: user?.homeCity ?? null,
      }),
    [preference, gpsCoords, gpsLabel, homeLocation, ipLocation, user?.homeCity],
  );

  const value = React.useMemo<MobileLocationContextValue>(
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

  return (
    <MobileLocationContext.Provider value={value}>{children}</MobileLocationContext.Provider>
  );
}

export function useMobileLocation(): MobileLocationContextValue {
  return React.useContext(MobileLocationContext);
}
