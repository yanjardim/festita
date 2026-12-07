import * as React from "react";
import { ApiError } from "@festita/api-client";
import { formatMoneyCents, type PaymentsConfigDto } from "@festita/shared";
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
