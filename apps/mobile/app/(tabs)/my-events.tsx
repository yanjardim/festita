import * as React from "react";
import {
  Alert,
  Linking,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { useRouter } from "expo-router";
import { useQuery } from "@tanstack/react-query";
import { CalendarPlus, ChevronLeft, ChevronRight, MapPin } from "lucide-react-native";
import type { EventCardDto } from "@festita/shared";
import { festitaColors, festitaRadii } from "@festita/design-tokens";
import { mobileApi, useMobileAuth } from "@/lib/auth";
import { formatShortDate, formatTime24 } from "@/lib/config";
import { saveEventToDeviceCalendar } from "@/lib/calendar";
import { AvatarStack } from "@/components/ui/UserAvatar";

const C = festitaColors.light;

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
    color: C.verdigris,
    tint: C.verdigrisTint,
    ink: C.verdigrisDeep,
  },
  promoted: {
    label: "Promoted",
    color: C.marigold,
    tint: C.marigoldTint,
    ink: C.marigoldInk,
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
  return (
    evt.category === "music" ||
    evt.category === "culture" ||
    evt.goingCount >= 3
  );
}

export default function CalendarScreen() {
  const { user } = useMobileAuth();
  const router = useRouter();

  const today = React.useMemo(() => new Date(), []);
  const todayKey = React.useMemo(() => dayKey(today), [today]);

  const [viewYear, setViewYear] = React.useState(today.getFullYear());
  const [viewMonth, setViewMonth] = React.useState(today.getMonth());
  const [selectedDay, setSelectedDay] = React.useState<string | null>(null);
  const [filter, setFilter] = React.useState<CalendarFilter>("all");

  const scheduleQuery = useQuery({
    queryKey: ["mobile-schedule", user?.id],
    queryFn: () => mobileApi.getMySchedule(),
    enabled: Boolean(user),
  });

  const discoverQuery = useQuery({
    queryKey: ["mobile-calendar-discover", user?.id],
    queryFn: () => mobileApi.discoverEvents({ time: "all", limit: 60 }),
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

    const discovered = discoverQuery.data?.events ?? [];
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
  }, [scheduleQuery.data, discoverQuery.data]);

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

  return (
    <SafeAreaView style={styles.screen} edges={["top"]}>
      {/* Unified Pine-Teal Top Stage */}
      <View style={styles.stageHeader}>
        <View style={styles.stageRow}>
          <View>
            <Text style={styles.stageTitle}>Calendar</Text>
            <Text style={styles.stageSub}>
              {counts.going} going, {counts.promoted} promoted, {counts.nearby} nearby
            </Text>
          </View>
          {scheduleQuery.data?.webcalUrl && (
            <Pressable
              onPress={() => void Linking.openURL(scheduleQuery.data!.webcalUrl)}
              style={styles.syncPill}
              accessibilityLabel="Subscribe to live calendar feed"
            >
              <CalendarPlus size={14} color={C.marigold} />
              <Text style={styles.syncPillText}>Sync</Text>
            </Pressable>
          )}
        </View>
      </View>

      {/* Floating Porcelain Canvas (rounded top & bottom over Pine-Teal stage) */}
      <View style={styles.body}>
        <ScrollView
          contentContainerStyle={styles.content}
          refreshControl={
            <RefreshControl
              refreshing={scheduleQuery.isRefetching || discoverQuery.isRefetching}
              onRefresh={() => {
                void discoverQuery.refetch();
                if (user) void scheduleQuery.refetch();
              }}
              tintColor={C.fiesta}
            />
          }
        >
          {/* Color-coded Filter Pills */}
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={styles.filterRow}
          >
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
                <Pressable
                  key={pill.key}
                  onPress={() => setFilter(pill.key)}
                  style={[styles.filterPill, active && styles.filterPillActive]}
                >
                  {pill.dot && <View style={[styles.legendDot, { backgroundColor: pill.dot }]} />}
                  <Text style={[styles.filterText, active && styles.filterTextActive]}>
                    {pill.label}
                  </Text>
                </Pressable>
              );
            })}
          </ScrollView>

          {/* Interactive Month Grid Card */}
          <View style={styles.calendarCard}>
            <View style={styles.monthBar}>
              <Pressable
                onPress={() => shiftMonth(-1)}
                style={styles.navBtn}
                accessibilityLabel="Previous month"
              >
                <ChevronLeft size={18} color={C.ink} />
              </Pressable>

              <Pressable onPress={jumpToToday} style={styles.monthCenter}>
                <Text style={styles.monthTitle}>
                  {MONTHS[viewMonth]} {viewYear}
                </Text>
              </Pressable>

              <Pressable
                onPress={() => shiftMonth(1)}
                style={styles.navBtn}
                accessibilityLabel="Next month"
              >
                <ChevronRight size={18} color={C.ink} />
              </Pressable>
            </View>

            <View style={styles.weekRow}>
              {WEEKDAYS.map((w) => (
                <Text key={w} style={styles.weekLabel}>
                  {w}
                </Text>
              ))}
            </View>

            <View style={styles.grid}>
              {cells.map((dayNum, idx) => {
                if (dayNum === null) {
                  return <View key={`e-${idx}`} style={styles.cell} />;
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
                  <Pressable
                    key={key}
                    onPress={() => setSelectedDay((prev) => (prev === key ? null : key))}
                    style={[
                      styles.cell,
                      isTodayCell && !isSelected && styles.cellToday,
                      isSelected && styles.cellSelected,
                    ]}
                  >
                    <Text
                      style={[
                        styles.cellNum,
                        isTodayCell && !isSelected && styles.cellNumToday,
                        isSelected && styles.cellNumSelected,
                      ]}
                    >
                      {dayNum}
                    </Text>
                    <View style={styles.dotRow}>
                      {orderedKinds.map((kind) => (
                        <View
                          key={kind}
                          style={[
                            styles.cellDot,
                            { backgroundColor: KIND_META[kind].color },
                          ]}
                        />
                      ))}
                    </View>
                  </Pressable>
                );
              })}
            </View>
          </View>

          {/* Agenda Section Header */}
          <View style={styles.agendaHeader}>
            <Text style={styles.agendaTitle}>
              {selectedDay ? formatDayHeading(selectedDay) : "Upcoming schedule"}
            </Text>
            {selectedDay && (
              <Pressable onPress={() => setSelectedDay(null)} style={styles.clearDayBtn}>
                <Text style={styles.clearDayText}>Show all</Text>
              </Pressable>
            )}
          </View>

          {visibleEntries.length === 0 ? (
            <View style={styles.emptyBox}>
              <Text style={styles.emptyTitle}>
                {selectedDay ? "Nothing scheduled on this day" : "No events in this filter"}
              </Text>
              <Text style={styles.emptySub}>
                {selectedDay
                  ? "Pick another highlighted date or show all upcoming events."
                  : "Switch filters or discover events around your neighborhood."}
              </Text>
            </View>
          ) : (
            <View style={styles.agendaList}>
              {visibleEntries.map(({ event, kind }) => {
                const meta = KIND_META[kind];
                return (
                  <Pressable
                    key={event.id}
                    onPress={() =>
                      router.push({ pathname: "/event/[slug]", params: { slug: event.slug } })
                    }
                    style={styles.eventCard}
                  >
                    <View style={[styles.accentRail, { backgroundColor: meta.color }]} />
                    <View style={styles.eventContent}>
                      <View style={styles.eventTopRow}>
                        <Text style={styles.eventTime}>
                          {formatShortDate(event.startsAt)} at {formatTime24(event.startsAt)}
                        </Text>
                        <View style={[styles.kindBadge, { backgroundColor: meta.tint }]}>
                          <View style={[styles.kindDot, { backgroundColor: meta.color }]} />
                          <Text style={[styles.kindLabel, { color: meta.ink }]}>{meta.label}</Text>
                        </View>
                      </View>

                      <Text style={styles.eventTitle} numberOfLines={2}>
                        {event.title}
                      </Text>

                      {event.description ? (
                        <Text style={styles.eventDesc} numberOfLines={2}>
                          {event.description}
                        </Text>
                      ) : null}

                      <View style={styles.venueRow}>
                        <MapPin size={13} color={C.graphite} />
                        <Text style={styles.venueText} numberOfLines={1}>
                          {event.venueName}, {event.neighborhood}
                        </Text>
                      </View>

                      <View style={styles.eventBottomRow}>
                        <View style={styles.attendeeRow}>
                          <AvatarStack
                            users={event.goingPreview}
                            totalCount={event.goingCount}
                            max={3}
                            size={22}
                            borderColor={C.surface}
                          />
                          <Text style={styles.goingCountText}>{event.goingCount} going</Text>
                        </View>

                        <Pressable
                          onPress={async (e) => {
                            e.stopPropagation();
                            const res = await saveEventToDeviceCalendar({
                              id: event.id,
                              slug: event.slug,
                              title: event.title,
                              startsAt: event.startsAt,
                              endsAt: event.endsAt,
                              location: `${event.venueName}, ${event.neighborhood}`,
                            });
                            if (res.savedNatively) {
                              Alert.alert("Saved to calendar", `${event.title} added to your phone.`);
                            }
                          }}
                          style={styles.addCalBtn}
                          accessibilityLabel="Add to phone calendar"
                        >
                          <CalendarPlus size={14} color={C.ink} />
                          <Text style={styles.addCalText}>Add</Text>
                        </Pressable>
                      </View>
                    </View>
                  </Pressable>
                );
              })}
            </View>
          )}
        </ScrollView>
      </View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: C.stage },
  stageHeader: {
    backgroundColor: C.stage,
    paddingHorizontal: 18,
    paddingTop: 8,
    paddingBottom: 16,
  },
  stageRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 12,
  },
  stageTitle: { fontSize: 24, fontWeight: "800", color: C.stageInk, letterSpacing: -0.6 },
  stageSub: { fontSize: 13, fontWeight: "600", color: C.stageMuted, marginTop: 3 },
  syncPill: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: festitaRadii.pill,
    backgroundColor: "rgba(248, 246, 241, 0.12)",
    borderWidth: 1,
    borderColor: "rgba(248, 246, 241, 0.18)",
  },
  syncPillText: { fontSize: 12, fontWeight: "700", color: C.stageInk },
  body: {
    flex: 1,
    backgroundColor: C.canvas,
    borderRadius: 26,
    overflow: "hidden",
  },
  content: { padding: 16, gap: 14, paddingBottom: 28 },
  filterRow: { gap: 8, paddingVertical: 2 },
  filterPill: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    paddingHorizontal: 13,
    paddingVertical: 8,
    borderRadius: festitaRadii.pill,
    backgroundColor: C.surface,
    borderWidth: 1,
    borderColor: C.hairline,
  },
  filterPillActive: {
    backgroundColor: C.stage,
    borderColor: C.stage,
  },
  legendDot: { width: 8, height: 8, borderRadius: 4 },
  filterText: { fontSize: 12, fontWeight: "700", color: C.ink },
  filterTextActive: { color: "#FFFFFF" },
  calendarCard: {
    backgroundColor: C.surface,
    borderRadius: festitaRadii.ticket,
    borderWidth: 1,
    borderColor: C.hairline,
    padding: 14,
    shadowColor: "#0B1F1E",
    shadowOpacity: 0.06,
    shadowRadius: 10,
    shadowOffset: { width: 0, height: 3 },
    elevation: 2,
  },
  monthBar: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    marginBottom: 12,
  },
  navBtn: {
    width: 34,
    height: 34,
    borderRadius: 17,
    backgroundColor: C.canvas,
    borderWidth: 1,
    borderColor: C.hairline,
    alignItems: "center",
    justifyContent: "center",
  },
  monthCenter: { alignItems: "center" },
  monthTitle: { fontSize: 16, fontWeight: "800", color: C.ink },
  weekRow: {
    flexDirection: "row",
    marginBottom: 6,
  },
  weekLabel: {
    width: "14.285%",
    textAlign: "center",
    fontSize: 11,
    fontWeight: "700",
    color: C.graphite,
  },
  grid: {
    flexDirection: "row",
    flexWrap: "wrap",
  },
  cell: {
    width: "14.285%",
    height: 44,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: 12,
    gap: 3,
  },
  cellToday: {
    backgroundColor: C.surfaceMuted,
  },
  cellSelected: {
    backgroundColor: C.stage,
  },
  cellNum: {
    fontSize: 13,
    fontWeight: "700",
    color: C.ink,
  },
  cellNumToday: {
    color: C.fiesta,
    fontWeight: "800",
  },
  cellNumSelected: {
    color: "#FFFFFF",
    fontWeight: "800",
  },
  dotRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 3,
    height: 6,
  },
  cellDot: {
    width: 5,
    height: 5,
    borderRadius: 2.5,
  },
  agendaHeader: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    marginTop: 2,
  },
  agendaTitle: { fontSize: 17, fontWeight: "800", color: C.ink },
  clearDayBtn: {
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: festitaRadii.pill,
    backgroundColor: C.surfaceMuted,
  },
  clearDayText: { fontSize: 12, fontWeight: "700", color: C.ink },
  agendaList: { gap: 10 },
  eventCard: {
    flexDirection: "row",
    backgroundColor: C.surface,
    borderRadius: festitaRadii.poster,
    borderWidth: 1,
    borderColor: C.hairline,
    overflow: "hidden",
  },
  accentRail: {
    width: 5,
  },
  eventContent: {
    flex: 1,
    padding: 13,
    gap: 4,
  },
  eventTopRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 8,
  },
  eventTime: { fontSize: 12, fontWeight: "700", color: C.fiesta },
  kindBadge: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: festitaRadii.pill,
  },
  kindDot: { width: 6, height: 6, borderRadius: 3 },
  kindLabel: { fontSize: 11, fontWeight: "700" },
  eventTitle: { fontSize: 16, fontWeight: "800", color: C.ink },
  eventDesc: { fontSize: 12, lineHeight: 17, color: C.graphite },
  venueRow: { flexDirection: "row", alignItems: "center", gap: 5, marginTop: 2 },
  venueText: { fontSize: 12, color: C.graphite, flex: 1 },
  eventBottomRow: {
    marginTop: 6,
    paddingTop: 8,
    borderTopWidth: 1,
    borderTopColor: C.hairline,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  attendeeRow: { flexDirection: "row", alignItems: "center", gap: 6 },
  goingCountText: { fontSize: 12, fontWeight: "700", color: C.ink },
  addCalBtn: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: festitaRadii.pill,
    borderWidth: 1,
    borderColor: C.hairline,
    backgroundColor: C.canvas,
  },
  addCalText: { fontSize: 12, fontWeight: "700", color: C.ink },
  emptyBox: {
    backgroundColor: C.surface,
    borderRadius: festitaRadii.poster,
    borderWidth: 1,
    borderColor: C.hairline,
    padding: 20,
    alignItems: "center",
    gap: 4,
  },
  emptyTitle: { fontSize: 15, fontWeight: "800", color: C.ink },
  emptySub: { fontSize: 13, color: C.graphite, textAlign: "center", lineHeight: 19 },
});
