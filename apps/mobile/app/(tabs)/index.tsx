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
import { MapPin, Users } from "lucide-react-native";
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

const C = festitaColors.light;

const TIME_CHIPS: { value: TimeFilter; label: string }[] = [
  { value: "all", label: "All upcoming" },
  { value: "tonight", label: "Tonight" },
  { value: "weekend", label: "This weekend" },
  { value: "week", label: "This week" },
];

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
      <View style={styles.header}>
        <FestitaWordmark />
        <Text style={styles.tagline}>Real plans, off the group chat.</Text>
      </View>

      <View style={styles.filters}>
        <Input
          placeholder="Search neighborhood, music, dinner..."
          value={search}
          onChangeText={setSearch}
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
            style={[styles.chip, !category && styles.chipInk]}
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
        renderItem={({ item }) => (
          <Pressable
            onPress={() => router.push({ pathname: "/event/[slug]", params: { slug: item.slug } })}
            style={styles.card}
          >
            <View style={styles.posterWrap}>
              <EventPosterArt coverUrl={item.coverUrl} coverPreset={item.coverPreset} height={156} />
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
                  {item.venueName} — {item.neighborhood}
                </Text>
              </View>
              <View style={styles.footerRow}>
                <View style={styles.metaRow}>
                  <Users size={14} color={C.verdigris} />
                  <Text style={styles.goingText}>{item.goingCount} going</Text>
                </View>
                {item.friendsGoing.length > 0 && (
                  <Badge
                    label={`${item.friendsGoing.length} ${item.friendsGoing.length === 1 ? "friend" : "friends"}`}
                    tone="marigold"
                  />
                )}
              </View>
            </View>
          </Pressable>
        )}
      />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: C.canvas },
  header: { paddingHorizontal: 16, paddingTop: 8, paddingBottom: 6 },
  tagline: { fontSize: 13, color: C.graphite, marginTop: 2 },
  filters: { paddingHorizontal: 16, gap: 8, paddingBottom: 8 },
  chipRow: { gap: 8, paddingVertical: 2 },
  chip: {
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: festitaRadii.control,
    borderWidth: 1,
    borderColor: C.hairline,
    backgroundColor: C.surface,
  },
  chipMarigold: { backgroundColor: C.marigold, borderColor: C.ink, borderWidth: 1.5 },
  chipInk: { backgroundColor: C.ink, borderColor: C.ink },
  chipFiesta: { backgroundColor: C.fiesta, borderColor: C.ink },
  chipText: { fontSize: 12, fontWeight: "700", color: C.ink },
  chipTextLight: { color: "#FFFFFF" },
  list: { padding: 16, gap: 14, paddingBottom: 40 },
  card: {
    backgroundColor: C.surface,
    borderRadius: festitaRadii.ticket,
    borderWidth: 1.5,
    borderColor: C.ink,
    overflow: "hidden",
  },
  posterWrap: { position: "relative" },
  posterBadge: { position: "absolute", top: 10, left: 10 },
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
  empty: { paddingVertical: 48, alignItems: "center" },
  emptyTitle: { fontSize: 17, fontWeight: "800", color: C.ink },
  emptySub: { fontSize: 13, color: C.graphite, marginTop: 4, textAlign: "center" },
});
