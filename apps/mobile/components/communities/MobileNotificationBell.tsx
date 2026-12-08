import * as React from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";
import { useRouter } from "expo-router";
import { useQuery } from "@tanstack/react-query";
import { Bell } from "lucide-react-native";
import { festitaColors } from "@festita/design-tokens";
import { useTranslation } from "@festita/i18n";
import { mobileApi, useMobileAuth } from "@/lib/auth";

const C = festitaColors.light;

export const MOBILE_NOTIFICATIONS_KEY = ["mobile-notifications"] as const;

export function MobileNotificationBell({ onDark = true }: { onDark?: boolean }) {
  const { t } = useTranslation();
  const { user } = useMobileAuth();
  const router = useRouter();

  const { data } = useQuery({
    queryKey: MOBILE_NOTIFICATIONS_KEY,
    queryFn: () => mobileApi.listNotifications({ limit: 35 }),
    enabled: Boolean(user),
    refetchInterval: 25_000,
  });

  if (!user) return null;
  const unread = data?.unreadCount ?? 0;

  return (
    <Pressable
      onPress={() => router.push("/notifications" as never)}
      accessibilityRole="button"
      accessibilityLabel={t("notifications.unreadLabel", { count: unread })}
      style={[
        styles.btn,
        onDark
          ? { borderColor: "rgba(248,246,241,0.2)", backgroundColor: "rgba(248,246,241,0.08)" }
          : { borderColor: C.hairline, backgroundColor: C.surface },
      ]}
    >
      <Bell size={18} color={onDark ? C.stageInk : C.ink} />
      {unread > 0 && (
        <View style={[styles.badge, { borderColor: onDark ? C.stage : C.canvas }]}>
          <Text style={styles.badgeText}>{unread > 99 ? "99+" : unread}</Text>
        </View>
      )}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  btn: {
    width: 38,
    height: 38,
    borderRadius: 19,
    borderWidth: 1,
    alignItems: "center",
    justifyContent: "center",
  },
  badge: {
    position: "absolute",
    top: -3,
    right: -3,
    minWidth: 18,
    height: 18,
    borderRadius: 9,
    backgroundColor: C.fiesta,
    borderWidth: 2,
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: 4,
  },
  badgeText: {
    color: "#FFFFFF",
    fontSize: 10,
    fontWeight: "800",
  },
});
