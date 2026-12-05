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

  if (!user) {
    return (
      <SafeAreaView style={styles.screen} edges={["top"]}>
        <View style={styles.centered}>
          <TicketCard style={{ gap: 12 }}>
            <Text style={styles.heading}>Your Festita calendar</Text>
            <Text style={styles.sub}>
              Sign in to see upcoming plans, host dashboards, and sync directly to Apple or Google Calendar.
            </Text>
            <Button label="Go to Profile" onPress={() => router.push("/profile")} />
          </TicketCard>
        </View>
      </SafeAreaView>
    );
  }

  const list = data?.[tab] ?? [];

  return (
    <SafeAreaView style={styles.screen} edges={["top"]}>
      <ScrollView contentContainerStyle={styles.content}>
        <Text style={styles.heading}>My calendar</Text>

        {data && (
          <TicketCard style={{ gap: 8 }}>
            <View style={styles.row}>
              <CalendarPlus size={18} color={C.fiesta} />
              <Text style={styles.cardTitle}>Live calendar subscription</Text>
            </View>
            <Text style={styles.sub}>
              Subscribe once so every plan you RSVP "I'm in" to updates automatically on your phone.
            </Text>
            <Button
              label="Subscribe in device calendar"
              variant="going"
              compact
              onPress={() => void Linking.openURL(data.webcalUrl)}
            />
          </TicketCard>
        )}

        <View style={styles.tabs}>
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
        </View>

        {list.length === 0 ? (
          <Text style={styles.empty}>No {tab} plans yet.</Text>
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
                {evt.venueName} — {evt.neighborhood}
              </Text>
              <View style={{ marginTop: 8 }}>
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
                      location: `${evt.venueName} — ${evt.neighborhood}`,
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
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: C.canvas },
  centered: { flex: 1, justifyContent: "center", padding: 20 },
  content: { padding: 16, gap: 14, paddingBottom: 40 },
  heading: { fontSize: 26, fontWeight: "800", color: C.ink },
  cardTitle: { fontSize: 16, fontWeight: "800", color: C.ink },
  sub: { fontSize: 13, color: C.graphite },
  row: { flexDirection: "row", alignItems: "center", gap: 8 },
  tabs: { flexDirection: "row", flexWrap: "wrap", gap: 6 },
  tabBtn: {
    paddingHorizontal: 10,
    paddingVertical: 7,
    borderRadius: festitaRadii.control,
    borderWidth: 1,
    borderColor: C.hairline,
    backgroundColor: C.surface,
  },
  tabBtnActive: { backgroundColor: C.ink, borderColor: C.ink },
  tabText: { fontSize: 12, fontWeight: "700", color: C.ink },
  tabTextActive: { color: "#FFFFFF" },
  eventRow: {
    backgroundColor: C.surface,
    borderRadius: festitaRadii.poster,
    borderWidth: 1,
    borderColor: C.hairline,
    padding: 14,
    gap: 3,
  },
  dateLine: { fontSize: 12, fontWeight: "700", color: C.fiesta },
  eventTitle: { fontSize: 16, fontWeight: "800", color: C.ink },
  empty: { textAlign: "center", paddingVertical: 28, color: C.graphite },
});
