import * as React from "react";
import { Loader2, LocateFixed, MapPin, Search, X } from "lucide-react";
import type { GeoPlaceDto } from "@festita/shared";
import { useTranslation } from "@festita/i18n";
import { getApiClient } from "@/lib/api";
import { Map, MapMarker, useMap } from "@/components/ui/map";
import { Input } from "@/components/ui/input";

function PickerCameraSync({ lat, lng, zoom }: { lat: number; lng: number; zoom: number }) {
  const { map } = useMap();
  const prevRef = React.useRef<string>(`${lat.toFixed(5)},${lng.toFixed(5)}`);

  React.useEffect(() => {
    const key = `${lat.toFixed(5)},${lng.toFixed(5)}`;
    if (key === prevRef.current) return;
    prevRef.current = key;
    map?.easeTo({ center: [lng, lat], zoom, duration: 450 });
  }, [map, lat, lng, zoom]);

  return null;
}

export interface LocationAddressPickerProps {
  latitude: number;
  longitude: number;
  initialQuery?: string;
  onCoordinatesChange: (lat: number, lng: number) => void;
  onPlaceResolved: (place: GeoPlaceDto, source: "search" | "map") => void;
}

export function LocationAddressPicker({
  latitude,
  longitude,
  initialQuery = "",
  onCoordinatesChange,
  onPlaceResolved,
}: LocationAddressPickerProps) {
  const { t } = useTranslation();
  const [query, setQuery] = React.useState(initialQuery);
  const [results, setResults] = React.useState<GeoPlaceDto[]>([]);
  const [open, setOpen] = React.useState(false);
  const [loading, setLoading] = React.useState(false);
  const [reversing, setReversing] = React.useState(false);
  const [activeIndex, setActiveIndex] = React.useState(-1);
  const [zoom, setZoom] = React.useState(14);
  const containerRef = React.useRef<HTMLDivElement | null>(null);
  const skipNextFetchRef = React.useRef(false);

  // Close suggestions dropdown on outside click
  React.useEffect(() => {
    const onPointerDown = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    document.addEventListener("mousedown", onPointerDown);
    return () => document.removeEventListener("mousedown", onPointerDown);
  }, []);

  // Debounced type-ahead search (Google Places-style UX backed by Photon / OSM + ViaCEP)
  React.useEffect(() => {
    if (skipNextFetchRef.current) {
      skipNextFetchRef.current = false;
      return;
    }
    const trimmed = query.trim();
    if (trimmed.length < 2) {
      setResults([]);
      setOpen(false);
      return;
    }

    let cancelled = false;
    const timer = window.setTimeout(async () => {
      setLoading(true);
      try {
        const res = await getApiClient().searchPlaces(trimmed, {
          lat: latitude,
          lng: longitude,
          limit: 6,
        });
        if (!cancelled) {
          setResults(res.places);
          setActiveIndex(res.places.length > 0 ? 0 : -1);
          setOpen(true);
        }
      } catch {
        if (!cancelled) {
          setResults([]);
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    }, 280);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [query, latitude, longitude]);

  const handleSelectPlace = (place: GeoPlaceDto) => {
    skipNextFetchRef.current = true;
    setQuery(place.subtitle ? `${place.title}, ${place.subtitle}` : place.title);
    setOpen(false);
    setResults([]);
    setZoom(16);
    onCoordinatesChange(place.latitude, place.longitude);
    onPlaceResolved(place, "search");
  };

  const handleMapPick = async (lat: number, lng: number) => {
    const fixedLat = Number(lat.toFixed(6));
    const fixedLng = Number(lng.toFixed(6));
    onCoordinatesChange(fixedLat, fixedLng);
    setReversing(true);
    try {
      const res = await getApiClient().reverseGeocode(fixedLat, fixedLng);
      if (res.place) {
        skipNextFetchRef.current = true;
        setQuery(
          res.place.subtitle ? `${res.place.title}, ${res.place.subtitle}` : res.place.title,
        );
        onPlaceResolved(res.place, "map");
      }
    } catch {
      // keep manual coordinates even if reverse lookup fails
    } finally {
      setReversing(false);
    }
  };

  const handleUseMyLocation = () => {
    if (typeof navigator === "undefined" || !navigator.geolocation) return;
    setReversing(true);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setZoom(16);
        void handleMapPick(pos.coords.latitude, pos.coords.longitude);
      },
      () => {
        setReversing(false);
      },
      { enableHighAccuracy: true, timeout: 8000 },
    );
  };

  return (
    <div ref={containerRef} className="space-y-2.5">
      <div className="flex items-center justify-between gap-2">
        <p className="text-xs font-bold text-[var(--foreground)]">{t("create.pinSpotTitle")}</p>
        <button
          type="button"
          onClick={handleUseMyLocation}
          disabled={reversing}
          className="inline-flex items-center gap-1 rounded-full border border-[var(--border)] bg-[var(--secondary)] px-2.5 py-1 text-[11px] font-semibold text-[var(--foreground)] transition-colors hover:bg-[var(--border)]/60 cursor-pointer"
        >
          {reversing ? (
            <Loader2 className="h-3 w-3 animate-spin" />
          ) : (
            <LocateFixed className="h-3 w-3 text-[var(--primary)]" />
          )}
          {t("create.useMyLocation")}
        </button>
      </div>

      {/* Type-ahead Autocomplete Search Input */}
      <div className="relative">
        <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--muted-foreground)]" />
        <Input
          placeholder={t("create.searchSpotPlaceholder")}
          value={query}
          onFocus={() => {
            if (results.length > 0) setOpen(true);
          }}
          onChange={(e) => setQuery(e.target.value)}
          onKeyDown={(e) => {
            if (!open || results.length === 0) {
              if (e.key === "Enter") e.preventDefault();
              return;
            }
            if (e.key === "ArrowDown") {
              e.preventDefault();
              setActiveIndex((i) => (i + 1) % results.length);
            } else if (e.key === "ArrowUp") {
              e.preventDefault();
              setActiveIndex((i) => (i - 1 + results.length) % results.length);
            } else if (e.key === "Enter") {
              e.preventDefault();
              const chosen = results[activeIndex >= 0 ? activeIndex : 0];
              if (chosen) handleSelectPlace(chosen);
            } else if (e.key === "Escape") {
              setOpen(false);
            }
          }}
          className="pl-9 pr-9"
        />
        {loading ? (
          <Loader2 className="pointer-events-none absolute right-3 top-1/2 h-4 w-4 -translate-y-1/2 animate-spin text-[var(--muted-foreground)]" />
        ) : query ? (
          <button
            type="button"
            onClick={() => {
              setQuery("");
              setResults([]);
              setOpen(false);
            }}
            aria-label={t("common.reset")}
            className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded-full p-1 text-[var(--muted-foreground)] hover:text-[var(--foreground)] cursor-pointer"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        ) : null}

        {/* Dropdown Suggestions */}
        {open && (
          <div className="absolute left-0 right-0 top-[calc(100%+6px)] z-40 max-h-64 overflow-y-auto rounded-[var(--radius-poster)] border border-[var(--border)] bg-[var(--card)] p-1 shadow-[var(--shadow-ticket)]">
            {loading && results.length === 0 ? (
              <p className="px-3 py-2.5 text-xs text-[var(--muted-foreground)]">
                {t("create.searchingPlaces")}
              </p>
            ) : results.length === 0 ? (
              <p className="px-3 py-2.5 text-xs text-[var(--muted-foreground)]">
                {t("create.noPlacesFound")}
              </p>
            ) : (
              results.map((place, idx) => (
                <button
                  key={place.id}
                  type="button"
                  onMouseDown={(e) => {
                    e.preventDefault();
                    handleSelectPlace(place);
                  }}
                  className={`flex w-full items-start gap-2.5 rounded-xl px-3 py-2 text-left transition-colors cursor-pointer ${
                    idx === activeIndex
                      ? "bg-[var(--secondary)]"
                      : "hover:bg-[var(--background)]"
                  }`}
                >
                  <MapPin className="mt-0.5 h-4 w-4 shrink-0 text-[var(--primary)]" />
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
                </button>
              ))
            )}
          </div>
        )}
      </div>

      {/* Live Interactive Map */}
      <div className="h-56 overflow-hidden rounded-[var(--radius-poster)] border border-[var(--border)]">
        <Map
          center={[longitude, latitude]}
          zoom={zoom}
          onMapClick={(coords) => {
            void handleMapPick(coords.latitude, coords.longitude);
          }}
        >
          <PickerCameraSync lat={latitude} lng={longitude} zoom={zoom} />
          <MapMarker
            longitude={longitude}
            latitude={latitude}
            draggable
            onDragEnd={(coords) => {
              void handleMapPick(coords.latitude, coords.longitude);
            }}
          >
            <div className="flex h-8 w-8 items-center justify-center rounded-full border-2 border-white bg-[var(--primary)] text-[var(--primary-foreground)] shadow-md">
              <MapPin className="h-4 w-4" />
            </div>
          </MapMarker>
        </Map>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-1 text-[11px] text-[var(--muted-foreground)]">
        <span>{t("create.tapMapHint")}</span>
        <span className="tabular-nums">
          {latitude.toFixed(4)}, {longitude.toFixed(4)}
        </span>
      </div>
    </div>
  );
}
