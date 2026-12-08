import * as React from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Ban,
  Check,
  Copy,
  Flag,
  Link2,
  MoreHorizontal,
  Shield,
  Trash2,
  UserMinus,
  UserPlus,
  X,
} from "lucide-react";
import type { CommunityDetailDto, CommunityRole } from "@festita/shared";
import { useTranslation } from "@festita/i18n";
import { getApiClient } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { UserAvatar } from "@/components/UserAvatar";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Card } from "@/components/ui/card";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";

export interface CommunityMembersPanelProps {
  community: CommunityDetailDto;
  onChanged: () => void;
}

export function CommunityMembersPanel({ community, onChanged }: CommunityMembersPanelProps) {
  const { t } = useTranslation();
  const { user, toast } = useAuth();
  const queryClient = useQueryClient();
  const [inviteHandle, setInviteHandle] = React.useState("");
  const [linkMaxUses, setLinkMaxUses] = React.useState("");
  const [linkExpiresDays, setLinkExpiresDays] = React.useState("");

  const membersQuery = useQuery({
    queryKey: ["community-members", community.slug],
    queryFn: () => getApiClient().listCommunityMembers(community.slug),
  });

  const inviteLinksQuery = useQuery({
    queryKey: ["community-invite-links", community.slug],
    queryFn: () => getApiClient().listCommunityInviteLinks(community.slug),
    enabled: community.canModerate,
  });

  const reportsQuery = useQuery({
    queryKey: ["community-reports", community.slug],
    queryFn: () => getApiClient().listCommunityReports(community.slug),
    enabled: community.canModerate,
  });

  const friendsQuery = useQuery({
    queryKey: ["friends-for-community-invite"],
    queryFn: () => getApiClient().listFriends(),
    enabled: community.canModerate,
  });

  const refreshAll = () => {
    void queryClient.invalidateQueries({ queryKey: ["community-members", community.slug] });
    void queryClient.invalidateQueries({ queryKey: ["community-invite-links", community.slug] });
    void queryClient.invalidateQueries({ queryKey: ["community-reports", community.slug] });
    onChanged();
  };

  const respondReqMutation = useMutation({
    mutationFn: ({ id, action }: { id: string; action: "approve" | "decline" }) =>
      getApiClient().respondCommunityJoinRequest(community.slug, id, action),
    onSuccess: refreshAll,
    onError: (err) => toast(err instanceof Error ? err.message : t("common.tryAgain"), "error"),
  });

  const updateRoleMutation = useMutation({
    mutationFn: ({ userId, role }: { userId: string; role: Exclude<CommunityRole, "owner"> }) =>
      getApiClient().updateCommunityMemberRole(community.slug, userId, role),
    onSuccess: refreshAll,
    onError: (err) => toast(err instanceof Error ? err.message : t("common.tryAgain"), "error"),
  });

  const removeMutation = useMutation({
    mutationFn: (userId: string) => getApiClient().removeCommunityMember(community.slug, userId),
    onSuccess: refreshAll,
    onError: (err) => toast(err instanceof Error ? err.message : t("common.tryAgain"), "error"),
  });

  const banMutation = useMutation({
    mutationFn: (userId: string) => getApiClient().banCommunityMember(community.slug, userId),
    onSuccess: refreshAll,
    onError: (err) => toast(err instanceof Error ? err.message : t("common.tryAgain"), "error"),
  });

  const unbanMutation = useMutation({
    mutationFn: (userId: string) => getApiClient().unbanCommunityMember(community.slug, userId),
    onSuccess: refreshAll,
    onError: (err) => toast(err instanceof Error ? err.message : t("common.tryAgain"), "error"),
  });

  const createLinkMutation = useMutation({
    mutationFn: () => {
      const maxUses = linkMaxUses.trim() ? Number(linkMaxUses.trim()) : null;
      const days = linkExpiresDays.trim() ? Number(linkExpiresDays.trim()) : null;
      const expiresAt =
        days && Number.isFinite(days) && days > 0
          ? new Date(Date.now() + days * 24 * 3600_000).toISOString()
          : null;
      return getApiClient().createCommunityInviteLink(community.slug, {
        maxUses: maxUses && Number.isFinite(maxUses) ? maxUses : null,
        expiresAt,
      });
    },
    onSuccess: () => {
      setLinkMaxUses("");
      setLinkExpiresDays("");
      refreshAll();
    },
    onError: (err) => toast(err instanceof Error ? err.message : t("common.tryAgain"), "error"),
  });

  const revokeLinkMutation = useMutation({
    mutationFn: (linkId: string) => getApiClient().revokeCommunityInviteLink(community.slug, linkId),
    onSuccess: refreshAll,
  });

  const sendDirectInviteMutation = useMutation({
    mutationFn: (input: { handles?: string[]; userIds?: string[] }) =>
      getApiClient().sendCommunityDirectInvites(community.slug, {
        handles: input.handles ?? [],
        userIds: input.userIds ?? [],
      }),
    onSuccess: () => {
      setInviteHandle("");
      toast(t("communities.invites.sent"), "success");
    },
    onError: (err) => toast(err instanceof Error ? err.message : t("common.tryAgain"), "error"),
  });

  const resolveReportMutation = useMutation({
    mutationFn: ({ id, status }: { id: string; status: "resolved" | "dismissed" }) =>
      getApiClient().resolveCommunityReport(community.slug, id, status),
    onSuccess: refreshAll,
  });

  if (membersQuery.isLoading) {
    return <p className="py-6 text-sm text-[var(--muted-foreground)]">{t("common.loading")}</p>;
  }

  const members = membersQuery.data?.members ?? [];
  const pendingRequests = membersQuery.data?.pendingRequests ?? [];
  const bans = membersQuery.data?.bans ?? [];
  const inviteLinks = (inviteLinksQuery.data?.links ?? []).filter((l) => !l.revokedAt);
  const openReports = (reportsQuery.data?.reports ?? []).filter((r) => r.status === "open");
  const acceptedFriends = (friendsQuery.data?.friends ?? [])
    .filter((f) => f.status === "accepted")
    .map((f) => f.friend);
  const memberIds = new Set(members.map((m) => m.user.id));
  const invitableFriends = acceptedFriends.filter((f) => !memberIds.has(f.id));

  const copyInviteUrl = (token: string) => {
    const url = `${window.location.origin}/c/invite/${token}`;
    void navigator.clipboard?.writeText(url);
    toast(t("communities.actions.linkCopied"), "success");
  };

  return (
    <div className="space-y-6">
      {/* Staff: Pending Join Requests */}
      {community.canModerate && pendingRequests.length > 0 && (
        <Card className="p-4 space-y-3">
          <h3 className="text-sm font-extrabold text-[var(--foreground)]">
            {t("communities.members.pendingRequests")} ({pendingRequests.length})
          </h3>
          <div className="divide-y divide-[var(--border)]">
            {pendingRequests.map((req) => (
              <div key={req.id} className="flex items-center justify-between gap-3 py-2.5 first:pt-0 last:pb-0">
                <div className="flex min-w-0 items-center gap-2.5">
                  <UserAvatar name={req.user.displayName} avatarUrl={req.user.avatarUrl} size="sm" />
                  <div className="min-w-0">
                    <p className="truncate text-sm font-bold text-[var(--foreground)]">
                      {req.user.displayName}
                    </p>
                    <p className="truncate text-xs text-[var(--muted-foreground)]">@{req.user.handle}</p>
                  </div>
                </div>
                <div className="flex shrink-0 items-center gap-1.5">
                  <Button
                    size="sm"
                    className="h-8 rounded-full px-3 text-xs"
                    disabled={respondReqMutation.isPending}
                    onClick={() => respondReqMutation.mutate({ id: req.id, action: "approve" })}
                  >
                    <Check className="h-3.5 w-3.5" />
                    {t("communities.members.approve")}
                  </Button>
                  <Button
                    size="sm"
                    variant="outline"
                    className="h-8 rounded-full px-3 text-xs"
                    disabled={respondReqMutation.isPending}
                    onClick={() => respondReqMutation.mutate({ id: req.id, action: "decline" })}
                  >
                    <X className="h-3.5 w-3.5" />
                    {t("communities.members.decline")}
                  </Button>
                </div>
              </div>
            ))}
          </div>
        </Card>
      )}

      {/* Staff: Open Reports */}
      {community.canModerate && openReports.length > 0 && (
        <Card className="p-4 space-y-3">
          <h3 className="flex items-center gap-1.5 text-sm font-extrabold text-[var(--foreground)]">
            <Flag className="h-4 w-4 text-[var(--destructive)]" />
            {t("communities.reports.title")} ({openReports.length})
          </h3>
          <div className="divide-y divide-[var(--border)]">
            {openReports.map((rep) => (
              <div key={rep.id} className="space-y-2 py-2.5 first:pt-0 last:pb-0">
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <p className="text-sm font-bold text-[var(--foreground)]">
                      {rep.postTitle ?? "Post"}
                    </p>
                    <p className="text-xs text-[var(--muted-foreground)]">
                      {t("communities.reports.reportedBy", { name: rep.reporter.displayName })}:{" "}
                      <span className="text-[var(--foreground)]">{rep.reason}</span>
                    </p>
                  </div>
                  <div className="flex shrink-0 gap-1.5">
                    <Button
                      size="sm"
                      className="h-7 rounded-full px-2.5 text-xs"
                      onClick={() => resolveReportMutation.mutate({ id: rep.id, status: "resolved" })}
                    >
                      {t("communities.reports.resolve")}
                    </Button>
                    <Button
                      size="sm"
                      variant="ghost"
                      className="h-7 rounded-full px-2.5 text-xs"
                      onClick={() => resolveReportMutation.mutate({ id: rep.id, status: "dismissed" })}
                    >
                      {t("communities.reports.dismiss")}
                    </Button>
                  </div>
                </div>
              </div>
            ))}
          </div>
        </Card>
      )}

      {/* Staff: Invites (Links & Direct) */}
      {community.canModerate && (
        <Card className="p-4 space-y-4">
          <h3 className="flex items-center gap-1.5 text-sm font-extrabold text-[var(--foreground)]">
            <Link2 className="h-4 w-4" />
            {t("communities.invites.title")}
          </h3>

          {/* Direct invite by @handle + friends */}
          <div className="space-y-2">
            <p className="text-xs font-bold text-[var(--muted-foreground)]">
              {t("communities.invites.directInvite")}
            </p>
            <form
              onSubmit={(e) => {
                e.preventDefault();
                const clean = inviteHandle.trim().replace(/^@+/, "");
                if (clean) sendDirectInviteMutation.mutate({ handles: [clean] });
              }}
              className="flex gap-2"
            >
              <Input
                value={inviteHandle}
                onChange={(e) => setInviteHandle(e.target.value)}
                placeholder={t("communities.invites.handlePlaceholder")}
                className="h-9 text-sm"
              />
              <Button
                type="submit"
                size="sm"
                className="h-9 shrink-0 rounded-full px-4"
                disabled={!inviteHandle.trim() || sendDirectInviteMutation.isPending}
              >
                <UserPlus className="h-3.5 w-3.5" />
                {t("communities.invites.sendInvite")}
              </Button>
            </form>
            {invitableFriends.length > 0 && (
              <div className="flex flex-wrap gap-1.5 pt-1">
                {invitableFriends.slice(0, 8).map((friend) => (
                  <button
                    key={friend.id}
                    type="button"
                    onClick={() => sendDirectInviteMutation.mutate({ userIds: [friend.id] })}
                    className="inline-flex cursor-pointer items-center gap-1.5 rounded-full border border-[var(--border)] bg-[var(--background)] py-1 pl-1 pr-2.5 text-xs font-semibold text-[var(--foreground)] hover:bg-[var(--secondary)]"
                  >
                    <UserAvatar name={friend.displayName} avatarUrl={friend.avatarUrl} size="xs" />
                    <span>{friend.displayName}</span>
                    <UserPlus className="h-3 w-3 text-[var(--muted-foreground)]" />
                  </button>
                ))}
              </div>
            )}
          </div>

          {/* Reusable invite links */}
          <div className="space-y-2.5 border-t border-[var(--border)] pt-3.5">
            <div className="flex flex-wrap items-center gap-2">
              <Input
                type="number"
                min={1}
                value={linkMaxUses}
                onChange={(e) => setLinkMaxUses(e.target.value)}
                placeholder={t("communities.invites.maxUses")}
                className="h-8 w-44 text-xs"
              />
              <Input
                type="number"
                min={1}
                value={linkExpiresDays}
                onChange={(e) => setLinkExpiresDays(e.target.value)}
                placeholder={t("communities.invites.expiresInDays")}
                className="h-8 w-44 text-xs"
              />
              <Button
                type="button"
                size="sm"
                variant="outline"
                className="h-8 rounded-full text-xs"
                disabled={createLinkMutation.isPending}
                onClick={() => createLinkMutation.mutate()}
              >
                {t("communities.invites.createLink")}
              </Button>
            </div>
            {inviteLinks.length > 0 && (
              <div className="space-y-1.5">
                {inviteLinks.map((link) => (
                  <div
                    key={link.id}
                    className="flex items-center justify-between gap-2 rounded-xl bg-[var(--background)] px-3 py-2 text-xs"
                  >
                    <div className="min-w-0">
                      <code className="block truncate font-mono font-semibold text-[var(--foreground)]">
                        /c/invite/{link.token}
                      </code>
                      <span className="text-[11px] text-[var(--muted-foreground)]">
                        {link.maxUses
                          ? t("communities.invites.usesOfMax", { used: link.useCount, max: link.maxUses })
                          : t("communities.invites.uses", { used: link.useCount })}
                      </span>
                    </div>
                    <div className="flex shrink-0 items-center gap-1">
                      <Button
                        type="button"
                        size="sm"
                        variant="ghost"
                        className="h-7 rounded-full px-2.5 text-xs"
                        onClick={() => copyInviteUrl(link.token)}
                      >
                        <Copy className="h-3.5 w-3.5" />
                        {t("common.copy")}
                      </Button>
                      <Button
                        type="button"
                        size="sm"
                        variant="ghost"
                        className="h-7 rounded-full px-2 text-xs text-[var(--destructive)]"
                        onClick={() => revokeLinkMutation.mutate(link.id)}
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </Button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </Card>
      )}

      {/* Members Directory List */}
      <div className="divide-y divide-[var(--border)]">
        {members.map((m) => {
          const isSelf = user?.id === m.user.id;
          const canManageThisMember =
            !isSelf &&
            m.role !== "owner" &&
            (community.myRole === "owner" ||
              (community.myRole === "admin" && m.role !== "admin") ||
              (community.myRole === "moderator" && m.role === "member"));

          return (
            <div key={m.user.id} className="flex items-center justify-between gap-3 py-3">
              <div className="flex min-w-0 items-center gap-3">
                <UserAvatar name={m.user.displayName} avatarUrl={m.user.avatarUrl} size="md" />
                <div className="min-w-0">
                  <p className="truncate text-sm font-bold text-[var(--foreground)]">
                    {m.user.displayName}
                  </p>
                  <p className="truncate text-xs text-[var(--muted-foreground)]">@{m.user.handle}</p>
                </div>
              </div>
              <div className="flex shrink-0 items-center gap-2">
                {m.role !== "member" && (
                  <span
                    className="rounded-full px-2.5 py-0.5 text-[11px] font-bold"
                    style={{
                      backgroundColor: "var(--community-tint)",
                      color: "var(--community-ink)",
                    }}
                  >
                    {t(`communities.roles.${m.role}`)}
                  </span>
                )}
                {canManageThisMember && !community.archivedAt && (
                  <DropdownMenu>
                    <DropdownMenuTrigger asChild>
                      <button
                        type="button"
                        className="flex h-8 w-8 cursor-pointer items-center justify-center rounded-full text-[var(--muted-foreground)] hover:bg-[var(--secondary)]"
                      >
                        <MoreHorizontal className="h-4 w-4" />
                      </button>
                    </DropdownMenuTrigger>
                    <DropdownMenuContent align="end" className="w-48">
                      {community.myRole === "owner" && m.role !== "admin" && (
                        <DropdownMenuItem
                          onSelect={() => updateRoleMutation.mutate({ userId: m.user.id, role: "admin" })}
                        >
                          <Shield className="h-4 w-4" />
                          {t("communities.members.promoteAdmin")}
                        </DropdownMenuItem>
                      )}
                      {community.canAdmin && m.role !== "moderator" && (
                        <DropdownMenuItem
                          onSelect={() => updateRoleMutation.mutate({ userId: m.user.id, role: "moderator" })}
                        >
                          <Shield className="h-4 w-4" />
                          {t("communities.members.promoteMod")}
                        </DropdownMenuItem>
                      )}
                      {community.canAdmin && m.role !== "member" && (
                        <DropdownMenuItem
                          onSelect={() => updateRoleMutation.mutate({ userId: m.user.id, role: "member" })}
                        >
                          {t("communities.members.setMember")}
                        </DropdownMenuItem>
                      )}
                      <DropdownMenuItem onSelect={() => removeMutation.mutate(m.user.id)}>
                        <UserMinus className="h-4 w-4" />
                        {t("communities.members.removeMember")}
                      </DropdownMenuItem>
                      <DropdownMenuItem
                        onSelect={() => banMutation.mutate(m.user.id)}
                        className="text-[var(--destructive)]"
                      >
                        <Ban className="h-4 w-4" />
                        {t("communities.members.banMember")}
                      </DropdownMenuItem>
                    </DropdownMenuContent>
                  </DropdownMenu>
                )}
              </div>
            </div>
          );
        })}
      </div>

      {/* Staff: Banned Users */}
      {community.canModerate && bans.length > 0 && (
        <Card className="p-4 space-y-2.5">
          <h3 className="text-sm font-extrabold text-[var(--foreground)]">
            {t("communities.members.bannedList")} ({bans.length})
          </h3>
          {bans.map((b) => (
            <div key={b.user.id} className="flex items-center justify-between gap-3 py-1.5">
              <div className="flex items-center gap-2.5">
                <UserAvatar name={b.user.displayName} avatarUrl={b.user.avatarUrl} size="sm" />
                <div>
                  <p className="text-sm font-bold text-[var(--foreground)]">{b.user.displayName}</p>
                  {b.reason && <p className="text-xs text-[var(--muted-foreground)]">{b.reason}</p>}
                </div>
              </div>
              <Button
                size="sm"
                variant="outline"
                className="h-7 rounded-full text-xs"
                onClick={() => unbanMutation.mutate(b.user.id)}
              >
                {t("communities.members.unban")}
              </Button>
            </div>
          ))}
        </Card>
      )}
    </div>
  );
}
