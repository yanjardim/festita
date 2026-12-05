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

const C = festitaColors.light;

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
  const [hoursAhead, setHoursAhead] = React.useState("24");
  const [submitting, setSubmitting] = React.useState(false);

  const handleCreate = async () => {
    if (!title.trim() || !venueName.trim() || !neighborhood.trim()) {
      Alert.alert("Missing details", "Add a title, venue, and neighborhood to publish.");
      return;
    }
    setSubmitting(true);
    try {
      const startsAt = new Date(Date.now() + Number(hoursAhead || "24") * 3600 * 1000).toISOString();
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
      Alert.alert("Couldn't create event", err instanceof Error ? err.message : "Try again.");
    } finally {
      setSubmitting(false);
    }
  };

  if (!user) {
    return (
      <SafeAreaView style={styles.screen} edges={["top"]}>
        <View style={styles.authGate}>
          <TicketCard style={{ gap: 12 }}>
            <Text style={styles.heading}>Sign in to host a Festita</Text>
            <Text style={styles.sub}>
              Head to the Profile tab to sign in (or use the 1-tap demo account) and create your first plan.
            </Text>
            <Button label="Go to Profile" onPress={() => router.push("/profile")} />
          </TicketCard>
        </View>
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView style={styles.screen} edges={["top"]}>
      <ScrollView contentContainerStyle={styles.content}>
        <Text style={styles.heading}>Create a Festita</Text>
        <Text style={styles.sub}>One link to drop in the chat. Everyone knows where to be.</Text>

        <View style={styles.field}>
          <Text style={styles.label}>Title</Text>
          <Input placeholder="Rooftop vinyl & tacos" value={title} onChangeText={setTitle} />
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
          <Text style={styles.label}>Category</Text>
          <View style={styles.wrapRow}>
            {EVENT_CATEGORIES.map((cat) => (
              <Pressable
                key={cat}
                onPress={() => setCategory(cat)}
                style={[styles.catChip, category === cat && styles.catChipActive]}
              >
                <Text style={[styles.catText, category === cat && styles.catTextActive]}>
                  {EVENT_CATEGORY_LABELS[cat]}
                </Text>
              </Pressable>
            ))}
          </View>
        </View>

        <View style={styles.field}>
          <Text style={styles.label}>Starts in (hours from now)</Text>
          <Input keyboardType="number-pad" value={hoursAhead} onChangeText={setHoursAhead} />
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
            <Text style={styles.helper}>Hide door address until guests say "I'm in".</Text>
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
          <Text style={styles.label}>Max spots (optional — auto-waitlist)</Text>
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
            placeholder="What's the vibe?"
            value={description}
            onChangeText={setDescription}
            style={{ minHeight: 84, textAlignVertical: "top" }}
          />
        </View>

        <Button
          label={submitting ? "Creating..." : "Publish Festita"}
          disabled={submitting}
          onPress={() => void handleCreate()}
        />
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: C.canvas },
  authGate: { flex: 1, justifyContent: "center", padding: 20 },
  content: { padding: 16, gap: 14, paddingBottom: 48 },
  heading: { fontSize: 26, fontWeight: "800", color: C.ink },
  sub: { fontSize: 13, color: C.graphite },
  field: { gap: 6 },
  label: { fontSize: 12, fontWeight: "700", color: C.ink },
  helper: { fontSize: 12, color: C.graphite },
  rowGap: { flexDirection: "row", gap: 8 },
  wrapRow: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  presetChip: {
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderRadius: festitaRadii.control,
    borderWidth: 1,
    borderColor: C.hairline,
  },
  presetActive: { borderWidth: 2, borderColor: C.ink },
  presetText: { fontSize: 12, fontWeight: "700" },
  catChip: {
    paddingHorizontal: 11,
    paddingVertical: 7,
    borderRadius: festitaRadii.control,
    borderWidth: 1,
    borderColor: C.hairline,
    backgroundColor: C.surface,
  },
  catChipActive: { backgroundColor: C.ink, borderColor: C.ink },
  catText: { fontSize: 12, fontWeight: "700", color: C.ink },
  catTextActive: { color: "#FFFFFF" },
  switchRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    backgroundColor: C.surface,
    padding: 12,
    borderRadius: festitaRadii.poster,
    borderWidth: 1,
    borderColor: C.hairline,
  },
});
