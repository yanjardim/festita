import * as React from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";
import { Navigation } from "lucide-react-native";
import { festitaColors, festitaRadii } from "@festita/design-tokens";
import { useTranslation } from "@festita/i18n";
import { useMobileLocation } from "@/lib/user-location";

const C = festitaColors.light;

export interface DistancePillProps {
  label: string;
}

export function DistancePill({ label }: DistancePillProps) {
  return (
    <View style={styles.pill}>
      <Navigation size={12} color={C.fiesta} strokeWidth={2.2} />
      <Text style={styles.pillText} numberOfLines={1}>
        {label}
      </Text>
    </View>
  );
}

export function DistanceUnitToggle() {
  const { t } = useTranslation();
  const { unit, setUnit } = useMobileLocation();

  return (
    <View
      style={styles.toggleWrap}
      accessibilityRole="radiogroup"
      accessibilityLabel={t("common.distanceUnit")}
    >
      <Pressable
        onPress={() => void setUnit("km")}
        accessibilityRole="radio"
        accessibilityState={{ selected: unit === "km" }}
        style={[styles.toggleBtn, unit === "km" && styles.toggleBtnActive]}
      >
        <Text style={[styles.toggleText, unit === "km" && styles.toggleTextActive]}>
          {t("common.unitKm")}
        </Text>
      </Pressable>
      <Pressable
        onPress={() => void setUnit("mi")}
        accessibilityRole="radio"
        accessibilityState={{ selected: unit === "mi" }}
        style={[styles.toggleBtn, unit === "mi" && styles.toggleBtnActive]}
      >
        <Text style={[styles.toggleText, unit === "mi" && styles.toggleTextActive]}>
          {t("common.unitMi")}
        </Text>
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  pill: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    backgroundColor: C.surfaceMuted,
    borderWidth: 1,
    borderColor: C.hairline,
    borderRadius: festitaRadii.pill,
    paddingHorizontal: 10,
    paddingVertical: 4,
    flexShrink: 0,
  },
  pillText: {
    fontSize: 11,
    fontWeight: "700",
    color: C.ink,
    fontVariant: ["tabular-nums"],
  },
  toggleWrap: {
    flexDirection: "row",
    backgroundColor: C.surfaceMuted,
    borderRadius: festitaRadii.pill,
    borderWidth: 1,
    borderColor: C.hairline,
    padding: 2,
  },
  toggleBtn: {
    minWidth: 38,
    alignItems: "center",
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: festitaRadii.pill,
  },
  toggleBtnActive: {
    backgroundColor: C.stage,
  },
  toggleText: {
    fontSize: 11,
    fontWeight: "700",
    color: C.graphite,
  },
  toggleTextActive: {
    color: C.stageInk,
  },
});
