import * as React from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { ApiError } from "@festita/api-client";
import { formatMoneyCents, isValidTicketPrice, type PaymentsConfigDto, type PayoutEstimateDto } from "@festita/shared";
import { useFestitaLocale, useTranslation } from "@festita/i18n";
import { getApiClient } from "./api";

let configPromise: Promise<PaymentsConfigDto> | null = null;

/** Provider config (methods, card collector, fee). Cached for the page lifetime. */
export function usePaymentsConfig(): PaymentsConfigDto | null {
  const [config, setConfig] = React.useState<PaymentsConfigDto | null>(null);
  React.useEffect(() => {
    let alive = true;
    configPromise ??= getApiClient()
      .getPaymentsConfig()
      .catch((err) => {
        configPromise = null;
        throw err;
      });
    configPromise.then((c) => alive && setConfig(c)).catch(() => undefined);
    return () => {
      alive = false;
    };
  }, []);
  return config;
}

export function useMoney() {
  const { locale } = useFestitaLocale();
  return React.useCallback((cents: number, currency = "BRL") => formatMoneyCents(cents, currency, locale), [locale]);
}

/** Turns API failures into a translated sentence, preferring the machine-readable code. */
export function usePaymentErrorMessage() {
  const { t, i18n } = useTranslation();
  return React.useCallback(
    (err: unknown, fallbackCode?: string | null) => {
      const code = err instanceof ApiError ? err.code : fallbackCode;
      if (code && i18n.exists(`tickets.errors.${code}`)) return t(`tickets.errors.${code}`);
      if (err instanceof Error && err.message) return err.message;
      return t("common.tryAgain");
    },
    [t, i18n],
  );
}

/** mm:ss countdown to an ISO timestamp; null once it has passed. */
export function useCountdown(iso: string | null | undefined): string | null {
  const [now, setNow] = React.useState(() => Date.now());
  React.useEffect(() => {
    if (!iso) return;
    const id = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, [iso]);
  if (!iso) return null;
  const ms = new Date(iso).getTime() - now;
  if (ms <= 0) return null;
  const totalSeconds = Math.floor(ms / 1000);
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  return `${minutes}:${String(seconds).padStart(2, "0")}`;
}

export function brandLabel(brand: string): string {
  const labels: Record<string, string> = {
    visa: "Visa",
    mastercard: "Mastercard",
    amex: "Amex",
    elo: "Elo",
    hipercard: "Hipercard",
  };
  return labels[brand] ?? "Card";
}

const PAYOUTS_UPDATED_MESSAGE = "festita:payouts-updated";

/**
 * The signed-in host's payout account. Re-checks when the tab regains focus and when the
 * onboarding tab (opened by `useStartPayoutOnboarding`) reports back.
 */
export function usePayoutAccount(enabled = true) {
  const query = useQuery({
    queryKey: ["payout-account"],
    queryFn: () => getApiClient().getPayoutAccount(),
    enabled,
    refetchOnWindowFocus: true,
  });
  const { refetch } = query;
  React.useEffect(() => {
    if (!enabled) return;
    const onMessage = (e: MessageEvent) => {
      if (e.origin === window.location.origin && e.data === PAYOUTS_UPDATED_MESSAGE) void refetch();
    };
    window.addEventListener("message", onMessage);
    return () => window.removeEventListener("message", onMessage);
  }, [enabled, refetch]);
  return query;
}

/** Called by the onboarding return page to tell the opener tab to refresh. */
export function notifyPayoutsUpdated() {
  try {
    window.opener?.postMessage(PAYOUTS_UPDATED_MESSAGE, window.location.origin);
  } catch {
    // The opener may be gone or cross-origin; the focus refetch still covers it.
  }
}

/** Starts (or resumes) payout onboarding in a new tab, so a half-filled form isn't lost. */
export function useStartPayoutOnboarding() {
  const queryClient = useQueryClient();
  const [starting, setStarting] = React.useState(false);
  const start = React.useCallback(async () => {
    // Open the tab synchronously so popup blockers treat it as user-initiated.
    const tab = window.open("about:blank", "_blank");
    setStarting(true);
    try {
      const { account } = await getApiClient().startPayoutOnboarding(`${window.location.origin}/payouts/return`);
      queryClient.setQueryData(["payout-account"], { account });
      if (account.onboardingUrl) {
        if (tab) tab.location.href = account.onboardingUrl;
        else window.location.assign(account.onboardingUrl);
      } else {
        tab?.close();
      }
    } catch (err) {
      tab?.close();
      throw err;
    } finally {
      setStarting(false);
    }
  }, [queryClient]);
  return { start, starting };
}

/** Debounced payout estimate for a price being typed; null while the price is invalid. */
export function usePayoutEstimate(priceCents: number | null) {
  const [estimate, setEstimate] = React.useState<PayoutEstimateDto | null>(null);
  React.useEffect(() => {
    if (!isValidTicketPrice(priceCents)) {
      setEstimate(null);
      return;
    }
    let alive = true;
    const id = window.setTimeout(() => {
      void getApiClient()
        .estimatePayout(priceCents)
        .then((next) => alive && setEstimate(next))
        .catch(() => alive && setEstimate(null));
    }, 250);
    return () => {
      alive = false;
      window.clearTimeout(id);
    };
  }, [priceCents]);
  return estimate;
}
