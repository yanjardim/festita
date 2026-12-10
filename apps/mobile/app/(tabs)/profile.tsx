import * as React from "react";
import {
  Alert,
  Linking,
  Pressable,
  StyleSheet,
  Switch,
  Text,
  View,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { useLocalSearchParams, useRouter } from "expo-router";
import * as ImagePicker from "expo-image-picker";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Bell,
  CalendarDays,
  Camera,
  Check,
  ChevronRight,
  Eye,
  Globe,
  LifeBuoy,
  LogOut,
  Navigation,
  Pencil,
  Plus,
  ShieldCheck,
  SlidersHorizontal,
  Sparkles,
  Ticket,
  Users,
} from "lucide-react-native";
import {
  EVENT_CATEGORIES,
  PREFERRED_TIME_SLOTS,
  type EventCategory,
  type PreferredTimeSlot,
} from "@festita/shared";
import { festitaColors, festitaRadii } from "@festita/design-tokens";
import {
  formatShortDate,
  formatTime24,
  normalizeLocale,
  Trans,
  useTranslation,
} from "@festita/i18n";
import { mobileApi, useMobileAuth } from "@/lib/auth";
import { track } from "@/lib/analytics";
import { useMobileLocale } from "@/lib/i18n";
import { Button } from "@/components/ui/button";
import { DistanceUnitToggle } from "@/components/ui/DistancePill";
import { MobileHomeLocationPicker } from "@/components/ui/HomeLocationPicker";
import {
  geoPlaceToMobileSavedHome,
  useMobileLocation,
  type MobileSavedHomeLocation,
} from "@/lib/user-location";
import { Badge, Input, TicketCard, TicketDivider } from "@/components/ui/card";
import { KeyboardFormScrollView } from "@/components/ui/keyboard";
import { EventPosterArt, FestitaWordmark } from "@/components/ui/FestitaMark";
import { UserAvatar } from "@/components/ui/UserAvatar";
import { MobileDeleteAccountSection } from "@/components/account/MobileDeleteAccountSection";
import { MobileVerifyEmailBanner } from "@/components/account/MobileVerifyEmailBanner";
import { MobileBlockedUsers } from "@/components/safety/MobileSafety";
import { resolveMobileWebUrl } from "@/lib/config";

const C = festitaColors.light;

const VISIBILITY_KEYS = ["public", "friends", "invite_only"] as const;

export default function ProfileScreen() {
  const { t, i18n } = useTranslation();
  const activeLocale = normalizeLocale(i18n.language);
  const { locale, setLocale } = useMobileLocale();
  const router = useRouter();
  const queryClient = useQueryClient();
  const { user, login, register, logout, updateProfile, uploadAvatar } = useMobileAuth();
  const [savingInterests, setSavingInterests] = React.useState(false);
  // Arriving from an event chat's sign-in prompt: return to that chat once signed in.
  // Arriving from "host your own plan" (next=create): go to Create once signed up.
  const { chat: returnToChat, next } = useLocalSearchParams<{ chat?: string; next?: string }>();
  React.useEffect(() => {
    if (!user || !returnToChat) return;
    router.setParams({ chat: undefined });
    router.push({ pathname: "/chat/[slug]", params: { slug: returnToChat } });
  }, [user, returnToChat, router]);
  React.useEffect(() => {
    if (!user || next !== "create") return;
    router.setParams({ next: undefined });
    router.push("/(tabs)/create");
  }, [user, next, router]);

  // Auth form state
  const [mode, setMode] = React.useState<"signin" | "register">(() =>
    next === "create" ? "register" : "signin",
  );
  const [email, setEmail] = React.useState("");
  const [password, setPassword] = React.useState("");
  const [displayName, setDisplayName] = React.useState("");
  const [busy, setBusy] = React.useState(false);

  // Profile editing state
  const [editing, setEditing] = React.useState(false);
  const [editName, setEditName] = React.useState("");
  const [editCity, setEditCity] = React.useState("");
  // undefined = untouched; null = cleared or typed without picking; object = picked suggestion
  const [editHome, setEditHome] = React.useState<MobileSavedHomeLocation | null | undefined>(
    undefined,
  );
  const { setHomeLocation, clearHomeLocation } = useMobileLocation();
  const [editBio, setEditBio] = React.useState("");
  const [savingProfile, setSavingProfile] = React.useState(false);
  const [uploadingPhoto, setUploadingPhoto] = React.useState(false);

  // App preferences state
  const [eventReminders, setEventReminders] = React.useState(true);
  const [friendAlerts, setFriendAlerts] = React.useState(true);
  const [defaultPrivacyIdx, setDefaultPrivacyIdx] = React.useState(0);

  React.useEffect(() => {
    if (user) {
      setEditName(user.displayName);
      setEditCity(user.homeCity ?? "");
      setEditHome(undefined);
      setEditBio(user.bio ?? "");
    }
  }, [user]);

  const scheduleQuery = useQuery({
    queryKey: ["mobile-schedule", user?.id],
    queryFn: () => mobileApi.getMySchedule(),
    enabled: Boolean(user),
  });

  const interestsQuery = useQuery({
    queryKey: ["mobile-interests", user?.id],
    queryFn: () => mobileApi.getMyInterests(),
    enabled: Boolean(user),
  });

  const interestProfile = interestsQuery.data?.profile ?? null;

  const toggleInterestCategory = async (cat: EventCategory) => {
    if (!interestProfile || savingInterests) return;
    const current = interestProfile.explicitCategories;
    const next = current.includes(cat) ? current.filter((c) => c !== cat) : [...current, cat];
    setSavingInterests(true);
    try {
      const res = await mobileApi.updateMyInterests({
        categories: next,
        neighborhoods: interestProfile.explicitNeighborhoods,
        timeSlots: interestProfile.explicitTimeSlots,
      });
      queryClient.setQueryData(["mobile-interests", user?.id], res);
      await queryClient.invalidateQueries({ queryKey: ["mobile-events"] });
      await queryClient.invalidateQueries({ queryKey: ["mobile-events-all"] });
    } catch {
      Alert.alert(t("interests.sectionTitle"), t("interests.saveFailed"));
    } finally {
      setSavingInterests(false);
    }
  };

  const toggleTimeSlot = async (slot: PreferredTimeSlot) => {
    if (!interestProfile || savingInterests) return;
    const current = interestProfile.explicitTimeSlots;
    const next = current.includes(slot) ? current.filter((s) => s !== slot) : [...current, slot];
    setSavingInterests(true);
    try {
      const res = await mobileApi.updateMyInterests({
        categories: interestProfile.explicitCategories,
        neighborhoods: interestProfile.explicitNeighborhoods,
        timeSlots: next,
      });
      queryClient.setQueryData(["mobile-interests", user?.id], res);
      await queryClient.invalidateQueries({ queryKey: ["mobile-events"] });
    } catch {
      Alert.alert(t("interests.sectionTitle"), t("interests.saveFailed"));
    } finally {
      setSavingInterests(false);
    }
  };

  const handlePickAvatar = async () => {
    const permission = await ImagePicker.requestMediaLibraryPermissionsAsync();
    if (!permission.granted) {
      Alert.alert(t("create.photoAccessTitle"), t("profile.photoAccessAvatarSub"));
      return;
    }
    const picked = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ["images"],
      allowsEditing: true,
      aspect: [1, 1],
      quality: 0.72,
      base64: true,
    });
    if (picked.canceled || !picked.assets[0]) return;
    const asset = picked.assets[0];
    setUploadingPhoto(true);
    try {
      const rawMime = (asset.mimeType ?? "image/jpeg").toLowerCase();
      const mimeType =
        rawMime === "image/png" || rawMime === "image/webp" ? rawMime : "image/jpeg";
      const ext = mimeType === "image/png" ? "png" : mimeType === "image/webp" ? "webp" : "jpg";
      const name = asset.fileName || `avatar.${ext}`;
      await uploadAvatar(
        asset.base64
          ? { base64: asset.base64, name, type: mimeType }
          : { uri: asset.uri, name, type: mimeType },
      );
    } catch (err) {
      Alert.alert(
        t("common.changePhoto"),
        err instanceof Error ? err.message : t("common.tryAgain"),
      );
    } finally {
      setUploadingPhoto(false);
    }
  };

  const handleSaveProfile = async () => {
    if (!editName.trim()) {
      Alert.alert(t("profile.displayNameLabel"), t("profile.nameRequired"));
      return;
    }
    setSavingProfile(true);
    try {
      await updateProfile({
        displayName: editName.trim(),
        bio: editBio.trim() || null,
      });
      if (editHome !== undefined) {
        const typed = editCity.trim();
        if (editHome) {
          await setHomeLocation(editHome);
        } else if (!typed) {
          await clearHomeLocation();
        } else {
          // Typed a city without choosing a suggestion: resolve it so distances still work
          const { places } = await mobileApi.searchPlaces(typed, { mode: "discovery", limit: 1 });
          if (places[0]) {
            await setHomeLocation({ ...geoPlaceToMobileSavedHome(places[0]), label: typed });
          } else {
            await updateProfile({ homeCity: typed, homeLatitude: null, homeLongitude: null });
          }
        }
      }
      setEditing(false);
    } catch (err) {
      Alert.alert(
        t("profile.profileDetails"),
        err instanceof Error ? err.message : t("common.tryAgain"),
      );
    } finally {
      setSavingProfile(false);
    }
  };

  const handleAuth = async () => {
    setBusy(true);
    try {
      if (mode === "signin") {
        await login({ email: email.trim(), password });
      } else {
        await register({ email: email.trim(), password, displayName: displayName.trim() });
      }
    } catch (err) {
      Alert.alert(
        t("auth.signInFailedTitle"),
        err instanceof Error ? err.message : t("common.tryAgain"),
      );
    } finally {
      setBusy(false);
    }
  };

  const handleDemo = async () => {
    setBusy(true);
    try {
      await login({ email: "marina@festita.com", password: "festita1234" });
    } catch (err) {
      Alert.alert(
        t("auth.connectFailedTitle"),
        err instanceof Error ? err.message : t("auth.checkNetwork"),
      );
    } finally {
      setBusy(false);
    }
  };

  const hostingEvents = scheduleQuery.data?.hosting ?? [];
  const goingCount = scheduleQuery.data?.upcoming.length ?? 0;
  const hostingCount = hostingEvents.length;
  const pastCount = scheduleQuery.data?.past.length ?? 0;

  const languageSwitchRow = (
    <View style={styles.settingRow}>
      <View style={[styles.settingIcon, { backgroundColor: C.surfaceMuted }]}>
        <Globe size={16} color={C.ink} />
      </View>
      <View style={{ flex: 1 }}>
        <Text style={styles.settingTitle}>{t("common.language")}</Text>
        <Text style={styles.settingSub}>{t("common.languageSub")}</Text>
      </View>
      <View style={styles.langPillWrap}>
        <Pressable
          onPress={() => void setLocale("pt-BR")}
          style={[styles.langBtn, locale === "pt-BR" && styles.langBtnActive]}
        >
          <Text style={[styles.langText, locale === "pt-BR" && styles.langTextActive]}>
            PT-BR
          </Text>
        </Pressable>
        <Pressable
          onPress={() => void setLocale("en")}
          style={[styles.langBtn, locale === "en" && styles.langBtnActive]}
        >
          <Text style={[styles.langText, locale === "en" && styles.langTextActive]}>EN</Text>
        </Pressable>
      </View>
    </View>
  );

  const distanceUnitSwitchRow = (
    <View style={styles.settingRow}>
      <View style={[styles.settingIcon, { backgroundColor: C.surfaceMuted }]}>
        <Navigation size={16} color={C.ink} />
      </View>
      <View style={{ flex: 1 }}>
        <Text style={styles.settingTitle}>{t("common.distanceUnit")}</Text>
        <Text style={styles.settingSub}>{t("common.distanceUnitSub")}</Text>
      </View>
      <DistanceUnitToggle />
    </View>
  );

  const helpContactRow = (
    <Pressable
      onPress={() => void Linking.openURL(`${resolveMobileWebUrl()}/contato`)}
      accessibilityRole="link"
      style={styles.settingRow}
    >
      <View style={[styles.settingIcon, { backgroundColor: C.surfaceMuted }]}>
        <LifeBuoy size={16} color={C.ink} />
      </View>
      <View style={{ flex: 1 }}>
        <Text style={styles.settingTitle}>{t("profile.helpContactTitle")}</Text>
        <Text style={styles.settingSub}>{t("profile.helpContactSub")}</Text>
      </View>
      <ChevronRight size={17} color={C.graphite} />
    </Pressable>
  );

  return (
    <SafeAreaView style={styles.screen} edges={["top"]}>
      {/* Unified Pine-Teal Top Stage */}
      <View style={styles.stageHeader}>
        {user ? (
          <View style={styles.profileHeaderRow}>
            <Pressable
              onPress={() => void handlePickAvatar()}
              disabled={uploadingPhoto}
              accessibilityLabel={t("common.changeProfilePhoto")}
              style={styles.avatarTap}
            >
              <UserAvatar
                name={user.displayName}
                avatarUrl={user.avatarUrl}
                size={64}
                borderColor="rgba(248, 246, 241, 0.3)"
                borderWidth={2}
              />
              <View style={styles.cameraBadge}>
                <Camera size={12} color="#FFFFFF" />
              </View>
            </Pressable>

            <View style={{ flex: 1 }}>
              <Text style={styles.stageTitle} numberOfLines={1}>
                {user.displayName}
              </Text>
              <Text style={styles.stageSub} numberOfLines={1}>
                @{user.handle}
                {user.homeCity ? `, ${user.homeCity}` : ""}
              </Text>
            </View>

            <Pressable
              onPress={() => setEditing((v) => !v)}
              style={styles.editPill}
              accessibilityLabel={t("common.edit")}
            >
              <Pencil size={13} color={C.stageInk} />
              <Text style={styles.editPillText}>
                {editing ? t("common.done") : t("common.edit")}
              </Text>
            </Pressable>
          </View>
        ) : (
          <>
            <FestitaWordmark onDark />
            <Text style={styles.stageSub}>{t("profile.signInPromptMobile")}</Text>
          </>
        )}
      </View>

      {/* Floating Porcelain Canvas (rounded top & bottom over Pine-Teal stage) */}
      <View style={styles.body}>
        {!user ? (
          <KeyboardFormScrollView contentContainerStyle={styles.content}>
            <TicketCard style={{ gap: 10 }}>
              <Text style={styles.heading}>
                {mode === "signin" ? t("auth.signInTab") : t("auth.registerTab")}
              </Text>
              {mode === "register" && (
                <Input
                  placeholder={t("auth.nameLabel")}
                  value={displayName}
                  onChangeText={setDisplayName}
                />
              )}
              <Input
                autoCapitalize="none"
                keyboardType="email-address"
                placeholder={t("auth.emailLabel")}
                value={email}
                onChangeText={setEmail}
              />
              <Input
                secureTextEntry
                placeholder={t("auth.passwordLabel")}
                value={password}
                onChangeText={setPassword}
              />
              {mode === "signin" ? (
                <Pressable
                  onPress={() =>
                    router.push({ pathname: "/forgot-password", params: email.trim() ? { email: email.trim() } : {} })
                  }
                  accessibilityRole="link"
                  hitSlop={8}
                  style={{ alignSelf: "flex-end" }}
                >
                  <Text style={styles.forgotLink}>{t("account.forgotPasswordLink")}</Text>
                </Pressable>
              ) : null}
              {mode === "register" ? (
                <Text style={styles.consent}>
                  <Trans
                    i18nKey="safety.consent"
                    components={{
                      terms: (
                        <Text
                          style={styles.consentLink}
                          accessibilityRole="link"
                          onPress={() => void Linking.openURL(`${resolveMobileWebUrl()}/termos`)}
                        />
                      ),
                      privacy: (
                        <Text
                          style={styles.consentLink}
                          accessibilityRole="link"
                          onPress={() => void Linking.openURL(`${resolveMobileWebUrl()}/privacidade`)}
                        />
                      ),
                    }}
                  />
                </Text>
              ) : null}
              <Button
                label={mode === "signin" ? t("auth.signInBtn") : t("auth.createAccountBtn")}
                disabled={busy}
                onPress={() => void handleAuth()}
              />
              <Button
                label={mode === "signin" ? t("auth.needAccount") : t("auth.haveAccount")}
                variant="secondary"
                compact
                onPress={() => setMode((m) => (m === "signin" ? "register" : "signin"))}
              />
              <TicketDivider />
              <Button
                label={t("auth.demoBtn")}
                variant="outline"
                disabled={busy}
                onPress={() => void handleDemo()}
              />
            </TicketCard>

            <View style={styles.settingsCard}>
              {languageSwitchRow}
              <View style={styles.divider} />
              {distanceUnitSwitchRow}
              <View style={styles.divider} />
              {helpContactRow}
            </View>
          </KeyboardFormScrollView>
        ) : (
          <KeyboardFormScrollView contentContainerStyle={styles.content}>
            <MobileVerifyEmailBanner />
            {/* Bio + Activity Metrics */}
            <View style={styles.identityCard}>
              {editing ? (
                <View style={{ gap: 10 }}>
                  <View style={styles.field}>
                    <Text style={styles.fieldLabel}>{t("profile.displayNameLabel")}</Text>
                    <Input
                      value={editName}
                      onChangeText={setEditName}
                      placeholder={t("profile.displayNamePlaceholder")}
                    />
                  </View>
                  <View style={styles.field}>
                    <Text style={styles.fieldLabel}>{t("profile.homeCityLabel")}</Text>
                    <MobileHomeLocationPicker
                      value={editCity}
                      onChangeText={(next) => {
                        setEditCity(next);
                        setEditHome(null);
                      }}
                      onSelect={(place) => {
                        setEditCity(place.label);
                        setEditHome(place);
                      }}
                      onClear={() => setEditHome(null)}
                      placeholder={t("profile.homeCityPlaceholder")}
                    />
                    <Text style={styles.fieldHint}>{t("profile.homeCityHint")}</Text>
                  </View>
                  <View style={styles.field}>
                    <Text style={styles.fieldLabel}>{t("profile.bioLabel")}</Text>
                    <Input
                      multiline
                      numberOfLines={3}
                      value={editBio}
                      onChangeText={setEditBio}
                      placeholder={t("profile.bioPlaceholder")}
                      style={{ minHeight: 72, textAlignVertical: "top" }}
                    />
                  </View>
                  <Button
                    label={savingProfile ? t("common.saving") : t("common.saveChanges")}
                    disabled={savingProfile}
                    onPress={() => void handleSaveProfile()}
                  />
                </View>
              ) : (
                <>
                  <Text style={styles.bio}>{user.bio || t("profile.bioEmpty")}</Text>
                  <View style={styles.metricsRow}>
                    <Pressable
                      onPress={() => router.push("/my-events")}
                      style={styles.metricTile}
                    >
                      <Text style={styles.metricNum}>{goingCount}</Text>
                      <Text style={styles.metricLabel}>{t("profile.goingStat")}</Text>
                    </Pressable>
                    <Pressable
                      onPress={() => router.push("/my-events")}
                      style={styles.metricTile}
                    >
                      <Text style={styles.metricNum}>{hostingCount}</Text>
                      <Text style={styles.metricLabel}>{t("profile.hostingStat")}</Text>
                    </Pressable>
                    <View style={styles.metricTile}>
                      <Text style={styles.metricNum}>{pastCount}</Text>
                      <Text style={styles.metricLabel}>{t("profile.attendedStat")}</Text>
                    </View>
                  </View>
                  <Button
                    label={t("tickets.myTickets")}
                    variant="outline"
                    compact
                    icon={<Ticket size={14} color={C.ink} />}
                    onPress={() => router.push("/tickets")}
                  />
                </>
              )}
            </View>

            {/* My Created & Co-hosted Events Section */}
            <View style={styles.section}>
              <View style={styles.sectionHeaderRow}>
                <View style={{ flex: 1 }}>
                  <Text style={styles.sectionTitle}>{t("manage.myEventsTitle")}</Text>
                  <Text style={styles.sectionSub}>{t("manage.myEventsSub")}</Text>
                </View>
                <Pressable
                  onPress={() => router.push("/create")}
                  style={styles.createMiniBtn}
                >
                  <Plus size={13} color="#FFFFFF" />
                  <Text style={styles.createMiniText}>{t("common.create")}</Text>
                </Pressable>
              </View>

              {hostingEvents.length === 0 ? (
                <View style={styles.emptyHostedCard}>
                  <Text style={styles.settingTitle}>{t("manage.myEventsEmptyTitle")}</Text>
                  <Text style={styles.settingSub}>{t("manage.myEventsEmptySub")}</Text>
                  <View style={{ marginTop: 8 }}>
                    <Button
                      label={t("common.createEvent")}
                      compact
                      icon={<Plus size={14} color="#FFFFFF" />}
                      onPress={() => router.push("/create")}
                    />
                  </View>
                </View>
              ) : (
                <View style={styles.settingsCard}>
                  {hostingEvents.map((evt, idx) => {
                    const isPast = new Date(evt.startsAt).getTime() < Date.now() - 3 * 3600 * 1000;
                    const isPrimaryHost = evt.host.id === user.id;
                    return (
                      <React.Fragment key={evt.id}>
                        {idx > 0 && <View style={styles.fullDivider} />}
                        <Pressable
                          onPress={() =>
                            router.push({ pathname: "/event/[slug]", params: { slug: evt.slug } })
                          }
                          style={styles.hostedRow}
                        >
                          <View style={styles.hostedThumb}>
                            <EventPosterArt
                              coverUrl={evt.coverUrl}
                              coverPreset={evt.coverPreset}
                              height={54}
                            />
                          </View>
                          <View style={{ flex: 1, gap: 3 }}>
                            <View style={styles.hostedMetaTop}>
                              <Text style={styles.hostedDate}>
                                {t("common.atTime", {
                                  date: formatShortDate(evt.startsAt, activeLocale),
                                  time: formatTime24(evt.startsAt, activeLocale),
                                })}
                              </Text>
                              {evt.status === "cancelled" ? (
                                <Badge label={t("manage.statusCancelled")} tone="danger" />
                              ) : isPast ? (
                                <Badge label={t("manage.statusPast")} tone="neutral" />
                              ) : (
                                <Badge
                                  label={
                                    isPrimaryHost ? t("manage.roleHost") : t("manage.roleCohost")
                                  }
                                  tone="going"
                                />
                              )}
                            </View>
                            <Text style={styles.settingTitle} numberOfLines={1}>
                              {evt.title}
                            </Text>
                            <Text style={styles.settingSub} numberOfLines={1}>
                              {evt.neighborhood},{" "}
                              {t("common.goingCount", { count: evt.goingCount })}
                            </Text>
                          </View>
                          <Pressable
                            onPress={(e) => {
                              e.stopPropagation();
                              router.push({
                                pathname: "/manage/[slug]",
                                params: { slug: evt.slug },
                              });
                            }}
                            style={styles.manageEventPill}
                            accessibilityLabel={t("manage.manageEvent")}
                          >
                            <SlidersHorizontal size={12} color="#FFFFFF" />
                            <Text style={styles.manageEventPillText}>{t("manage.button")}</Text>
                          </Pressable>
                        </Pressable>
                      </React.Fragment>
                    );
                  })}
                </View>
              )}
            </View>

            {/* Interests & Recommendation Taste Profile */}
            <View style={styles.section}>
              <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
                <Sparkles size={15} color={C.fiesta} />
                <Text style={styles.sectionTitle}>{t("interests.sectionTitle")}</Text>
              </View>
              <View style={styles.interestsCard}>
                <Text style={styles.settingSub}>{t("interests.sectionSub")}</Text>
                <View style={styles.interestChipWrap}>
                  {EVENT_CATEGORIES.map((cat) => {
                    const selected = interestProfile?.explicitCategories.includes(cat) ?? false;
                    return (
                      <Pressable
                        key={cat}
                        disabled={savingInterests}
                        onPress={() => void toggleInterestCategory(cat)}
                        style={[styles.interestChip, selected && styles.interestChipActive]}
                      >
                        {selected && <Check size={12} color="#FFFFFF" />}
                        <Text
                          style={[
                            styles.interestChipText,
                            selected && styles.interestChipTextActive,
                          ]}
                        >
                          {t(`categories.${cat}`)}
                        </Text>
                      </Pressable>
                    );
                  })}
                </View>

                <Text style={[styles.settingTitle, { marginTop: 4 }]}>
                  {t("interests.timeSlotTitle")}
                </Text>
                <View style={styles.interestChipWrap}>
                  {PREFERRED_TIME_SLOTS.map((slot) => {
                    const selected = interestProfile?.explicitTimeSlots.includes(slot) ?? false;
                    const slotKey =
                      slot === "weekday_day"
                        ? "interests.slotWeekdayDay"
                        : slot === "weekday_evening"
                          ? "interests.slotWeekdayEvening"
                          : slot === "weekend_day"
                            ? "interests.slotWeekendDay"
                            : "interests.slotWeekendNight";
                    return (
                      <Pressable
                        key={slot}
                        disabled={savingInterests}
                        onPress={() => void toggleTimeSlot(slot)}
                        style={[styles.interestChip, selected && styles.interestSlotActive]}
                      >
                        <Text
                          style={[
                            styles.interestChipText,
                            selected && styles.interestChipTextActive,
                          ]}
                        >
                          {t(slotKey as never)}
                        </Text>
                      </Pressable>
                    );
                  })}
                </View>

                <View style={styles.learnedBox}>
                  <Text style={styles.learnedHeading}>{t("interests.learnedLabel")}</Text>
                  {interestProfile && interestProfile.topCategories.length > 0 ? (
                    <View style={styles.interestChipWrap}>
                      {interestProfile.topCategories.map((cat) => (
                        <Badge
                          key={cat}
                          label={`${t(`categories.${cat}`)} · ${Math.round((interestProfile.categoryScores[cat] ?? 0) * 100)}%`}
                          tone="marigold"
                        />
                      ))}
                    </View>
                  ) : (
                    <Text style={styles.settingSub}>{t("interests.learnedEmpty")}</Text>
                  )}
                </View>
              </View>
            </View>

            {/* Settings Section */}
            <View style={styles.section}>
              <Text style={styles.sectionTitle}>{t("profile.settingsTitle")}</Text>
              <View style={styles.settingsCard}>
                {languageSwitchRow}

                <View style={styles.divider} />

                {distanceUnitSwitchRow}

                <View style={styles.divider} />

                <View style={styles.settingRow}>
                  <View style={[styles.settingIcon, { backgroundColor: C.verdigrisTint }]}>
                    <Bell size={16} color={C.verdigrisDeep} />
                  </View>
                  <View style={{ flex: 1 }}>
                    <Text style={styles.settingTitle}>{t("profile.remindersTitle")}</Text>
                    <Text style={styles.settingSub}>{t("profile.remindersSub")}</Text>
                  </View>
                  <Switch
                    value={eventReminders}
                    onValueChange={setEventReminders}
                    trackColor={{ false: C.hairline, true: C.fiesta }}
                  />
                </View>

                <View style={styles.divider} />

                <View style={styles.settingRow}>
                  <View style={[styles.settingIcon, { backgroundColor: C.marigoldTint }]}>
                    <Users size={16} color={C.marigoldInk} />
                  </View>
                  <View style={{ flex: 1 }}>
                    <Text style={styles.settingTitle}>{t("profile.friendAlertsTitle")}</Text>
                    <Text style={styles.settingSub}>{t("profile.friendAlertsSub")}</Text>
                  </View>
                  <Switch
                    value={friendAlerts}
                    onValueChange={setFriendAlerts}
                    trackColor={{ false: C.hairline, true: C.fiesta }}
                  />
                </View>

                <View style={styles.divider} />

                <Pressable
                  onPress={() =>
                    setDefaultPrivacyIdx((i) => (i + 1) % VISIBILITY_KEYS.length)
                  }
                  style={styles.settingRow}
                >
                  <View style={[styles.settingIcon, { backgroundColor: C.surfaceMuted }]}>
                    <Eye size={16} color={C.ink} />
                  </View>
                  <View style={{ flex: 1 }}>
                    <Text style={styles.settingTitle}>{t("profile.defaultVisibilityTitle")}</Text>
                    <Text style={styles.settingSub}>{t("profile.defaultVisibilitySubMobile")}</Text>
                  </View>
                  <Text style={styles.settingValue}>
                    {t(`visibility.${VISIBILITY_KEYS[defaultPrivacyIdx]}`)}
                  </Text>
                </Pressable>

                {scheduleQuery.data?.webcalUrl && (
                  <>
                    <View style={styles.divider} />
                    <Pressable
                      onPress={() => {
                        track("calendar_added", { channel: "webcal" });
                        void Linking.openURL(scheduleQuery.data!.webcalUrl);
                      }}
                      style={styles.settingRow}
                    >
                      <View style={[styles.settingIcon, { backgroundColor: "#E0F2FE" }]}>
                        <CalendarDays size={16} color="#0369A1" />
                      </View>
                      <View style={{ flex: 1 }}>
                        <Text style={styles.settingTitle}>{t("profile.syncCalendarTitle")}</Text>
                        <Text style={styles.settingSub}>{t("profile.syncCalendarSub")}</Text>
                      </View>
                      <ChevronRight size={17} color={C.graphite} />
                    </Pressable>
                  </>
                )}
              </View>
            </View>

            <View style={styles.section}>
              <MobileBlockedUsers />
            </View>

            {/* Account Section */}
            <View style={styles.section}>
              <Text style={styles.sectionTitle}>{t("profile.accountTitle")}</Text>
              <View style={styles.settingsCard}>
                {helpContactRow}

                <View style={styles.divider} />

                <View style={styles.settingRow}>
                  <View style={[styles.settingIcon, { backgroundColor: C.surfaceMuted }]}>
                    <ShieldCheck size={16} color={C.ink} />
                  </View>
                  <View style={{ flex: 1 }}>
                    <Text style={styles.settingTitle}>{user.email}</Text>
                  </View>
                </View>

                <View style={styles.divider} />

                <Pressable
                  onPress={() => void logout()}
                  style={styles.settingRow}
                >
                  <View style={[styles.settingIcon, { backgroundColor: "#FEE2E2" }]}>
                    <LogOut size={16} color={C.crimson} />
                  </View>
                  <View style={{ flex: 1 }}>
                    <Text style={[styles.settingTitle, { color: C.crimson }]}>
                      {t("common.signOut")}
                    </Text>
                    <Text style={styles.settingSub}>{t("profile.signOutMobileSub")}</Text>
                  </View>
                </Pressable>
              </View>
            </View>

            <MobileDeleteAccountSection />
          </KeyboardFormScrollView>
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
    gap: 13,
  },
  avatarTap: { position: "relative" },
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
  editPill: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: festitaRadii.pill,
    backgroundColor: "rgba(248, 246, 241, 0.12)",
    borderWidth: 1,
    borderColor: "rgba(248, 246, 241, 0.18)",
  },
  editPillText: { fontSize: 12, fontWeight: "700", color: C.stageInk },
  stageTitle: { fontSize: 22, fontWeight: "800", color: C.stageInk, letterSpacing: -0.5 },
  stageSub: { fontSize: 13, fontWeight: "600", color: C.stageMuted, marginTop: 3 },
  body: {
    flex: 1,
    backgroundColor: C.canvas,
    borderRadius: 26,
    overflow: "hidden",
  },
  content: { padding: 16, gap: 18, paddingBottom: 28 },
  heading: { fontSize: 22, fontWeight: "800", color: C.ink },
  forgotLink: { fontSize: 13, fontWeight: "700", color: C.fiesta },
  identityCard: {
    backgroundColor: C.surface,
    borderRadius: festitaRadii.ticket,
    borderWidth: 1,
    borderColor: C.hairline,
    padding: 16,
    gap: 14,
  },
  bio: { fontSize: 14, lineHeight: 20, color: C.ink },
  metricsRow: { flexDirection: "row", gap: 10 },
  metricTile: {
    flex: 1,
    backgroundColor: C.canvas,
    borderRadius: festitaRadii.poster,
    borderWidth: 1,
    borderColor: C.hairline,
    paddingVertical: 12,
    alignItems: "center",
    gap: 2,
  },
  metricNum: { fontSize: 20, fontWeight: "800", color: C.ink },
  metricLabel: { fontSize: 12, fontWeight: "600", color: C.graphite },
  field: { gap: 5 },
  fieldHint: { fontSize: 12, color: C.graphite, lineHeight: 16 },
  fieldLabel: { fontSize: 12, fontWeight: "700", color: C.ink },
  section: { gap: 8 },
  sectionHeaderRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 10,
    paddingHorizontal: 2,
  },
  sectionTitle: { fontSize: 15, fontWeight: "800", color: C.ink, paddingHorizontal: 2 },
  sectionSub: { fontSize: 12, color: C.graphite, paddingHorizontal: 2, marginTop: 1 },
  createMiniBtn: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    paddingHorizontal: 11,
    paddingVertical: 6,
    borderRadius: festitaRadii.pill,
    backgroundColor: C.fiesta,
  },
  createMiniText: { fontSize: 12, fontWeight: "700", color: "#FFFFFF" },
  emptyHostedCard: {
    backgroundColor: C.surface,
    borderRadius: festitaRadii.poster,
    borderWidth: 1,
    borderColor: C.hairline,
    padding: 16,
    gap: 4,
  },
  hostedRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 11,
    padding: 12,
  },
  hostedThumb: {
    width: 68,
    height: 54,
    borderRadius: 10,
    overflow: "hidden",
    borderWidth: 1,
    borderColor: C.hairline,
  },
  hostedMetaTop: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    flexWrap: "wrap",
  },
  hostedDate: { fontSize: 11, fontWeight: "700", color: C.fiesta },
  manageEventPill: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    paddingHorizontal: 11,
    paddingVertical: 7,
    borderRadius: festitaRadii.pill,
    backgroundColor: C.stage,
  },
  manageEventPillText: { fontSize: 11, fontWeight: "700", color: "#FFFFFF" },
  fullDivider: { height: 1, backgroundColor: C.hairline },
  consent: { fontSize: 12.5, lineHeight: 18, color: C.graphite },
  consentLink: { color: C.ink, fontWeight: "700", textDecorationLine: "underline" },
  settingsCard: {
    backgroundColor: C.surface,
    borderRadius: festitaRadii.poster,
    borderWidth: 1,
    borderColor: C.hairline,
    overflow: "hidden",
  },
  settingRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    paddingHorizontal: 14,
    paddingVertical: 13,
  },
  settingIcon: {
    width: 34,
    height: 34,
    borderRadius: 10,
    alignItems: "center",
    justifyContent: "center",
  },
  settingTitle: { fontSize: 14, fontWeight: "700", color: C.ink },
  settingSub: { fontSize: 12, color: C.graphite, marginTop: 1 },
  settingValue: { fontSize: 12, fontWeight: "700", color: C.fiesta },
  langPillWrap: {
    flexDirection: "row",
    backgroundColor: C.surfaceMuted,
    borderRadius: festitaRadii.pill,
    borderWidth: 1,
    borderColor: C.hairline,
    padding: 2,
  },
  langBtn: {
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: festitaRadii.pill,
  },
  langBtnActive: {
    backgroundColor: C.stage,
  },
  langText: {
    fontSize: 11,
    fontWeight: "700",
    color: C.graphite,
  },
  langTextActive: {
    color: C.stageInk,
  },
  divider: { height: 1, backgroundColor: C.hairline, marginLeft: 60 },
  interestsCard: {
    backgroundColor: C.surface,
    borderRadius: festitaRadii.poster,
    borderWidth: 1,
    borderColor: C.hairline,
    padding: 14,
    gap: 10,
  },
  interestChipWrap: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 7,
  },
  interestChip: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: festitaRadii.pill,
    borderWidth: 1,
    borderColor: C.hairline,
    backgroundColor: C.canvas,
  },
  interestChipActive: {
    backgroundColor: C.fiesta,
    borderColor: C.fiesta,
  },
  interestSlotActive: {
    backgroundColor: C.stage,
    borderColor: C.stage,
  },
  interestChipText: {
    fontSize: 12,
    fontWeight: "700",
    color: C.ink,
  },
  interestChipTextActive: {
    color: "#FFFFFF",
  },
  learnedBox: {
    borderTopWidth: 1,
    borderTopColor: C.hairline,
    paddingTop: 10,
    gap: 6,
  },
  learnedHeading: {
    fontSize: 11,
    fontWeight: "800",
    textTransform: "uppercase",
    letterSpacing: 0.6,
    color: C.graphite,
  },
});
