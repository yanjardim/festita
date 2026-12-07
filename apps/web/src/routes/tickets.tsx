import * as React from "react";
import { createFileRoute, Link } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { CreditCard, Ticket, Trash2 } from "lucide-react";
import { useTranslation } from "@festita/i18n";
import type { MyTicketDto } from "@festita/shared";
import { RequireAuth } from "@/components/RequireAuth";
import { TicketStub } from "@/components/payments/TicketStub";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { getApiClient } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { brandLabel, usePaymentErrorMessage } from "@/lib/payments";
import { buildSeoHead } from "@/lib/seo";

export const Route = createFileRoute("/tickets")({
  head: () =>
    buildSeoHead({
      title: "Meus ingressos — Festita",
      description: "Seus ingressos para eventos no Festita.",
      noindex: true,
      nofollow: true,
      omitCanonical: true,
    }),
  component: () => (
    <RequireAuth>
      <TicketsPage />
    </RequireAuth>
  ),
});

function isUpcoming(ticket: MyTicketDto) {
  return (
    (ticket.status === "paid" || ticket.status === "refund_pending") &&
    ticket.event !== null &&
    ticket.event.status !== "cancelled" &&
    new Date(ticket.event.endsAt ?? ticket.event.startsAt).getTime() > Date.now() - 6 * 60 * 60 * 1000
  );
}

function TicketsPage() {
  const { t } = useTranslation();
  const { user, toast } = useAuth();
  const queryClient = useQueryClient();
  const errorMessage = usePaymentErrorMessage();

  const ticketsQuery = useQuery({
    queryKey: ["my-tickets", user?.id],
    queryFn: () => getApiClient().listMyTickets(),
    enabled: Boolean(user),
  });
  const cardsQuery = useQuery({
    queryKey: ["saved-cards", user?.id],
    queryFn: () => getApiClient().listSavedCards(),
    enabled: Boolean(user),
  });

  const tickets = ticketsQuery.data?.tickets ?? [];
  const upcoming = tickets.filter(isUpcoming);
  const past = tickets.filter((tk) => !isUpcoming(tk));

  const removeCard = async (id: string) => {
    try {
      await getApiClient().deleteSavedCard(id);
      toast(t("tickets.cardRemoved"), "success");
      await queryClient.invalidateQueries({ queryKey: ["saved-cards", user?.id] });
    } catch (err) {
      toast(errorMessage(err), "error");
    }
  };

  const renderTicket = (ticket: MyTicketDto) =>
    ticket.event ? (
      <Link key={ticket.orderId} to="/e/$slug" params={{ slug: ticket.event.slug }} className="block rounded-[var(--radius-ticket)] focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[var(--ring)]">
        <TicketStub ticket={ticket} event={ticket.event} holderName={user?.displayName ?? ""} />
      </Link>
    ) : (
      <Card key={ticket.orderId} className="p-4">
        <p className="font-display font-bold">{ticket.eventTitle}</p>
        <p className="mt-0.5 text-sm text-[var(--muted-foreground)]">
          {t("tickets.eventRemoved")} {t(`tickets.manage.status.${ticket.status}`)}
        </p>
      </Card>
    );

  return (
    <div className="mx-auto max-w-3xl px-4 pb-24 pt-8 sm:px-6">
      <h1 className="font-display text-3xl font-extrabold">{t("tickets.myTickets")}</h1>
      <p className="mt-1 text-sm text-[var(--muted-foreground)]">{t("tickets.myTicketsDesc")}</p>

      {ticketsQuery.isSuccess && tickets.length === 0 && (
        <Card className="mt-6 flex flex-col items-center gap-3 p-8 text-center">
          <Ticket className="h-8 w-8 text-[var(--muted-foreground)]" />
          <p className="text-sm text-[var(--muted-foreground)]">{t("tickets.myTicketsEmpty")}</p>
          <Button asChild>
            <Link to="/discover">{t("tickets.findEvents")}</Link>
          </Button>
        </Card>
      )}

      {upcoming.length > 0 && (
        <section className="mt-8">
          <h2 className="mb-3 font-display text-lg font-bold">{t("tickets.upcomingTickets")}</h2>
          <div className="space-y-5">{upcoming.map(renderTicket)}</div>
        </section>
      )}

      {past.length > 0 && (
        <section className="mt-10">
          <h2 className="mb-3 font-display text-lg font-bold">{t("tickets.pastTickets")}</h2>
          <div className="space-y-4">{past.map(renderTicket)}</div>
        </section>
      )}

      <section className="mt-12">
        <h2 className="mb-3 flex items-center gap-2 font-display text-lg font-bold">
          <CreditCard className="h-5 w-5 text-[var(--muted-foreground)]" />
          {t("tickets.savedCardsTitle")}
        </h2>
        {(cardsQuery.data?.methods.length ?? 0) === 0 ? (
          <p className="text-sm text-[var(--muted-foreground)]">{t("tickets.savedCardsEmpty")}</p>
        ) : (
          <ul className="divide-y divide-[var(--border)] rounded-[var(--radius-poster)] border border-[var(--border)] bg-[var(--card)]">
            {cardsQuery.data!.methods.map((card) => (
              <li key={card.id} className="flex items-center justify-between gap-3 px-4 py-3">
                <div>
                  <p className="tabular-nums text-sm font-semibold">
                    {brandLabel(card.brand)} •••• {card.last4}
                  </p>
                  <p className="tabular-nums text-xs text-[var(--muted-foreground)]">
                    {t("tickets.cardExpires", { month: String(card.expMonth).padStart(2, "0"), year: card.expYear })}
                  </p>
                </div>
                <Button variant="ghost" size="sm" onClick={() => void removeCard(card.id)}>
                  <Trash2 className="h-4 w-4" />
                  {t("tickets.removeCard")}
                </Button>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
