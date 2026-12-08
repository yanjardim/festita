import * as React from "react";
import { createFileRoute, Link } from "@tanstack/react-router";
import { createIsomorphicFn } from "@tanstack/react-start";
import { getRequestHeader } from "@tanstack/react-start/server";
import { useQuery } from "@tanstack/react-query";
import {
  CalendarPlus,
  ChevronLeft,
  ChevronRight,
  Copy,
  ExternalLink,
  MapPin,
  Plus,
  SlidersHorizontal,
} from "lucide-react";
import { resolveEventDistanceKm, type EventCardDto } from "@festita/shared";
import {
  formatDayHeading,
  formatEventDistance,
  formatMonthYear,
  formatShortDate,
  formatTime24,
  getWeekdayHeaders,
  useFestitaLocale,
  useTranslation,
} from "@festita/i18n";
import { getApiClient } from "@/lib/api";
import { track } from "@/lib/analytics";
import { hasSessionCookieInHeader, useAuth } from "@/lib/auth";
import { useUserLocation } from "@/lib/location";
import { RequireAuth } from "@/components/RequireAuth";
import { DistancePill } from "@/components/DistancePill";
import { AvatarStack } from "@/components/UserAvatar";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";
import { buildSeoHead } from "@/lib/seo";

type CalendarKind = "hosting" | "going" | "promoted" | "nearby";
type CalendarFilter = "all" | CalendarKind;

interface CalendarEntry {
  event: EventCardDto;
  kind: CalendarKind;
}

const KIND_STYLE: Record<CalendarKind, { color: string; tint: string; ink: string }> = {
  hosting: { color: "#FF4D6D", tint: "#FFE8ED", ink: "#B91C42" },
  going: { color: "#12B886", tint: "#E6F8F2", ink: "#0A7C59" },
  promoted: { color: "#FFB800", tint: "#FFF5D6", ink: "#8A6200" },
  nearby: { color: "#0EA5E9", tint: "#E0F2FE", ink: "#0369A1" },
};

function dayKey(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

function isoToDayKey(iso: string): string {
  return dayKey(new Date(iso));
}

function isPromotedCandidate(evt: EventCardDto): boolean {
  return Boolean(evt.promotion?.isPromoted);
}

/** Server: does the request carry a session (cookie or bearer hint)? Client: always try. */
const mayHaveSession = createIsomorphicFn()
  .server((): boolean => hasSessionCookieInHeader(getRequestHeader("cookie")))
  .client((): boolean => true);

export const Route = createFileRoute("/calendar")({
  head: () =>
    buildSeoHead({
      title: "Meu calendário — Festita",
      description: "Seu calendário de eventos no Festita: o que você organiza, onde vai e o que está rolando perto de você.",
      noindex: true,
      nofollow: true,
      omitCanonical: true,
    }),
  loader: async () => {
    // Anonymous SSR (crawlers, signed-out visitors) never needs the 60-event feed.
    if (!mayHaveSession()) {
      return { initialEvents: [] as EventCardDto[] };
    }
    try {
      const res = await getApiClient().discoverEvents({
        time: "all",
        sort: "recommended",
        surface: "calendar",
        limit: 60,
      });
      return { initialEvents: res.events };
    } catch {
      return { initialEvents: [] as EventCardDto[] };
    }
  },
  component: () => (
    <RequireAuth>
      <CalendarPage />
    </RequireAuth>
  ),
});

function CalendarPage() {
  const { initialEvents } = Route.useLoaderData();
  const { t } = useTranslation();
  const { locale } = useFestitaLocale();
  const { user, toast } = useAuth();
  const {
    coords: userCoords,
    unit: distanceUnit,
    isApproximate: distanceIsApproximate,
  } = useUserLocation();

  const today = React.useMemo(() => new Date(), []);
  const todayKey = React.useMemo(() => dayKey(today), [today]);
  const weekdays = getWeekdayHeaders(locale);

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
    queryFn: () =>
      getApiClient().discoverEvents({
        time: "all",
        sort: "recommended",
        surface: "calendar",
        limit: 60,
      }),
    initialData: !user ? { events: initialEvents } : undefined,
  });

  const entries = React.useMemo<CalendarEntry[]>(() => {
    const map = new Map<string, CalendarEntry>();

    for (const evt of scheduleQuery.data?.hosting ?? []) {
      map.set(evt.id, { event: evt, kind: "hosting" });
    }

    for (const evt of scheduleQuery.data?.upcoming ?? []) {
      if (!map.has(evt.id)) {
        map.set(evt.id, { event: evt, kind: "going" });
      }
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
      hosting: entries.filter((e) => e.kind === "hosting").length,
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
      toast(t("calendar.feedCopied"), "success");
    } catch {
      toast(t("calendar.copyFromBox"), "default");
    }
  };

  const kindLabel = (kind: CalendarKind) =>
    kind === "hosting"
      ? t("calendar.kindHosting")
      : kind === "going"
        ? t("calendar.kindGoing")
        : kind === "promoted"
          ? t("calendar.kindPromoted")
          : t("calendar.kindNearby");

  return (
    <div className="bg-[var(--background)] pb-12">
      <header className="border-b border-[var(--border)]">
        <div className="mx-auto max-w-[1440px] px-4 pb-5 pt-7 sm:px-6 sm:pt-8">
          <div className="flex flex-wrap items-end justify-between gap-4">
            <div>
              <h1 className="font-display text-2xl font-extrabold tracking-tight text-[var(--foreground)] sm:text-3xl">
                {t("calendar.title")}
              </h1>
              <p className="mt-1 text-sm font-medium text-[var(--muted-foreground)]">
                {t("calendar.summary", {
                  going: counts.going,
                  promoted: counts.promoted,
                  nearby: counts.nearby,
                })}
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2.5">
              {scheduleQuery.data?.webcalUrl && (
                <Button asChild size="sm" variant="outline">
                  <a href={scheduleQuery.data.webcalUrl} onClick={() => track("calendar_added", { channel: "webcal" })}>
                    <CalendarPlus className="h-4 w-4 text-[var(--primary)]" />
                    {t("calendar.syncToDevice")}
                  </a>
                </Button>
              )}
              <Button asChild size="sm">
                <Link to="/create">
                  <Plus className="h-4 w-4" />
                  {t("common.createEvent")}
                </Link>
              </Button>
            </div>
          </div>

          <div className="no-scrollbar mt-5 flex flex-nowrap items-center gap-2 overflow-x-auto pb-0.5">
            {(
              [
                { key: "all", label: t("calendar.filterAll", { count: counts.all }), dot: null },
                ...(user
                  ? [
                      {
                        key: "hosting" as const,
                        label: t("calendar.filterHosting", { count: counts.hosting }),
                        dot: KIND_STYLE.hosting.color,
                      },
                    ]
                  : []),
                {
                  key: "going",
                  label: t("calendar.filterGoing", { count: counts.going }),
                  dot: KIND_STYLE.going.color,
                },
                {
                  key: "promoted",
                  label: t("calendar.filterPromoted", { count: counts.promoted }),
                  dot: KIND_STYLE.promoted.color,
                },
                {
                  key: "nearby",
                  label: t("calendar.filterNearby", { count: counts.nearby }),
                  dot: KIND_STYLE.nearby.color,
                },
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
                      ? "border-[var(--foreground)] bg-[var(--foreground)] text-[var(--background)]"
                      : "border-[var(--border)] bg-[var(--card)] text-[var(--foreground)] hover:border-[var(--border-strong)] hover:bg-[var(--secondary)]",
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
        </div>
      </header>

      <div className="mx-auto max-w-[1440px] px-4 pt-6 sm:px-6">
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
            <aside className="space-y-4 lg:col-span-5">
              <div className="space-y-4 lg:sticky lg:top-20">
                <Card className="p-4 sm:p-5">
                  <div className="mb-4 flex items-center justify-between">
                    <button
                      type="button"
                      onClick={() => shiftMonth(-1)}
                      aria-label={t("calendar.prevMonth")}
                      className="flex h-9 w-9 items-center justify-center rounded-full border border-[var(--border)] bg-[var(--background)] text-[var(--foreground)] hover:bg-[var(--secondary)] cursor-pointer"
                    >
                      <ChevronLeft className="h-4 w-4" />
                    </button>

                    <button
                      type="button"
                      onClick={jumpToToday}
                      className="font-display text-lg font-extrabold text-[var(--foreground)] hover:text-[var(--primary)] cursor-pointer"
                    >
                      {formatMonthYear(viewYear, viewMonth, locale)}
                    </button>

                    <button
                      type="button"
                      onClick={() => shiftMonth(1)}
                      aria-label={t("calendar.nextMonth")}
                      className="flex h-9 w-9 items-center justify-center rounded-full border border-[var(--border)] bg-[var(--background)] text-[var(--foreground)] hover:bg-[var(--secondary)] cursor-pointer"
                    >
                      <ChevronRight className="h-4 w-4" />
                    </button>
                  </div>

                  <div className="mb-2 grid grid-cols-7 text-center">
                    {weekdays.map((w) => (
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
                        return <div key={`empty-${idx}`} className="h-11 sm:h-12" />;
                      }
                      const cellDate = new Date(viewYear, viewMonth, dayNum);
                      const key = dayKey(cellDate);
                      const isSelected = selectedDay === key;
                      const isTodayCell = key === todayKey;
                      const kinds = dotsByDay.get(key);
                      const orderedKinds: CalendarKind[] = kinds
                        ? (["hosting", "going", "promoted", "nearby"] as const).filter((k) =>
                            kinds.has(k),
                          )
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
                                style={{ backgroundColor: KIND_STYLE[kind].color }}
                              />
                            ))}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </Card>

                {user && scheduleQuery.data ? (
                  <Card className="p-4">
                    <div className="flex items-center gap-2">
                      <CalendarPlus className="h-4 w-4 text-[var(--primary)]" />
                      <h2 className="font-display text-sm font-bold">
                        {t("calendar.liveFeedTitle")}
                      </h2>
                    </div>
                    <p className="mt-1 text-xs text-[var(--muted-foreground)]">
                      {t("calendar.liveFeedSub")}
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
                        <a href={scheduleQuery.data.webcalUrl} onClick={() => track("calendar_added", { channel: "webcal" })}>
                          <ExternalLink className="h-3.5 w-3.5" />
                          {t("calendar.openInCalendarApp")}
                        </a>
                      </Button>
                    </div>
                  </Card>
                ) : (
                  <Card className="p-4">
                    <h2 className="font-display text-sm font-bold">
                      {t("calendar.trackPlansTitle")}
                    </h2>
                    <p className="mt-1 text-xs text-[var(--muted-foreground)]">
                      {t("calendar.trackPlansSub")}
                    </p>
                    <Button asChild size="sm" variant="outline" className="mt-3 w-full">
                      <Link to="/auth">{t("common.signIn")}</Link>
                    </Button>
                  </Card>
                )}
              </div>
            </aside>

            <section className="space-y-4 lg:col-span-7">
              <div className="flex items-center justify-between">
                <h2 className="font-display text-xl font-bold text-[var(--foreground)]">
                  {selectedDay
                    ? formatDayHeading(selectedDay, locale)
                    : t("calendar.upcomingSchedule")}
                </h2>
                {selectedDay && (
                  <button
                    type="button"
                    onClick={() => setSelectedDay(null)}
                    className="rounded-full bg-[var(--secondary)] px-3 py-1 text-xs font-bold text-[var(--foreground)] hover:bg-[var(--border)]/70 cursor-pointer"
                  >
                    {t("common.showAllUpcoming")}
                  </button>
                )}
              </div>

              {visibleEntries.length === 0 ? (
                <Card className="border-dashed p-10 text-center">
                  <p className="font-display text-lg font-bold text-[var(--foreground)]">
                    {selectedDay ? t("calendar.nothingOnDayTitle") : t("calendar.nothingInFilterTitle")}
                  </p>
                  <p className="mt-1 text-sm text-[var(--muted-foreground)]">
                    {selectedDay ? t("calendar.nothingOnDaySub") : t("calendar.nothingInFilterSub")}
                  </p>
                  <div className="mt-4 flex justify-center gap-2">
                    {selectedDay && (
                      <Button size="sm" variant="outline" onClick={() => setSelectedDay(null)}>
                        {t("common.showAllUpcoming")}
                      </Button>
                    )}
                    <Button asChild size="sm">
                      <Link to="/discover">{t("landing.exploreCta")}</Link>
                    </Button>
                  </div>
                </Card>
              ) : (
                <div className="space-y-3">
                  {visibleEntries.map(({ event, kind }) => {
                    const style = KIND_STYLE[kind];
                    const icsUrl = getApiClient().getEventIcsUrl(event.slug);
                    const distanceLabel = formatEventDistance(
                      resolveEventDistanceKm(event, userCoords),
                      { unit: distanceUnit, locale, style: "away", approximate: distanceIsApproximate },
                    );
                    return (
                      <div
                        key={event.id}
                        className="group flex overflow-hidden rounded-[var(--radius-poster)] border border-[var(--border)] bg-[var(--card)] shadow-[var(--shadow-card)] transition-colors hover:border-[var(--border-strong)]"
                      >
                        <div className="w-1.5 shrink-0" style={{ backgroundColor: style.color }} />
                        <div className="flex min-w-0 flex-1 flex-col gap-2 p-4">
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <span className="tabular-nums text-xs font-bold text-[var(--primary)]">
                              {t("common.atTime", {
                                date: formatShortDate(event.startsAt, locale),
                                time: formatTime24(event.startsAt, locale),
                              })}
                            </span>
                            <span
                              className="inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-[11px] font-bold"
                              style={{ backgroundColor: style.tint, color: style.ink }}
                            >
                              <span
                                className="h-1.5 w-1.5 rounded-full"
                                style={{ backgroundColor: style.color }}
                              />
                              {kindLabel(kind)}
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

                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <p className="flex min-w-0 items-center gap-1.5 text-xs text-[var(--muted-foreground)]">
                              <MapPin className="h-3.5 w-3.5 shrink-0" />
                              <span className="truncate">
                                {event.venueName}, {event.neighborhood}
                              </span>
                            </p>
                            {distanceLabel && <DistancePill label={distanceLabel} />}
                          </div>

                          <div className="mt-1 flex flex-wrap items-center justify-between gap-2 border-t border-[var(--border)] pt-3">
                            <div className="flex items-center gap-2">
                              <AvatarStack
                                users={event.goingPreview}
                                totalCount={event.goingCount}
                                max={3}
                                size="sm"
                              />
                              <span className="tabular-nums text-xs font-semibold text-[var(--foreground)]">
                                {t("common.goingCount", { count: event.goingCount })}
                              </span>
                            </div>

                            <div className="flex items-center gap-2">
                              {kind === "hosting" && (
                                <Link
                                  to="/e/$slug/manage"
                                  params={{ slug: event.slug }}
                                  className="inline-flex items-center gap-1 rounded-full bg-[var(--primary)] px-3 py-1 text-xs font-bold text-white hover:opacity-90"
                                >
                                  <SlidersHorizontal className="h-3 w-3" />
                                  {t("manage.button")}
                                </Link>
                              )}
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
                                {t("common.open")}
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
  );
}
