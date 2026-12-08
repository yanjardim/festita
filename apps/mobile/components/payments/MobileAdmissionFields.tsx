import * as React from "react";
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from "react-native";
import Reanimated, { ReduceMotion, ZoomIn } from "react-native-reanimated";
import { Check, Gift, Landmark, RefreshCw, Ticket } from "lucide-react-native";
import { festitaColors, festitaRadii } from "@festita/design-tokens";
import { useTranslation } from "@festita/i18n";
import { REFUND_POLICIES, type PayoutAccountDto, type PayoutEstimateDto, type RefundPolicy, type TicketingMode } from "@festita/shared";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/card";
import { useMoney } from "@/lib/payments";

const C = festitaColors.light;

/** Free vs paid admission for the create screen, with price, refund policy, estimate and payout setup. */
export function MobileAdmissionFields({
  mode,
  onModeChange,
  price,
  onPriceChange,
  priceValid,
  policy,
  onPolicyChange,
  estimate,
  feePct,
  account,
  accountLoading,
  onStartOnboarding,
  startingOnboarding,
  onRefreshAccount,
  canConnectPayouts = true,
  payoutOwnerOnlyMessage,
}: {
  mode: TicketingMode;
  onModeChange: (mode: TicketingMode) => void;
  price: string;
  onPriceChange: (value: string) => void;
  priceValid: boolean;
  policy: RefundPolicy;
  onPolicyChange: (policy: RefundPolicy) => void;
  estimate: PayoutEstimateDto | null;
  feePct: string;
  account: PayoutAccountDto | null;
  accountLoading: boolean;
  onStartOnboarding: () => void;
  startingOnboarding: boolean;
  onRefreshAccount: () => void;
  canConnectPayouts?: boolean;
  payoutOwnerOnlyMessage?: string;
}) {
  const { t } = useTranslation();
  const money = useMoney();
  const showPriceError = price.trim() !== "" && !priceValid;

  return (
    <View style={{ gap: 12 }}>
      <View style={styles.modeRow} accessibilityRole="radiogroup" accessibilityLabel={t("tickets.manage.admissionTitle")}>
        {(["free", "paid"] as const).map((m) => {
          const selected = mode === m;
          const Icon = m === "free" ? Gift : Ticket;
          return (
            <Pressable
              key={m}
              accessibilityRole="radio"
              accessibilityState={{ checked: selected }}
              onPress={() => onModeChange(m)}
              style={[styles.modeBtn, selected && styles.modeBtnActive]}
            >
              <View style={styles.modeTop}>
                <View style={[styles.modeIcon, selected && styles.modeIconActive]}>
                  <Icon size={14} color={selected ? C.marigold : C.graphite} />
                </View>
                <View style={[styles.modeDot, selected && styles.modeDotActive]}>
                  {selected && <Check size={10} color={C.stage} strokeWidth={3} />}
                </View>
              </View>
              <Text style={[styles.modeTitle, selected && { color: C.stageInk }]}>
                {m === "free" ? t("tickets.manage.free") : t("tickets.create.paidTitle")}
              </Text>
              <Text style={[styles.modeHint, selected && { color: C.stageMuted }]}>
                {m === "free" ? t("tickets.manage.freeHint") : t("tickets.manage.paidHint")}
              </Text>
            </Pressable>
          );
        })}
      </View>

      {mode === "paid" && (
        <View style={{ gap: 12 }}>
          {!accountLoading &&
            (account?.chargesEnabled ? (
              <View style={styles.readyRow}>
                <Landmark size={13} color={C.verdigrisDeep} />
                <Text style={styles.readyText}>
                  {account.displayName
                    ? t("tickets.create.payoutsReady", { name: account.displayName })
                    : t("tickets.create.payoutsReadyFallback")}
                </Text>
              </View>
            ) : (
              <View style={styles.payoutBox}>
                <View style={styles.readyRow}>
                  <Landmark size={15} color={C.marigoldInk} />
                  <Text style={[styles.payoutTitle, { flex: 1 }]}>{t("tickets.create.payoutsNeededTitle")}</Text>
                </View>
                <Text style={styles.payoutBody}>
                  {!canConnectPayouts && payoutOwnerOnlyMessage
                    ? payoutOwnerOnlyMessage
                    : account
                      ? t("tickets.create.payoutsPendingBody")
                      : t("tickets.create.payoutsNeededBody")}
                </Text>
                {canConnectPayouts && (
                  <Button
                    label={account ? t("tickets.manage.payoutsContinue") : t("tickets.manage.payoutsSetup")}
                    variant="ink"
                    compact
                    disabled={startingOnboarding}
                    onPress={onStartOnboarding}
                  />
                )}
                {(account || !canConnectPayouts) && (
                  <Button
                    label={t("tickets.manage.payoutsRefresh")}
                    variant="outline"
                    compact
                    icon={<RefreshCw size={14} color={C.ink} />}
                    onPress={onRefreshAccount}
                  />
                )}
              </View>
            ))}

          <View style={{ gap: 6 }}>
            <Text style={styles.label}>{t("tickets.manage.priceLabel")}</Text>
            <View>
              <Text style={styles.currency} pointerEvents="none">
                R$
              </Text>
              <Input
                keyboardType="decimal-pad"
                value={price}
                onChangeText={(v) => onPriceChange(v.replace(/[^\d.,]/g, ""))}
                accessibilityLabel={t("tickets.manage.priceLabel")}
                style={styles.priceInput}
              />
            </View>
            <Text style={[styles.hint, showPriceError && { color: C.crimson }]}>{t("tickets.manage.priceHint")}</Text>
          </View>

          {estimate && (
            <View style={styles.estimate} accessibilityLiveRegion="polite">
              <Text style={styles.estimateTitle}>{t("tickets.manage.youReceive", { amount: money(estimate.netCents) })}</Text>
              <Text style={styles.hint}>
                {t("tickets.manage.feeBreakdown", {
                  fee: money(estimate.platformFeeCents),
                  pct: feePct,
                  processing: money(estimate.processingFeeCents),
                })}
              </Text>
            </View>
          )}

          <View style={{ gap: 6 }} accessibilityRole="radiogroup" accessibilityLabel={t("tickets.manage.refundPolicyLabel")}>
            <Text style={styles.label}>{t("tickets.manage.refundPolicyLabel")}</Text>
            <View style={styles.chips}>
              {REFUND_POLICIES.map((p) => {
                const selected = policy === p;
                return (
                  <Pressable
                    key={p}
                    accessibilityRole="radio"
                    accessibilityState={{ checked: selected }}
                    onPress={() => onPolicyChange(p)}
                    style={[styles.chip, selected && styles.chipActive]}
                  >
                    <Text style={[styles.chipText, selected && { color: C.canvas }]}>{t(`tickets.refundPolicy.${p}`)}</Text>
                  </Pressable>
                );
              })}
            </View>
          </View>

          <Text style={styles.hint}>
            {t("tickets.paidEventNote")} {t("tickets.create.paidCapacityHint")}
          </Text>
        </View>
      )}
    </View>
  );
}

/** The ticket stub's marigold seal, stamped onto the create poster preview once a price is set. */
export function MobilePosterPriceSeal({ priceCents }: { priceCents: number }) {
  const { t } = useTranslation();
  const money = useMoney();
  return (
    <Reanimated.View
      entering={ZoomIn.duration(380).reduceMotion(ReduceMotion.System)}
      style={styles.sealWrap}
      pointerEvents="none"
      accessible
      accessibilityLabel={`${t("tickets.ticketLabel")} ${money(priceCents)}`}
    >
      <View style={styles.seal}>
        <View style={styles.sealInner} />
        <Text style={styles.sealLabel}>{t("tickets.ticketLabel")}</Text>
        <Text style={styles.sealPrice}>{money(priceCents)}</Text>
      </View>
    </Reanimated.View>
  );
}

const styles = StyleSheet.create({
  modeRow: { flexDirection: "row", gap: 8 },
  modeBtn: {
    flex: 1,
    gap: 4,
    padding: 12,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: C.hairline,
    backgroundColor: C.surface,
  },
  modeBtnActive: { backgroundColor: C.stage, borderColor: C.stage },
  modeTop: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", marginBottom: 4 },
  modeIcon: { width: 28, height: 28, borderRadius: 8, alignItems: "center", justifyContent: "center", backgroundColor: C.canvas },
  modeIconActive: { backgroundColor: "rgba(248, 246, 241, 0.12)" },
  modeDot: { width: 16, height: 16, borderRadius: 8, borderWidth: 1, borderColor: C.graphite, alignItems: "center", justifyContent: "center" },
  modeDotActive: { backgroundColor: C.marigold, borderColor: C.marigold },
  modeTitle: { fontSize: 13, fontWeight: "800", color: C.ink },
  modeHint: { fontSize: 11, lineHeight: 15, color: C.graphite },
  readyRow: { flexDirection: "row", alignItems: "center", gap: 6 },
  readyText: { fontSize: 12, fontWeight: "700", color: C.verdigrisDeep },
  payoutBox: { gap: 8, borderWidth: 1, borderColor: C.marigold, backgroundColor: C.marigoldTint, borderRadius: 14, padding: 12 },
  payoutTitle: { fontSize: 14, fontWeight: "800", color: C.marigoldInk },
  payoutBody: { fontSize: 12, lineHeight: 17, color: C.marigoldInk },
  label: { fontSize: 12, fontWeight: "700", color: C.ink },
  hint: { fontSize: 12, lineHeight: 17, color: C.graphite },
  currency: {
    position: "absolute",
    left: 14,
    top: 0,
    bottom: 0,
    zIndex: 1,
    textAlignVertical: "center",
    lineHeight: 52,
    fontSize: 18,
    fontWeight: "800",
    color: C.graphite,
  },
  priceInput: { height: 52, paddingLeft: 46, fontSize: 24, fontWeight: "800", fontVariant: ["tabular-nums"] },
  estimate: { gap: 2, backgroundColor: C.verdigrisTint, borderRadius: 12, padding: 12 },
  estimateTitle: { fontSize: 14, fontWeight: "800", color: C.verdigrisDeep, fontVariant: ["tabular-nums"] },
  chips: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  chip: {
    paddingHorizontal: 13,
    paddingVertical: 8,
    borderRadius: festitaRadii.pill,
    borderWidth: 1,
    borderColor: C.hairline,
    backgroundColor: C.surface,
  },
  chipActive: { backgroundColor: C.ink, borderColor: C.ink },
  chipText: { fontSize: 12, fontWeight: "700", color: C.ink },
  sealWrap: { position: "absolute", top: 12, right: 12 },
  seal: {
    width: 84,
    height: 84,
    borderRadius: 42,
    borderWidth: 3,
    borderColor: C.marigold,
    backgroundColor: "rgba(11, 31, 30, 0.78)",
    alignItems: "center",
    justifyContent: "center",
    transform: [{ rotate: "-9deg" }],
  },
  sealInner: {
    position: "absolute",
    top: 4,
    left: 4,
    right: 4,
    bottom: 4,
    borderRadius: 36,
    borderWidth: 1,
    borderStyle: "dashed",
    borderColor: C.marigold,
  },
  sealLabel: { color: C.marigold, fontSize: 10, fontWeight: "700" },
  sealPrice: { color: C.marigold, fontSize: 15, fontWeight: "800", fontVariant: ["tabular-nums"] },
});
