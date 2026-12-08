import * as React from "react";
import { Linking, Text, type StyleProp, type TextStyle } from "react-native";
import { parseRichTextTokens } from "@festita/shared";
import { festitaColors } from "@festita/design-tokens";

const C = festitaColors.light;

export function MobileRichText({
  text,
  accentInk = C.fiesta,
  style,
}: {
  text: string;
  accentInk?: string;
  style?: StyleProp<TextStyle>;
}) {
  const tokens = React.useMemo(() => parseRichTextTokens(text), [text]);
  if (!text) return null;

  return (
    <Text style={style}>
      {tokens.map((tok, idx) => {
        if (tok.kind === "link") {
          return (
            <Text
              key={idx}
              style={{ color: accentInk, fontWeight: "700", textDecorationLine: "underline" }}
              onPress={() => {
                void Linking.openURL(tok.href).catch(() => {});
              }}
            >
              {tok.value}
            </Text>
          );
        }
        if (tok.kind === "mention") {
          return (
            <Text key={idx} style={{ color: accentInk, fontWeight: "700" }}>
              {tok.value}
            </Text>
          );
        }
        return <React.Fragment key={idx}>{tok.value}</React.Fragment>;
      })}
    </Text>
  );
}
