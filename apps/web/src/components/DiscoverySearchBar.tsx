import * as React from "react";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import {
  Building2,
  CalendarDays,
  Clock,
  Compass,
  Globe,
  Loader2,
  LocateFixed,
  Map as MapIcon,
  MapPin,
  Search,
  Sparkles,
  Tag,
  X,
} from "lucide-react";
import {
  dateKeysToIsoBounds,
  matchCategoriesForQuery,
  scoreEventSearchMatch,
  type EventCardDto,
  type EventCategory,
  type EventSuggestionDto,
  type GeoBounds,
  type GeoPlaceDto,
  type GeoPlaceType,
  type TimeFilter,
  type VenueSuggestionDto,
} from "@festita/shared";
import { formatShortDate, formatTime24, useFestitaLocale, useTranslation } from "@festita/i18n";
import { getApiClient } from "@/lib/api";
import { EventPosterArt } from "@/components/EventPosterArt";
import {
  DiscoveryWhenPopover,
  formatWhenSummary,
} from "@/components/DiscoveryWhenPopover";
import { cn } from "@/lib/utils";

const RECENT_PLACES_KEY = "festita_recent_places_v1";
const MAX_RECENT_PLACES = 5;

export type DiscoveryLocationMode = "auto" | "place" | "map_area" | "anywhere";

function readRecentPlaces(): GeoPlaceDto[] {
  if (typeof window === "undefined") return [];
  try {
    const raw = window.localStorage.getItem(RECENT_PLACES_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter(
        (p): p is GeoPlaceDto =>
          Boolean(p) &&
          typeof p.id === "string" &&
          typeof p.title === "string" &&
          typeof p.latitude === "number" &&
          typeof p.longitude === "number",
      )
      .slice(0, MAX_RECENT_PLACES);
  } catch {
    return [];
  }
}

function saveRecentPlace(place: GeoPlaceDto): GeoPlaceDto[] {
  const existing = readRecentPlaces();
  const next = [
    place,
    ...existing.filter(
      (p) =>
        p.id !== place.id &&
        !(
          p.title.toLowerCase() === place.title.toLowerCase() &&
          p.placeType === place.placeType
        ),
    ),
  ].slice(0, MAX_RECENT_PLACES);
  if (typeof window !== "undefined") {
    try {
      window.localStorage.setItem(RECENT_PLACES_KEY, JSON.stringify(next));
    } catch {
      // Ignore storage quota errors
    }
  }
  return next;
}

function clearStoredRecentPlaces(): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.removeItem(RECENT_PLACES_KEY);
  } catch {
    // ignore
  }
}

function PlaceTypeIcon({
  placeType,
  className = "h-4 w-4",
}: {
  placeType: GeoPlaceType;
  className?: string;
}) {
  switch (placeType) {
    case "country":
      return <Globe className={className} />;
    case "state":
      return <MapIcon className={className} />;
    case "city":
      return <Building2 className={className} />;
    case "neighborhood":
      return <Compass className={className} />;
    default:
      return <MapPin className={className} />;
  }
}

const PLACE_TYPE_KEYS: Record<GeoPlaceType, string> = {
  country: "discover.placeTypeCountry",
  state: "discover.placeTypeState",
  city: "discover.placeTypeCity",
  neighborhood: "discover.placeTypeNeighborhood",
  street: "discover.placeTypeStreet",
  venue: "discover.placeTypeVenue",
};

export interface DiscoverySearchBarProps {
  whatText: string;
  onWhatTextChange: (text: string) => void;
  locationMode: DiscoveryLocationMode;
  placeLabel: string | null;
  activeBounds: GeoBounds | null;
  category?: EventCategory;
  timeFilter: TimeFilter;
  dateFrom: string | null;
  dateTo: string | null;
  onSelectTimeFilter: (preset: TimeFilter) => void;
  onSelectDateRange: (from: string | null, to: string | null) => void;
  biasCoords?: { latitude: number; longitude: number } | null;
  currentEvents: EventCardDto[];
  onSelectEventSuggestion: (evt: EventSuggestionDto) => void;
  onSelectCategorySuggestion: (cat: EventCategory) => void;
  onSelectVenueSuggestion: (venue: VenueSuggestionDto) => void;
  onSelectPlace: (place: GeoPlaceDto) => void;
  onSelectNearMe: () => void;
  onSelectAnywhere: () => void;
  onSubmitWhat?: (text: string) => void;
}

export function DiscoverySearchBar({
  whatText,
  onWhatTextChange,
  locationMode,
  placeLabel,
  activeBounds,
  category,
  timeFilter,
  dateFrom,
  dateTo,
  onSelectTimeFilter,
  onSelectDateRange,
  biasCoords,
  currentEvents,
  onSelectEventSuggestion,
  onSelectCategorySuggestion,
  onSelectVenueSuggestion,
  onSelectPlace,
  onSelectNearMe,
  onSelectAnywhere,
  onSubmitWhat,
}: DiscoverySearchBarProps) {
  const { t } = useTranslation();
  const { locale } = useFestitaLocale();
  const containerRef = React.useRef<HTMLDivElement | null>(null);
  const whatInputRef = React.useRef<HTMLInputElement | null>(null);
  const whereInputRef = React.useRef<HTMLInputElement | null>(null);

  const [activeField, setActiveField] = React.useState<"what" | "where" | "when" | null>(null);
  const [whereDraft, setWhereDraft] = React.useState("");
  const [debouncedWhat, setDebouncedWhat] = React.useState("");
  const [debouncedWhere, setDebouncedWhere] = React.useState("");
  const [whatActiveIdx, setWhatActiveIdx] = React.useState(-1);
  const [whereActiveIdx, setWhereActiveIdx] = React.useState(-1);
  const [recentPlaces, setRecentPlaces] = React.useState<GeoPlaceDto[]>([]);

  // Load recent places client-side to avoid SSR mismatch
  React.useEffect(() => {
    setRecentPlaces(readRecentPlaces());
  }, []);

  // Keep whereDraft synced with external placeLabel when Where is not actively edited
  React.useEffect(() => {
    if (activeField !== "where") {
      setWhereDraft(locationMode === "place" && placeLabel ? placeLabel : "");
    }
  }, [activeField, locationMode, placeLabel]);

  // Debounce "What" suggestions query
  React.useEffect(() => {
    const trimmed = whatText.trim();
    if (!trimmed) {
      setDebouncedWhat("");
      return;
    }
    const timer = window.setTimeout(() => setDebouncedWhat(trimmed), 200);
    return () => window.clearTimeout(timer);
  }, [whatText]);

  // Debounce "Where" geocoding query
  React.useEffect(() => {
    const trimmed = whereDraft.trim();
    if (trimmed.length < 2) {
      setDebouncedWhere("");
      return;
    }
    const timer = window.setTimeout(() => setDebouncedWhere(trimmed), 230);
    return () => window.clearTimeout(timer);
  }, [whereDraft]);

  // Outside click closes dropdown
  React.useEffect(() => {
    const onPointerDown = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setActiveField(null);
      }
    };
    document.addEventListener("mousedown", onPointerDown);
    return () => document.removeEventListener("mousedown", onPointerDown);
  }, []);

  // Remote GIN-indexed "What" suggestions
  const isoDateBounds = React.useMemo(
    () => dateKeysToIsoBounds(dateFrom, dateTo),
    [dateFrom, dateTo],
  );

  const suggestQuery = useQuery({
    queryKey: [
      "event-suggest",
      debouncedWhat,
      category ?? "all",
      timeFilter,
      dateFrom ?? null,
      dateTo ?? null,
      activeBounds?.north ?? null,
      activeBounds?.south ?? null,
      activeBounds?.east ?? null,
      activeBounds?.west ?? null,
    ],
    queryFn: ({ signal }) =>
      getApiClient().suggestEvents(
        {
          q: debouncedWhat,
          category,
          time: timeFilter,
          dateFrom: isoDateBounds.dateFrom,
          dateTo: isoDateBounds.dateTo,
          north: activeBounds?.north,
          south: activeBounds?.south,
          east: activeBounds?.east,
          west: activeBounds?.west,
          limit: 5,
        },
        { signal },
      ),
    enabled: activeField === "what" && debouncedWhat.length >= 1,
    staleTime: 30_000,
    placeholderData: keepPreviousData,
  });

  // Instant zero-latency local pre-matching while remote suggest request is in flight
  const instantLocalSuggestions = React.useMemo(() => {
    const q = whatText.trim();
    if (!q) return { inArea: [] as EventSuggestionDto[], categories: [] as EventCategory[] };
    const localCats = matchCategoriesForQuery(q).slice(0, 3);
    const localEvents = currentEvents
      .map((evt) => ({
        evt,
        score: scoreEventSearchMatch(q, {
          title: evt.title,
          venueName: evt.venueName,
          neighborhood: evt.neighborhood,
          description: evt.description,
          category: evt.category,
          hostDisplayName: evt.host.displayName,
          hostHandle: evt.host.handle,
        }),
      }))
      .filter((x) => x.score > 0)
      .sort((a, b) => b.score - a.score)
      .slice(0, 4)
      .map(
        ({ evt }): EventSuggestionDto => ({
          id: evt.id,
          slug: evt.slug,
          title: evt.title,
          category: evt.category,
          startsAt: evt.startsAt,
          venueName: evt.venueName,
          neighborhood: evt.neighborhood,
          latitude: evt.latitude,
          longitude: evt.longitude,
          isApproximateLocation: evt.isApproximateLocation,
          coverUrl: evt.coverUrl,
          coverPreset: evt.coverPreset,
          goingCount: evt.goingCount,
          inBounds: true,
        }),
      );
    return { inArea: localEvents, categories: localCats };
  }, [whatText, currentEvents]);

  const effectiveSuggest = React.useMemo(() => {
    const trimmed = whatText.trim();
    if (!trimmed) {
      return {
        inArea: [] as EventSuggestionDto[],
        otherPlaces: [] as EventSuggestionDto[],
        categories: [] as EventCategory[],
        venues: [] as VenueSuggestionDto[],
      };
    }
    if (suggestQuery.data && debouncedWhat === trimmed) {
      return suggestQuery.data;
    }
    return {
      inArea: instantLocalSuggestions.inArea,
      otherPlaces: suggestQuery.data?.otherPlaces ?? [],
      categories: instantLocalSuggestions.categories,
      venues: suggestQuery.data?.venues ?? [],
    };
  }, [whatText, debouncedWhat, suggestQuery.data, instantLocalSuggestions]);

  // Remote geocoding for "Where" (discovery mode prioritizes cities, neighborhoods, states, countries)
  const whereQuery = useQuery({
    queryKey: [
      "geo-discovery",
      debouncedWhere,
      biasCoords ? `${biasCoords.latitude.toFixed(1)},${biasCoords.longitude.toFixed(1)}` : "none",
      locale,
    ],
    queryFn: ({ signal }) =>
      getApiClient().searchPlaces(debouncedWhere, {
        lat: biasCoords?.latitude,
        lng: biasCoords?.longitude,
        limit: 6,
        mode: "discovery",
        lang: locale,
        signal,
      }),
    enabled: activeField === "where" && debouncedWhere.length >= 2,
    staleTime: 5 * 60_000,
    gcTime: 15 * 60_000,
    placeholderData: keepPreviousData,
  });

  const placeResults = debouncedWhere.length >= 2 ? (whereQuery.data?.places ?? []) : [];

  // Flatten selectable "What" items for keyboard navigation
  const flatWhatItems = React.useMemo(() => {
    const items: Array<
      | { kind: "event"; data: EventSuggestionDto }
      | { kind: "venue"; data: VenueSuggestionDto }
      | { kind: "category"; data: EventCategory }
    > = [];
    for (const evt of effectiveSuggest.inArea) items.push({ kind: "event", data: evt });
    for (const evt of effectiveSuggest.otherPlaces) items.push({ kind: "event", data: evt });
    for (const venue of effectiveSuggest.venues) items.push({ kind: "venue", data: venue });
    for (const cat of effectiveSuggest.categories) items.push({ kind: "category", data: cat });
    return items;
  }, [effectiveSuggest]);

  React.useEffect(() => {
    setWhatActiveIdx(-1);
  }, [whatText]);

  React.useEffect(() => {
    setWhereActiveIdx(placeResults.length > 0 ? 0 : -1);
  }, [debouncedWhere, placeResults.length]);

  const handleChoosePlace = (place: GeoPlaceDto) => {
    const updated = saveRecentPlace(place);
    setRecentPlaces(updated);
    setWhereDraft(place.title);
    setActiveField(null);
    onSelectPlace(place);
  };

  const handleChooseEvent = (evt: EventSuggestionDto) => {
    setActiveField(null);
    onSelectEventSuggestion(evt);
  };

  const handleChooseVenue = (venue: VenueSuggestionDto) => {
    setActiveField(null);
    onSelectVenueSuggestion(venue);
  };

  const handleChooseCategory = (cat: EventCategory) => {
    setActiveField(null);
    onSelectCategorySuggestion(cat);
  };

  const wherePlaceholder =
    locationMode === "map_area"
      ? t("discover.mapArea")
      : locationMode === "anywhere"
        ? t("discover.anywhere")
        : t("discover.searchWherePlaceholder");

  const showWhatDropdown = activeField === "what" && whatText.trim().length > 0;
  const showWhereDropdown = activeField === "where";
  const showWhenPopover = activeField === "when";
  const whenSummary = formatWhenSummary(
    timeFilter,
    dateFrom,
    dateTo,
    locale,
    (k, opts) => String(t(k as never, opts as never)),
  );

  return (
    <div ref={containerRef} className="relative w-full lg:max-w-[920px]">
      {/* 3-Segment Command Pill Bar ("What" | "Where" | "When") */}
      <div
        className={cn(
          "flex flex-col divide-y divide-[var(--border)] rounded-[22px] border bg-[var(--card)] shadow-[0_2px_12px_rgba(11,31,30,0.06)] transition-all md:flex-row md:items-center md:divide-x md:divide-y-0 md:rounded-full",
          activeField
            ? "border-[var(--primary)]/50 shadow-[0_10px_30px_rgba(11,31,30,0.12)] ring-2 ring-[var(--primary)]/15"
            : "border-[var(--border)] hover:border-[var(--border-strong)]",
        )}
      >
        {/* WHAT field */}
        <div
          className={cn(
            "relative flex min-w-0 flex-[1.2] items-center gap-2.5 px-4 py-2.5 md:py-2",
            activeField === "what" &&
              "rounded-t-[22px] bg-[var(--secondary)]/55 md:rounded-l-full md:rounded-tr-none",
          )}
        >
          <Search className="h-4 w-4 shrink-0 text-[var(--primary)]" />
          <div className="min-w-0 flex-1">
            <label
              htmlFor="discover-what-input"
              className="block text-[10px] font-extrabold uppercase tracking-wider text-[var(--muted-foreground)]"
            >
              {t("discover.searchWhatLabel")}
            </label>
            <input
              ref={whatInputRef}
              id="discover-what-input"
              type="text"
              autoComplete="off"
              placeholder={t("discover.searchWhatPlaceholder")}
              value={whatText}
              onFocus={() => setActiveField("what")}
              onChange={(e) => {
                onWhatTextChange(e.target.value);
                if (activeField !== "what") setActiveField("what");
              }}
              onKeyDown={(e) => {
                if (e.key === "Escape") {
                  setActiveField(null);
                  whatInputRef.current?.blur();
                  return;
                }
                if (e.key === "ArrowDown" && flatWhatItems.length > 0) {
                  e.preventDefault();
                  setWhatActiveIdx((i) => (i + 1) % flatWhatItems.length);
                } else if (e.key === "ArrowUp" && flatWhatItems.length > 0) {
                  e.preventDefault();
                  setWhatActiveIdx((i) => (i <= 0 ? flatWhatItems.length - 1 : i - 1));
                } else if (e.key === "Enter") {
                  e.preventDefault();
                  const selected = whatActiveIdx >= 0 ? flatWhatItems[whatActiveIdx] : null;
                  if (selected) {
                    if (selected.kind === "event") handleChooseEvent(selected.data);
                    else if (selected.kind === "venue") handleChooseVenue(selected.data);
                    else handleChooseCategory(selected.data);
                  } else {
                    setActiveField(null);
                    onSubmitWhat?.(whatText.trim());
                  }
                }
              }}
              className="w-full bg-transparent text-sm font-semibold text-[var(--foreground)] placeholder:font-normal placeholder:text-[var(--muted-foreground)] focus:outline-none"
            />
          </div>
          {whatText ? (
            <button
              type="button"
              aria-label={t("common.reset")}
              onClick={() => {
                onWhatTextChange("");
                whatInputRef.current?.focus();
              }}
              className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-[var(--muted-foreground)] transition-colors hover:bg-[var(--secondary)] hover:text-[var(--foreground)] cursor-pointer"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          ) : null}
        </div>

        {/* WHERE field */}
        <div
          className={cn(
            "relative flex min-w-0 flex-1 items-center gap-2.5 px-4 py-2.5 md:py-2",
            activeField === "where" && "bg-[var(--secondary)]/55",
          )}
        >
          <MapPin
            className={cn(
              "h-4 w-4 shrink-0",
              locationMode === "place" ? "text-[var(--primary)]" : "text-[var(--muted-foreground)]",
            )}
          />
          <div className="min-w-0 flex-1">
            <label
              htmlFor="discover-where-input"
              className="block text-[10px] font-extrabold uppercase tracking-wider text-[var(--muted-foreground)]"
            >
              {t("discover.searchWhereLabel")}
            </label>
            <input
              ref={whereInputRef}
              id="discover-where-input"
              type="text"
              autoComplete="off"
              placeholder={wherePlaceholder}
              value={whereDraft}
              onFocus={() => {
                setActiveField("where");
                if (locationMode !== "place") setWhereDraft("");
              }}
              onChange={(e) => {
                setWhereDraft(e.target.value);
                if (activeField !== "where") setActiveField("where");
              }}
              onKeyDown={(e) => {
                if (e.key === "Escape") {
                  setActiveField(null);
                  whereInputRef.current?.blur();
                  return;
                }
                if (e.key === "ArrowDown" && placeResults.length > 0) {
                  e.preventDefault();
                  setWhereActiveIdx((i) => (i + 1) % placeResults.length);
                } else if (e.key === "ArrowUp" && placeResults.length > 0) {
                  e.preventDefault();
                  setWhereActiveIdx((i) => (i <= 0 ? placeResults.length - 1 : i - 1));
                } else if (e.key === "Enter") {
                  e.preventDefault();
                  const chosen =
                    placeResults[whereActiveIdx >= 0 ? whereActiveIdx : 0] ?? null;
                  if (chosen) {
                    handleChoosePlace(chosen);
                  }
                }
              }}
              className={cn(
                "w-full bg-transparent text-sm font-semibold text-[var(--foreground)] focus:outline-none",
                locationMode === "map_area" || locationMode === "anywhere"
                  ? "placeholder:font-semibold placeholder:text-[var(--foreground)]/75"
                  : "placeholder:font-normal placeholder:text-[var(--muted-foreground)]",
              )}
            />
          </div>
          {whereQuery.isFetching && activeField === "where" && debouncedWhere.length >= 2 ? (
            <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin text-[var(--muted-foreground)]" />
          ) : whereDraft || locationMode === "place" ? (
            <button
              type="button"
              aria-label={t("discover.anywhere")}
              onClick={() => {
                setWhereDraft("");
                setActiveField(null);
                onSelectAnywhere();
              }}
              className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-[var(--muted-foreground)] transition-colors hover:bg-[var(--secondary)] hover:text-[var(--foreground)] cursor-pointer"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          ) : null}
        </div>

        {/* WHEN field */}
        <div
          className={cn(
            "relative flex min-w-0 flex-[0.9] items-center gap-2.5 px-4 py-2.5 md:py-2",
            activeField === "when" &&
              "rounded-b-[22px] bg-[var(--secondary)]/55 md:rounded-r-full md:rounded-bl-none",
          )}
        >
          <button
            id="discover-when-trigger"
            type="button"
            aria-expanded={showWhenPopover}
            aria-haspopup="dialog"
            onClick={() => setActiveField((prev) => (prev === "when" ? null : "when"))}
            className="flex min-w-0 flex-1 items-center gap-2.5 text-left cursor-pointer"
          >
            <CalendarDays
              className={cn(
                "h-4 w-4 shrink-0",
                whenSummary.isActive ? "text-[var(--primary)]" : "text-[var(--muted-foreground)]",
              )}
            />
            <div className="min-w-0 flex-1">
              <span className="block text-[10px] font-extrabold uppercase tracking-wider text-[var(--muted-foreground)]">
                {t("discover.searchWhenLabel")}
              </span>
              <span
                className={cn(
                  "block truncate text-sm",
                  whenSummary.isActive
                    ? "font-bold text-[var(--foreground)]"
                    : "font-normal text-[var(--muted-foreground)]",
                )}
              >
                {whenSummary.label}
              </span>
            </div>
          </button>

          {whenSummary.isActive && (
            <button
              type="button"
              aria-label={t("discover.whenClearDates")}
              onClick={() => {
                onSelectTimeFilter("all");
              }}
              className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-[var(--muted-foreground)] transition-colors hover:bg-[var(--secondary)] hover:text-[var(--foreground)] cursor-pointer"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          )}
        </div>
      </div>

      {/* WHAT Autocomplete Dropdown */}
      {showWhatDropdown && (
        <div
          role="listbox"
          className="absolute left-0 right-0 top-[calc(100%+8px)] z-50 max-h-[440px] overflow-y-auto rounded-[22px] border border-[var(--border)] bg-[var(--card)] p-2 shadow-[0_18px_46px_rgba(11,31,30,0.2)]"
        >
          {/* Matching Categories */}
          {effectiveSuggest.categories.length > 0 && (
            <div className="mb-2 px-2 pt-1">
              <p className="mb-1.5 text-[10px] font-extrabold uppercase tracking-wider text-[var(--muted-foreground)]">
                {t("discover.categoriesHeading")}
              </p>
              <div className="flex flex-wrap gap-1.5">
                {effectiveSuggest.categories.map((cat) => (
                  <button
                    key={cat}
                    type="button"
                    onMouseDown={(e) => {
                      e.preventDefault();
                      handleChooseCategory(cat);
                    }}
                    className="inline-flex items-center gap-1.5 rounded-full border border-[var(--border)] bg-[var(--secondary)] px-3 py-1 text-xs font-bold text-[var(--foreground)] transition-colors hover:border-[var(--primary)] hover:bg-[var(--fiesta-tint)] hover:text-[var(--primary)] cursor-pointer"
                  >
                    <Tag className="h-3 w-3" />
                    {t(`categories.${cat}`)}
                  </button>
                ))}
              </div>
            </div>
          )}

          {/* Events in current area */}
          {effectiveSuggest.inArea.length > 0 && (
            <div className="mb-1">
              <p className="px-2.5 pb-1 pt-1 text-[10px] font-extrabold uppercase tracking-wider text-[var(--muted-foreground)]">
                {t("discover.eventsInAreaHeading")}
              </p>
              {effectiveSuggest.inArea.map((evt, idx) => {
                const isActive = whatActiveIdx === idx;
                return (
                  <button
                    key={evt.id}
                    type="button"
                    onMouseDown={(e) => {
                      e.preventDefault();
                      handleChooseEvent(evt);
                    }}
                    className={cn(
                      "flex w-full items-center gap-3 rounded-2xl px-2.5 py-2 text-left transition-colors cursor-pointer",
                      isActive ? "bg-[var(--secondary)]" : "hover:bg-[var(--secondary)]/70",
                    )}
                  >
                    <div className="h-11 w-11 shrink-0 overflow-hidden rounded-xl border border-[var(--border)]">
                      <EventPosterArt
                        coverUrl={evt.coverUrl}
                        coverPreset={evt.coverPreset}
                        title={evt.title}
                      />
                    </div>
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-sm font-bold text-[var(--foreground)]">
                        {evt.title}
                      </p>
                      <p className="truncate text-xs text-[var(--muted-foreground)]">
                        <span className="font-semibold text-[var(--primary)]">
                          {t("common.atTime", {
                            date: formatShortDate(evt.startsAt, locale),
                            time: formatTime24(evt.startsAt, locale),
                          })}
                        </span>
                        {" · "}
                        {evt.venueName}, {evt.neighborhood}
                      </p>
                    </div>
                    <span className="shrink-0 rounded-full bg-[var(--background)] px-2 py-0.5 text-[11px] font-bold text-[var(--muted-foreground)]">
                      {t("common.goingCount", { count: evt.goingCount })}
                    </span>
                  </button>
                );
              })}
            </div>
          )}

          {/* Events in other places */}
          {effectiveSuggest.otherPlaces.length > 0 && (
            <div className="mb-1 border-t border-[var(--border)] pt-1.5">
              <p className="px-2.5 pb-1 pt-1 text-[10px] font-extrabold uppercase tracking-wider text-[var(--muted-foreground)]">
                {t("discover.eventsElsewhereHeading")}
              </p>
              {effectiveSuggest.otherPlaces.map((evt, localIdx) => {
                const globalIdx = effectiveSuggest.inArea.length + localIdx;
                const isActive = whatActiveIdx === globalIdx;
                return (
                  <button
                    key={evt.id}
                    type="button"
                    onMouseDown={(e) => {
                      e.preventDefault();
                      handleChooseEvent(evt);
                    }}
                    className={cn(
                      "flex w-full items-center gap-3 rounded-2xl px-2.5 py-2 text-left transition-colors cursor-pointer",
                      isActive ? "bg-[var(--secondary)]" : "hover:bg-[var(--secondary)]/70",
                    )}
                  >
                    <div className="h-11 w-11 shrink-0 overflow-hidden rounded-xl border border-[var(--border)]">
                      <EventPosterArt
                        coverUrl={evt.coverUrl}
                        coverPreset={evt.coverPreset}
                        title={evt.title}
                      />
                    </div>
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-sm font-bold text-[var(--foreground)]">
                        {evt.title}
                      </p>
                      <p className="truncate text-xs text-[var(--muted-foreground)]">
                        <span className="font-semibold text-[var(--primary)]">
                          {t("common.atTime", {
                            date: formatShortDate(evt.startsAt, locale),
                            time: formatTime24(evt.startsAt, locale),
                          })}
                        </span>
                        {" · "}
                        {evt.neighborhood}
                      </p>
                    </div>
                    <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-[var(--secondary)] px-2 py-0.5 text-[10px] font-bold text-[var(--foreground)]">
                      <MapPin className="h-3 w-3 text-[var(--primary)]" />
                      {evt.neighborhood}
                    </span>
                  </button>
                );
              })}
            </div>
          )}

          {/* Matching Venues */}
          {effectiveSuggest.venues.length > 0 && (
            <div className="mb-1 border-t border-[var(--border)] pt-1.5">
              <p className="px-2.5 pb-1 pt-1 text-[10px] font-extrabold uppercase tracking-wider text-[var(--muted-foreground)]">
                {t("discover.venuesHeading")}
              </p>
              {effectiveSuggest.venues.map((venue, localIdx) => {
                const globalIdx =
                  effectiveSuggest.inArea.length + effectiveSuggest.otherPlaces.length + localIdx;
                const isActive = whatActiveIdx === globalIdx;
                return (
                  <button
                    key={`${venue.label}-${venue.neighborhood}`}
                    type="button"
                    onMouseDown={(e) => {
                      e.preventDefault();
                      handleChooseVenue(venue);
                    }}
                    className={cn(
                      "flex w-full items-center gap-2.5 rounded-xl px-2.5 py-2 text-left transition-colors cursor-pointer",
                      isActive ? "bg-[var(--secondary)]" : "hover:bg-[var(--secondary)]/70",
                    )}
                  >
                    <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-[var(--secondary)] text-[var(--foreground)]">
                      <Sparkles className="h-3.5 w-3.5 text-[var(--primary)]" />
                    </span>
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-sm font-bold text-[var(--foreground)]">
                        {venue.label}
                      </p>
                      <p className="truncate text-xs text-[var(--muted-foreground)]">
                        {venue.neighborhood}
                      </p>
                    </div>
                  </button>
                );
              })}
            </div>
          )}

          {/* Loading / Empty states */}
          {flatWhatItems.length === 0 && (
            <div className="flex items-center gap-2 px-3 py-3 text-xs text-[var(--muted-foreground)]">
              {suggestQuery.isFetching ? (
                <>
                  <Loader2 className="h-3.5 w-3.5 animate-spin text-[var(--primary)]" />
                  <span>{t("discover.searchingEvents")}</span>
                </>
              ) : (
                <span>{t("discover.noSuggestionsFound")}</span>
              )}
            </div>
          )}

          {/* Footer quick-apply action */}
          <div className="mt-1 border-t border-[var(--border)] pt-1">
            <button
              type="button"
              onMouseDown={(e) => {
                e.preventDefault();
                setActiveField(null);
                onSubmitWhat?.(whatText.trim());
              }}
              className="flex w-full items-center gap-2 rounded-xl px-2.5 py-2 text-left text-xs font-bold text-[var(--primary)] transition-colors hover:bg-[var(--fiesta-tint)] cursor-pointer"
            >
              <Search className="h-3.5 w-3.5" />
              <span className="truncate">
                {t("discover.searchForQuery", { query: whatText.trim() })}
              </span>
            </button>
          </div>
        </div>
      )}

      {/* WHERE Autocomplete Dropdown */}
      {showWhereDropdown && (
        <div
          role="listbox"
          className="absolute left-0 right-0 top-[calc(100%+8px)] z-50 max-h-[420px] overflow-y-auto rounded-[22px] border border-[var(--border)] bg-[var(--card)] p-2 shadow-[0_18px_46px_rgba(11,31,30,0.2)]"
        >
          {whereDraft.trim().length < 2 ? (
            <div className="space-y-1">
              {/* Near me */}
              <button
                type="button"
                onMouseDown={(e) => {
                  e.preventDefault();
                  setActiveField(null);
                  onSelectNearMe();
                }}
                className="flex w-full items-center gap-3 rounded-2xl px-2.5 py-2.5 text-left transition-colors hover:bg-[var(--secondary)] cursor-pointer"
              >
                <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-[var(--fiesta-tint)] text-[var(--primary)]">
                  <LocateFixed className="h-4 w-4" />
                </span>
                <div className="min-w-0 flex-1">
                  <p className="text-sm font-bold text-[var(--foreground)]">
                    {t("discover.nearMe")}
                  </p>
                  <p className="text-xs text-[var(--muted-foreground)]">
                    {t("discover.nearMeSub")}
                  </p>
                </div>
              </button>

              {/* Anywhere */}
              <button
                type="button"
                onMouseDown={(e) => {
                  e.preventDefault();
                  setWhereDraft("");
                  setActiveField(null);
                  onSelectAnywhere();
                }}
                className="flex w-full items-center gap-3 rounded-2xl px-2.5 py-2.5 text-left transition-colors hover:bg-[var(--secondary)] cursor-pointer"
              >
                <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-[var(--secondary)] text-[var(--foreground)]">
                  <Globe className="h-4 w-4" />
                </span>
                <div className="min-w-0 flex-1">
                  <p className="text-sm font-bold text-[var(--foreground)]">
                    {t("discover.anywhere")}
                  </p>
                  <p className="text-xs text-[var(--muted-foreground)]">
                    {t("discover.anywhereSub")}
                  </p>
                </div>
              </button>

              {/* Recent places */}
              {recentPlaces.length > 0 && (
                <div className="border-t border-[var(--border)] pt-2">
                  <div className="flex items-center justify-between px-2.5 pb-1">
                    <p className="text-[10px] font-extrabold uppercase tracking-wider text-[var(--muted-foreground)]">
                      {t("discover.recentPlaces")}
                    </p>
                    <button
                      type="button"
                      onMouseDown={(e) => {
                        e.preventDefault();
                        clearStoredRecentPlaces();
                        setRecentPlaces([]);
                      }}
                      className="text-[11px] font-bold text-[var(--muted-foreground)] hover:text-[var(--primary)] cursor-pointer"
                    >
                      {t("discover.clearRecent")}
                    </button>
                  </div>
                  {recentPlaces.map((place) => (
                    <button
                      key={place.id}
                      type="button"
                      onMouseDown={(e) => {
                        e.preventDefault();
                        handleChoosePlace(place);
                      }}
                      className="flex w-full items-center gap-3 rounded-2xl px-2.5 py-2 text-left transition-colors hover:bg-[var(--secondary)] cursor-pointer"
                    >
                      <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-[var(--secondary)] text-[var(--muted-foreground)]">
                        <Clock className="h-3.5 w-3.5" />
                      </span>
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-sm font-bold text-[var(--foreground)]">
                          {place.title}
                        </p>
                        {place.subtitle && (
                          <p className="truncate text-xs text-[var(--muted-foreground)]">
                            {place.subtitle}
                          </p>
                        )}
                      </div>
                      <span className="shrink-0 rounded-full bg-[var(--secondary)] px-2 py-0.5 text-[10px] font-bold text-[var(--muted-foreground)]">
                        {t(PLACE_TYPE_KEYS[place.placeType] as never)}
                      </span>
                    </button>
                  ))}
                </div>
              )}
            </div>
          ) : (
            <div>
              <p className="px-2.5 pb-1 pt-1 text-[10px] font-extrabold uppercase tracking-wider text-[var(--muted-foreground)]">
                {t("discover.placesHeading")}
              </p>
              {whereQuery.isFetching && placeResults.length === 0 ? (
                <div className="flex items-center gap-2 px-3 py-3 text-xs text-[var(--muted-foreground)]">
                  <Loader2 className="h-3.5 w-3.5 animate-spin text-[var(--primary)]" />
                  <span>{t("discover.searchingPlaces")}</span>
                </div>
              ) : placeResults.length === 0 ? (
                <p className="px-3 py-3 text-xs text-[var(--muted-foreground)]">
                  {t("discover.noPlacesFound")}
                </p>
              ) : (
                placeResults.map((place, idx) => {
                  const isActive = idx === whereActiveIdx;
                  return (
                    <button
                      key={place.id}
                      type="button"
                      onMouseDown={(e) => {
                        e.preventDefault();
                        handleChoosePlace(place);
                      }}
                      className={cn(
                        "flex w-full items-center gap-3 rounded-2xl px-2.5 py-2 text-left transition-colors cursor-pointer",
                        isActive ? "bg-[var(--secondary)]" : "hover:bg-[var(--secondary)]/70",
                      )}
                    >
                      <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-[var(--secondary)] text-[var(--primary)]">
                        <PlaceTypeIcon placeType={place.placeType} />
                      </span>
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-sm font-bold text-[var(--foreground)]">
                          {place.title}
                        </p>
                        {place.subtitle && (
                          <p className="truncate text-xs text-[var(--muted-foreground)]">
                            {place.subtitle}
                          </p>
                        )}
                      </div>
                      <span className="shrink-0 rounded-full border border-[var(--border)] bg-[var(--background)] px-2 py-0.5 text-[10px] font-bold text-[var(--muted-foreground)]">
                        {t(PLACE_TYPE_KEYS[place.placeType] as never)}
                      </span>
                    </button>
                  );
                })
              )}
            </div>
          )}
        </div>
      )}
      {/* WHEN Calendar Range Popover */}
      {showWhenPopover && (
        <DiscoveryWhenPopover
          timeFilter={timeFilter}
          dateFrom={dateFrom}
          dateTo={dateTo}
          onSelectPreset={onSelectTimeFilter}
          onSelectRange={onSelectDateRange}
          onClose={() => setActiveField(null)}
        />
      )}
    </div>
  );
}
