import * as React from "react";
import { Link, createFileRoute, useNavigate } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Users } from "lucide-react";
import { useTranslation } from "@festita/i18n";
import { getApiClient } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { buildSeoHead } from "@/lib/seo";
import { CommunityPennant } from "@/components/communities/CommunityPennant";
import { Button } from "@/components/ui/button";

export const Route = createFileRoute("/c/invite/$token")({
  head: () =>
    buildSeoHead({
      title: "Convite de comunidade — Festita",
      description: "Aceite seu convite para participar da comunidade no Festita.",
      noindex: true,
      nofollow: true,
    }),
  component: CommunityInviteRedeemPage,
});

function CommunityInviteRedeemPage() {
  const { token } = Route.useParams();
  const { t } = useTranslation();
  const { user, toast } = useAuth();
  const navigate = useNavigate();
  const queryClient = useQueryClient();

  const previewQuery = useQuery({
    queryKey: ["community-invite-preview", token],
    queryFn: () => getApiClient().getCommunityInviteLinkPreview(token),
  });

  const redeemMutation = useMutation({
    mutationFn: () => getApiClient().redeemCommunityInviteLink(token),
    onSuccess: ({ community }) => {
      void queryClient.invalidateQueries({ queryKey: ["my-communities"] });
      void queryClient.invalidateQueries({ queryKey: ["community", community.slug] });
      void navigate({ to: "/c/$slug", params: { slug: community.slug } });
    },
    onError: (err) => {
      toast(err instanceof Error ? err.message : t("common.tryAgain"), "error");
    },
  });

  const preview = previewQuery.data;

  return (
    <div className="festita-stage flex min-h-[calc(100vh-4rem)] flex-col items-center justify-center px-4 py-12 text-center">
      {previewQuery.isLoading ? (
        <p className="text-sm text-[var(--stage-muted)]">{t("common.loading")}</p>
      ) : !preview?.valid || !preview.community ? (
        <div className="max-w-sm space-y-4">
          <h1 className="font-display text-3xl font-extrabold text-[var(--stage-foreground)]">
            {t("communities.gate.closedGroup")}
          </h1>
          <p className="text-sm text-[var(--stage-muted)]">
            {t("communities.gate.inviteOnlyHint")}
          </p>
          <Button asChild variant="outline" className="rounded-full border-white/25 text-white hover:bg-white/10">
            <Link to="/comunidades">{t("communities.actions.backToDirectory")}</Link>
          </Button>
        </div>
      ) : (
        <div className="flex max-w-sm flex-col items-center">
          <CommunityPennant
            name={preview.community.name}
            accent={preview.community.accent}
            avatarUrl={preview.community.avatarUrl}
            size="xl"
          />
          <h1 className="mt-6 font-display text-3xl font-extrabold leading-tight tracking-[-0.03em] text-[var(--stage-foreground)]">
            {preview.community.name}
          </h1>
          <p className="mt-2 inline-flex items-center gap-1.5 text-sm text-[var(--stage-muted)]">
            <Users className="h-4 w-4" />
            {t("communities.memberCount", { count: preview.community.memberCount })}
          </p>

          <div className="mt-8 flex w-full flex-col gap-2.5">
            {user ? (
              <Button
                className="h-12 w-full rounded-full font-extrabold"
                disabled={redeemMutation.isPending}
                onClick={() => redeemMutation.mutate()}
              >
                {t("communities.actions.acceptInvite")}
              </Button>
            ) : (
              <Button asChild className="h-12 w-full rounded-full font-extrabold">
                <Link to="/auth" search={{ redirect: `/c/invite/${token}` }}>
                  {t("common.signIn")}
                </Link>
              </Button>
            )}
            <Button
              asChild
              variant="ghost"
              className="h-11 w-full rounded-full border border-white/20 text-white hover:bg-white/10"
            >
              <Link to="/comunidades">{t("communities.actions.backToDirectory")}</Link>
            </Button>
          </div>
        </div>
      )}
    </div>
  );
}
