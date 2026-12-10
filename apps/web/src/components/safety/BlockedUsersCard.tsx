import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { UserX } from "lucide-react";
import type { BlockedUserDto } from "@festita/shared";
import { formatShortDate, useFestitaLocale, useTranslation } from "@festita/i18n";
import { getApiClient } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { Button } from "../ui/button";
import { Card } from "../ui/card";
import { UserAvatar } from "../UserAvatar";

export const BLOCKED_USERS_QUERY_KEY = ["safety", "blocks"] as const;

/** Profile settings: the people you blocked, each with an unblock button. */
export function BlockedUsersCard() {
  const { t } = useTranslation();
  const { locale } = useFestitaLocale();
  const { toast } = useAuth();
  const queryClient = useQueryClient();
  const blocksQuery = useQuery({
    queryKey: BLOCKED_USERS_QUERY_KEY,
    queryFn: () => getApiClient().listBlockedUsers(),
  });
  const unblock = useMutation({
    mutationFn: (entry: BlockedUserDto) => getApiClient().unblockUser(entry.user.id),
    onSuccess: (_res, entry) => {
      toast(t("safety.blockedList.unblockedToast", { name: entry.user.displayName }), "success");
      void queryClient.invalidateQueries({ queryKey: BLOCKED_USERS_QUERY_KEY });
    },
    onError: (err) => toast(err instanceof Error ? err.message : t("safety.errorGeneric"), "error"),
  });

  const blocks = blocksQuery.data?.blocks ?? [];

  return (
    <Card className="overflow-hidden" id="bloqueados">
      <div className="flex items-start gap-3 p-4">
        <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[var(--secondary)] text-[var(--foreground)]">
          <UserX className="h-4 w-4" />
        </span>
        <div className="min-w-0">
          <h2 className="text-sm font-bold">{t("safety.blockedList.title")}</h2>
          <p className="text-xs text-[var(--muted-foreground)]">{t("safety.blockedList.description")}</p>
        </div>
      </div>
      {blocksQuery.isLoading ? (
        <p className="border-t border-[var(--border)] px-4 py-3 text-xs text-[var(--muted-foreground)]">
          {t("common.loading")}
        </p>
      ) : blocks.length === 0 ? (
        <p className="border-t border-[var(--border)] px-4 py-3 text-xs text-[var(--muted-foreground)]">
          {t("safety.blockedList.empty")}
        </p>
      ) : (
        <ul className="divide-y divide-[var(--border)] border-t border-[var(--border)]">
          {blocks.map((entry) => (
            <li key={entry.user.id} className="flex items-center gap-3 px-4 py-3">
              <UserAvatar name={entry.user.displayName} avatarUrl={entry.user.avatarUrl} size="sm" tone="neutral" />
              <div className="min-w-0 flex-1">
                <p className="truncate text-sm font-bold">{entry.user.displayName}</p>
                <p className="truncate text-xs text-[var(--muted-foreground)]">
                  @{entry.user.handle} ·{" "}
                  {t("safety.blockedList.blockedOn", { date: formatShortDate(entry.createdAt, locale) })}
                </p>
              </div>
              <Button
                type="button"
                size="sm"
                variant="outline"
                className="rounded-full"
                disabled={unblock.isPending && unblock.variables?.user.id === entry.user.id}
                onClick={() => unblock.mutate(entry)}
                aria-label={t("safety.blockedList.unblockPerson", { name: entry.user.displayName })}
              >
                {t("safety.blockedList.unblock")}
              </Button>
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}
