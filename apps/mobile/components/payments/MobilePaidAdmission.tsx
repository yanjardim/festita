import * as React from "react";
import { Alert, Pressable, StyleSheet, Text, View } from "react-native";
import { useRouter } from "expo-router";
import { Hourglass, Ticket } from "lucide-react-native";
import { festitaColors } from "@festita/design-tokens";
import { formatFriendlyDateTime, formatShortDate, normalizeLocale, useTranslation } from "@festita/i18n";
import type { EventDetailDto } from "@festita/shared";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/card";
import { mobileApi, useMobileAuth } from "@/lib/auth";
import { useMoney, usePaymentErrorMessage } from "@/lib/payments";
import { MobileCheckoutSheet } from "./MobileCheckoutSheet";
import { MobileTicketStub } from "./MobileTicketStub";

const C = festitaColors.light;

/** Replaces the free RSVP pills on paid events: price, checkout, waitlist and the bought ticket. */
export function MobilePaidAdmission({ event, onRefresh }: { event: EventDetailDto; onRefresh: () => Promise<unknown> }) {
  const ticketing = event.ticketingDetail!;
  const { t, i18n } = useTranslation();
  const locale = normalizeLocale(i18n.language);
  const { user } = useMobileAuth();
  const router = useRouter();
  const money = useMoney();
  const errorMessage = usePaymentErrorMessage();
  const [checkoutOpen, setCheckoutOpen] = React.useState(false);
  const [busy, setBusy] = React.useState(false);

  const price = ticketing.priceCents !== null ? money(ticketing.priceCents, ticketing.currency ?? "BRL") : "";
  const myTicket = ticketing.myTicket;
  const offer = ticketing.myWaitlistOffer;
  const onWaitlist = event.myRsvp?.status === "waitlisted";
  const cancelled = event.status === "cancelled";

  const policyLine =
    ticketing.refundPolicy === "none" || !ticketing.refundDeadline
      ? t("tickets.noRefunds")
      : t("tickets.refundableUntil", { date: formatShortDate(ticketing.refundDeadline, locale) });

  const rsvp = async (status: "going" | "cant_go") => {
    setBusy(true);
    try {
      await mobileApi.rsvp(event.slug, { status, plusOnes: 0 });
      await onRefresh();
      if (status === "going") Alert.alert(t("tickets.waitlistJoined"), t("tickets.waitlistHint"));
    } catch (err) {
      Alert.alert(t("common.tryAgain"), errorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  const openCheckout = () => {
    if (!user) {
      router.push("/(tabs)/profile");
      return;
    }
    setCheckoutOpen(true);
  };

  const confirmCancelTicket = () => {
    if (!myTicket) return;
    Alert.alert(
      t("tickets.cancelTicketTitle"),
      t("tickets.cancelTicketBody", { amount: money(myTicket.pricePaidCents, myTicket.currency) }),
      [
        { text: t("tickets.keepTicket"), style: "cancel" },
        {
          text: t("tickets.cancelTicketConfirm"),
          style: "destructive",
          onPress: async () => {
            setBusy(true);
            try {
              await mobileApi.refundTicket(myTicket.orderId);
              await onRefresh();
              Alert.alert(t("tickets.refundRequested"));
            } catch (err) {
              Alert.alert(t("common.tryAgain"), errorMessage(err));
            } finally {
              setBusy(false);
            }
          },
        },
      ],
    );
  };

  if (myTicket && (myTicket.status === "paid" || myTicket.status === "refund_pending")) {
    return (
      <View style={{ gap: 10 }}>
        <MobileTicketStub ticket={myTicket} event={event} holderName={user?.displayName ?? ""} notchColor={C.surface} />
        <View style={styles.between}>
          <Text style={[styles.sub, { flex: 1 }]}>{policyLine}</Text>
          {myTicket.refundable && (
            <Pressable disabled={busy} onPress={confirmCancelTicket} hitSlop={8}>
              <Text style={styles.link}>{t("tickets.cancelTicket")}</Text>
            </Pressable>
          )}
        </View>
      </View>
    );
  }

  return (
    <View style={{ gap: 12 }}>
      <View style={[styles.between, { alignItems: "flex-start" }]}>
        <View style={{ flex: 1 }}>
          <Text style={styles.label}>{t("tickets.ticketLabel")}</Text>
          <Text style={styles.price}>{price}</Text>
          <Text style={styles.sub}>
            {policyLine}. {t("tickets.paidEventNote")}
          </Text>
        </View>
        {ticketing.soldOut ? (
          <Badge label={t("tickets.soldOut")} tone="fiesta" />
        ) : (
          ticketing.seatsAvailable !== null && (
            <Badge label={t("tickets.seatsLeft", { count: ticketing.seatsAvailable })} tone="marigold" />
          )
        )}
      </View>

      {event.canManage ? (
        <Text style={styles.note}>{t("tickets.hostingNote")}</Text>
      ) : cancelled || !ticketing.salesOpen ? (
        <Text style={styles.note}>{t("tickets.salesClosed")}</Text>
      ) : offer ? (
        <View style={styles.offer}>
          <View style={{ flexDirection: "row", gap: 6, alignItems: "center" }}>
            <Hourglass size={15} color={C.marigoldInk} />
            <Text style={[styles.bold, { color: C.marigoldInk }]}>{t("tickets.offerTitle")}</Text>
          </View>
          <Text style={[styles.sub, { color: C.marigoldInk }]}>
            {t("tickets.offerBody", { time: formatFriendlyDateTime(new Date(offer.expiresAt), locale) })}
          </Text>
          <Button label={t("tickets.claimSeat")} icon={<Ticket size={16} color="#FFFFFF" />} onPress={openCheckout} />
        </View>
      ) : onWaitlist ? (
        <View style={[styles.note, { gap: 8 }]}>
          <Text style={styles.bold}>{t("tickets.onWaitlist", { position: event.myRsvp?.waitlistPosition ?? 1 })}</Text>
          <Text style={styles.sub}>{t("tickets.waitlistHint")}</Text>
          <Button label={t("tickets.leaveWaitlist")} variant="outline" compact disabled={busy} onPress={() => void rsvp("cant_go")} />
        </View>
      ) : ticketing.soldOut && !ticketing.myPendingOrder ? (
        <View style={{ gap: 6 }}>
          <Button
            label={t("tickets.joinWaitlist")}
            variant="ink"
            disabled={busy}
            onPress={() => (user ? void rsvp("going") : openCheckout())}
          />
          <Text style={[styles.sub, { textAlign: "center" }]}>{t("tickets.waitlistHint")}</Text>
        </View>
      ) : (
        <Button
          label={
            !user
              ? t("tickets.signInToBuy")
              : ticketing.myPendingOrder
                ? t("tickets.resumeCheckout")
                : `${t("tickets.getTicket")} ${price}`
          }
          icon={<Ticket size={16} color="#FFFFFF" />}
          onPress={openCheckout}
        />
      )}

      {user && (
        <MobileCheckoutSheet
          event={event}
          visible={checkoutOpen}
          onClose={() => {
            setCheckoutOpen(false);
            void onRefresh();
          }}
          onEventUpdated={() => void onRefresh()}
        />
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  between: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 10 },
  label: { fontSize: 12, fontWeight: "700", color: C.graphite },
  price: { fontSize: 30, fontWeight: "800", color: C.ink, fontVariant: ["tabular-nums"], lineHeight: 36 },
  sub: { fontSize: 13, color: C.graphite },
  bold: { fontSize: 15, fontWeight: "700", color: C.ink },
  link: { fontSize: 13, fontWeight: "700", color: C.fiestaDeep },
  note: { backgroundColor: C.canvas, borderRadius: 12, padding: 12, fontSize: 14, color: C.ink, overflow: "hidden" },
  offer: { borderWidth: 1, borderColor: C.marigold, backgroundColor: C.marigoldTint, borderRadius: 12, padding: 12, gap: 8 },
});
