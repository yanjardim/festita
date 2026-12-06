import * as React from "react";
import { Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { useRouter } from "expo-router";
import { useQuery } from "@tanstack/react-query";
import { LocateFixed, MapPin } from "lucide-react-native";
import {
  EVENT_CATEGORIES,
  EVENT_CATEGORY_LABELS,
  type EventCardDto,
  type EventCategory,
} from "@festita/shared";
import { festitaColors, festitaRadii } from "@festita/design-tokens";
import { mobileApi } from "@/lib/auth";
import { formatShortDate, formatTime24 } from "@/lib/config";
import { formatDistanceKm, requestUserCoords } from "@/lib/location";
import { FestitaNativeMap } from "@/components/ui/map";
import { TicketCard } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { AvatarStack } from "@/components/ui/UserAvatar";

const C = festitaColors.light;

export default function NearbyMapScreen() {
  const router = useRouter();
  const [category, setCategory] = React.useState<EventCategory | undefined>(undefined);
  const [userCoords, setUserCoords] = React.useState<{ latitude: number; longitude: number } | null>(
    null,
  );
  const [selected, setSelected] = React.useState<EventCardDto | null>(null);

  const { data } = useQuery({
    queryKey: ["mobile-map-events", category, userCoords],
    queryFn: () =>
      mobileApi.discoverEvents({
        category,
        lat: userCoords?.latitude,
        lng: userCoords?.longitude,
        limit: 50,
      }),
  });

  const events = data?.events ?? [];
  const activeEvent = selected ?? events[0] ?? null;
  const center: [number, number] = userCoords
    ? [userCoords.longitude, userCoords.latitude]
    : activeEvent
      ? [activeEvent.longitude, activeEvent.latitude]
      : [-46.671, -23.562];

  const handleLocate = async () => {
    const coords = await requestUserCoords();
    if (coords) setUserCoords(coords);
  };

  return (
    <SafeAreaView style={styles.screen} edges={["top"]}>
      <View style={styles.stageHeader}>
        <View style={styles.headerRow}>
          <View>
            <Text style={styles.stageTitle}>Map</Text>
            <Text style={styles.stageSub}>
              {events.length} {events.length === 1 ? "event" : "events"} nearby
            </Text>
          </View>
          <Pressable
            onPress={() => void handleLocate()}
            style={styles.locateBtn}
            accessibilityLabel="Center near me"
          >
            <LocateFixed size={18} color={C.stageInk} />
          </Pressable>
        </View>

        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.pills}>
          <Pressable
            onPress={() => setCategory(undefined)}
            style={[styles.pill, !category && styles.pillActive]}
          >
            <Text style={[styles.pillText, !category && styles.pillTextActive]}>All nearby</Text>
          </Pressable>
          {EVENT_CATEGORIES.map((cat) => {
            const active = category === cat;
            return (
              <Pressable
                key={cat}
                onPress={() => setCategory(active ? undefined : cat)}
                style={[styles.pill, active && styles.pillActive]}
              >
                <Text style={[styles.pillText, active && styles.pillTextActive]}>
                  {EVENT_CATEGORY_LABELS[cat]}
                </Text>
              </Pressable>
            );
          })}
        </ScrollView>
      </View>

      <View style={styles.body}>
        <FestitaNativeMap
          events={events}
          selectedId={activeEvent?.id ?? null}
          center={center}
          onSelect={setSelected}
        />

        {activeEvent && (
          <View style={styles.bottomSheet}>
            <TicketCard style={styles.previewCard}>
              <View style={styles.dateRow}>
                <Text style={styles.dateLine}>
                  {formatShortDate(activeEvent.startsAt)} at {formatTime24(activeEvent.startsAt)}
                </Text>
                {formatDistanceKm(activeEvent.distanceKm) && (
                  <Text style={styles.distanceText}>{formatDistanceKm(activeEvent.distanceKm)}</Text>
                )}
              </View>
              <Text style={styles.title} numberOfLines={1}>
                {activeEvent.title}
              </Text>
              <View style={styles.metaRow}>
                <MapPin size={14} color={C.graphite} />
                <Text style={styles.metaText} numberOfLines={1}>
                  {activeEvent.venueName}, {activeEvent.neighborhood}
                </Text>
              </View>
              <View style={styles.actions}>
                <View style={styles.metaRow}>
                  <AvatarStack
                    users={activeEvent.goingPreview}
                    totalCount={activeEvent.goingCount}
                    max={3}
                    size={24}
                    borderColor={C.surface}
                  />
                  <Text style={styles.goingText}>{activeEvent.goingCount} going</Text>
                </View>
                <Button
                  label="Open pass"
                  compact
                  onPress={() =>
                    router.push({ pathname: "/event/[slug]", params: { slug: activeEvent.slug } })
                  }
                />
              </View>
            </TicketCard>
          </View>
        )}
      </View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: C.stage },
  stageHeader: {
    backgroundColor: C.stage,
    paddingHorizontal: 16,
    paddingTop: 8,
    paddingBottom: 14,
    gap: 12,
  },
  headerRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  stageTitle: { fontSize: 24, fontWeight: "800", color: C.stageInk, letterSpacing: -0.6 },
  stageSub: { fontSize: 12, fontWeight: "600", color: C.stageMuted, marginTop: 2 },
  pills: { gap: 8, paddingRight: 8 },
  pill: {
    paddingHorizontal: 13,
    paddingVertical: 7,
    borderRadius: festitaRadii.pill,
    backgroundColor: "rgba(248, 246, 241, 0.1)",
    borderWidth: 1,
    borderColor: "rgba(248, 246, 241, 0.16)",
  },
  pillActive: { backgroundColor: C.fiesta, borderColor: C.fiesta },
  pillText: { fontSize: 12, fontWeight: "700", color: C.stageInk },
  pillTextActive: { color: "#FFFFFF" },
  locateBtn: {
    width: 38,
    height: 38,
    borderRadius: festitaRadii.pill,
    borderWidth: 1,
    borderColor: "rgba(248, 246, 241, 0.2)",
    backgroundColor: "rgba(248, 246, 241, 0.1)",
    alignItems: "center",
    justifyContent: "center",
  },
  body: {
    flex: 1,
    backgroundColor: C.canvas,
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    overflow: "hidden",
  },
  bottomSheet: {
    position: "absolute",
    left: 14,
    right: 14,
    bottom: 14,
  },
  previewCard: { gap: 6 },
  dateRow: { flexDirection: "row", alignItems: "center", justifyContent: "space-between" },
  dateLine: { fontSize: 12, fontWeight: "700", color: C.fiesta },
  distanceText: { fontSize: 12, fontWeight: "600", color: C.graphite },
  title: { fontSize: 17, fontWeight: "800", color: C.ink },
  metaRow: { flexDirection: "row", alignItems: "center", gap: 5 },
  metaText: { fontSize: 12, color: C.graphite, flex: 1 },
  actions: {
    marginTop: 6,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  goingText: { fontSize: 13, fontWeight: "700", color: C.ink },
});
