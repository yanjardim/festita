import * as React from "react";
import { createFileRoute, Link } from "@tanstack/react-router";
import { MailCheck, TriangleAlert } from "lucide-react";
import { useTranslation } from "@festita/i18n";
import { useAuth } from "@/lib/auth";
import { FestitaLogo } from "@/components/FestitaLogo";
import { Button } from "@/components/ui/button";
import { TicketCard } from "@/components/ui/card";
import { buildSeoHead } from "@/lib/seo";

export interface VerifySearch {
  /** Set by the API when the link was invalid or expired. */
  error?: string;
}

/** Landing page for the email verification link (the API verifies, then redirects here). */
export const Route = createFileRoute("/verificar-email")({
  head: () =>
    buildSeoHead({
      title: "Confirmar e-mail — Festita",
      description: "Confirmação do e-mail da sua conta Festita.",
      noindex: true,
      nofollow: true,
      omitCanonical: true,
    }),
  validateSearch: (raw: Record<string, unknown>): VerifySearch =>
    typeof raw.error === "string" && raw.error.length > 0 ? { error: raw.error.slice(0, 64) } : {},
  component: VerifyEmailPage,
});

function VerifyEmailPage() {
  const { t } = useTranslation();
  const { error } = Route.useSearch();
  const { user, refreshUser } = useAuth();
  const ok = !error;

  // Pick up the new verified state (and any claimed guest RSVPs) if this browser is signed in.
  React.useEffect(() => {
    if (ok) void refreshUser();
  }, [ok, refreshUser]);

  return (
    <div className="bg-[var(--background)] px-4 py-12 sm:px-6 sm:py-16">
      <div className="mx-auto max-w-md">
        <div className="mb-6 flex justify-center">
          <FestitaLogo />
        </div>
        <TicketCard className="p-5 sm:p-6" role={ok ? "status" : "alert"}>
          <span
            aria-hidden="true"
            className={`mb-3 flex h-11 w-11 items-center justify-center rounded-2xl ${
              ok ? "bg-[var(--going)]/15 text-[var(--going)]" : "bg-[var(--accent)]/20 text-[var(--foreground)]"
            }`}
          >
            {ok ? <MailCheck className="h-5 w-5" /> : <TriangleAlert className="h-5 w-5" />}
          </span>
          <h1 className="font-display text-xl font-extrabold tracking-tight">
            {ok ? t("account.verify.successTitle") : t("account.verify.errorTitle")}
          </h1>
          <p className="mt-2 text-sm text-[var(--muted-foreground)]">
            {ok ? t("account.verify.successBody") : t("account.verify.errorBody")}
          </p>
          <div className="mt-5 flex flex-col gap-2 sm:flex-row">
            {user || !ok ? (
              <Button asChild className="sm:flex-1">
                <Link to={user ? "/profile" : "/auth"}>{user ? t("account.verify.goToProfile") : t("account.goToSignIn")}</Link>
              </Button>
            ) : null}
            <Button asChild variant={user || !ok ? "outline" : "default"} className="sm:flex-1">
              <Link to="/discover">{t("account.verify.goExplore")}</Link>
            </Button>
          </div>
        </TicketCard>
      </div>
    </div>
  );
}
