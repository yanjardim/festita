import * as React from "react";
import { Alert, Pressable, ScrollView, StyleSheet, Switch, Text, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { useRouter } from "expo-router";
import {
  EVENT_CATEGORIES,
  EVENT_CATEGORY_LABELS,
  type EventCategory,
  type EventVisibility,
} from "@festita/shared";
import { festitaColors, festitaCoverPresets, festitaRadii } from "@festita/design-tokens";
import { mobileApi, useMobileAuth } from "@/lib/auth";
import { Button } from "@/components/ui/button";
import { Input, TicketCard } from "@/components/ui/card";
import { EventPosterArt } from "@/components/ui/FestitaMark";

const C = festitaColors.light;

const START_PRESETS = [
  { label: "Tonight", hours: 4 },
  { label: "Tomorrow", hours: 24 },
  { label: "This weekend", hours: 48 },
  { label: "Next week", hours: 168 },
] as const;

export default function CreateEventScreen() {
  const { user } = useMobileAuth();
  const router = useRouter();

  const [title, setTitle] = React.useState("");
  const [description, setDescription] = React.useState("");
  const [category, setCategory] = React.useState<EventCategory>("house_party");
  const [coverPreset, setCoverPreset] = React.useState(festitaCoverPresets[0]!.id);
  const [venueName, setVenueName] = React.useState("");
  const [neighborhood, setNeighborhood] = React.useState("Pinheiros");
  const [address, setAddress] = React.useState("");
  const [revealAddressOnRsvp, setRevealAddressOnRsvp] = React.useState(false);
  const [visibility, setVisibility] = React.useState<EventVisibility>("public");
  const [capacity, setCapacity] = React.useState("");
  const [hoursAhead, setHoursAhead] = React.useState(24);
  const [submitting, setSubmitting] = React.useState(false);

  const handleCreate = async () => {
    if (!title.trim() || !venueName.trim() || !neighborhood.trim()) {
      Alert.alert("Missing details", "Add a title, venue, and neighborhood to publish.");
      return;
    }
    setSubmitting(true);
    try {
      const startsAt = new Date(Date.now() + hoursAhead * 3600 * 1000).toISOString();
      const res = await mobileApi.createEvent({
        title: title.trim(),
        description: description.trim(),
        category,
        coverPreset,
        startsAt,
        timezone: Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC",
        venueName: venueName.trim(),
        neighborhood: neighborhood.trim(),
        address: address.trim(),
        revealAddressOnRsvp,
        latitude: -23.5665,
        longitude: -46.6918,
        visibility,
        capacity: capacity ? Number(capacity) : null,
        cohostIds: [],
        initialBringItems: [],
        inviteUserIds: [],
        inviteCircleIds: [],
      });
      setTitle("");
      setDescription("");
      setVenueName("");
      setAddress("");
      router.push({ pathname: "/event/[slug]", params: { slug: res.event.slug } });
    } catch (err) {
      Alert.alert("Couldn't publish event", err instanceof Error ? err.message : "Try again.");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <SafeAreaView style={styles.screen} edges={["top"]}>
      <View style={styles.stageHeader}>
        <Text style={styles.stageTitle}>Create event</Text>
        <Text style={styles.stageSub}>One clean page, one live pin, one link to share.</Text>
      </View>

      <View style={styles.body}>
        {!user ? (
          <View style={styles.authGate}>
            <TicketCard style={{ gap: 12 }}>
              <Text style={styles.heading}>Sign in to create an event</Text>
              <Text style={styles.sub}>
                Open the Profile tab to sign in (or use the one-tap demo account) and publish your first event.
              </Text>
              <Button label="Go to Profile" onPress={() => router.push("/profile")} />
            </TicketCard>
          </View>
        ) : (
          <ScrollView contentContainerStyle={styles.content}>
            <View style={styles.posterPreview}>
              <EventPosterArt coverPreset={coverPreset} height={140} />
            </View>

            <View style={styles.field}>
              <Text style={styles.label}>Poster style</Text>
              <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.rowGap}>
                {festitaCoverPresets.map((p) => (
                  <Pressable
                    key={p.id}
                    onPress={() => setCoverPreset(p.id)}
                    style={[
                      styles.presetChip,
                      { backgroundColor: p.bg },
                      coverPreset === p.id && styles.presetActive,
                    ]}
                  >
                    <Text style={[styles.presetText, { color: p.ink }]}>{p.label}</Text>
                  </Pressable>
                ))}
              </ScrollView>
            </View>

            <View style={styles.field}>
              <Text style={styles.label}>Event title</Text>
              <Input placeholder="Rooftop vinyl & tacos" value={title} onChangeText={setTitle} />
            </View>

            <View style={styles.field}>
              <Text style={styles.label}>When</Text>
              <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.rowGap}>
                {START_PRESETS.map((preset) => {
                  const active = hoursAhead === preset.hours;
                  return (
                    <Pressable
                      key={preset.label}
                      onPress={() => setHoursAhead(preset.hours)}
                      style={[styles.catChip, active && styles.catChipGold]}
                    >
                      <Text style={styles.catText}>{preset.label}</Text>
                    </Pressable>
                  );
                })}
              </ScrollView>
            </View>

            <View style={styles.field}>
              <Text style={styles.label}>Category</Text>
              <View style={styles.wrapRow}>
                {EVENT_CATEGORIES.map((cat) => (
                  <Pressable
                    key={cat}
                    onPress={() => setCategory(cat)}
                    style={[styles.catChip, category === cat && styles.catChipFiesta]}
                  >
                    <Text style={[styles.catText, category === cat && styles.catTextActive]}>
                      {EVENT_CATEGORY_LABELS[cat]}
                    </Text>
                  </Pressable>
                ))}
              </View>
            </View>

            <View style={styles.field}>
              <Text style={styles.label}>Venue name</Text>
              <Input placeholder="Terraço Pinheiros" value={venueName} onChangeText={setVenueName} />
            </View>

            <View style={styles.field}>
              <Text style={styles.label}>Neighborhood</Text>
              <Input placeholder="Pinheiros" value={neighborhood} onChangeText={setNeighborhood} />
            </View>

            <View style={styles.field}>
              <Text style={styles.label}>Street address</Text>
              <Input placeholder="Rua dos Pinheiros, 612" value={address} onChangeText={setAddress} />
            </View>

            <View style={styles.switchRow}>
              <View style={{ flex: 1 }}>
                <Text style={styles.label}>Reveal exact address only after RSVP</Text>
                <Text style={styles.helper}>Hide door address until guests mark Going.</Text>
              </View>
              <Switch
                value={revealAddressOnRsvp}
                onValueChange={setRevealAddressOnRsvp}
                trackColor={{ false: C.hairline, true: C.fiesta }}
              />
            </View>

            <View style={styles.field}>
              <Text style={styles.label}>Visibility</Text>
              <View style={styles.rowGap}>
                {(["public", "friends", "invite_only"] as const).map((v) => (
                  <Pressable
                    key={v}
                    onPress={() => setVisibility(v)}
                    style={[styles.catChip, visibility === v && styles.catChipActive]}
                  >
                    <Text style={[styles.catText, visibility === v && styles.catTextActive]}>
                      {v === "invite_only" ? "Invite only" : v === "friends" ? "Friends" : "Public"}
                    </Text>
                  </Pressable>
                ))}
              </View>
            </View>

            <View style={styles.field}>
              <Text style={styles.label}>Max spots (optional, auto-waitlist)</Text>
              <Input
                keyboardType="number-pad"
                placeholder="Unlimited"
                value={capacity}
                onChangeText={setCapacity}
              />
            </View>

            <View style={styles.field}>
              <Text style={styles.label}>Details</Text>
              <Input
                multiline
                numberOfLines={3}
                placeholder="What should guests expect?"
                value={description}
                onChangeText={setDescription}
                style={{ minHeight: 88, borderRadius: festitaRadii.poster, textAlignVertical: "top" }}
              />
            </View>

            <Button
              label={submitting ? "Publishing event..." : "Publish event"}
              disabled={submitting}
              onPress={() => void handleCreate()}
            />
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
  authGate: { flex: 1, justifyContent: "center", padding: 20 },
  content: { padding: 16, gap: 14, paddingBottom: 48 },
  posterPreview: {
    borderRadius: festitaRadii.ticket,
    overflow: "hidden",
    borderWidth: 1,
    borderColor: C.hairline,
  },
  heading: { fontSize: 22, fontWeight: "800", color: C.ink },
  sub: { fontSize: 13, color: C.graphite },
  field: { gap: 6 },
  label: { fontSize: 12, fontWeight: "700", color: C.ink },
  helper: { fontSize: 12, color: C.graphite, marginTop: 2 },
  rowGap: { flexDirection: "row", gap: 8 },
  wrapRow: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  presetChip: {
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderRadius: festitaRadii.pill,
    borderWidth: 2,
    borderColor: "transparent",
  },
  presetActive: { borderColor: C.fiesta },
  presetText: { fontSize: 12, fontWeight: "700" },
  catChip: {
    paddingHorizontal: 13,
    paddingVertical: 8,
    borderRadius: festitaRadii.pill,
    borderWidth: 1,
    borderColor: C.hairline,
    backgroundColor: C.surface,
  },
  catChipActive: { backgroundColor: C.stage, borderColor: C.stage },
  catChipFiesta: { backgroundColor: C.fiesta, borderColor: C.fiesta },
  catChipGold: { backgroundColor: C.marigold, borderColor: C.marigold },
  catText: { fontSize: 12, fontWeight: "700", color: C.ink },
  catTextActive: { color: "#FFFFFF" },
  switchRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    backgroundColor: C.surface,
    padding: 14,
    borderRadius: festitaRadii.poster,
    borderWidth: 1,
    borderColor: C.hairline,
  },
});
