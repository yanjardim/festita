import * as React from "react";
import { createFileRoute, Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import {
  CalendarPlus,
  ChevronLeft,
  ChevronRight,
  Copy,
  ExternalLink,
  MapPin,
  Plus,
} from "lucide-react";
import type { EventCardDto } from "@festita/shared";
import { getApiClient } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { AvatarStack } from "@/components/UserAvatar";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { cn, formatEventDateShort, formatEventTime } from "@/lib/utils";

type CalendarKind = "going" | "promoted" | "nearby";
type CalendarFilter = "all" | CalendarKind;

interface CalendarEntry {
  event: EventCardDto;
  kind: CalendarKind;
}

const KIND_META: Record<
  CalendarKind,
  { label: string; color: string; tint: string; ink: string }
> = {
  going: {
    label: "Going",
    color: "#12B886",
    tint: "#E6F8F2",
    ink: "#0A7C59",
  },
  promoted: {
    label: "Promoted",
    color: "#FFB800",
    tint: "#FFF5D6",
    ink: "#8A6200",
  },
  nearby: {
    label: "Nearby",
    color: "#0EA5E9",
    tint: "#E0F2FE",
    ink: "#0369A1",
  },
};

const WEEKDAYS = ["Su", "Mo", "Tu", "We", "Th", "Fr", "Sa"];
const MONTHS = [
  "January",
  "February",
  "March",
  "April",
  "May",
  "June",
  "July",
  "August",
  "September",
  "October",
  "November",
  "December",
];

function dayKey(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

function isoToDayKey(iso: string): string {
  return dayKey(new Date(iso));
}

function formatDayHeading(key: string): string {
  const [y, m, d] = key.split("-").map(Number);
  const date = new Date(y!, (m ?? 1) - 1, d ?? 1);
  return date.toLocaleDateString("en-US", {
    weekday: "long",
    month: "short",
    day: "numeric",
  });
}

function isPromotedCandidate(evt: EventCardDto): boolean {
  return evt.category === "music" || evt.category === "culture" || evt.goingCount >= 3;
}

export const Route = createFileRoute("/calendar")({
  loader: async () => {
    try {
      const res = await getApiClient().discoverEvents({ time: "all", limit: 60 });
      return { initialEvents: res.events };
    } catch {
      return { initialEvents: [] as EventCardDto[] };
    }
  },
  component: CalendarPage,
});

function CalendarPage() {
  const { initialEvents } = Route.useLoaderData();
  const { user, toast } = useAuth();

  const today = React.useMemo(() => new Date(), []);
  const todayKey = React.useMemo(() => dayKey(today), [today]);

  const [viewYear, setViewYear] = React.useState(today.getFullYear());
  const [viewMonth, setViewMonth] = React.useState(today.getMonth());
  const [selectedDay, setSelectedDay] = React.useState<string | null>(null);
  const [filter, setFilter] = React.useState<CalendarFilter>("all");

  const scheduleQuery = useQuery({
    queryKey: ["my-schedule", user?.id],
    queryFn: () => getApiClient().getMySchedule(),
    enabled: Boolean(user),
  });

  const discoverQuery = useQuery({
    queryKey: ["calendar-discover", user?.id],
    queryFn: () => getApiClient().discoverEvents({ time: "all", limit: 60 }),
    initialData: !user ? { events: initialEvents } : undefined,
  });

  const entries = React.useMemo<CalendarEntry[]>(() => {
    const map = new Map<string, CalendarEntry>();

    const goingEvents = [
      ...(scheduleQuery.data?.upcoming ?? []),
      ...(scheduleQuery.data?.hosting ?? []),
    ];
    for (const evt of goingEvents) {
      map.set(evt.id, { event: evt, kind: "going" });
    }

    const discovered = discoverQuery.data?.events ?? initialEvents;
    for (const evt of discovered) {
      if (map.has(evt.id)) continue;
      if (evt.myRsvpStatus === "going") {
        map.set(evt.id, { event: evt, kind: "going" });
      } else if (isPromotedCandidate(evt)) {
        map.set(evt.id, { event: evt, kind: "promoted" });
      } else {
        map.set(evt.id, { event: evt, kind: "nearby" });
      }
    }

    return [...map.values()].sort(
      (a, b) => new Date(a.event.startsAt).getTime() - new Date(b.event.startsAt).getTime(),
    );
  }, [scheduleQuery.data, discoverQuery.data, initialEvents]);

  const filteredEntries = React.useMemo(() => {
    return filter === "all" ? entries : entries.filter((e) => e.kind === filter);
  }, [entries, filter]);

  const dotsByDay = React.useMemo(() => {
    const record = new Map<string, Set<CalendarKind>>();
    for (const entry of filteredEntries) {
      const k = isoToDayKey(entry.event.startsAt);
      const set = record.get(k) ?? new Set<CalendarKind>();
      set.add(entry.kind);
      record.set(k, set);
    }
    return record;
  }, [filteredEntries]);

  const visibleEntries = React.useMemo(() => {
    if (!selectedDay) return filteredEntries;
    return filteredEntries.filter((e) => isoToDayKey(e.event.startsAt) === selectedDay);
  }, [filteredEntries, selectedDay]);

  const counts = React.useMemo(
    () => ({
      all: entries.length,
      going: entries.filter((e) => e.kind === "going").length,
      promoted: entries.filter((e) => e.kind === "promoted").length,
      nearby: entries.filter((e) => e.kind === "nearby").length,
    }),
    [entries],
  );

  const firstOfMonth = new Date(viewYear, viewMonth, 1);
  const startWeekday = firstOfMonth.getDay();
  const daysInMonth = new Date(viewYear, viewMonth + 1, 0).getDate();
  const cells: (number | null)[] = [
    ...Array.from({ length: startWeekday }, () => null),
    ...Array.from({ length: daysInMonth }, (_, i) => i + 1),
  ];
  while (cells.length % 7 !== 0) cells.push(null);

  const shiftMonth = (delta: number) => {
    const next = new Date(viewYear, viewMonth + delta, 1);
    setViewYear(next.getFullYear());
    setViewMonth(next.getMonth());
  };

  const jumpToToday = () => {
    setViewYear(today.getFullYear());
    setViewMonth(today.getMonth());
    setSelectedDay(null);
  };

  const copyFeed = async (url: string) => {
    try {
      await navigator.clipboard.writeText(url);
      toast("Calendar feed URL copied", "success");
    } catch {
      toast("Copy the URL from the box", "default");
    }
  };

  return (
    <div className="bg-[var(--stage)] pb-4">
      {/* Pine-Teal Stage Header */}
      <section className="festita-stage">
        <div className="mx-auto flex max-w-[1440px] flex-wrap items-end justify-between gap-4 px-4 py-6 sm:px-6">
          <div>
            <h1 className="font-display text-3xl font-extrabold text-[var(--stage-foreground)]">
              Calendar
            </h1>
            <p className="mt-1 text-sm font-medium text-[var(--stage-muted)]">
              {counts.going} going, {counts.promoted} promoted, {counts.nearby} nearby
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2.5">
            {scheduleQuery.data?.webcalUrl && (
              <Button
                asChild
                size="sm"
                variant="outline"
                className="border-white/20 bg-white/10 text-white hover:bg-white/18 hover:text-white"
              >
                <a href={scheduleQuery.data.webcalUrl}>
                  <CalendarPlus className="h-4 w-4 text-[#FFB800]" />
                  Sync to device calendar
                </a>
              </Button>
            )}
            <Button asChild size="sm">
              <Link to="/create">
                <Plus className="h-4 w-4" />
                Create event
              </Link>
            </Button>
          </div>
        </div>
      </section>

      {/* Floating Porcelain Linen Sheet */}
      <div className="mx-auto max-w-[1440px] px-0 sm:px-3 lg:px-4">
        <div className="festita-sheet px-4 py-5 shadow-[0_24px_60px_rgba(0,0,0,0.22)] sm:px-6 sm:py-6">
          {/* Color-coded Filter Pills */}
          <div className="no-scrollbar flex flex-nowrap items-center gap-2 overflow-x-auto border-b border-[var(--border)] pb-4">
            {(
              [
                { key: "all", label: `All (${counts.all})`, dot: null },
                { key: "going", label: `Going (${counts.going})`, dot: KIND_META.going.color },
                {
                  key: "promoted",
                  label: `Promoted (${counts.promoted})`,
                  dot: KIND_META.promoted.color,
                },
                { key: "nearby", label: `Nearby (${counts.nearby})`, dot: KIND_META.nearby.color },
              ] as const
            ).map((pill) => {
              const active = filter === pill.key;
              return (
                <button
                  key={pill.key}
                  type="button"
                  onClick={() => setFilter(pill.key)}
                  className={cn(
                    "inline-flex shrink-0 items-center gap-2 whitespace-nowrap rounded-full border px-3.5 py-1.5 text-xs font-bold transition-colors cursor-pointer",
                    active
                      ? "border-[var(--stage)] bg-[var(--stage)] text-white"
                      : "border-[var(--border)] bg-[var(--card)] text-[var(--foreground)] hover:bg-[var(--secondary)]",
                  )}
                >
                  {pill.dot && (
                    <span
                      className="h-2.5 w-2.5 rounded-full"
                      style={{ backgroundColor: pill.dot }}
                    />
                  )}
                  {pill.label}
                </button>
              );
            })}
          </div>

          <div className="mt-5 grid grid-cols-1 gap-6 lg:grid-cols-12">
            {/* Left Column: Real Interactive Month Grid + Sync Box */}
            <aside className="space-y-4 lg:col-span-5">
              <div className="space-y-4 lg:sticky lg:top-20">
                <Card className="p-4 sm:p-5">
                  <div className="mb-4 flex items-center justify-between">
                    <button
                      type="button"
                      onClick={() => shiftMonth(-1)}
                      aria-label="Previous month"
                      className="flex h-9 w-9 items-center justify-center rounded-full border border-[var(--border)] bg-[var(--background)] text-[var(--foreground)] hover:bg-[var(--secondary)] cursor-pointer"
                    >
                      <ChevronLeft className="h-4 w-4" />
                    </button>

                    <button
                      type="button"
                      onClick={jumpToToday}
                      className="font-display text-lg font-extrabold text-[var(--foreground)] hover:text-[var(--primary)] cursor-pointer"
                    >
                      {MONTHS[viewMonth]} {viewYear}
                    </button>

                    <button
                      type="button"
                      onClick={() => shiftMonth(1)}
                      aria-label="Next month"
                      className="flex h-9 w-9 items-center justify-center rounded-full border border-[var(--border)] bg-[var(--background)] text-[var(--foreground)] hover:bg-[var(--secondary)] cursor-pointer"
                    >
                      <ChevronRight className="h-4 w-4" />
                    </button>
                  </div>

                  <div className="mb-2 grid grid-cols-7 text-center">
                    {WEEKDAYS.map((w) => (
                      <span
                        key={w}
                        className="text-xs font-bold text-[var(--muted-foreground)]"
                      >
                        {w}
                      </span>
                    ))}
                  </div>

                  <div className="grid grid-cols-7 gap-1">
                    {cells.map((dayNum, idx) => {
                      if (dayNum === null) {
                        return <div key={`empty-${idx}`} className="h-12" />;
                      }
                      const cellDate = new Date(viewYear, viewMonth, dayNum);
                      const key = dayKey(cellDate);
                      const isSelected = selectedDay === key;
                      const isTodayCell = key === todayKey;
                      const kinds = dotsByDay.get(key);
                      const orderedKinds: CalendarKind[] = kinds
                        ? (["going", "promoted", "nearby"] as const).filter((k) => kinds.has(k))
                        : [];

                      return (
                        <button
                          key={key}
                          type="button"
                          onClick={() => setSelectedDay((prev) => (prev === key ? null : key))}
                          className={cn(
                            "flex h-11 flex-col items-center justify-center gap-1 rounded-xl transition-colors cursor-pointer sm:h-12",
                            isSelected
                              ? "bg-[var(--stage)] text-white"
                              : isTodayCell
                                ? "bg-[var(--secondary)] text-[var(--primary)]"
                                : "text-[var(--foreground)] hover:bg-[var(--secondary)]",
                          )}
                        >
                          <span className="tabular-nums text-sm font-bold">{dayNum}</span>
                          <span className="flex h-1.5 items-center gap-1">
                            {orderedKinds.map((kind) => (
                              <span
                                key={kind}
                                className="h-1.5 w-1.5 rounded-full"
                                style={{ backgroundColor: KIND_META[kind].color }}
                              />
                            ))}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </Card>

                {/* Live Subscription Card (if signed in) or Sign-in Prompt */}
                {user && scheduleQuery.data ? (
                  <Card className="p-4">
                    <div className="flex items-center gap-2">
                      <CalendarPlus className="h-4 w-4 text-[var(--primary)]" />
                      <h2 className="font-display text-sm font-bold">Live calendar feed</h2>
                    </div>
                    <p className="mt-1 text-xs text-[var(--muted-foreground)]">
                      Subscribe once in Apple, Google, or Outlook Calendar so Going events stay updated automatically.
                    </p>
                    <div className="mt-3 flex gap-2">
                      <Input
                        readOnly
                        value={scheduleQuery.data.calendarFeedUrl}
                        className="h-9 text-xs"
                      />
                      <Button
                        size="sm"
                        variant="outline"
                        onClick={() => void copyFeed(scheduleQuery.data!.calendarFeedUrl)}
                      >
                        <Copy className="h-3.5 w-3.5" />
                      </Button>
                    </div>
                    <div className="mt-2.5">
                      <Button asChild size="sm" variant="going" className="w-full">
                        <a href={scheduleQuery.data.webcalUrl}>
                          <ExternalLink className="h-3.5 w-3.5" />
                          Open in Calendar app
                        </a>
                      </Button>
                    </div>
                  </Card>
                ) : (
                  <Card className="p-4">
                    <h2 className="font-display text-sm font-bold">Track your Going plans</h2>
                    <p className="mt-1 text-xs text-[var(--muted-foreground)]">
                      Sign in to highlight events you're going to in green and unlock automatic calendar sync.
                    </p>
                    <Button asChild size="sm" variant="outline" className="mt-3 w-full">
                      <Link to="/auth">Sign in</Link>
                    </Button>
                  </Card>
                )}
              </div>
            </aside>

            {/* Right Column: Color-Coded Schedule Agenda */}
            <section className="space-y-4 lg:col-span-7">
              <div className="flex items-center justify-between">
                <h2 className="font-display text-xl font-bold text-[var(--foreground)]">
                  {selectedDay ? formatDayHeading(selectedDay) : "Upcoming schedule"}
                </h2>
                {selectedDay && (
                  <button
                    type="button"
                    onClick={() => setSelectedDay(null)}
                    className="rounded-full bg-[var(--secondary)] px-3 py-1 text-xs font-bold text-[var(--foreground)] hover:bg-[var(--border)]/70 cursor-pointer"
                  >
                    Show all upcoming
                  </button>
                )}
              </div>

              {visibleEntries.length === 0 ? (
                <Card className="border-dashed p-10 text-center">
                  <p className="font-display text-lg font-bold text-[var(--foreground)]">
                    {selectedDay ? "Nothing scheduled on this day" : "No events in this filter"}
                  </p>
                  <p className="mt-1 text-sm text-[var(--muted-foreground)]">
                    {selectedDay
                      ? "Pick another highlighted date or view all upcoming events."
                      : "Switch filters or explore events around the city."}
                  </p>
                  <div className="mt-4 flex justify-center gap-2">
                    {selectedDay && (
                      <Button size="sm" variant="outline" onClick={() => setSelectedDay(null)}>
                        Show all upcoming
                      </Button>
                    )}
                    <Button asChild size="sm">
                      <Link to="/discover">Explore events</Link>
                    </Button>
                  </div>
                </Card>
              ) : (
                <div className="space-y-3">
                  {visibleEntries.map(({ event, kind }) => {
                    const meta = KIND_META[kind];
                    const icsUrl = getApiClient().getEventIcsUrl(event.slug);
                    return (
                      <div
                        key={event.id}
                        className="group flex overflow-hidden rounded-[var(--radius-poster)] border border-[var(--border)] bg-[var(--card)] shadow-[var(--shadow-card)] transition-colors hover:border-[var(--border-strong)]"
                      >
                        <div
                          className="w-1.5 shrink-0"
                          style={{ backgroundColor: meta.color }}
                        />
                        <div className="flex min-w-0 flex-1 flex-col gap-2 p-4">
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <span className="tabular-nums text-xs font-bold text-[var(--primary)]">
                              {formatEventDateShort(event.startsAt)} at{" "}
                              {formatEventTime(event.startsAt)}
                            </span>
                            <span
                              className="inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-[11px] font-bold"
                              style={{ backgroundColor: meta.tint, color: meta.ink }}
                            >
                              <span
                                className="h-1.5 w-1.5 rounded-full"
                                style={{ backgroundColor: meta.color }}
                              />
                              {meta.label}
                            </span>
                          </div>

                          <Link
                            to="/e/$slug"
                            params={{ slug: event.slug }}
                            className="font-display text-lg font-bold leading-snug text-[var(--foreground)] group-hover:text-[var(--primary)]"
                          >
                            {event.title}
                          </Link>

                          {event.description && (
                            <p className="line-clamp-2 text-xs leading-relaxed text-[var(--muted-foreground)]">
                              {event.description}
                            </p>
                          )}

                          <p className="flex items-center gap-1.5 text-xs text-[var(--muted-foreground)]">
                            <MapPin className="h-3.5 w-3.5 shrink-0" />
                            <span className="truncate">
                              {event.venueName}, {event.neighborhood}
                            </span>
                          </p>

                          <div className="mt-1 flex flex-wrap items-center justify-between gap-2 border-t border-[var(--border)] pt-3">
                            <div className="flex items-center gap-2">
                              <AvatarStack
                                users={event.goingPreview}
                                totalCount={event.goingCount}
                                max={3}
                                size="sm"
                              />
                              <span className="tabular-nums text-xs font-semibold text-[var(--foreground)]">
                                {event.goingCount} going
                              </span>
                            </div>

                            <div className="flex items-center gap-2">
                              <a
                                href={icsUrl}
                                download={`${event.slug}.ics`}
                                className="inline-flex items-center gap-1.5 rounded-full border border-[var(--border)] bg-[var(--background)] px-3 py-1 text-xs font-semibold text-[var(--foreground)] hover:bg-[var(--secondary)]"
                              >
                                <CalendarPlus className="h-3.5 w-3.5" />
                                .ics
                              </a>
                              <Link
                                to="/e/$slug"
                                params={{ slug: event.slug }}
                                className="inline-flex items-center rounded-full bg-[var(--secondary)] px-3 py-1 text-xs font-bold text-[var(--foreground)] hover:bg-[var(--primary)] hover:text-white"
                              >
                                Open
                              </Link>
                            </div>
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </section>
          </div>
        </div>
      </div>
    </div>
  );
}
