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
import { CalendarPlus, ChevronLeft, ChevronRight, MapPin, SlidersHorizontal } from "lucide-react-native";
import { resolveEventDistanceKm, type EventCardDto } from "@festita/shared";
import { festitaColors, festitaRadii } from "@festita/design-tokens";
import {
  formatDayHeading,
  formatEventDistance,
  formatMonthYear,
  formatShortDate,
  formatTime24,
  getWeekdayHeaders,
  normalizeLocale,
  useTranslation,
} from "@festita/i18n";
import { mobileApi, useMobileAuth } from "@/lib/auth";
import { saveEventToDeviceCalendar } from "@/lib/calendar";
import { useMobileLocation } from "@/lib/user-location";
import { DistancePill } from "@/components/ui/DistancePill";
import { AvatarStack } from "@/components/ui/UserAvatar";

const C = festitaColors.light;

type CalendarKind = "hosting" | "going" | "promoted" | "nearby";
type CalendarFilter = "all" | CalendarKind;

interface CalendarEntry {
  event: EventCardDto;
  kind: CalendarKind;
}

const KIND_STYLE: Record<CalendarKind, { color: string; tint: string; ink: string }> = {
  hosting: {
    color: C.fiesta,
    tint: C.fiestaTint,
    ink: C.fiestaDeep,
  },
  going: {
    color: C.verdigris,
    tint: C.verdigrisTint,
    ink: C.verdigrisDeep,
  },
  promoted: {
    color: C.marigold,
    tint: C.marigoldTint,
    ink: C.marigoldInk,
  },
  nearby: {
    color: "#0EA5E9",
    tint: "#E0F2FE",
    ink: "#0369A1",
  },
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

export default function CalendarScreen() {
  const { t, i18n } = useTranslation();
  const locale = normalizeLocale(i18n.language);
  const { user } = useMobileAuth();
  const {
    coords: userCoords,
    unit: distanceUnit,
    isApproximate: distanceIsApproximate,
  } = useMobileLocation();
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
    queryFn: () =>
      mobileApi.discoverEvents({
        time: "all",
        sort: "recommended",
        surface: "calendar",
        limit: 60,
      }),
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
      hosting: entries.filter((e) => e.kind === "hosting").length,
      going: entries.filter((e) => e.kind === "going").length,
      promoted: entries.filter((e) => e.kind === "promoted").length,
      nearby: entries.filter((e) => e.kind === "nearby").length,
    }),
    [entries],
  );

  const kindLabel = (kind: CalendarKind) =>
    kind === "hosting"
      ? t("calendar.kindHosting")
      : kind === "going"
        ? t("calendar.kindGoing")
        : kind === "promoted"
          ? t("calendar.kindPromoted")
          : t("calendar.kindNearby");

  const weekdays = React.useMemo(() => getWeekdayHeaders(locale), [locale]);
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
          <View style={{ flex: 1 }}>
            <Text style={styles.stageTitle}>{t("calendar.title")}</Text>
            <Text style={styles.stageSub}>
              {t("calendar.summary", {
                going: counts.going,
                promoted: counts.promoted,
                nearby: counts.nearby,
              })}
            </Text>
          </View>
          {scheduleQuery.data?.webcalUrl && (
            <Pressable
              onPress={() => void Linking.openURL(scheduleQuery.data!.webcalUrl)}
              style={styles.syncPill}
              accessibilityLabel={t("calendar.syncToDevice")}
            >
              <CalendarPlus size={14} color={C.marigold} />
              <Text style={styles.syncPillText}>{t("calendar.sync")}</Text>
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
                accessibilityLabel={t("calendar.prevMonth")}
              >
                <ChevronLeft size={18} color={C.ink} />
              </Pressable>

              <Pressable onPress={jumpToToday} style={styles.monthCenter}>
                <Text style={styles.monthTitle}>
                  {formatMonthYear(viewYear, viewMonth, locale)}
                </Text>
              </Pressable>

              <Pressable
                onPress={() => shiftMonth(1)}
                style={styles.navBtn}
                accessibilityLabel={t("calendar.nextMonth")}
              >
                <ChevronRight size={18} color={C.ink} />
              </Pressable>
            </View>

            <View style={styles.weekRow}>
              {weekdays.map((w, idx) => (
                <Text key={`${w}-${idx}`} style={styles.weekLabel}>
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
                  ? (["hosting", "going", "promoted", "nearby"] as const).filter((k) =>
                      kinds.has(k),
                    )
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
                            { backgroundColor: KIND_STYLE[kind].color },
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
              {selectedDay ? formatDayHeading(selectedDay, locale) : t("calendar.upcomingSchedule")}
            </Text>
            {selectedDay && (
              <Pressable onPress={() => setSelectedDay(null)} style={styles.clearDayBtn}>
                <Text style={styles.clearDayText}>{t("common.showAll")}</Text>
              </Pressable>
            )}
          </View>

          {visibleEntries.length === 0 ? (
            <View style={styles.emptyBox}>
              <Text style={styles.emptyTitle}>
                {selectedDay
                  ? t("calendar.nothingOnDayTitle")
                  : t("calendar.nothingInFilterTitle")}
              </Text>
              <Text style={styles.emptySub}>
                {selectedDay
                  ? t("calendar.nothingOnDaySub")
                  : t("calendar.nothingInFilterSub")}
              </Text>
            </View>
          ) : (
            <View style={styles.agendaList}>
              {visibleEntries.map(({ event, kind }) => {
                const meta = KIND_STYLE[kind];
                const distanceLabel = formatEventDistance(
                  resolveEventDistanceKm(event, userCoords),
                  { unit: distanceUnit, locale, style: "away", approximate: distanceIsApproximate },
                );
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
                          {t("common.atTime", {
                            date: formatShortDate(event.startsAt, locale),
                            time: formatTime24(event.startsAt, locale),
                          })}
                        </Text>
                        <View style={[styles.kindBadge, { backgroundColor: meta.tint }]}>
                          <View style={[styles.kindDot, { backgroundColor: meta.color }]} />
                          <Text style={[styles.kindLabel, { color: meta.ink }]}>
                            {kindLabel(kind)}
                          </Text>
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
                        <View style={{ flexDirection: "row", alignItems: "center", gap: 5, flex: 1, minWidth: 0 }}>
                          <MapPin size={13} color={C.graphite} />
                          <Text style={styles.venueText} numberOfLines={1}>
                            {event.venueName}, {event.neighborhood}
                          </Text>
                        </View>
                        {distanceLabel ? <DistancePill label={distanceLabel} /> : null}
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
                          <Text style={styles.goingCountText}>
                            {t("common.goingCount", { count: event.goingCount })}
                          </Text>
                        </View>

                        <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
                          {kind === "hosting" && (
                            <Pressable
                              onPress={(e) => {
                                e.stopPropagation();
                                router.push({
                                  pathname: "/manage/[slug]",
                                  params: { slug: event.slug },
                                });
                              }}
                              style={styles.manageMiniPill}
                              accessibilityLabel={t("manage.manageEvent")}
                            >
                              <SlidersHorizontal size={12} color="#FFFFFF" />
                              <Text style={styles.manageMiniText}>{t("manage.button")}</Text>
                            </Pressable>
                          )}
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
                                Alert.alert(
                                  t("calendar.savedToPhoneTitle"),
                                  t("calendar.savedToPhoneMsg", { title: event.title }),
                                );
                              }
                            }}
                            style={styles.addCalBtn}
                            accessibilityLabel={t("eventDetail.saveToCalendar")}
                          >
                            <CalendarPlus size={14} color={C.ink} />
                            <Text style={styles.addCalText}>{t("calendar.addToPhone")}</Text>
                          </Pressable>
                        </View>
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
  manageMiniPill: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: festitaRadii.pill,
    backgroundColor: C.stage,
  },
  manageMiniText: { fontSize: 11, fontWeight: "700", color: "#FFFFFF" },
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
