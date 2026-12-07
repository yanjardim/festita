import * as React from "react";
import { ActivityIndicator, Linking, Modal, Pressable, Share, StyleSheet, Switch, Text, View } from "react-native";
import { SvgXml } from "react-native-svg";
import { Check, CreditCard, Lock, QrCode, Timer, X } from "lucide-react-native";
import { festitaColors, festitaRadii } from "@festita/design-tokens";
import { useTranslation } from "@festita/i18n";
import type { EventDetailDto, PaymentMethodType, SavedPaymentMethodDto, TicketOrderDto } from "@festita/shared";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/card";
import { KeyboardFormScrollView, KeyboardSheetAvoider } from "@/components/ui/keyboard";
import { mobileApi } from "@/lib/auth";
import { brandLabel, useCountdown, useMoney, usePaymentErrorMessage, usePaymentsConfig } from "@/lib/payments";

const C = festitaColors.light;

type Phase = "starting" | "form" | "submitting" | "processing" | "pix" | "auth" | "paid" | "expired" | "error";

interface CardInput {
  number: string;
  expiry: string;
  cvc: string;
  holderName: string;
}

const EMPTY_CARD: CardInput = { number: "", expiry: "", cvc: "", holderName: "" };

const formatNumber = (raw: string) =>
  raw
    .replace(/\D/g, "")
    .slice(0, 19)
    .replace(/(\d{4})(?=\d)/g, "$1 ");
const formatExpiry = (raw: string) => {
  const d = raw.replace(/\D/g, "").slice(0, 4);
  return d.length > 2 ? `${d.slice(0, 2)}/${d.slice(2)}` : d;
};
const cardComplete = (c: CardInput) =>
  c.number.replace(/\D/g, "").length >= 13 && /^\d{2}\/\d{2}$/.test(c.expiry) && /^\d{3,4}$/.test(c.cvc) && c.holderName.trim().length >= 2;

export function MobileCheckoutSheet({
  event,
  visible,
  onClose,
  onEventUpdated,
}: {
  event: EventDetailDto;
  visible: boolean;
  onClose: () => void;
  onEventUpdated: () => void;
}) {
  const { t } = useTranslation();
  const money = useMoney();
  const errorMessage = usePaymentErrorMessage();
  const config = usePaymentsConfig();

  const [phase, setPhase] = React.useState<Phase>("starting");
  const [order, setOrder] = React.useState<TicketOrderDto | null>(null);
  const [error, setError] = React.useState<string | null>(null);
  const [method, setMethod] = React.useState<PaymentMethodType>("card");
  const [savedCards, setSavedCards] = React.useState<SavedPaymentMethodDto[]>([]);
  const [selectedCard, setSelectedCard] = React.useState<string>("new");
  const [card, setCard] = React.useState<CardInput>(EMPTY_CARD);
  const [saveCard, setSaveCard] = React.useState(false);
  const [installments, setInstallments] = React.useState(1);
  const holdLeft = useCountdown(order?.status === "pending" ? order.holdExpiresAt : null);

  const applyOrder = React.useCallback(
    (next: TicketOrderDto) => {
      setOrder(next);
      if (next.status === "paid") {
        setPhase("paid");
        onEventUpdated();
        return;
      }
      if (next.status !== "pending") return setPhase("expired");
      const pay = next.payment;
      if (!pay) return setPhase("form");
      if (pay.status === "processing") return setPhase("processing");
      if (pay.status === "requires_action") return setPhase(pay.nextAction?.type === "pix" ? "pix" : "auth");
      if (pay.status === "failed") {
        setError(errorMessage(new Error(pay.failureMessage ?? t("tickets.checkout.failed")), pay.failureCode));
      }
      setPhase("form");
    },
    [errorMessage, onEventUpdated, t],
  );

  React.useEffect(() => {
    if (!visible) return;
    let alive = true;
    setPhase("starting");
    setError(null);
    void (async () => {
      try {
        const [{ order: started }, cards] = await Promise.all([
          mobileApi.startTicketCheckout(event.slug),
          mobileApi.listSavedCards().catch(() => ({ methods: [] as SavedPaymentMethodDto[] })),
        ]);
        if (!alive) return;
        setSavedCards(cards.methods);
        setSelectedCard(cards.methods[0]?.id ?? "new");
        applyOrder(started);
      } catch (err) {
        if (!alive) return;
        setError(errorMessage(err));
        setPhase("error");
      }
    })();
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [visible, event.slug]);

  React.useEffect(() => {
    if (!visible || !order || !["processing", "pix", "auth"].includes(phase)) return;
    const id = setInterval(() => {
      void mobileApi
        .getTicketOrder(order.id)
        .then((res) => applyOrder(res.order))
        .catch(() => undefined);
    }, 2000);
    return () => clearInterval(id);
  }, [visible, order, phase, applyOrder]);

  const option = order?.installmentOptions.find((o) => o.count === installments) ?? order?.installmentOptions[0];
  const totalCents = method === "card" ? (option?.totalCents ?? order?.subtotalCents ?? 0) : (order?.subtotalCents ?? 0);
  const methods = (config?.methods ?? ["card"]).filter((m) => m === "card" || m === "pix");
  const usingNewCard = selectedCard === "new" || savedCards.length === 0;
  const canPay = !!order && phase === "form" && (method === "pix" || (usingNewCard ? cardComplete(card) : true));
  const action = order?.payment?.nextAction ?? null;

  const pay = async () => {
    if (!order || !config) return;
    setPhase("submitting");
    setError(null);
    try {
      let res: { order: TicketOrderDto };
      if (method === "pix") {
        res = await mobileApi.payTicketOrder(order.id, { method: "pix" });
      } else {
        let cardToken: string | undefined;
        if (usingNewCard) {
          if (config.cardCollector.kind !== "sandbox_fields") throw new Error(t("tickets.checkout.failed"));
          const [mm, yy] = card.expiry.split("/");
          const tokenized = await mobileApi.tokenizeSandboxCard(config.cardCollector.tokenizeUrl, {
            number: card.number.replace(/\D/g, ""),
            expMonth: Number(mm),
            expYear: 2000 + Number(yy),
            cvc: card.cvc,
            holderName: card.holderName.trim(),
          });
          cardToken = tokenized.token;
        }
        res = await mobileApi.payTicketOrder(order.id, {
          method: "card",
          cardToken,
          savedPaymentMethodId: usingNewCard ? undefined : selectedCard,
          saveCard: usingNewCard && saveCard,
          installments,
        });
      }
      applyOrder(res.order);
      const url = res.order.payment?.nextAction?.type === "redirect" ? res.order.payment.nextAction.url : undefined;
      if (url) void Linking.openURL(url);
    } catch (err) {
      setError(errorMessage(err));
      setPhase("form");
    }
  };

  const release = async () => {
    if (order?.status === "pending") {
      await mobileApi.cancelTicketOrder(order.id).catch(() => undefined);
      onEventUpdated();
    }
    onClose();
  };

  const restart = () => {
    setPhase("starting");
    void mobileApi
      .startTicketCheckout(event.slug)
      .then((r) => applyOrder(r.order))
      .catch((err) => {
        setError(errorMessage(err));
        setPhase("error");
      });
  };

  return (
    <Modal visible={visible} animationType="slide" presentationStyle="pageSheet" onRequestClose={onClose}>
      <KeyboardSheetAvoider style={{ flex: 1, backgroundColor: C.canvas }}>
        <View style={styles.header}>
          <View style={{ flex: 1 }}>
            <Text style={styles.title}>{phase === "paid" ? t("tickets.checkout.paidTitle") : t("tickets.checkout.title")}</Text>
            <Text style={styles.sub} numberOfLines={1}>
              {event.title}
            </Text>
          </View>
          <Pressable onPress={onClose} hitSlop={12} accessibilityLabel={t("common.cancel")}>
            <X size={22} color={C.ink} />
          </Pressable>
        </View>

        <KeyboardFormScrollView contentContainerStyle={styles.content}>
          {phase === "starting" && <ActivityIndicator style={{ marginTop: 40 }} color={C.fiesta} />}

          {phase === "error" && (
            <View style={{ gap: 12 }}>
              <Text style={styles.error}>{error}</Text>
              <Button label={t("common.done")} variant="outline" onPress={onClose} />
            </View>
          )}

          {phase === "expired" && (
            <View style={{ gap: 12, alignItems: "center" }}>
              <Timer size={30} color={C.graphite} />
              <Text style={styles.bold}>{t("tickets.checkout.holdExpired")}</Text>
              <Button label={t("tickets.checkout.startAgain")} onPress={restart} style={{ alignSelf: "stretch" }} />
            </View>
          )}

          {phase === "paid" && (
            <View style={{ gap: 14, alignItems: "center", paddingTop: 20 }}>
              <View style={styles.successDot}>
                <Check size={28} color={C.verdigrisDeep} />
              </View>
              <Text style={[styles.sub, { textAlign: "center" }]}>{t("tickets.checkout.paidBody")}</Text>
              <Button label={t("tickets.checkout.viewTicket")} variant="going" onPress={onClose} style={{ alignSelf: "stretch" }} />
            </View>
          )}

          {order && ["form", "submitting", "processing", "pix", "auth"].includes(phase) && (
            <View style={{ gap: 16 }}>
              <View style={styles.summary}>
                <View style={styles.between}>
                  <Text style={styles.bold}>{t("tickets.checkout.summaryTicket", { name: order.ticketTypeName })}</Text>
                  <Text style={styles.num}>{money(order.subtotalCents, order.currency)}</Text>
                </View>
                {method === "card" && option && option.interestCents > 0 && (
                  <View style={styles.between}>
                    <Text style={styles.sub}>{t("tickets.checkout.interest")}</Text>
                    <Text style={styles.sub}>{money(option.interestCents, order.currency)}</Text>
                  </View>
                )}
                <View style={[styles.between, styles.totalRow]}>
                  <Text style={styles.bold}>{t("tickets.checkout.total")}</Text>
                  <Text style={styles.num}>{money(totalCents, order.currency)}</Text>
                </View>
                {holdLeft && (
                  <Text style={styles.hold}>{t("tickets.checkout.holdTimer", { time: holdLeft })}</Text>
                )}
              </View>

              {(phase === "form" || phase === "submitting") && (
                <>
                  {methods.length > 1 && (
                    <View style={styles.segment} accessibilityRole="radiogroup">
                      {methods.map((m) => (
                        <Pressable
                          key={m}
                          accessibilityRole="radio"
                          accessibilityState={{ checked: method === m }}
                          onPress={() => setMethod(m)}
                          style={[styles.segmentBtn, method === m && styles.segmentActive]}
                        >
                          {m === "card" ? (
                            <CreditCard size={16} color={method === m ? C.canvas : C.ink} />
                          ) : (
                            <QrCode size={16} color={method === m ? C.canvas : C.ink} />
                          )}
                          <Text style={[styles.bold, method === m && { color: C.canvas }]}>
                            {m === "card" ? t("tickets.checkout.methodCard") : t("tickets.checkout.methodPix")}
                          </Text>
                        </Pressable>
                      ))}
                    </View>
                  )}

                  {method === "card" && (
                    <View style={{ gap: 10 }}>
                      {savedCards.length > 0 &&
                        [...savedCards.map((c) => c.id), "new"].map((id) => {
                          const saved = savedCards.find((c) => c.id === id);
                          const checked = selectedCard === id;
                          return (
                            <Pressable
                              key={id}
                              accessibilityRole="radio"
                              accessibilityState={{ checked }}
                              onPress={() => setSelectedCard(id)}
                              style={[styles.cardOption, checked && styles.cardOptionActive]}
                            >
                              <View style={[styles.radio, checked && styles.radioActive]} />
                              <Text style={styles.bold}>
                                {saved ? `${brandLabel(saved.brand)} •••• ${saved.last4}` : t("tickets.checkout.useNewCard")}
                              </Text>
                            </Pressable>
                          );
                        })}

                      {usingNewCard && (
                        <View style={{ gap: 10 }}>
                          <Input
                            placeholder={t("tickets.checkout.cardNumber")}
                            keyboardType="number-pad"
                            autoComplete="cc-number"
                            value={card.number}
                            onChangeText={(v) => setCard({ ...card, number: formatNumber(v) })}
                          />
                          <View style={{ flexDirection: "row", gap: 10 }}>
                            <Input
                              style={{ flex: 1 }}
                              placeholder={t("tickets.checkout.expiryPlaceholder")}
                              keyboardType="number-pad"
                              autoComplete="cc-exp"
                              value={card.expiry}
                              onChangeText={(v) => setCard({ ...card, expiry: formatExpiry(v) })}
                            />
                            <Input
                              style={{ flex: 1 }}
                              placeholder={t("tickets.checkout.cvc")}
                              keyboardType="number-pad"
                              autoComplete="cc-csc"
                              secureTextEntry
                              value={card.cvc}
                              onChangeText={(v) => setCard({ ...card, cvc: v.replace(/\D/g, "").slice(0, 4) })}
                            />
                          </View>
                          <Input
                            placeholder={t("tickets.checkout.holderName")}
                            autoComplete="cc-name"
                            value={card.holderName}
                            onChangeText={(v) => setCard({ ...card, holderName: v })}
                          />
                          {config?.supportsSavedCards && (
                            <View style={styles.between}>
                              <Text style={styles.sub}>{t("tickets.checkout.saveCard")}</Text>
                              <Switch value={saveCard} onValueChange={setSaveCard} trackColor={{ true: C.fiesta }} />
                            </View>
                          )}
                        </View>
                      )}

                      {order.installmentOptions.length > 1 && (
                        <View style={{ gap: 6 }}>
                          <Text style={styles.label}>{t("tickets.checkout.installments")}</Text>
                          <View style={styles.chips}>
                            {order.installmentOptions.map((o) => (
                              <Pressable
                                key={o.count}
                                onPress={() => setInstallments(o.count)}
                                style={[styles.chip, installments === o.count && styles.chipActive]}
                              >
                                <Text style={[styles.chipText, installments === o.count && { color: C.canvas }]}>
                                  {t("tickets.checkout.installmentPlain", {
                                    count: o.count,
                                    amount: money(o.installmentCents, order.currency),
                                  })}
                                </Text>
                              </Pressable>
                            ))}
                          </View>
                        </View>
                      )}

                      <View style={{ flexDirection: "row", gap: 6 }}>
                        <Lock size={12} color={C.graphite} style={{ marginTop: 2 }} />
                        <Text style={[styles.sub, { flex: 1, fontSize: 12 }]}>{t("tickets.checkout.cardSecure")}</Text>
                      </View>
                    </View>
                  )}

                  {error && <Text style={styles.error}>{error}</Text>}

                  <Button
                    label={
                      method === "pix"
                        ? t("tickets.checkout.payPix", { amount: money(totalCents, order.currency) })
                        : t("tickets.checkout.pay", { amount: money(totalCents, order.currency) })
                    }
                    disabled={!canPay}
                    onPress={() => void pay()}
                  />
                </>
              )}

              {phase === "processing" && (
                <View style={{ alignItems: "center", gap: 10, paddingVertical: 20 }}>
                  <ActivityIndicator color={C.fiesta} />
                  <Text style={styles.bold}>{t("tickets.checkout.processing")}</Text>
                </View>
              )}

              {phase === "pix" && action?.pix && (
                <View style={{ alignItems: "center", gap: 10 }}>
                  <Text style={styles.bold}>{t("tickets.checkout.pixTitle")}</Text>
                  <Text style={[styles.sub, { textAlign: "center" }]}>{t("tickets.checkout.pixBody")}</Text>
                  <View style={styles.pixBox}>
                    <SvgXml xml={action.pix.qrCodeSvg} width={180} height={180} />
                  </View>
                  <Button
                    label={t("tickets.checkout.copyCode")}
                    variant="outline"
                    onPress={() => void Share.share({ message: action.pix!.copyPasteCode })}
                    style={{ alignSelf: "stretch" }}
                  />
                  {action.sandboxSimulateUrl && (
                    <Button
                      label={t("tickets.checkout.simulatePayment")}
                      variant="ink"
                      onPress={() => {
                        void mobileApi.simulateSandboxPayment(action.sandboxSimulateUrl!).then(() => setPhase("processing"));
                      }}
                      style={{ alignSelf: "stretch" }}
                    />
                  )}
                </View>
              )}

              {phase === "auth" && action?.url && (
                <View style={{ gap: 10 }}>
                  <Text style={styles.bold}>{t("tickets.checkout.authTitle")}</Text>
                  <Text style={styles.sub}>{t("tickets.checkout.authBody")}</Text>
                  <Button label={t("tickets.checkout.openAuth")} variant="outline" onPress={() => void Linking.openURL(action.url!)} />
                </View>
              )}

              {config?.isSandbox && (
                <View style={styles.testBox}>
                  <Text style={styles.testTitle}>{t("tickets.checkout.testMode")}</Text>
                  {method === "card" && phase === "form" && <Text style={styles.testText}>{t("tickets.checkout.testCards")}</Text>}
                </View>
              )}

              {phase !== "processing" && (
                <Pressable onPress={() => void release()} style={{ alignSelf: "center", padding: 8 }}>
                  <Text style={styles.sub}>{t("tickets.checkout.releaseSeat")}</Text>
                </Pressable>
              )}
            </View>
          )}
        </KeyboardFormScrollView>
      </KeyboardSheetAvoider>
    </Modal>
  );
}

const styles = StyleSheet.create({
  header: { flexDirection: "row", alignItems: "flex-start", gap: 12, padding: 20, paddingBottom: 8 },
  title: { fontSize: 22, fontWeight: "800", color: C.ink },
  sub: { fontSize: 14, color: C.graphite },
  bold: { fontSize: 15, fontWeight: "700", color: C.ink },
  num: { fontSize: 15, fontWeight: "700", color: C.ink, fontVariant: ["tabular-nums"] },
  label: { fontSize: 12, fontWeight: "700", color: C.ink },
  content: { padding: 20, paddingTop: 8, paddingBottom: 48 },
  between: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 10 },
  summary: { backgroundColor: C.surface, borderRadius: 14, borderWidth: 1, borderColor: C.hairline, padding: 14, gap: 6 },
  totalRow: { borderTopWidth: 1, borderTopColor: C.hairline, paddingTop: 8, marginTop: 2 },
  hold: { color: C.fiestaDeep, fontSize: 12, fontWeight: "700", marginTop: 4, fontVariant: ["tabular-nums"] },
  segment: { flexDirection: "row", gap: 8 },
  segmentBtn: {
    flex: 1,
    flexDirection: "row",
    gap: 8,
    alignItems: "center",
    justifyContent: "center",
    paddingVertical: 12,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: C.hairline,
    backgroundColor: C.surface,
  },
  segmentActive: { backgroundColor: C.ink, borderColor: C.ink },
  cardOption: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    padding: 12,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: C.hairline,
    backgroundColor: C.surface,
  },
  cardOptionActive: { borderColor: C.fiesta, backgroundColor: C.fiestaTint },
  radio: { width: 16, height: 16, borderRadius: 8, borderWidth: 2, borderColor: C.graphite },
  radioActive: { borderColor: C.fiesta, backgroundColor: C.fiesta },
  chips: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  chip: {
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: festitaRadii.pill,
    borderWidth: 1,
    borderColor: C.hairline,
    backgroundColor: C.surface,
  },
  chipActive: { backgroundColor: C.ink, borderColor: C.ink },
  chipText: { fontSize: 13, fontWeight: "700", color: C.ink, fontVariant: ["tabular-nums"] },
  error: { color: C.crimson, backgroundColor: C.crimsonTint, padding: 12, borderRadius: 12, fontSize: 14 },
  pixBox: { padding: 10, backgroundColor: "#FFFFFF", borderRadius: 14, borderWidth: 1, borderColor: C.hairline },
  successDot: {
    width: 56,
    height: 56,
    borderRadius: 28,
    backgroundColor: C.verdigrisTint,
    alignItems: "center",
    justifyContent: "center",
  },
  testBox: { borderWidth: 1, borderStyle: "dashed", borderColor: C.marigold, backgroundColor: C.marigoldTint, borderRadius: 12, padding: 10 },
  testTitle: { color: C.marigoldInk, fontWeight: "700", fontSize: 12 },
  testText: { color: C.marigoldInk, fontSize: 12, marginTop: 2 },
});
