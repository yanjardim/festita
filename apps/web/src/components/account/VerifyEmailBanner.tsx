import * as React from "react";
import { Mail } from "lucide-react";
import { useTranslation } from "@festita/i18n";
import { getApiClient } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { Button } from "@/components/ui/button";

/** Nudge shown on the profile until the account email is confirmed. Never blocks anything. */
export function VerifyEmailBanner() {
  const { t } = useTranslation();
  const { user, toast } = useAuth();
  const [sending, setSending] = React.useState(false);

  if (!user || user.emailVerified) return null;

  const resend = async () => {
    setSending(true);
    try {
      await getApiClient().sendVerificationEmail(user.email);
      toast(t("account.verify.resentToast", { email: user.email }), "success");
    } catch (err) {
      toast(err instanceof Error ? err.message : t("common.tryAgain"), "error");
    } finally {
      setSending(false);
    }
  };

  return (
    <div className="flex flex-col gap-3 rounded-[var(--radius-poster)] border border-[var(--accent)]/50 bg-[var(--accent)]/10 p-4 sm:flex-row sm:items-center">
      <span
        aria-hidden="true"
        className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[var(--accent)] text-[#0B1F1E]"
      >
        <Mail className="h-4 w-4" />
      </span>
      <div className="min-w-0 flex-1">
        <p className="text-sm font-bold text-[var(--foreground)]">{t("account.verify.bannerTitle")}</p>
        <p className="text-xs text-[var(--muted-foreground)]">
          {t("account.verify.bannerBody", { email: user.email })}
        </p>
      </div>
      <Button type="button" variant="outline" size="sm" disabled={sending} onClick={() => void resend()} className="shrink-0">
        {sending ? t("account.verify.resending") : t("account.verify.resend")}
      </Button>
    </div>
  );
}
