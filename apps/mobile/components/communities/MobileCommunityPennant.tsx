import * as React from "react";
import { View } from "react-native";
import Svg, { ClipPath, Defs, Image as SvgImage, Polygon, Rect, Text as SvgText } from "react-native-svg";
import { getCommunityAccent } from "@festita/design-tokens";
import { getCommunityMonogram } from "@festita/shared";
import { resolveMobileMediaUrl } from "@/lib/config";

export type MobilePennantSize = "xs" | "sm" | "md" | "lg" | "xl";

const DIMS: Record<MobilePennantSize, { w: number; h: number; fontSize: number }> = {
  xs: { w: 16, h: 21, fontSize: 7 },
  sm: { w: 26, h: 34, fontSize: 10 },
  md: { w: 50, h: 64, fontSize: 18 },
  lg: { w: 78, h: 102, fontSize: 28 },
  xl: { w: 116, h: 152, fontSize: 42 },
};

export interface MobileCommunityPennantProps {
  name: string;
  accent?: string | null;
  avatarUrl?: string | null;
  size?: MobilePennantSize;
}

/**
 * SVG Flâmula pennant for React Native: cut-out V-bottom + top fabric sleeve.
 * People stay circular avatars; communities always wear the pennant.
 */
export function MobileCommunityPennant({
  name,
  accent,
  avatarUrl,
  size = "md",
}: MobileCommunityPennantProps) {
  const palette = getCommunityAccent(accent);
  const { w, h, fontSize } = DIMS[size];
  const resolved = resolveMobileMediaUrl(avatarUrl);
  const monogram = getCommunityMonogram(name);
  const clipId = React.useId().replace(/[^a-zA-Z0-9]/g, "");
  const points = `0,0 ${w},0 ${w},${h} ${w / 2},${Math.round(h * 0.79)} 0,${h}`;
  const showSleeve = size !== "xs" && size !== "sm";

  return (
    <View style={{ width: w, height: h }} accessibilityLabel={name} accessibilityRole="image">
      <Svg width={w} height={h} viewBox={`0 0 ${w} ${h}`}>
        <Defs>
          <ClipPath id={`flam-${clipId}`}>
            <Polygon points={points} />
          </ClipPath>
        </Defs>
        <Polygon points={points} fill={palette.accent} />
        {resolved ? (
          <SvgImage
            href={{ uri: resolved }}
            x={0}
            y={0}
            width={w}
            height={h}
            preserveAspectRatio="xMidYMid slice"
            clipPath={`url(#flam-${clipId})`}
          />
        ) : (
          <SvgText
            x={w / 2}
            y={Math.round(h * 0.48)}
            fill={palette.onAccent}
            fontSize={fontSize}
            fontWeight="800"
            textAnchor="middle"
            alignmentBaseline="central"
          >
            {monogram}
          </SvgText>
        )}
        {showSleeve && (
          <Rect
            x={0}
            y={0}
            width={w}
            height={Math.max(4, Math.round(h * 0.11))}
            fill="rgba(0,0,0,0.18)"
            clipPath={`url(#flam-${clipId})`}
          />
        )}
      </Svg>
    </View>
  );
}
