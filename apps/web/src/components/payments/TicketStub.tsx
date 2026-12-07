import * as React from "react";
import { formatShortDate, formatTime24, useFestitaLocale, useTranslation } from "@festita/i18n";
import type { TicketDto } from "@festita/shared";
import { cn } from "@/lib/utils";
import { useMoney } from "@/lib/payments";

export interface TicketStubProps {
  ticket: TicketDto;
  event: { title: string; startsAt: string; venueName: string; neighborhood: string; status?: string };
  holderName: string;
  className?: string;
}

function useQrDataUrl(payload: string | null) {
  const [url, setUrl] = React.useState("");
  React.useEffect(() => {
    if (!payload) return;
    let cancelled = false;
    void (async () => {
      const mod = await import("qrcode");
      const QRCode = (mod as unknown as { default?: typeof mod }).default ?? mod;
      const data = await QRCode.toDataURL(payload, {
        width: 220,
        margin: 1,
        color: { dark: "#0B1F1E", light: "#F8F6F1" },
      });
      if (!cancelled) setUrl(data);
    })().catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [payload]);
  return url;
}

/**
 * The purchased ticket. A velvet body with a marigold "selo" stamp for the price, and a cream
 * tear-off carrying the check-in QR code, split by a perforation.
 */
export function TicketStub({ ticket, event, holderName, className }: TicketStubProps) {
  const { t } = useTranslation();
  const { locale } = useFestitaLocale();
  const money = useMoney();
  const active = ticket.status === "paid" && event.status !== "cancelled";
  const qr = useQrDataUrl(active && ticket.checkInToken ? `festita-checkin:${ticket.checkInToken}` : null);

  const stateLabel =
    event.status === "cancelled"
      ? t("tickets.stub.cancelled")
      : ticket.status === "refund_pending"
        ? t("tickets.stub.refundPending")
        : ticket.status === "refunded"
          ? t("tickets.stub.refunded")
          : ticket.checkedInAt
            ? t("tickets.stub.checkedIn")
            : t("tickets.stub.scanAtDoor");

  return (
    <div className={cn("@container", className)}>
    <div
      className={cn(
        "relative flex flex-col overflow-hidden rounded-[var(--radius-ticket)] shadow-[var(--shadow-ticket)] @lg:flex-row",
        !active && "opacity-80 saturate-50",
      )}
    >
      {/* Body */}
      <div className="relative flex-1 bg-[var(--stage)] px-5 pb-6 pt-5 text-[var(--stage-foreground)] @lg:pr-8">
        <p className="text-xs font-semibold text-[var(--stage-muted)]">{t("tickets.stub.admitOne")}</p>
        <h3 className="mt-1 font-display text-2xl font-extrabold leading-tight text-balance @lg:text-[28px]">
          {event.title}
        </h3>
        <dl className="mt-5 grid grid-cols-2 gap-x-4 gap-y-3 text-sm">
          <div>
            <dt className="text-xs text-[var(--stage-muted)]">{t("tickets.stub.when")}</dt>
            <dd className="tabular-nums font-semibold">
              {formatShortDate(event.startsAt, locale)}, {formatTime24(event.startsAt, locale)}
            </dd>
          </div>
          <div>
            <dt className="text-xs text-[var(--stage-muted)]">{t("tickets.stub.where")}</dt>
            <dd className="font-semibold">{event.venueName || event.neighborhood}</dd>
          </div>
          <div className="col-span-2">
            <dt className="text-xs text-[var(--stage-muted)]">{t("tickets.stub.holder")}</dt>
            <dd className="font-semibold">
              {holderName}
              <span className="font-normal text-[var(--stage-muted)]"> ({ticket.ticketTypeName})</span>
            </dd>
          </div>
        </dl>

        {/* Selo: the price stamp */}
        <div
          aria-label={`${t("tickets.stub.paid")} ${money(ticket.pricePaidCents, ticket.currency)}`}
          className="pointer-events-none absolute -bottom-3 right-4 flex h-[92px] w-[92px] -rotate-[9deg] flex-col items-center justify-center rounded-full border-[3px] border-[var(--accent)] text-[var(--accent)] @lg:bottom-4 @lg:right-7"
        >
          <span className="absolute inset-[5px] rounded-full border border-dashed border-[var(--accent)]/70" />
          <span className="text-[11px] font-bold">{t("tickets.stub.paid")}</span>
          <span className="tabular-nums font-display text-[17px] font-extrabold leading-none">
            {money(ticket.pricePaidCents, ticket.currency)}
          </span>
        </div>
      </div>

      {/* Perforation with notches: horizontal on phones, vertical from sm up */}
      <div className="relative h-0 @lg:h-auto @lg:w-0" aria-hidden="true">
        <div className="absolute inset-x-5 top-0 border-t-2 border-dashed border-[var(--stage-border)] @lg:inset-x-auto @lg:inset-y-5 @lg:left-0 @lg:border-l-2 @lg:border-t-0" />
        <div className="absolute -left-3 -top-3 h-6 w-6 rounded-full bg-[var(--background)] @lg:-left-3 @lg:-top-3" />
        <div className="absolute -right-3 -top-3 h-6 w-6 rounded-full bg-[var(--background)] @lg:-bottom-3 @lg:-left-3 @lg:right-auto @lg:top-auto" />
      </div>

      {/* Tear-off */}
      <div className="flex items-center gap-4 bg-[#f8f6f1] px-5 py-4 text-[#0b1f1e] @lg:w-[200px] @lg:flex-col @lg:justify-center @lg:gap-2 @lg:py-5">
        <div className="flex h-24 w-24 shrink-0 items-center justify-center rounded-xl bg-[#f8f6f1] @lg:h-32 @lg:w-32">
          {qr ? (
            <img src={qr} alt={t("tickets.stub.scanAtDoor")} className="h-full w-full" />
          ) : (
            <div className="h-full w-full rounded-xl border-2 border-dashed border-[#c8c0b0]" />
          )}
        </div>
        <div className="@lg:text-center">
          <p className="text-sm font-bold">{stateLabel}</p>
          <p className="tabular-nums mt-0.5 text-xs text-[#556461]">{ticket.orderId.replace(/^ord_/, "").slice(0, 8)}</p>
        </div>
      </div>
    </div>
    </div>
  );
}
