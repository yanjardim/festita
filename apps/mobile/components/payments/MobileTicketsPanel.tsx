import * as React from "react";
import { Alert, AppState, Linking, Pressable, StyleSheet, Text, View } from "react-native";
import * as ExpoLinking from "expo-linking";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { BadgeCheck, Landmark, RefreshCw, Ticket } from "lucide-react-native";
import { festitaColors, festitaRadii } from "@festita/design-tokens";
import { formatShortDate, normalizeLocale, useTranslation } from "@festita/i18n";
import {
  REFUND_POLICIES,
  centsToPriceInput,
  parsePriceInputToCents,
  TICKET_MAX_PRICE_CENTS,
  TICKET_MIN_PRICE_CENTS,
  type EventDetailDto,
  type PayoutEstimateDto,
  type RefundPolicy,
  type TicketingMode,
} from "@festita/shared";
import { Button } from "@/components/ui/button";
import { Badge, Input } from "@/components/ui/card";
import { UserAvatar } from "@/components/ui/UserAvatar";
import { mobileApi } from "@/lib/auth";
import { useMoney, usePaymentErrorMessage } from "@/lib/payments";

const C = festitaColors.light;

export function MobileTicketsPanel({
  event,
  isPrimaryHost,
  onUpdated,
}: {
  event: EventDetailDto;
  isPrimaryHost: boolean;
  onUpdated: () => Promise<unknown>;
}) {
  const { t, i18n } = useTranslation();
  const locale = normalizeLocale(i18n.language);
  const money = useMoney();
  const errorMessage = usePaymentErrorMessage();
  const queryClient = useQueryClient();

  const currentMode: TicketingMode = event.ticketing ? "paid" : "free";
  const [mode, setMode] = React.useState<TicketingMode>(currentMode);
  const [price, setPrice] = React.useState(centsToPriceInput(event.ticketing?.priceCents ?? 4000));
  const [policy, setPolicy] = React.useState<RefundPolicy>(event.ticketingDetail?.refundPolicy ?? "until_48h");
  const [saving, setSaving] = React.useState(false);
  const [startingOnboarding, setStartingOnboarding] = React.useState(false);
  const [estimate, setEstimate] = React.useState<PayoutEstimateDto | null>(null);

  React.useEffect(() => {
    setMode(event.ticketing ? "paid" : "free");
    if (event.ticketing?.priceCents) setPrice(centsToPriceInput(event.ticketing.priceCents));
    if (event.ticketingDetail?.refundPolicy) setPolicy(event.ticketingDetail.refundPolicy);
  }, [event.ticketing, event.ticketingDetail?.refundPolicy]);

  const community = event.community ?? null;
  const canManagePayouts = event.canManagePayouts ?? isPrimaryHost;
  const canReadPayoutStatus = community ? event.canManage : isPrimaryHost;

  const accountQuery = useQuery({
    queryKey: community ? ["community-payout-account", community.slug] : ["payout-account"],
    queryFn: () =>
      community
        ? mobileApi.getCommunityPayoutAccount(community.slug)
        : mobileApi.getPayoutAccount(),
    enabled: canReadPayoutStatus,
  });
  const account = accountQuery.data?.account ?? null;
  const payoutsReady = Boolean(account?.chargesEnabled);

  const salesQuery = useQuery({
    queryKey: ["ticket-sales", event.slug],
    queryFn: () => mobileApi.getTicketSales(event.slug),
    enabled: currentMode === "paid" || event.goingCount > 0,
    refetchInterval: currentMode === "paid" ? 15_000 : false,
  });
  const sales = salesQuery.data ?? null;

  // Onboarding happens in the system browser; re-check the account when the app comes back.
  const refetchAccount = accountQuery.refetch;
  React.useEffect(() => {
    if (!canReadPayoutStatus) return;
    const sub = AppState.addEventListener("change", (state) => {
      if (state === "active") void refetchAccount();
    });
    return () => sub.remove();
  }, [canReadPayoutStatus, refetchAccount]);

  const priceCents = parsePriceInputToCents(price);
  const priceValid = priceCents !== null && priceCents >= TICKET_MIN_PRICE_CENTS && priceCents <= TICKET_MAX_PRICE_CENTS;

  React.useEffect(() => {
    if (mode !== "paid" || !priceValid || priceCents === null) {
      setEstimate(null);
      return;
    }
    const id = setTimeout(() => {
      void mobileApi
        .estimatePayout(priceCents)
        .then(setEstimate)
        .catch(() => setEstimate(null));
    }, 250);
    return () => clearTimeout(id);
  }, [mode, priceCents, priceValid]);

  const startOnboarding = async () => {
    setStartingOnboarding(true);
    try {
      const returnUrl = ExpoLinking.createURL(`/manage/${event.slug}`);
      const { account: next } = community
        ? await mobileApi.startCommunityPayoutOnboarding(community.slug, returnUrl)
        : await mobileApi.startPayoutOnboarding(returnUrl);
      if (next.onboardingUrl) await Linking.openURL(next.onboardingUrl);
      else await accountQuery.refetch();
    } catch (err) {
      Alert.alert(t("common.tryAgain"), errorMessage(err));
    } finally {
      setStartingOnboarding(false);
    }
  };

  const save = async (confirmRefundAll?: boolean) => {
    setSaving(true);
    try {
      if (mode === "paid") {
        await mobileApi.updateTicketing(event.slug, { mode: "paid", priceCents: priceCents!, refundPolicy: policy });
      } else {
        await mobileApi.updateTicketing(event.slug, { mode: "free", confirmRefundAll });
      }
      await onUpdated();
      void queryClient.invalidateQueries({ queryKey: ["ticket-sales", event.slug] });
      Alert.alert(mode === "free" && currentMode === "paid" ? t("tickets.manage.madeFree") : t("tickets.manage.pricingSaved"));
    } catch (err) {
      Alert.alert(t("common.tryAgain"), errorMessage(err));
    } finally {
      setSaving(false);
    }
  };

  const onSave = () => {
    const sold = sales?.ticketsSold ?? 0;
    if (mode === "free" && currentMode === "paid" && sold > 0) {
      Alert.alert(t("tickets.manage.switchToFreeTitle"), t("tickets.manage.switchToFreeBody", { count: sold }), [
        { text: t("common.cancel"), style: "cancel" },
        { text: t("tickets.manage.switchToFreeConfirm"), style: "destructive", onPress: () => void save(true) },
      ]);
      return;
    }
    void save();
  };

  const dirty =
    mode !== currentMode ||
    (mode === "paid" && (priceCents !== event.ticketing?.priceCents || policy !== event.ticketingDetail?.refundPolicy));
  const canEdit = (community ? event.canManage : isPrimaryHost) && event.status !== "cancelled";
  const pct = sales ? (sales.platformFeeBps / 100).toLocaleString(locale) : "5";

  return (
    <View style={{ gap: 14 }}>
      {/* Payouts */}
      <View style={styles.card}>
        <View style={styles.between}>
          <View style={styles.headerRow}>
            <Landmark size={18} color={C.graphite} />
            <Text style={styles.title}>
              {community ? t("communities.settings.payoutsTitle") : t("tickets.manage.payoutsTitle")}
            </Text>
          </View>
          {payoutsReady && <Badge label={t("tickets.manage.payoutsActive")} tone="going" />}
        </View>
        {payoutsReady ? (
          <View style={styles.headerRow}>
            <BadgeCheck size={14} color={C.verdigrisDeep} />
            <Text style={styles.sub}>{account?.displayName ?? t("communities.settings.payoutsActive")}</Text>
          </View>
        ) : !canManagePayouts ? (
          <Text style={styles.sub}>
            {community ? t("communities.settings.payoutsOwnerOnly") : t("tickets.manage.payoutsHostOnly")}
          </Text>
        ) : (
          <>
            <Text style={styles.sub}>
              {community ? t("communities.settings.payoutsNeeded") : t("tickets.manage.payoutsBody")}
            </Text>
            {account && <Text style={styles.pending}>{t("tickets.manage.payoutsPending")}</Text>}
            <Button
              label={account ? t("tickets.manage.payoutsContinue") : t("tickets.manage.payoutsSetup")}
              disabled={startingOnboarding}
              onPress={() => void startOnboarding()}
            />
            {account && (
              <Button
                label={t("tickets.manage.payoutsRefresh")}
                variant="outline"
                compact
                icon={<RefreshCw size={14} color={C.ink} />}
                onPress={() => void accountQuery.refetch()}
              />
            )}
          </>
        )}
      </View>

      {/* Admission */}
      <View style={styles.card}>
        <View style={styles.headerRow}>
          <Ticket size={18} color={C.graphite} />
          <Text style={styles.title}>{t("tickets.manage.admissionTitle")}</Text>
        </View>

        <View style={{ flexDirection: "row", gap: 8 }} accessibilityRole="radiogroup">
          {(["free", "paid"] as const).map((m) => {
            const active = mode === m;
            const disabled = !canEdit || (m === "paid" && !payoutsReady && currentMode !== "paid");
            return (
              <Pressable
                key={m}
                accessibilityRole="radio"
                accessibilityState={{ checked: active, disabled }}
                disabled={disabled}
                onPress={() => setMode(m)}
                style={[styles.modeBtn, active && styles.modeBtnActive, disabled && { opacity: 0.5 }]}
              >
                <Text style={[styles.modeTitle, active && { color: C.canvas }]}>
                  {m === "free" ? t("tickets.manage.free") : t("tickets.manage.paid")}
                </Text>
                <Text style={[styles.modeHint, active && { color: C.canvas, opacity: 0.8 }]}>
                  {m === "free" ? t("tickets.manage.freeHint") : t("tickets.manage.paidHint")}
                </Text>
              </Pressable>
            );
          })}
        </View>

        {mode === "paid" && (
          <View style={{ gap: 12 }}>
            <View style={{ gap: 4 }}>
              <Text style={styles.label}>{t("tickets.manage.priceLabel")}</Text>
              <Input
                keyboardType="decimal-pad"
                value={price}
                editable={canEdit}
                onChangeText={(v) => setPrice(v.replace(/[^\d.,]/g, ""))}
                style={{ fontSize: 18, fontWeight: "700", fontVariant: ["tabular-nums"] }}
              />
              <Text style={[styles.hint, !priceValid && { color: C.crimson }]}>{t("tickets.manage.priceHint")}</Text>
            </View>

            {estimate && (
              <View style={styles.estimate}>
                <Text style={styles.estimateTitle}>{t("tickets.manage.youReceive", { amount: money(estimate.netCents) })}</Text>
                <Text style={styles.hint}>
                  {t("tickets.manage.feeBreakdown", {
                    fee: money(estimate.platformFeeCents),
                    pct,
                    processing: money(estimate.processingFeeCents),
                  })}
                </Text>
              </View>
            )}

            <View style={{ gap: 6 }} accessibilityRole="radiogroup">
              <Text style={styles.label}>{t("tickets.manage.refundPolicyLabel")}</Text>
              {REFUND_POLICIES.map((p) => {
                const checked = policy === p;
                return (
                  <Pressable
                    key={p}
                    accessibilityRole="radio"
                    accessibilityState={{ checked }}
                    disabled={!canEdit}
                    onPress={() => setPolicy(p)}
                    style={[styles.policy, checked && styles.policyActive]}
                  >
                    <View style={[styles.radio, checked && styles.radioActive]} />
                    <Text style={styles.policyText}>{t(`tickets.refundPolicy.${p}`)}</Text>
                  </Pressable>
                );
              })}
            </View>

            <Text style={styles.hint}>
              {currentMode === "paid" ? t("tickets.manage.priceChangeNote") : t("tickets.manage.existingRsvpNote")}
            </Text>
          </View>
        )}

        {canEdit && (
          <Button
            label={
              mode === "free" && currentMode === "paid"
                ? t("tickets.manage.switchToFree")
                : currentMode === "paid"
                  ? t("tickets.manage.savePricing")
                  : t("tickets.manage.startSelling")
            }
            variant={mode === "free" && currentMode === "paid" ? "destructive" : "primary"}
            disabled={saving || !dirty || (mode === "paid" && (!priceValid || !payoutsReady))}
            onPress={onSave}
          />
        )}
      </View>

      {/* Sales */}
      <View style={styles.card}>
        <Text style={styles.title}>{t("tickets.manage.salesTitle")}</Text>
        {!sales || (sales.ticketsSold === 0 && sales.orders.length === 0) ? (
          <Text style={styles.sub}>{t("tickets.manage.noSales")}</Text>
        ) : (
          <>
            <View style={[styles.between, styles.salesHead]}>
              <View>
                <Text style={styles.label}>{t("tickets.manage.net")}</Text>
                <Text style={styles.net}>{money(sales.netCents, sales.currency)}</Text>
              </View>
              <View style={{ alignItems: "flex-end" }}>
                <Text style={styles.label}>{t("tickets.manage.sold")}</Text>
                <Text style={styles.sold}>
                  {sales.ticketsSold}
                  {sales.capacity !== null && <Text style={styles.soldCap}>/{sales.capacity}</Text>}
                </Text>
              </View>
            </View>

            <Row label={t("tickets.manage.gross")} value={money(sales.grossCents, sales.currency)} />
            <Row label={t("tickets.manage.festitaFee")} value={`−${money(sales.platformFeeCents, sales.currency)}`} />
            <Row label={t("tickets.manage.processingFee")} value={`−${money(sales.processingFeeCents, sales.currency)}`} />
            {sales.refundedCents > 0 && (
              <Row label={t("tickets.manage.refunded")} value={money(sales.refundedCents, sales.currency)} />
            )}

            {(sales.pendingHolds > 0 || sales.waitlistCount > 0) && (
              <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 6 }}>
                {sales.pendingHolds > 0 && (
                  <Badge label={t("tickets.manage.checkingOut", { count: sales.pendingHolds })} tone="marigold" />
                )}
                {sales.waitlistCount > 0 && (
                  <Badge label={t("tickets.manage.waitlisted", { count: sales.waitlistCount })} tone="fiesta" />
                )}
              </View>
            )}

            <Text style={[styles.label, { marginTop: 6 }]}>{t("tickets.manage.ordersTitle")}</Text>
            {sales.orders.map((o) => {
              const name = o.buyer?.displayName ?? t("tickets.manage.guestFallback");
              const struck = o.status === "refunded" || o.status === "refund_pending";
              return (
                <View key={o.id} style={styles.order}>
                  <UserAvatar name={name} avatarUrl={o.buyer?.avatarUrl ?? null} size={30} />
                  <View style={{ flex: 1 }}>
                    <Text style={styles.orderName} numberOfLines={1}>
                      {name}
                    </Text>
                    <Text style={styles.hint}>
                      {t(`tickets.manage.status.${o.status}`)}
                      {o.method ? `, ${t(`tickets.manage.method.${o.method}`)}` : ""}
                      {o.paidAt ? `, ${formatShortDate(o.paidAt, locale)}` : ""}
                    </Text>
                  </View>
                  <Text
                    style={[
                      styles.orderAmount,
                      o.status !== "paid" && { color: C.graphite },
                      struck && { textDecorationLine: "line-through" },
                    ]}
                  >
                    {money(o.subtotalCents, sales.currency)}
                  </Text>
                </View>
              );
            })}
          </>
        )}
      </View>
    </View>
  );
}

function Row({ label, value }: { label: string; value: string }) {
  return (
    <View style={styles.between}>
      <Text style={styles.sub}>{label}</Text>
      <Text style={styles.rowValue}>{value}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    backgroundColor: C.surface,
    borderRadius: festitaRadii.poster,
    borderWidth: 1,
    borderColor: C.hairline,
    padding: 14,
    gap: 10,
  },
  headerRow: { flexDirection: "row", alignItems: "center", gap: 8 },
  between: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 10 },
  title: { fontSize: 16, fontWeight: "800", color: C.ink },
  sub: { fontSize: 13, lineHeight: 19, color: C.graphite },
  hint: { fontSize: 12, lineHeight: 17, color: C.graphite },
  label: { fontSize: 12, fontWeight: "700", color: C.ink },
  pending: { fontSize: 12, fontWeight: "700", color: C.marigoldInk },
  modeBtn: {
    flex: 1,
    borderRadius: festitaRadii.control,
    borderWidth: 1,
    borderColor: C.hairline,
    backgroundColor: C.surface,
    padding: 12,
    gap: 2,
  },
  modeBtnActive: { backgroundColor: C.ink, borderColor: C.ink },
  modeTitle: { fontSize: 14, fontWeight: "800", color: C.ink },
  modeHint: { fontSize: 12, color: C.graphite },
  estimate: { backgroundColor: C.verdigrisTint, borderRadius: festitaRadii.control, padding: 12, gap: 2 },
  estimateTitle: { fontSize: 14, fontWeight: "800", color: C.verdigrisDeep, fontVariant: ["tabular-nums"] },
  policy: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    borderRadius: festitaRadii.control,
    borderWidth: 1,
    borderColor: C.hairline,
    paddingHorizontal: 12,
    paddingVertical: 10,
  },
  policyActive: { borderColor: C.fiesta, backgroundColor: C.fiestaTint },
  policyText: { fontSize: 14, color: C.ink },
  radio: { width: 16, height: 16, borderRadius: 8, borderWidth: 2, borderColor: C.graphite },
  radioActive: { borderColor: C.fiesta, backgroundColor: C.fiesta },
  salesHead: { alignItems: "flex-end", borderBottomWidth: 1, borderBottomColor: C.hairline, paddingBottom: 12 },
  net: { fontSize: 30, fontWeight: "800", color: C.verdigrisDeep, fontVariant: ["tabular-nums"] },
  sold: { fontSize: 22, fontWeight: "800", color: C.ink, fontVariant: ["tabular-nums"] },
  soldCap: { fontSize: 14, color: C.graphite },
  rowValue: { fontSize: 13, fontWeight: "700", color: C.ink, fontVariant: ["tabular-nums"] },
  order: { flexDirection: "row", alignItems: "center", gap: 10, paddingVertical: 6 },
  orderName: { fontSize: 14, fontWeight: "700", color: C.ink },
  orderAmount: { fontSize: 14, fontWeight: "800", color: C.ink, fontVariant: ["tabular-nums"] },
});
