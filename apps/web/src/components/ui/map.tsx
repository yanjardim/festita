/**
 * Festita mapcn component suite (inspired by mapcn.dev & Airbnb Map UX):
 * Owned, shadcn-style composable MapLibre GL JS primitives with zero API keys,
 * automatic light/dark CARTO vector basemaps, SSR-safe client initialization,
 * rock-solid clickable markers, and pure-React viewport-clamped card overlays.
 */
import * as React from "react";
import { createPortal } from "react-dom";
import type * as maplibregl from "maplibre-gl";
import { Compass, LocateFixed, Minus, Plus } from "lucide-react";
import { festitaMapStyles } from "@festita/design-tokens";
import { useTranslation } from "@festita/i18n";
import { cn } from "@/lib/utils";
import { useTheme } from "@/lib/theme";
import {
  bindPopupCloseLifecycle,
  normalizeMapBounds,
  type MapBoundsPayload,
} from "@/lib/map-utils";

export type { MapBoundsPayload };

export interface MapBoundsChangeMeta {
  isInitial: boolean;
  isUserAction: boolean;
}

interface MapContextValue {
  map: maplibregl.Map | null;
  lib: typeof maplibregl | null;
  isLoaded: boolean;
  containerEl: HTMLDivElement | null;
}

const MapContext = React.createContext<MapContextValue>({
  map: null,
  lib: null,
  isLoaded: false,
  containerEl: null,
});

export function useMap() {
  return React.useContext(MapContext);
}

export interface MapProps {
  center?: [number, number]; // [lng, lat]
  zoom?: number;
  className?: string;
  children?: React.ReactNode;
  onBoundsChange?: (bounds: MapBoundsPayload, meta: MapBoundsChangeMeta) => void;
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
  const [containerEl, setContainerEl] = React.useState<HTMLDivElement | null>(null);
  const [mapInstance, setMapInstance] = React.useState<maplibregl.Map | null>(null);
  const [mapLib, setMapLib] = React.useState<typeof maplibregl | null>(null);
  const [isLoaded, setIsLoaded] = React.useState(false);
  const [mapError, setMapError] = React.useState<string | null>(null);

  const onBoundsRef = React.useRef(onBoundsChange);
  const onClickRef = React.useRef(onMapClick);
  onBoundsRef.current = onBoundsChange;
  onClickRef.current = onMapClick;

  const styleUrl = theme === "dark" ? festitaMapStyles.dark : festitaMapStyles.light;
  const styleUrlRef = React.useRef<string>(styleUrl);
  styleUrlRef.current = styleUrl;
  const appliedStyleRef = React.useRef<string>(styleUrl);

  React.useEffect(() => {
    if (!containerRef.current) return;
    setContainerEl(containerRef.current);
    let active = true;
    let instance: maplibregl.Map | null = null;
    let resizeObserver: ResizeObserver | null = null;
    let triedFallbackStyle = false;
    let emittedInitialBounds = false;
    let mapBootStarted = false;

    const emitCurrentBounds = (meta: MapBoundsChangeMeta) => {
      if (!instance || !containerRef.current || !onBoundsRef.current) return;
      if (containerRef.current.clientWidth === 0 || containerRef.current.clientHeight === 0) {
        return;
      }
      const b = instance.getBounds();
      const normalized = normalizeMapBounds({
        north: b.getNorth(),
        south: b.getSouth(),
        east: b.getEast(),
        west: b.getWest(),
      });
      if (!normalized) return;
      if (meta.isInitial) {
        emittedInitialBounds = true;
      }
      onBoundsRef.current(normalized, meta);
    };

    // Defer downloading ~1.6 MB of MapLibre GL JS + CSS + Web Worker + CARTO tiles
    // while the map container is hidden (e.g., mobile /discover in List mode).
    const bootMap = () => {
      if (mapBootStarted || !active || !containerRef.current) return;
      mapBootStarted = true;

      void Promise.all([
        import("maplibre-gl"),
        import("maplibre-gl/dist/maplibre-gl.css"),
      ])
        .then(([ml]) => {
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

          const initialStyleUrl = styleUrlRef.current;
          appliedStyleRef.current = initialStyleUrl;

          instance = new ml.Map({
            container: containerRef.current,
            style: initialStyleUrl,
            center,
            zoom,
            attributionControl: false,
          });

          instance.on("load", () => {
            if (!active) return;
            setMapError(null);
            setIsLoaded(true);
            if (!emittedInitialBounds) {
              emitCurrentBounds({ isInitial: true, isUserAction: false });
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

          instance.on("moveend", (ev) => {
            if (!active || !instance) return;
            const isProgrammatic = Boolean(
              (ev as { festitaProgrammatic?: boolean } | undefined)?.festitaProgrammatic,
            );
            emitCurrentBounds({
              isInitial: !emittedInitialBounds,
              isUserAction: !isProgrammatic,
            });
          });

          instance.on("click", (e: maplibregl.MapMouseEvent) => {
            if (!onClickRef.current) return;
            const target = e.originalEvent?.target as HTMLElement | null;
            if (target?.closest?.(".maplibregl-marker, .maplibregl-popup, [data-map-overlay]")) {
              return;
            }
            onClickRef.current({ latitude: e.lngLat.lat, longitude: e.lngLat.lng });
          });

          setMapInstance(instance);
        })
        .catch((err) => {
          if (active) {
            setMapError(err instanceof Error ? err.message : "Map failed to initialize");
          }
        });
    };

    const isContainerVisible = () =>
      Boolean(
        containerRef.current &&
          containerRef.current.clientWidth > 0 &&
          containerRef.current.clientHeight > 0,
      );

    if (typeof ResizeObserver !== "undefined" && containerRef.current) {
      resizeObserver = new ResizeObserver(() => {
        if (!active || !containerRef.current) return;
        const visible = isContainerVisible();
        if (visible && !mapBootStarted) {
          bootMap();
          return;
        }
        if (!instance) return;
        instance.resize();
        if (visible && !emittedInitialBounds) {
          emitCurrentBounds({ isInitial: true, isUserAction: false });
        }
      });
      resizeObserver.observe(containerRef.current);
    }

    if (isContainerVisible() || typeof ResizeObserver === "undefined") {
      bootMap();
    }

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
    <MapContext.Provider value={{ map: mapInstance, lib: mapLib, isLoaded, containerEl }}>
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
  onMouseEnter?: () => void;
  onMouseLeave?: () => void;
  draggable?: boolean;
  onDragEnd?: (coords: { latitude: number; longitude: number }) => void;
  zIndex?: number;
  anchor?: "center" | "bottom";
  ariaLabel?: string;
}

export function MapMarker({
  longitude,
  latitude,
  children,
  onClick,
  onMouseEnter,
  onMouseLeave,
  draggable = false,
  onDragEnd,
  zIndex = 1,
  anchor = "bottom",
  ariaLabel,
}: MapMarkerProps) {
  const { map, lib } = useMap();
  const [portalEl, setPortalEl] = React.useState<HTMLDivElement | null>(null);
  const markerRef = React.useRef<maplibregl.Marker | null>(null);
  const onClickRef = React.useRef(onClick);
  const onMouseEnterRef = React.useRef(onMouseEnter);
  const onMouseLeaveRef = React.useRef(onMouseLeave);
  const onDragEndRef = React.useRef(onDragEnd);
  const hasClickHandler = Boolean(onClick);
  onClickRef.current = onClick;
  onMouseEnterRef.current = onMouseEnter;
  onMouseLeaveRef.current = onMouseLeave;
  onDragEndRef.current = onDragEnd;

  React.useEffect(() => {
    if (!map || !lib) return;
    const el = document.createElement("div");
    el.style.cursor = draggable ? "grab" : hasClickHandler ? "pointer" : "default";
    el.style.zIndex = String(zIndex);
    if (hasClickHandler) {
      el.setAttribute("role", "button");
      el.tabIndex = 0;
    }
    if (ariaLabel) {
      el.setAttribute("aria-label", ariaLabel);
    }

    // Stop pointerdown/mousedown on clickable non-draggable pins so slight cursor tremor
    // never starts a MapLibre drag-pan gesture that swallows the user's click.
    const handlePointerDown = (e: Event) => {
      if (!draggable && hasClickHandler) {
        e.stopPropagation();
      }
    };
    const handleClick = (e: MouseEvent) => {
      e.stopPropagation();
      onClickRef.current?.();
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Enter" || e.key === " ") {
        e.preventDefault();
        e.stopPropagation();
        onClickRef.current?.();
      }
    };
    const handleEnter = () => onMouseEnterRef.current?.();
    const handleLeave = () => onMouseLeaveRef.current?.();

    el.addEventListener("pointerdown", handlePointerDown);
    el.addEventListener("mousedown", handlePointerDown);
    el.addEventListener("click", handleClick);
    el.addEventListener("mouseenter", handleEnter);
    el.addEventListener("mouseleave", handleLeave);
    if (hasClickHandler) {
      el.addEventListener("keydown", handleKeyDown);
    }

    const marker = new lib.Marker({ element: el, anchor, draggable })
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
      el.removeEventListener("pointerdown", handlePointerDown);
      el.removeEventListener("mousedown", handlePointerDown);
      el.removeEventListener("click", handleClick);
      el.removeEventListener("mouseenter", handleEnter);
      el.removeEventListener("mouseleave", handleLeave);
      if (hasClickHandler) {
        el.removeEventListener("keydown", handleKeyDown);
      }
      if (draggable) {
        marker.off("dragend", handleDragEnd);
      }
      marker.remove();
      markerRef.current = null;
      setPortalEl(null);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [map, lib, draggable, hasClickHandler, anchor]);

  React.useEffect(() => {
    markerRef.current?.setLngLat([longitude, latitude]);
  }, [longitude, latitude]);

  React.useEffect(() => {
    if (portalEl) {
      portalEl.style.zIndex = String(zIndex);
      if (ariaLabel) {
        portalEl.setAttribute("aria-label", ariaLabel);
      }
    }
  }, [portalEl, zIndex, ariaLabel]);

  if (!portalEl) return null;
  return createPortal(children, portalEl);
}

export interface MapAnchoredOverlayProps {
  longitude: number;
  latitude: number;
  width?: number;
  children: React.ReactNode;
}

/**
 * Pure React Airbnb-style floating card overlay anchored to a [lng, lat] coordinate.
 * Clamps cleanly inside the visible map frame (never clips off container edges),
 * automatically docks to the bottom on narrow mobile viewports, and avoids all
 * MapLibre DOM Popup / StrictMode portal conflicts.
 */
export function MapAnchoredOverlay({
  longitude,
  latitude,
  width = 304,
  children,
}: MapAnchoredOverlayProps) {
  const { map, containerEl } = useMap();
  const cardRef = React.useRef<HTMLDivElement | null>(null);
  const [layout, setLayout] = React.useState<{
    mode: "anchored" | "docked";
    left: number;
    top: number;
    visible: boolean;
  } | null>(null);

  const recompute = React.useCallback(() => {
    if (!map || !containerEl) return;
    const cw = containerEl.clientWidth;
    const ch = containerEl.clientHeight;
    if (cw === 0 || ch === 0) return;

    // On compact/mobile map containers, dock cleanly at bottom like Airbnb mobile web
    if (cw < 440) {
      setLayout({ mode: "docked", left: 12, top: 0, visible: true });
      return;
    }

    const pt = map.project([longitude, latitude]);
    const cardW = Math.min(width, cw - 24);
    const cardH = cardRef.current?.offsetHeight || 268;

    const isOffscreen = pt.x < -36 || pt.x > cw + 36 || pt.y < -36 || pt.y > ch + 36;
    const margin = 12;
    const topSafe = 58; // keep clear of floating top controls pill

    const left = Math.max(margin, Math.min(cw - cardW - margin, pt.x - cardW / 2));

    // Prefer opening above the pin; flip below if near the top edge
    const aboveTop = pt.y - cardH - 22;
    const belowTop = pt.y + 22;
    let top: number;
    if (aboveTop >= topSafe) {
      top = aboveTop;
    } else if (belowTop + cardH <= ch - margin) {
      top = belowTop;
    } else {
      top = Math.max(topSafe, Math.min(ch - cardH - margin, aboveTop));
    }

    setLayout({ mode: "anchored", left, top, visible: !isOffscreen });
  }, [map, containerEl, longitude, latitude, width]);

  React.useEffect(() => {
    recompute();
    if (!map) return;
    map.on("move", recompute);
    map.on("resize", recompute);

    let ro: ResizeObserver | null = null;
    if (typeof ResizeObserver !== "undefined" && cardRef.current) {
      ro = new ResizeObserver(recompute);
      ro.observe(cardRef.current);
    }

    return () => {
      map.off("move", recompute);
      map.off("resize", recompute);
      ro?.disconnect();
    };
  }, [map, recompute]);

  if (!layout || !layout.visible) return null;

  if (layout.mode === "docked") {
    return (
      <div
        ref={cardRef}
        data-map-overlay="true"
        onClick={(e) => e.stopPropagation()}
        onPointerDown={(e) => e.stopPropagation()}
        className="absolute inset-x-3 bottom-3 z-30"
      >
        {children}
      </div>
    );
  }

  return (
    <div
      ref={cardRef}
      data-map-overlay="true"
      onClick={(e) => e.stopPropagation()}
      onPointerDown={(e) => e.stopPropagation()}
      style={{
        left: Math.round(layout.left),
        top: Math.round(layout.top),
        width,
      }}
      className="absolute z-30 transition-opacity duration-150"
    >
      {children}
    </div>
  );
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
  const popupRef = React.useRef<maplibregl.Popup | null>(null);
  const coordsRef = React.useRef<[number, number]>([longitude, latitude]);
  const onCloseRef = React.useRef(onClose);
  coordsRef.current = [longitude, latitude];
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
      .setLngLat(coordsRef.current)
      .setDOMContent(el)
      .addTo(map);

    const detachClose = bindPopupCloseLifecycle(popup, () => onCloseRef.current?.());
    popupRef.current = popup;
    setContainer(el);

    let resizeObserver: ResizeObserver | null = null;
    if (typeof ResizeObserver !== "undefined") {
      resizeObserver = new ResizeObserver(() => {
        if (popupRef.current?.isOpen()) {
          popupRef.current.setLngLat(coordsRef.current);
        }
      });
      resizeObserver.observe(el);
    }

    return () => {
      resizeObserver?.disconnect();
      detachClose();
      popupRef.current = null;
      setContainer(null);
    };
  }, [map, lib]);

  React.useEffect(() => {
    if (popupRef.current?.isOpen()) {
      popupRef.current.setLngLat([longitude, latitude]);
    }
  }, [longitude, latitude]);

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
    <div className={cn("absolute bottom-4 right-4 z-20 flex flex-col gap-2", className)}>
      <div className="flex flex-col overflow-hidden rounded-2xl border border-[var(--border)] bg-[var(--card)]/95 shadow-[0_6px_20px_rgba(11,31,30,0.16)] backdrop-blur-xs">
        <button
          type="button"
          aria-label="Zoom in"
          onClick={() => map?.zoomIn({ duration: 220 })}
          className="flex h-9 w-9 items-center justify-center text-[var(--foreground)] hover:bg-[var(--muted)] cursor-pointer"
        >
          <Plus className="h-4 w-4" />
        </button>
        <button
          type="button"
          aria-label="Zoom out"
          onClick={() => map?.zoomOut({ duration: 220 })}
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
        className="flex h-9 w-9 items-center justify-center rounded-2xl border border-[var(--border)] bg-[var(--card)]/95 text-[var(--foreground)] shadow-[0_6px_20px_rgba(11,31,30,0.16)] transition-transform hover:scale-105 cursor-pointer"
      >
        <LocateFixed className={cn("h-4 w-4", locating && "animate-pulse text-[var(--primary)]")} />
      </button>
    </div>
  );
}
