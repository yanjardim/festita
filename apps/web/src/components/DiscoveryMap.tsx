import * as React from "react";
import { Link } from "@tanstack/react-router";
import {
  Check,
  Loader2,
  MapPin,
  Maximize2,
  Minimize2,
  RefreshCw,
  X,
} from "lucide-react";
import {
  clusterMapEvents,
  haveGeoBoundsChanged,
  resolveEventDistanceKm,
  type EventCardDto,
  type GeoBounds,
} from "@festita/shared";
import {
  formatEventDistance,
  formatShortDate,
  formatTime24,
  useFestitaLocale,
  useTranslation,
  type SupportedLocale,
} from "@festita/i18n";
import {
  Map,
  MapAnchoredOverlay,
  MapControls,
  MapMarker,
  useMap,
  type MapBoundsChangeMeta,
  type MapBoundsPayload,
} from "./ui/map";
import { DistancePill } from "./DistancePill";
import { EventPosterArt } from "./EventPosterArt";
import { AvatarStack } from "./UserAvatar";
import { Badge } from "./ui/badge";
import { Button } from "./ui/button";
import { useUserLocation } from "@/lib/location";
import { cn, isHappeningTonight } from "@/lib/utils";

export interface DiscoveryMapCameraTarget {
  bounds?: GeoBounds;
  center?: { latitude: number; longitude: number };
  zoom?: number;
  programmatic?: boolean;
  nonce: number;
}

function CameraTargetBridge({ target }: { target: DiscoveryMapCameraTarget | null }) {
  const { map, isLoaded } = useMap();
  const lastNonceRef = React.useRef<number | null>(null);

  React.useEffect(() => {
    if (!map || !isLoaded || !target || target.nonce === lastNonceRef.current) return;
    lastNonceRef.current = target.nonce;
    const eventData = target.programmatic ? { festitaProgrammatic: true } : undefined;

    if (target.bounds) {
      const { west, south, east, north } = target.bounds;
      const latSpan = Math.abs(north - south);
      const lngSpan = Math.abs(east - west);
      if (latSpan < 0.001 && lngSpan < 0.001) {
        map.easeTo(
          {
            center: [(west + east) / 2, (south + north) / 2],
            zoom: target.zoom ?? 15,
            duration: 520,
          },
          eventData,
        );
      } else {
        map.fitBounds(
          [
            [west, south],
            [east, north],
          ],
          {
            padding: 48,
            maxZoom: target.zoom ?? 15.5,
            duration: 520,
          },
          eventData,
        );
      }
      return;
    }

    if (target.center) {
      map.easeTo(
        {
          center: [target.center.longitude, target.center.latitude],
          zoom: target.zoom ?? Math.max(map.getZoom(), 13.5),
          duration: 520,
        },
        eventData,
      );
    }
  }, [map, isLoaded, target]);

  return null;
}

function MapFlySync({ selectedEvent }: { selectedEvent: EventCardDto | null }) {
  const { map } = useMap();
  const prevIdRef = React.useRef<string | null>(null);

  React.useEffect(() => {
    if (!map || !selectedEvent) {
      prevIdRef.current = null;
      return;
    }
    if (prevIdRef.current === selectedEvent.id) return;
    prevIdRef.current = selectedEvent.id;

    // Only ease camera when the selected pin is close to or outside the viewport edge,
    // flagged as programmatic so it never triggers a refetch loop.
    const bounds = map.getBounds();
    const latPad = (bounds.getNorth() - bounds.getSouth()) * 0.2;
    const lngPad = (bounds.getEast() - bounds.getWest()) * 0.16;
    const comfortablyInside =
      selectedEvent.latitude <= bounds.getNorth() - latPad &&
      selectedEvent.latitude >= bounds.getSouth() + latPad &&
      selectedEvent.longitude <= bounds.getEast() - lngPad &&
      selectedEvent.longitude >= bounds.getWest() + lngPad;

    if (!comfortablyInside) {
      map.easeTo(
        {
          center: [selectedEvent.longitude, selectedEvent.latitude],
          duration: 360,
        },
        { festitaProgrammatic: true },
      );
    }
  }, [map, selectedEvent]);

  return null;
}

function ClusterZoomBridge({
  clusterTarget,
  onConsumed,
}: {
  clusterTarget: { bounds: GeoBounds; latitude: number; longitude: number } | null;
  onConsumed: () => void;
}) {
  const { map } = useMap();

  React.useEffect(() => {
    if (!map || !clusterTarget) return;
    const { bounds, latitude, longitude } = clusterTarget;
    const latSpan = Math.abs(bounds.north - bounds.south);
    const lngSpan = Math.abs(bounds.east - bounds.west);

    if (latSpan < 0.001 && lngSpan < 0.001) {
      map.easeTo({
        center: [longitude, latitude],
        zoom: Math.min(16, Math.max(map.getZoom() + 2.2, 14.5)),
        duration: 420,
      });
    } else {
      map.fitBounds(
        [
          [bounds.west, bounds.south],
          [bounds.east, bounds.north],
        ],
        { padding: 72, maxZoom: 15.5, duration: 420 },
      );
    }
    onConsumed();
  }, [map, clusterTarget, onConsumed]);

  return null;
}

interface EventMarkerPinProps {
  event: EventCardDto;
  isSelected: boolean;
  isHovered: boolean;
  isVisited: boolean;
  locale: SupportedLocale;
  friendBadgeTitle: string;
  onSelect: (event: EventCardDto) => void;
  onHover?: (id: string | null) => void;
}

const EventMarkerPin = React.memo(function EventMarkerPin({
  event,
  isSelected,
  isHovered,
  isVisited,
  locale,
  friendBadgeTitle,
  onSelect,
  onHover,
}: EventMarkerPinProps) {
  const hasFriends = event.friendsGoing.length > 0;
  const timeLabel = formatTime24(event.startsAt, locale);
  const handleClick = React.useCallback(() => {
    onSelect(event);
  }, [onSelect, event]);
  const handleEnter = React.useCallback(() => {
    onHover?.(event.id);
  }, [onHover, event.id]);
  const handleLeave = React.useCallback(() => {
    onHover?.(null);
  }, [onHover]);

  const zIndex = isSelected ? 40 : isHovered ? 35 : hasFriends ? 15 : 5;

  return (
    <MapMarker
      longitude={event.longitude}
      latitude={event.latitude}
      anchor="center"
      zIndex={zIndex}
      ariaLabel={`${timeLabel} — ${event.title}`}
      onClick={handleClick}
      onMouseEnter={handleEnter}
      onMouseLeave={handleLeave}
    >
      <div
        className={cn(
          "relative flex select-none items-center gap-1.5 rounded-full px-3 py-1.5 text-xs font-extrabold tracking-tight transition-all duration-150",
          isSelected
            ? "scale-110 bg-[var(--primary)] text-white shadow-[0_8px_22px_rgba(242,46,91,0.4)] ring-2 ring-white"
            : isHovered
              ? "scale-110 bg-[#0B1F1E] text-white shadow-[0_8px_20px_rgba(11,31,30,0.34)] ring-2 ring-white"
              : isVisited
                ? "bg-[#EFEAE0] text-[#3F4E4B] shadow-[0_3px_10px_rgba(11,31,30,0.16)] ring-1 ring-[#0B1F1E]/15 hover:scale-105"
                : "bg-white text-[#0B1F1E] shadow-[0_4px_14px_rgba(11,31,30,0.2)] ring-1 ring-[#0B1F1E]/12 hover:scale-105",
        )}
      >
        <span className="tabular-nums">{timeLabel}</span>
        {hasFriends && (
          <span
            title={friendBadgeTitle}
            className={cn(
              "h-2 w-2 rounded-full",
              isSelected ? "bg-[#FFE082]" : "bg-[var(--accent)]",
            )}
          />
        )}
      </div>
    </MapMarker>
  );
});

interface ClusterMarkerPinProps {
  count: number;
  latitude: number;
  longitude: number;
  hasFriends: boolean;
  label: string;
  onPress: () => void;
}

const ClusterMarkerPin = React.memo(function ClusterMarkerPin({
  count,
  latitude,
  longitude,
  hasFriends,
  label,
  onPress,
}: ClusterMarkerPinProps) {
  return (
    <MapMarker
      longitude={longitude}
      latitude={latitude}
      anchor="center"
      zIndex={20}
      ariaLabel={label}
      onClick={onPress}
    >
      <div className="relative flex h-10 min-w-10 select-none items-center justify-center gap-1 rounded-full bg-[#0B1F1E] px-3 text-xs font-extrabold text-[#F8F6F1] shadow-[0_6px_18px_rgba(11,31,30,0.34)] ring-2 ring-white transition-transform duration-150 hover:scale-110">
        <span className="tabular-nums">{count}</span>
        {hasFriends && <span className="h-2 w-2 rounded-full bg-[var(--accent)]" />}
      </div>
    </MapMarker>
  );
});

export interface DiscoveryMapProps {
  events: EventCardDto[];
  isFetching?: boolean;
  hoveredEventId: string | null;
  selectedEvent: EventCardDto | null;
  cameraTarget?: DiscoveryMapCameraTarget | null;
  initialBounds?: GeoBounds | null;
  isExpanded?: boolean;
  onToggleExpand?: () => void;
  onHoverEvent?: (id: string | null) => void;
  onSelectEvent: (event: EventCardDto | null) => void;
  onSearchArea: (bounds: MapBoundsPayload, meta?: { isUserAction: boolean }) => void;
  onLocateUser?: (coords: { latitude: number; longitude: number }) => void;
}

export function DiscoveryMap({
  events,
  isFetching = false,
  hoveredEventId,
  selectedEvent,
  cameraTarget = null,
  initialBounds = null,
  isExpanded = false,
  onToggleExpand,
  onHoverEvent,
  onSelectEvent,
  onSearchArea,
  onLocateUser,
}: DiscoveryMapProps) {
  const { t } = useTranslation();
  const { locale } = useFestitaLocale();
  const {
    coords: userCoords,
    unit: distanceUnit,
    isApproximate: distanceIsApproximate,
  } = useUserLocation();
  const [autoSearch, setAutoSearch] = React.useState(true);
  const [viewportBounds, setViewportBounds] = React.useState<MapBoundsPayload | null>(null);
  const [pendingManualBounds, setPendingManualBounds] = React.useState<MapBoundsPayload | null>(
    null,
  );
  const [visitedIds, setVisitedIds] = React.useState<Set<string>>(() => new Set());
  const [clusterTarget, setClusterTarget] = React.useState<{
    bounds: GeoBounds;
    latitude: number;
    longitude: number;
  } | null>(null);

  const lastCommittedBoundsRef = React.useRef<MapBoundsPayload | null>(null);
  const debounceTimerRef = React.useRef<number | null>(null);
  const onSearchAreaRef = React.useRef(onSearchArea);
  const autoSearchRef = React.useRef(autoSearch);
  onSearchAreaRef.current = onSearchArea;
  autoSearchRef.current = autoSearch;

  // Capture initial center once so subsequent viewport refreshes never reset camera
  const initialCenter = React.useMemo<[number, number]>(
    () =>
      initialBounds
        ? [(initialBounds.west + initialBounds.east) / 2, (initialBounds.south + initialBounds.north) / 2]
        : events[0]
          ? [events[0].longitude, events[0].latitude]
          : [-46.671, -23.562],
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [],
  );

  // Sync lastCommittedBoundsRef when parent programmatically moves camera to a searched place
  // so the resulting animation never triggers a duplicate fetch or overwrites the place label.
  React.useEffect(() => {
    if (cameraTarget?.programmatic && cameraTarget.bounds) {
      lastCommittedBoundsRef.current = cameraTarget.bounds;
      setPendingManualBounds(null);
    }
  }, [cameraTarget]);

  React.useEffect(() => {
    return () => {
      if (debounceTimerRef.current !== null) {
        window.clearTimeout(debounceTimerRef.current);
      }
    };
  }, []);

  const commitBounds = React.useCallback(
    (bounds: MapBoundsPayload, isUserAction: boolean) => {
      lastCommittedBoundsRef.current = bounds;
      setPendingManualBounds(null);
      onSearchAreaRef.current(bounds, { isUserAction });
    },
    [],
  );

  const handleBoundsChange = React.useCallback(
    (bounds: MapBoundsPayload, meta: MapBoundsChangeMeta) => {
      setViewportBounds(bounds);

      if (!meta.isInitial && !meta.isUserAction) return;
      if (!haveGeoBoundsChanged(lastCommittedBoundsRef.current, bounds)) return;

      if (debounceTimerRef.current !== null) {
        window.clearTimeout(debounceTimerRef.current);
        debounceTimerRef.current = null;
      }

      if (meta.isInitial) {
        commitBounds(bounds, false);
        return;
      }

      if (autoSearchRef.current) {
        debounceTimerRef.current = window.setTimeout(() => {
          commitBounds(bounds, true);
        }, 260);
      } else {
        setPendingManualBounds(bounds);
      }
    },
    [commitBounds],
  );

  const handleToggleAutoSearch = () => {
    setAutoSearch((prev) => {
      const next = !prev;
      if (next && pendingManualBounds) {
        commitBounds(pendingManualBounds, true);
      }
      return next;
    });
  };

  const handleSelectMarker = React.useCallback(
    (evt: EventCardDto) => {
      setVisitedIds((prev) => {
        if (prev.has(evt.id)) return prev;
        const next = new Set(prev);
        next.add(evt.id);
        return next;
      });
      onSelectEvent(evt);
    },
    [onSelectEvent],
  );

  const handleCloseCard = React.useCallback(() => {
    onSelectEvent(null);
  }, [onSelectEvent]);

  const handleMapBackgroundClick = React.useCallback(() => {
    onSelectEvent(null);
  }, [onSelectEvent]);

  const clearClusterTarget = React.useCallback(() => {
    setClusterTarget(null);
  }, []);

  const clusteredItems = React.useMemo(
    () =>
      clusterMapEvents(events, viewportBounds, {
        cellRatio: 0.08,
        minZoomSpanDeg: 0.015,
        keepUnclusteredId: selectedEvent?.id ?? hoveredEventId,
      }),
    [events, viewportBounds, selectedEvent?.id, hoveredEventId],
  );

  const selectedTonight = selectedEvent ? isHappeningTonight(selectedEvent.startsAt) : false;
  const selectedDistanceLabel = selectedEvent
    ? formatEventDistance(resolveEventDistanceKm(selectedEvent, userCoords), {
        unit: distanceUnit,
        locale,
        style: "away",
        approximate: distanceIsApproximate,
      })
    : null;

  return (
    <div className="relative h-full w-full overflow-hidden rounded-[var(--radius-ticket)] border border-[var(--border)] bg-[var(--secondary)] shadow-[var(--shadow-card)]">
      <Map
        center={initialCenter}
        zoom={12.4}
        onBoundsChange={handleBoundsChange}
        onMapClick={handleMapBackgroundClick}
      >
        <CameraTargetBridge target={cameraTarget} />
        <MapFlySync selectedEvent={selectedEvent} />
        <ClusterZoomBridge clusterTarget={clusterTarget} onConsumed={clearClusterTarget} />

        {clusteredItems.map((item) => {
          if (item.type === "cluster") {
            return (
              <ClusterMarkerPin
                key={item.id}
                count={item.count}
                latitude={item.latitude}
                longitude={item.longitude}
                hasFriends={item.hasFriends}
                label={t("discover.clusterLabel", { count: item.count })}
                onPress={() => {
                  onSelectEvent(null);
                  setClusterTarget({
                    bounds: item.bounds,
                    latitude: item.latitude,
                    longitude: item.longitude,
                  });
                }}
              />
            );
          }

          const evt = item.event;
          return (
            <EventMarkerPin
              key={evt.id}
              event={evt}
              isSelected={evt.id === selectedEvent?.id}
              isHovered={evt.id === hoveredEventId}
              isVisited={visitedIds.has(evt.id)}
              locale={locale}
              friendBadgeTitle={t("common.friendCount", { count: evt.friendsGoing.length })}
              onSelect={handleSelectMarker}
              onHover={onHoverEvent}
            />
          );
        })}

        {selectedEvent && (
          <MapAnchoredOverlay
            longitude={selectedEvent.longitude}
            latitude={selectedEvent.latitude}
            width={304}
          >
            <div className="overflow-hidden rounded-[20px] border border-[var(--border)] bg-[var(--card)] text-[var(--card-foreground)] shadow-[0_18px_46px_rgba(11,31,30,0.28)]">
              <div className="relative h-36 w-full">
                <Link
                  to="/e/$slug"
                  params={{ slug: selectedEvent.slug }}
                  className="block h-full w-full"
                >
                  <EventPosterArt
                    coverUrl={selectedEvent.coverUrl}
                    coverPreset={selectedEvent.coverPreset}
                    title={selectedEvent.title}
                  />
                  <div className="pointer-events-none absolute inset-0 bg-gradient-to-t from-black/45 via-transparent to-black/15" />
                </Link>

                <div className="pointer-events-none absolute bottom-2.5 left-2.5 flex items-center gap-1.5">
                  <Badge variant="marigold" className="text-[11px] shadow-xs">
                    {t(`categories.${selectedEvent.category}`)}
                  </Badge>
                  {selectedTonight && (
                    <span className="inline-flex items-center gap-1 rounded-full bg-[var(--going)] px-2 py-0.5 text-[11px] font-bold text-white shadow-xs">
                      <span className="h-1.5 w-1.5 rounded-full bg-white" />
                      {t("discover.tonight")}
                    </span>
                  )}
                </div>

                <button
                  type="button"
                  aria-label={t("common.cancel")}
                  onClick={handleCloseCard}
                  className="absolute right-2.5 top-2.5 flex h-7 w-7 items-center justify-center rounded-full bg-[#0B1F1E]/70 text-white backdrop-blur-xs transition-transform hover:scale-105 hover:bg-[#0B1F1E] cursor-pointer"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>

              <div className="p-3.5">
                <Link
                  to="/e/$slug"
                  params={{ slug: selectedEvent.slug }}
                  className="group block"
                >
                  <div className="flex items-center justify-between gap-2">
                    <p className="tabular-nums text-xs font-bold text-[var(--primary)]">
                      {t("common.atTime", {
                        date: formatShortDate(selectedEvent.startsAt, locale),
                        time: formatTime24(selectedEvent.startsAt, locale),
                      })}
                    </p>
                    {selectedDistanceLabel && <DistancePill label={selectedDistanceLabel} />}
                  </div>
                  <h3 className="mt-1 line-clamp-2 font-display text-base font-extrabold leading-snug text-[var(--foreground)] group-hover:text-[var(--primary)]">
                    {selectedEvent.title}
                  </h3>
                  <p className="mt-1 flex items-center gap-1 text-xs text-[var(--muted-foreground)]">
                    <MapPin className="h-3.5 w-3.5 shrink-0" />
                    <span className="truncate">
                      {selectedEvent.venueName}, {selectedEvent.neighborhood}
                    </span>
                  </p>
                </Link>

                <div className="mt-3 flex items-center justify-between gap-2 border-t border-[var(--border)] pt-2.5">
                  <div className="flex min-w-0 items-center gap-2">
                    <AvatarStack
                      users={selectedEvent.goingPreview}
                      totalCount={selectedEvent.goingCount}
                      max={3}
                      size="xs"
                    />
                    <span className="truncate tabular-nums text-xs font-semibold text-[var(--foreground)]">
                      {t("common.goingCount", { count: selectedEvent.goingCount })}
                    </span>
                  </div>
                  <Button asChild size="sm" className="h-8 shrink-0 px-3.5 text-xs">
                    <Link to="/e/$slug" params={{ slug: selectedEvent.slug }}>
                      {t("common.openPass")}
                    </Link>
                  </Button>
                </div>
              </div>
            </div>
          </MapAnchoredOverlay>
        )}

        <MapControls onLocate={onLocateUser} />
      </Map>

      {/* Airbnb-style floating top bar: desktop expand button + auto-search / search-this-area pill */}
      <div className="pointer-events-none absolute inset-x-3.5 top-3.5 z-20 flex items-center justify-center gap-2 lg:justify-between">
        {onToggleExpand ? (
          <button
            type="button"
            onClick={onToggleExpand}
            className="pointer-events-auto hidden shrink-0 items-center gap-1.5 rounded-full border border-[var(--border)] bg-[var(--card)]/95 px-3.5 py-2 text-xs font-bold text-[var(--foreground)] shadow-[0_4px_14px_rgba(11,31,30,0.16)] backdrop-blur-xs transition-transform hover:scale-[1.02] cursor-pointer lg:inline-flex"
          >
            {isExpanded ? (
              <>
                <Minimize2 className="h-3.5 w-3.5" />
                {t("discover.showList")}
              </>
            ) : (
              <>
                <Maximize2 className="h-3.5 w-3.5" />
                {t("discover.expandMap")}
              </>
            )}
          </button>
        ) : (
          <span className="hidden lg:block" aria-hidden="true" />
        )}

        <div className="pointer-events-none flex min-w-0 items-center justify-center">
          {isFetching ? (
            <div className="pointer-events-auto inline-flex items-center gap-2 rounded-full border border-[var(--border)] bg-[var(--card)]/95 px-4 py-2 text-xs font-bold text-[var(--foreground)] shadow-[0_6px_18px_rgba(11,31,30,0.18)] backdrop-blur-xs">
              <Loader2 className="h-3.5 w-3.5 animate-spin text-[var(--primary)]" />
              {t("discover.updating")}
            </div>
          ) : !autoSearch && pendingManualBounds ? (
            <Button
              size="sm"
              variant="ink"
              onClick={() => commitBounds(pendingManualBounds, true)}
              className="pointer-events-auto rounded-full px-4 shadow-[0_6px_18px_rgba(11,31,30,0.28)]"
            >
              <RefreshCw className="h-3.5 w-3.5" />
              {t("discover.searchThisArea")}
            </Button>
          ) : (
            <button
              type="button"
              role="checkbox"
              aria-checked={autoSearch}
              onClick={handleToggleAutoSearch}
              className="pointer-events-auto inline-flex items-center gap-2 rounded-full border border-[var(--border)] bg-[var(--card)]/95 px-3.5 py-2 text-xs font-bold text-[var(--foreground)] shadow-[0_4px_14px_rgba(11,31,30,0.16)] backdrop-blur-xs transition-colors hover:bg-[var(--card)] cursor-pointer"
            >
              <span
                className={cn(
                  "flex h-4 w-4 items-center justify-center rounded-[5px] border transition-colors",
                  autoSearch
                    ? "border-[var(--stage)] bg-[var(--stage)] text-white"
                    : "border-[var(--border-strong)] bg-transparent text-transparent",
                )}
              >
                <Check className="h-3 w-3 stroke-[3]" />
              </span>
              <span className="whitespace-nowrap">{t("discover.searchAsIMove")}</span>
            </button>
          )}
        </div>

        <span className="hidden xl:block xl:w-28" aria-hidden="true" />
      </div>
    </div>
  );
}
