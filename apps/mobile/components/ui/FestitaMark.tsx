import * as React from "react";
import { Image, StyleSheet, Text, View } from "react-native";
import Svg, { Circle, Path, Polygon, Rect } from "react-native-svg";
import {
  FESTITA_MARK_VIEWBOX,
  FESTITA_PIN_PATH,
  FESTITA_SPARK_PATH,
  festitaColors,
  getCoverPreset,
} from "@festita/design-tokens";

const C = festitaColors.light;

export function FestitaWordmark() {
  return (
    <View style={styles.row}>
      <Svg width={22} height={26} viewBox={FESTITA_MARK_VIEWBOX}>
        <Path d={FESTITA_PIN_PATH} fill={C.fiesta} stroke={C.ink} strokeWidth={2} />
        <Path d={FESTITA_SPARK_PATH} fill={C.marigold} />
      </Svg>
      <Text style={styles.wordmark}>festita</Text>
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
  if (coverUrl) {
    return (
      <Image
        source={{ uri: coverUrl }}
        style={{ width: "100%", height, resizeMode: "cover" }}
      />
    );
  }
  const preset = getCoverPreset(coverPreset);
  return (
    <View style={{ width: "100%", height, backgroundColor: preset.bg, overflow: "hidden" }}>
      <Svg width="100%" height="100%" viewBox="0 0 400 240" preserveAspectRatio="xMidYMid slice">
        {preset.pattern === "sunburst" && (
          <>
            <Circle cx="320" cy="48" r="94" fill={preset.accent} />
            <Circle cx="320" cy="48" r="44" fill={preset.secondary} />
            <Circle cx="64" cy="182" r="26" fill={preset.accent} />
          </>
        )}
        {preset.pattern === "arch" && (
          <>
            <Rect x="40" y="96" width="140" height="160" rx="70" fill={preset.secondary} opacity={0.25} />
            <Rect x="220" y="110" width="140" height="160" rx="70" fill={preset.accent} />
          </>
        )}
        {preset.pattern === "stripes" && (
          <>
            <Rect x="0" y="34" width="400" height="24" fill={preset.accent} />
            <Rect x="0" y="76" width="400" height="10" fill={preset.secondary} />
            <Circle cx="310" cy="166" r="56" fill={preset.accent} />
            <Circle cx="310" cy="166" r="18" fill={preset.bg} />
          </>
        )}
        {preset.pattern === "confetti" && (
          <>
            <Rect x="34" y="34" width="54" height="54" rx="8" fill={preset.accent} />
            <Circle cx="318" cy="74" r="44" fill={preset.secondary} />
            <Polygon points="180,140 230,210 130,210" fill={preset.accent} />
          </>
        )}
        {(preset.pattern === "grid" || preset.pattern === "wave") && (
          <>
            <Circle cx="285" cy="116" r="64" fill={preset.accent} />
            <Rect x="44" y="88" width="96" height="96" rx="14" fill={preset.secondary} />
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
    fontSize: 22,
    fontWeight: "800",
    color: C.ink,
    letterSpacing: -0.9,
  },
});
