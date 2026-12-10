import * as React from "react";
import { useNavigate } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import * as PopoverPrimitive from "@radix-ui/react-popover";
import { Bell, Check, CheckCheck, Sparkles } from "lucide-react";
import type { NotificationDto } from "@festita/shared";
import { formatChatTime, useFestitaLocale, useTranslation } from "@festita/i18n";
import { getApiClient } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { UserAvatar } from "@/components/UserAvatar";
import { CommunityPennant } from "./CommunityPennant";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

export const NOTIFICATIONS_QUERY_KEY = ["notifications"] as const;

export function NotificationBell() {
  const { t } = useTranslation();
  const { locale } = useFestitaLocale();
  const { user, toast } = useAuth();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [open, setOpen] = React.useState(false);

  const { data } = useQuery({
    queryKey: NOTIFICATIONS_QUERY_KEY,
    queryFn: () => getApiClient().listNotifications({ limit: 35 }),
    enabled: Boolean(user),
    refetchInterval: 25_000,
  });

  const markReadMutation = useMutation({
    mutationFn: (id: string) => getApiClient().markNotificationRead(id),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: NOTIFICATIONS_QUERY_KEY });
    },
  });

  const markAllMutation = useMutation({
    mutationFn: () => getApiClient().markAllNotificationsRead(),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: NOTIFICATIONS_QUERY_KEY });
    },
  });

  const respondInviteMutation = useMutation({
    mutationFn: (input: { inviteId: string; action: "accept" | "decline"; notificationId: string }) =>
      getApiClient()
        .respondCommunityDirectInvite(input.inviteId, input.action)
        .then(async (res) => {
          await getApiClient().markNotificationRead(input.notificationId);
          return { ...res, action: input.action };
        }),
    onSuccess: (res) => {
      void queryClient.invalidateQueries({ queryKey: NOTIFICATIONS_QUERY_KEY });
      void queryClient.invalidateQueries({ queryKey: ["my-communities"] });
      void queryClient.invalidateQueries({ queryKey: ["community"] });
      if (res.action === "accept" && res.communitySlug) {
        setOpen(false);
        void navigate({ to: "/c/$slug", params: { slug: res.communitySlug } });
      }
    },
    onError: (err) => {
      toast(err instanceof Error ? err.message : t("common.tryAgain"), "error");
    },
  });

  if (!user) return null;

  const notifications = data?.notifications ?? [];
  const unreadCount = data?.unreadCount ?? 0;

  const handleOpenItem = (item: NotificationDto) => {
    if (!item.readAt) {
      markReadMutation.mutate(item.id);
    }
    setOpen(false);
    // Navigate smoothly inside the app
    const [rawPath, rawSearch] = item.linkPath.split("?");
    if (rawPath?.startsWith("/c/")) {
      const slug = rawPath.slice(3).split("/")[0]!;
      const params = new URLSearchParams(rawSearch ?? "");
      void navigate({
        to: "/c/$slug",
        params: { slug },
        search: {
          tab: (params.get("tab") as "feed" | "events" | "members" | "about" | undefined) ?? undefined,
          post: params.get("post") ?? undefined,
        },
      });
    } else if (rawPath?.startsWith("/e/")) {
      const slug = rawPath.slice(3).split("/")[0]!;
      void navigate({ to: "/e/$slug", params: { slug } });
    } else if (rawPath === "/admin/denuncias") {
      void navigate({ to: "/admin/denuncias" });
    } else {
      void navigate({ to: "/comunidades" });
    }
  };

  return (
    <PopoverPrimitive.Root open={open} onOpenChange={setOpen}>
      <PopoverPrimitive.Trigger asChild>
        <button
          type="button"
          aria-label={t("notifications.unreadLabel", { count: unreadCount })}
          className="relative inline-flex h-9 w-9 cursor-pointer items-center justify-center rounded-full border border-white/18 bg-white/8 text-[var(--stage-foreground)] transition-colors hover:bg-white/16 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ring)]"
        >
          <Bell className="h-4 w-4" />
          {unreadCount > 0 && (
            <span className="absolute -right-1 -top-1 flex h-[18px] min-w-[18px] items-center justify-center rounded-full bg-[var(--primary)] px-1 text-[10px] font-extrabold text-white ring-2 ring-[var(--stage)] tabular-nums">
              {unreadCount > 99 ? "99+" : unreadCount}
            </span>
          )}
        </button>
      </PopoverPrimitive.Trigger>

      <PopoverPrimitive.Portal>
        <PopoverPrimitive.Content
          align="end"
          sideOffset={8}
          className="z-50 w-[min(390px,calc(100vw-24px))] overflow-hidden rounded-2xl border border-[var(--border)] bg-[var(--popover)] text-[var(--popover-foreground)] shadow-[var(--shadow-ticket)]"
        >
          <div className="flex items-center justify-between border-b border-[var(--border)] px-4 py-3">
            <h2 className="text-sm font-extrabold tracking-tight">{t("notifications.title")}</h2>
            {unreadCount > 0 && (
              <button
                type="button"
                onClick={() => markAllMutation.mutate()}
                disabled={markAllMutation.isPending}
                className="inline-flex cursor-pointer items-center gap-1 text-xs font-bold text-[var(--primary)] hover:underline disabled:opacity-50"
              >
                <CheckCheck className="h-3.5 w-3.5" />
                {t("notifications.markAllRead")}
              </button>
            )}
          </div>

          <div className="max-h-[420px] overflow-y-auto divide-y divide-[var(--border)]">
            {notifications.length === 0 ? (
              <div className="flex flex-col items-center justify-center px-6 py-10 text-center">
                <span className="mb-2 flex h-10 w-10 items-center justify-center rounded-full bg-[var(--secondary)] text-[var(--muted-foreground)]">
                  <Sparkles className="h-4 w-4" />
                </span>
                <p className="text-sm font-bold text-[var(--foreground)]">{t("notifications.empty")}</p>
                <p className="mt-1 text-xs text-[var(--muted-foreground)]">
                  {t("notifications.emptySub")}
                </p>
              </div>
            ) : (
              notifications.map((item) => {
                const isUnread = !item.readAt;
                const inviteId =
                  item.type === "community_invite" &&
                  item.metadata &&
                  typeof item.metadata.inviteId === "string"
                    ? item.metadata.inviteId
                    : null;

                return (
                  <div
                    key={item.id}
                    className={cn(
                      "px-4 py-3 transition-colors hover:bg-[var(--secondary)]/60",
                      isUnread && "bg-[var(--fiesta-tint)]/35 dark:bg-[var(--fiesta-tint)]/20",
                    )}
                  >
                    <button
                      type="button"
                      onClick={() => handleOpenItem(item)}
                      className="flex w-full cursor-pointer items-start gap-3 text-left"
                    >
                      <div className="relative mt-0.5 shrink-0">
                        {item.community ? (
                          <CommunityPennant
                            name={item.community.name}
                            accent={item.community.accent}
                            avatarUrl={item.community.avatarUrl}
                            size="sm"
                          />
                        ) : (
                          <UserAvatar
                            name={item.actor?.displayName ?? "Festita"}
                            avatarUrl={item.actor?.avatarUrl}
                            size="sm"
                          />
                        )}
                      </div>
                      <div className="min-w-0 flex-1">
                        <div className="flex items-start justify-between gap-2">
                          <p className="text-[13px] font-bold leading-snug text-[var(--foreground)]">
                            {item.title}
                          </p>
                          {isUnread && (
                            <span
                              className="mt-1.5 h-2 w-2 shrink-0 rounded-full bg-[var(--primary)]"
                              aria-hidden="true"
                            />
                          )}
                        </div>
                        {item.body && (
                          <p className="mt-0.5 line-clamp-2 text-xs text-[var(--muted-foreground)]">
                            {item.body}
                          </p>
                        )}
                        <p className="mt-1 text-[11px] font-medium text-[var(--muted-foreground)]">
                          {formatChatTime(item.createdAt, locale)}
                        </p>
                      </div>
                    </button>

                    {inviteId && isUnread && (
                      <div className="mt-2.5 flex items-center gap-2 pl-8">
                        <Button
                          size="sm"
                          className="h-7 rounded-full px-3 text-xs"
                          disabled={respondInviteMutation.isPending}
                          onClick={() =>
                            respondInviteMutation.mutate({
                              inviteId,
                              action: "accept",
                              notificationId: item.id,
                            })
                          }
                        >
                          <Check className="h-3 w-3" />
                          {t("communities.actions.acceptInvite")}
                        </Button>
                        <Button
                          size="sm"
                          variant="outline"
                          className="h-7 rounded-full px-3 text-xs"
                          disabled={respondInviteMutation.isPending}
                          onClick={() =>
                            respondInviteMutation.mutate({
                              inviteId,
                              action: "decline",
                              notificationId: item.id,
                            })
                          }
                        >
                          {t("communities.actions.declineInvite")}
                        </Button>
                      </div>
                    )}
                  </div>
                );
              })
            )}
          </div>
        </PopoverPrimitive.Content>
      </PopoverPrimitive.Portal>
    </PopoverPrimitive.Root>
  );
}
