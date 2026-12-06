import * as React from "react";
import {
  FlatList,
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
import { MapPin } from "lucide-react-native";
import {
  EVENT_CATEGORIES,
  EVENT_CATEGORY_LABELS,
  type EventCategory,
  type TimeFilter,
} from "@festita/shared";
import { festitaColors, festitaRadii } from "@festita/design-tokens";
import { mobileApi } from "@/lib/auth";
import { formatShortDate, formatTime24 } from "@/lib/config";
import { Badge, Input } from "@/components/ui/card";
import { EventPosterArt, FestitaWordmark } from "@/components/ui/FestitaMark";
import { AvatarStack } from "@/components/ui/UserAvatar";

const C = festitaColors.light;

const TIME_CHIPS: { value: TimeFilter; label: string }[] = [
  { value: "all", label: "All upcoming" },
  { value: "tonight", label: "Tonight" },
  { value: "weekend", label: "This weekend" },
  { value: "week", label: "This week" },
];

function getDateParts(iso: string) {
  const d = new Date(iso);
  return {
    weekday: d.toLocaleDateString("en-US", { weekday: "short" }),
    day: String(d.getDate()),
  };
}

export default function ExploreScreen() {
  const router = useRouter();
  const [search, setSearch] = React.useState("");
  const [time, setTime] = React.useState<TimeFilter>("all");
  const [category, setCategory] = React.useState<EventCategory | undefined>(undefined);

  const { data, isRefetching, refetch } = useQuery({
    queryKey: ["mobile-events", search.trim(), time, category],
    queryFn: () =>
      mobileApi.discoverEvents({
        q: search.trim() || undefined,
        time,
        category,
        limit: 40,
      }),
  });

  const events = data?.events ?? [];

  return (
    <SafeAreaView style={styles.screen} edges={["top"]}>
      {/* Signature Selo & Velvet Nocturnal Pine-Teal Header Stage */}
      <View style={styles.stageHeader}>
        <View style={styles.stageTopRow}>
          <FestitaWordmark onDark />
          <Pressable
            onPress={() => router.push("/map")}
            style={styles.mapQuickBtn}
            accessibilityLabel="Open nearby map"
          >
            <MapPin size={14} color={C.marigold} />
            <Text style={styles.mapQuickText}>Map</Text>
          </Pressable>
        </View>
        <Text style={styles.stageHeadline}>Real plans, off the group chat.</Text>
      </View>

      <View style={styles.body}>
        <View style={styles.filters}>
          <Input
            placeholder="Search neighborhood, music, dinner..."
            value={search}
            onChangeText={setSearch}
            style={{ borderRadius: festitaRadii.pill, paddingHorizontal: 16 }}
          />

          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.chipRow}>
            {TIME_CHIPS.map((chip) => {
              const active = time === chip.value;
              return (
                <Pressable
                  key={chip.value}
                  onPress={() => setTime(chip.value)}
                  style={[styles.chip, active && styles.chipMarigold]}
                >
                  <Text style={styles.chipText}>{chip.label}</Text>
                </Pressable>
              );
            })}
          </ScrollView>

          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.chipRow}>
            <Pressable
              onPress={() => setCategory(undefined)}
              style={[styles.chip, !category && styles.chipStage]}
            >
              <Text style={[styles.chipText, !category && styles.chipTextLight]}>Everything</Text>
            </Pressable>
            {EVENT_CATEGORIES.map((cat) => {
              const active = category === cat;
              return (
                <Pressable
                  key={cat}
                  onPress={() => setCategory(active ? undefined : cat)}
                  style={[styles.chip, active && styles.chipFiesta]}
                >
                  <Text style={[styles.chipText, active && styles.chipTextLight]}>
                    {EVENT_CATEGORY_LABELS[cat]}
                  </Text>
                </Pressable>
              );
            })}
          </ScrollView>
        </View>

        <FlatList
          data={events}
          keyExtractor={(item) => item.id}
          contentContainerStyle={styles.list}
          refreshControl={
            <RefreshControl refreshing={isRefetching} onRefresh={() => void refetch()} tintColor={C.fiesta} />
          }
          ListEmptyComponent={
            <View style={styles.empty}>
              <Text style={styles.emptyTitle}>Quiet around here right now.</Text>
              <Text style={styles.emptySub}>Try another filter or create the first plan in your area.</Text>
            </View>
          }
          renderItem={({ item }) => {
            const dp = getDateParts(item.startsAt);
            return (
              <Pressable
                onPress={() => router.push({ pathname: "/event/[slug]", params: { slug: item.slug } })}
                style={styles.card}
              >
                <View style={styles.posterWrap}>
                  <EventPosterArt coverUrl={item.coverUrl} coverPreset={item.coverPreset} height={164} />
                  <View style={styles.dateSeal}>
                    <Text style={styles.dateSealDay}>{dp.weekday}</Text>
                    <Text style={styles.dateSealNum}>{dp.day}</Text>
                  </View>
                  <View style={styles.posterBadge}>
                    <Badge label={EVENT_CATEGORY_LABELS[item.category]} tone="marigold" />
                  </View>
                </View>
                <View style={styles.cardBody}>
                  <Text style={styles.dateText}>
                    {formatShortDate(item.startsAt)} at {formatTime24(item.startsAt)}
                  </Text>
                  <Text style={styles.title} numberOfLines={2}>
                    {item.title}
                  </Text>
                  <View style={styles.metaRow}>
                    <MapPin size={14} color={C.graphite} />
                    <Text style={styles.metaText} numberOfLines={1}>
                      {item.venueName} ({item.neighborhood})
                    </Text>
                  </View>
                  <View style={styles.footerRow}>
                    <View style={styles.metaRow}>
                      <AvatarStack
                        users={item.goingPreview}
                        totalCount={item.goingCount}
                        max={3}
                        size={24}
                        borderColor={C.surface}
                      />
                      <Text style={styles.goingText}>{item.goingCount} going</Text>
                    </View>
                    {item.friendsGoing.length > 0 ? (
                      <Badge
                        label={`${item.friendsGoing.length} ${item.friendsGoing.length === 1 ? "friend" : "friends"}`}
                        tone="marigold"
                      />
                    ) : (
                      <View style={styles.rsvpPill}>
                        <Text style={styles.rsvpPillText}>
                          {item.myRsvpStatus === "going" ? "Going" : "Join"}
                        </Text>
                      </View>
                    )}
                  </View>
                </View>
              </Pressable>
            );
          }}
        />
      </View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: C.stage },
  stageHeader: {
    backgroundColor: C.stage,
    paddingHorizontal: 18,
    paddingTop: 10,
    paddingBottom: 18,
  },
  stageTopRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  mapQuickBtn: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: festitaRadii.pill,
    backgroundColor: "rgba(248, 246, 241, 0.12)",
    borderWidth: 1,
    borderColor: "rgba(248, 246, 241, 0.2)",
  },
  mapQuickText: {
    fontSize: 12,
    fontWeight: "700",
    color: C.stageInk,
  },
  stageHeadline: {
    fontSize: 14,
    fontWeight: "600",
    color: C.stageMuted,
    marginTop: 6,
  },
  body: {
    flex: 1,
    backgroundColor: C.canvas,
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    overflow: "hidden",
  },
  filters: { paddingHorizontal: 16, paddingTop: 16, gap: 8, paddingBottom: 8 },
  chipRow: { gap: 8, paddingVertical: 2 },
  chip: {
    paddingHorizontal: 14,
    paddingVertical: 7,
    borderRadius: festitaRadii.pill,
    borderWidth: 1,
    borderColor: C.hairline,
    backgroundColor: C.surface,
  },
  chipMarigold: { backgroundColor: C.marigold, borderColor: C.marigold },
  chipStage: { backgroundColor: C.stage, borderColor: C.stage },
  chipFiesta: { backgroundColor: C.fiesta, borderColor: C.fiesta },
  chipText: { fontSize: 12, fontWeight: "700", color: C.ink },
  chipTextLight: { color: "#FFFFFF" },
  list: { padding: 16, gap: 14, paddingBottom: 40 },
  card: {
    backgroundColor: C.surface,
    borderRadius: festitaRadii.ticket,
    borderWidth: 1,
    borderColor: C.hairline,
    overflow: "hidden",
    shadowColor: "#0B1F1E",
    shadowOpacity: 0.07,
    shadowRadius: 12,
    shadowOffset: { width: 0, height: 4 },
    elevation: 2,
  },
  posterWrap: { position: "relative" },
  dateSeal: {
    position: "absolute",
    top: 12,
    left: 12,
    width: 42,
    height: 42,
    borderRadius: 21,
    backgroundColor: "rgba(255, 253, 249, 0.96)",
    alignItems: "center",
    justifyContent: "center",
    shadowColor: "#0B1F1E",
    shadowOpacity: 0.16,
    shadowRadius: 6,
    shadowOffset: { width: 0, height: 2 },
  },
  dateSealDay: { fontSize: 9, fontWeight: "700", color: C.graphite, lineHeight: 11 },
  dateSealNum: { fontSize: 14, fontWeight: "800", color: C.ink, lineHeight: 16 },
  posterBadge: { position: "absolute", top: 12, right: 12 },
  cardBody: { padding: 14, gap: 5 },
  dateText: { fontSize: 12, fontWeight: "700", color: C.fiesta },
  title: { fontSize: 18, fontWeight: "800", color: C.ink },
  metaRow: { flexDirection: "row", alignItems: "center", gap: 6 },
  metaText: { fontSize: 13, color: C.graphite, flex: 1 },
  footerRow: {
    marginTop: 6,
    paddingTop: 10,
    borderTopWidth: 1,
    borderTopColor: C.hairline,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  goingText: { fontSize: 13, fontWeight: "700", color: C.ink },
  rsvpPill: {
    backgroundColor: C.surfaceMuted,
    paddingHorizontal: 12,
    paddingVertical: 5,
    borderRadius: festitaRadii.pill,
  },
  rsvpPillText: { fontSize: 12, fontWeight: "700", color: C.ink },
  empty: { paddingVertical: 48, alignItems: "center" },
  emptyTitle: { fontSize: 17, fontWeight: "800", color: C.ink },
  emptySub: { fontSize: 13, color: C.graphite, marginTop: 4, textAlign: "center" },
});
