import * as React from "react";
import { Check, Copy, CreditCard, ExternalLink, Loader2, Lock, QrCode, Timer } from "lucide-react";
import { useTranslation } from "@festita/i18n";
import type { EventDetailDto, PaymentMethodType, SavedPaymentMethodDto, TicketOrderDto } from "@festita/shared";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { getApiClient } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { brandLabel, useCountdown, useMoney, usePaymentErrorMessage, usePaymentsConfig } from "@/lib/payments";
import { cn } from "@/lib/utils";
import { CardFields, EMPTY_CARD, isCardComplete, tokenizeCard, type CardFieldsValue } from "./CardFields";

type Phase = "starting" | "form" | "submitting" | "processing" | "pix" | "auth" | "paid" | "expired" | "error";

export function TicketCheckoutDialog({
  event,
  open,
  onOpenChange,
  onEventUpdated,
}: {
  event: EventDetailDto;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onEventUpdated: (event: EventDetailDto) => void;
}) {
  const { t } = useTranslation();
  const { toast } = useAuth();
  const money = useMoney();
  const errorMessage = usePaymentErrorMessage();
  const config = usePaymentsConfig();

  const [phase, setPhase] = React.useState<Phase>("starting");
  const [order, setOrder] = React.useState<TicketOrderDto | null>(null);
  const [error, setError] = React.useState<string | null>(null);
  const [method, setMethod] = React.useState<PaymentMethodType>("card");
  const [savedCards, setSavedCards] = React.useState<SavedPaymentMethodDto[]>([]);
  const [selectedCard, setSelectedCard] = React.useState<string | "new">("new");
  const [card, setCard] = React.useState<CardFieldsValue>(EMPTY_CARD);
  const [saveCard, setSaveCard] = React.useState(false);
  const [installments, setInstallments] = React.useState(1);

  const holdLeft = useCountdown(order?.status === "pending" ? order.holdExpiresAt : null);

  const refreshEvent = React.useCallback(async () => {
    const res = await getApiClient().getEvent(event.slug);
    onEventUpdated(res.event);
  }, [event.slug, onEventUpdated]);

  /** Moves the UI to whatever the order/payment state now says. */
  const applyOrder = React.useCallback(
    (next: TicketOrderDto) => {
      setOrder(next);
      if (next.status === "paid") {
        setPhase("paid");
        void refreshEvent();
        return;
      }
      if (next.status !== "pending") {
        setPhase("expired");
        return;
      }
      const pay = next.payment;
      if (!pay) return setPhase("form");
      if (pay.status === "processing") return setPhase("processing");
      if (pay.status === "requires_action") return setPhase(pay.nextAction?.type === "pix" ? "pix" : "auth");
      if (pay.status === "failed") {
        setError(errorMessage(new Error(pay.failureMessage ?? t("tickets.checkout.failed")), pay.failureCode));
      }
      setPhase("form");
    },
    [errorMessage, refreshEvent, t],
  );

  // Start (or resume) the checkout when the dialog opens.
  React.useEffect(() => {
    if (!open) return;
    let alive = true;
    setPhase("starting");
    setError(null);
    void (async () => {
      try {
        const [{ order: started }, cards] = await Promise.all([
          getApiClient().startTicketCheckout(event.slug),
          getApiClient()
            .listSavedCards()
            .catch(() => ({ methods: [] as SavedPaymentMethodDto[] })),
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
  }, [open, event.slug]);

  // Poll while the provider is confirming.
  React.useEffect(() => {
    if (!open || !order || !["processing", "pix", "auth"].includes(phase)) return;
    const id = window.setInterval(() => {
      void getApiClient()
        .getTicketOrder(order.id)
        .then((res) => applyOrder(res.order))
        .catch(() => undefined);
    }, 2000);
    return () => window.clearInterval(id);
  }, [open, order, phase, applyOrder]);

  React.useEffect(() => {
    if (order?.status === "pending" && order.holdExpiresAt && !holdLeft && phase !== "starting" && phase !== "paid") {
      if (new Date(order.holdExpiresAt).getTime() <= Date.now()) setPhase("expired");
    }
  }, [holdLeft, order, phase]);

  const option = order?.installmentOptions.find((o) => o.count === installments) ?? order?.installmentOptions[0];
  const totalCents = method === "card" ? (option?.totalCents ?? order?.subtotalCents ?? 0) : (order?.subtotalCents ?? 0);
  const methods = config?.methods.filter((m) => m === "card" || m === "pix") ?? ["card"];
  const usingNewCard = selectedCard === "new" || savedCards.length === 0;
  const canPay =
    !!order &&
    phase === "form" &&
    (method === "pix" || (usingNewCard ? isCardComplete(card) : !!selectedCard));

  const handlePay = async () => {
    if (!order || !config) return;
    setPhase("submitting");
    setError(null);
    try {
      let res: { order: TicketOrderDto };
      if (method === "pix") {
        res = await getApiClient().payTicketOrder(order.id, { method: "pix" });
      } else {
        const cardToken = usingNewCard ? await tokenizeCard(config.cardCollector, card) : undefined;
        res = await getApiClient().payTicketOrder(order.id, {
          method: "card",
          cardToken,
          savedPaymentMethodId: usingNewCard ? undefined : selectedCard,
          saveCard: usingNewCard && saveCard,
          installments,
          returnUrl: `${window.location.origin}/e/${event.slug}`,
        });
      }
      applyOrder(res.order);
      if (res.order.payment?.nextAction?.type === "redirect" && res.order.payment.nextAction.url) {
        window.open(res.order.payment.nextAction.url, "_blank", "noopener");
      }
    } catch (err) {
      setError(errorMessage(err));
      setPhase("form");
    }
  };

  const handleRelease = async () => {
    if (order?.status === "pending") {
      await getApiClient()
        .cancelTicketOrder(order.id)
        .catch(() => undefined);
      void refreshEvent();
    }
    onOpenChange(false);
  };

  const restart = () => {
    setOrder(null);
    setPhase("starting");
    void getApiClient()
      .startTicketCheckout(event.slug)
      .then((res) => applyOrder(res.order))
      .catch((err) => {
        setError(errorMessage(err));
        setPhase("error");
      });
  };

  const action = order?.payment?.nextAction ?? null;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[92vh] overflow-y-auto sm:max-w-md">
        <DialogHeader>
          <DialogTitle>{phase === "paid" ? t("tickets.checkout.paidTitle") : t("tickets.checkout.title")}</DialogTitle>
          <DialogDescription>{event.title}</DialogDescription>
        </DialogHeader>

        {phase === "starting" && (
          <div className="flex justify-center py-10">
            <Loader2 className="h-6 w-6 animate-spin text-[var(--muted-foreground)]" />
          </div>
        )}

        {phase === "error" && (
          <div className="space-y-4">
            <p className="rounded-xl bg-[var(--destructive)]/10 px-3 py-2.5 text-sm text-[var(--destructive)]">{error}</p>
            <Button variant="outline" className="w-full" onClick={() => onOpenChange(false)}>
              {t("common.done")}
            </Button>
          </div>
        )}

        {phase === "expired" && (
          <div className="space-y-4 text-center">
            <Timer className="mx-auto h-8 w-8 text-[var(--muted-foreground)]" />
            <p className="text-sm font-semibold">{t("tickets.checkout.holdExpired")}</p>
            <Button className="w-full" onClick={restart}>
              {t("tickets.checkout.startAgain")}
            </Button>
          </div>
        )}

        {phase === "paid" && (
          <div className="space-y-4 text-center">
            <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-full bg-[var(--going-tint)] text-[var(--going)]">
              <Check className="h-7 w-7" />
            </div>
            <p className="text-sm text-[var(--muted-foreground)]">{t("tickets.checkout.paidBody")}</p>
            <Button variant="going" className="w-full" onClick={() => onOpenChange(false)}>
              {t("tickets.checkout.viewTicket")}
            </Button>
          </div>
        )}

        {order && ["form", "submitting", "processing", "pix", "auth"].includes(phase) && (
          <div className="space-y-4">
            {/* Order summary + hold timer */}
            <div className="rounded-xl border border-[var(--border)] bg-[var(--secondary)]/60 p-3.5">
              <div className="flex items-center justify-between text-sm">
                <span className="font-semibold">{t("tickets.checkout.summaryTicket", { name: order.ticketTypeName })}</span>
                <span className="tabular-nums font-semibold">{money(order.subtotalCents, order.currency)}</span>
              </div>
              {method === "card" && option && option.interestCents > 0 && (
                <div className="mt-1 flex items-center justify-between text-xs text-[var(--muted-foreground)]">
                  <span>{t("tickets.checkout.interest")}</span>
                  <span className="tabular-nums">{money(option.interestCents, order.currency)}</span>
                </div>
              )}
              <div className="mt-2 flex items-center justify-between border-t border-[var(--border)] pt-2 text-sm font-bold">
                <span>{t("tickets.checkout.total")}</span>
                <span className="tabular-nums">{money(totalCents, order.currency)}</span>
              </div>
              {holdLeft && (
                <p className="tabular-nums mt-2 flex items-center gap-1.5 text-xs font-semibold text-[var(--fiesta-deep)]">
                  <Timer className="h-3.5 w-3.5" />
                  {t("tickets.checkout.holdTimer", { time: holdLeft })}
                </p>
              )}
            </div>

            {(phase === "form" || phase === "submitting") && (
              <>
                {methods.length > 1 && (
                  <div role="radiogroup" className="grid grid-cols-2 gap-2">
                    {methods.map((m) => (
                      <button
                        key={m}
                        type="button"
                        role="radio"
                        aria-checked={method === m}
                        onClick={() => setMethod(m)}
                        className={cn(
                          "flex items-center justify-center gap-2 rounded-xl border px-3 py-2.5 text-sm font-bold transition-colors cursor-pointer",
                          method === m
                            ? "border-[var(--foreground)] bg-[var(--foreground)] text-[var(--background)]"
                            : "border-[var(--border)] bg-[var(--card)] hover:border-[var(--border-strong)]",
                        )}
                      >
                        {m === "card" ? <CreditCard className="h-4 w-4" /> : <QrCode className="h-4 w-4" />}
                        {m === "card" ? t("tickets.checkout.methodCard") : t("tickets.checkout.methodPix")}
                      </button>
                    ))}
                  </div>
                )}

                {method === "card" && (
                  <div className="space-y-3">
                    {savedCards.length > 0 && (
                      <div role="radiogroup" aria-label={t("tickets.checkout.savedCards")} className="space-y-1.5">
                        {[...savedCards.map((c) => c.id), "new" as const].map((id) => {
                          const saved = savedCards.find((c) => c.id === id);
                          const checked = selectedCard === id;
                          return (
                            <button
                              key={id}
                              type="button"
                              role="radio"
                              aria-checked={checked}
                              onClick={() => setSelectedCard(id)}
                              className={cn(
                                "flex w-full items-center gap-3 rounded-xl border px-3 py-2.5 text-left text-sm transition-colors cursor-pointer",
                                checked ? "border-[var(--primary)] bg-[var(--fiesta-tint)]/50" : "border-[var(--border)] hover:border-[var(--border-strong)]",
                              )}
                            >
                              <span
                                className={cn(
                                  "h-4 w-4 shrink-0 rounded-full border-2",
                                  checked ? "border-[var(--primary)] bg-[var(--primary)] shadow-[inset_0_0_0_2px_var(--card)]" : "border-[var(--border-strong)]",
                                )}
                              />
                              {saved ? (
                                <span className="tabular-nums font-semibold">
                                  {brandLabel(saved.brand)} •••• {saved.last4}
                                </span>
                              ) : (
                                <span className="font-semibold">{t("tickets.checkout.useNewCard")}</span>
                              )}
                            </button>
                          );
                        })}
                      </div>
                    )}

                    {usingNewCard && (
                      <>
                        <CardFields value={card} onChange={setCard} disabled={phase === "submitting"} />
                        {config?.supportsSavedCards && (
                          <label className="flex items-center gap-2 text-sm">
                            <input
                              type="checkbox"
                              checked={saveCard}
                              onChange={(e) => setSaveCard(e.target.checked)}
                              className="h-4 w-4 accent-[var(--primary)]"
                            />
                            {t("tickets.checkout.saveCard")}
                          </label>
                        )}
                      </>
                    )}

                    {order.installmentOptions.length > 1 && (
                      <div>
                        <label htmlFor="installments" className="mb-1 block text-xs font-semibold">
                          {t("tickets.checkout.installments")}
                        </label>
                        <Select
                          value={String(installments)}
                          onValueChange={(v) => setInstallments(Number(v))}
                        >
                          <SelectTrigger id="installments" className="tabular-nums">
                            <SelectValue />
                          </SelectTrigger>
                          <SelectContent>
                          {order.installmentOptions.map((o) => (
                            <SelectItem key={o.count} value={String(o.count)} className="tabular-nums">
                              {o.interestCents > 0
                                ? t("tickets.checkout.installmentInterest", {
                                    count: o.count,
                                    amount: money(o.installmentCents, order.currency),
                                    total: money(o.totalCents, order.currency),
                                  })
                                : t("tickets.checkout.installmentPlain", {
                                    count: o.count,
                                    amount: money(o.installmentCents, order.currency),
                                  })}
                            </SelectItem>
                          ))}
                          </SelectContent>
                        </Select>
                      </div>
                    )}

                    <p className="flex items-start gap-1.5 text-xs text-[var(--muted-foreground)]">
                      <Lock className="mt-0.5 h-3 w-3 shrink-0" />
                      {t("tickets.checkout.cardSecure")}
                    </p>
                  </div>
                )}

                {error && (
                  <p role="alert" className="rounded-xl bg-[var(--destructive)]/10 px-3 py-2.5 text-sm text-[var(--destructive)]">
                    {error}
                  </p>
                )}

                <Button size="lg" className="w-full" disabled={!canPay} onClick={() => void handlePay()}>
                  {phase === "submitting" && <Loader2 className="h-4 w-4 animate-spin" />}
                  {method === "pix"
                    ? t("tickets.checkout.payPix", { amount: money(totalCents, order.currency) })
                    : t("tickets.checkout.pay", { amount: money(totalCents, order.currency) })}
                </Button>
              </>
            )}

            {phase === "processing" && (
              <div className="flex flex-col items-center gap-3 py-6 text-sm font-semibold">
                <Loader2 className="h-6 w-6 animate-spin text-[var(--primary)]" />
                {t("tickets.checkout.processing")}
              </div>
            )}

            {phase === "pix" && action?.pix && (
              <PixPanel
                key={action.pix.copyPasteCode}
                pix={action.pix}
                simulateUrl={action.sandboxSimulateUrl}
                onSimulated={() => setPhase("processing")}
              />
            )}

            {phase === "auth" && action?.url && (
              <div className="space-y-3 text-center">
                <p className="text-sm font-bold">{t("tickets.checkout.authTitle")}</p>
                <p className="text-sm text-[var(--muted-foreground)]">{t("tickets.checkout.authBody")}</p>
                <Button asChild variant="outline" className="w-full">
                  <a href={action.url} target="_blank" rel="noopener">
                    <ExternalLink className="h-4 w-4" />
                    {t("tickets.checkout.openAuth")}
                  </a>
                </Button>
              </div>
            )}

            {config?.isSandbox && (
              <div className="rounded-xl border border-dashed border-[var(--accent)] bg-[var(--marigold-tint)] px-3 py-2 text-xs text-[var(--marigold-ink)]">
                <p className="font-bold">{t("tickets.checkout.testMode")}</p>
                {method === "card" && phase === "form" && <p className="mt-0.5">{t("tickets.checkout.testCards")}</p>}
              </div>
            )}

            {phase !== "processing" && (
              <Button variant="ghost" className="w-full text-xs" onClick={() => void handleRelease()}>
                {t("tickets.checkout.releaseSeat")}
              </Button>
            )}
          </div>
        )}
      </DialogContent>
    </Dialog>
  );

}

type PixAction = NonNullable<NonNullable<NonNullable<TicketOrderDto["payment"]>["nextAction"]>["pix"]>;

function PixPanel({
  pix,
  simulateUrl,
  onSimulated,
}: {
  pix: PixAction;
  simulateUrl?: string;
  onSimulated: () => void;
}) {
  const { t } = useTranslation();
  const { toast } = useAuth();
  const qrSrc = React.useMemo(() => `data:image/svg+xml;utf8,${encodeURIComponent(pix.qrCodeSvg)}`, [pix.qrCodeSvg]);
  const expiresAt = new Date(pix.expiresAt);
  return (
    <div className="space-y-3 text-center">
      <p className="text-sm font-bold">{t("tickets.checkout.pixTitle")}</p>
      <p className="text-sm text-[var(--muted-foreground)]">{t("tickets.checkout.pixBody")}</p>
      <img
        src={qrSrc}
        alt={t("tickets.checkout.pixTitle")}
        className="mx-auto h-48 w-48 rounded-xl border border-[var(--border)] bg-white p-2"
      />
      <p className="tabular-nums text-xs text-[var(--muted-foreground)]">
        {t("tickets.checkout.pixExpires", {
          time: expiresAt.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }),
        })}
      </p>
      <Button
        variant="outline"
        className="w-full"
        onClick={() => {
          void navigator.clipboard
            .writeText(pix.copyPasteCode)
            .then(() => toast(t("tickets.checkout.codeCopied"), "success"))
            .catch(() => undefined);
        }}
      >
        <Copy className="h-4 w-4" />
        {t("tickets.checkout.copyCode")}
      </Button>
      {simulateUrl && (
        <Button
          variant="ink"
          className="w-full"
          onClick={() => {
            void getApiClient().simulateSandboxPayment(simulateUrl).then(onSimulated);
          }}
        >
          {t("tickets.checkout.simulatePayment")}
        </Button>
      )}
    </div>
  );
}
