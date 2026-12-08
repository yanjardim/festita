import * as React from "react";
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { Sparkles } from "lucide-react";
import { Trans, useTranslation } from "@festita/i18n";
import { HomeLocationPicker } from "@/components/HomeLocationPicker";
import type { SavedHomeLocation } from "@/lib/location";
import { useAuth } from "@/lib/auth";
import { FestitaLogo } from "@/components/FestitaLogo";
import { Button } from "@/components/ui/button";
import { TicketCard, TicketDivider } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { buildSeoHead } from "@/lib/seo";

export interface AuthSearch {
  redirect?: string;
  /** Return to this event's chat after signing in. */
  chat?: string;
}

const SLUG_PATTERN = /^[A-Za-z0-9_-]{1,120}$/;
const SAFE_REDIRECT_PATTERN = /^\/(?:create|comunidades|c\/new|c\/[a-z0-9-]{2,64}|c\/invite\/[A-Za-z0-9_-]{6,120})$/;

export const Route = createFileRoute("/auth")({
  head: () =>
    buildSeoHead({
      title: "Entrar ou criar conta — Festita",
      description: "Entre na sua conta Festita ou crie uma grátis para descobrir eventos perto de você, confirmar presença e organizar encontros.",
      noindex: true,
      nofollow: true,
      omitCanonical: true,
    }),
  validateSearch: (raw: Record<string, unknown>): AuthSearch => {
    if (typeof raw.chat === "string" && SLUG_PATTERN.test(raw.chat)) return { chat: raw.chat };
    if (typeof raw.redirect === "string" && SAFE_REDIRECT_PATTERN.test(raw.redirect)) {
      return { redirect: raw.redirect };
    }
    return {};
  },
  component: AuthPage,
});

function AuthPage() {
  const { t } = useTranslation();
  const { login, register, toast } = useAuth();
  const navigate = useNavigate();
  const { redirect, chat } = Route.useSearch();
  const goAfterAuth = () => {
    if (chat) return navigate({ to: "/e/$slug/chat", params: { slug: chat } });
    if (redirect && SAFE_REDIRECT_PATTERN.test(redirect)) {
      if (redirect === "/create") return navigate({ to: "/create" });
      if (redirect === "/c/new") return navigate({ to: "/c/new" });
      if (redirect === "/comunidades") return navigate({ to: "/comunidades" });
      if (redirect.startsWith("/c/invite/")) {
        return navigate({ to: "/c/invite/$token", params: { token: redirect.slice("/c/invite/".length) } });
      }
      if (redirect.startsWith("/c/")) {
        return navigate({ to: "/c/$slug", params: { slug: redirect.slice("/c/".length) } });
      }
    }
    return navigate({ to: "/discover" });
  };

  const [loginEmail, setLoginEmail] = React.useState("");
  const [loginPassword, setLoginPassword] = React.useState("");

  const [regName, setRegName] = React.useState("");
  const [regEmail, setRegEmail] = React.useState("");
  const [regPassword, setRegPassword] = React.useState("");
  const [regCity, setRegCity] = React.useState("");
  const [regHome, setRegHome] = React.useState<SavedHomeLocation | null>(null);
  const [submitting, setSubmitting] = React.useState(false);

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    try {
      await login({ email: loginEmail.trim(), password: loginPassword });
      toast(t("auth.welcomeBackToast"), "success");
      await goAfterAuth();
    } catch (err) {
      toast(err instanceof Error ? err.message : t("auth.signInFailedTitle"), "error");
    } finally {
      setSubmitting(false);
    }
  };

  const handleDemoLogin = async () => {
    setSubmitting(true);
    try {
      await login({ email: "marina@festita.com", password: "festita1234" });
      toast(t("auth.demoSignedInToast"), "success");
      await goAfterAuth();
    } catch (err) {
      toast(err instanceof Error ? err.message : t("auth.signInFailedTitle"), "error");
    } finally {
      setSubmitting(false);
    }
  };

  const handleRegister = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    try {
      await register({
        displayName: regName.trim(),
        email: regEmail.trim(),
        password: regPassword,
        homeCity: regCity.trim() || undefined,
        ...(regHome && regHome.label === regCity.trim()
          ? { homeLatitude: regHome.latitude, homeLongitude: regHome.longitude }
          : {}),
      });
      toast(t("auth.accountCreatedToast"), "success");
      await goAfterAuth();
    } catch (err) {
      toast(err instanceof Error ? err.message : t("auth.signInFailedTitle"), "error");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="bg-[var(--background)] px-4 py-12 sm:px-6 sm:py-16">
      <div className="mx-auto max-w-md">
            <div className="mb-6 flex flex-col items-center text-center">
              <h1 className="sr-only">
                {t("auth.signInTab")} · {t("auth.registerTab")} — Festita
              </h1>
              <FestitaLogo />
              <p className="mt-2 text-sm text-[var(--muted-foreground)]">
                {t("auth.subtitle")}
              </p>
            </div>

            <TicketCard className="p-5">
        <Tabs defaultValue="signin">
          <TabsList className="grid w-full grid-cols-2">
            <TabsTrigger value="signin">{t("auth.signInTab")}</TabsTrigger>
            <TabsTrigger value="register">{t("auth.registerTab")}</TabsTrigger>
          </TabsList>

          <TabsContent value="signin">
            <form onSubmit={handleLogin} className="space-y-3">
              <div>
                <label className="mb-1 block text-xs font-bold">{t("auth.emailLabel")}</label>
                <Input
                  type="email"
                  required
                  placeholder={t("auth.emailPlaceholder")}
                  value={loginEmail}
                  onChange={(e) => setLoginEmail(e.target.value)}
                />
              </div>
              <div>
                <div className="mb-1 flex items-baseline justify-between gap-3">
                  <label htmlFor="signin-password" className="block text-xs font-bold">{t("auth.passwordLabel")}</label>
                  <Link
                    to="/redefinir-senha"
                    className="rounded text-xs font-semibold text-[var(--primary)] hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ring)]"
                  >
                    {t("account.forgotPasswordLink")}
                  </Link>
                </div>
                <Input
                  id="signin-password"
                  type="password"
                  required
                  autoComplete="current-password"
                  placeholder="••••••••"
                  value={loginPassword}
                  onChange={(e) => setLoginPassword(e.target.value)}
                />
              </div>
              <Button type="submit" disabled={submitting} className="w-full">
                {t("auth.signInBtn")}
              </Button>
            </form>
          </TabsContent>

          <TabsContent value="register">
            <form onSubmit={handleRegister} className="space-y-3">
              <div>
                <label className="mb-1 block text-xs font-bold">{t("auth.nameLabel")}</label>
                <Input
                  required
                  minLength={2}
                  placeholder={t("auth.namePlaceholder")}
                  value={regName}
                  onChange={(e) => setRegName(e.target.value)}
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-bold">{t("auth.emailLabel")}</label>
                <Input
                  type="email"
                  required
                  placeholder={t("auth.emailPlaceholder")}
                  value={regEmail}
                  onChange={(e) => setRegEmail(e.target.value)}
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-bold">{t("auth.passwordMinLabel")}</label>
                <Input
                  type="password"
                  required
                  minLength={8}
                  placeholder={t("auth.passwordPlaceholder")}
                  value={regPassword}
                  onChange={(e) => setRegPassword(e.target.value)}
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-bold">{t("auth.cityLabel")}</label>
                <HomeLocationPicker
                  placeholder={t("auth.cityPlaceholder")}
                  value={regCity}
                  onChangeText={(next) => {
                    setRegCity(next);
                    setRegHome(null);
                  }}
                  onSelect={(place) => {
                    setRegCity(place.label);
                    setRegHome(place);
                  }}
                  onClear={() => setRegHome(null)}
                />
              </div>
              <Button type="submit" disabled={submitting} className="w-full">
                {t("auth.createAccountBtn")}
              </Button>
              <p className="text-center text-xs leading-relaxed text-[var(--muted-foreground)]">
                <Trans
                  i18nKey="safety.consent"
                  components={{
                    terms: (
                      <Link
                        to="/termos"
                        target="_blank"
                        className="font-semibold text-[var(--foreground)] underline underline-offset-2 hover:text-[var(--primary)]"
                      />
                    ),
                    privacy: (
                      <Link
                        to="/privacidade"
                        target="_blank"
                        className="font-semibold text-[var(--foreground)] underline underline-offset-2 hover:text-[var(--primary)]"
                      />
                    ),
                  }}
                />
              </p>
            </form>
          </TabsContent>
        </Tabs>

        <TicketDivider />

        <div className="text-center">
          <p className="mb-2.5 text-xs text-[var(--muted-foreground)]">
            {t("auth.demoHint")}
          </p>
          <Button
            type="button"
            variant="outline"
            disabled={submitting}
            onClick={() => void handleDemoLogin()}
            className="w-full"
          >
            <Sparkles className="h-4 w-4 text-[var(--primary)]" />
            {t("auth.demoBtn")}
          </Button>
        </div>
            </TicketCard>
      </div>
    </div>
  );
}
