import * as React from "react";
import { createFileRoute, Link } from "@tanstack/react-router";
import { KeyRound, MailCheck, TriangleAlert } from "lucide-react";
import { useTranslation } from "@festita/i18n";
import { ApiError } from "@festita/api-client";
import { getApiClient } from "@/lib/api";
import { FestitaLogo } from "@/components/FestitaLogo";
import { Button } from "@/components/ui/button";
import { TicketCard } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { buildSeoHead } from "@/lib/seo";

export interface ResetSearch {
  /** Single-use token from the reset email. */
  token?: string;
}

const TOKEN_PATTERN = /^[A-Za-z0-9_-]{8,200}$/;
const MIN_PASSWORD = 8;

export const Route = createFileRoute("/redefinir-senha")({
  head: () => {
    const seo = buildSeoHead({
      title: "Redefinir senha — Festita",
      description: "Crie uma nova senha para a sua conta Festita.",
      noindex: true,
      nofollow: true,
      omitCanonical: true,
    });
    // The reset token lives in this page's URL: never leak it through the Referer header.
    return { ...seo, meta: [...seo.meta, { name: "referrer", content: "no-referrer" }] };
  },
  validateSearch: (raw: Record<string, unknown>): ResetSearch =>
    typeof raw.token === "string" && TOKEN_PATTERN.test(raw.token) ? { token: raw.token } : {},
  component: ResetPasswordPage,
});

function ResetPasswordPage() {
  const { token } = Route.useSearch();
  return (
    <div className="bg-[var(--background)] px-4 py-12 sm:px-6 sm:py-16">
      <div className="mx-auto max-w-md">
        <div className="mb-6 flex justify-center">
          <FestitaLogo />
        </div>
        <TicketCard className="p-5 sm:p-6">{token ? <SetNewPassword token={token} /> : <RequestResetLink />}</TicketCard>
      </div>
    </div>
  );
}

function StatusIcon({ tone, children }: { tone: "primary" | "going" | "warning"; children: React.ReactNode }) {
  const tones = {
    primary: "bg-[var(--primary)]/10 text-[var(--primary)]",
    going: "bg-[var(--going)]/15 text-[var(--going)]",
    warning: "bg-[var(--accent)]/20 text-[var(--foreground)]",
  } as const;
  return (
    <span className={`mb-3 flex h-11 w-11 items-center justify-center rounded-2xl ${tones[tone]}`} aria-hidden="true">
      {children}
    </span>
  );
}

function RequestResetLink() {
  const { t } = useTranslation();
  const [email, setEmail] = React.useState("");
  const [sentTo, setSentTo] = React.useState<string | null>(null);
  const [sending, setSending] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);

  const send = async (address: string) => {
    setSending(true);
    setError(null);
    try {
      await getApiClient().requestPasswordReset(address);
      setSentTo(address);
    } catch (err) {
      // The API answers the same way for unknown emails; only transport/validation errors land here.
      setError(err instanceof ApiError && err.status === 400 ? err.message : t("account.forgot.failed"));
    } finally {
      setSending(false);
    }
  };

  if (sentTo) {
    return (
      <div role="status">
        <StatusIcon tone="going">
          <MailCheck className="h-5 w-5" />
        </StatusIcon>
        <h1 className="font-display text-xl font-extrabold tracking-tight">{t("account.forgot.sentTitle")}</h1>
        <p className="mt-2 text-sm text-[var(--muted-foreground)]">{t("account.forgot.sentBody", { email: sentTo })}</p>
        <p className="mt-3 text-xs text-[var(--muted-foreground)]">{t("account.forgot.sentHint")}</p>
        {error && (
          <p role="alert" className="mt-3 text-sm font-semibold text-[var(--destructive)]">
            {error}
          </p>
        )}
        <div className="mt-5 flex flex-col gap-2 sm:flex-row">
          <Button type="button" variant="outline" disabled={sending} onClick={() => void send(sentTo)} className="sm:flex-1">
            {sending ? t("account.forgot.sending") : t("account.forgot.resend")}
          </Button>
          <Button asChild className="sm:flex-1">
            <Link to="/auth">{t("account.backToSignIn")}</Link>
          </Button>
        </div>
      </div>
    );
  }

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        void send(email.trim().toLowerCase());
      }}
    >
      <StatusIcon tone="primary">
        <KeyRound className="h-5 w-5" />
      </StatusIcon>
      <h1 className="font-display text-xl font-extrabold tracking-tight">{t("account.forgot.title")}</h1>
      <p className="mt-2 text-sm text-[var(--muted-foreground)]">{t("account.forgot.subtitle")}</p>
      <label htmlFor="reset-email" className="mb-1 mt-5 block text-xs font-bold">
        {t("auth.emailLabel")}
      </label>
      <Input
        id="reset-email"
        type="email"
        required
        autoComplete="email"
        autoFocus
        placeholder={t("auth.emailPlaceholder")}
        value={email}
        onChange={(e) => setEmail(e.target.value)}
        aria-invalid={error ? true : undefined}
        aria-describedby={error ? "reset-email-error" : undefined}
      />
      {error && (
        <p id="reset-email-error" role="alert" className="mt-2 text-sm font-semibold text-[var(--destructive)]">
          {error}
        </p>
      )}
      <Button type="submit" disabled={sending} className="mt-4 w-full">
        {sending ? t("account.forgot.sending") : t("account.forgot.submit")}
      </Button>
      <p className="mt-4 text-center text-sm">
        <Link to="/auth" className="font-semibold text-[var(--muted-foreground)] hover:text-[var(--foreground)] hover:underline">
          {t("account.backToSignIn")}
        </Link>
      </p>
    </form>
  );
}

function SetNewPassword({ token }: { token: string }) {
  const { t } = useTranslation();
  const [password, setPassword] = React.useState("");
  const [confirm, setConfirm] = React.useState("");
  const [saving, setSaving] = React.useState(false);
  const [state, setState] = React.useState<"form" | "done" | "invalid">("form");
  const [error, setError] = React.useState<string | null>(null);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (password.length < MIN_PASSWORD) return setError(t("account.reset.tooShort"));
    if (password !== confirm) return setError(t("account.reset.mismatch"));
    setSaving(true);
    setError(null);
    try {
      await getApiClient().resetPassword(token, password);
      setState("done");
    } catch (err) {
      // Better Auth answers expired, reused or unknown tokens with INVALID_TOKEN.
      if (err instanceof ApiError && (err.code === "INVALID_TOKEN" || err.code === "USER_NOT_FOUND")) {
        setState("invalid");
      } else {
        setError(err instanceof Error ? err.message : t("common.tryAgain"));
      }
    } finally {
      setSaving(false);
    }
  };

  if (state === "done") {
    return (
      <div role="status">
        <StatusIcon tone="going">
          <KeyRound className="h-5 w-5" />
        </StatusIcon>
        <h1 className="font-display text-xl font-extrabold tracking-tight">{t("account.reset.successTitle")}</h1>
        <p className="mt-2 text-sm text-[var(--muted-foreground)]">{t("account.reset.successBody")}</p>
        <Button asChild className="mt-5 w-full">
          <Link to="/auth">{t("account.goToSignIn")}</Link>
        </Button>
      </div>
    );
  }

  if (state === "invalid") {
    return (
      <div role="alert">
        <StatusIcon tone="warning">
          <TriangleAlert className="h-5 w-5" />
        </StatusIcon>
        <h1 className="font-display text-xl font-extrabold tracking-tight">{t("account.reset.invalidTitle")}</h1>
        <p className="mt-2 text-sm text-[var(--muted-foreground)]">{t("account.reset.invalidBody")}</p>
        <Button asChild className="mt-5 w-full">
          <Link to="/redefinir-senha">{t("account.reset.requestNew")}</Link>
        </Button>
      </div>
    );
  }

  return (
    <form onSubmit={(e) => void submit(e)}>
      <StatusIcon tone="primary">
        <KeyRound className="h-5 w-5" />
      </StatusIcon>
      <h1 className="font-display text-xl font-extrabold tracking-tight">{t("account.reset.title")}</h1>
      <p className="mt-2 text-sm text-[var(--muted-foreground)]">{t("account.reset.subtitle")}</p>
      <label htmlFor="new-password" className="mb-1 mt-5 block text-xs font-bold">
        {t("account.reset.newPasswordLabel")}
      </label>
      <Input
        id="new-password"
        type="password"
        required
        minLength={MIN_PASSWORD}
        maxLength={128}
        autoComplete="new-password"
        autoFocus
        value={password}
        onChange={(e) => setPassword(e.target.value)}
      />
      <label htmlFor="confirm-password" className="mb-1 mt-3 block text-xs font-bold">
        {t("account.reset.confirmLabel")}
      </label>
      <Input
        id="confirm-password"
        type="password"
        required
        minLength={MIN_PASSWORD}
        maxLength={128}
        autoComplete="new-password"
        value={confirm}
        onChange={(e) => setConfirm(e.target.value)}
        aria-invalid={error ? true : undefined}
        aria-describedby={error ? "reset-error" : undefined}
      />
      {error && (
        <p id="reset-error" role="alert" className="mt-2 text-sm font-semibold text-[var(--destructive)]">
          {error}
        </p>
      )}
      <Button type="submit" disabled={saving} className="mt-4 w-full">
        {saving ? t("account.reset.saving") : t("account.reset.submit")}
      </Button>
    </form>
  );
}
