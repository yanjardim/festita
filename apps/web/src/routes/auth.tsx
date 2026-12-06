import * as React from "react";
import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { Sparkles } from "lucide-react";
import { useAuth } from "@/lib/auth";
import { FestitaLogo } from "@/components/FestitaLogo";
import { Button } from "@/components/ui/button";
import { TicketCard, TicketDivider } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";

export const Route = createFileRoute("/auth")({
  component: AuthPage,
});

function AuthPage() {
  const { login, register, toast } = useAuth();
  const navigate = useNavigate();

  const [loginEmail, setLoginEmail] = React.useState("");
  const [loginPassword, setLoginPassword] = React.useState("");

  const [regName, setRegName] = React.useState("");
  const [regEmail, setRegEmail] = React.useState("");
  const [regPassword, setRegPassword] = React.useState("");
  const [regCity, setRegCity] = React.useState("São Paulo");
  const [submitting, setSubmitting] = React.useState(false);

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    try {
      await login({ email: loginEmail.trim(), password: loginPassword });
      toast("Welcome back!", "success");
      await navigate({ to: "/discover" });
    } catch (err) {
      toast(err instanceof Error ? err.message : "Could not sign in.", "error");
    } finally {
      setSubmitting(false);
    }
  };

  const handleDemoLogin = async () => {
    setSubmitting(true);
    try {
      await login({ email: "marina@festita.com", password: "festita1234" });
      toast("Signed in as Marina Costa (demo)", "success");
      await navigate({ to: "/discover" });
    } catch (err) {
      toast(err instanceof Error ? err.message : "Demo login unavailable.", "error");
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
      });
      toast("Account created!", "success");
      await navigate({ to: "/discover" });
    } catch (err) {
      toast(err instanceof Error ? err.message : "Could not create account.", "error");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="bg-[var(--stage)] pb-6">
      <div className="mx-auto max-w-5xl px-0 pt-4 sm:px-3 lg:px-4">
        <div className="festita-sheet px-4 py-12 shadow-[0_24px_60px_rgba(0,0,0,0.24)]">
          <div className="mx-auto max-w-md">
            <div className="mb-6 flex flex-col items-center text-center">
              <FestitaLogo />
              <p className="mt-2 text-sm text-[var(--muted-foreground)]">
                Sign in to host events, follow friends, and sync your calendar.
              </p>
            </div>

            <TicketCard className="p-5">
        <Tabs defaultValue="signin">
          <TabsList className="grid w-full grid-cols-2">
            <TabsTrigger value="signin">Sign in</TabsTrigger>
            <TabsTrigger value="register">Create account</TabsTrigger>
          </TabsList>

          <TabsContent value="signin">
            <form onSubmit={handleLogin} className="space-y-3">
              <div>
                <label className="mb-1 block text-xs font-bold">Email</label>
                <Input
                  type="email"
                  required
                  placeholder="you@example.com"
                  value={loginEmail}
                  onChange={(e) => setLoginEmail(e.target.value)}
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-bold">Password</label>
                <Input
                  type="password"
                  required
                  placeholder="••••••••"
                  value={loginPassword}
                  onChange={(e) => setLoginPassword(e.target.value)}
                />
              </div>
              <Button type="submit" disabled={submitting} className="w-full">
                Sign in
              </Button>
            </form>
          </TabsContent>

          <TabsContent value="register">
            <form onSubmit={handleRegister} className="space-y-3">
              <div>
                <label className="mb-1 block text-xs font-bold">Your name</label>
                <Input
                  required
                  minLength={2}
                  placeholder="e.g. Marina Costa"
                  value={regName}
                  onChange={(e) => setRegName(e.target.value)}
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-bold">Email</label>
                <Input
                  type="email"
                  required
                  placeholder="you@example.com"
                  value={regEmail}
                  onChange={(e) => setRegEmail(e.target.value)}
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-bold">Password (8+ characters)</label>
                <Input
                  type="password"
                  required
                  minLength={8}
                  placeholder="At least 8 characters"
                  value={regPassword}
                  onChange={(e) => setRegPassword(e.target.value)}
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-bold">Home city</label>
                <Input
                  placeholder="São Paulo"
                  value={regCity}
                  onChange={(e) => setRegCity(e.target.value)}
                />
              </div>
              <Button type="submit" disabled={submitting} className="w-full">
                Create account
              </Button>
            </form>
          </TabsContent>
        </Tabs>

        <TicketDivider />

        <div className="text-center">
          <p className="mb-2.5 text-xs text-[var(--muted-foreground)]">
            Exploring locally? Jump right in with our seeded host account.
          </p>
          <Button
            type="button"
            variant="outline"
            disabled={submitting}
            onClick={() => void handleDemoLogin()}
            className="w-full"
          >
            <Sparkles className="h-4 w-4 text-[var(--primary)]" />
            Try demo account (marina@festita.com)
          </Button>
        </div>
            </TicketCard>
          </div>
        </div>
      </div>
    </div>
  );
}
