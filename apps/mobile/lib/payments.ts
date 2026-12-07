import * as React from "react";
import { useQuery } from "@tanstack/react-query";
import { ApiError } from "@festita/api-client";
import { useTranslation } from "@festita/i18n";
import { formatMoneyCents } from "@festita/shared";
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
