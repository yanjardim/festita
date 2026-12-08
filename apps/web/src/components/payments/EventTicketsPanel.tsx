import * as React from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { BadgeCheck, Landmark, Loader2, RefreshCw, Ticket } from "lucide-react";
import { formatShortDate, useFestitaLocale, useTranslation } from "@festita/i18n";
import {
  REFUND_POLICIES,
  centsToPriceInput,
  parsePriceInputToCents,
  TICKET_MAX_PRICE_CENTS,
  TICKET_MIN_PRICE_CENTS,
  type EventDetailDto,
  type RefundPolicy,
  type TicketingMode,
} from "@festita/shared";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { UserAvatar } from "@/components/UserAvatar";
import { getApiClient } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { useMoney, usePaymentErrorMessage } from "@/lib/payments";
import { cn } from "@/lib/utils";

export function EventTicketsPanel({
  event,
  isPrimaryHost,
  onEventUpdated,
}: {
  event: EventDetailDto;
  isPrimaryHost: boolean;
  onEventUpdated: (event: EventDetailDto) => void;
}) {
  const { t } = useTranslation();
  const { locale } = useFestitaLocale();
  const { toast } = useAuth();
  const money = useMoney();
  const errorMessage = usePaymentErrorMessage();
  const queryClient = useQueryClient();

  const currentMode: TicketingMode = event.ticketing ? "paid" : "free";
  const [mode, setMode] = React.useState<TicketingMode>(currentMode);
  const [price, setPrice] = React.useState(centsToPriceInput(event.ticketing?.priceCents ?? 4000));
  const [policy, setPolicy] = React.useState<RefundPolicy>(event.ticketingDetail?.refundPolicy ?? "until_48h");
  const [saving, setSaving] = React.useState(false);
  const [confirmFree, setConfirmFree] = React.useState(false);
  const [startingOnboarding, setStartingOnboarding] = React.useState(false);

  React.useEffect(() => {
    setMode(event.ticketing ? "paid" : "free");
    if (event.ticketing?.priceCents) setPrice(centsToPriceInput(event.ticketing.priceCents));
    if (event.ticketingDetail?.refundPolicy) setPolicy(event.ticketingDetail.refundPolicy);
  }, [event.ticketing, event.ticketingDetail?.refundPolicy]);

  const isCommunityEvent = Boolean(event.community);
  const canManagePayouts = event.canManagePayouts ?? isPrimaryHost;

  const accountQuery = useQuery({
    queryKey: isCommunityEvent
      ? ["community-payout-account", event.community!.slug]
      : ["payout-account"],
    queryFn: () =>
      isCommunityEvent
        ? getApiClient().getCommunityPayoutAccount(event.community!.slug)
        : getApiClient().getPayoutAccount(),
    enabled: isPrimaryHost,
    refetchOnWindowFocus: true,
  });
  const account = accountQuery.data?.account ?? null;
  const payoutsReady = Boolean(account?.chargesEnabled);

  const salesQuery = useQuery({
    queryKey: ["ticket-sales", event.slug],
    queryFn: () => getApiClient().getTicketSales(event.slug),
    enabled: currentMode === "paid" || event.goingCount > 0,
    refetchInterval: currentMode === "paid" ? 15_000 : false,
  });
  const sales = salesQuery.data ?? null;

  const priceCents = parsePriceInputToCents(price);
  const priceValid = priceCents !== null && priceCents >= TICKET_MIN_PRICE_CENTS && priceCents <= TICKET_MAX_PRICE_CENTS;

  const [estimate, setEstimate] = React.useState<{ platformFeeCents: number; processingFeeCents: number; netCents: number } | null>(null);
  React.useEffect(() => {
    if (mode !== "paid" || !priceValid || priceCents === null) {
      setEstimate(null);
      return;
    }
    const id = window.setTimeout(() => {
      void getApiClient()
        .estimatePayout(priceCents)
        .then(setEstimate)
        .catch(() => setEstimate(null));
    }, 250);
    return () => window.clearTimeout(id);
  }, [mode, priceCents, priceValid]);

  const startOnboarding = async () => {
    setStartingOnboarding(true);
    try {
      const returnUrl = `${window.location.origin}${window.location.pathname}#tickets`;
      const { account: next } = isCommunityEvent
        ? await getApiClient().startCommunityPayoutOnboarding(event.community!.slug, returnUrl)
        : await getApiClient().startPayoutOnboarding(returnUrl);
      if (next.onboardingUrl) {
        window.location.assign(next.onboardingUrl);
        return;
      }
      await accountQuery.refetch();
    } catch (err) {
      toast(errorMessage(err), "error");
    } finally {
      setStartingOnboarding(false);
    }
  };

  const save = async (opts?: { confirmRefundAll?: boolean }) => {
    setSaving(true);
    try {
      const res =
        mode === "paid"
          ? await getApiClient().updateTicketing(event.slug, { mode: "paid", priceCents: priceCents!, refundPolicy: policy })
          : await getApiClient().updateTicketing(event.slug, { mode: "free", confirmRefundAll: opts?.confirmRefundAll });
      if (res.event) onEventUpdated(res.event);
      toast(mode === "free" && currentMode === "paid" ? t("tickets.manage.madeFree") : t("tickets.manage.pricingSaved"), "success");
      setConfirmFree(false);
      void queryClient.invalidateQueries({ queryKey: ["ticket-sales", event.slug] });
    } catch (err) {
      toast(errorMessage(err), "error");
    } finally {
      setSaving(false);
    }
  };

  const onSave = () => {
    if (mode === "free" && currentMode === "paid" && (sales?.ticketsSold ?? 0) > 0) {
      setConfirmFree(true);
      return;
    }
    void save();
  };

  const dirty =
    mode !== currentMode ||
    (mode === "paid" && (priceCents !== event.ticketing?.priceCents || policy !== event.ticketingDetail?.refundPolicy));
  const canEdit = isPrimaryHost && event.status !== "cancelled";
  const pct = sales ? (sales.platformFeeBps / 100).toLocaleString(locale) : "5";

  return (
    <div className="mx-auto grid max-w-5xl grid-cols-1 gap-6 lg:grid-cols-12">
      <div className="space-y-5 lg:col-span-5">
        {/* Payouts */}
        {canManagePayouts ? (
          <Card className="p-5">
            <div className="flex items-start justify-between gap-3">
              <h2 className="flex items-center gap-2 font-display text-lg font-bold">
                <Landmark className="h-5 w-5 text-[var(--muted-foreground)]" />
                {t("tickets.manage.payoutsTitle")}
              </h2>
              {payoutsReady && (
                <Badge variant="going">
                  <BadgeCheck className="mr-1 h-3.5 w-3.5" />
                  {t("tickets.manage.payoutsActive")}
                </Badge>
              )}
            </div>
            {payoutsReady ? (
              <p className="mt-2 text-sm text-[var(--muted-foreground)]">{account?.displayName}</p>
            ) : (
              <>
                <p className="mt-2 text-sm text-[var(--muted-foreground)]">{t("tickets.manage.payoutsBody")}</p>
                {account && <p className="mt-2 text-xs font-semibold text-[var(--marigold-ink)]">{t("tickets.manage.payoutsPending")}</p>}
                <div className="mt-4 flex flex-wrap gap-2">
                  <Button disabled={startingOnboarding} onClick={() => void startOnboarding()}>
                    {startingOnboarding && <Loader2 className="h-4 w-4 animate-spin" />}
                    {account ? t("tickets.manage.payoutsContinue") : t("tickets.manage.payoutsSetup")}
                  </Button>
                  {account && (
                    <Button variant="ghost" onClick={() => void accountQuery.refetch()}>
                      <RefreshCw className="h-4 w-4" />
                      {t("tickets.manage.payoutsRefresh")}
                    </Button>
                  )}
                </div>
              </>
            )}
          </Card>
        ) : (
          <Card className="p-5 text-sm text-[var(--muted-foreground)]">
            {isCommunityEvent
              ? payoutsReady
                ? t("communities.settings.payoutsActive")
                : t("communities.settings.payoutsOwnerOnly")
              : t("tickets.manage.payoutsHostOnly")}
          </Card>
        )}

        {/* Admission */}
        <Card className="p-5">
          <h2 className="flex items-center gap-2 font-display text-lg font-bold">
            <Ticket className="h-5 w-5 text-[var(--muted-foreground)]" />
            {t("tickets.manage.admissionTitle")}
          </h2>

          <div role="radiogroup" className="mt-4 grid grid-cols-2 gap-2">
            {(["free", "paid"] as const).map((m) => (
              <button
                key={m}
                type="button"
                role="radio"
                aria-checked={mode === m}
                disabled={!canEdit || (m === "paid" && !payoutsReady && currentMode !== "paid")}
                onClick={() => setMode(m)}
                className={cn(
                  "rounded-xl border px-3.5 py-3 text-left transition-colors cursor-pointer disabled:cursor-not-allowed disabled:opacity-50",
                  mode === m
                    ? "border-[var(--foreground)] bg-[var(--foreground)] text-[var(--background)]"
                    : "border-[var(--border)] bg-[var(--card)] hover:border-[var(--border-strong)]",
                )}
              >
                <span className="block text-sm font-bold">{m === "free" ? t("tickets.manage.free") : t("tickets.manage.paid")}</span>
                <span className={cn("mt-0.5 block text-xs", mode === m ? "opacity-80" : "text-[var(--muted-foreground)]")}>
                  {m === "free" ? t("tickets.manage.freeHint") : t("tickets.manage.paidHint")}
                </span>
              </button>
            ))}
          </div>

          {mode === "paid" && (
            <div className="mt-5 space-y-4">
              <div>
                <label htmlFor="ticket-price" className="mb-1 block text-xs font-semibold">
                  {t("tickets.manage.priceLabel")}
                </label>
                <Input
                  id="ticket-price"
                  inputMode="decimal"
                  value={price}
                  disabled={!canEdit}
                  onChange={(e) => setPrice(e.target.value.replace(/[^\d.,]/g, ""))}
                  aria-invalid={!priceValid}
                  className="tabular-nums text-lg font-bold"
                />
                <p className={cn("mt-1 text-xs", priceValid ? "text-[var(--muted-foreground)]" : "text-[var(--destructive)]")}>
                  {t("tickets.manage.priceHint")}
                </p>
              </div>

              {estimate && (
                <div className="rounded-xl bg-[var(--going-tint)] px-3.5 py-3">
                  <p className="tabular-nums text-sm font-bold text-[var(--going)]">
                    {t("tickets.manage.youReceive", { amount: money(estimate.netCents) })}
                  </p>
                  <p className="tabular-nums mt-0.5 text-xs text-[var(--muted-foreground)]">
                    {t("tickets.manage.feeBreakdown", {
                      fee: money(estimate.platformFeeCents),
                      pct,
                      processing: money(estimate.processingFeeCents),
                    })}
                  </p>
                </div>
              )}

              <fieldset>
                <legend className="mb-1.5 text-xs font-semibold">{t("tickets.manage.refundPolicyLabel")}</legend>
                <div className="space-y-1.5">
                  {REFUND_POLICIES.map((p) => (
                    <label
                      key={p}
                      className={cn(
                        "flex cursor-pointer items-center gap-2.5 rounded-xl border px-3 py-2.5 text-sm",
                        policy === p ? "border-[var(--primary)] bg-[var(--fiesta-tint)]/40" : "border-[var(--border)]",
                      )}
                    >
                      <input
                        type="radio"
                        name="refund-policy"
                        checked={policy === p}
                        disabled={!canEdit}
                        onChange={() => setPolicy(p)}
                        className="accent-[var(--primary)]"
                      />
                      {t(`tickets.refundPolicy.${p}`)}
                    </label>
                  ))}
                </div>
              </fieldset>

              <p className="text-xs text-[var(--muted-foreground)]">
                {currentMode === "paid" ? t("tickets.manage.priceChangeNote") : t("tickets.manage.existingRsvpNote")}
              </p>
            </div>
          )}

          {canEdit && (
            <Button
              className="mt-5 w-full"
              variant={mode === "free" && currentMode === "paid" ? "destructive" : "default"}
              disabled={saving || !dirty || (mode === "paid" && (!priceValid || !payoutsReady))}
              onClick={onSave}
            >
              {saving && <Loader2 className="h-4 w-4 animate-spin" />}
              {mode === "free" && currentMode === "paid"
                ? t("tickets.manage.switchToFree")
                : currentMode === "paid"
                  ? t("tickets.manage.savePricing")
                  : t("tickets.manage.startSelling")}
            </Button>
          )}
        </Card>
      </div>

      {/* Sales */}
      <div className="lg:col-span-7">
        <Card className="p-5">
          <h2 className="font-display text-lg font-bold">{t("tickets.manage.salesTitle")}</h2>
          {!sales || (sales.ticketsSold === 0 && sales.orders.length === 0) ? (
            <p className="mt-3 text-sm text-[var(--muted-foreground)]">{t("tickets.manage.noSales")}</p>
          ) : (
            <>
              <div className="mt-4 flex items-end justify-between gap-4 border-b border-[var(--border)] pb-4">
                <div>
                  <p className="text-xs font-semibold text-[var(--muted-foreground)]">{t("tickets.manage.net")}</p>
                  <p className="tabular-nums font-display text-4xl font-extrabold text-[var(--going)]">
                    {money(sales.netCents, sales.currency)}
                  </p>
                </div>
                <div className="text-right">
                  <p className="text-xs font-semibold text-[var(--muted-foreground)]">{t("tickets.manage.sold")}</p>
                  <p className="tabular-nums font-display text-2xl font-extrabold">
                    {sales.ticketsSold}
                    {sales.capacity !== null && <span className="text-base text-[var(--muted-foreground)]">/{sales.capacity}</span>}
                  </p>
                </div>
              </div>

              <dl className="tabular-nums mt-3 space-y-1.5 text-sm">
                <div className="flex justify-between">
                  <dt className="text-[var(--muted-foreground)]">{t("tickets.manage.gross")}</dt>
                  <dd className="font-semibold">{money(sales.grossCents, sales.currency)}</dd>
                </div>
                <div className="flex justify-between">
                  <dt className="text-[var(--muted-foreground)]">{t("tickets.manage.festitaFee")}</dt>
                  <dd className="font-semibold">−{money(sales.platformFeeCents, sales.currency)}</dd>
                </div>
                <div className="flex justify-between">
                  <dt className="text-[var(--muted-foreground)]">{t("tickets.manage.processingFee")}</dt>
                  <dd className="font-semibold">−{money(sales.processingFeeCents, sales.currency)}</dd>
                </div>
                {sales.refundedCents > 0 && (
                  <div className="flex justify-between">
                    <dt className="text-[var(--muted-foreground)]">{t("tickets.manage.refunded")}</dt>
                    <dd className="font-semibold">{money(sales.refundedCents, sales.currency)}</dd>
                  </div>
                )}
              </dl>

              {(sales.pendingHolds > 0 || sales.waitlistCount > 0) && (
                <div className="mt-3 flex flex-wrap gap-2">
                  {sales.pendingHolds > 0 && (
                    <Badge variant="marigoldTint">{t("tickets.manage.checkingOut", { count: sales.pendingHolds })}</Badge>
                  )}
                  {sales.waitlistCount > 0 && (
                    <Badge variant="fiesta">{t("tickets.manage.waitlisted", { count: sales.waitlistCount })}</Badge>
                  )}
                </div>
              )}

              <h3 className="mt-6 text-sm font-bold">{t("tickets.manage.ordersTitle")}</h3>
              <ul className="mt-2 divide-y divide-[var(--border)]">
                {sales.orders.map((o) => (
                  <li key={o.id} className="flex items-center gap-3 py-2.5">
                    <UserAvatar name={o.buyer?.displayName ?? t("tickets.manage.guestFallback")} avatarUrl={o.buyer?.avatarUrl ?? null} size="sm" />
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-sm font-semibold">{o.buyer?.displayName ?? t("tickets.manage.guestFallback")}</p>
                      <p className="text-xs text-[var(--muted-foreground)]">
                        {t(`tickets.manage.status.${o.status}`)}
                        {o.method && `, ${t(`tickets.manage.method.${o.method}`)}`}
                        {o.paidAt && `, ${formatShortDate(o.paidAt, locale)}`}
                      </p>
                    </div>
                    <span
                      className={cn(
                        "tabular-nums text-sm font-bold",
                        o.status === "paid" && "text-[var(--foreground)]",
                        o.status === "pending" && "text-[var(--muted-foreground)]",
                        (o.status === "refunded" || o.status === "refund_pending") && "text-[var(--muted-foreground)] line-through",
                      )}
                    >
                      {money(o.subtotalCents, sales.currency)}
                    </span>
                  </li>
                ))}
              </ul>
            </>
          )}
        </Card>
      </div>

      <Dialog open={confirmFree} onOpenChange={setConfirmFree}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{t("tickets.manage.switchToFreeTitle")}</DialogTitle>
            <DialogDescription>{t("tickets.manage.switchToFreeBody", { count: sales?.ticketsSold ?? 0 })}</DialogDescription>
          </DialogHeader>
          <div className="grid grid-cols-2 gap-2">
            <Button variant="outline" onClick={() => setConfirmFree(false)}>
              {t("common.cancel")}
            </Button>
            <Button variant="destructive" disabled={saving} onClick={() => void save({ confirmRefundAll: true })}>
              {t("tickets.manage.switchToFreeConfirm")}
            </Button>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}
