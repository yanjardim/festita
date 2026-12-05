import * as React from "react";
import { Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { useRouter } from "expo-router";
import { useQuery } from "@tanstack/react-query";
import { LocateFixed, MapPin, Users } from "lucide-react-native";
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
      <View style={styles.topOverlay}>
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

        <Pressable onPress={() => void handleLocate()} style={styles.locateBtn} accessibilityLabel="Center near me">
          <LocateFixed size={18} color={C.ink} />
        </Pressable>
      </View>

      <FestitaNativeMap
        events={events}
        selectedId={activeEvent?.id ?? null}
        center={center}
        onSelect={setSelected}
      />

      {activeEvent && (
        <View style={styles.bottomSheet}>
          <TicketCard style={styles.previewCard}>
            <Text style={styles.dateLine}>
              {formatShortDate(activeEvent.startsAt)} at {formatTime24(activeEvent.startsAt)}
              {formatDistanceKm(activeEvent.distanceKm)
                ? `  •  ${formatDistanceKm(activeEvent.distanceKm)}`
                : ""}
            </Text>
            <Text style={styles.title} numberOfLines={1}>
              {activeEvent.title}
            </Text>
            <View style={styles.metaRow}>
              <MapPin size={14} color={C.graphite} />
              <Text style={styles.metaText} numberOfLines={1}>
                {activeEvent.venueName} — {activeEvent.neighborhood}
              </Text>
            </View>
            <View style={styles.actions}>
              <View style={styles.metaRow}>
                <Users size={14} color={C.verdigris} />
                <Text style={styles.goingText}>{activeEvent.goingCount} going</Text>
              </View>
              <Button
                label="Open plan"
                compact
                onPress={() =>
                  router.push({ pathname: "/event/[slug]", params: { slug: activeEvent.slug } })
                }
              />
            </View>
          </TicketCard>
        </View>
      )}
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: C.canvas },
  topOverlay: {
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: 12,
    paddingVertical: 8,
    gap: 8,
    backgroundColor: C.canvas,
    borderBottomWidth: 1,
    borderBottomColor: C.hairline,
  },
  pills: { gap: 6, paddingRight: 8 },
  pill: {
    paddingHorizontal: 11,
    paddingVertical: 6,
    borderRadius: festitaRadii.control,
    borderWidth: 1,
    borderColor: C.hairline,
    backgroundColor: C.surface,
  },
  pillActive: { backgroundColor: C.fiesta, borderColor: C.ink, borderWidth: 1.5 },
  pillText: { fontSize: 12, fontWeight: "700", color: C.ink },
  pillTextActive: { color: "#FFFFFF" },
  locateBtn: {
    width: 36,
    height: 36,
    borderRadius: festitaRadii.control,
    borderWidth: 1.5,
    borderColor: C.ink,
    backgroundColor: C.surface,
    alignItems: "center",
    justifyContent: "center",
  },
  bottomSheet: {
    position: "absolute",
    left: 12,
    right: 12,
    bottom: 12,
  },
  previewCard: { gap: 6 },
  dateLine: { fontSize: 12, fontWeight: "700", color: C.fiesta },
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
