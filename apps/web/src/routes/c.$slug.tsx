import * as React from "react";
import { Link, createFileRoute, redirect, useNavigate } from "@tanstack/react-router";
import { createIsomorphicFn } from "@tanstack/react-start";
import { setResponseStatus } from "@tanstack/react-start/server";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Archive,
  Bell,
  BellOff,
  CalendarPlus,
  Check,
  Clock,
  ExternalLink,
  Link2,
  Lock,
  LogOut,
  MapPin,
  Plus,
  Settings,
  Share2,
  Users,
} from "lucide-react";
import type { CommunityDetailDto } from "@festita/shared";
import { SafetyMenuButton } from "@/components/safety/SafetyMenuButton";
import {
  formatShortDate,
  formatTime24,
  useFestitaLocale,
  useTranslation,
} from "@festita/i18n";
import { getApiClient } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import {
  buildBreadcrumbJsonLd,
  buildCommunityOrganizationJsonLd,
  buildCommunityOgImageUrl,
  buildSeoHead,
  OG_IMAGE_SIZE,
  truncateMeta,
} from "@/lib/seo";
import { EventPosterArt } from "@/components/EventPosterArt";
import { EventCard } from "@/components/EventCard";
import { AvatarStack, UserAvatar } from "@/components/UserAvatar";
import { CommunityPennant } from "@/components/communities/CommunityPennant";
import { CommunityComposer } from "@/components/communities/CommunityComposer";
import { CommunityPostCard } from "@/components/communities/CommunityPostCard";
import { CommunityMembersPanel } from "@/components/communities/CommunityMembersPanel";
import {
  CommunityFormFields,
  type CommunityFormState,
} from "@/components/communities/CommunityFormFields";
import { CommunityPayoutsCard } from "@/components/communities/CommunityPayoutsCard";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { cn } from "@/lib/utils";

type CommunityTab = "feed" | "events" | "members" | "about";

export interface CommunityPageSearch {
  tab?: CommunityTab;
  post?: string;
}

const setNotFoundStatus = createIsomorphicFn()
  .server(() => {
    setResponseStatus(404);
  })
  .client(() => {});

export const Route = createFileRoute("/c/$slug")({
  validateSearch: (raw: Record<string, unknown>): CommunityPageSearch => {
    const tab = raw.tab;
    return {
      tab:
        tab === "feed" || tab === "events" || tab === "members" || tab === "about"
          ? tab
          : undefined,
      post: typeof raw.post === "string" && raw.post.trim() ? raw.post.trim() : undefined,
    };
  },
  loader: async ({ params }) => {
    try {
      const { community } = await getApiClient().getCommunity(params.slug);
      if (community.slug !== params.slug) {
        throw redirect({
          to: "/c/$slug",
          params: { slug: community.slug },
          statusCode: 301,
        });
      }
      return { community };
    } catch (err) {
      if (err && typeof err === "object" && "statusCode" in err) throw err;
      setNotFoundStatus();
      return { community: null as CommunityDetailDto | null };
    }
  },
  head: ({ loaderData, match }) => {
    const community = loaderData?.community;
    const search = match.search as CommunityPageSearch | undefined;
    if (!community) {
      return buildSeoHead({
        title: "Comunidade não encontrada — Festita",
        description: "Esta comunidade não foi encontrada no Festita.",
        noindex: true,
        nofollow: true,
      });
    }

    // Spec rule: Only public & approval community profile pages are indexed; invite-only and discussion views are noindex.
    const isDiscussionView = Boolean(search?.post) || search?.tab === "feed" || search?.tab === "members";
    const isIndexable =
      (community.visibility === "public" || community.visibility === "approval") &&
      !community.archivedAt &&
      !community.inviteOnlyGate &&
      !isDiscussionView;

    if (!isIndexable) {
      return buildSeoHead({
        title: `${community.name} — Festita`,
        description: community.tagline || "Comunidade no Festita.",
        noindex: true,
        nofollow: true,
      });
    }

    const description = truncateMeta(
      community.description ||
        community.tagline ||
        `${community.name} em ${community.homeCity} — eventos presenciais e encontros no Festita.`,
      160,
    );

    return buildSeoHead({
      title: `${community.name} — Comunidade em ${community.homeCity} | Festita`,
      description,
      path: `/c/${community.slug}`,
      // No cover: the API's generated card, versioned by updatedAt so edits reach share previews.
      image: community.coverUrl || buildCommunityOgImageUrl(community.slug, community.updatedAt),
      imageSize: community.coverUrl ? undefined : OG_IMAGE_SIZE,
      imageAlt: community.name,
      jsonLd: [
        buildCommunityOrganizationJsonLd(community),
        buildBreadcrumbJsonLd([
          { name: "Festita", path: "/" },
          { name: "Comunidades", path: "/comunidades" },
          { name: community.name, path: `/c/${community.slug}` },
        ]),
      ],
    });
  },
  component: CommunityDetailPage,
});

function formatWeekdayShort(iso: string, locale: string) {
  return new Intl.DateTimeFormat(locale, { weekday: "short" })
    .format(new Date(iso))
    .replace(".", "")
    .toUpperCase();
}

function formatDayNumber(iso: string) {
  return String(new Date(iso).getDate());
}

/**
 * Marigold date seal (weekday over day number).
 * Each line is trimmed to its cap height (`text-box`), so the gap between the two
 * lines is exactly the margin set here and the pair sits at the optical center of
 * the circle. Proportional digits keep "13" from spreading apart.
 */
function DateSeal({ iso, locale, size }: { iso: string; locale: string; size: "sm" | "md" }) {
  const md = size === "md";
  return (
    <div
      className={cn(
        "flex shrink-0 flex-col items-center justify-center rounded-full bg-[var(--accent)] text-[#0b1f1e]",
        md ? "h-14 w-14" : "h-12 w-12",
      )}
    >
      <span
        className={cn(
          "font-extrabold leading-none tracking-[0.02em] [text-box:trim-both_cap_alphabetic]",
          md ? "text-[10.5px]" : "text-[9.5px]",
        )}
      >
        {formatWeekdayShort(iso, locale)}
      </span>
      <span
        className={cn(
          "font-extrabold leading-none tracking-[-0.03em] [text-box:trim-both_cap_alphabetic]",
          md ? "mt-[5px] text-[23px]" : "mt-1 text-[19px]",
        )}
      >
        {formatDayNumber(iso)}
      </span>
    </div>
  );
}

function CommunityDetailPage() {
  const { slug } = Route.useParams();
  const search = Route.useSearch();
  const loaderData = Route.useLoaderData();
  const { t } = useTranslation();
  const { locale } = useFestitaLocale();
  const { user, toast } = useAuth();
  const navigate = useNavigate();
  const queryClient = useQueryClient();

  const activeTab: CommunityTab = search.tab ?? "feed";
  const [settingsOpen, setSettingsOpen] = React.useState(false);
  const [inviteInput, setInviteInput] = React.useState("");
  const [transferTargetId, setTransferTargetId] = React.useState("");

  const communityQuery = useQuery({
    queryKey: ["community", slug],
    queryFn: () => getApiClient().getCommunity(slug),
    initialData: loaderData.community ? { community: loaderData.community } : undefined,
  });

  const community = communityQuery.data?.community ?? null;

  const postsQuery = useQuery({
    queryKey: ["community-posts", slug],
    queryFn: () => getApiClient().listCommunityPosts(slug, { limit: 50 }),
    enabled: Boolean(community && community.canReadFeed && !community.inviteOnlyGate),
  });

  // Mark community seen when an active member views the feed
  const seenRef = React.useRef<string | null>(null);
  React.useEffect(() => {
    if (!community || !user || !community.myRole) return;
    if (seenRef.current === community.slug) return;
    seenRef.current = community.slug;
    void getApiClient()
      .markCommunitySeen(community.slug)
      .then(() => {
        void queryClient.invalidateQueries({ queryKey: ["my-communities"] });
      })
      .catch(() => {});
  }, [community?.slug, community?.myRole, user, queryClient]);

  // Live SSE updates (same refetch-on-ping pattern as event chat)
  React.useEffect(() => {
    if (!community || community.inviteOnlyGate || !community.canReadFeed) return;
    if (typeof EventSource === "undefined") return;
    const es = new EventSource(getApiClient().getCommunityStreamUrl(community.slug), {
      withCredentials: true,
    });
    const onUpdate = () => {
      void queryClient.invalidateQueries({ queryKey: ["community-posts", slug] });
      void queryClient.invalidateQueries({ queryKey: ["community", slug] });
    };
    es.addEventListener("update", onUpdate);
    return () => {
      es.removeEventListener("update", onUpdate);
      es.close();
    };
  }, [community?.slug, community?.inviteOnlyGate, community?.canReadFeed, slug, queryClient]);

  const refreshAll = React.useCallback(() => {
    void queryClient.invalidateQueries({ queryKey: ["community", slug] });
    void queryClient.invalidateQueries({ queryKey: ["community-posts", slug] });
    void queryClient.invalidateQueries({ queryKey: ["my-communities"] });
  }, [queryClient, slug]);

  const joinMutation = useMutation({
    mutationFn: () => getApiClient().joinCommunity(slug),
    onSuccess: () => refreshAll(),
    onError: (err) => toast(err instanceof Error ? err.message : t("common.tryAgain"), "error"),
  });

  const leaveMutation = useMutation({
    mutationFn: () => getApiClient().leaveCommunity(slug),
    onSuccess: () => refreshAll(),
    onError: (err) => toast(err instanceof Error ? err.message : t("common.tryAgain"), "error"),
  });

  const muteMutation = useMutation({
    mutationFn: (muted: boolean) => getApiClient().updateCommunityPrefs(slug, muted),
    onSuccess: () => refreshAll(),
    onError: (err) => toast(err instanceof Error ? err.message : t("common.tryAgain"), "error"),
  });

  const acceptInviteMutation = useMutation({
    mutationFn: (inviteId: string) => getApiClient().respondCommunityDirectInvite(inviteId, "accept"),
    onSuccess: () => refreshAll(),
    onError: (err) => toast(err instanceof Error ? err.message : t("common.tryAgain"), "error"),
  });

  const redeemLinkMutation = useMutation({
    mutationFn: (raw: string) => {
      const trimmed = raw.trim();
      const match = /\/c\/invite\/([^/?#]+)/.exec(trimmed);
      const token = match ? match[1]! : trimmed;
      return getApiClient().redeemCommunityInviteLink(token);
    },
    onSuccess: ({ community: joined }) => {
      setInviteInput("");
      void queryClient.invalidateQueries({ queryKey: ["my-communities"] });
      void queryClient.invalidateQueries({ queryKey: ["community", joined.slug] });
      if (joined.slug !== slug) {
        void navigate({ to: "/c/$slug", params: { slug: joined.slug } });
      }
    },
    onError: (err) => toast(err instanceof Error ? err.message : t("common.tryAgain"), "error"),
  });

  // Settings edit form state (initialized when opening settings)
  const [editForm, setEditForm] = React.useState<CommunityFormState | null>(null);
  const openSettings = () => {
    if (!community) return;
    setEditForm({
      name: community.name,
      slug: community.slug,
      tagline: community.tagline,
      description: community.description,
      rules: community.rules,
      links: community.links,
      category: community.category,
      homeCity: community.homeCity,
      visibility: community.visibility,
      postingMode: community.postingMode,
      accent: community.accent,
      coverUrl: community.coverUrl,
      coverPreset: community.coverPreset,
      avatarUrl: community.avatarUrl,
    });
    setSettingsOpen(true);
  };

  const updateCommunityMutation = useMutation({
    mutationFn: (data: CommunityFormState) =>
      getApiClient().updateCommunity(slug, {
        ...data,
        links: data.links.filter((l) => l.label.trim() && l.url.trim()),
      }),
    onSuccess: ({ community: updated }) => {
      toast(t("communities.settings.saved"), "success");
      setSettingsOpen(false);
      void queryClient.invalidateQueries({ queryKey: ["my-communities"] });
      void queryClient.invalidateQueries({ queryKey: ["communities-directory"] });
      if (updated.slug !== slug) {
        void navigate({ to: "/c/$slug", params: { slug: updated.slug }, replace: true });
      } else {
        refreshAll();
      }
    },
    onError: (err) => toast(err instanceof Error ? err.message : t("common.tryAgain"), "error"),
  });

  const transferMutation = useMutation({
    mutationFn: (targetUserId: string) => getApiClient().transferCommunityOwnership(slug, targetUserId),
    onSuccess: () => {
      setTransferTargetId("");
      refreshAll();
      toast(t("communities.settings.saved"), "success");
    },
    onError: (err) => toast(err instanceof Error ? err.message : t("common.tryAgain"), "error"),
  });

  const archiveMutation = useMutation({
    mutationFn: () => getApiClient().archiveCommunity(slug),
    onSuccess: () => {
      refreshAll();
      toast(t("communities.gate.archivedTitle"), "success");
    },
    onError: (err) => toast(err instanceof Error ? err.message : t("common.tryAgain"), "error"),
  });

  const membersForTransfer = useQuery({
    queryKey: ["community-members", slug],
    queryFn: () => getApiClient().listCommunityMembers(slug),
    enabled: Boolean(community && community.myRole === "owner" && activeTab === "about"),
  });

  const setTab = (tab: CommunityTab) => {
    void navigate({
      to: "/c/$slug",
      params: { slug },
      search: { tab: tab === "feed" ? undefined : tab },
      replace: true,
    });
  };

  if (communityQuery.isLoading) {
    return (
      <div className="mx-auto max-w-5xl px-6 py-16 text-center text-sm text-[var(--muted-foreground)]">
        {t("common.loading")}
      </div>
    );
  }

  if (!community) {
    return (
      <div className="mx-auto max-w-md px-6 py-20 text-center">
        <h1 className="font-display text-2xl font-extrabold text-[var(--foreground)]">404</h1>
        <p className="mt-2 text-sm text-[var(--muted-foreground)]">
          {t("communities.emptyDirectory")}
        </p>
        <Button asChild className="mt-6 rounded-full">
          <Link to="/comunidades">{t("communities.actions.backToDirectory")}</Link>
        </Button>
      </div>
    );
  }

  // --- Invite-only Closed Gate (matches mockup Phone C) ---
  if (community.inviteOnlyGate) {
    return (
      <div
        className={cn(
          `community-accent-${community.accent}`,
          "festita-stage flex min-h-[calc(100vh-4rem)] flex-col items-center justify-center px-6 py-12 text-center",
        )}
      >
        <div className="flex max-w-sm flex-col items-center">
          <CommunityPennant
            name={community.name}
            accent={community.accent}
            avatarUrl={community.avatarUrl}
            size="xl"
          />
          <h1 className="mt-7 font-display text-3xl font-extrabold leading-tight tracking-[-0.03em] text-[var(--stage-foreground)]">
            {community.name}
          </h1>
          <p className="mt-2.5 text-sm text-[var(--stage-muted)]">
            {community.isBanned
              ? t("communities.gate.bannedDesc")
              : t("communities.gate.inviteOnlyDesc")}
          </p>
          {!community.isBanned && (
            <p className="mt-1 text-sm text-[var(--stage-muted)]">
              {t("communities.gate.inviteOnlyHint")}
            </p>
          )}

          {community.friendsInCommunity.length > 0 && (
            <div className="mt-5 flex items-center gap-2.5 text-xs font-semibold text-[var(--stage-muted)]">
              <AvatarStack users={community.friendsInCommunity} size="xs" max={3} />
              <span>
                {community.friendsInCommunity.length === 1
                  ? t("communities.gate.friendsIn_one", {
                      name: community.friendsInCommunity[0]!.displayName,
                    })
                  : t("communities.gate.friendsIn_other", {
                      name: community.friendsInCommunity[0]!.displayName,
                      count: community.friendsInCommunity.length - 1,
                    })}
              </span>
            </div>
          )}

          <div className="mt-8 w-full space-y-3">
            {community.hasPendingInvite && community.pendingInviteId ? (
              <Button
                className="h-12 w-full rounded-full font-extrabold"
                style={{
                  backgroundColor: "var(--community-accent)",
                  color: "var(--community-on-accent)",
                }}
                disabled={acceptInviteMutation.isPending}
                onClick={() => acceptInviteMutation.mutate(community.pendingInviteId!)}
              >
                <Check className="h-4 w-4" />
                {t("communities.actions.acceptInvite")}
              </Button>
            ) : !community.isBanned ? (
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  if (!user) {
                    void navigate({ to: "/auth", search: { redirect: `/c/${slug}` } });
                    return;
                  }
                  if (inviteInput.trim()) redeemLinkMutation.mutate(inviteInput);
                }}
                className="space-y-2.5"
              >
                <Input
                  value={inviteInput}
                  onChange={(e) => setInviteInput(e.target.value)}
                  placeholder={t("communities.gate.pastePrompt")}
                  className="h-11 border-white/20 bg-white/10 text-white placeholder:text-white/50"
                />
                <Button
                  type="submit"
                  className="h-12 w-full rounded-full font-extrabold"
                  style={{
                    backgroundColor: "var(--community-accent)",
                    color: "var(--community-on-accent)",
                  }}
                  disabled={redeemLinkMutation.isPending || (Boolean(user) && !inviteInput.trim())}
                >
                  <Link2 className="h-4 w-4" />
                  {user ? t("communities.gate.redeem") : t("common.signIn")}
                </Button>
              </form>
            ) : null}

            <Button
              asChild
              variant="ghost"
              className="h-11 w-full rounded-full border border-white/25 text-white hover:bg-white/10"
            >
              <Link to="/comunidades">{t("communities.actions.backToDirectory")}</Link>
            </Button>
          </div>
        </div>
      </div>
    );
  }

  const posts = postsQuery.data?.posts ?? [];
  const nextEvent = community.upcomingEvents[0] ?? null;
  const laterEvents = community.upcomingEvents.slice(1, 4);
  const isMember = Boolean(community.myRole);
  const isArchived = Boolean(community.archivedAt);

  const handleShare = () => {
    const url = `${window.location.origin}/c/${community.slug}`;
    if (navigator.share) {
      void navigator.share({ title: community.name, url }).catch(() => {});
    } else {
      void navigator.clipboard?.writeText(url);
      toast(t("communities.actions.linkCopied"), "success");
    }
  };

  return (
    <div
      className={cn(
        `community-accent-${community.accent}`,
        "min-h-screen bg-[var(--background)] pb-24 md:pb-16",
      )}
    >
      {/* Archived banner */}
      {isArchived && (
        <div className="bg-[var(--marigold-tint)] px-4 py-2.5 text-center text-xs font-bold text-[var(--marigold-ink)]">
          {t("communities.gate.archivedTitle")} — {t("communities.gate.archivedDesc")}
        </div>
      )}

      {/* Community Cover Header (matches mockup #1) */}
      <header className="relative overflow-hidden bg-[var(--stage)] text-[var(--stage-foreground)]">
        <div className="absolute inset-0">
          <EventPosterArt
            coverUrl={community.coverUrl}
            coverPreset={community.coverPreset}
            title={community.name}
            priority
          />
          <div className="pointer-events-none absolute inset-0 bg-gradient-to-b from-[#0b1f1e]/20 via-[#0b1f1e]/60 to-[#0b1f1e]" />
        </div>

        <div className="relative mx-auto max-w-[1200px] px-4 pb-7 pt-0 sm:px-6 md:px-14 md:pb-8">
          <div className="grid grid-cols-1 items-end gap-5 md:min-h-[268px] md:grid-cols-[auto_1fr_auto] md:gap-x-8">
            <div className="self-start">
              <CommunityPennant
                name={community.name}
                accent={community.accent}
                avatarUrl={community.avatarUrl}
                size="lg"
                className="md:h-[188px] md:w-[142px] md:text-[52px]"
              />
            </div>

            <div className="min-w-0">
              <h1 className="font-display text-[34px] font-extrabold leading-[1.02] tracking-[-0.03em] text-[var(--stage-foreground)] [overflow-wrap:anywhere] sm:text-5xl md:text-[60px]">
                {community.name}
              </h1>
              <div className="mt-2.5 flex flex-wrap items-center gap-x-4 gap-y-1 text-sm font-medium text-[var(--stage-muted)] md:mt-3 md:gap-x-5">
                {community.tagline && <span>{community.tagline}</span>}
                <span className="inline-flex items-center gap-1.5">
                  <Users className="h-4 w-4" />
                  <strong className="font-bold text-[var(--stage-foreground)] tabular-nums">
                    {community.memberCount}
                  </strong>{" "}
                  {t("communities.tabs.members").toLowerCase()}
                </span>
                {community.homeCity && (
                  <span className="inline-flex items-center gap-1">
                    <MapPin className="h-3.5 w-3.5" />
                    {community.homeCity}
                  </span>
                )}
                {community.visibility !== "public" && (
                  <span className="inline-flex items-center gap-1">
                    <Lock className="h-3.5 w-3.5" />
                    {t(`communities.visibility.${community.visibility}`)}
                  </span>
                )}
              </div>
            </div>

            {/* Primary CTA + Secondary Actions */}
            <div className="flex items-center gap-2 md:flex-wrap md:gap-2.5">
              {community.visibility !== "invite_only" && (
                <button
                  type="button"
                  onClick={handleShare}
                  aria-label={t("communities.actions.share")}
                  className="inline-flex h-11 w-11 shrink-0 cursor-pointer items-center justify-center gap-2 rounded-full border border-white/28 text-sm font-bold text-[var(--stage-foreground)] transition-colors hover:bg-white/10 sm:w-auto sm:px-4"
                >
                  <Share2 className="h-4 w-4" />
                  <span className="hidden sm:inline">{t("communities.actions.share")}</span>
                </button>
              )}

              {isMember && !isArchived && (
                <button
                  type="button"
                  onClick={() => muteMutation.mutate(!community.muted)}
                  title={community.muted ? t("communities.actions.unmute") : t("communities.actions.mute")}
                  className="inline-flex h-11 w-11 shrink-0 cursor-pointer items-center justify-center rounded-full border border-white/28 text-[var(--stage-foreground)] transition-colors hover:bg-white/10"
                >
                  {community.muted ? <BellOff className="h-4 w-4" /> : <Bell className="h-4 w-4" />}
                </button>
              )}

              {!community.canAdmin && (
                <SafetyMenuButton tone="stage" target={{ type: "community", id: community.id }} />
              )}

              {community.canAdmin && !isArchived && (
                <button
                  type="button"
                  onClick={openSettings}
                  aria-label={t("communities.actions.manage")}
                  className="inline-flex h-11 w-11 shrink-0 cursor-pointer items-center justify-center gap-2 rounded-full border border-white/28 text-sm font-bold text-[var(--stage-foreground)] transition-colors hover:bg-white/10 sm:w-auto sm:px-4"
                >
                  <Settings className="h-4 w-4" />
                  <span className="hidden sm:inline">{t("communities.actions.manage")}</span>
                </button>
              )}

              {!isArchived && !community.isBanned && (
                isMember ? (
                  community.myRole !== "owner" ? (
                    <button
                      type="button"
                      disabled={leaveMutation.isPending}
                      onClick={() => {
                        if (window.confirm(t("communities.actions.leaveConfirm"))) {
                          leaveMutation.mutate();
                        }
                      }}
                      className="inline-flex order-first min-w-0 flex-1 justify-center md:order-none md:flex-none h-11 cursor-pointer items-center gap-2 rounded-full border border-white/28 bg-white/10 px-5 text-sm font-bold text-[var(--stage-foreground)] transition-colors hover:bg-white/16"
                    >
                      <Check className="h-4 w-4" />
                      {t("communities.actions.joined")}
                    </button>
                  ) : (
                    <span
                      className="inline-flex order-first min-w-0 flex-1 justify-center md:order-none md:flex-none h-11 items-center gap-2 rounded-full px-5 text-sm font-extrabold"
                      style={{
                        backgroundColor: "var(--community-accent)",
                        color: "var(--community-on-accent)",
                      }}
                    >
                      <Check className="h-4 w-4" />
                      {t("communities.roles.owner")}
                    </span>
                  )
                ) : community.hasPendingInvite && community.pendingInviteId ? (
                  <button
                    type="button"
                    disabled={acceptInviteMutation.isPending}
                    onClick={() => acceptInviteMutation.mutate(community.pendingInviteId!)}
                    className="inline-flex h-11 order-first min-w-0 flex-1 justify-center md:order-none md:flex-none cursor-pointer items-center gap-2 rounded-full px-6 text-sm font-extrabold transition-opacity hover:opacity-92"
                    style={{
                      backgroundColor: "var(--community-accent)",
                      color: "var(--community-on-accent)",
                    }}
                  >
                    <Check className="h-4 w-4" />
                    {t("communities.actions.acceptInvite")}
                  </button>
                ) : community.myJoinRequestStatus === "pending" ? (
                  <span className="inline-flex order-first min-w-0 flex-1 justify-center md:order-none md:flex-none h-11 items-center gap-2 rounded-full border border-white/25 bg-white/10 px-5 text-sm font-bold text-[var(--stage-foreground)]">
                    <Clock className="h-4 w-4" />
                    {t("communities.actions.requestPending")}
                  </span>
                ) : (
                  <button
                    type="button"
                    disabled={joinMutation.isPending}
                    onClick={() => {
                      if (!user) {
                        void navigate({ to: "/auth", search: { redirect: `/c/${community.slug}` } });
                        return;
                      }
                      joinMutation.mutate();
                    }}
                    className="inline-flex h-11 order-first min-w-0 flex-1 justify-center md:order-none md:flex-none cursor-pointer items-center gap-2 rounded-full px-6 text-sm font-extrabold transition-opacity hover:opacity-92"
                    style={{
                      backgroundColor: "var(--community-accent)",
                      color: "var(--community-on-accent)",
                    }}
                  >
                    <Plus className="h-4 w-4" />
                    {community.visibility === "approval"
                      ? t("communities.actions.requestJoin")
                      : t("communities.actions.join")}
                  </button>
                )
              )}
            </div>
          </div>
        </div>
      </header>

      {/* 4-Tab Bar (Feed / Events / Members / About) */}
      <nav
        aria-label="Community sections"
        className="sticky top-14 z-30 border-b border-[var(--border)] bg-[var(--background)]/95 backdrop-blur-sm md:top-16"
      >
        <div className="no-scrollbar mx-auto flex max-w-[1200px] gap-6 overflow-x-auto px-4 sm:px-6 md:gap-8 md:px-14">
          {(
            [
              { id: "feed", label: t("communities.tabs.feed"), count: null },
              {
                id: "events",
                label: t("communities.tabs.events"),
                count: community.upcomingEvents.length || null,
              },
              {
                id: "members",
                label: t("communities.tabs.members"),
                count: community.memberCount,
                badge:
                  community.canModerate &&
                  community.pendingRequestCount + community.openReportCount > 0
                    ? community.pendingRequestCount + community.openReportCount
                    : null,
              },
              { id: "about", label: t("communities.tabs.about"), count: null },
            ] as Array<{ id: CommunityTab; label: string; count: number | null; badge?: number | null }>
          )
            // Hide Members tab for non-members on approval communities
            .filter((tab) => !(tab.id === "members" && !community.canReadFeed))
            .map((tab) => {
              const active = activeTab === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setTab(tab.id)}
                  className={cn(
                    "relative inline-flex shrink-0 cursor-pointer items-baseline gap-1.5 border-b-[3px] py-3.5 text-sm font-bold transition-colors",
                    active
                      ? "text-[var(--foreground)]"
                      : "border-transparent text-[var(--muted-foreground)] hover:text-[var(--foreground)]",
                  )}
                  style={active ? { borderColor: "var(--community-accent)" } : undefined}
                >
                  <span>{tab.label}</span>
                  {tab.count !== null && (
                    <span className="text-xs font-semibold text-[var(--muted-foreground)] tabular-nums">
                      {tab.count}
                    </span>
                  )}
                  {tab.badge ? (
                    <span className="ml-0.5 rounded-full bg-[var(--primary)] px-1.5 py-0.5 text-[10px] font-extrabold leading-none text-white">
                      {tab.badge}
                    </span>
                  ) : null}
                </button>
              );
            })}
        </div>
      </nav>

      {/* Inline Settings Editor Sheet (for Owner & Admin) */}
      {settingsOpen && editForm && (
        <div className="mx-auto max-w-[1200px] px-4 pt-6 sm:px-6 md:px-14">
          <Card className="p-5 sm:p-7">
            <div className="mb-5 flex items-center justify-between border-b border-[var(--border)] pb-4">
              <h2 className="font-display text-xl font-extrabold text-[var(--foreground)]">
                {t("communities.settings.title")}
              </h2>
              <Button variant="ghost" size="sm" className="rounded-full" onClick={() => setSettingsOpen(false)}>
                {t("common.cancel")}
              </Button>
            </div>
            <form
              onSubmit={(e) => {
                e.preventDefault();
                updateCommunityMutation.mutate(editForm);
              }}
              className="space-y-6"
            >
              <CommunityFormFields value={editForm} onChange={setEditForm} />
              <div className="flex justify-end gap-2 border-t border-[var(--border)] pt-4">
                <Button
                  type="button"
                  variant="ghost"
                  className="rounded-full"
                  onClick={() => setSettingsOpen(false)}
                >
                  {t("common.cancel")}
                </Button>
                <Button
                  type="submit"
                  className="rounded-full px-6"
                  disabled={updateCommunityMutation.isPending}
                >
                  {updateCommunityMutation.isPending ? t("common.saving") : t("common.saveChanges")}
                </Button>
              </div>
            </form>
          </Card>
        </div>
      )}

      {/* Main 2-column Body Grid */}
      <div className="mx-auto grid max-w-[1200px] grid-cols-1 gap-10 px-4 pt-7 sm:px-6 lg:grid-cols-[minmax(0,1fr)_340px] lg:gap-12 md:px-14">
        <main className="min-w-0">
          {/* Mobile Next Event Banner above Mural (matches mockup Phone A) */}
          {activeTab === "feed" && nextEvent && (
            <div className="mb-5 lg:hidden">
              <Link
                to="/e/$slug"
                params={{ slug: nextEvent.slug }}
                className="flex items-center gap-3 rounded-2xl border border-[var(--border)] bg-[var(--card)] p-3 shadow-[var(--shadow-card)]"
              >
                <DateSeal iso={nextEvent.startsAt} locale={locale} size="sm" />
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-extrabold text-[var(--foreground)]">
                    {nextEvent.title}
                  </p>
                  <p className="truncate text-xs text-[var(--muted-foreground)]">
                    {formatTime24(nextEvent.startsAt, locale)}, {nextEvent.venueName}
                  </p>
                </div>
                <span className="shrink-0 rounded-full bg-[var(--primary)] px-3.5 py-2 text-xs font-extrabold text-white">
                  {t("attendance.going")}
                </span>
              </Link>
            </div>
          )}

          {/* TAB 1: MURAL (FEED) */}
          {activeTab === "feed" && (
            <div>
              {!community.canReadFeed ? (
                <div className="rounded-2xl border border-dashed border-[var(--border-strong)] px-6 py-10 text-center">
                  <Lock className="mx-auto h-6 w-6 text-[var(--muted-foreground)]" />
                  <h2 className="mt-2.5 text-base font-extrabold text-[var(--foreground)]">
                    {t("communities.feed.lockedBanner")}
                  </h2>
                  <p className="mx-auto mt-1 max-w-md text-sm text-[var(--muted-foreground)]">
                    {community.myJoinRequestStatus === "pending"
                      ? t("communities.feed.lockedPending")
                      : t("communities.feed.lockedRequest")}
                  </p>
                </div>
              ) : (
                <>
                  {community.canCreatePost ? (
                    <CommunityComposer
                      communitySlug={community.slug}
                      canAdmin={community.canAdmin}
                      onCreated={refreshAll}
                    />
                  ) : isMember && !isArchived && community.postingMode === "staff_only" ? (
                    <p className="rounded-xl border border-[var(--border)] bg-[var(--card)] px-4 py-3 text-xs font-semibold text-[var(--muted-foreground)]">
                      {t("communities.feed.staffOnlyNote")}
                    </p>
                  ) : null}

                  <div className="mt-5" data-nosnippet="">
                    {postsQuery.isLoading ? (
                      <p className="py-8 text-sm text-[var(--muted-foreground)]">
                        {t("common.loading")}
                      </p>
                    ) : posts.length === 0 ? (
                      <div className="rounded-2xl border border-dashed border-[var(--border)] px-6 py-12 text-center">
                        <p className="text-base font-extrabold text-[var(--foreground)]">
                          {t("communities.feed.empty")}
                        </p>
                        <p className="mt-1 text-sm text-[var(--muted-foreground)]">
                          {t("communities.feed.emptySub")}
                        </p>
                      </div>
                    ) : (
                      posts.map((post) => (
                        <CommunityPostCard
                          key={post.id}
                          communitySlug={community.slug}
                          communityName={community.name}
                          communityAccent={community.accent}
                          post={post}
                          isMember={isMember}
                          isArchived={isArchived}
                          initialOpen={search.post === post.id}
                          onChanged={refreshAll}
                        />
                      ))
                    )}
                  </div>
                </>
              )}
            </div>
          )}

          {/* TAB 2: EVENTS */}
          {activeTab === "events" && (
            <div className="space-y-8">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <h2 className="font-display text-xl font-extrabold text-[var(--foreground)]">
                  {t("communities.rail.upcoming")} ({community.upcomingEvents.length})
                </h2>
                {community.canManageEvents && (
                  <Button asChild size="sm" className="rounded-full px-4">
                    <Link to="/create" search={{ community: community.id }}>
                      <CalendarPlus className="h-4 w-4" />
                      {t("communities.actions.createEvent")}
                    </Link>
                  </Button>
                )}
              </div>

              {community.upcomingEvents.length === 0 ? (
                <div className="rounded-2xl border border-dashed border-[var(--border)] px-6 py-10 text-center text-sm text-[var(--muted-foreground)]">
                  {t("communities.noUpcomingEvents")}
                </div>
              ) : (
                <div className="grid gap-5 sm:grid-cols-2">
                  {community.upcomingEvents.map((evt) => (
                    <EventCard key={evt.id} event={evt} />
                  ))}
                </div>
              )}

              {community.pastEvents.length > 0 && (
                <div className="space-y-4">
                  <h3 className="text-[13px] font-bold text-[var(--muted-foreground)]">
                    {t("communities.rail.past")} ({community.pastEvents.length})
                  </h3>
                  <div className="grid gap-5 opacity-85 sm:grid-cols-2">
                    {community.pastEvents.map((evt) => (
                      <EventCard key={evt.id} event={evt} />
                    ))}
                  </div>
                </div>
              )}
            </div>
          )}

          {/* TAB 3: MEMBERS */}
          {activeTab === "members" && (
            <CommunityMembersPanel community={community} onChanged={refreshAll} />
          )}

          {/* TAB 4: ABOUT & OWNER SETTINGS */}
          {activeTab === "about" && (
            <div className="space-y-6">
              <Card className="p-6 space-y-4">
                <h2 className="font-display text-xl font-extrabold text-[var(--foreground)]">
                  {t("communities.rail.about")}
                </h2>
                <p className="whitespace-pre-wrap text-sm leading-relaxed text-[var(--foreground)]/90">
                  {community.description || community.tagline || "—"}
                </p>
                {community.rules && (
                  <div className="border-t border-[var(--border)] pt-4">
                    <h3 className="text-[13px] font-bold text-[var(--muted-foreground)]">
                      {t("communities.rail.rules")}
                    </h3>
                    <p className="mt-2 whitespace-pre-wrap text-sm leading-relaxed text-[var(--foreground)]/90">
                      {community.rules}
                    </p>
                  </div>
                )}
                {community.links.length > 0 && (
                  <div className="border-t border-[var(--border)] pt-4">
                    <h3 className="text-[13px] font-bold text-[var(--muted-foreground)]">
                      {t("communities.rail.links")}
                    </h3>
                    <ul className="mt-2 flex flex-wrap gap-2">
                      {community.links.map((l, idx) => (
                        <li key={idx}>
                          <a
                            href={l.url}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-1.5 rounded-full border border-[var(--border)] bg-[var(--background)] px-3.5 py-1.5 text-xs font-bold text-[var(--foreground)] hover:bg-[var(--secondary)]"
                          >
                            <ExternalLink className="h-3.5 w-3.5" />
                            {l.label}
                          </a>
                        </li>
                      ))}
                    </ul>
                  </div>
                )}
              </Card>

              {/* Community Payout Account (visible to owner & admin; only owner can connect) */}
              {community.canAdmin && !isArchived && (
                <CommunityPayoutsCard
                  communitySlug={community.slug}
                  isOwner={community.myRole === "owner"}
                />
              )}

              {/* Owner-only: Transfer Ownership & Archive Community */}
              {community.myRole === "owner" && !isArchived && (
                <Card className="p-6 space-y-6 border-[var(--border)]">
                  <div className="space-y-2.5">
                    <h3 className="text-sm font-extrabold text-[var(--foreground)]">
                      {t("communities.settings.transferTitle")}
                    </h3>
                    <p className="text-xs text-[var(--muted-foreground)]">
                      {t("communities.settings.transferDesc")}
                    </p>
                    <div className="flex flex-wrap items-center gap-2">
                      <Select value={transferTargetId} onValueChange={setTransferTargetId}>
                        <SelectTrigger
                          aria-label={t("communities.settings.transferAction")}
                          className="h-9 w-auto min-w-[14rem] max-w-full rounded-xl"
                        >
                          <SelectValue placeholder="—" />
                        </SelectTrigger>
                        <SelectContent align="start">
                          {(membersForTransfer.data?.members ?? [])
                            .filter((m) => m.user.id !== user?.id)
                            .map((m) => (
                              <SelectItem key={m.user.id} value={m.user.id}>
                                {m.user.displayName} (@{m.user.handle})
                              </SelectItem>
                            ))}
                        </SelectContent>
                      </Select>
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        className="rounded-full"
                        disabled={!transferTargetId || transferMutation.isPending}
                        onClick={() => transferMutation.mutate(transferTargetId)}
                      >
                        {t("communities.settings.transferAction")}
                      </Button>
                    </div>
                  </div>

                  <div className="border-t border-[var(--border)] pt-5 space-y-2">
                    <h3 className="text-sm font-extrabold text-[var(--destructive)]">
                      {t("communities.settings.archiveTitle")}
                    </h3>
                    <p className="text-xs text-[var(--muted-foreground)]">
                      {t("communities.settings.archiveDesc")}
                    </p>
                    <Button
                      type="button"
                      size="sm"
                      variant="destructive"
                      className="rounded-full"
                      disabled={archiveMutation.isPending}
                      onClick={() => {
                        if (window.confirm(t("communities.settings.archiveConfirm"))) {
                          archiveMutation.mutate();
                        }
                      }}
                    >
                      <Archive className="h-3.5 w-3.5" />
                      {t("communities.settings.archiveAction")}
                    </Button>
                  </div>
                </Card>
              )}

              {/* Leave button for non-owner members */}
              {isMember && community.myRole !== "owner" && !isArchived && (
                <div>
                  <Button
                    type="button"
                    variant="outline"
                    className="rounded-full text-[var(--destructive)]"
                    onClick={() => {
                      if (window.confirm(t("communities.actions.leaveConfirm"))) {
                        leaveMutation.mutate();
                      }
                    }}
                  >
                    <LogOut className="h-4 w-4" />
                    {t("communities.actions.leave")}
                  </Button>
                </div>
              )}
            </div>
          )}
        </main>

        {/* Right Rail (matches mockup #1) */}
        <aside className="space-y-8">
          {/* Next Event Ticket Card */}
          <section>
            <div className="mb-3 flex items-center justify-between">
              <h4 className="text-[13px] font-bold text-[var(--muted-foreground)]">
                {community.canReadFeed
                  ? t("communities.rail.nextEvent")
                  : t("communities.rail.upcomingPublic")}
              </h4>
              {community.canManageEvents && (
                <Link
                  to="/create"
                  search={{ community: community.id }}
                  className="text-xs font-bold text-[var(--primary)] hover:underline"
                >
                  + {t("common.createEvent")}
                </Link>
              )}
            </div>

            {nextEvent ? (
              <>
                <Link
                  to="/e/$slug"
                  params={{ slug: nextEvent.slug }}
                  className="group block overflow-hidden rounded-[20px] bg-[var(--card)] shadow-[var(--shadow-ticket)] transition-transform hover:-translate-y-0.5"
                >
                  <div className="flex items-center gap-3.5 p-4">
                    <DateSeal iso={nextEvent.startsAt} locale={locale} size="md" />
                    <div className="min-w-0 flex-1">
                      <h5 className="line-clamp-2 text-[15px] font-extrabold leading-snug text-[var(--foreground)] group-hover:underline">
                        {nextEvent.title}
                      </h5>
                      <p className="mt-1 truncate text-xs text-[var(--muted-foreground)]">
                        {formatTime24(nextEvent.startsAt, locale)}, {nextEvent.venueName}
                      </p>
                    </div>
                  </div>

                  {/* Perforation notches */}
                  <div className="relative mx-3.5 border-t-2 border-dashed border-[var(--border)]">
                    <span
                      aria-hidden="true"
                      className="absolute -left-[24px] -top-[10px] h-5 w-5 rounded-full bg-[var(--background)]"
                    />
                    <span
                      aria-hidden="true"
                      className="absolute -right-[24px] -top-[10px] h-5 w-5 rounded-full bg-[var(--background)]"
                    />
                  </div>

                  <div className="flex items-center justify-between gap-2 px-4 py-3.5">
                    <span className="inline-flex items-center gap-2 text-xs font-bold text-[var(--going)]">
                      <AvatarStack users={nextEvent.goingPreview} size="xs" max={3} />
                      <span>{t("common.goingCount", { count: nextEvent.goingCount })}</span>
                    </span>
                    <span className="inline-flex h-9 items-center rounded-full bg-[var(--primary)] px-4 text-xs font-extrabold text-white">
                      {t("attendance.going")}
                    </span>
                  </div>
                </Link>

                {laterEvents.length > 0 && (
                  <div className="mt-2.5 divide-y divide-[var(--border)]">
                    {laterEvents.map((evt) => (
                      <Link
                        key={evt.id}
                        to="/e/$slug"
                        params={{ slug: evt.slug }}
                        className="flex items-baseline justify-between gap-3 py-2.5 text-[13.5px] font-semibold text-[var(--foreground)] hover:underline"
                      >
                        <span className="truncate">{evt.title}</span>
                        <time
                          dateTime={evt.startsAt}
                          className="shrink-0 text-xs font-semibold text-[var(--muted-foreground)] tabular-nums"
                        >
                          {formatShortDate(evt.startsAt, locale)}, {formatTime24(evt.startsAt, locale)}
                        </time>
                      </Link>
                    ))}
                  </div>
                )}
              </>
            ) : (
              <p className="rounded-2xl border border-dashed border-[var(--border)] px-4 py-6 text-center text-xs text-[var(--muted-foreground)]">
                {t("communities.noUpcomingEvents")}
              </p>
            )}
          </section>

          {/* About rail summary */}
          <section className="space-y-3">
            <h4 className="text-[13px] font-bold text-[var(--muted-foreground)]">
              {t("communities.rail.about")}
            </h4>
            {(community.description || community.tagline) && (
              <p className="line-clamp-4 text-sm leading-relaxed text-[var(--foreground)]/85">
                {community.description || community.tagline}
              </p>
            )}
            <ul className="space-y-2 text-xs font-medium text-[var(--muted-foreground)]">
              {community.homeCity && (
                <li className="flex items-center gap-2">
                  <MapPin className="h-3.5 w-3.5 shrink-0" />
                  <span>{community.homeCity}</span>
                </li>
              )}
              <li className="flex items-center gap-2">
                {community.visibility === "public" ? (
                  <Users className="h-3.5 w-3.5 shrink-0" />
                ) : (
                  <Lock className="h-3.5 w-3.5 shrink-0" />
                )}
                <span>{t(`communities.visibility.${community.visibility}Desc`)}</span>
              </li>
            </ul>
          </section>

          {/* Organizers rail */}
          {community.staff.length > 0 && (
            <section className="space-y-3">
              <h4 className="text-[13px] font-bold text-[var(--muted-foreground)]">
                {t("communities.rail.organizers")}
              </h4>
              <ul className="space-y-2.5">
                {community.staff.slice(0, 6).map((s) => (
                  <li key={s.user.id} className="flex items-center gap-2.5 text-sm font-bold text-[var(--foreground)]">
                    <UserAvatar
                      name={s.user.displayName}
                      avatarUrl={s.user.avatarUrl}
                      size="sm"
                    />
                    <span className="min-w-0 flex-1 truncate">{s.user.displayName}</span>
                    <span
                      className="shrink-0 rounded-full px-2 py-0.5 text-[11px] font-bold"
                      style={{
                        backgroundColor: "var(--community-tint)",
                        color: "var(--community-ink)",
                      }}
                    >
                      {t(`communities.roles.${s.role}`)}
                    </span>
                  </li>
                ))}
              </ul>
            </section>
          )}
        </aside>
      </div>
    </div>
  );
}
