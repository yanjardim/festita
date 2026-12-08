import * as React from "react";
import { Link, createFileRoute, useNavigate } from "@tanstack/react-router";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { ArrowLeft } from "lucide-react";
import { useTranslation } from "@festita/i18n";
import { getApiClient } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { buildSeoHead } from "@/lib/seo";
import { RequireAuth } from "@/components/RequireAuth";
import {
  CommunityFormFields,
  type CommunityFormState,
} from "@/components/communities/CommunityFormFields";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";

export const Route = createFileRoute("/c/new")({
  head: () =>
    buildSeoHead({
      title: "Criar comunidade — Festita",
      description: "Crie uma comunidade local no Festita.",
      noindex: true,
      nofollow: true,
    }),
  component: CreateCommunityPage,
});

function CreateCommunityPage() {
  const { t } = useTranslation();
  const { user, toast } = useAuth();
  const navigate = useNavigate();
  const queryClient = useQueryClient();

  const [form, setForm] = React.useState<CommunityFormState>({
    name: "",
    slug: "",
    tagline: "",
    description: "",
    rules: "",
    links: [],
    category: "community",
    homeCity: user?.homeCity ?? "",
    visibility: "public",
    postingMode: "all_members",
    accent: "hibisco",
    coverUrl: null,
    coverPreset: "sunset-poster",
    avatarUrl: null,
  });

  const createMutation = useMutation({
    mutationFn: () =>
      getApiClient().createCommunity({
        ...form,
        links: form.links.filter((l) => l.label.trim() && l.url.trim()),
      }),
    onSuccess: ({ community }) => {
      void queryClient.invalidateQueries({ queryKey: ["my-communities"] });
      void queryClient.invalidateQueries({ queryKey: ["communities-directory"] });
      void navigate({ to: "/c/$slug", params: { slug: community.slug } });
    },
    onError: (err) => {
      toast(err instanceof Error ? err.message : t("common.tryAgain"), "error");
    },
  });

  const canSubmit = form.name.trim().length >= 2 && form.slug.trim().length >= 3 && form.homeCity.trim().length >= 2;

  return (
    <RequireAuth returnTo="/c/new">
      <div className="mx-auto max-w-3xl px-4 pb-24 pt-6 sm:px-6 md:py-10">
        <Link
          to="/comunidades"
          className="inline-flex items-center gap-1.5 text-xs font-bold text-[var(--muted-foreground)] hover:text-[var(--foreground)]"
        >
          <ArrowLeft className="h-3.5 w-3.5" />
          {t("communities.actions.backToDirectory")}
        </Link>

        <div className="mt-3">
          <h1 className="font-display text-3xl font-extrabold tracking-[-0.03em] text-[var(--foreground)] sm:text-4xl">
            {t("communities.settings.createTitle")}
          </h1>
          <p className="mt-1.5 text-sm text-[var(--muted-foreground)]">
            {t("communities.settings.createSub")}
          </p>
        </div>

        <Card className="mt-6 p-5 sm:p-7">
          <form
            onSubmit={(e) => {
              e.preventDefault();
              if (canSubmit) createMutation.mutate();
            }}
            className="space-y-6"
          >
            <CommunityFormFields value={form} onChange={setForm} autoSlug />

            <div className="flex items-center justify-end gap-3 border-t border-[var(--border)] pt-5">
              <Button asChild type="button" variant="ghost" className="rounded-full">
                <Link to="/comunidades">{t("common.cancel")}</Link>
              </Button>
              <Button
                type="submit"
                className="rounded-full px-6 font-bold"
                disabled={!canSubmit || createMutation.isPending}
              >
                {createMutation.isPending ? t("common.saving") : t("communities.createAction")}
              </Button>
            </div>
          </form>
        </Card>
      </div>
    </RequireAuth>
  );
}
