import * as React from "react";
import { Alert, Linking, Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { useRouter } from "expo-router";
import { useQuery } from "@tanstack/react-query";
import { CalendarPlus } from "lucide-react-native";
import { festitaColors, festitaRadii } from "@festita/design-tokens";
import { mobileApi, useMobileAuth } from "@/lib/auth";
import { formatShortDate, formatTime24 } from "@/lib/config";
import { saveEventToDeviceCalendar } from "@/lib/calendar";
import { Button } from "@/components/ui/button";
import { TicketCard } from "@/components/ui/card";

const C = festitaColors.light;

export default function MyEventsScreen() {
  const { user } = useMobileAuth();
  const router = useRouter();
  const [tab, setTab] = React.useState<"upcoming" | "hosting" | "invited" | "past">("upcoming");

  const { data } = useQuery({
    queryKey: ["mobile-schedule", user?.id],
    queryFn: () => mobileApi.getMySchedule(),
    enabled: Boolean(user),
  });

  const list = data?.[tab] ?? [];

  return (
    <SafeAreaView style={styles.screen} edges={["top"]}>
      <View style={styles.stageHeader}>
        <Text style={styles.stageTitle}>Calendar</Text>
        <Text style={styles.stageSub}>Every event you mark Going stays synced automatically.</Text>
      </View>

      <View style={styles.body}>
        {!user ? (
          <View style={styles.centered}>
            <TicketCard style={{ gap: 12 }}>
              <Text style={styles.heading}>Your Festita calendar</Text>
              <Text style={styles.sub}>
                Sign in to see upcoming events, host dashboards, and sync directly to Apple or Google Calendar.
              </Text>
              <Button label="Go to Profile" onPress={() => router.push("/profile")} />
            </TicketCard>
          </View>
        ) : (
          <ScrollView contentContainerStyle={styles.content}>
            {data && (
              <TicketCard style={{ gap: 8 }}>
                <View style={styles.row}>
                  <CalendarPlus size={18} color={C.fiesta} />
                  <Text style={styles.cardTitle}>Live calendar subscription</Text>
                </View>
                <Text style={styles.sub}>
                  Subscribe once so every event you RSVP Going to updates automatically on your phone.
                </Text>
                <Button
                  label="Subscribe in device calendar"
                  variant="going"
                  compact
                  onPress={() => void Linking.openURL(data.webcalUrl)}
                />
              </TicketCard>
            )}

            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.tabs}>
              {(["upcoming", "hosting", "invited", "past"] as const).map((k) => (
                <Pressable
                  key={k}
                  onPress={() => setTab(k)}
                  style={[styles.tabBtn, tab === k && styles.tabBtnActive]}
                >
                  <Text style={[styles.tabText, tab === k && styles.tabTextActive]}>
                    {k[0]!.toUpperCase() + k.slice(1)} ({data?.[k].length ?? 0})
                  </Text>
                </Pressable>
              ))}
            </ScrollView>

            {list.length === 0 ? (
              <View style={styles.emptyBox}>
                <Text style={styles.emptyTitle}>No {tab} events yet</Text>
                <Button
                  label="Discover nearby events"
                  variant="outline"
                  compact
                  onPress={() => router.push("/")}
                />
              </View>
            ) : (
              list.map((evt) => (
                <Pressable
                  key={evt.id}
                  onPress={() => router.push({ pathname: "/event/[slug]", params: { slug: evt.slug } })}
                  style={styles.eventRow}
                >
                  <Text style={styles.dateLine}>
                    {formatShortDate(evt.startsAt)} at {formatTime24(evt.startsAt)}
                  </Text>
                  <Text style={styles.eventTitle}>{evt.title}</Text>
                  <Text style={styles.sub}>
                    {evt.venueName}, {evt.neighborhood}
                  </Text>
                  <View style={{ marginTop: 10 }}>
                    <Button
                      label="Add to phone calendar"
                      variant="outline"
                      compact
                      onPress={async () => {
                        const res = await saveEventToDeviceCalendar({
                          id: evt.id,
                          slug: evt.slug,
                          title: evt.title,
                          startsAt: evt.startsAt,
                          endsAt: evt.endsAt,
                          location: `${evt.venueName}, ${evt.neighborhood}`,
                        });
                        if (res.savedNatively) {
                          Alert.alert("Saved to calendar", `${evt.title} was added to your device calendar.`);
                        }
                      }}
                    />
                  </View>
                </Pressable>
              ))
            )}
          </ScrollView>
        )}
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
  stageTitle: { fontSize: 24, fontWeight: "800", color: C.stageInk, letterSpacing: -0.6 },
  stageSub: { fontSize: 13, fontWeight: "600", color: C.stageMuted, marginTop: 3 },
  body: {
    flex: 1,
    backgroundColor: C.canvas,
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    overflow: "hidden",
  },
  centered: { flex: 1, justifyContent: "center", padding: 20 },
  content: { padding: 16, gap: 14, paddingBottom: 40 },
  heading: { fontSize: 22, fontWeight: "800", color: C.ink },
  cardTitle: { fontSize: 16, fontWeight: "800", color: C.ink },
  sub: { fontSize: 13, color: C.graphite },
  row: { flexDirection: "row", alignItems: "center", gap: 8 },
  tabs: { gap: 8, paddingVertical: 2 },
  tabBtn: {
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: festitaRadii.pill,
    borderWidth: 1,
    borderColor: C.hairline,
    backgroundColor: C.surface,
  },
  tabBtnActive: { backgroundColor: C.stage, borderColor: C.stage },
  tabText: { fontSize: 12, fontWeight: "700", color: C.ink },
  tabTextActive: { color: "#FFFFFF" },
  eventRow: {
    backgroundColor: C.surface,
    borderRadius: festitaRadii.poster,
    borderWidth: 1,
    borderColor: C.hairline,
    padding: 14,
    gap: 3,
    shadowColor: "#0B1F1E",
    shadowOpacity: 0.05,
    shadowRadius: 8,
    shadowOffset: { width: 0, height: 3 },
    elevation: 1,
  },
  dateLine: { fontSize: 12, fontWeight: "700", color: C.fiesta },
  eventTitle: { fontSize: 16, fontWeight: "800", color: C.ink },
  emptyBox: {
    backgroundColor: C.surface,
    borderRadius: festitaRadii.poster,
    borderWidth: 1,
    borderColor: C.hairline,
    padding: 24,
    alignItems: "center",
    gap: 12,
  },
  emptyTitle: { fontSize: 15, fontWeight: "700", color: C.ink },
});
