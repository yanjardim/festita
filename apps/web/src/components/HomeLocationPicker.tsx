import * as React from "react";
import { ChevronDown, Loader2, LocateFixed, MapPin, Navigation, Search, X } from "lucide-react";
import type { GeoPlaceDto } from "@festita/shared";
import { useTranslation } from "@festita/i18n";
import { getApiClient } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import {
  geoPlaceToSavedHome,
  useUserLocation,
  type SavedHomeLocation,
} from "@/lib/location";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";

export interface HomeLocationPickerProps {
  value: string;
  onChangeText?: (next: string) => void;
  onSelect: (place: SavedHomeLocation) => void;
  onClear?: () => void;
  placeholder?: string;
  className?: string;
}

export function HomeLocationPicker({
  value,
  onChangeText,
  onSelect,
  onClear,
  placeholder,
  className,
}: HomeLocationPickerProps) {
  const { t } = useTranslation();
  const [query, setQuery] = React.useState(value);
  const [open, setOpen] = React.useState(false);
  const [loading, setLoading] = React.useState(false);
  const [results, setResults] = React.useState<GeoPlaceDto[]>([]);
  const containerRef = React.useRef<HTMLDivElement | null>(null);
  const abortRef = React.useRef<AbortController | null>(null);

  React.useEffect(() => {
    setQuery(value);
  }, [value]);

  React.useEffect(() => {
    const onDocClick = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    document.addEventListener("mousedown", onDocClick);
    return () => document.removeEventListener("mousedown", onDocClick);
  }, []);

  React.useEffect(() => {
    const trimmed = query.trim();
    if (!open || trimmed.length < 2) {
      setResults([]);
      setLoading(false);
      return;
    }

    const timer = window.setTimeout(() => {
      abortRef.current?.abort();
      const ctrl = new AbortController();
      abortRef.current = ctrl;
      setLoading(true);
      getApiClient()
        .searchPlaces(trimmed, { mode: "discovery", limit: 6, signal: ctrl.signal })
        .then((res) => {
          setResults(res.places);
        })
        .catch(() => {
          // ignore aborts / transient failures
        })
        .finally(() => {
          if (abortRef.current === ctrl) setLoading(false);
        });
    }, 220);

    return () => {
      window.clearTimeout(timer);
    };
  }, [query, open]);

  const handlePick = (place: GeoPlaceDto) => {
    const saved = geoPlaceToSavedHome(place);
    setQuery(saved.label);
    setOpen(false);
    setResults([]);
    onSelect(saved);
  };

  return (
    <div ref={containerRef} className={cn("relative", className)}>
      <div className="relative">
        <MapPin className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--muted-foreground)]" />
        <Input
          value={query}
          onFocus={() => setOpen(true)}
          onChange={(e) => {
            setQuery(e.target.value);
            setOpen(true);
            onChangeText?.(e.target.value);
          }}
          placeholder={placeholder ?? t("common.searchCityPlaceholder")}
          className="pl-9 pr-9"
        />
        {loading ? (
          <Loader2 className="pointer-events-none absolute right-3 top-1/2 h-4 w-4 -translate-y-1/2 animate-spin text-[var(--muted-foreground)]" />
        ) : query.length > 0 ? (
          <button
            type="button"
            aria-label={t("common.reset")}
            onClick={() => {
              setQuery("");
              setResults([]);
              onChangeText?.("");
              onClear?.();
            }}
            className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded-full p-1 text-[var(--muted-foreground)] hover:bg-[var(--secondary)] hover:text-[var(--foreground)] cursor-pointer"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        ) : null}
      </div>

      {open && results.length > 0 && (
        <div
          role="listbox"
          className="absolute left-0 right-0 top-[calc(100%+6px)] z-50 max-h-64 overflow-y-auto rounded-[16px] border border-[var(--border)] bg-[var(--card)] p-1.5 shadow-[var(--shadow-ticket)]"
        >
          {results.map((place) => (
            <button
              key={place.id}
              type="button"
              role="option"
              onClick={() => handlePick(place)}
              className="flex w-full items-start gap-2.5 rounded-xl px-3 py-2 text-left transition-colors hover:bg-[var(--secondary)] cursor-pointer"
            >
              <MapPin className="mt-0.5 h-4 w-4 shrink-0 text-[var(--primary)]" />
              <div className="min-w-0 flex-1">
                <p className="truncate text-sm font-semibold text-[var(--foreground)]">
                  {place.title}
                </p>
                {place.subtitle && (
                  <p className="truncate text-xs text-[var(--muted-foreground)]">
                    {place.subtitle}
                  </p>
                )}
              </div>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

export function LocationHeaderPill({
  onLocationSelected,
}: {
  onLocationSelected?: (loc: SavedHomeLocation) => void;
}) {
  const { t } = useTranslation();
  const { toast } = useAuth();
  const {
    locationLabel,
    homeLocation,
    source,
    status,
    requestLocation,
    setHomeLocation,
    clearHomeLocation,
  } = useUserLocation();

  const [open, setOpen] = React.useState(false);
  const [query, setQuery] = React.useState("");
  const [loading, setLoading] = React.useState(false);
  const [results, setResults] = React.useState<GeoPlaceDto[]>([]);
  const popoverRef = React.useRef<HTMLDivElement | null>(null);
  const inputRef = React.useRef<HTMLInputElement | null>(null);
  const abortRef = React.useRef<AbortController | null>(null);

  React.useEffect(() => {
    if (!open) return;
    const onDocClick = (e: MouseEvent) => {
      if (popoverRef.current && !popoverRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    document.addEventListener("mousedown", onDocClick);
    document.addEventListener("keydown", onKey);
    window.setTimeout(() => inputRef.current?.focus(), 30);
    return () => {
      document.removeEventListener("mousedown", onDocClick);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  React.useEffect(() => {
    const trimmed = query.trim();
    if (!open || trimmed.length < 2) {
      setResults([]);
      setLoading(false);
      return;
    }
    const timer = window.setTimeout(() => {
      abortRef.current?.abort();
      const ctrl = new AbortController();
      abortRef.current = ctrl;
      setLoading(true);
      getApiClient()
        .searchPlaces(trimmed, { mode: "discovery", limit: 6, signal: ctrl.signal })
        .then((res) => setResults(res.places))
        .catch(() => {})
        .finally(() => {
          if (abortRef.current === ctrl) setLoading(false);
        });
    }, 220);
    return () => window.clearTimeout(timer);
  }, [query, open]);

  const sourceDescription =
    source === "gps"
      ? t("common.locationSourceGps")
      : source === "home"
        ? t("common.locationSourceHome")
        : source === "ip"
          ? t("common.locationSourceIp")
          : null;

  const handleSelectPlace = async (place: GeoPlaceDto) => {
    const saved = geoPlaceToSavedHome(place);
    await setHomeLocation(saved);
    onLocationSelected?.(saved);
    setQuery("");
    setResults([]);
    setOpen(false);
    toast(t("common.locationSavedToast", { place: saved.label }), "success");
  };

  return (
    <div ref={popoverRef} className="relative">
      <button
        type="button"
        aria-expanded={open}
        aria-haspopup="dialog"
        onClick={() => setOpen((prev) => !prev)}
        className={cn(
          "inline-flex items-center gap-1.5 rounded-full border px-3.5 py-2 text-xs font-bold transition-colors cursor-pointer",
          locationLabel
            ? "border-[var(--border)] bg-[var(--card)] text-[var(--foreground)] hover:border-[var(--border-strong)] hover:bg-[var(--secondary)]"
            : "border-[var(--primary)]/35 bg-[var(--fiesta-tint)] text-[var(--fiesta-deep)] hover:border-[var(--primary)]",
        )}
      >
        <Navigation className="h-3.5 w-3.5 shrink-0 text-[var(--primary)]" />
        <span className="max-w-[140px] truncate">
          {locationLabel ?? t("common.setYourCity")}
        </span>
        <ChevronDown
          className={cn(
            "h-3.5 w-3.5 shrink-0 text-[var(--muted-foreground)] transition-transform",
            open && "rotate-180",
          )}
        />
      </button>

      {open && (
        <div
          role="dialog"
          aria-label={t("common.yourLocation")}
          className="absolute right-0 top-[calc(100%+8px)] z-50 w-[min(320px,calc(100vw-2rem))] rounded-[20px] border border-[var(--border)] bg-[var(--card)] p-3.5 shadow-[var(--shadow-ticket)]"
        >
          <div className="flex items-start justify-between gap-2">
            <div>
              <p className="font-display text-sm font-bold text-[var(--foreground)]">
                {t("common.yourLocation")}
              </p>
              {sourceDescription && (
                <p className="mt-0.5 text-xs text-[var(--muted-foreground)]">
                  {locationLabel ? `${locationLabel} — ${sourceDescription}` : sourceDescription}
                </p>
              )}
            </div>
            <button
              type="button"
              aria-label={t("common.cancel")}
              onClick={() => setOpen(false)}
              className="rounded-full p-1 text-[var(--muted-foreground)] hover:bg-[var(--secondary)] hover:text-[var(--foreground)] cursor-pointer"
            >
              <X className="h-4 w-4" />
            </button>
          </div>

          <div className="relative mt-3">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--muted-foreground)]" />
            <Input
              ref={inputRef}
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder={t("common.searchCityPlaceholder")}
              className="rounded-full pl-9 pr-9 text-xs"
            />
            {loading && (
              <Loader2 className="pointer-events-none absolute right-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 animate-spin text-[var(--muted-foreground)]" />
            )}
          </div>

          {results.length > 0 && (
            <div className="mt-2 max-h-52 space-y-0.5 overflow-y-auto rounded-xl border border-[var(--border)] bg-[var(--background)] p-1">
              {results.map((place) => (
                <button
                  key={place.id}
                  type="button"
                  onClick={() => void handleSelectPlace(place)}
                  className="flex w-full items-start gap-2 rounded-lg px-2.5 py-2 text-left transition-colors hover:bg-[var(--card)] cursor-pointer"
                >
                  <MapPin className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[var(--primary)]" />
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-xs font-bold text-[var(--foreground)]">
                      {place.title}
                    </p>
                    {place.subtitle && (
                      <p className="truncate text-[11px] text-[var(--muted-foreground)]">
                        {place.subtitle}
                      </p>
                    )}
                  </div>
                </button>
              ))}
            </div>
          )}

          <div className="mt-3 space-y-2 border-t border-[var(--border)] pt-3">
            <button
              type="button"
              onClick={() => {
                requestLocation();
                if (status !== "insecure" && status !== "denied") {
                  setOpen(false);
                }
              }}
              className="flex w-full items-center gap-2 rounded-xl border border-[var(--border)] bg-[var(--secondary)]/70 px-3 py-2 text-xs font-bold text-[var(--foreground)] transition-colors hover:bg-[var(--secondary)] cursor-pointer"
            >
              <LocateFixed className="h-3.5 w-3.5 shrink-0 text-[var(--primary)]" />
              <span>
                {status === "locating" ? t("common.locating") : t("common.useCurrentLocation")}
              </span>
            </button>

            {status === "insecure" && (
              <p className="text-[11px] leading-relaxed text-[var(--muted-foreground)]">
                {t("common.locationInsecureHint")}
              </p>
            )}
            {status === "denied" && (
              <p className="text-[11px] leading-relaxed text-[var(--muted-foreground)]">
                {t("common.locationDeniedHint")}
              </p>
            )}

            {homeLocation && (
              <button
                type="button"
                onClick={() => {
                  void clearHomeLocation();
                  setOpen(false);
                }}
                className="w-full text-center text-[11px] font-semibold text-[var(--muted-foreground)] hover:text-[var(--foreground)] cursor-pointer"
              >
                {t("common.clearLocation")}
              </button>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
