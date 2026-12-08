import * as React from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";
import { Plus, Sparkle, X } from "lucide-react-native";
import type { HostCtaSource } from "@festita/shared";
import { festitaColors, festitaRadii } from "@festita/design-tokens";
import { useTranslation } from "@festita/i18n";
import { track } from "@/lib/analytics";

const C = festitaColors.light;

/** Records one `host_cta_viewed` per time the prompt is put on screen. */
function useTrackHostCtaView(source: HostCtaSource) {
  const tracked = React.useRef(false);
  React.useEffect(() => {
    if (tracked.current) return;
    tracked.current = true;
    track("host_cta_viewed", { source });
  }, [source]);
}

interface HostCtaPromptProps {
  /** Opens the create flow (or sign-up first, for signed-out guests). */
  /** Opens Create; `source` is passed on so the create screen can attribute event_create_started. */
  onCreate: (source: HostCtaSource) => void;
  onDismiss: () => void;
}

/** "Host your own plan" stub shown under the RSVP ticket right after a guest RSVPs. */
export function HostCtaRsvpPrompt({ onCreate, onDismiss }: HostCtaPromptProps) {
  const { t } = useTranslation();
  useTrackHostCtaView("rsvp_confirmation");

  return (
    <View style={styles.stub} accessibilityRole="summary">
      <View style={styles.stubHead}>
        <Sparkle size={18} color={C.marigold} fill={C.marigold} />
        <View style={{ flex: 1, gap: 3 }}>
          <Text style={styles.stubTitle} accessibilityRole="header">
            {t("hostCta.rsvpTitle")}
          </Text>
          <Text style={styles.stubBody}>{t("hostCta.rsvpBody")}</Text>
        </View>
      </View>
      <View style={styles.stubActions}>
        <Pressable
          onPress={() => {
            track("host_cta_clicked", { source: "rsvp_confirmation" });
            onCreate("rsvp_confirmation");
          }}
          accessibilityRole="button"
          style={({ pressed }) => [styles.ctaPill, pressed && { opacity: 0.85 }]}
        >
          <Plus size={15} color="#FFFFFF" />
          <Text style={styles.ctaPillText}>{t("hostCta.cta")}</Text>
        </Pressable>
        <Pressable
          onPress={onDismiss}
          accessibilityRole="button"
          accessibilityLabel={t("hostCta.dismissLabel")}
          hitSlop={8}
          style={styles.notNow}
        >
          <Text style={styles.notNowText}>{t("hostCta.dismiss")}</Text>
        </Pressable>
      </View>
    </View>
  );
}

/** The quiet line at the bottom of the event screen for visitors who are not running it. */
export function HostCtaFooterPrompt({ onCreate, onDismiss }: HostCtaPromptProps) {
  const { t } = useTranslation();
  useTrackHostCtaView("event_footer");

  return (
    <View style={styles.footer}>
      <Text style={styles.footerText}>
        {t("hostCta.footerText")}{" "}
        <Text
          style={styles.footerLink}
          accessibilityRole="link"
          onPress={() => {
            track("host_cta_clicked", { source: "event_footer" });
            onCreate("event_footer");
          }}
        >
          {t("hostCta.cta")}
        </Text>
      </Text>
      <Pressable
        onPress={onDismiss}
        accessibilityRole="button"
        accessibilityLabel={t("hostCta.dismissLabel")}
        hitSlop={10}
        style={styles.footerClose}
      >
        <X size={16} color={C.graphite} />
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  stub: {
    backgroundColor: C.stage,
    borderRadius: festitaRadii.poster,
    paddingHorizontal: 16,
    paddingTop: 14,
    paddingBottom: 14,
    gap: 12,
  },
  stubHead: { flexDirection: "row", alignItems: "flex-start", gap: 10 },
  stubTitle: { fontSize: 16, fontWeight: "800", color: C.stageInk, letterSpacing: -0.3 },
  stubBody: { fontSize: 13, lineHeight: 18, color: C.stageMuted },
  stubActions: { flexDirection: "row", alignItems: "center", gap: 6, paddingLeft: 28 },
  ctaPill: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    height: 38,
    paddingHorizontal: 16,
    borderRadius: festitaRadii.pill,
    backgroundColor: C.fiesta,
  },
  ctaPillText: { fontSize: 14, fontWeight: "800", color: "#FFFFFF" },
  notNow: { height: 38, justifyContent: "center", paddingHorizontal: 10 },
  notNowText: { fontSize: 12, fontWeight: "700", color: C.stageMuted },
  footer: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: C.hairline,
    paddingTop: 14,
    marginTop: 6,
  },
  footerText: { flex: 1, fontSize: 13, lineHeight: 19, color: C.graphite },
  footerLink: { fontWeight: "800", color: C.fiesta },
  footerClose: {
    width: 30,
    height: 30,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: 15,
  },
});
