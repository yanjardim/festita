import * as React from "react";
import {
  ActivityIndicator,
  Alert,
  FlatList,
  Pressable,
  RefreshControl,
  StyleSheet,
  Text,
  View,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { useRouter } from "expo-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowLeft, Check, CheckCheck, Sparkles } from "lucide-react-native";
import type { NotificationDto } from "@festita/shared";
import { festitaColors } from "@festita/design-tokens";
import { formatChatTime, normalizeLocale, useTranslation } from "@festita/i18n";
import { mobileApi, useMobileAuth } from "@/lib/auth";
import { UserAvatar } from "@/components/ui/UserAvatar";
import { MobileCommunityPennant } from "@/components/communities/MobileCommunityPennant";
import { MOBILE_NOTIFICATIONS_KEY } from "@/components/communities/MobileNotificationBell";

const C = festitaColors.light;

export default function NotificationsScreen() {
  const { t, i18n } = useTranslation();
  const locale = normalizeLocale(i18n.language);
  const router = useRouter();
  const queryClient = useQueryClient();
  const { user } = useMobileAuth();

  const { data, isLoading, isRefetching, refetch } = useQuery({
    queryKey: MOBILE_NOTIFICATIONS_KEY,
    queryFn: () => mobileApi.listNotifications({ limit: 50 }),
    enabled: Boolean(user),
  });

  const markReadMutation = useMutation({
    mutationFn: (id: string) => mobileApi.markNotificationRead(id),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: MOBILE_NOTIFICATIONS_KEY });
    },
  });

  const markAllMutation = useMutation({
    mutationFn: () => mobileApi.markAllNotificationsRead(),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: MOBILE_NOTIFICATIONS_KEY });
    },
  });

  const respondInviteMutation = useMutation({
    mutationFn: async (input: { inviteId: string; action: "accept" | "decline"; notificationId: string }) => {
      const res = await mobileApi.respondCommunityDirectInvite(input.inviteId, input.action);
      await mobileApi.markNotificationRead(input.notificationId);
      return { ...res, action: input.action };
    },
    onSuccess: (res) => {
      void queryClient.invalidateQueries({ queryKey: MOBILE_NOTIFICATIONS_KEY });
      void queryClient.invalidateQueries({ queryKey: ["mobile-my-communities"] });
      if (res.action === "accept" && res.communitySlug) {
        router.push({ pathname: "/community/[slug]" as never, params: { slug: res.communitySlug } as never });
      }
    },
    onError: (err) => {
      Alert.alert(t("common.tryAgain"), err instanceof Error ? err.message : t("common.tryAgain"));
    },
  });

  const handlePress = (item: NotificationDto) => {
    if (!item.readAt) markReadMutation.mutate(item.id);
    const [rawPath] = item.linkPath.split("?");
    if (rawPath?.startsWith("/c/")) {
      const slug = rawPath.slice(3).split("/")[0]!;
      router.push({ pathname: "/community/[slug]" as never, params: { slug } as never });
    } else if (rawPath?.startsWith("/e/")) {
      const slug = rawPath.slice(3).split("/")[0]!;
      router.push({ pathname: "/event/[slug]", params: { slug } });
    }
  };

  const notifications = data?.notifications ?? [];
  const unreadCount = data?.unreadCount ?? 0;

  return (
    <SafeAreaView style={styles.root} edges={["top"]}>
      <View style={styles.header}>
        <Pressable onPress={() => router.back()} style={styles.backBtn} hitSlop={8}>
          <ArrowLeft size={20} color={C.stageInk} />
        </Pressable>
        <Text style={styles.headerTitle}>{t("notifications.title")}</Text>
        {unreadCount > 0 ? (
          <Pressable
            onPress={() => markAllMutation.mutate()}
            disabled={markAllMutation.isPending}
            style={styles.markAllBtn}
          >
            <CheckCheck size={16} color={C.marigold} />
            <Text style={styles.markAllText}>{t("notifications.markAllRead")}</Text>
          </Pressable>
        ) : (
          <View style={{ width: 36 }} />
        )}
      </View>

      <View style={styles.sheet}>
        {isLoading ? (
          <View style={styles.center}>
            <ActivityIndicator color={C.fiesta} />
          </View>
        ) : (
          <FlatList
            data={notifications}
            keyExtractor={(item) => item.id}
            refreshControl={<RefreshControl refreshing={isRefetching} onRefresh={() => void refetch()} tintColor={C.fiesta} />}
            ListEmptyComponent={
              <View style={styles.empty}>
                <View style={styles.emptyIcon}>
                  <Sparkles size={20} color={C.graphite} />
                </View>
                <Text style={styles.emptyTitle}>{t("notifications.empty")}</Text>
                <Text style={styles.emptySub}>{t("notifications.emptySub")}</Text>
              </View>
            }
            renderItem={({ item }) => {
              const isUnread = !item.readAt;
              const inviteId =
                item.type === "community_invite" &&
                item.metadata &&
                typeof item.metadata.inviteId === "string"
                  ? item.metadata.inviteId
                  : null;
              return (
                <View style={[styles.rowWrap, isUnread && styles.rowUnread]}>
                  <Pressable style={styles.row} onPress={() => handlePress(item)}>
                    <View style={styles.avatarWrap}>
                      {item.community ? (
                        <MobileCommunityPennant
                          name={item.community.name}
                          accent={item.community.accent}
                          avatarUrl={item.community.avatarUrl}
                          size="sm"
                        />
                      ) : (
                        <UserAvatar
                          name={item.actor?.displayName ?? "Festita"}
                          avatarUrl={item.actor?.avatarUrl}
                          size={30}
                        />
                      )}
                    </View>
                    <View style={{ flex: 1 }}>
                      <View style={styles.titleLine}>
                        <Text style={styles.title} numberOfLines={2}>
                          {item.title}
                        </Text>
                        {isUnread && <View style={styles.dot} />}
                      </View>
                      {item.body ? (
                        <Text style={styles.body} numberOfLines={2}>
                          {item.body}
                        </Text>
                      ) : null}
                      <Text style={styles.time}>{formatChatTime(item.createdAt, locale)}</Text>
                    </View>
                  </Pressable>
                  {inviteId && isUnread && (
                    <View style={styles.inviteActions}>
                      <Pressable
                        style={styles.acceptBtn}
                        onPress={() =>
                          respondInviteMutation.mutate({
                            inviteId,
                            action: "accept",
                            notificationId: item.id,
                          })
                        }
                      >
                        <Check size={14} color="#FFF" />
                        <Text style={styles.acceptText}>{t("communities.actions.acceptInvite")}</Text>
                      </Pressable>
                      <Pressable
                        style={styles.declineBtn}
                        onPress={() =>
                          respondInviteMutation.mutate({
                            inviteId,
                            action: "decline",
                            notificationId: item.id,
                          })
                        }
                      >
                        <Text style={styles.declineText}>{t("communities.actions.declineInvite")}</Text>
                      </Pressable>
                    </View>
                  )}
                </View>
              );
            }}
          />
        )}
      </View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: C.stage },
  header: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 16,
    paddingVertical: 12,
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
  headerTitle: { flex: 1, color: C.stageInk, fontSize: 18, fontWeight: "800" },
  markAllBtn: { flexDirection: "row", alignItems: "center", gap: 4 },
  markAllText: { color: C.marigold, fontSize: 12, fontWeight: "700" },
  sheet: {
    flex: 1,
    backgroundColor: C.canvas,
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    overflow: "hidden",
  },
  center: { flex: 1, alignItems: "center", justifyContent: "center" },
  empty: { padding: 40, alignItems: "center" },
  emptyIcon: {
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: C.surfaceMuted,
    alignItems: "center",
    justifyContent: "center",
    marginBottom: 12,
  },
  emptyTitle: { fontSize: 16, fontWeight: "800", color: C.ink },
  emptySub: { fontSize: 13, color: C.graphite, textAlign: "center", marginTop: 6 },
  rowWrap: {
    borderBottomWidth: 1,
    borderBottomColor: C.hairline,
    paddingHorizontal: 16,
    paddingVertical: 14,
  },
  rowUnread: { backgroundColor: C.fiestaTint },
  row: { flexDirection: "row", alignItems: "flex-start", gap: 12 },
  avatarWrap: { paddingTop: 2 },
  titleLine: { flexDirection: "row", alignItems: "flex-start", justifyContent: "space-between", gap: 8 },
  title: { flex: 1, fontSize: 14, fontWeight: "700", color: C.ink },
  dot: { width: 8, height: 8, borderRadius: 4, backgroundColor: C.fiesta, marginTop: 5 },
  body: { fontSize: 13, color: C.graphite, marginTop: 3 },
  time: { fontSize: 11, color: C.graphite, marginTop: 4 },
  inviteActions: { flexDirection: "row", gap: 8, marginTop: 10, paddingLeft: 38 },
  acceptBtn: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    backgroundColor: C.fiesta,
    paddingHorizontal: 14,
    paddingVertical: 7,
    borderRadius: 999,
  },
  acceptText: { color: "#FFF", fontSize: 12, fontWeight: "800" },
  declineBtn: {
    borderWidth: 1,
    borderColor: C.hairline,
    backgroundColor: C.surface,
    paddingHorizontal: 14,
    paddingVertical: 7,
    borderRadius: 999,
  },
  declineText: { color: C.ink, fontSize: 12, fontWeight: "700" },
});
