import * as React from "react";
import {
  Alert,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { useRouter } from "expo-router";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import * as ImagePicker from "expo-image-picker";
import { ArrowLeft, Check, ImagePlus } from "lucide-react-native";
import {
  EVENT_CATEGORIES,
  slugifyText,
  type CommunityAccentKey,
  type CommunityPostingMode,
  type CommunityVisibility,
  type EventCategory,
} from "@festita/shared";
import {
  festitaColors,
  festitaCommunityAccentList,
  festitaCoverPresets,
} from "@festita/design-tokens";
import { useTranslation } from "@festita/i18n";
import { mobileApi, useMobileAuth } from "@/lib/auth";
import { EventPosterArt } from "@/components/ui/FestitaMark";
import { MobileCommunityPennant } from "@/components/communities/MobileCommunityPennant";

const C = festitaColors.light;

export default function CreateCommunityScreen() {
  const { t } = useTranslation();
  const { user } = useMobileAuth();
  const router = useRouter();
  const queryClient = useQueryClient();

  const [name, setName] = React.useState("");
  const [slug, setSlug] = React.useState("");
  const [slugTouched, setSlugTouched] = React.useState(false);
  const [tagline, setTagline] = React.useState("");
  const [description, setDescription] = React.useState("");
  const [rules, setRules] = React.useState("");
  const [homeCity, setHomeCity] = React.useState(user?.homeCity ?? "");
  const [category, setCategory] = React.useState<EventCategory>("community");
  const [visibility, setVisibility] = React.useState<CommunityVisibility>("public");
  const [postingMode, setPostingMode] = React.useState<CommunityPostingMode>("all_members");
  const [accent, setAccent] = React.useState<CommunityAccentKey>("hibisco");
  const [coverPreset, setCoverPreset] = React.useState(festitaCoverPresets[0]!.id);
  const [coverUrl, setCoverUrl] = React.useState<string | null>(null);
  const [avatarUrl, setAvatarUrl] = React.useState<string | null>(null);
  const [uploading, setUploading] = React.useState(false);

  const pickImage = async (kind: "cover" | "avatar") => {
    const res = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ["images"],
      allowsEditing: true,
      quality: 0.72,
      base64: true,
    });
    if (res.canceled || !res.assets[0]) return;
    const asset = res.assets[0];
    setUploading(true);
    try {
      const payload = asset.base64
        ? { base64: asset.base64, name: asset.fileName ?? `${kind}.jpg`, type: asset.mimeType ?? "image/jpeg" }
        : { uri: asset.uri, name: asset.fileName ?? `${kind}.jpg`, type: asset.mimeType ?? "image/jpeg" };
      const { url } = await mobileApi.uploadImage(payload, kind);
      if (kind === "cover") setCoverUrl(url);
      else setAvatarUrl(url);
    } catch (err) {
      Alert.alert(t("create.uploadFailedTitle"), err instanceof Error ? err.message : t("common.tryAgain"));
    } finally {
      setUploading(false);
    }
  };

  const createMutation = useMutation({
    mutationFn: () =>
      mobileApi.createCommunity({
        name: name.trim(),
        slug: slug.trim().toLowerCase(),
        tagline: tagline.trim(),
        description: description.trim(),
        rules: rules.trim(),
        homeCity: homeCity.trim(),
        category,
        visibility,
        postingMode,
        accent,
        coverPreset,
        coverUrl,
        avatarUrl,
      }),
    onSuccess: ({ community }) => {
      void queryClient.invalidateQueries({ queryKey: ["mobile-my-communities"] });
      void queryClient.invalidateQueries({ queryKey: ["mobile-communities-dir"] });
      router.replace({ pathname: "/community/[slug]" as never, params: { slug: community.slug } as never });
    },
    onError: (err) => {
      Alert.alert(t("common.tryAgain"), err instanceof Error ? err.message : t("common.tryAgain"));
    },
  });

  const canSubmit = name.trim().length >= 2 && slug.trim().length >= 3 && homeCity.trim().length >= 2;

  return (
    <SafeAreaView style={styles.root} edges={["top"]}>
      <View style={styles.topBar}>
        <Pressable onPress={() => router.back()} style={styles.backBtn} hitSlop={8}>
          <ArrowLeft size={20} color={C.stageInk} />
        </Pressable>
        <Text style={styles.topTitle}>{t("communities.settings.createTitle")}</Text>
        <Pressable
          disabled={!canSubmit || createMutation.isPending}
          onPress={() => createMutation.mutate()}
          style={[styles.saveBtn, (!canSubmit || createMutation.isPending) && { opacity: 0.45 }]}
        >
          <Text style={styles.saveText}>
            {createMutation.isPending ? t("common.saving") : t("communities.createShort")}
          </Text>
        </Pressable>
      </View>

      <ScrollView style={styles.sheet} contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
        {/* Live Header Preview */}
        <View style={styles.previewCard}>
          <View style={StyleSheet.absoluteFill}>
            <EventPosterArt coverUrl={coverUrl} coverPreset={coverPreset} height={150} />
            <View style={styles.previewScrim} />
          </View>
          <View style={styles.previewInner}>
            <MobileCommunityPennant name={name || "Festita"} accent={accent} avatarUrl={avatarUrl} size="lg" />
            <View style={{ flex: 1, minWidth: 0, paddingBottom: 4 }}>
              <Text style={styles.previewName} numberOfLines={2}>
                {name || t("communities.settings.namePlaceholder")}
              </Text>
              <Text style={styles.previewSub} numberOfLines={1}>
                {tagline || homeCity}
              </Text>
            </View>
          </View>
        </View>

        {/* Accent Swatches */}
        <Text style={styles.label}>{t("communities.settings.accent")}</Text>
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.swatchRow}>
          {festitaCommunityAccentList.map((sw) => {
            const active = accent === sw.id;
            return (
              <Pressable
                key={sw.id}
                onPress={() => setAccent(sw.id)}
                style={[styles.swatchBtn, active && { borderColor: C.ink, backgroundColor: C.surfaceMuted }]}
              >
                <View style={[styles.swatchDot, { backgroundColor: sw.accent }]}>
                  {active && <Check size={14} color={sw.onAccent} strokeWidth={3} />}
                </View>
                <Text style={styles.swatchLabel}>{sw.label}</Text>
              </Pressable>
            );
          })}
        </ScrollView>

        <View style={styles.photoBtnRow}>
          <Pressable style={styles.outlineBtn} disabled={uploading} onPress={() => void pickImage("avatar")}>
            <ImagePlus size={14} color={C.ink} />
            <Text style={styles.outlineBtnText}>{t("communities.settings.uploadAvatar")}</Text>
          </Pressable>
          <Pressable style={styles.outlineBtn} disabled={uploading} onPress={() => void pickImage("cover")}>
            <ImagePlus size={14} color={C.ink} />
            <Text style={styles.outlineBtnText}>{t("communities.settings.cover")}</Text>
          </Pressable>
        </View>

        {/* Cover Presets */}
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.presetRow}>
          {festitaCoverPresets.map((p) => {
            const active = !coverUrl && coverPreset === p.id;
            return (
              <Pressable
                key={p.id}
                onPress={() => {
                  setCoverPreset(p.id);
                  setCoverUrl(null);
                }}
                style={[
                  styles.presetSwatch,
                  { backgroundColor: p.bgEnd },
                  active && { borderWidth: 2.5, borderColor: C.fiesta },
                ]}
              />
            );
          })}
        </ScrollView>

        {/* Inputs */}
        <Text style={styles.label}>{t("communities.settings.name")} *</Text>
        <TextInput
          value={name}
          maxLength={80}
          onChangeText={(val) => {
            setName(val);
            if (!slugTouched) setSlug(slugifyText(val, 44));
          }}
          placeholder={t("communities.settings.namePlaceholder")}
          placeholderTextColor={C.graphite}
          style={styles.input}
        />

        <Text style={styles.label}>{t("communities.settings.slug")} *</Text>
        <View style={styles.slugWrap}>
          <Text style={styles.slugPrefix}>festita.com/c/</Text>
          <TextInput
            value={slug}
            maxLength={48}
            autoCapitalize="none"
            autoCorrect={false}
            onChangeText={(val) => {
              setSlugTouched(true);
              setSlug(val.toLowerCase().replace(/[^a-z0-9-]/g, ""));
            }}
            placeholder={t("communities.settings.slugPlaceholder")}
            placeholderTextColor={C.graphite}
            style={styles.slugInput}
          />
        </View>

        <Text style={styles.label}>{t("communities.settings.homeCity")} *</Text>
        <TextInput
          value={homeCity}
          maxLength={100}
          onChangeText={setHomeCity}
          placeholder={t("communities.settings.homeCityPlaceholder")}
          placeholderTextColor={C.graphite}
          style={styles.input}
        />

        <Text style={styles.label}>{t("communities.settings.tagline")}</Text>
        <TextInput
          value={tagline}
          maxLength={140}
          onChangeText={setTagline}
          placeholder={t("communities.settings.taglinePlaceholder")}
          placeholderTextColor={C.graphite}
          style={styles.input}
        />

        <Text style={styles.label}>{t("communities.settings.category")}</Text>
        <View style={styles.wrapRow}>
          {EVENT_CATEGORIES.map((cat) => {
            const active = category === cat;
            return (
              <Pressable
                key={cat}
                onPress={() => setCategory(cat)}
                style={[styles.pill, active && styles.pillActive]}
              >
                <Text style={[styles.pillText, active && styles.pillTextActive]}>
                  {t(`categories.${cat}`)}
                </Text>
              </Pressable>
            );
          })}
        </View>

        <Text style={styles.label}>{t("communities.settings.visibility")}</Text>
        {(["public", "approval", "invite_only"] as CommunityVisibility[]).map((vis) => {
          const active = visibility === vis;
          return (
            <Pressable
              key={vis}
              onPress={() => setVisibility(vis)}
              style={[styles.radioCard, active && styles.radioCardActive]}
            >
              <Text style={[styles.radioTitle, active && { color: C.stageInk }]}>
                {t(`communities.visibility.${vis}`)}
              </Text>
              <Text style={[styles.radioDesc, active && { color: C.stageMuted }]}>
                {t(`communities.visibility.${vis}Desc`)}
              </Text>
            </Pressable>
          );
        })}

        <Text style={styles.label}>{t("communities.settings.postingMode")}</Text>
        {(["all_members", "staff_only"] as CommunityPostingMode[]).map((mode) => {
          const active = postingMode === mode;
          return (
            <Pressable
              key={mode}
              onPress={() => setPostingMode(mode)}
              style={[styles.radioCard, active && styles.radioCardActive]}
            >
              <Text style={[styles.radioTitle, active && { color: C.stageInk }]}>
                {t(`communities.postingMode.${mode}`)}
              </Text>
              <Text style={[styles.radioDesc, active && { color: C.stageMuted }]}>
                {t(`communities.postingMode.${mode}Desc`)}
              </Text>
            </Pressable>
          );
        })}

        <Text style={styles.label}>{t("communities.settings.description")}</Text>
        <TextInput
          value={description}
          onChangeText={setDescription}
          multiline
          placeholder={t("communities.settings.descriptionPlaceholder")}
          placeholderTextColor={C.graphite}
          style={[styles.input, styles.multiline]}
        />

        <Text style={styles.label}>{t("communities.settings.rules")}</Text>
        <TextInput
          value={rules}
          onChangeText={setRules}
          multiline
          placeholder={t("communities.settings.rulesPlaceholder")}
          placeholderTextColor={C.graphite}
          style={[styles.input, styles.multiline]}
        />
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: C.stage },
  topBar: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 16,
    paddingVertical: 10,
    gap: 10,
  },
  backBtn: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: "rgba(248,246,241,0.1)",
    alignItems: "center",
    justifyContent: "center",
  },
  topTitle: { flex: 1, color: C.stageInk, fontSize: 17, fontWeight: "800" },
  saveBtn: {
    backgroundColor: C.fiesta,
    paddingHorizontal: 16,
    paddingVertical: 8,
    borderRadius: 999,
  },
  saveText: { color: "#FFF", fontSize: 13, fontWeight: "800" },
  sheet: {
    flex: 1,
    backgroundColor: C.canvas,
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
  },
  content: { padding: 18, paddingBottom: 48, gap: 10 },
  previewCard: {
    height: 150,
    borderRadius: 18,
    overflow: "hidden",
    backgroundColor: C.stage,
    marginBottom: 4,
  },
  previewScrim: { position: "absolute", top: 0, right: 0, bottom: 0, left: 0, backgroundColor: "rgba(11,31,30,0.58)" },
  previewInner: {
    flex: 1,
    flexDirection: "row",
    alignItems: "flex-end",
    paddingHorizontal: 16,
    paddingBottom: 14,
    gap: 14,
  },
  previewName: { color: C.stageInk, fontSize: 22, fontWeight: "900", letterSpacing: -0.5 },
  previewSub: { color: C.stageMuted, fontSize: 12.5, marginTop: 2 },
  label: { fontSize: 12, fontWeight: "800", color: C.ink, marginTop: 8 },
  swatchRow: { gap: 8, paddingVertical: 4 },
  swatchBtn: {
    alignItems: "center",
    gap: 4,
    paddingVertical: 8,
    paddingHorizontal: 10,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: C.hairline,
    backgroundColor: C.surface,
  },
  swatchDot: {
    width: 28,
    height: 28,
    borderRadius: 14,
    alignItems: "center",
    justifyContent: "center",
  },
  swatchLabel: { fontSize: 11, fontWeight: "700", color: C.ink },
  photoBtnRow: { flexDirection: "row", gap: 8, marginTop: 2 },
  outlineBtn: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    borderWidth: 1,
    borderColor: C.hairline,
    backgroundColor: C.surface,
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 999,
  },
  outlineBtnText: { fontSize: 12, fontWeight: "700", color: C.ink },
  presetRow: { gap: 8, paddingVertical: 4 },
  presetSwatch: { width: 52, height: 32, borderRadius: 10 },
  input: {
    backgroundColor: C.surface,
    borderWidth: 1,
    borderColor: C.hairline,
    borderRadius: 12,
    paddingHorizontal: 13,
    paddingVertical: 11,
    fontSize: 14.5,
    color: C.ink,
  },
  multiline: { minHeight: 84, textAlignVertical: "top" },
  slugWrap: {
    flexDirection: "row",
    alignItems: "center",
    backgroundColor: C.surface,
    borderWidth: 1,
    borderColor: C.hairline,
    borderRadius: 12,
    overflow: "hidden",
  },
  slugPrefix: {
    backgroundColor: C.surfaceMuted,
    paddingHorizontal: 10,
    paddingVertical: 12,
    fontSize: 12,
    fontWeight: "700",
    color: C.graphite,
  },
  slugInput: { flex: 1, paddingHorizontal: 10, paddingVertical: 11, fontSize: 14, fontWeight: "700", color: C.ink },
  wrapRow: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  pill: {
    paddingHorizontal: 13,
    paddingVertical: 7,
    borderRadius: 999,
    borderWidth: 1,
    borderColor: C.hairline,
    backgroundColor: C.surface,
  },
  pillActive: { backgroundColor: C.stage, borderColor: C.stage },
  pillText: { fontSize: 12.5, fontWeight: "700", color: C.ink },
  pillTextActive: { color: C.stageInk },
  radioCard: {
    borderRadius: 14,
    borderWidth: 1,
    borderColor: C.hairline,
    backgroundColor: C.surface,
    padding: 13,
  },
  radioCardActive: { backgroundColor: C.stage, borderColor: C.stage },
  radioTitle: { fontSize: 14, fontWeight: "800", color: C.ink },
  radioDesc: { fontSize: 12, color: C.graphite, marginTop: 2 },
});
