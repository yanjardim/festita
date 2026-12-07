import * as React from "react";
import { createFileRoute, Link } from "@tanstack/react-router";
import { BadgeCheck } from "lucide-react";
import { useTranslation } from "@festita/i18n";
import { Button } from "@/components/ui/button";
import { TicketCard } from "@/components/ui/card";
import { notifyPayoutsUpdated } from "@/lib/payments";
import { buildSeoHead } from "@/lib/seo";

/** Where payout onboarding sends the host back. Pings the tab that opened it, then tries to close. */
export const Route = createFileRoute("/payouts/return")({
  head: () =>
    buildSeoHead({
      title: "Recebimentos — Festita",
      description: "Configuração de recebimentos do Festita.",
      noindex: true,
      nofollow: true,
      omitCanonical: true,
    }),
  component: PayoutsReturnPage,
});

function PayoutsReturnPage() {
  const { t } = useTranslation();

  React.useEffect(() => {
    notifyPayoutsUpdated();
    // Only works for tabs opened by script; otherwise the page below stays.
    if (window.opener) window.setTimeout(() => window.close(), 600);
  }, []);

  return (
    <div className="bg-[var(--background)] px-4 py-16 sm:px-6">
      <TicketCard className="mx-auto max-w-md p-8 text-center">
        <BadgeCheck className="mx-auto h-9 w-9 text-[var(--going)]" />
        <h1 className="mt-3 font-display text-2xl font-extrabold">{t("tickets.payoutsReturn.title")}</h1>
        <p className="mt-2 text-sm text-[var(--muted-foreground)]">{t("tickets.payoutsReturn.body")}</p>
        <Button asChild variant="outline" className="mt-6">
          <Link to="/">{t("tickets.payoutsReturn.back")}</Link>
        </Button>
      </TicketCard>
    </div>
  );
}
