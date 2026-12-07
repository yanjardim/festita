import * as React from "react";
import {
  StyleSheet,
  Text,
  TextInput,
  View,
  type TextInputInstance,
  type TextInputProps,
  type ViewProps,
} from "react-native";
import { festitaColors, festitaRadii } from "@festita/design-tokens";

const C = festitaColors.light;

export function Badge({
  label,
  tone = "default",
}: {
  label: string;
  tone?: "default" | "neutral" | "marigold" | "going" | "fiesta" | "danger";
}) {
  const bg =
    tone === "marigold"
      ? C.marigold
      : tone === "going"
        ? C.verdigrisTint
        : tone === "fiesta"
          ? C.fiestaTint
          : tone === "danger"
            ? "#FEE2E2"
            : C.surfaceMuted;
  const fg =
    tone === "marigold"
      ? C.ink
      : tone === "going"
        ? C.verdigrisDeep
        : tone === "fiesta"
          ? C.fiestaDeep
          : tone === "danger"
            ? C.crimson
            : C.ink;

  return (
    <View
      style={[
        styles.badge,
        {
          backgroundColor: bg,
          borderColor: tone === "default" || tone === "neutral" ? C.hairline : "transparent",
        },
      ]}
    >
      <Text style={[styles.badgeText, { color: fg }]}>{label}</Text>
    </View>
  );
}

export function TicketCard({ style, ...props }: ViewProps) {
  return <View style={[styles.ticket, style]} {...props} />;
}

export function TicketDivider() {
  return <View style={styles.divider} />;
}

export const Input: React.ForwardRefExoticComponent<
  TextInputProps & React.RefAttributes<TextInputInstance>
> = React.forwardRef<TextInputInstance, TextInputProps>(function Input(
  { style, ...props },
  ref,
) {
  return (
    <TextInput
      ref={ref}
      placeholderTextColor={C.graphite}
      style={[styles.input, style]}
      {...props}
    />
  );
});

const styles = StyleSheet.create({
  badge: {
    alignSelf: "flex-start",
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: festitaRadii.pill,
    borderWidth: 1,
  },
  badgeText: {
    fontSize: 11,
    fontWeight: "700",
  },
  ticket: {
    backgroundColor: C.surface,
    borderRadius: festitaRadii.ticket,
    borderWidth: 1,
    borderColor: C.hairline,
    padding: 16,
    shadowColor: "#0B1F1E",
    shadowOpacity: 0.08,
    shadowRadius: 14,
    shadowOffset: { width: 0, height: 6 },
    elevation: 3,
  },
  divider: {
    borderTopWidth: 1.5,
    borderStyle: "dashed",
    borderColor: C.hairline,
    marginVertical: 14,
  },
  input: {
    backgroundColor: C.surface,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: C.hairline,
    paddingHorizontal: 14,
    paddingVertical: 11,
    fontSize: 14,
    color: C.ink,
  },
});
