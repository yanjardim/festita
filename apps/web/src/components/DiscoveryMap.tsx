import * as React from "react";
import { Link } from "@tanstack/react-router";
import { MapPin, RefreshCw } from "lucide-react";
import type { EventCardDto } from "@festita/shared";
import { formatShortDate, formatTime24, useFestitaLocale, useTranslation } from "@festita/i18n";
import { Map, MapControls, MapMarker, MapPopup, useMap, type MapBoundsPayload } from "./ui/map";
import { EventPosterArt } from "./EventPosterArt";
import { AvatarStack } from "./UserAvatar";
import { Badge } from "./ui/badge";
import { Button } from "./ui/button";
import { cn } from "@/lib/utils";

function MapFlySync({ activeEvent }: { activeEvent: EventCardDto | null }) {
  const { map } = useMap();
  const prevIdRef = React.useRef<string | null>(null);

  React.useEffect(() => {
    if (!map || !activeEvent || prevIdRef.current === activeEvent.id) return;
    prevIdRef.current = activeEvent.id;
    map.easeTo({
      center: [activeEvent.longitude, activeEvent.latitude],
      duration: 450,
    });
  }, [map, activeEvent]);

  return null;
}

export interface DiscoveryMapProps {
  events: EventCardDto[];
  hoveredEventId: string | null;
  selectedEvent: EventCardDto | null;
  onSelectEvent: (event: EventCardDto | null) => void;
  onSearchArea: (bounds: MapBoundsPayload) => void;
  onLocateUser?: (coords: { latitude: number; longitude: number }) => void;
}

export function DiscoveryMap({
  events,
  hoveredEventId,
  selectedEvent,
  onSelectEvent,
  onSearchArea,
  onLocateUser,
}: DiscoveryMapProps) {
  const { t } = useTranslation();
  const { locale } = useFestitaLocale();
  const [pendingBounds, setPendingBounds] = React.useState<MapBoundsPayload | null>(null);
  const [movedByUser, setMovedByUser] = React.useState(false);

  const initialCenter: [number, number] =
    events[0] ? [events[0].longitude, events[0].latitude] : [-46.671, -23.562];

  const activeForFly =
    events.find((e) => e.id === (selectedEvent?.id ?? hoveredEventId)) ?? null;

  return (
    <div className="relative h-full w-full overflow-hidden rounded-[var(--radius-ticket)] border border-[var(--border)] bg-[var(--secondary)] shadow-[var(--shadow-card)]">
      <Map
        center={initialCenter}
        zoom={12.4}
        onBoundsChange={(bounds) => {
          setPendingBounds(bounds);
          setMovedByUser(true);
        }}
      >
        <MapFlySync activeEvent={activeForFly} />

        {events.map((evt) => {
          const isActive = evt.id === hoveredEventId || evt.id === selectedEvent?.id;
          const hasFriends = evt.friendsGoing.length > 0;
          return (
            <MapMarker
              key={evt.id}
              longitude={evt.longitude}
              latitude={evt.latitude}
              zIndex={isActive ? 30 : hasFriends ? 15 : 5}
              onClick={() => onSelectEvent(evt)}
            >
              <div className="relative flex flex-col items-center">
                {isActive && (
                  <span className="festita-beacon-ring pointer-events-none absolute -inset-1.5 rounded-full bg-[var(--primary)]/45" />
                )}
                <div
                  className={cn(
                    "relative flex items-center gap-1.5 rounded-full px-3 py-1.5 text-xs font-bold shadow-[0_6px_16px_rgba(11,31,30,0.22)] transition-transform",
                    isActive
                      ? "scale-110 bg-[var(--primary)] text-white ring-2 ring-white"
                      : hasFriends
                        ? "bg-[#0B1F1E] text-[#F8F6F1] ring-2 ring-white/90 hover:scale-105"
                        : "bg-white text-[#0B1F1E] ring-1 ring-[#0B1F1E]/15 hover:scale-105",
                  )}
                >
                  <span className="tabular-nums">{formatTime24(evt.startsAt, locale)}</span>
                  {hasFriends && (
                    <span
                      title={t("common.friendCount", { count: evt.friendsGoing.length })}
                      className="h-2 w-2 rounded-full bg-[var(--accent)]"
                    />
                  )}
                </div>
                <div
                  className={cn(
                    "-mt-1 h-2.5 w-2.5 rotate-45",
                    isActive
                      ? "bg-[var(--primary)]"
                      : hasFriends
                        ? "bg-[#0B1F1E]"
                        : "bg-white",
                  )}
                />
              </div>
            </MapMarker>
          );
        })}

        {selectedEvent && (
          <MapPopup
            longitude={selectedEvent.longitude}
            latitude={selectedEvent.latitude}
            onClose={() => onSelectEvent(null)}
          >
            <div className="w-[268px]">
              <div className="relative h-28 w-full">
                <EventPosterArt
                  coverUrl={selectedEvent.coverUrl}
                  coverPreset={selectedEvent.coverPreset}
                  title={selectedEvent.title}
                />
                <Badge variant="marigold" className="absolute bottom-2 left-2.5 text-[11px]">
                  {t(`categories.${selectedEvent.category}`)}
                </Badge>
              </div>
              <div className="p-3.5">
                <p className="tabular-nums text-xs font-bold text-[var(--primary)]">
                  {t("common.atTime", {
                    date: formatShortDate(selectedEvent.startsAt, locale),
                    time: formatTime24(selectedEvent.startsAt, locale),
                  })}
                </p>
                <h3 className="mt-0.5 line-clamp-2 font-display text-base font-bold leading-snug text-[var(--foreground)]">
                  {selectedEvent.title}
                </h3>
                <p className="mt-1 flex items-center gap-1 text-xs text-[var(--muted-foreground)]">
                  <MapPin className="h-3.5 w-3.5 shrink-0" />
                  <span className="truncate">{selectedEvent.neighborhood}</span>
                </p>
                <div className="mt-3 flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <AvatarStack
                      users={selectedEvent.goingPreview}
                      totalCount={selectedEvent.goingCount}
                      max={3}
                      size="xs"
                    />
                    <span className="tabular-nums text-xs font-semibold text-[var(--foreground)]">
                      {t("common.goingCount", { count: selectedEvent.goingCount })}
                    </span>
                  </div>
                  <Button asChild size="sm" className="h-8 px-3.5 text-xs">
                    <Link to="/e/$slug" params={{ slug: selectedEvent.slug }}>
                      {t("common.openPass")}
                    </Link>
                  </Button>
                </div>
              </div>
            </div>
          </MapPopup>
        )}

        <MapControls onLocate={onLocateUser} />
      </Map>

      {movedByUser && pendingBounds && (
        <div className="absolute left-1/2 top-4 z-10 -translate-x-1/2">
          <Button
            size="sm"
            variant="ink"
            onClick={() => {
              onSearchArea(pendingBounds);
              setMovedByUser(false);
            }}
            className="rounded-full px-4 shadow-lg"
          >
            <RefreshCw className="h-3.5 w-3.5" />
            {t("discover.searchThisArea")}
          </Button>
        </div>
      )}
    </div>
  );
}
