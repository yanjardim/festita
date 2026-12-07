import * as React from "react";
import { ApiError } from "@festita/api-client";
import { useTranslation } from "@festita/i18n";
import type { CardCollectorDto } from "@festita/shared";
import { Input } from "@/components/ui/input";
import { getApiClient } from "@/lib/api";

export interface CardFieldsValue {
  number: string;
  expiry: string;
  cvc: string;
  holderName: string;
}

export const EMPTY_CARD: CardFieldsValue = { number: "", expiry: "", cvc: "", holderName: "" };

function formatCardNumber(raw: string) {
  return raw
    .replace(/\D/g, "")
    .slice(0, 19)
    .replace(/(\d{4})(?=\d)/g, "$1 ");
}

function formatExpiry(raw: string) {
  const digits = raw.replace(/\D/g, "").slice(0, 4);
  return digits.length > 2 ? `${digits.slice(0, 2)}/${digits.slice(2)}` : digits;
}

export function isCardComplete(v: CardFieldsValue) {
  return (
    v.number.replace(/\D/g, "").length >= 13 &&
    /^\d{2}\/\d{2}$/.test(v.expiry) &&
    /^\d{3,4}$/.test(v.cvc) &&
    v.holderName.trim().length >= 2
  );
}

/**
 * Sends the card to the active provider's collector and returns a single-use token.
 * Each provider kind gets its own branch; Festita's API never receives card numbers.
 */
export async function tokenizeCard(collector: CardCollectorDto, v: CardFieldsValue): Promise<string> {
  if (collector.kind !== "sandbox_fields") {
    throw new ApiError(400, "This payment provider needs its own card form.", undefined, "collector_unsupported");
  }
  const [mm, yy] = v.expiry.split("/");
  const { token } = await getApiClient().tokenizeSandboxCard(collector.tokenizeUrl, {
    number: v.number.replace(/\D/g, ""),
    expMonth: Number(mm),
    expYear: 2000 + Number(yy),
    cvc: v.cvc,
    holderName: v.holderName.trim(),
  });
  return token;
}

export function CardFields({
  value,
  onChange,
  disabled,
}: {
  value: CardFieldsValue;
  onChange: (next: CardFieldsValue) => void;
  disabled?: boolean;
}) {
  const { t } = useTranslation();
  const id = React.useId();
  const set = (patch: Partial<CardFieldsValue>) => onChange({ ...value, ...patch });
  const label = "mb-1 block text-xs font-semibold text-[var(--foreground)]";

  return (
    <div className="grid grid-cols-2 gap-3">
      <div className="col-span-2">
        <label htmlFor={`${id}-number`} className={label}>
          {t("tickets.checkout.cardNumber")}
        </label>
        <Input
          id={`${id}-number`}
          inputMode="numeric"
          autoComplete="cc-number"
          placeholder="0000 0000 0000 0000"
          value={value.number}
          disabled={disabled}
          onChange={(e) => set({ number: formatCardNumber(e.target.value) })}
          className="tabular-nums tracking-wide"
        />
      </div>
      <div>
        <label htmlFor={`${id}-exp`} className={label}>
          {t("tickets.checkout.expiry")}
        </label>
        <Input
          id={`${id}-exp`}
          inputMode="numeric"
          autoComplete="cc-exp"
          placeholder={t("tickets.checkout.expiryPlaceholder")}
          value={value.expiry}
          disabled={disabled}
          onChange={(e) => set({ expiry: formatExpiry(e.target.value) })}
          className="tabular-nums"
        />
      </div>
      <div>
        <label htmlFor={`${id}-cvc`} className={label}>
          {t("tickets.checkout.cvc")}
        </label>
        <Input
          id={`${id}-cvc`}
          inputMode="numeric"
          autoComplete="cc-csc"
          placeholder="123"
          value={value.cvc}
          disabled={disabled}
          onChange={(e) => set({ cvc: e.target.value.replace(/\D/g, "").slice(0, 4) })}
          className="tabular-nums"
        />
      </div>
      <div className="col-span-2">
        <label htmlFor={`${id}-name`} className={label}>
          {t("tickets.checkout.holderName")}
        </label>
        <Input
          id={`${id}-name`}
          autoComplete="cc-name"
          value={value.holderName}
          disabled={disabled}
          onChange={(e) => set({ holderName: e.target.value })}
        />
      </div>
    </div>
  );
}
