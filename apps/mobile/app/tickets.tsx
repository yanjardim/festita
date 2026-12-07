import * as React from "react";
import { Alert, Pressable, RefreshControl, ScrollView, StyleSheet, Text, View } from "react-native";
import { Stack, useRouter } from "expo-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { CreditCard, Ticket, Trash2 } from "lucide-react-native";
import { festitaColors, festitaRadii } from "@festita/design-tokens";
import { useTranslation } from "@festita/i18n";
import type { MyTicketDto } from "@festita/shared";
import { Button } from "@/components/ui/button";
import { MobileTicketStub } from "@/components/payments/MobileTicketStub";
import { mobileApi, useMobileAuth } from "@/lib/auth";
import { brandLabel, usePaymentErrorMessage } from "@/lib/payments";

const C = festitaColors.light;

function isUpcoming(ticket: MyTicketDto) {
  return (
    (ticket.status === "paid" || ticket.status === "refund_pending") &&
    ticket.event !== null &&
    ticket.event.status !== "cancelled" &&
    new Date(ticket.event.endsAt ?? ticket.event.startsAt).getTime() > Date.now() - 6 * 60 * 60 * 1000
  );
}

export default function MobileTicketsScreen() {
  const { t } = useTranslation();
  const router = useRouter();
  const { user } = useMobileAuth();
  const queryClient = useQueryClient();
  const errorMessage = usePaymentErrorMessage();

  const ticketsQuery = useQuery({
    queryKey: ["my-tickets", user?.id],
    queryFn: () => mobileApi.listMyTickets(),
    enabled: Boolean(user),
  });
  const cardsQuery = useQuery({
    queryKey: ["saved-cards", user?.id],
    queryFn: () => mobileApi.listSavedCards(),
    enabled: Boolean(user),
  });

  const tickets = ticketsQuery.data?.tickets ?? [];
  const upcoming = tickets.filter(isUpcoming);
  const past = tickets.filter((tk) => !isUpcoming(tk));
  const cards = cardsQuery.data?.methods ?? [];

  const removeCard = (id: string) => {
    Alert.alert(t("tickets.removeCard"), undefined, [
      { text: t("common.cancel"), style: "cancel" },
      {
        text: t("tickets.removeCard"),
        style: "destructive",
        onPress: async () => {
          try {
            await mobileApi.deleteSavedCard(id);
            await queryClient.invalidateQueries({ queryKey: ["saved-cards", user?.id] });
          } catch (err) {
            Alert.alert(t("common.tryAgain"), errorMessage(err));
          }
        },
      },
    ]);
  };

  const renderTicket = (ticket: MyTicketDto) =>
    ticket.event ? (
      <Pressable
        key={ticket.orderId}
        accessibilityRole="link"
        onPress={() => router.push({ pathname: "/event/[slug]", params: { slug: ticket.event!.slug } })}
      >
        <MobileTicketStub ticket={ticket} event={ticket.event} holderName={user?.displayName ?? ""} />
      </Pressable>
    ) : (
      <View key={ticket.orderId} style={styles.card}>
        <Text style={styles.bold}>{ticket.eventTitle}</Text>
        <Text style={styles.sub}>
          {t("tickets.eventRemoved")} {t(`tickets.manage.status.${ticket.status}`)}
        </Text>
      </View>
    );

  return (
    <>
      <Stack.Screen options={{ title: t("tickets.myTickets"), headerBackTitle: "" }} />
      <ScrollView
        contentContainerStyle={styles.content}
        refreshControl={
          <RefreshControl
            refreshing={ticketsQuery.isRefetching}
            onRefresh={() => void Promise.all([ticketsQuery.refetch(), cardsQuery.refetch()])}
          />
        }
      >
        <Text style={styles.sub}>{t("tickets.myTicketsDesc")}</Text>

        {ticketsQuery.isSuccess && tickets.length === 0 && (
          <View style={[styles.card, { alignItems: "center", gap: 10, paddingVertical: 28 }]}>
            <Ticket size={30} color={C.graphite} />
            <Text style={[styles.sub, { textAlign: "center" }]}>{t("tickets.myTicketsEmpty")}</Text>
            <Button label={t("tickets.findEvents")} compact onPress={() => router.push("/")} />
          </View>
        )}

        {upcoming.length > 0 && (
          <View style={{ gap: 16 }}>
            <Text style={styles.sectionTitle}>{t("tickets.upcomingTickets")}</Text>
            {upcoming.map(renderTicket)}
          </View>
        )}

        {past.length > 0 && (
          <View style={{ gap: 14 }}>
            <Text style={styles.sectionTitle}>{t("tickets.pastTickets")}</Text>
            {past.map(renderTicket)}
          </View>
        )}

        <View style={{ gap: 10 }}>
          <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
            <CreditCard size={18} color={C.graphite} />
            <Text style={styles.sectionTitle}>{t("tickets.savedCardsTitle")}</Text>
          </View>
          {cards.length === 0 ? (
            <Text style={styles.sub}>{t("tickets.savedCardsEmpty")}</Text>
          ) : (
            <View style={styles.card}>
              {cards.map((card, i) => (
                <View key={card.id} style={[styles.cardRow, i > 0 && styles.cardRowBorder]}>
                  <View style={{ flex: 1 }}>
                    <Text style={styles.bold}>
                      {brandLabel(card.brand)} •••• {card.last4}
                    </Text>
                    <Text style={styles.sub}>
                      {t("tickets.cardExpires", { month: String(card.expMonth).padStart(2, "0"), year: card.expYear })}
                    </Text>
                  </View>
                  <Pressable
                    onPress={() => removeCard(card.id)}
                    hitSlop={10}
                    accessibilityLabel={`${t("tickets.removeCard")} ${brandLabel(card.brand)} ${card.last4}`}
                  >
                    <Trash2 size={18} color={C.crimson} />
                  </Pressable>
                </View>
              ))}
            </View>
          )}
        </View>
      </ScrollView>
    </>
  );
}

const styles = StyleSheet.create({
  content: { padding: 16, paddingBottom: 48, gap: 24 },
  sectionTitle: { fontSize: 18, fontWeight: "800", color: C.ink },
  sub: { fontSize: 13, lineHeight: 19, color: C.graphite },
  bold: { fontSize: 15, fontWeight: "700", color: C.ink, fontVariant: ["tabular-nums"] },
  card: {
    backgroundColor: C.surface,
    borderRadius: festitaRadii.poster,
    borderWidth: 1,
    borderColor: C.hairline,
    padding: 14,
  },
  cardRow: { flexDirection: "row", alignItems: "center", gap: 12, paddingVertical: 8 },
  cardRowBorder: { borderTopWidth: 1, borderTopColor: C.hairline },
});
