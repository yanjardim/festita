/**
 * Festita mapcn component suite (inspired by mapcn.dev):
 * Owned, shadcn-style composable MapLibre GL JS primitives with zero API keys,
 * automatic light/dark CARTO vector basemaps, and SSR-safe client initialization.
 */
import * as React from "react";
import { createPortal } from "react-dom";
import type * as maplibregl from "maplibre-gl";
import { Compass, LocateFixed, Minus, Plus } from "lucide-react";
import { festitaMapStyles } from "@festita/design-tokens";
import { useTranslation } from "@festita/i18n";
import { cn } from "@/lib/utils";
import { useTheme } from "@/lib/theme";

export interface MapBoundsPayload {
  north: number;
  south: number;
  east: number;
  west: number;
}

interface MapContextValue {
  map: maplibregl.Map | null;
  lib: typeof maplibregl | null;
  isLoaded: boolean;
}

const MapContext = React.createContext<MapContextValue>({
  map: null,
  lib: null,
  isLoaded: false,
});

export function useMap() {
  return React.useContext(MapContext);
}

export interface MapProps {
  center?: [number, number]; // [lng, lat]
  zoom?: number;
  className?: string;
  children?: React.ReactNode;
  onBoundsChange?: (bounds: MapBoundsPayload) => void;
  onMapClick?: (coords: { latitude: number; longitude: number }) => void;
}

export function Map({
  center = [-46.671, -23.562],
  zoom = 12.2,
  className,
  children,
  onBoundsChange,
  onMapClick,
}: MapProps) {
  const { t } = useTranslation();
  const { theme } = useTheme();
  const containerRef = React.useRef<HTMLDivElement | null>(null);
  const [mapInstance, setMapInstance] = React.useState<maplibregl.Map | null>(null);
  const [mapLib, setMapLib] = React.useState<typeof maplibregl | null>(null);
  const [isLoaded, setIsLoaded] = React.useState(false);
  const [mapError, setMapError] = React.useState<string | null>(null);

  const onBoundsRef = React.useRef(onBoundsChange);
  const onClickRef = React.useRef(onMapClick);
  onBoundsRef.current = onBoundsChange;
  onClickRef.current = onMapClick;

  const styleUrl = theme === "dark" ? festitaMapStyles.dark : festitaMapStyles.light;
  const appliedStyleRef = React.useRef<string>(styleUrl);

  React.useEffect(() => {
    if (!containerRef.current) return;
    let active = true;
    let instance: maplibregl.Map | null = null;
    let resizeObserver: ResizeObserver | null = null;
    let triedFallbackStyle = false;

    void import("maplibre-gl")
      .then((ml) => {
        if (!active || !containerRef.current) return;

        // Point MapLibre GL v6 to the untouched static worker script synced into `public/`
        const resolvedWorkerUrl =
          typeof window !== "undefined"
            ? new URL("/maplibre-gl-worker.mjs", window.location.origin).href
            : "/maplibre-gl-worker.mjs";
        if (typeof ml.setWorkerUrl === "function") {
          ml.setWorkerUrl(resolvedWorkerUrl);
        }

        setMapLib(ml);

        instance = new ml.Map({
          container: containerRef.current,
          style: styleUrl,
          center,
          zoom,
          attributionControl: false,
        });

        if (typeof ResizeObserver !== "undefined" && containerRef.current) {
          resizeObserver = new ResizeObserver(() => {
            instance?.resize();
          });
          resizeObserver.observe(containerRef.current);
        }

        instance.on("load", () => {
          if (active) {
            setMapError(null);
            setIsLoaded(true);
          }
        });

        instance.on("style.load", () => {
          if (active) {
            setMapError(null);
            setIsLoaded(true);
          }
        });

        instance.on("error", (ev) => {
          if (!active) return;
          if (!triedFallbackStyle && instance) {
            triedFallbackStyle = true;
            appliedStyleRef.current = festitaMapStyles.openFreeMapPositron;
            instance.setStyle(festitaMapStyles.openFreeMapPositron);
            return;
          }
          if (ev?.error?.message) {
            setMapError(ev.error.message);
          }
        });

        instance.on("moveend", () => {
          if (!instance || !onBoundsRef.current) return;
          const b = instance.getBounds();
          onBoundsRef.current({
            north: b.getNorth(),
            south: b.getSouth(),
            east: b.getEast(),
            west: b.getWest(),
          });
        });

        instance.on("click", (e: maplibregl.MapMouseEvent) => {
          if (!onClickRef.current) return;
          onClickRef.current({ latitude: e.lngLat.lat, longitude: e.lngLat.lng });
        });

        setMapInstance(instance);
      })
      .catch((err) => {
        if (active) {
          setMapError(err instanceof Error ? err.message : "Map failed to initialize");
        }
      });

    return () => {
      active = false;
      resizeObserver?.disconnect();
      setIsLoaded(false);
      setMapError(null);
      setMapInstance(null);
      instance?.remove();
    };
    // Initialize map once per mount; style/camera updates happen in dedicated effects
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Sync light/dark theme basemap dynamically (skip redundant setStyle on initial mount)
  React.useEffect(() => {
    if (!mapInstance || appliedStyleRef.current === styleUrl) return;
    appliedStyleRef.current = styleUrl;
    mapInstance.setStyle(styleUrl);
  }, [mapInstance, styleUrl]);

  return (
    <MapContext.Provider value={{ map: mapInstance, lib: mapLib, isLoaded }}>
      <div className={cn("relative h-full w-full overflow-hidden bg-[var(--secondary)]", className)}>
        <div ref={containerRef} className="h-full w-full" />
        {!isLoaded && (
          <div className="pointer-events-none absolute inset-0 flex items-center justify-center bg-[var(--secondary)]/80 px-4 text-center text-sm font-medium text-[var(--muted-foreground)]">
            {mapError ?? t("common.loading")}
          </div>
        )}
        {children}
      </div>
    </MapContext.Provider>
  );
}

export interface MapMarkerProps {
  longitude: number;
  latitude: number;
  children: React.ReactNode;
  onClick?: () => void;
  draggable?: boolean;
  onDragEnd?: (coords: { latitude: number; longitude: number }) => void;
  zIndex?: number;
}

export function MapMarker({
  longitude,
  latitude,
  children,
  onClick,
  draggable = false,
  onDragEnd,
  zIndex = 1,
}: MapMarkerProps) {
  const { map, lib } = useMap();
  const [portalEl, setPortalEl] = React.useState<HTMLDivElement | null>(null);
  const markerRef = React.useRef<maplibregl.Marker | null>(null);
  const onClickRef = React.useRef(onClick);
  const onDragEndRef = React.useRef(onDragEnd);
  onClickRef.current = onClick;
  onDragEndRef.current = onDragEnd;

  React.useEffect(() => {
    if (!map || !lib) return;
    const el = document.createElement("div");
    el.style.cursor = draggable ? "grab" : "pointer";
    el.style.zIndex = String(zIndex);
    const handleClick = (e: MouseEvent) => {
      e.stopPropagation();
      onClickRef.current?.();
    };
    el.addEventListener("click", handleClick);

    const marker = new lib.Marker({ element: el, anchor: "bottom", draggable })
      .setLngLat([longitude, latitude])
      .addTo(map);

    const handleDragEnd = () => {
      const pos = marker.getLngLat();
      onDragEndRef.current?.({ latitude: pos.lat, longitude: pos.lng });
    };
    if (draggable) {
      marker.on("dragend", handleDragEnd);
    }

    markerRef.current = marker;
    setPortalEl(el);

    return () => {
      el.removeEventListener("click", handleClick);
      if (draggable) {
        marker.off("dragend", handleDragEnd);
      }
      marker.remove();
      markerRef.current = null;
      setPortalEl(null);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [map, lib, draggable]);

  React.useEffect(() => {
    markerRef.current?.setLngLat([longitude, latitude]);
  }, [longitude, latitude]);

  React.useEffect(() => {
    if (portalEl) portalEl.style.zIndex = String(zIndex);
  }, [portalEl, zIndex]);

  if (!portalEl) return null;
  return createPortal(children, portalEl);
}

export interface MapPopupProps {
  longitude: number;
  latitude: number;
  onClose?: () => void;
  children: React.ReactNode;
}

export function MapPopup({ longitude, latitude, onClose, children }: MapPopupProps) {
  const { map, lib } = useMap();
  const [container, setContainer] = React.useState<HTMLDivElement | null>(null);
  const onCloseRef = React.useRef(onClose);
  onCloseRef.current = onClose;

  React.useEffect(() => {
    if (!map || !lib) return;
    const el = document.createElement("div");
    const popup = new lib.Popup({
      offset: 34,
      closeButton: true,
      closeOnClick: false,
      className: "festita-map-popup",
      maxWidth: "280px",
    })
      .setLngLat([longitude, latitude])
      .setDOMContent(el)
      .addTo(map);

    popup.on("close", () => onCloseRef.current?.());
    setContainer(el);

    return () => {
      popup.remove();
      setContainer(null);
    };
  }, [map, lib, longitude, latitude]);

  if (!container) return null;
  return createPortal(children, container);
}

export interface MapControlsProps {
  onLocate?: (coords: { latitude: number; longitude: number }) => void;
  className?: string;
}

export function MapControls({ onLocate, className }: MapControlsProps) {
  const { map } = useMap();
  const [locating, setLocating] = React.useState(false);

  const handleLocate = () => {
    if (!navigator.geolocation || !map) return;
    setLocating(true);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        const { latitude, longitude } = pos.coords;
        map.flyTo({ center: [longitude, latitude], zoom: 13.5, duration: 700 });
        onLocate?.({ latitude, longitude });
        setLocating(false);
      },
      () => setLocating(false),
      { enableHighAccuracy: false, timeout: 6000 },
    );
  };

  return (
    <div className={cn("absolute bottom-4 right-4 z-10 flex flex-col gap-1.5", className)}>
      <div className="flex flex-col overflow-hidden rounded-full border border-[var(--border)] bg-[var(--card)]/95 shadow-[var(--shadow-card)] backdrop-blur-xs">
        <button
          type="button"
          aria-label="Zoom in"
          onClick={() => map?.zoomIn({ duration: 200 })}
          className="flex h-9 w-9 items-center justify-center text-[var(--foreground)] hover:bg-[var(--muted)] cursor-pointer"
        >
          <Plus className="h-4 w-4" />
        </button>
        <button
          type="button"
          aria-label="Zoom out"
          onClick={() => map?.zoomOut({ duration: 200 })}
          className="flex h-9 w-9 items-center justify-center border-t border-[var(--border)] text-[var(--foreground)] hover:bg-[var(--muted)] cursor-pointer"
        >
          <Minus className="h-4 w-4" />
        </button>
        <button
          type="button"
          aria-label="Reset north"
          onClick={() => map?.resetNorth({ duration: 250 })}
          className="flex h-9 w-9 items-center justify-center border-t border-[var(--border)] text-[var(--foreground)] hover:bg-[var(--muted)] cursor-pointer"
        >
          <Compass className="h-4 w-4" />
        </button>
      </div>
      <button
        type="button"
        aria-label="Center near me"
        onClick={handleLocate}
        disabled={locating}
        className="festita-press flex h-9 w-9 items-center justify-center rounded-[var(--radius-control)] bg-[var(--card)] text-[var(--foreground)] cursor-pointer"
      >
        <LocateFixed className={cn("h-4 w-4", locating && "animate-pulse text-[var(--primary)]")} />
      </button>
    </div>
  );
}
