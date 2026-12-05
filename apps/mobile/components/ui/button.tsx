import * as React from "react";
import { Pressable, Text, type PressableProps, StyleSheet } from "react-native";
import { festitaColors, festitaRadii } from "@festita/design-tokens";

type ButtonVariant = "primary" | "going" | "ink" | "outline" | "secondary" | "destructive";

export interface FestitaButtonProps extends PressableProps {
  label: string;
  variant?: ButtonVariant;
  compact?: boolean;
  icon?: React.ReactNode;
}

const C = festitaColors.light;

export function Button({
  label,
  variant = "primary",
  compact = false,
  icon,
  disabled,
  style,
  ...props
}: FestitaButtonProps) {
  const bg =
    variant === "primary"
      ? C.fiesta
      : variant === "going"
        ? C.verdigris
        : variant === "ink"
          ? C.ink
          : variant === "destructive"
            ? C.crimson
            : variant === "secondary"
              ? C.surfaceMuted
              : C.surface;

  const fg =
    variant === "outline" || variant === "secondary" ? C.ink : "#FFFFFF";

  const strongBorder = variant !== "secondary";

  return (
    <Pressable
      disabled={disabled}
      style={(state) => [
        styles.base,
        compact ? styles.compact : styles.regular,
        {
          backgroundColor: bg,
          borderColor: strongBorder ? C.ink : C.hairline,
          borderWidth: strongBorder ? 1.5 : 1,
          opacity: disabled ? 0.5 : state.pressed ? 0.88 : 1,
        },
        typeof style === "function" ? style(state) : style,
      ]}
      {...props}
    >
      {icon}
      <Text style={[styles.label, compact && styles.labelCompact, { color: fg }]}>{label}</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  base: {
    borderRadius: festitaRadii.control,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
  },
  regular: {
    paddingVertical: 12,
    paddingHorizontal: 16,
  },
  compact: {
    paddingVertical: 8,
    paddingHorizontal: 12,
  },
  label: {
    fontSize: 14,
    fontWeight: "700",
  },
  labelCompact: {
    fontSize: 12,
  },
});
