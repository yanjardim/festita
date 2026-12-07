import * as React from "react";
import { useNavigate } from "@tanstack/react-router";
import { Hourglass, Ticket } from "lucide-react";
import { formatFriendlyDateTime, formatShortDate, useFestitaLocale, useTranslation } from "@festita/i18n";
import type { EventDetailDto } from "@festita/shared";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { getApiClient } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { useMoney, usePaymentErrorMessage } from "@/lib/payments";
import { TicketCheckoutDialog } from "./TicketCheckoutDialog";
import { TicketStub } from "./TicketStub";

/** Replaces the free RSVP buttons on paid events: price, checkout, waitlist and the bought ticket. */
export function PaidAdmission({
  event,
  onEventUpdated,
}: {
  event: EventDetailDto;
  onEventUpdated: (event: EventDetailDto) => void;
}) {
  const ticketing = event.ticketingDetail!;
  const { t } = useTranslation();
  const { locale } = useFestitaLocale();
  const { user, toast } = useAuth();
  const navigate = useNavigate();
  const money = useMoney();
  const errorMessage = usePaymentErrorMessage();
  const [checkoutOpen, setCheckoutOpen] = React.useState(false);
  const [confirmCancel, setConfirmCancel] = React.useState(false);
  const [busy, setBusy] = React.useState(false);

  const price = ticketing.priceCents !== null ? money(ticketing.priceCents, ticketing.currency ?? "BRL") : "";
  const myTicket = ticketing.myTicket;
  const myRsvp = event.myRsvp;
  const cancelled = event.status === "cancelled";

  const rsvp = async (status: "going" | "cant_go") => {
    setBusy(true);
    try {
      const res = await getApiClient().rsvp(event.slug, { status, plusOnes: 0 });
      onEventUpdated(res.event);
      if (status === "going") toast(t("tickets.waitlistJoined"), "default");
    } catch (err) {
      toast(errorMessage(err), "error");
    } finally {
      setBusy(false);
    }
  };

  const openCheckout = () => {
    if (!user) {
      void navigate({ to: "/auth" });
      return;
    }
    setCheckoutOpen(true);
  };

  const cancelTicket = async () => {
    if (!myTicket) return;
    setBusy(true);
    try {
      await getApiClient().refundTicket(myTicket.orderId);
      const res = await getApiClient().getEvent(event.slug);
      onEventUpdated(res.event);
      toast(t("tickets.refundRequested"), "success");
      setConfirmCancel(false);
    } catch (err) {
      toast(errorMessage(err), "error");
    } finally {
      setBusy(false);
    }
  };

  const policyLine =
    ticketing.refundPolicy === "none" || !ticketing.refundDeadline
      ? t("tickets.noRefunds")
      : t("tickets.refundableUntil", { date: formatShortDate(ticketing.refundDeadline, locale) });

  if (myTicket && (myTicket.status === "paid" || myTicket.status === "refund_pending")) {
    return (
      <div className="space-y-3">
        <TicketStub
          ticket={myTicket}
          event={event}
          holderName={user?.displayName ?? ""}
        />
        <div className="flex items-center justify-between gap-3 px-1">
          <p className="text-xs text-[var(--muted-foreground)]">{policyLine}</p>
          {myTicket.refundable && (
            <Button variant="ghost" size="sm" onClick={() => setConfirmCancel(true)}>
              {t("tickets.cancelTicket")}
            </Button>
          )}
        </div>

        <Dialog open={confirmCancel} onOpenChange={setConfirmCancel}>
          <DialogContent>
            <DialogHeader>
              <DialogTitle>{t("tickets.cancelTicketTitle")}</DialogTitle>
              <DialogDescription>
                {t("tickets.cancelTicketBody", { amount: money(myTicket.pricePaidCents, myTicket.currency) })}
              </DialogDescription>
            </DialogHeader>
            <div className="grid grid-cols-2 gap-2">
              <Button variant="outline" onClick={() => setConfirmCancel(false)}>
                {t("tickets.keepTicket")}
              </Button>
              <Button variant="destructive" disabled={busy} onClick={() => void cancelTicket()}>
                {t("tickets.cancelTicketConfirm")}
              </Button>
            </div>
          </DialogContent>
        </Dialog>
      </div>
    );
  }

  const offer = ticketing.myWaitlistOffer;
  const onWaitlist = myRsvp?.status === "waitlisted";

  return (
    <div>
      <div className="flex items-start justify-between gap-3">
        <div>
          <p className="text-xs font-semibold text-[var(--muted-foreground)]">{t("tickets.ticketLabel")}</p>
          <p className="tabular-nums font-display text-3xl font-extrabold leading-tight text-[var(--foreground)]">{price}</p>
          <p className="mt-0.5 text-xs text-[var(--muted-foreground)]">
            {policyLine}. {t("tickets.paidEventNote")}
          </p>
        </div>
        {ticketing.soldOut ? (
          <Badge variant="fiesta">{t("tickets.soldOut")}</Badge>
        ) : (
          ticketing.seatsAvailable !== null && (
            <Badge variant="marigoldTint">{t("tickets.seatsLeft", { count: ticketing.seatsAvailable })}</Badge>
          )
        )}
      </div>

      <div className="mt-4 space-y-2">
        {event.canManage ? (
          <p className="rounded-xl bg-[var(--secondary)] px-3.5 py-2.5 text-sm">{t("tickets.hostingNote")}</p>
        ) : cancelled || !ticketing.salesOpen ? (
          <p className="rounded-xl bg-[var(--secondary)] px-3.5 py-2.5 text-sm">{t("tickets.salesClosed")}</p>
        ) : offer ? (
          <div className="rounded-xl border border-[var(--accent)] bg-[var(--marigold-tint)] p-3.5">
            <p className="flex items-center gap-1.5 text-sm font-bold text-[var(--marigold-ink)]">
              <Hourglass className="h-4 w-4" />
              {t("tickets.offerTitle")}
            </p>
            <p className="mt-0.5 text-xs text-[var(--marigold-ink)]">
              {t("tickets.offerBody", { time: formatFriendlyDateTime(new Date(offer.expiresAt), locale) })}
            </p>
            <Button className="mt-3 w-full" onClick={openCheckout}>
              <Ticket className="h-4 w-4" />
              {t("tickets.claimSeat")}
            </Button>
          </div>
        ) : onWaitlist ? (
          <div className="rounded-xl bg-[var(--secondary)] p-3.5">
            <p className="text-sm font-bold">{t("tickets.onWaitlist", { position: myRsvp?.waitlistPosition ?? 1 })}</p>
            <p className="mt-0.5 text-xs text-[var(--muted-foreground)]">{t("tickets.waitlistHint")}</p>
            <Button variant="outline" size="sm" className="mt-3" disabled={busy} onClick={() => void rsvp("cant_go")}>
              {t("tickets.leaveWaitlist")}
            </Button>
          </div>
        ) : ticketing.soldOut && !ticketing.myPendingOrder ? (
          <>
            <Button variant="ink" className="w-full" disabled={busy} onClick={() => (user ? void rsvp("going") : openCheckout())}>
              {t("tickets.joinWaitlist")}
            </Button>
            <p className="text-center text-xs text-[var(--muted-foreground)]">{t("tickets.waitlistHint")}</p>
          </>
        ) : (
          <Button size="lg" className="w-full" onClick={openCheckout}>
            <Ticket className="h-4 w-4" />
            {!user
              ? t("tickets.signInToBuy")
              : ticketing.myPendingOrder
                ? t("tickets.resumeCheckout")
                : `${t("tickets.getTicket")} ${price}`}
          </Button>
        )}
      </div>

      {user && (
        <TicketCheckoutDialog
          event={event}
          open={checkoutOpen}
          onOpenChange={(open) => {
            setCheckoutOpen(open);
            if (!open) void getApiClient().getEvent(event.slug).then((r) => onEventUpdated(r.event)).catch(() => undefined);
          }}
          onEventUpdated={onEventUpdated}
        />
      )}
    </div>
  );
}
