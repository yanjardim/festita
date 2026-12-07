import * as React from "react";
import { StyleSheet, Text, View } from "react-native";
import Svg, { Path, Rect } from "react-native-svg";
import { festitaColors, festitaRadii } from "@festita/design-tokens";
import { formatShortDate, formatTime24, normalizeLocale, useTranslation } from "@festita/i18n";
import type { TicketDto } from "@festita/shared";
import { qrMatrix } from "@/lib/qr";
import { useMoney } from "@/lib/payments";

const C = festitaColors.light;

function QrCode({ value, size }: { value: string; size: number }) {
  const { n, d } = React.useMemo(() => {
    const matrix = qrMatrix(value);
    let path = "";
    matrix.forEach((row, y) => row.forEach((on, x) => (path += on ? `M${x} ${y}h1v1h-1z` : "")));
    return { n: matrix.length, d: path };
  }, [value]);
  return (
    <Svg width={size} height={size} viewBox={`-1 -1 ${n + 2} ${n + 2}`}>
      <Rect x={-1} y={-1} width={n + 2} height={n + 2} fill={C.canvas} />
      <Path d={d} fill={C.stage} />
    </Svg>
  );
}

/** Velvet ticket body with a marigold price stamp and a cream tear-off holding the check-in QR. */
export function MobileTicketStub({
  ticket,
  event,
  holderName,
  notchColor = C.canvas,
}: {
  ticket: TicketDto;
  event: { title: string; startsAt: string; venueName: string; neighborhood: string; status?: string };
  holderName: string;
  /** Background behind the stub, used for the punched notches. */
  notchColor?: string;
}) {
  const { t, i18n } = useTranslation();
  const locale = normalizeLocale(i18n.language);
  const money = useMoney();
  const active = ticket.status === "paid" && event.status !== "cancelled";
  const stateLabel =
    event.status === "cancelled"
      ? t("tickets.stub.cancelled")
      : ticket.status === "refund_pending"
        ? t("tickets.stub.refundPending")
        : ticket.status === "refunded"
          ? t("tickets.stub.refunded")
          : ticket.checkedInAt
            ? t("tickets.stub.checkedIn")
            : t("tickets.stub.scanAtDoor");

  return (
    <View style={[styles.wrap, !active && { opacity: 0.75 }]}>
      <View style={styles.body}>
        <Text style={styles.muted}>{t("tickets.stub.admitOne")}</Text>
        <Text style={styles.title}>{event.title}</Text>
        <View style={styles.metaRow}>
          <View style={{ flex: 1 }}>
            <Text style={styles.muted}>{t("tickets.stub.when")}</Text>
            <Text style={styles.metaValue}>
              {formatShortDate(event.startsAt, locale)}, {formatTime24(event.startsAt, locale)}
            </Text>
          </View>
          <View style={{ flex: 1 }}>
            <Text style={styles.muted}>{t("tickets.stub.where")}</Text>
            <Text style={styles.metaValue} numberOfLines={2}>
              {event.venueName || event.neighborhood}
            </Text>
          </View>
        </View>
        <View style={{ marginTop: 10, paddingRight: 96 }}>
          <Text style={styles.muted}>{t("tickets.stub.holder")}</Text>
          <Text style={styles.metaValue}>{holderName}</Text>
        </View>

        <View style={styles.seal} accessibilityLabel={`${t("tickets.stub.paid")} ${money(ticket.pricePaidCents, ticket.currency)}`}>
          <View style={styles.sealInner} />
          <Text style={styles.sealLabel}>{t("tickets.stub.paid")}</Text>
          <Text style={styles.sealPrice}>{money(ticket.pricePaidCents, ticket.currency)}</Text>
        </View>
      </View>

      <View style={styles.perforation}>
        <View style={[styles.notch, { left: -12, backgroundColor: notchColor }]} />
        <View style={styles.dash} />
        <View style={[styles.notch, { right: -12, backgroundColor: notchColor }]} />
      </View>

      <View style={styles.tear}>
        <View style={styles.qrBox}>
          {active && ticket.checkInToken ? (
            <QrCode value={`festita-checkin:${ticket.checkInToken}`} size={104} />
          ) : (
            <View style={styles.qrPlaceholder} />
          )}
        </View>
        <View style={{ flex: 1 }}>
          <Text style={styles.stateLabel}>{stateLabel}</Text>
          <Text style={styles.code}>{ticket.orderId.replace(/^ord_/, "").slice(0, 8)}</Text>
        </View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: {
    borderRadius: festitaRadii.ticket,
    overflow: "hidden",
    shadowColor: "#0B1F1E",
    shadowOpacity: 0.16,
    shadowRadius: 18,
    shadowOffset: { width: 0, height: 10 },
    elevation: 5,
  },
  body: { backgroundColor: C.stage, padding: 18, paddingBottom: 22 },
  muted: { color: C.stageMuted, fontSize: 12, fontWeight: "600" },
  title: { color: C.stageInk, fontSize: 24, fontWeight: "800", lineHeight: 28, marginTop: 4 },
  metaRow: { flexDirection: "row", gap: 14, marginTop: 16 },
  metaValue: { color: C.stageInk, fontSize: 14, fontWeight: "700", marginTop: 2, fontVariant: ["tabular-nums"] },
  seal: {
    position: "absolute",
    right: 16,
    bottom: 14,
    width: 88,
    height: 88,
    borderRadius: 44,
    borderWidth: 3,
    borderColor: C.marigold,
    alignItems: "center",
    justifyContent: "center",
    transform: [{ rotate: "-9deg" }],
  },
  sealInner: {
    position: "absolute",
    top: 5,
    left: 5,
    right: 5,
    bottom: 5,
    borderRadius: 40,
    borderWidth: 1,
    borderStyle: "dashed",
    borderColor: C.marigold,
  },
  sealLabel: { color: C.marigold, fontSize: 11, fontWeight: "700" },
  sealPrice: { color: C.marigold, fontSize: 16, fontWeight: "800", fontVariant: ["tabular-nums"] },
  perforation: { height: 0, justifyContent: "center", zIndex: 2 },
  dash: {
    position: "absolute",
    left: 18,
    right: 18,
    top: -1,
    borderTopWidth: 2,
    borderStyle: "dashed",
    borderColor: "rgba(248, 246, 241, 0.35)",
  },
  notch: { position: "absolute", top: -12, width: 24, height: 24, borderRadius: 12 },
  tear: { backgroundColor: C.canvas, flexDirection: "row", alignItems: "center", gap: 14, padding: 16 },
  qrBox: { width: 104, height: 104 },
  qrPlaceholder: { flex: 1, borderRadius: 12, borderWidth: 2, borderStyle: "dashed", borderColor: C.hairline },
  stateLabel: { color: C.ink, fontSize: 15, fontWeight: "800" },
  code: { color: C.graphite, fontSize: 12, marginTop: 2, fontVariant: ["tabular-nums"] },
});
