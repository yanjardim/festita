import * as React from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { CheckCircle2, ExternalLink, Landmark, Lock } from "lucide-react";
import { useTranslation } from "@festita/i18n";
import { getApiClient } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";

export interface CommunityPayoutsCardProps {
  communitySlug: string;
  isOwner: boolean;
}

export function CommunityPayoutsCard({ communitySlug, isOwner }: CommunityPayoutsCardProps) {
  const { t } = useTranslation();
  const { toast } = useAuth();
  const queryClient = useQueryClient();

  const { data, isLoading } = useQuery({
    queryKey: ["community-payout-account", communitySlug],
    queryFn: () => getApiClient().getCommunityPayoutAccount(communitySlug),
  });

  React.useEffect(() => {
    const onMsg = (ev: MessageEvent) => {
      if (ev.data === "festita:payouts-updated") {
        void queryClient.invalidateQueries({ queryKey: ["community-payout-account", communitySlug] });
      }
    };
    const onFocus = () => {
      void queryClient.invalidateQueries({ queryKey: ["community-payout-account", communitySlug] });
    };
    window.addEventListener("message", onMsg);
    window.addEventListener("focus", onFocus);
    return () => {
      window.removeEventListener("message", onMsg);
      window.removeEventListener("focus", onFocus);
    };
  }, [communitySlug, queryClient]);

  const onboardMutation = useMutation({
    mutationFn: () =>
      getApiClient().startCommunityPayoutOnboarding(
        communitySlug,
        `${window.location.origin}/payouts/return`,
      ),
    onSuccess: ({ account }) => {
      void queryClient.invalidateQueries({ queryKey: ["community-payout-account", communitySlug] });
      if (account.onboardingUrl) {
        window.open(account.onboardingUrl, "_blank", "noopener");
      }
    },
    onError: (err) => {
      toast(err instanceof Error ? err.message : t("common.tryAgain"), "error");
    },
  });

  const account = data?.account ?? null;
  const active = Boolean(account?.chargesEnabled);

  return (
    <Card className="p-5">
      <div className="flex items-start gap-3">
        <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[var(--secondary)] text-[var(--foreground)]">
          <Landmark className="h-5 w-5" />
        </span>
        <div className="min-w-0 flex-1">
          <h3 className="text-base font-extrabold text-[var(--foreground)]">
            {t("communities.settings.payoutsTitle")}
          </h3>
          {isLoading ? (
            <p className="mt-1 text-sm text-[var(--muted-foreground)]">{t("common.loading")}</p>
          ) : active ? (
            <div className="mt-1.5 flex items-center gap-2 text-sm font-semibold text-[var(--going)]">
              <CheckCircle2 className="h-4 w-4 shrink-0" />
              <span>{t("communities.settings.payoutsActive")}</span>
            </div>
          ) : (
            <p className="mt-1 text-sm text-[var(--muted-foreground)]">
              {t("communities.settings.payoutsNeeded")}
            </p>
          )}

          {!isOwner && (
            <p className="mt-2 inline-flex items-center gap-1.5 text-xs font-medium text-[var(--muted-foreground)]">
              <Lock className="h-3.5 w-3.5" />
              {t("communities.settings.payoutsOwnerOnly")}
            </p>
          )}

          {isOwner && !active && (
            <div className="mt-3">
              <Button
                type="button"
                size="sm"
                className="rounded-full"
                disabled={onboardMutation.isPending}
                onClick={() => onboardMutation.mutate()}
              >
                <ExternalLink className="h-3.5 w-3.5" />
                {t("communities.settings.payoutsConnect")}
              </Button>
            </div>
          )}
        </div>
      </div>
    </Card>
  );
}
