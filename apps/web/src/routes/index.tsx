import * as React from "react";
import { createFileRoute, Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { List, Map as MapIcon, Plus, Search, X } from "lucide-react";
import {
  EVENT_CATEGORIES,
  EVENT_CATEGORY_LABELS,
  type EventCardDto,
  type EventCategory,
  type TimeFilter,
} from "@festita/shared";
import { getApiClient } from "@/lib/api";
import { EventCard } from "@/components/EventCard";
import { DiscoveryMap } from "@/components/DiscoveryMap";
import type { MapBoundsPayload } from "@/components/ui/map";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";

const TIME_CHIPS: { value: TimeFilter; label: string }[] = [
  { value: "all", label: "All upcoming" },
  { value: "tonight", label: "Tonight" },
  { value: "weekend", label: "This weekend" },
  { value: "week", label: "This week" },
];

export const Route = createFileRoute("/")({
  loader: async () => {
    try {
      const res = await getApiClient().discoverEvents({ time: "all", limit: 40 });
      return { initialEvents: res.events };
    } catch {
      return { initialEvents: [] as EventCardDto[] };
    }
  },
  component: ExplorePage,
});

function ExplorePage() {
  const { initialEvents } = Route.useLoaderData();
  const [searchText, setSearchText] = React.useState("");
  const [debouncedQuery, setDebouncedQuery] = React.useState("");
  const [timeFilter, setTimeFilter] = React.useState<TimeFilter>("all");
  const [category, setCategory] = React.useState<EventCategory | undefined>(undefined);
  const [bounds, setBounds] = React.useState<MapBoundsPayload | null>(null);
  const [userCoords, setUserCoords] = React.useState<{ latitude: number; longitude: number } | null>(
    null,
  );
  const [hoveredId, setHoveredId] = React.useState<string | null>(null);
  const [selectedEvent, setSelectedEvent] = React.useState<EventCardDto | null>(null);
  const [mobileMode, setMobileMode] = React.useState<"list" | "map">("list");

  React.useEffect(() => {
    const t = setTimeout(() => setDebouncedQuery(searchText.trim()), 250);
    return () => clearTimeout(t);
  }, [searchText]);

  const hasCustomFilters =
    Boolean(debouncedQuery) || timeFilter !== "all" || Boolean(category) || Boolean(bounds) || Boolean(userCoords);

  const { data, isFetching } = useQuery({
    queryKey: ["events", debouncedQuery, timeFilter, category, bounds, userCoords],
    queryFn: () =>
      getApiClient().discoverEvents({
        q: debouncedQuery || undefined,
        time: timeFilter,
        category,
        north: bounds?.north,
        south: bounds?.south,
        east: bounds?.east,
        west: bounds?.west,
        lat: userCoords?.latitude,
        lng: userCoords?.longitude,
        limit: 50,
      }),
    initialData: !hasCustomFilters ? { events: initialEvents } : undefined,
  });

  const events = data?.events ?? initialEvents;
  const showHeroFeatured = !hasCustomFilters && events.length > 0;
  const featured = showHeroFeatured ? events[0] : undefined;
  const listEvents = showHeroFeatured ? events.slice(1) : events;

  const clearFilters = () => {
    setSearchText("");
    setDebouncedQuery("");
    setTimeFilter("all");
    setCategory(undefined);
    setBounds(null);
    setUserCoords(null);
  };

  return (
    <div>
      {/* Signature Selo & Velvet Nocturnal Pine-Teal Hospitality Stage */}
      <section className="festita-stage border-b border-white/10">
        <div
          className={cn(
            "mx-auto max-w-[1440px] px-4 sm:px-6",
            showHeroFeatured ? "py-8 lg:py-10" : "py-5",
          )}
        >
          {showHeroFeatured && featured ? (
            <div className="grid grid-cols-1 items-center gap-8 lg:grid-cols-12">
              <div className="lg:col-span-5">
                <h1 className="font-display text-4xl font-extrabold leading-[1.05] tracking-tight text-[var(--stage-foreground)] sm:text-5xl">
                  Real plans, off the group chat.
                </h1>
                <p className="mt-3 max-w-md text-sm leading-relaxed text-[var(--stage-muted)] sm:text-base">
                  Discover house parties, rooftop sets, and neighborhood dinners nearby. RSVP in two taps and keep your calendar synced.
                </p>

                <div className="mt-6 flex flex-wrap items-center gap-3">
                  <Button asChild size="lg">
                    <Link to="/create">
                      <Plus className="h-4 w-4" />
                      Create event
                    </Link>
                  </Button>
                  <span className="tabular-nums text-xs font-semibold text-[var(--stage-muted)]">
                    {isFetching ? "Updating lineup..." : `${events.length} upcoming gatherings`}
                  </span>
                </div>
              </div>

              <div className="lg:col-span-7">
                <EventCard
                  event={featured}
                  featured
                  onDarkStage
                  isHighlighted={hoveredId === featured.id || selectedEvent?.id === featured.id}
                  onHover={setHoveredId}
                />
              </div>
            </div>
          ) : (
            <div className="flex flex-col justify-between gap-2 sm:flex-row sm:items-end">
              <div>
                <h1 className="font-display text-2xl font-extrabold text-[var(--stage-foreground)] sm:text-3xl">
                  Discover nearby
                </h1>
                <p className="mt-0.5 text-sm text-[var(--stage-muted)]">
                  {isFetching
                    ? "Filtering events..."
                    : `${events.length} ${events.length === 1 ? "event" : "events"} matching your filters`}
                </p>
              </div>
              {hasCustomFilters && (
                <button
                  type="button"
                  onClick={clearFilters}
                  className="inline-flex items-center gap-1.5 self-start rounded-full border border-white/20 bg-white/10 px-3.5 py-1.5 text-xs font-semibold text-white transition-colors hover:bg-white/16 cursor-pointer sm:self-auto"
                >
                  <X className="h-3.5 w-3.5" />
                  Clear filters
                </button>
              )}
            </div>
          )}
        </div>
      </section>

      {/* Airy Porcelain Linen Discovery Canvas */}
      <div className="mx-auto max-w-[1440px] px-4 py-6 sm:px-6">
        {/* Search + Filter Ribbon */}
        <div className="flex flex-col gap-3.5 border-b border-[var(--border)] pb-5">
          <div className="flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
            <div className="relative w-full md:max-w-sm">
              <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--muted-foreground)]" />
              <Input
                placeholder="Search neighborhood, vinyl, run, dinner..."
                value={searchText}
                onChange={(e) => setSearchText(e.target.value)}
                className="rounded-full pl-10 pr-9"
              />
              {searchText && (
                <button
                  type="button"
                  aria-label="Clear search"
                  onClick={() => setSearchText("")}
                  className="absolute right-3 top-1/2 -translate-y-1/2 rounded-full p-0.5 text-[var(--muted-foreground)] hover:text-[var(--foreground)] cursor-pointer"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {TIME_CHIPS.map((chip) => {
                const active = timeFilter === chip.value;
                return (
                  <button
                    key={chip.value}
                    type="button"
                    onClick={() => setTimeFilter(chip.value)}
                    className={cn(
                      "rounded-full px-3.5 py-1.5 text-xs font-semibold transition-colors cursor-pointer",
                      active
                        ? "bg-[var(--accent)] text-[var(--accent-foreground)] shadow-xs"
                        : "border border-[var(--border)] bg-[var(--card)] text-[var(--foreground)] hover:bg-[var(--secondary)]",
                    )}
                  >
                    {chip.label}
                  </button>
                );
              })}

              <div className="ml-auto flex items-center gap-1.5 lg:hidden">
                <Button
                  size="sm"
                  variant={mobileMode === "list" ? "ink" : "outline"}
                  onClick={() => setMobileMode("list")}
                >
                  <List className="h-3.5 w-3.5" />
                  List
                </Button>
                <Button
                  size="sm"
                  variant={mobileMode === "map" ? "ink" : "outline"}
                  onClick={() => setMobileMode("map")}
                >
                  <MapIcon className="h-3.5 w-3.5" />
                  Map
                </Button>
              </div>
            </div>
          </div>

          {/* Category Pills */}
          <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5">
            <button
              type="button"
              onClick={() => setCategory(undefined)}
              className={cn(
                "shrink-0 rounded-full px-3.5 py-1.5 text-xs font-semibold transition-colors cursor-pointer",
                !category
                  ? "bg-[var(--stage)] text-[var(--stage-foreground)]"
                  : "bg-[var(--secondary)] text-[var(--foreground)] hover:bg-[var(--border)]/70",
              )}
            >
              Everything
            </button>
            {EVENT_CATEGORIES.map((cat) => {
              const active = category === cat;
              return (
                <button
                  key={cat}
                  type="button"
                  onClick={() => setCategory(active ? undefined : cat)}
                  className={cn(
                    "shrink-0 rounded-full px-3.5 py-1.5 text-xs font-semibold transition-colors cursor-pointer",
                    active
                      ? "bg-[var(--primary)] text-[var(--primary-foreground)]"
                      : "bg-[var(--secondary)] text-[var(--foreground)] hover:bg-[var(--border)]/70",
                  )}
                >
                  {EVENT_CATEGORY_LABELS[cat]}
                </button>
              );
            })}
            {hasCustomFilters && (
              <button
                type="button"
                onClick={clearFilters}
                className="ml-auto inline-flex shrink-0 items-center gap-1 rounded-full px-3 py-1.5 text-xs font-semibold text-[var(--primary)] hover:bg-[var(--fiesta-tint)] cursor-pointer"
              >
                <X className="h-3.5 w-3.5" />
                Reset
              </button>
            )}
          </div>
        </div>

        {/* Asymmetric Split Stage: Curated Feed + Sticky mapcn City Map */}
        <div className="mt-6 grid grid-cols-1 gap-6 lg:grid-cols-12">
          <section
            className={cn(
              "space-y-4 lg:col-span-7",
              mobileMode === "map" ? "hidden lg:block" : "block",
            )}
          >
            <div className="flex items-center justify-between">
              <h2 className="font-display text-xl font-bold text-[var(--foreground)]">
                {hasCustomFilters ? "Matching events" : "More this week"}
              </h2>
              {bounds && (
                <button
                  type="button"
                  onClick={() => setBounds(null)}
                  className="text-xs font-semibold text-[var(--primary)] hover:underline cursor-pointer"
                >
                  Show full city
                </button>
              )}
            </div>

            {events.length === 0 ? (
              <div className="rounded-[var(--radius-ticket)] border border-dashed border-[var(--border-strong)] bg-[var(--card)] p-10 text-center">
                <h3 className="font-display text-xl font-bold text-[var(--foreground)]">
                  No events match right now
                </h3>
                <p className="mx-auto mt-1.5 max-w-md text-sm text-[var(--muted-foreground)]">
                  Clear your filters, pan the map to another neighborhood, or create a new event.
                </p>
                <div className="mt-5 flex flex-wrap justify-center gap-2">
                  {hasCustomFilters && (
                    <Button variant="outline" onClick={clearFilters}>
                      Clear filters
                    </Button>
                  )}
                  <Button asChild>
                    <Link to="/create">
                      <Plus className="h-4 w-4" />
                      Create event
                    </Link>
                  </Button>
                </div>
              </div>
            ) : (
              <div className="grid grid-cols-1 gap-3.5">
                {listEvents.map((evt) => (
                  <EventCard
                    key={evt.id}
                    event={evt}
                    isHighlighted={hoveredId === evt.id || selectedEvent?.id === evt.id}
                    onHover={setHoveredId}
                  />
                ))}
              </div>
            )}
          </section>

          <aside
            className={cn(
              "lg:col-span-5",
              mobileMode === "list" ? "hidden lg:block" : "block",
            )}
          >
            <div className="sticky top-20 h-[70vh] min-h-[480px] lg:h-[calc(100vh-6.5rem)]">
              <DiscoveryMap
                events={events}
                hoveredEventId={hoveredId}
                selectedEvent={selectedEvent}
                onSelectEvent={setSelectedEvent}
                onSearchArea={(b) => setBounds(b)}
                onLocateUser={(coords) => {
                  setBounds(null);
                  setUserCoords(coords);
                }}
              />
            </div>
          </aside>
        </div>
      </div>
    </div>
  );
}
