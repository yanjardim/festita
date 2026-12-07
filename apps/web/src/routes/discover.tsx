import * as React from "react";
import { createFileRoute, Link } from "@tanstack/react-router";
import { createIsomorphicFn } from "@tanstack/react-start";
import { getCookie } from "@tanstack/react-start/server";
import { keepPreviousData, useQuery, useQueryClient } from "@tanstack/react-query";
import { Check, Globe, List, Map as MapIcon, Plus, UserPlus, X } from "lucide-react";
import {
  DISCOVERY_SORTS,
  EVENT_CATEGORIES,
  TIME_FILTERS,
  boundingBoxFromCenter,
  boundsForGeoPlace,
  boundsFromEventPoints,
  dateKeysToIsoBounds,
  isValidDateKey,
  normalizeGeoBounds,
  placeDefaultZoom,
  resolveEventDistanceKm,
  type DiscoverySort,
  type EventCardDto,
  type EventCategory,
  type EventSuggestionDto,
  type GeoBounds,
  type GeoPlaceDto,
  type TimeFilter,
  type UserSummary,
  type VenueSuggestionDto,
} from "@festita/shared";
import {
  formatEventDistance,
  formatShortDate,
  formatTime24,
  useFestitaLocale,
  useTranslation,
} from "@festita/i18n";
import { ANON_ID_COOKIE_NAME, getApiClient, getServerApiClient } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import {
  LOCATION_COOKIE_NAME,
  parseLocationCookie,
  readClientLocationCookie,
  useUserLocation,
  type InitialLocationSnapshot,
} from "@/lib/location";
import { buildItemListJsonLd, buildSeoHead } from "@/lib/seo";
import { findSeoCategoryById } from "@/lib/seo-catalog";
import {
  trackWebCategoryFilter,
  trackWebEventClick,
  trackWebEventSignal,
  trackWebImpressions,
} from "@/lib/signals";
import { DistancePill } from "@/components/DistancePill";
import { LocationHeaderPill } from "@/components/HomeLocationPicker";
import { EventCard } from "@/components/EventCard";
import { EventPosterArt } from "@/components/EventPosterArt";
import { DiscoveryMap, type DiscoveryMapCameraTarget } from "@/components/DiscoveryMap";
import {
  DiscoverySearchBar,
  type DiscoveryLocationMode,
} from "@/components/DiscoverySearchBar";
import { AvatarStack, UserAvatar } from "@/components/UserAvatar";
import type { MapBoundsPayload } from "@/components/ui/map";
import { Button } from "@/components/ui/button";
import { Card, TicketCard } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { cn, isHappeningTonight } from "@/lib/utils";

const SORT_LABELS: Record<DiscoverySort, string> = {
  recommended: "discovery.sortRecommended",
  soonest: "discovery.sortSoonest",
  nearby: "discovery.sortNearby",
  popular: "discovery.sortPopular",
};

export interface DiscoverUrlSearch {
  q?: string;
  place?: string;
  n?: number;
  s?: number;
  e?: number;
  w?: number;
  time?: TimeFilter;
  from?: string;
  to?: string;
  category?: EventCategory;
  sort?: DiscoverySort;
  anywhere?: boolean;
}

function parseFiniteNum(v: unknown): number | undefined {
  if (typeof v === "number" && Number.isFinite(v)) return v;
  if (typeof v === "string" && v.trim() !== "") {
    const n = Number(v);
    if (Number.isFinite(n)) return n;
  }
  return undefined;
}

export function validateDiscoverSearch(raw: Record<string, unknown>): DiscoverUrlSearch {
  const out: DiscoverUrlSearch = {};
  if (typeof raw.q === "string" && raw.q.trim()) out.q = raw.q.trim().slice(0, 120);
  if (typeof raw.place === "string" && raw.place.trim()) out.place = raw.place.trim().slice(0, 120);
  const n = parseFiniteNum(raw.n);
  const s = parseFiniteNum(raw.s);
  const e = parseFiniteNum(raw.e);
  const w = parseFiniteNum(raw.w);
  if (n !== undefined && s !== undefined && e !== undefined && w !== undefined) {
    const normalized = normalizeGeoBounds({ north: n, south: s, east: e, west: w });
    if (normalized) {
      out.n = normalized.north;
      out.s = normalized.south;
      out.e = normalized.east;
      out.w = normalized.west;
    }
  }
  if (typeof raw.time === "string" && (TIME_FILTERS as readonly string[]).includes(raw.time)) {
    out.time = raw.time as TimeFilter;
  }
  if (typeof raw.from === "string" && isValidDateKey(raw.from)) {
    out.from = raw.from.trim();
  }
  if (typeof raw.to === "string" && isValidDateKey(raw.to)) {
    out.to = raw.to.trim();
  }
  if (
    typeof raw.category === "string" &&
    (EVENT_CATEGORIES as readonly string[]).includes(raw.category)
  ) {
    out.category = raw.category as EventCategory;
  }
  if (typeof raw.sort === "string" && (DISCOVERY_SORTS as readonly string[]).includes(raw.sort)) {
    out.sort = raw.sort as DiscoverySort;
  }
  if (raw.anywhere === true || raw.anywhere === "true" || raw.anywhere === "1") {
    out.anywhere = true;
  }
  return out;
}

function boundsFromSearch(search?: DiscoverUrlSearch): GeoBounds | null {
  if (
    search?.n !== undefined &&
    search?.s !== undefined &&
    search?.e !== undefined &&
    search?.w !== undefined
  ) {
    return normalizeGeoBounds({
      north: search.n,
      south: search.s,
      east: search.e,
      west: search.w,
    });
  }
  return null;
}

interface SsrDiscoverContext {
  location: InitialLocationSnapshot | null;
  anonId: string | null;
}

const getSsrDiscoverContext = createIsomorphicFn()
  .server((): SsrDiscoverContext => ({
    location: parseLocationCookie(getCookie(LOCATION_COOKIE_NAME)),
    anonId: getCookie(ANON_ID_COOKIE_NAME) || null,
  }))
  .client((): SsrDiscoverContext => ({
    location: readClientLocationCookie(),
    anonId: null,
  }));

export const Route = createFileRoute("/discover")({
  validateSearch: validateDiscoverSearch,
  loaderDeps: ({ search }) => search,
  loader: async ({ deps }) => {
    const initialSearch = deps ?? {};
    const initialBounds = initialSearch.anywhere ? null : boundsFromSearch(initialSearch);
    const ctx = getSsrDiscoverContext();
    const shouldUseLocation = !initialSearch.anywhere && !initialBounds && Boolean(ctx.location);
    const ssrLat = shouldUseLocation ? ctx.location!.latitude : undefined;
    const ssrLng = shouldUseLocation ? ctx.location!.longitude : undefined;
    const isoDateBounds = dateKeysToIsoBounds(initialSearch.from, initialSearch.to);
    try {
      const res = await getServerApiClient({ anonId: ctx.anonId }).discoverEvents({
        q: initialSearch.q,
        time: initialSearch.time ?? "all",
        dateFrom: isoDateBounds.dateFrom,
        dateTo: isoDateBounds.dateTo,
        category: initialSearch.category,
        sort: initialSearch.sort ?? "recommended",
        surface: "discover",
        north: initialBounds?.north,
        south: initialBounds?.south,
        east: initialBounds?.east,
        west: initialBounds?.west,
        lat: ssrLat,
        lng: ssrLng,
        limit: 40,
      });
      return {
        initialEvents: res.events,
        initialSearch,
        loadedAt: Date.now(),
        ssrLat,
        ssrLng,
      };
    } catch {
      return {
        initialEvents: [] as EventCardDto[],
        initialSearch,
        loadedAt: 0,
        ssrLat,
        ssrLng,
      };
    }
  },
  head: ({ loaderData }) => {
    const events = loaderData?.initialEvents ?? [];
    const search = loaderData?.initialSearch ?? {};
    const catEntry = search.category ? findSeoCategoryById(search.category) : undefined;
    const hasBbox =
      search.n !== undefined ||
      search.s !== undefined ||
      search.e !== undefined ||
      search.w !== undefined;
    const shouldNoindex = Boolean(
      hasBbox ||
        search.q ||
        search.from ||
        search.to ||
        search.anywhere ||
        (search.sort && search.sort !== "recommended"),
    );

    const onlyCategory = Boolean(
      catEntry && !shouldNoindex && !search.place && (!search.time || search.time === "all"),
    );
    const canonicalUrl = onlyCategory && catEntry ? `/eventos/${catEntry.slug}` : "/discover";

    const title =
      catEntry && search.place
        ? `${catEntry.pluralTitlePt} em ${search.place} — Festita`
        : catEntry
          ? `${catEntry.pluralTitlePt} — Festita`
          : search.place
            ? `Explorar eventos em ${search.place} — Festita`
            : "Explorar eventos perto de você — Festita";

    const description =
      catEntry && search.place
        ? `${catEntry.descriptionPt} Veja opções em ${search.place}.`
        : catEntry
          ? catEntry.descriptionPt
          : search.place
            ? `Descubra eventos abertos, shows, jantares, esportes e festas acontecendo em ${search.place} no Festita.`
            : "Descubra eventos abertos perto de você: shows, jantares, corridas, festas e encontros no mapa em tempo real no Festita.";

    const listName =
      catEntry && search.place
        ? `${catEntry.pluralTitlePt} em ${search.place}`
        : catEntry
          ? catEntry.pluralTitlePt
          : search.place
            ? `Eventos em ${search.place}`
            : "Eventos perto de você no Festita";

    return buildSeoHead({
      title,
      description,
      canonicalUrl,
      noindex: shouldNoindex,
      nofollow: false,
      jsonLd: !shouldNoindex && events.length > 0 ? buildItemListJsonLd(listName, events) : undefined,
    });
  },
  component: DiscoverPage,
});

function DiscoverPage() {
  const loaderData = Route.useLoaderData() as {
    initialEvents: EventCardDto[];
    initialSearch?: DiscoverUrlSearch;
    loadedAt?: number;
    ssrLat?: number;
    ssrLng?: number;
  };
  const initialEvents = loaderData?.initialEvents ?? [];
  const initialSearch = loaderData?.initialSearch ?? {};
  const loadedAt = loaderData?.loadedAt ?? 0;
  const ssrLat = loaderData?.ssrLat;
  const ssrLng = loaderData?.ssrLng;
  const initialBounds = React.useMemo(
    () => (initialSearch.anywhere ? null : boundsFromSearch(initialSearch)),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [],
  );

  const { t } = useTranslation();
  const { locale } = useFestitaLocale();
  const { user, toast } = useAuth();
  const {
    coords: deviceCoords,
    source: locationSource,
    unit: distanceUnit,
    isApproximate: distanceIsApproximate,
    locationLabel: resolvedLocationLabel,
    requestLocation,
    setCoords: setDeviceCoords,
  } = useUserLocation();
  const queryClient = useQueryClient();

  const [view, setView] = React.useState<"nearby" | "friends">("nearby");
  const [sortMode, setSortMode] = React.useState<DiscoverySort>(
    initialSearch.sort ?? "recommended",
  );
  const [searchText, setSearchText] = React.useState(initialSearch.q ?? "");
  const [debouncedQuery, setDebouncedQuery] = React.useState(initialSearch.q ?? "");
  const [timeFilter, setTimeFilter] = React.useState<TimeFilter>(initialSearch.time ?? "all");
  const [dateFrom, setDateFrom] = React.useState<string | null>(initialSearch.from ?? null);
  const [dateTo, setDateTo] = React.useState<string | null>(initialSearch.to ?? null);
  const [category, setCategory] = React.useState<EventCategory | undefined>(
    initialSearch.category,
  );
  const [dismissedIds, setDismissedIds] = React.useState<Set<string>>(() => new Set());
  const [bounds, setBounds] = React.useState<MapBoundsPayload | null>(initialBounds);
  const [locationMode, setLocationMode] = React.useState<DiscoveryLocationMode>(() => {
    if (initialSearch.anywhere) return "anywhere";
    if (initialSearch.place) return "place";
    if (initialBounds) return "map_area";
    return "auto";
  });
  const [placeLabel, setPlaceLabel] = React.useState<string | null>(initialSearch.place ?? null);
  const [cameraTarget, setCameraTarget] = React.useState<DiscoveryMapCameraTarget | null>(null);
  const [expandedGloballyQuery, setExpandedGloballyQuery] = React.useState<string | null>(null);
  const [userCoords, setUserCoords] = React.useState<{ latitude: number; longitude: number } | null>(
    null,
  );
  const [hoveredId, setHoveredId] = React.useState<string | null>(null);
  const [selectedEvent, setSelectedEvent] = React.useState<EventCardDto | null>(null);
  const [mobileMode, setMobileMode] = React.useState<"list" | "map">("list");
  const [mapExpanded, setMapExpanded] = React.useState(false);

  const [friendSearchQ, setFriendSearchQ] = React.useState("");
  const [friendResults, setFriendResults] = React.useState<UserSummary[]>([]);

  const cameraNonceRef = React.useRef(1);
  const pendingSelectEventIdRef = React.useRef<string | null>(null);
  const pendingFitGlobalResultsRef = React.useRef(false);
  const pendingNearMeRef = React.useRef(false);

  const triggerCamera = React.useCallback(
    (target: Omit<DiscoveryMapCameraTarget, "nonce">) => {
      cameraNonceRef.current += 1;
      setCameraTarget({ ...target, nonce: cameraNonceRef.current });
    },
    [],
  );

  React.useEffect(() => {
    const trimmed = searchText.trim();
    const timer = setTimeout(() => {
      setDebouncedQuery(trimmed);
      if (!trimmed) setExpandedGloballyQuery(null);
    }, 240);
    return () => clearTimeout(timer);
  }, [searchText]);

  // Sync active filters & place/bounds to the URL via replaceState (no Back-button spam)
  React.useEffect(() => {
    if (typeof window === "undefined") return;
    const params = new URLSearchParams();
    if (debouncedQuery) params.set("q", debouncedQuery);
    if (locationMode === "place" && placeLabel) params.set("place", placeLabel);
    if (locationMode === "anywhere") {
      params.set("anywhere", "true");
    } else if (bounds && (locationMode === "place" || locationMode === "map_area")) {
      params.set("n", String(bounds.north));
      params.set("s", String(bounds.south));
      params.set("e", String(bounds.east));
      params.set("w", String(bounds.west));
    }
    if (dateFrom) {
      params.set("from", dateFrom);
      if (dateTo && dateTo !== dateFrom) params.set("to", dateTo);
    } else if (timeFilter !== "all") {
      params.set("time", timeFilter);
    }
    if (category) params.set("category", category);
    if (sortMode !== "recommended") params.set("sort", sortMode);

    const qs = params.toString();
    const nextUrl = `${window.location.pathname}${qs ? `?${qs}` : ""}`;
    if (nextUrl !== `${window.location.pathname}${window.location.search}`) {
      window.history.replaceState(window.history.state, "", nextUrl);
    }
  }, [debouncedQuery, locationMode, placeLabel, bounds, timeFilter, dateFrom, dateTo, category, sortMode]);

  const hasCustomFilters =
    Boolean(debouncedQuery) ||
    timeFilter !== "all" ||
    Boolean(dateFrom) ||
    sortMode !== "recommended" ||
    Boolean(category) ||
    locationMode === "place" ||
    locationMode === "map_area" ||
    locationMode === "anywhere" ||
    Boolean(userCoords);

  // On a first-time visit (no SSR location cookie yet), ignore silent IP fallback
  // coords for list ranking so posters don't reorder after hydration; EventCard still
  // renders distances via useUserLocation(), and the cookie handles the next load.
  const queryCoords =
    userCoords ??
    (locationMode === "anywhere" || bounds !== null
      ? null
      : deviceCoords && (locationSource !== "ip" || ssrLat !== undefined)
        ? deviceCoords
        : ssrLat !== undefined && ssrLng !== undefined
          ? { latitude: ssrLat, longitude: ssrLng }
          : null);
  const effectiveLat = queryCoords?.latitude;
  const effectiveLng = queryCoords?.longitude;
  const isoDateBounds = React.useMemo(
    () => dateKeysToIsoBounds(dateFrom, dateTo),
    [dateFrom, dateTo],
  );

  const matchesSsrQuery =
    !user &&
    debouncedQuery === (initialSearch.q ?? "") &&
    timeFilter === (initialSearch.time ?? "all") &&
    dateFrom === (initialSearch.from ?? null) &&
    dateTo === (initialSearch.to ?? null) &&
    sortMode === (initialSearch.sort ?? "recommended") &&
    category === initialSearch.category &&
    bounds === initialBounds &&
    effectiveLat === ssrLat &&
    effectiveLng === ssrLng;
  const useSsrInitialData = matchesSsrQuery;

  const { data, isFetching } = useQuery({
    queryKey: [
      "events",
      debouncedQuery,
      timeFilter,
      dateFrom,
      dateTo,
      sortMode,
      category,
      bounds,
      effectiveLat,
      effectiveLng,
      user?.id,
    ],
    queryFn: ({ signal }) =>
      getApiClient().discoverEvents(
        {
          q: debouncedQuery || undefined,
          time: timeFilter,
          dateFrom: isoDateBounds.dateFrom,
          dateTo: isoDateBounds.dateTo,
          sort: sortMode,
          surface: "discover",
          category,
          north: bounds?.north,
          south: bounds?.south,
          east: bounds?.east,
          west: bounds?.west,
          lat: effectiveLat,
          lng: effectiveLng,
          limit: 50,
        },
        { signal },
      ),
    initialData: useSsrInitialData ? { events: initialEvents } : undefined,
    initialDataUpdatedAt: useSsrInitialData ? loadedAt || Date.now() : undefined,
    placeholderData: keepPreviousData,
    staleTime: 60_000,
    refetchOnMount: false,
  });

  const friendsQuery = useQuery({
    queryKey: ["friends", user?.id],
    queryFn: () => getApiClient().listFriends(),
    enabled: Boolean(user),
  });

  const rawEvents = data?.events ?? initialEvents;
  const events = React.useMemo(
    () => rawEvents.filter((e) => !dismissedIds.has(e.id)),
    [rawEvents, dismissedIds],
  );

  // If the user hasn't explicitly locked a location (passive initial viewport) and a "What"
  // search yields 0 matches in the initial viewport, automatically expand globally and fit the map.
  React.useEffect(() => {
    if (
      debouncedQuery &&
      locationMode === "auto" &&
      bounds !== null &&
      !isFetching &&
      events.length === 0 &&
      expandedGloballyQuery !== debouncedQuery
    ) {
      pendingFitGlobalResultsRef.current = true;
      setExpandedGloballyQuery(debouncedQuery);
      setLocationMode("anywhere");
      setPlaceLabel(null);
      setBounds(null);
    }
  }, [debouncedQuery, locationMode, bounds, isFetching, events.length, expandedGloballyQuery]);

  // Fit the map to matching events after a global expansion resolves
  React.useEffect(() => {
    if (!pendingFitGlobalResultsRef.current || isFetching) return;
    pendingFitGlobalResultsRef.current = false;
    if (events.length > 0) {
      const fitted = boundsFromEventPoints(events);
      if (fitted) {
        triggerCamera({ bounds: fitted, programmatic: true });
      }
    }
  }, [events, isFetching, triggerCamera]);

  // Resolve pending "Near me" camera fly once geolocation arrives
  React.useEffect(() => {
    if (!pendingNearMeRef.current || !deviceCoords) return;
    pendingNearMeRef.current = false;
    const nearBounds = normalizeGeoBounds(
      boundingBoxFromCenter(deviceCoords.latitude, deviceCoords.longitude, 6),
    );
    setUserCoords(deviceCoords);
    setLocationMode("place");
    setPlaceLabel(t("discover.nearMe"));
    setExpandedGloballyQuery(null);
    if (nearBounds) {
      setBounds(nearBounds);
      triggerCamera({ bounds: nearBounds, zoom: 13.4, programmatic: true });
    }
  }, [deviceCoords, t, triggerCamera]);

  // Select a clicked autocomplete event once it arrives in the fetched list
  React.useEffect(() => {
    const targetId = pendingSelectEventIdRef.current;
    if (!targetId) return;
    const match = events.find((e) => e.id === targetId);
    if (match) {
      pendingSelectEventIdRef.current = null;
      setSelectedEvent(match);
    }
  }, [events]);

  React.useEffect(() => {
    if (view === "nearby" && events.length > 0) {
      trackWebImpressions(events, "discover");
    }
  }, [events, view]);

  const handleDismissEvent = React.useCallback(
    (evt: EventCardDto) => {
      setDismissedIds((prev) => {
        const next = new Set(prev);
        next.add(evt.id);
        return next;
      });
      trackWebEventSignal(
        "dismiss",
        { id: evt.id, category: evt.category, neighborhood: evt.neighborhood },
        "discover",
        evt.promotion?.campaignId,
      );
      toast(t("discovery.dismissedToast"), "default");
    },
    [toast, t],
  );
  const tonightCount = events.filter((e) => isHappeningTonight(e.startsAt)).length;
  const friendActivityEvents = events.filter((e) => e.friendsGoing.length > 0);

  // Keep selected map card synced with the active viewport/filter results
  React.useEffect(() => {
    if (!selectedEvent) return;
    const fresh = events.find((e) => e.id === selectedEvent.id);
    if (fresh) {
      if (fresh !== selectedEvent) setSelectedEvent(fresh);
    } else if (!isFetching && !pendingSelectEventIdRef.current) {
      setSelectedEvent(null);
    }
  }, [events, selectedEvent, isFetching]);

  const allFriendships = friendsQuery.data?.friends ?? [];
  const acceptedFriends = allFriendships.filter((f) => f.status === "accepted");
  const incomingRequests = allFriendships.filter(
    (f) => f.status === "pending" && f.direction === "incoming",
  );
  const suggestions = friendsQuery.data?.suggestions ?? [];

  const activeLocationLabel =
    locationMode === "place" && placeLabel
      ? placeLabel
      : locationMode === "map_area"
        ? t("discover.mapArea")
        : locationMode === "anywhere"
          ? t("discover.anywhere")
          : resolvedLocationLabel || user?.homeCity || t("common.yourLocation");

  const stageSummary =
    view === "nearby"
      ? tonightCount > 0
        ? t("discover.summaryNearbyTonight", {
            city: activeLocationLabel,
            total: events.length,
            tonight: tonightCount,
          })
        : t("discover.summaryNearby", { city: activeLocationLabel, total: events.length })
      : user
        ? t("discover.summaryFriends", {
            friends: acceptedFriends.length,
            plans: friendActivityEvents.length,
          })
        : t("discover.summaryFriendsSignedOut");

  const formatFriendNames = (friends: UserSummary[]) => {
    const names = friends.map((f) => f.displayName.split(" ")[0] ?? f.displayName);
    if (names.length === 0) return "";
    if (names.length === 1) return t("discover.friendGoingOne", { first: names[0] });
    if (names.length === 2)
      return t("discover.friendGoingTwo", { first: names[0], second: names[1] });
    return t("discover.friendGoingMany", {
      first: names[0],
      second: names[1],
      rest: names.length - 2,
    });
  };

  const clearFilters = () => {
    setSearchText("");
    setDebouncedQuery("");
    setTimeFilter("all");
    setDateFrom(null);
    setDateTo(null);
    setSortMode("recommended");
    setCategory(undefined);
    setBounds(null);
    setLocationMode("anywhere");
    setPlaceLabel(null);
    setExpandedGloballyQuery(null);
    setUserCoords(null);
    setSelectedEvent(null);
    pendingSelectEventIdRef.current = null;
  };

  const handleSelectTimePreset = React.useCallback((preset: TimeFilter) => {
    setTimeFilter(preset);
    setDateFrom(null);
    setDateTo(null);
  }, []);

  const handleSelectDateRange = React.useCallback((from: string | null, to: string | null) => {
    setTimeFilter("all");
    setDateFrom(from);
    setDateTo(to);
  }, []);

  const handleSearchArea = React.useCallback(
    (nextBounds: MapBoundsPayload, meta?: { isUserAction: boolean }) => {
      if (!meta?.isUserAction) return;
      // Airbnb-style: manual pan/zoom seamlessly switches "Where" to "Map area"
      setLocationMode("map_area");
      setPlaceLabel(null);
      setExpandedGloballyQuery(null);
      setBounds(nextBounds);
    },
    [],
  );

  const handleSelectPlace = React.useCallback(
    (place: GeoPlaceDto) => {
      const nextBounds = boundsForGeoPlace(place);
      setLocationMode("place");
      setPlaceLabel(place.title);
      setExpandedGloballyQuery(null);
      setBounds(nextBounds);
      setSelectedEvent(null);
      triggerCamera({
        bounds: nextBounds,
        zoom: placeDefaultZoom(place.placeType),
        programmatic: true,
      });
    },
    [triggerCamera],
  );

  const handleSelectNearMe = React.useCallback(() => {
    if (deviceCoords) {
      const nearBounds = normalizeGeoBounds(
        boundingBoxFromCenter(deviceCoords.latitude, deviceCoords.longitude, 6),
      );
      setUserCoords(deviceCoords);
      setLocationMode("place");
      setPlaceLabel(t("discover.nearMe"));
      setExpandedGloballyQuery(null);
      if (nearBounds) {
        setBounds(nearBounds);
        triggerCamera({ bounds: nearBounds, zoom: 13.4, programmatic: true });
      }
    } else {
      pendingNearMeRef.current = true;
      requestLocation();
    }
  }, [deviceCoords, requestLocation, t, triggerCamera]);

  const handleSelectAnywhere = React.useCallback(() => {
    setLocationMode("anywhere");
    setPlaceLabel(null);
    setExpandedGloballyQuery(null);
    setBounds(null);
    setSelectedEvent(null);
  }, []);

  const handleSearchEverywhere = React.useCallback(() => {
    pendingFitGlobalResultsRef.current = true;
    setLocationMode("anywhere");
    setPlaceLabel(null);
    setExpandedGloballyQuery(debouncedQuery || null);
    setBounds(null);
  }, [debouncedQuery]);

  const handleSelectEventSuggestion = React.useCallback(
    (suggestion: EventSuggestionDto) => {
      pendingSelectEventIdRef.current = suggestion.id;
      setExpandedGloballyQuery(null);
      if (category && category !== suggestion.category) {
        setCategory(undefined);
      }
      const existing = events.find((e) => e.id === suggestion.id);
      if (existing) {
        pendingSelectEventIdRef.current = null;
        setSelectedEvent(existing);
        triggerCamera({
          center: { latitude: existing.latitude, longitude: existing.longitude },
          zoom: 14.6,
          programmatic: true,
        });
      } else {
        const focusBounds = normalizeGeoBounds(
          boundingBoxFromCenter(suggestion.latitude, suggestion.longitude, 4.5),
        );
        setSearchText(suggestion.title);
        setDebouncedQuery(suggestion.title);
        setLocationMode("place");
        setPlaceLabel(suggestion.neighborhood);
        setBounds(focusBounds);
        triggerCamera({
          center: { latitude: suggestion.latitude, longitude: suggestion.longitude },
          zoom: 14.6,
          programmatic: true,
        });
      }
    },
    [category, events, triggerCamera],
  );

  const handleSelectCategorySuggestion = React.useCallback((cat: EventCategory) => {
    setCategory(cat);
    setSearchText("");
    setDebouncedQuery("");
    setExpandedGloballyQuery(null);
    trackWebCategoryFilter(cat, "discover");
  }, []);

  const handleSelectVenueSuggestion = React.useCallback(
    (venue: VenueSuggestionDto) => {
      const venueBounds = normalizeGeoBounds(
        boundingBoxFromCenter(venue.latitude, venue.longitude, 3.5),
      );
      setSearchText(venue.label);
      setDebouncedQuery(venue.label);
      setLocationMode("place");
      setPlaceLabel(venue.neighborhood);
      setExpandedGloballyQuery(null);
      setBounds(venueBounds);
      triggerCamera({
        center: { latitude: venue.latitude, longitude: venue.longitude },
        zoom: 14.8,
        programmatic: true,
      });
    },
    [triggerCamera],
  );

  const handleLocateUser = React.useCallback(
    (coords: { latitude: number; longitude: number }) => {
      const nearBounds = normalizeGeoBounds(
        boundingBoxFromCenter(coords.latitude, coords.longitude, 6),
      );
      setLocationMode("place");
      setPlaceLabel(t("discover.nearMe"));
      setExpandedGloballyQuery(null);
      setBounds(nearBounds);
      setUserCoords(coords);
      setDeviceCoords(coords);
    },
    [setDeviceCoords, t],
  );

  const handleToggleExpand = React.useCallback(() => {
    setMapExpanded((prev) => !prev);
  }, []);

  const runFriendSearch = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!friendSearchQ.trim()) return;
    try {
      const res = await getApiClient().searchUsers(friendSearchQ.trim());
      setFriendResults(res.users);
    } catch {
      toast(t("discover.searchError"), "error");
    }
  };

  const addFriend = async (targetUserId: string) => {
    try {
      await getApiClient().sendFriendRequest({ targetUserId });
      toast(t("discover.requestSentTitle"), "success");
      await queryClient.invalidateQueries({ queryKey: ["friends"] });
    } catch (err) {
      toast(err instanceof Error ? err.message : t("discover.requestError"), "error");
    }
  };

  const respondFriend = async (id: string, action: "accept" | "decline") => {
    try {
      await getApiClient().respondFriendRequest(id, action);
      toast(
        action === "accept" ? t("discover.requestAccepted") : t("discover.requestDeclined"),
        "success",
      );
      await queryClient.invalidateQueries({ queryKey: ["friends"] });
      await queryClient.invalidateQueries({ queryKey: ["events"] });
    } catch {
      toast(t("discover.updateRequestError"), "error");
    }
  };

  return (
    <div className="bg-[var(--background)] pb-12">
      <header className="border-b border-[var(--border)]">
        <div className="mx-auto flex max-w-[1440px] flex-wrap items-end justify-between gap-4 px-4 pb-5 pt-7 sm:px-6 sm:pt-8">
          <div>
            <h1 className="font-display text-2xl font-extrabold tracking-tight text-[var(--foreground)] sm:text-3xl">
              {t("discover.title")}
            </h1>
            <p className="mt-1 text-sm font-medium text-[var(--muted-foreground)]">
              {isFetching && events.length === 0 ? t("discover.updating") : stageSummary}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            <LocationHeaderPill />
            <div className="inline-flex rounded-full border border-[var(--border)] bg-[var(--secondary)] p-1">
              <button
                type="button"
                onClick={() => setView("nearby")}
                className={cn(
                  "rounded-full px-4 py-1.5 text-xs font-bold transition-colors cursor-pointer",
                  view === "nearby"
                    ? "bg-[var(--card)] text-[var(--foreground)] shadow-xs"
                    : "text-[var(--muted-foreground)] hover:text-[var(--foreground)]",
                )}
              >
                {t("discover.nearby")}
              </button>
              <button
                type="button"
                onClick={() => setView("friends")}
                className={cn(
                  "relative inline-flex items-center gap-1.5 rounded-full px-4 py-1.5 text-xs font-bold transition-colors cursor-pointer",
                  view === "friends"
                    ? "bg-[var(--card)] text-[var(--foreground)] shadow-xs"
                    : "text-[var(--muted-foreground)] hover:text-[var(--foreground)]",
                )}
              >
                {t("discover.friends")}
                {incomingRequests.length > 0 && (
                  <span className="h-2 w-2 rounded-full bg-[#FFB800]" />
                )}
              </button>
            </div>
          </div>
        </div>
      </header>

      <div className="mx-auto max-w-[1440px] px-4 pt-5 sm:px-6">
          {view === "nearby" ? (
            <>
              <div className="flex flex-col gap-3 border-b border-[var(--border)] pb-4">
                <div className="flex flex-col gap-2.5 lg:flex-row lg:items-center lg:justify-between">
                  <DiscoverySearchBar
                    whatText={searchText}
                    onWhatTextChange={setSearchText}
                    locationMode={locationMode}
                    placeLabel={placeLabel}
                    activeBounds={bounds}
                    category={category}
                    timeFilter={timeFilter}
                    dateFrom={dateFrom}
                    dateTo={dateTo}
                    onSelectTimeFilter={handleSelectTimePreset}
                    onSelectDateRange={handleSelectDateRange}
                    biasCoords={
                      bounds
                        ? {
                            latitude: (bounds.north + bounds.south) / 2,
                            longitude: (bounds.east + bounds.west) / 2,
                          }
                        : deviceCoords
                    }
                    currentEvents={events}
                    onSelectEventSuggestion={handleSelectEventSuggestion}
                    onSelectCategorySuggestion={handleSelectCategorySuggestion}
                    onSelectVenueSuggestion={handleSelectVenueSuggestion}
                    onSelectPlace={handleSelectPlace}
                    onSelectNearMe={handleSelectNearMe}
                    onSelectAnywhere={handleSelectAnywhere}
                    onSubmitWhat={(text) => setDebouncedQuery(text)}
                  />

                  <div className="inline-flex shrink-0 self-end rounded-full border border-[var(--border)] bg-[var(--secondary)] p-0.5 lg:hidden">
                    <button
                      type="button"
                      onClick={() => setMobileMode("list")}
                      className={cn(
                        "inline-flex items-center gap-1 rounded-full px-3 py-1.5 text-xs font-bold transition-colors cursor-pointer",
                        mobileMode === "list"
                          ? "bg-[var(--stage)] text-white"
                          : "text-[var(--foreground)]",
                      )}
                    >
                      <List className="h-3.5 w-3.5" />
                      {t("discover.list")}
                    </button>
                    <button
                      type="button"
                      onClick={() => setMobileMode("map")}
                      className={cn(
                        "inline-flex items-center gap-1 rounded-full px-3 py-1.5 text-xs font-bold transition-colors cursor-pointer",
                        mobileMode === "map"
                          ? "bg-[var(--stage)] text-white"
                          : "text-[var(--foreground)]",
                      )}
                    >
                      <MapIcon className="h-3.5 w-3.5" />
                      {t("discover.map")}
                    </button>
                  </div>
                </div>

                <div className="no-scrollbar flex flex-nowrap items-center gap-1.5 overflow-x-auto pb-0.5">
                  <button
                    type="button"
                    onClick={() => setCategory(undefined)}
                    className={cn(
                      "shrink-0 whitespace-nowrap rounded-full px-3.5 py-1.5 text-xs font-semibold transition-colors cursor-pointer",
                      !category
                        ? "bg-[var(--stage)] text-[var(--stage-foreground)]"
                        : "bg-[var(--secondary)] text-[var(--foreground)] hover:bg-[var(--border)]/70",
                    )}
                  >
                    {t("categories.all")}
                  </button>
                  {EVENT_CATEGORIES.map((cat) => {
                    const active = category === cat;
                    return (
                      <button
                        key={cat}
                        type="button"
                        onClick={() => {
                          const next = active ? undefined : cat;
                          setCategory(next);
                          if (next) trackWebCategoryFilter(next, "discover");
                        }}
                        className={cn(
                          "shrink-0 whitespace-nowrap rounded-full px-3.5 py-1.5 text-xs font-semibold transition-colors cursor-pointer",
                          active
                            ? "bg-[var(--primary)] text-[var(--primary-foreground)]"
                            : "bg-[var(--secondary)] text-[var(--foreground)] hover:bg-[var(--border)]/70",
                        )}
                      >
                        {t(`categories.${cat}`)}
                      </button>
                    );
                  })}
                  {hasCustomFilters && (
                    <button
                      type="button"
                      onClick={clearFilters}
                      className="ml-auto inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded-full px-3 py-1.5 text-xs font-semibold text-[var(--primary)] hover:bg-[var(--fiesta-tint)] cursor-pointer"
                    >
                      <X className="h-3.5 w-3.5" />
                      {t("common.reset")}
                    </button>
                  )}
                </div>
              </div>

              <div className="mt-6 grid grid-cols-1 gap-6 lg:grid-cols-12">
                <section
                  className={cn(
                    "space-y-4 lg:col-span-7",
                    mobileMode === "map" ? "hidden" : "block",
                    mapExpanded ? "lg:hidden" : "lg:block",
                  )}
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <h2 className="font-display text-xl font-bold text-[var(--foreground)]">
                        {bounds
                          ? t("discover.eventsInArea", { count: events.length })
                          : hasCustomFilters
                            ? t("discover.matchingEvents")
                            : t("discover.upcomingEvents")}
                      </h2>
                      {data?.meta?.personalized && sortMode === "recommended" && (
                        <p className="text-xs font-medium text-[var(--muted-foreground)]">
                          {t("discovery.personalizedForYou")}
                        </p>
                      )}
                    </div>
                    <div className="flex flex-wrap items-center gap-1.5">
                      {DISCOVERY_SORTS.map((s) => (
                        <button
                          key={s}
                          type="button"
                          onClick={() => setSortMode(s)}
                          className={cn(
                            "rounded-full px-2.5 py-1 text-[11px] font-bold transition-colors cursor-pointer",
                            sortMode === s
                              ? "bg-[var(--stage)] text-[var(--stage-foreground)]"
                              : "bg-[var(--secondary)] text-[var(--muted-foreground)] hover:text-[var(--foreground)]",
                          )}
                        >
                          {t(SORT_LABELS[s] as never)}
                        </button>
                      ))}
                      {bounds && (
                        <button
                          type="button"
                          onClick={handleSelectAnywhere}
                          className="shrink-0 pl-1 text-xs font-semibold text-[var(--primary)] hover:underline cursor-pointer"
                        >
                          {t("discover.anywhere")}
                        </button>
                      )}
                    </div>
                  </div>

                  {expandedGloballyQuery && events.length > 0 && (
                    <div className="flex items-center justify-between gap-2 rounded-2xl border border-[var(--border)] bg-[var(--secondary)]/80 px-3.5 py-2.5 text-xs font-semibold text-[var(--foreground)]">
                      <span className="flex items-center gap-2">
                        <Globe className="h-3.5 w-3.5 shrink-0 text-[var(--primary)]" />
                        {t("discover.expandedEverywhereBanner", { query: expandedGloballyQuery })}
                      </span>
                      <button
                        type="button"
                        onClick={() => setExpandedGloballyQuery(null)}
                        aria-label={t("common.cancel")}
                        className="rounded-full p-0.5 text-[var(--muted-foreground)] hover:text-[var(--foreground)] cursor-pointer"
                      >
                        <X className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  )}

                  {events.length === 0 ? (
                    <div className="rounded-[var(--radius-ticket)] border border-dashed border-[var(--border-strong)] bg-[var(--card)] p-10 text-center">
                      <h3 className="font-display text-xl font-bold text-[var(--foreground)]">
                        {debouncedQuery && bounds
                          ? t("discover.noLocalMatchesPrompt", { query: debouncedQuery })
                          : t("discover.emptyTitle")}
                      </h3>
                      <p className="mx-auto mt-1.5 max-w-md text-sm text-[var(--muted-foreground)]">
                        {t("discover.emptySub")}
                      </p>
                      <div className="mt-5 flex flex-wrap justify-center gap-2">
                        {debouncedQuery && bounds && (
                          <Button variant="default" onClick={handleSearchEverywhere}>
                            <Globe className="h-4 w-4" />
                            {t("discover.searchEverywhere")}
                          </Button>
                        )}
                        {hasCustomFilters && (
                          <Button variant="outline" onClick={clearFilters}>
                            {t("common.clearFilters")}
                          </Button>
                        )}
                        <Button asChild variant={debouncedQuery && bounds ? "outline" : "default"}>
                          <Link to="/create">
                            <Plus className="h-4 w-4" />
                            {t("common.createEvent")}
                          </Link>
                        </Button>
                      </div>
                    </div>
                  ) : (
                    <div className="grid grid-cols-1 gap-3.5">
                      {events.map((evt) => (
                        <EventCard
                          key={evt.id}
                          event={evt}
                          isHighlighted={hoveredId === evt.id || selectedEvent?.id === evt.id}
                          onHover={setHoveredId}
                          onSelect={(selected) => trackWebEventClick(selected, "discover")}
                          onDismiss={handleDismissEvent}
                        />
                      ))}
                    </div>
                  )}
                </section>

                <aside
                  className={cn(
                    mapExpanded ? "lg:col-span-12" : "lg:col-span-5",
                    mobileMode === "list" ? "hidden lg:block" : "block",
                  )}
                >
                  <div className="h-[62dvh] min-h-[400px] lg:sticky lg:top-20 lg:h-[calc(100vh-6.5rem)]">
                    <DiscoveryMap
                      events={events}
                      isFetching={isFetching}
                      hoveredEventId={hoveredId}
                      selectedEvent={selectedEvent}
                      cameraTarget={cameraTarget}
                      initialBounds={initialBounds}
                      isExpanded={mapExpanded}
                      onToggleExpand={handleToggleExpand}
                      onHoverEvent={setHoveredId}
                      onSelectEvent={setSelectedEvent}
                      onSearchArea={handleSearchArea}
                      onLocateUser={handleLocateUser}
                    />
                  </div>
                </aside>
              </div>
            </>
          ) : !user ? (
            <div className="mx-auto max-w-md py-12 text-center">
              <TicketCard className="p-8">
                <h2 className="font-display text-2xl font-extrabold">
                  {t("discover.friendsSignInTitle")}
                </h2>
                <p className="mt-2 text-sm text-[var(--muted-foreground)]">
                  {t("discover.friendsSignInSub")}
                </p>
                <Button asChild className="mt-6 w-full">
                  <Link to="/auth">{t("common.signIn")}</Link>
                </Button>
              </TicketCard>
            </div>
          ) : (
            <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
              <div className="space-y-4 lg:col-span-7">
                <h2 className="font-display text-xl font-bold text-[var(--foreground)]">
                  {t("discover.friendActivity")}
                </h2>

                {friendActivityEvents.length === 0 ? (
                  <Card className="p-8 text-center">
                    <p className="font-display text-base font-bold">
                      {t("discover.noFriendActivityTitle")}
                    </p>
                    <p className="mt-1 text-sm text-[var(--muted-foreground)]">
                      {t("discover.noFriendActivitySub")}
                    </p>
                  </Card>
                ) : (
                  <div className="space-y-3">
                    {friendActivityEvents.map((evt) => (
                      <Link
                        key={evt.id}
                        to="/e/$slug"
                        params={{ slug: evt.slug }}
                        className="group block rounded-[var(--radius-poster)] border border-[var(--border)] bg-[var(--card)] p-4 transition-colors hover:border-[var(--border-strong)]"
                      >
                        <div className="flex items-center gap-3">
                          <AvatarStack users={evt.friendsGoing} max={4} size="sm" />
                          <p className="text-sm font-bold text-[var(--foreground)]">
                            {formatFriendNames(evt.friendsGoing)}
                          </p>
                        </div>

                        <div className="mt-3 flex items-center gap-3.5 rounded-xl bg-[var(--background)] p-2.5">
                          <div className="h-16 w-20 shrink-0 overflow-hidden rounded-lg">
                            <EventPosterArt
                              coverUrl={evt.coverUrl}
                              coverPreset={evt.coverPreset}
                              title={evt.title}
                            />
                          </div>
                          <div className="min-w-0 flex-1">
                            <p className="tabular-nums text-xs font-bold text-[var(--primary)]">
                              {t("common.atTime", {
                                date: formatShortDate(evt.startsAt, locale),
                                time: formatTime24(evt.startsAt, locale),
                              })}
                            </p>
                            <p className="truncate font-display text-base font-bold text-[var(--foreground)] group-hover:text-[var(--primary)]">
                              {evt.title}
                            </p>
                            <div className="mt-0.5 flex flex-wrap items-center justify-between gap-2">
                              <p className="min-w-0 truncate text-xs text-[var(--muted-foreground)]">
                                {evt.venueName}, {evt.neighborhood}
                              </p>
                              {(() => {
                                const label = formatEventDistance(
                                  resolveEventDistanceKm(evt, deviceCoords),
                                  {
                                    unit: distanceUnit,
                                    locale,
                                    style: "away",
                                    approximate: distanceIsApproximate,
                                  },
                                );
                                return label ? <DistancePill label={label} /> : null;
                              })()}
                            </div>
                          </div>
                        </div>
                      </Link>
                    ))}
                  </div>
                )}
              </div>

              <div className="space-y-4 lg:col-span-5">
                {incomingRequests.length > 0 && (
                  <Card className="p-4">
                    <h3 className="font-display text-base font-bold">
                      {t("discover.friendRequests")}
                    </h3>
                    <div className="mt-3 space-y-2">
                      {incomingRequests.map((req) => (
                        <div
                          key={req.id}
                          className="flex items-center justify-between gap-2 rounded-xl bg-[var(--background)] p-2.5"
                        >
                          <div className="flex min-w-0 items-center gap-2.5">
                            <UserAvatar
                              name={req.friend.displayName}
                              avatarUrl={req.friend.avatarUrl}
                              size="lg"
                            />
                            <div className="min-w-0">
                              <p className="truncate text-sm font-semibold">
                                {req.friend.displayName}
                              </p>
                              <p className="truncate text-xs text-[var(--muted-foreground)]">
                                @{req.friend.handle}
                              </p>
                            </div>
                          </div>
                          <div className="flex gap-1.5">
                            <Button
                              size="sm"
                              variant="going"
                              onClick={() => void respondFriend(req.id, "accept")}
                            >
                              <Check className="h-3.5 w-3.5" />
                            </Button>
                            <Button
                              size="sm"
                              variant="secondary"
                              onClick={() => void respondFriend(req.id, "decline")}
                            >
                              <X className="h-3.5 w-3.5" />
                            </Button>
                          </div>
                        </div>
                      ))}
                    </div>
                  </Card>
                )}

                <Card className="p-4">
                  <h3 className="font-display text-base font-bold">
                    {t("discover.yourFriends", { count: acceptedFriends.length })}
                  </h3>
                  <div className="mt-3 grid grid-cols-2 gap-2">
                    {acceptedFriends.map((item) => (
                      <div
                        key={item.id}
                        className="flex items-center gap-2.5 rounded-xl border border-[var(--border)] bg-[var(--background)] p-2.5"
                      >
                        <UserAvatar
                          name={item.friend.displayName}
                          avatarUrl={item.friend.avatarUrl}
                          size="lg"
                        />
                        <div className="min-w-0">
                          <p className="truncate text-xs font-bold">{item.friend.displayName}</p>
                          <p className="truncate text-[11px] text-[var(--muted-foreground)]">
                            @{item.friend.handle}
                          </p>
                        </div>
                      </div>
                    ))}
                  </div>
                </Card>

                <Card className="p-4">
                  <h3 className="font-display text-base font-bold">{t("discover.findPeople")}</h3>
                  <form onSubmit={runFriendSearch} className="mt-2.5 flex gap-2">
                    <Input
                      placeholder={t("discover.findPeoplePlaceholder")}
                      value={friendSearchQ}
                      onChange={(e) => setFriendSearchQ(e.target.value)}
                      className="rounded-full"
                    />
                    <Button type="submit" variant="outline" size="sm">
                      {t("common.search")}
                    </Button>
                  </form>

                  {friendResults.length > 0 && (
                    <div className="mt-3 space-y-2">
                      {friendResults.map((p) => (
                        <div
                          key={p.id}
                          className="flex items-center justify-between gap-2 rounded-xl border border-[var(--border)] bg-[var(--background)] p-2.5"
                        >
                          <div className="flex min-w-0 items-center gap-2.5">
                            <UserAvatar name={p.displayName} avatarUrl={p.avatarUrl} size="md" />
                            <div className="min-w-0">
                              <p className="truncate text-xs font-bold">{p.displayName}</p>
                              <p className="truncate text-[11px] text-[var(--muted-foreground)]">
                                @{p.handle}
                              </p>
                            </div>
                          </div>
                          <Button size="sm" variant="outline" onClick={() => void addFriend(p.id)}>
                            <UserPlus className="h-3.5 w-3.5" />
                            {t("common.add")}
                          </Button>
                        </div>
                      ))}
                    </div>
                  )}

                  {suggestions.length > 0 && (
                    <div className="mt-4 space-y-2 border-t border-[var(--border)] pt-3">
                      <p className="text-xs font-bold text-[var(--muted-foreground)]">
                        {t("discover.peopleOnFestita")}
                      </p>
                      {suggestions.map((s) => (
                        <div
                          key={s.id}
                          className="flex items-center justify-between gap-2 rounded-xl border border-[var(--border)] p-2.5"
                        >
                          <div className="flex min-w-0 items-center gap-2.5">
                            <UserAvatar name={s.displayName} avatarUrl={s.avatarUrl} size="md" />
                            <div className="min-w-0">
                              <p className="truncate text-xs font-bold">{s.displayName}</p>
                              <p className="truncate text-[11px] text-[var(--muted-foreground)]">
                                @{s.handle}
                              </p>
                            </div>
                          </div>
                          <Button size="sm" variant="outline" onClick={() => void addFriend(s.id)}>
                            <UserPlus className="h-3.5 w-3.5" />
                            {t("common.add")}
                          </Button>
                        </div>
                      ))}
                    </div>
                  )}
                </Card>
              </div>
            </div>
          )}
      </div>
    </div>
  );
}
