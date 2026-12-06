import * as React from "react";
import { Alert, Pressable, ScrollView, StyleSheet, Switch, Text, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { useRouter } from "expo-router";
import * as ImagePicker from "expo-image-picker";
import { ImagePlus, X } from "lucide-react-native";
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
import { DateTimeCalendarField } from "@/components/ui/DateTimeCalendarPicker";

const C = festitaColors.light;

function defaultStartDate(): Date {
  const d = new Date();
  d.setDate(d.getDate() + 1);
  d.setHours(19, 30, 0, 0);
  return d;
}

export default function CreateEventScreen() {
  const { user } = useMobileAuth();
  const router = useRouter();

  const [title, setTitle] = React.useState("");
  const [description, setDescription] = React.useState("");
  const [category, setCategory] = React.useState<EventCategory>("house_party");
  const [coverPreset, setCoverPreset] = React.useState(festitaCoverPresets[0]!.id);
  const [coverUrl, setCoverUrl] = React.useState<string | null>(null);
  const [uploadingCover, setUploadingCover] = React.useState(false);

  const [startsAt, setStartsAt] = React.useState<Date>(defaultStartDate);
  const [endsAt, setEndsAt] = React.useState<Date | null>(null);

  const [venueName, setVenueName] = React.useState("");
  const [neighborhood, setNeighborhood] = React.useState("Pinheiros");
  const [address, setAddress] = React.useState("");
  const [revealAddressOnRsvp, setRevealAddressOnRsvp] = React.useState(false);
  const [visibility, setVisibility] = React.useState<EventVisibility>("public");
  const [capacity, setCapacity] = React.useState("");
  const [submitting, setSubmitting] = React.useState(false);

  const handlePickPoster = async () => {
    try {
      const permission = await ImagePicker.requestMediaLibraryPermissionsAsync();
      if (!permission.granted) {
        Alert.alert(
          "Photo access needed",
          "Allow photo library access in Settings to upload an event poster.",
        );
        return;
      }

      const result = await ImagePicker.launchImageLibraryAsync({
        mediaTypes: ["images"],
        allowsEditing: true,
        aspect: [16, 10],
        quality: 0.72,
        base64: true,
      });

      if (result.canceled || !result.assets[0]) return;
      const asset = result.assets[0];

      setUploadingCover(true);
      const rawMime = (asset.mimeType ?? "image/jpeg").toLowerCase();
      const mimeType =
        rawMime === "image/png" || rawMime === "image/webp" ? rawMime : "image/jpeg";
      const ext = mimeType === "image/png" ? "png" : mimeType === "image/webp" ? "webp" : "jpg";
      const filename = asset.fileName ?? `poster.${ext}`;

      const uploaded = asset.base64
        ? await mobileApi.uploadCover({
            base64: asset.base64,
            name: filename,
            type: mimeType,
          })
        : await mobileApi.uploadCover({
            uri: asset.uri,
            name: filename,
            type: mimeType,
          });
      setCoverUrl(uploaded.url);
    } catch (err) {
      Alert.alert(
        "Could not upload poster",
        err instanceof Error ? err.message : "Try another image.",
      );
    } finally {
      setUploadingCover(false);
    }
  };

  const handleCreate = async () => {
    if (!title.trim() || !venueName.trim() || !neighborhood.trim()) {
      Alert.alert("Missing details", "Add a title, venue, and neighborhood to publish.");
      return;
    }
    setSubmitting(true);
    try {
      const res = await mobileApi.createEvent({
        title: title.trim(),
        description: description.trim(),
        category,
        coverUrl,
        coverPreset,
        startsAt: startsAt.toISOString(),
        endsAt: endsAt ? endsAt.toISOString() : null,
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
      setCoverUrl(null);
      setEndsAt(null);
      router.push({ pathname: "/event/[slug]", params: { slug: res.event.slug } });
    } catch (err) {
      Alert.alert("Could not publish event", err instanceof Error ? err.message : "Try again.");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <SafeAreaView style={styles.screen} edges={["top"]}>
      <View style={styles.stageHeader}>
        <Text style={styles.stageTitle}>Create event</Text>
        <Text style={styles.stageSub}>Add a poster, pick a date, and publish your invite.</Text>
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
          <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
            {/* Live Poster Preview + Photo Upload Overlay */}
            <View style={styles.posterPreview}>
              <EventPosterArt coverUrl={coverUrl} coverPreset={coverPreset} height={172} />
              <View style={styles.posterActions}>
                <Pressable
                  onPress={() => void handlePickPoster()}
                  disabled={uploadingCover}
                  style={styles.uploadBtn}
                >
                  <ImagePlus size={15} color={C.stageInk} />
                  <Text style={styles.uploadBtnText}>
                    {uploadingCover ? "Uploading..." : coverUrl ? "Change poster" : "Upload poster photo"}
                  </Text>
                </Pressable>
                {coverUrl && (
                  <Pressable
                    onPress={() => setCoverUrl(null)}
                    style={styles.removePhotoBtn}
                    accessibilityLabel="Remove uploaded poster"
                  >
                    <X size={15} color="#FFFFFF" />
                  </Pressable>
                )}
              </View>
            </View>

            <View style={styles.field}>
              <Text style={styles.label}>Or pick a poster backdrop</Text>
              <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.rowGap}>
                {festitaCoverPresets.map((p) => {
                  const active = !coverUrl && coverPreset === p.id;
                  return (
                    <Pressable
                      key={p.id}
                      onPress={() => {
                        setCoverUrl(null);
                        setCoverPreset(p.id);
                      }}
                      style={[
                        styles.presetChip,
                        { backgroundColor: p.bg },
                        active && styles.presetActive,
                      ]}
                    >
                      <Text style={[styles.presetText, { color: p.ink }]}>{p.label}</Text>
                    </Pressable>
                  );
                })}
              </ScrollView>
            </View>

            <View style={styles.field}>
              <Text style={styles.label}>Event title</Text>
              <Input placeholder="Rooftop vinyl & tacos" value={title} onChangeText={setTitle} />
            </View>

            <DateTimeCalendarField
              label="Starts"
              value={startsAt}
              onChange={(next) => setStartsAt(next)}
            />

            <DateTimeCalendarField
              label="Ends (optional)"
              value={endsAt}
              optional
              onChange={(next) => setEndsAt(next)}
              onClear={() => setEndsAt(null)}
            />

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
                <Text style={styles.label}>Unlock exact address only for confirmed guests</Text>
                <Text style={styles.helper}>Hide door address until guests confirm they're going.</Text>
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
              disabled={submitting || uploadingCover}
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
    borderRadius: 26,
    overflow: "hidden",
  },
  authGate: { flex: 1, justifyContent: "center", padding: 20 },
  content: { padding: 16, gap: 14, paddingBottom: 48 },
  posterPreview: {
    borderRadius: festitaRadii.ticket,
    overflow: "hidden",
    borderWidth: 1,
    borderColor: C.hairline,
    position: "relative",
  },
  posterActions: {
    position: "absolute",
    right: 12,
    bottom: 12,
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
  },
  uploadBtn: {
    flexDirection: "row",
    alignItems: "center",
    gap: 7,
    backgroundColor: "rgba(11, 31, 30, 0.86)",
    borderWidth: 1,
    borderColor: "rgba(248, 246, 241, 0.25)",
    paddingHorizontal: 13,
    paddingVertical: 8,
    borderRadius: festitaRadii.pill,
  },
  uploadBtnText: { fontSize: 12, fontWeight: "700", color: C.stageInk },
  removePhotoBtn: {
    width: 34,
    height: 34,
    borderRadius: 17,
    backgroundColor: "rgba(217, 45, 32, 0.88)",
    alignItems: "center",
    justifyContent: "center",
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
