import * as React from "react";
import { Image, StyleSheet, Text, View } from "react-native";
import { festitaColors } from "@festita/design-tokens";
import { resolveMobileMediaUrl } from "@/lib/config";

const C = festitaColors.light;

function getInitials(name: string): string {
  return name
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((p) => p[0]?.toUpperCase() ?? "")
    .join("");
}

export interface UserAvatarProps {
  name: string;
  avatarUrl?: string | null;
  size?: number;
  tone?: "marigold" | "going" | "neutral";
  borderColor?: string;
  borderWidth?: number;
}

export function UserAvatar({
  name,
  avatarUrl,
  size = 32,
  tone = "marigold",
  borderColor,
  borderWidth = 0,
}: UserAvatarProps) {
  const resolved = resolveMobileMediaUrl(avatarUrl);
  const [failed, setFailed] = React.useState(false);

  React.useEffect(() => {
    setFailed(false);
  }, [resolved]);

  const bgColor =
    tone === "going" ? C.verdigris : tone === "neutral" ? C.surfaceMuted : C.marigold;
  const textColor = tone === "going" ? "#FFFFFF" : C.ink;

  const baseStyle = {
    width: size,
    height: size,
    borderRadius: size / 2,
    borderWidth,
    borderColor: borderColor ?? "transparent",
  };

  if (resolved && !failed) {
    return (
      <Image
        source={{ uri: resolved }}
        accessibilityLabel={name}
        onError={() => setFailed(true)}
        style={[baseStyle, styles.img]}
      />
    );
  }

  return (
    <View style={[baseStyle, styles.fallback, { backgroundColor: bgColor }]}>
      <Text
        style={[
          styles.initials,
          { color: textColor, fontSize: Math.max(9, Math.round(size * 0.36)) },
        ]}
      >
        {getInitials(name)}
      </Text>
    </View>
  );
}

export interface AvatarStackUser {
  id: string;
  displayName: string;
  avatarUrl?: string | null;
}

export interface AvatarStackProps {
  users: AvatarStackUser[];
  totalCount?: number;
  max?: number;
  size?: number;
  borderColor?: string;
}

export function AvatarStack({
  users,
  totalCount,
  max = 3,
  size = 24,
  borderColor = C.surface,
}: AvatarStackProps) {
  if (users.length === 0) return null;
  const shown = users.slice(0, max);
  const extra = Math.max(0, (totalCount ?? users.length) - shown.length);
  const overlap = Math.round(size * 0.3);

  return (
    <View style={styles.stack}>
      {shown.map((u, idx) => (
        <View key={u.id} style={{ marginLeft: idx === 0 ? 0 : -overlap }}>
          <UserAvatar
            name={u.displayName}
            avatarUrl={u.avatarUrl}
            size={size}
            borderColor={borderColor}
            borderWidth={2}
          />
        </View>
      ))}
      {extra > 0 && (
        <View
          style={[
            styles.extraBubble,
            {
              width: size,
              height: size,
              borderRadius: size / 2,
              marginLeft: -overlap,
              borderColor,
            },
          ]}
        >
          <Text style={[styles.extraText, { fontSize: Math.max(9, Math.round(size * 0.36)) }]}>
            +{extra}
          </Text>
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  img: {
    resizeMode: "cover",
    backgroundColor: C.surfaceMuted,
  },
  fallback: {
    alignItems: "center",
    justifyContent: "center",
  },
  initials: {
    fontWeight: "800",
  },
  stack: {
    flexDirection: "row",
    alignItems: "center",
  },
  extraBubble: {
    backgroundColor: C.surfaceMuted,
    borderWidth: 2,
    alignItems: "center",
    justifyContent: "center",
  },
  extraText: {
    fontWeight: "800",
    color: C.ink,
  },
});
