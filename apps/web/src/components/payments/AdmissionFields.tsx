import * as React from "react";
import { Check, Gift, Landmark, Loader2, RefreshCw, Ticket } from "lucide-react";
import { useTranslation } from "@festita/i18n";
import { REFUND_POLICIES, type PayoutAccountDto, type PayoutEstimateDto, type RefundPolicy, type TicketingMode } from "@festita/shared";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useMoney } from "@/lib/payments";
import { cn } from "@/lib/utils";

const MODE_OPTIONS = [
  { value: "free", icon: Gift },
  { value: "paid", icon: Ticket },
] as const;

/**
 * Free vs paid admission for the create form: price, refund policy, payout estimate and,
 * when the host has no active payout account yet, the inline setup prompt.
 */
export function AdmissionFields({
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
}) {
  const { t } = useTranslation();
  const money = useMoney();
  const groupLabelId = React.useId();
  const priceId = React.useId();
  const priceHintId = React.useId();
  const policyLabelId = React.useId();

  return (
    <div className="space-y-4">
      <div
        role="radiogroup"
        aria-labelledby={groupLabelId}
        className="grid grid-cols-2 gap-2"
      >
        <span id={groupLabelId} className="sr-only">
          {t("tickets.manage.admissionTitle")}
        </span>
        {MODE_OPTIONS.map(({ value, icon: Icon }) => {
          const selected = mode === value;
          return (
            <button
              key={value}
              type="button"
              role="radio"
              aria-checked={selected}
              onClick={() => onModeChange(value)}
              className={cn(
                "group relative flex w-full cursor-pointer flex-col items-start gap-2 rounded-xl border p-3 text-left transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ring)] focus-visible:ring-offset-2 focus-visible:ring-offset-[var(--card)]",
                selected
                  ? "border-[var(--stage)] bg-[var(--stage)] text-[var(--stage-foreground)] shadow-[var(--shadow-card)] dark:border-[var(--primary)]/70 dark:bg-[var(--secondary)] dark:text-[var(--foreground)]"
                  : "border-[var(--border)] bg-[var(--background)]/75 text-[var(--foreground)] hover:border-[var(--border-strong)] hover:bg-[var(--secondary)]/65",
              )}
            >
              <div className="flex w-full items-center justify-between">
                <span
                  className={cn(
                    "flex h-7 w-7 items-center justify-center rounded-lg",
                    selected
                      ? "bg-[var(--stage-foreground)]/12 text-[var(--accent)] dark:bg-[var(--primary)]/15 dark:text-[var(--primary)]"
                      : "bg-[var(--secondary)] text-[var(--muted-foreground)] group-hover:text-[var(--foreground)]",
                  )}
                >
                  <Icon className="h-3.5 w-3.5" />
                </span>
                <span
                  aria-hidden="true"
                  className={cn(
                    "flex h-4 w-4 items-center justify-center rounded-full",
                    selected
                      ? "bg-[var(--accent)] text-[var(--stage)] dark:bg-[var(--primary)] dark:text-[var(--primary-foreground)]"
                      : "border border-[var(--border-strong)]",
                  )}
                >
                  {selected && <Check className="h-2.5 w-2.5 stroke-[3]" />}
                </span>
              </div>
              <div>
                <p className="text-[13px] font-bold leading-tight">
                  {value === "free" ? t("tickets.manage.free") : t("tickets.create.paidTitle")}
                </p>
                <p
                  className={cn(
                    "mt-0.5 text-[11px] leading-snug",
                    selected ? "text-[var(--stage-muted)] dark:text-[var(--muted-foreground)]" : "text-[var(--muted-foreground)]",
                  )}
                >
                  {value === "free" ? t("tickets.manage.freeHint") : t("tickets.manage.paidHint")}
                </p>
              </div>
            </button>
          );
        })}
      </div>

      {mode === "paid" && (
        <div className="space-y-4">
          <PayoutStatus
            account={account}
            loading={accountLoading}
            onStart={onStartOnboarding}
            starting={startingOnboarding}
            onRefresh={onRefreshAccount}
          />

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-[minmax(0,14rem)_1fr] sm:items-start">
            <div>
              <label htmlFor={priceId} className="mb-1.5 block text-xs font-bold">
                {t("tickets.manage.priceLabel")}
              </label>
              <div className="relative">
                <span
                  aria-hidden="true"
                  className="pointer-events-none absolute inset-y-0 left-3.5 flex items-center font-display text-lg font-extrabold text-[var(--muted-foreground)]"
                >
                  R$
                </span>
                <Input
                  id={priceId}
                  inputMode="decimal"
                  autoComplete="off"
                  value={price}
                  onChange={(e) => onPriceChange(e.target.value.replace(/[^\d.,]/g, ""))}
                  aria-invalid={price.trim() !== "" && !priceValid}
                  aria-describedby={priceHintId}
                  className="h-12 pl-11 font-display text-2xl font-extrabold tabular-nums"
                />
              </div>
              <p
                id={priceHintId}
                className={cn(
                  "mt-1 text-xs",
                  price.trim() !== "" && !priceValid ? "text-[var(--destructive)]" : "text-[var(--muted-foreground)]",
                )}
              >
                {t("tickets.manage.priceHint")}
              </p>
            </div>

            <div
              aria-live="polite"
              className={cn(
                "rounded-xl px-3.5 py-3 transition-opacity sm:mt-[22px]",
                estimate ? "bg-[var(--going-tint)] opacity-100" : "bg-[var(--secondary)] opacity-60",
              )}
            >
              {estimate ? (
                <>
                  <p className="tabular-nums text-sm font-bold text-[var(--going)]">
                    {t("tickets.manage.youReceive", { amount: money(estimate.netCents) })}
                  </p>
                  <p className="tabular-nums mt-0.5 text-xs text-[var(--muted-foreground)]">
                    {t("tickets.manage.feeBreakdown", {
                      fee: money(estimate.platformFeeCents),
                      pct: feePct,
                      processing: money(estimate.processingFeeCents),
                    })}
                  </p>
                </>
              ) : (
                <p className="text-xs text-[var(--muted-foreground)]">{t("tickets.manage.priceHint")}</p>
              )}
            </div>
          </div>

          <div role="radiogroup" aria-labelledby={policyLabelId}>
            <p id={policyLabelId} className="mb-1.5 text-xs font-bold">
              {t("tickets.manage.refundPolicyLabel")}
            </p>
            <div className="flex flex-wrap gap-1.5">
              {REFUND_POLICIES.map((p) => {
                const selected = policy === p;
                return (
                  <button
                    key={p}
                    type="button"
                    role="radio"
                    aria-checked={selected}
                    onClick={() => onPolicyChange(p)}
                    className={cn(
                      "cursor-pointer rounded-full border px-3.5 py-1.5 text-xs font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ring)] focus-visible:ring-offset-2 focus-visible:ring-offset-[var(--card)]",
                      selected
                        ? "border-[var(--foreground)] bg-[var(--foreground)] text-[var(--background)]"
                        : "border-[var(--border)] bg-[var(--secondary)] text-[var(--foreground)] hover:bg-[var(--border)]/50",
                    )}
                  >
                    {t(`tickets.refundPolicy.${p}`)}
                  </button>
                );
              })}
            </div>
          </div>

          <p className="text-xs text-[var(--muted-foreground)]">
            {t("tickets.paidEventNote")} {t("tickets.create.paidCapacityHint")}
          </p>
        </div>
      )}
    </div>
  );
}

function PayoutStatus({
  account: acct,
  loading,
  onStart,
  starting,
  onRefresh,
}: {
  account: PayoutAccountDto | null;
  loading: boolean;
  onStart: () => void;
  starting: boolean;
  onRefresh: () => void;
}) {
  const { t } = useTranslation();
  if (loading) return null;
  if (acct?.chargesEnabled) {
    return (
      <p className="flex items-center gap-2 text-xs font-semibold text-[var(--going)]">
        <Landmark className="h-3.5 w-3.5" />
        {acct?.displayName
          ? t("tickets.create.payoutsReady", { name: acct.displayName })
          : t("tickets.create.payoutsReadyFallback")}
      </p>
    );
  }
  return (
    <div className="rounded-xl border border-[var(--accent)] bg-[var(--marigold-tint)] p-3.5">
      <p className="flex items-center gap-2 text-sm font-bold text-[var(--marigold-ink)]">
        <Landmark className="h-4 w-4 shrink-0" />
        {t("tickets.create.payoutsNeededTitle")}
      </p>
      <p className="mt-1 text-xs text-[var(--marigold-ink)]">
        {acct ? t("tickets.create.payoutsPendingBody") : t("tickets.create.payoutsNeededBody")}
      </p>
      <div className="mt-3 flex flex-wrap gap-2">
        <Button type="button" size="sm" variant="ink" disabled={starting} onClick={onStart}>
          {starting && <Loader2 className="h-4 w-4 animate-spin" />}
          {acct ? t("tickets.manage.payoutsContinue") : t("tickets.manage.payoutsSetup")}
        </Button>
        {acct && (
          <Button type="button" size="sm" variant="ghost" onClick={onRefresh}>
            <RefreshCw className="h-4 w-4" />
            {t("tickets.manage.payoutsRefresh")}
          </Button>
        )}
      </div>
    </div>
  );
}
