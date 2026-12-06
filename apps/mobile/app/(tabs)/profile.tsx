import * as React from "react";
import { Alert, Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import * as ImagePicker from "expo-image-picker";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Camera } from "lucide-react-native";
import { festitaColors, festitaRadii } from "@festita/design-tokens";
import { mobileApi, useMobileAuth } from "@/lib/auth";
import { Button } from "@/components/ui/button";
import { Input, TicketCard, TicketDivider } from "@/components/ui/card";
import { FestitaWordmark } from "@/components/ui/FestitaMark";
import { AvatarStack, UserAvatar } from "@/components/ui/UserAvatar";

const C = festitaColors.light;

export default function ProfileScreen() {
  const { user, login, register, logout, uploadAvatar } = useMobileAuth();
  const queryClient = useQueryClient();

  const [mode, setMode] = React.useState<"signin" | "register">("signin");
  const [email, setEmail] = React.useState("");
  const [password, setPassword] = React.useState("");
  const [displayName, setDisplayName] = React.useState("");
  const [circleName, setCircleName] = React.useState("");
  const [busy, setBusy] = React.useState(false);
  const [uploadingPhoto, setUploadingPhoto] = React.useState(false);

  const handlePickAvatar = async () => {
    const permission = await ImagePicker.requestMediaLibraryPermissionsAsync();
    if (!permission.granted) {
      Alert.alert("Photo access needed", "Allow photo library access to update your profile picture.");
      return;
    }
    const picked = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ["images"],
      allowsEditing: true,
      aspect: [1, 1],
      quality: 0.85,
    });
    if (picked.canceled || !picked.assets[0]) return;
    const asset = picked.assets[0];
    setUploadingPhoto(true);
    try {
      const mimeType = asset.mimeType || "image/jpeg";
      const ext = mimeType.includes("png") ? "png" : mimeType.includes("webp") ? "webp" : "jpg";
      await uploadAvatar({
        uri: asset.uri,
        name: asset.fileName || `avatar.${ext}`,
        type: mimeType,
      });
    } catch (err) {
      Alert.alert("Could not upload photo", err instanceof Error ? err.message : "Try again.");
    } finally {
      setUploadingPhoto(false);
    }
  };

  const friendsQuery = useQuery({
    queryKey: ["mobile-friends", user?.id],
    queryFn: () => mobileApi.listFriends(),
    enabled: Boolean(user),
  });

  const circlesQuery = useQuery({
    queryKey: ["mobile-circles", user?.id],
    queryFn: () => mobileApi.listCircles(),
    enabled: Boolean(user),
  });

  const handleAuth = async () => {
    setBusy(true);
    try {
      if (mode === "signin") {
        await login({ email: email.trim(), password });
      } else {
        await register({ email: email.trim(), password, displayName: displayName.trim() });
      }
    } catch (err) {
      Alert.alert("Could not sign in", err instanceof Error ? err.message : "Try again.");
    } finally {
      setBusy(false);
    }
  };

  const handleDemo = async () => {
    setBusy(true);
    try {
      await login({ email: "marina@festita.com", password: "festita1234" });
    } catch (err) {
      Alert.alert("Could not connect", err instanceof Error ? err.message : "Check your network connection.");
    } finally {
      setBusy(false);
    }
  };

  const handleCreateCircle = async () => {
    if (!circleName.trim()) return;
    try {
      const friendIds = (friendsQuery.data?.friends ?? [])
        .filter((f) => f.status === "accepted")
        .map((f) => f.friend.id);
      await mobileApi.createCircle({ name: circleName.trim(), memberIds: friendIds });
      setCircleName("");
      await queryClient.invalidateQueries({ queryKey: ["mobile-circles"] });
    } catch (err) {
      Alert.alert("Could not save circle", err instanceof Error ? err.message : "Try again.");
    }
  };

  const accepted = (friendsQuery.data?.friends ?? []).filter((f) => f.status === "accepted");
  const circles = circlesQuery.data?.circles ?? [];

  return (
    <SafeAreaView style={styles.screen} edges={["top"]}>
      <View style={styles.stageHeader}>
        {user ? (
          <View style={styles.profileHeaderRow}>
            <Pressable
              onPress={() => void handlePickAvatar()}
              disabled={uploadingPhoto}
              accessibilityLabel="Change profile photo"
              style={styles.avatarTap}
            >
              <UserAvatar
                name={user.displayName}
                avatarUrl={user.avatarUrl}
                size={60}
                borderColor="rgba(248, 246, 241, 0.3)"
                borderWidth={2}
              />
              <View style={styles.cameraBadge}>
                <Camera size={12} color="#FFFFFF" />
              </View>
            </Pressable>
            <View style={{ flex: 1 }}>
              <Text style={styles.stageTitle}>{user.displayName}</Text>
              <Text style={styles.stageSub}>
                @{user.handle}
                {user.homeCity ? `, ${user.homeCity}` : ""}
              </Text>
              <Pressable
                onPress={() => void handlePickAvatar()}
                disabled={uploadingPhoto}
                style={styles.changePhotoBtn}
              >
                <Text style={styles.changePhotoText}>
                  {uploadingPhoto ? "Uploading photo..." : "Change photo"}
                </Text>
              </Pressable>
            </View>
          </View>
        ) : (
          <>
            <FestitaWordmark onDark />
            <Text style={styles.stageSub}>Sign in to host events and sync calendars.</Text>
          </>
        )}
      </View>

      <View style={styles.body}>
        {!user ? (
          <ScrollView contentContainerStyle={styles.content}>
            <TicketCard style={{ gap: 10 }}>
              <Text style={styles.heading}>
                {mode === "signin" ? "Sign in" : "Create account"}
              </Text>
              {mode === "register" && (
                <Input placeholder="Your name" value={displayName} onChangeText={setDisplayName} />
              )}
              <Input
                autoCapitalize="none"
                keyboardType="email-address"
                placeholder="Email"
                value={email}
                onChangeText={setEmail}
              />
              <Input
                secureTextEntry
                placeholder="Password"
                value={password}
                onChangeText={setPassword}
              />
              <Button
                label={mode === "signin" ? "Sign in" : "Create account"}
                disabled={busy}
                onPress={() => void handleAuth()}
              />
              <Button
                label={mode === "signin" ? "Need an account? Sign up" : "Already have an account? Sign in"}
                variant="secondary"
                compact
                onPress={() => setMode((m) => (m === "signin" ? "register" : "signin"))}
              />
              <TicketDivider />
              <Button
                label="Try demo account (marina@festita.com)"
                variant="outline"
                disabled={busy}
                onPress={() => void handleDemo()}
              />
            </TicketCard>
          </ScrollView>
        ) : (
          <ScrollView contentContainerStyle={styles.content}>
            <TicketCard style={{ gap: 8 }}>
              {user.bio ? <Text style={styles.bio}>{user.bio}</Text> : null}
              <View style={styles.statsRow}>
                <View style={styles.statPill}>
                  <Text style={styles.statValue}>{accepted.length}</Text>
                  <Text style={styles.statLabel}>Friends</Text>
                </View>
                <View style={styles.statPill}>
                  <Text style={styles.statValue}>{circles.length}</Text>
                  <Text style={styles.statLabel}>Circles</Text>
                </View>
              </View>
              <View style={{ marginTop: 6 }}>
                <Button label="Sign out" variant="outline" compact onPress={() => void logout()} />
              </View>
            </TicketCard>

            <View style={styles.section}>
              <Text style={styles.sectionTitle}>Friend circles ({circles.length})</Text>
              {circles.map((c) => (
                <View key={c.id} style={styles.box}>
                  <View style={styles.circleHeader}>
                    <Text style={styles.boxTitle}>{c.name}</Text>
                    <AvatarStack users={c.members} max={4} size={24} borderColor={C.surface} />
                  </View>
                  <Text style={styles.sub}>
                    {c.members.map((m) => m.displayName).join(", ") || "No members yet"}
                  </Text>
                </View>
              ))}
              <View style={{ gap: 8 }}>
                <Input
                  placeholder="New circle name (e.g. Friday Crew)"
                  value={circleName}
                  onChangeText={setCircleName}
                />
                <Button label="Save friend circle" variant="going" compact onPress={() => void handleCreateCircle()} />
              </View>
            </View>

            <View style={styles.section}>
              <Text style={styles.sectionTitle}>Friends ({accepted.length})</Text>
              <View style={styles.wrapRow}>
                {accepted.map((f) => (
                  <View key={f.id} style={styles.friendChip}>
                    <UserAvatar
                      name={f.friend.displayName}
                      avatarUrl={f.friend.avatarUrl}
                      size={26}
                    />
                    <Text style={styles.friendChipText}>{f.friend.displayName}</Text>
                  </View>
                ))}
              </View>
            </View>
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
  profileHeaderRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 14,
  },
  avatarTap: {
    position: "relative",
  },
  cameraBadge: {
    position: "absolute",
    right: -2,
    bottom: -2,
    width: 24,
    height: 24,
    borderRadius: 12,
    backgroundColor: C.fiesta,
    borderWidth: 2,
    borderColor: C.stage,
    alignItems: "center",
    justifyContent: "center",
  },
  changePhotoBtn: {
    alignSelf: "flex-start",
    marginTop: 6,
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: festitaRadii.pill,
    backgroundColor: "rgba(248, 246, 241, 0.14)",
  },
  changePhotoText: {
    fontSize: 11,
    fontWeight: "700",
    color: C.stageInk,
  },
  stageTitle: { fontSize: 22, fontWeight: "800", color: C.stageInk, letterSpacing: -0.5 },
  stageSub: { fontSize: 13, fontWeight: "600", color: C.stageMuted, marginTop: 4 },
  body: {
    flex: 1,
    backgroundColor: C.canvas,
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    overflow: "hidden",
  },
  content: { padding: 16, gap: 16, paddingBottom: 40 },
  heading: { fontSize: 22, fontWeight: "800", color: C.ink },
  sub: { fontSize: 13, color: C.graphite },
  bio: { fontSize: 14, lineHeight: 20, color: C.ink },
  statsRow: { flexDirection: "row", gap: 10 },
  statPill: {
    flex: 1,
    backgroundColor: C.canvas,
    borderRadius: festitaRadii.poster,
    padding: 12,
    borderWidth: 1,
    borderColor: C.hairline,
  },
  statValue: { fontSize: 18, fontWeight: "800", color: C.ink },
  statLabel: { fontSize: 12, fontWeight: "600", color: C.graphite, marginTop: 1 },
  section: { gap: 10 },
  sectionTitle: { fontSize: 17, fontWeight: "800", color: C.ink },
  box: {
    backgroundColor: C.surface,
    borderRadius: festitaRadii.poster,
    borderWidth: 1,
    borderColor: C.hairline,
    padding: 13,
    gap: 4,
  },
  boxTitle: { fontSize: 14, fontWeight: "700", color: C.ink },
  circleHeader: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 8,
  },
  wrapRow: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  friendChip: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    paddingLeft: 4,
    paddingRight: 12,
    paddingVertical: 4,
    borderRadius: festitaRadii.pill,
    backgroundColor: C.surface,
    borderWidth: 1,
    borderColor: C.hairline,
  },
  friendChipText: {
    fontSize: 13,
    fontWeight: "700",
    color: C.ink,
  },
});
