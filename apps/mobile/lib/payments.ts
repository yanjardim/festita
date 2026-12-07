import * as React from "react";
import { AppState, Linking } from "react-native";
import * as ExpoLinking from "expo-linking";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { ApiError } from "@festita/api-client";
import { useTranslation } from "@festita/i18n";
import { formatMoneyCents, isValidTicketPrice, type PayoutEstimateDto } from "@festita/shared";
import { mobileApi } from "./auth";

export function usePaymentsConfig() {
  return useQuery({
    queryKey: ["payments-config"],
    queryFn: () => mobileApi.getPaymentsConfig(),
    staleTime: 5 * 60 * 1000,
  }).data;
}

export function useMoney() {
  const { i18n } = useTranslation();
  const locale = i18n.language;
  return React.useCallback((cents: number, currency = "BRL") => formatMoneyCents(cents, currency, locale), [locale]);
}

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

export function useCountdown(iso: string | null | undefined): string | null {
  const [now, setNow] = React.useState(() => Date.now());
  React.useEffect(() => {
    if (!iso) return;
    const id = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(id);
  }, [iso]);
  if (!iso) return null;
  const ms = new Date(iso).getTime() - now;
  if (ms <= 0) return null;
  const s = Math.floor(ms / 1000);
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
}

export function brandLabel(brand: string): string {
  const labels: Record<string, string> = { visa: "Visa", mastercard: "Mastercard", amex: "Amex", elo: "Elo", hipercard: "Hipercard" };
  return labels[brand] ?? "Card";
}

/** The signed-in host's payout account; re-checked whenever the app returns to the foreground. */
export function usePayoutAccount(enabled = true) {
  const query = useQuery({
    queryKey: ["payout-account"],
    queryFn: () => mobileApi.getPayoutAccount(),
    enabled,
  });
  const { refetch } = query;
  React.useEffect(() => {
    if (!enabled) return;
    // Onboarding happens in the system browser, so coming back to the app is the signal to re-check.
    const sub = AppState.addEventListener("change", (state) => {
      if (state === "active") void refetch();
    });
    return () => sub.remove();
  }, [enabled, refetch]);
  return query;
}

/** Opens payout onboarding in the system browser, returning to `returnPath` in the app afterwards. */
export function useStartPayoutOnboarding(returnPath: string) {
  const queryClient = useQueryClient();
  const [starting, setStarting] = React.useState(false);
  const start = React.useCallback(async () => {
    setStarting(true);
    try {
      const { account } = await mobileApi.startPayoutOnboarding(ExpoLinking.createURL(returnPath));
      queryClient.setQueryData(["payout-account"], { account });
      if (account.onboardingUrl) await Linking.openURL(account.onboardingUrl);
    } finally {
      setStarting(false);
    }
  }, [queryClient, returnPath]);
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
    const id = setTimeout(() => {
      void mobileApi
        .estimatePayout(priceCents)
        .then((next) => alive && setEstimate(next))
        .catch(() => alive && setEstimate(null));
    }, 250);
    return () => {
      alive = false;
      clearTimeout(id);
    };
  }, [priceCents]);
  return estimate;
}
