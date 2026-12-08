import * as React from "react";
import {
  ActivityIndicator,
  Alert,
  FlatList,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { useRouter } from "expo-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Check, Lock, Plus, Search, Users, X } from "lucide-react-native";
import Svg, { Path } from "react-native-svg";
import { EVENT_CATEGORIES, type CommunityCardDto, type EventCategory } from "@festita/shared";
import { festitaColors, getCommunityAccent } from "@festita/design-tokens";
import { formatShortDate, formatTime24, normalizeLocale, useTranslation } from "@festita/i18n";
import { mobileApi, useMobileAuth } from "@/lib/auth";
import { MobileCommunityPennant } from "@/components/communities/MobileCommunityPennant";
import { MobileNotificationBell } from "@/components/communities/MobileNotificationBell";

const C = festitaColors.light;

export default function CommunitiesTabScreen() {
  const { t, i18n } = useTranslation();
  const locale = normalizeLocale(i18n.language);
  const router = useRouter();
  const queryClient = useQueryClient();
  const { user } = useMobileAuth();

  const [search, setSearch] = React.useState("");
  const [category, setCategory] = React.useState<EventCategory | undefined>(undefined);

  const directoryQuery = useQuery({
    queryKey: ["mobile-communities-dir", search.trim(), category ?? ""],
    queryFn: ({ signal }) =>
      mobileApi.listCommunities(
        { q: search.trim() || undefined, category, limit: 50 },
        { signal },
      ),
  });

  const myQuery = useQuery({
    queryKey: ["mobile-my-communities", user?.id],
    queryFn: ({ signal }) => mobileApi.listMyCommunities({ signal }),
    enabled: Boolean(user),
  });

  const respondInviteMutation = useMutation({
    mutationFn: ({ id, action }: { id: string; action: "accept" | "decline" }) =>
      mobileApi.respondCommunityDirectInvite(id, action),
    onSuccess: (res, vars) => {
      void queryClient.invalidateQueries({ queryKey: ["mobile-my-communities"] });
      if (vars.action === "accept" && res.communitySlug) {
        router.push({ pathname: "/community/[slug]" as never, params: { slug: res.communitySlug } as never });
      }
    },
    onError: (err) => Alert.alert(t("common.tryAgain"), err instanceof Error ? err.message : t("common.tryAgain")),
  });

  const communities = directoryQuery.data?.communities ?? [];
  const myCommunities = myQuery.data?.communities ?? [];
  const pendingInvites = myQuery.data?.pendingInvites ?? [];

  const openCommunity = (slug: string) => {
    router.push({ pathname: "/community/[slug]" as never, params: { slug } as never });
  };

  const openCreate = () => {
    if (!user) {
      router.push("/(tabs)/profile");
      return;
    }
    router.push("/community/create" as never);
  };

  const renderHeader = () => (
    <View>
      {/* Pending Direct Invites */}
      {pendingInvites.length > 0 && (
        <View style={styles.invitesBox}>
          <Text style={styles.sectionLabel}>{t("communities.invites.pendingInvites")}</Text>
          {pendingInvites.map((inv) => (
            <View key={inv.id} style={styles.inviteCard}>
              <MobileCommunityPennant
                name={inv.community.name}
                accent={inv.community.accent}
                avatarUrl={inv.community.avatarUrl}
                size="sm"
              />
              <View style={{ flex: 1, minWidth: 0 }}>
                <Text style={styles.inviteName} numberOfLines={1}>
                  {inv.community.name}
                </Text>
                <Text style={styles.inviteMeta}>@{inv.inviter.handle}</Text>
              </View>
              <Pressable
                style={styles.acceptPill}
                onPress={() => respondInviteMutation.mutate({ id: inv.id, action: "accept" })}
              >
                <Check size={14} color="#FFF" />
              </Pressable>
              <Pressable
                style={styles.declinePill}
                onPress={() => respondInviteMutation.mutate({ id: inv.id, action: "decline" })}
              >
                <X size={14} color={C.ink} />
              </Pressable>
            </View>
          ))}
        </View>
      )}

      {/* Your Communities Bunting Strip (matches mockup Phone D) */}
      <Text style={[styles.sectionLabel, { paddingHorizontal: 18, paddingTop: 14 }]}>
        {t("communities.yourCommunities")}
      </Text>
      <View style={styles.buntingWrap}>
        <View style={styles.buntingString} />
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={styles.buntingRow}
        >
          {myCommunities.map((c) => (
            <Pressable
              key={c.id}
              style={styles.buntingItem}
              onPress={() => openCommunity(c.slug)}
            >
              <View style={styles.buntingPennantWrap}>
                <MobileCommunityPennant
                  name={c.name}
                  accent={c.accent}
                  avatarUrl={c.avatarUrl}
                  size="md"
                />
                {c.hasUnread && <View style={styles.unreadDot} />}
              </View>
              <Text style={styles.buntingName} numberOfLines={2}>
                {c.name}
              </Text>
            </Pressable>
          ))}
          <Pressable style={styles.buntingItem} onPress={openCreate}>
            <View style={styles.addPennant}>
              <Svg width={50} height={64} viewBox="0 0 50 64" style={StyleSheet.absoluteFill}>
                <Path
                  d="M1 1h48v62L25 50 1 63z"
                  fill="none"
                  stroke={C.hairline}
                  strokeWidth={1.6}
                  strokeDasharray="4 4"
                />
              </Svg>
              <Plus size={18} color={C.graphite} style={{ marginBottom: 10 }} />
            </View>
            <Text style={[styles.buntingName, { color: C.graphite }]}>
              {t("communities.createShort")}
            </Text>
          </Pressable>
        </ScrollView>
      </View>

      {/* Search bar */}
      <View style={styles.searchWrap}>
        <Search size={16} color={C.graphite} />
        <TextInput
          value={search}
          onChangeText={setSearch}
          placeholder={t("communities.searchPlaceholder")}
          placeholderTextColor={C.graphite}
          style={styles.searchInput}
          returnKeyType="search"
        />
        {search.length > 0 && (
          <Pressable onPress={() => setSearch("")} hitSlop={8}>
            <X size={15} color={C.graphite} />
          </Pressable>
        )}
      </View>

      {/* Category pills */}
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={styles.catRow}
      >
        <Pressable
          onPress={() => setCategory(undefined)}
          style={[styles.catChip, !category && styles.catChipActive]}
        >
          <Text style={[styles.catText, !category && styles.catTextActive]}>
            {t("communities.allCategories")}
          </Text>
        </Pressable>
        {EVENT_CATEGORIES.map((cat) => {
          const active = category === cat;
          return (
            <Pressable
              key={cat}
              onPress={() => setCategory(active ? undefined : cat)}
              style={[styles.catChip, active && styles.catChipActive]}
            >
              <Text style={[styles.catText, active && styles.catTextActive]}>
                {t(`categories.${cat}`)}
              </Text>
            </Pressable>
          );
        })}
      </ScrollView>
    </View>
  );

  const renderRow = ({ item }: { item: CommunityCardDto }) => {
    const palette = getCommunityAccent(item.accent);
    return (
      <Pressable style={styles.dirRow} onPress={() => openCommunity(item.slug)}>
        <MobileCommunityPennant
          name={item.name}
          accent={item.accent}
          avatarUrl={item.avatarUrl}
          size="md"
        />
        <View style={{ flex: 1, minWidth: 0 }}>
          <Text style={styles.dirName} numberOfLines={1}>
            {item.name}
          </Text>
          <View style={styles.dirMetaRow}>
            {item.visibility === "approval" && (
              <View style={styles.dirMetaInline}>
                <Lock size={11} color={C.ink} />
                <Text style={[styles.dirMetaText, { color: C.ink, fontWeight: "700" }]}>
                  {t("communities.visibility.approval")}
                </Text>
              </View>
            )}
            <Text style={styles.dirMetaText} numberOfLines={1}>
              {t(`categories.${item.category}`)}
              {item.homeCity ? `, ${item.homeCity}` : ""}
            </Text>
            <View style={styles.dirMetaInline}>
              <Users size={11} color={C.graphite} />
              <Text style={styles.dirMetaText}>
                {t("communities.memberCount", { count: item.memberCount })}
              </Text>
            </View>
          </View>
          {item.nextEvent ? (
            <Text style={styles.dirNext} numberOfLines={1}>
              <Text style={{ color: C.graphite }}>{t("communities.nextPrefix")} </Text>
              <Text style={{ color: palette.ink, fontWeight: "800" }}>
                {formatShortDate(item.nextEvent.startsAt, locale)},{" "}
                {formatTime24(item.nextEvent.startsAt, locale)}
              </Text>
            </Text>
          ) : (
            <Text style={[styles.dirNext, { color: C.graphite }]}>
              {t("communities.noUpcomingEvents")}
            </Text>
          )}
        </View>
      </Pressable>
    );
  };

  return (
    <SafeAreaView style={styles.root} edges={["top"]}>
      <View style={styles.stageHeader}>
        <Text style={styles.stageTitle}>{t("communities.title")}</Text>
        <View style={styles.headerActions}>
          <MobileNotificationBell onDark />
          <Pressable style={styles.createHeaderBtn} onPress={openCreate}>
            <Plus size={16} color="#FFF" />
            <Text style={styles.createHeaderText}>{t("communities.createShort")}</Text>
          </Pressable>
        </View>
      </View>

      <View style={styles.sheet}>
        <FlatList
          data={communities}
          keyExtractor={(item) => item.id}
          ListHeaderComponent={renderHeader}
          renderItem={renderRow}
          contentContainerStyle={{ paddingBottom: 32 }}
          refreshControl={
            <RefreshControl
              refreshing={directoryQuery.isRefetching || myQuery.isRefetching}
              onRefresh={() => {
                void directoryQuery.refetch();
                if (user) void myQuery.refetch();
              }}
              tintColor={C.fiesta}
            />
          }
          ListEmptyComponent={
            directoryQuery.isLoading ? (
              <View style={styles.emptyBox}>
                <ActivityIndicator color={C.fiesta} />
              </View>
            ) : (
              <View style={styles.emptyBox}>
                <Text style={styles.emptyTitle}>{t("communities.emptyDirectory")}</Text>
                <Text style={styles.emptySub}>{t("communities.emptyDirectorySub")}</Text>
              </View>
            )
          }
        />
      </View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: C.stage },
  stageHeader: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 18,
    paddingTop: 6,
    paddingBottom: 14,
  },
  stageTitle: {
    fontSize: 28,
    fontWeight: "900",
    letterSpacing: -0.8,
    color: C.stageInk,
  },
  headerActions: { flexDirection: "row", alignItems: "center", gap: 8 },
  createHeaderBtn: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    height: 36,
    paddingHorizontal: 14,
    borderRadius: 999,
    backgroundColor: C.fiesta,
  },
  createHeaderText: { color: "#FFF", fontSize: 13, fontWeight: "800" },
  sheet: {
    flex: 1,
    backgroundColor: C.canvas,
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    overflow: "hidden",
  },
  sectionLabel: {
    fontSize: 12,
    fontWeight: "800",
    color: C.graphite,
    textTransform: "uppercase",
    letterSpacing: 0.5,
  },
  invitesBox: { paddingHorizontal: 18, paddingTop: 14, gap: 8 },
  inviteCard: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    backgroundColor: C.surface,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: C.hairline,
    padding: 10,
  },
  inviteName: { fontSize: 14, fontWeight: "800", color: C.ink },
  inviteMeta: { fontSize: 12, color: C.graphite },
  acceptPill: {
    width: 32,
    height: 32,
    borderRadius: 16,
    backgroundColor: C.fiesta,
    alignItems: "center",
    justifyContent: "center",
  },
  declinePill: {
    width: 32,
    height: 32,
    borderRadius: 16,
    backgroundColor: C.surfaceMuted,
    alignItems: "center",
    justifyContent: "center",
  },
  buntingWrap: { marginTop: 10, position: "relative" },
  buntingString: {
    position: "absolute",
    left: 0,
    right: 0,
    top: 0,
    height: 2,
    backgroundColor: C.hairline,
  },
  buntingRow: { paddingHorizontal: 18, gap: 14, paddingBottom: 14 },
  buntingItem: { width: 64, alignItems: "center", gap: 6 },
  buntingPennantWrap: { position: "relative" },
  unreadDot: {
    position: "absolute",
    top: 4,
    right: -3,
    width: 12,
    height: 12,
    borderRadius: 6,
    backgroundColor: C.fiesta,
    borderWidth: 2,
    borderColor: C.canvas,
  },
  addPennant: {
    width: 50,
    height: 64,
    alignItems: "center",
    justifyContent: "center",
    position: "relative",
  },
  buntingName: {
    fontSize: 11.5,
    fontWeight: "700",
    color: C.ink,
    textAlign: "center",
    lineHeight: 14,
  },
  searchWrap: {
    marginHorizontal: 18,
    marginTop: 4,
    height: 44,
    borderRadius: 12,
    backgroundColor: C.surface,
    borderWidth: 1,
    borderColor: C.hairline,
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: 12,
    gap: 8,
  },
  searchInput: { flex: 1, fontSize: 14, color: C.ink, paddingVertical: 0 },
  catRow: { paddingHorizontal: 18, paddingTop: 12, paddingBottom: 6, gap: 8 },
  catChip: {
    height: 32,
    paddingHorizontal: 14,
    borderRadius: 999,
    borderWidth: 1,
    borderColor: C.hairline,
    backgroundColor: C.surface,
    justifyContent: "center",
  },
  catChipActive: { backgroundColor: C.stage, borderColor: C.stage },
  catText: { fontSize: 12.5, fontWeight: "700", color: C.ink },
  catTextActive: { color: C.stageInk },
  dirRow: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: 14,
    paddingHorizontal: 18,
    paddingVertical: 15,
    borderBottomWidth: 1,
    borderBottomColor: C.hairline,
  },
  dirName: { fontSize: 17, fontWeight: "800", letterSpacing: -0.3, color: C.ink },
  dirMetaRow: { flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: 10, marginTop: 3 },
  dirMetaInline: { flexDirection: "row", alignItems: "center", gap: 4 },
  dirMetaText: { fontSize: 12.5, color: C.graphite, fontWeight: "500" },
  dirNext: { fontSize: 12.5, fontWeight: "600", color: C.ink, marginTop: 5 },
  emptyBox: { padding: 36, alignItems: "center" },
  emptyTitle: { fontSize: 15, fontWeight: "800", color: C.ink, textAlign: "center" },
  emptySub: { fontSize: 13, color: C.graphite, textAlign: "center", marginTop: 6 },
});
