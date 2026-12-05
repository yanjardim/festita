import * as React from "react";
import { StyleSheet, Text, TextInput, View, type TextInputProps, type ViewProps } from "react-native";
import { festitaColors, festitaRadii } from "@festita/design-tokens";

const C = festitaColors.light;

export function Badge({
  label,
  tone = "default",
}: {
  label: string;
  tone?: "default" | "marigold" | "going" | "fiesta";
}) {
  const bg =
    tone === "marigold"
      ? C.marigold
      : tone === "going"
        ? C.verdigrisTint
        : tone === "fiesta"
          ? C.fiestaTint
          : C.surfaceMuted;
  const fg =
    tone === "marigold"
      ? C.ink
      : tone === "going"
        ? C.verdigrisDeep
        : tone === "fiesta"
          ? C.fiestaDeep
          : C.ink;

  return (
    <View
      style={[
        styles.badge,
        {
          backgroundColor: bg,
          borderColor: tone === "marigold" ? C.ink : C.hairline,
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

export function Input({ style, ...props }: TextInputProps) {
  return (
    <TextInput
      placeholderTextColor={C.graphite}
      style={[styles.input, style]}
      {...props}
    />
  );
}

const styles = StyleSheet.create({
  badge: {
    alignSelf: "flex-start",
    paddingHorizontal: 9,
    paddingVertical: 4,
    borderRadius: festitaRadii.control,
    borderWidth: 1,
  },
  badgeText: {
    fontSize: 11,
    fontWeight: "700",
  },
  ticket: {
    backgroundColor: C.surface,
    borderRadius: festitaRadii.ticket,
    borderWidth: 1.5,
    borderColor: C.ink,
    padding: 16,
  },
  divider: {
    borderTopWidth: 1.5,
    borderStyle: "dashed",
    borderColor: C.hairline,
    marginVertical: 14,
  },
  input: {
    backgroundColor: C.surface,
    borderRadius: festitaRadii.poster,
    borderWidth: 1,
    borderColor: C.hairline,
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontSize: 14,
    color: C.ink,
  },
});
