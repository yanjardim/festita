import * as React from "react";
import { Image, StyleSheet, Text, View } from "react-native";
import Svg, { Circle, Defs, LinearGradient, Path, RadialGradient, Rect, Stop } from "react-native-svg";
import {
  FESTITA_LOGO_ARCH_PATH,
  FESTITA_LOGO_COLORS,
  FESTITA_LOGO_CROSS_LEFT_PATH,
  FESTITA_LOGO_CROSS_RIGHT_PATH,
  FESTITA_LOGO_SPARK_PATH,
  FESTITA_LOGO_STEM_PATH,
  FESTITA_MARK_VIEWBOX,
  festitaColors,
  getCoverPreset,
} from "@festita/design-tokens";
import { resolveMobileMediaUrl } from "@/lib/config";

const C = festitaColors.light;

export function FestitaWordmark({ onDark = false }: { onDark?: boolean }) {
  return (
    <View style={styles.row}>
      <Svg width={30} height={30} viewBox={FESTITA_MARK_VIEWBOX}>
        <Path d={FESTITA_LOGO_ARCH_PATH} fill={FESTITA_LOGO_COLORS.hibiscus} />
        <Path d={FESTITA_LOGO_STEM_PATH} fill={FESTITA_LOGO_COLORS.hibiscus} />
        <Path d={FESTITA_LOGO_CROSS_LEFT_PATH} fill={FESTITA_LOGO_COLORS.marigold} />
        <Path d={FESTITA_LOGO_CROSS_RIGHT_PATH} fill={FESTITA_LOGO_COLORS.marigold} />
        <Path d={FESTITA_LOGO_SPARK_PATH} fill={FESTITA_LOGO_COLORS.marigold} />
      </Svg>
      <Text style={[styles.wordmark, { color: onDark ? C.stageInk : C.ink }]}>festita</Text>
    </View>
  );
}

export function EventPosterArt({
  coverUrl,
  coverPreset,
  height = 160,
}: {
  coverUrl?: string | null;
  coverPreset?: string | null;
  height?: number;
}) {
  const resolvedCover = resolveMobileMediaUrl(coverUrl);
  if (resolvedCover) {
    return (
      <Image
        source={{ uri: resolvedCover }}
        style={{ width: "100%", height, resizeMode: "cover" }}
      />
    );
  }
  const preset = getCoverPreset(coverPreset);
  const bgGradId = `m-bg-${preset.id}`;
  const glowGradId = `m-glow-${preset.id}`;

  return (
    <View style={{ width: "100%", height, backgroundColor: preset.bg, overflow: "hidden" }}>
      <Svg width="100%" height="100%" viewBox="0 0 400 240" preserveAspectRatio="xMidYMid slice">
        <Defs>
          <LinearGradient id={bgGradId} x1="0" y1="0" x2="1" y2="1">
            <Stop offset="0%" stopColor={preset.bg} />
            <Stop offset="100%" stopColor={preset.bgEnd} />
          </LinearGradient>
          <RadialGradient id={glowGradId} cx="76%" cy="24%" r="65%">
            <Stop offset="0%" stopColor={preset.accent} stopOpacity="0.62" />
            <Stop offset="55%" stopColor={preset.secondary} stopOpacity="0.22" />
            <Stop offset="100%" stopColor={preset.bg} stopOpacity="0" />
          </RadialGradient>
        </Defs>

        <Rect x="0" y="0" width="400" height="240" fill={`url(#${bgGradId})`} />
        <Rect x="0" y="0" width="400" height="240" fill={`url(#${glowGradId})`} />

        {preset.pattern === "sunburst" && (
          <>
            <Circle cx="76" cy="58" r="14" fill={preset.accent} opacity={0.28} />
            <Circle cx="76" cy="58" r="5" fill="#FFF7D6" opacity={0.9} />
            <Circle cx="196" cy="68" r="18" fill={preset.accent} opacity={0.24} />
            <Circle cx="196" cy="68" r="6" fill="#FFF7D6" opacity={0.92} />
            <Circle cx="322" cy="52" r="22" fill={preset.accent} opacity={0.28} />
            <Circle cx="322" cy="52" r="7" fill="#FFF7D6" opacity={0.95} />
          </>
        )}
        {preset.pattern === "arch" && (
          <>
            <Rect x="52" y="96" width="136" height="160" rx="68" fill="#FFFFFF" opacity={0.09} />
            <Rect x="214" y="114" width="128" height="148" rx="64" fill={preset.secondary} opacity={0.24} />
            <Circle cx="290" cy="58" r="22" fill={preset.accent} opacity={0.34} />
            <Circle cx="290" cy="58" r="8" fill="#FFF7D6" opacity={0.9} />
          </>
        )}
        {preset.pattern === "stripes" && (
          <>
            <Circle cx="304" cy="128" r="70" stroke="#FFFFFF" strokeOpacity={0.16} strokeWidth={1.5} fill="none" />
            <Circle cx="304" cy="128" r="34" fill={preset.accent} opacity={0.85} />
            <Circle cx="304" cy="128" r="9" fill={preset.bg} />
            <Circle cx="88" cy="68" r="14" fill={preset.secondary} opacity={0.36} />
          </>
        )}
        {preset.pattern === "confetti" && (
          <>
            <Circle cx="84" cy="54" r="22" fill={preset.accent} opacity={0.28} />
            <Circle cx="84" cy="54" r="7" fill="#FFF7D6" opacity={0.92} />
            <Circle cx="326" cy="76" r="26" fill={preset.secondary} opacity={0.32} />
            <Circle cx="326" cy="76" r="8" fill="#FFF7D6" opacity={0.92} />
          </>
        )}
        {(preset.pattern === "grid" || preset.pattern === "wave") && (
          <>
            <Circle cx="290" cy="74" r="42" fill={preset.accent} opacity={0.28} />
            <Circle cx="290" cy="74" r="10" fill="#FFF7D6" opacity={0.92} />
            <Circle cx="116" cy="164" r="56" fill={preset.secondary} opacity={0.22} />
          </>
        )}
      </Svg>
    </View>
  );
}

const styles = StyleSheet.create({
  row: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
  },
  wordmark: {
    fontSize: 24,
    fontWeight: "800",
    letterSpacing: -1.0,
  },
});
