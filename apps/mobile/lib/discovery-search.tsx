import * as React from "react";
import * as SecureStore from "expo-secure-store";
import {
  boundingBoxFromCenter,
  boundsForGeoPlace,
  normalizeGeoBounds,
  placeDefaultZoom,
  type DiscoverySort,
  type EventCategory,
  type EventSuggestionDto,
  type GeoBounds,
  type GeoPlaceDto,
  type TimeFilter,
  type VenueSuggestionDto,
} from "@festita/shared";
import type { MobileCameraTarget } from "@/components/ui/map";

const RECENT_PLACES_KEY = "festita_mobile_recent_places_v1";
const MAX_RECENT_PLACES = 5;

export type MobileLocationMode = "auto" | "place" | "map_area" | "anywhere";

export interface DiscoverySearchContextValue {
  query: string;
  setQuery: (q: string) => void;
  category: EventCategory | undefined;
  setCategory: (cat: EventCategory | undefined) => void;
  timeFilter: TimeFilter;
  setTimeFilter: (tf: TimeFilter) => void;
  dateFrom: string | null;
  dateTo: string | null;
  selectTimePreset: (tf: TimeFilter) => void;
  selectDateRange: (from: string | null, to: string | null) => void;
  sortMode: DiscoverySort;
  setSortMode: (sort: DiscoverySort) => void;
  locationMode: MobileLocationMode;
  placeLabel: string | null;
  bounds: GeoBounds | null;
  cameraTarget: MobileCameraTarget | null;
  selectedEventId: string | null;
  setSelectedEventId: (id: string | null) => void;
  recentPlaces: GeoPlaceDto[];
  clearRecentPlaces: () => void;
  selectPlace: (place: GeoPlaceDto) => void;
  selectNearMe: (coords: { latitude: number; longitude: number }, label: string) => void;
  selectAnywhere: () => void;
  applyMapBounds: (nextBounds: GeoBounds, meta: { isInitial: boolean; isUserAction: boolean }) => void;
  focusEventSuggestion: (evt: EventSuggestionDto) => void;
  focusVenueSuggestion: (venue: VenueSuggestionDto) => void;
  panToCoordinates: (coords: { latitude: number; longitude: number; programmatic?: boolean }) => void;
  resetAll: () => void;
}

const DiscoverySearchContext = React.createContext<DiscoverySearchContextValue | null>(null);

function boundsToDeltas(bounds: GeoBounds): { latitudeDelta: number; longitudeDelta: number } {
  const latSpan = Math.max(Math.abs(bounds.north - bounds.south) * 1.15, 0.012);
  const lngSpan = Math.max(Math.abs(bounds.east - bounds.west) * 1.15, 0.012);
  return {
    latitudeDelta: Math.min(latSpan, 140),
    longitudeDelta: Math.min(lngSpan, 180),
  };
}

export function DiscoverySearchProvider({ children }: { children: React.ReactNode }) {
  const [query, setQuery] = React.useState("");
  const [category, setCategory] = React.useState<EventCategory | undefined>(undefined);
  const [timeFilter, setTimeFilter] = React.useState<TimeFilter>("all");
  const [dateFrom, setDateFrom] = React.useState<string | null>(null);
  const [dateTo, setDateTo] = React.useState<string | null>(null);
  const [sortMode, setSortMode] = React.useState<DiscoverySort>("recommended");
  const [locationMode, setLocationMode] = React.useState<MobileLocationMode>("auto");
  const [placeLabel, setPlaceLabel] = React.useState<string | null>(null);
  const [bounds, setBounds] = React.useState<GeoBounds | null>(null);
  const [cameraTarget, setCameraTarget] = React.useState<MobileCameraTarget | null>(null);
  const [selectedEventId, setSelectedEventId] = React.useState<string | null>(null);
  const [recentPlaces, setRecentPlaces] = React.useState<GeoPlaceDto[]>([]);

  const nonceRef = React.useRef(1);
  const locationModeRef = React.useRef(locationMode);
  locationModeRef.current = locationMode;

  React.useEffect(() => {
    let active = true;
    SecureStore.getItemAsync(RECENT_PLACES_KEY)
      .then((raw) => {
        if (!active || !raw) return;
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed)) {
          setRecentPlaces(parsed.slice(0, MAX_RECENT_PLACES));
        }
      })
      .catch(() => {
        // Ignore storage errors
      });
    return () => {
      active = false;
    };
  }, []);

  const persistRecent = React.useCallback((next: GeoPlaceDto[]) => {
    setRecentPlaces(next);
    // Keep payload compact for SecureStore 2KB limit
    const compact = next.slice(0, MAX_RECENT_PLACES).map((p) => ({
      id: p.id,
      title: p.title,
      subtitle: p.subtitle.slice(0, 80),
      venueName: p.title,
      address: "",
      neighborhood: p.neighborhood,
      city: p.city,
      state: p.state,
      country: p.country,
      postcode: "",
      placeType: p.placeType,
      latitude: p.latitude,
      longitude: p.longitude,
      bounds: p.bounds,
    }));
    SecureStore.setItemAsync(RECENT_PLACES_KEY, JSON.stringify(compact)).catch(() => {
      // Ignore storage errors
    });
  }, []);

  const clearRecentPlaces = React.useCallback(() => {
    setRecentPlaces([]);
    SecureStore.deleteItemAsync(RECENT_PLACES_KEY).catch(() => {
      // ignore
    });
  }, []);

  const pushCamera = React.useCallback((target: Omit<MobileCameraTarget, "nonce">) => {
    nonceRef.current += 1;
    setCameraTarget({ ...target, nonce: nonceRef.current });
  }, []);

  const selectPlace = React.useCallback(
    (place: GeoPlaceDto) => {
      const nextBounds = boundsForGeoPlace(place);
      const deltas = boundsToDeltas(nextBounds);
      setLocationMode("place");
      setPlaceLabel(place.title);
      setBounds(nextBounds);
      setSelectedEventId(null);
      pushCamera({
        latitude: (nextBounds.north + nextBounds.south) / 2,
        longitude: (nextBounds.east + nextBounds.west) / 2,
        latitudeDelta: deltas.latitudeDelta,
        longitudeDelta: deltas.longitudeDelta,
        zoom: placeDefaultZoom(place.placeType),
        programmatic: true,
      });

      const nextRecent = [
        place,
        ...recentPlaces.filter(
          (p) =>
            p.id !== place.id &&
            !(
              p.title.toLowerCase() === place.title.toLowerCase() &&
              p.placeType === place.placeType
            ),
        ),
      ].slice(0, MAX_RECENT_PLACES);
      persistRecent(nextRecent);
    },
    [persistRecent, pushCamera, recentPlaces],
  );

  const selectNearMe = React.useCallback(
    (coords: { latitude: number; longitude: number }, label: string) => {
      const nearBounds = normalizeGeoBounds(
        boundingBoxFromCenter(coords.latitude, coords.longitude, 6),
      );
      setLocationMode("place");
      setPlaceLabel(label);
      setBounds(nearBounds);
      setSelectedEventId(null);
      pushCamera({
        latitude: coords.latitude,
        longitude: coords.longitude,
        latitudeDelta: 0.06,
        longitudeDelta: 0.06,
        zoom: 13.4,
        programmatic: true,
      });
    },
    [pushCamera],
  );

  const selectAnywhere = React.useCallback(() => {
    setLocationMode("anywhere");
    setPlaceLabel(null);
    setBounds(null);
    setSelectedEventId(null);
  }, []);

  const applyMapBounds = React.useCallback(
    (nextBounds: GeoBounds, meta: { isInitial: boolean; isUserAction: boolean }) => {
      if (meta.isUserAction) {
        setLocationMode("map_area");
        setPlaceLabel(null);
        setBounds(nextBounds);
        return;
      }
      if (meta.isInitial && locationModeRef.current === "auto") {
        setBounds(nextBounds);
      }
    },
    [],
  );

  const focusEventSuggestion = React.useCallback(
    (evt: EventSuggestionDto) => {
      const focusBounds = normalizeGeoBounds(
        boundingBoxFromCenter(evt.latitude, evt.longitude, 4.5),
      );
      setQuery(evt.title);
      setLocationMode("place");
      setPlaceLabel(evt.neighborhood);
      setBounds(focusBounds);
      setSelectedEventId(evt.id);
      pushCamera({
        latitude: evt.latitude,
        longitude: evt.longitude,
        latitudeDelta: 0.035,
        longitudeDelta: 0.035,
        zoom: 14.5,
        programmatic: true,
      });
    },
    [pushCamera],
  );

  const focusVenueSuggestion = React.useCallback(
    (venue: VenueSuggestionDto) => {
      const venueBounds = normalizeGeoBounds(
        boundingBoxFromCenter(venue.latitude, venue.longitude, 3.5),
      );
      setQuery(venue.label);
      setLocationMode("place");
      setPlaceLabel(venue.neighborhood);
      setBounds(venueBounds);
      setSelectedEventId(null);
      pushCamera({
        latitude: venue.latitude,
        longitude: venue.longitude,
        latitudeDelta: 0.03,
        longitudeDelta: 0.03,
        zoom: 14.8,
        programmatic: true,
      });
    },
    [pushCamera],
  );

  const panToCoordinates = React.useCallback(
    (coords: { latitude: number; longitude: number; programmatic?: boolean }) => {
      pushCamera({
        latitude: coords.latitude,
        longitude: coords.longitude,
        programmatic: coords.programmatic ?? true,
      });
    },
    [pushCamera],
  );

  const selectTimePreset = React.useCallback((tf: TimeFilter) => {
    setTimeFilter(tf);
    setDateFrom(null);
    setDateTo(null);
  }, []);

  const selectDateRange = React.useCallback((from: string | null, to: string | null) => {
    setTimeFilter("all");
    setDateFrom(from);
    setDateTo(to);
  }, []);

  const resetAll = React.useCallback(() => {
    setQuery("");
    setCategory(undefined);
    setTimeFilter("all");
    setDateFrom(null);
    setDateTo(null);
    setSortMode("recommended");
    setLocationMode("anywhere");
    setPlaceLabel(null);
    setBounds(null);
    setSelectedEventId(null);
  }, []);

  const value = React.useMemo<DiscoverySearchContextValue>(
    () => ({
      query,
      setQuery,
      category,
      setCategory,
      timeFilter,
      setTimeFilter: selectTimePreset,
      dateFrom,
      dateTo,
      selectTimePreset,
      selectDateRange,
      sortMode,
      setSortMode,
      locationMode,
      placeLabel,
      bounds,
      cameraTarget,
      selectedEventId,
      setSelectedEventId,
      recentPlaces,
      clearRecentPlaces,
      selectPlace,
      selectNearMe,
      selectAnywhere,
      applyMapBounds,
      focusEventSuggestion,
      focusVenueSuggestion,
      panToCoordinates,
      resetAll,
    }),
    [
      query,
      category,
      timeFilter,
      dateFrom,
      dateTo,
      selectTimePreset,
      selectDateRange,
      sortMode,
      locationMode,
      placeLabel,
      bounds,
      cameraTarget,
      selectedEventId,
      recentPlaces,
      clearRecentPlaces,
      selectPlace,
      selectNearMe,
      selectAnywhere,
      applyMapBounds,
      focusEventSuggestion,
      focusVenueSuggestion,
      panToCoordinates,
      resetAll,
    ],
  );

  return (
    <DiscoverySearchContext.Provider value={value}>{children}</DiscoverySearchContext.Provider>
  );
}

export function useDiscoverySearch(): DiscoverySearchContextValue {
  const ctx = React.useContext(DiscoverySearchContext);
  if (!ctx) {
    throw new Error("useDiscoverySearch must be used within DiscoverySearchProvider");
  }
  return ctx;
}
