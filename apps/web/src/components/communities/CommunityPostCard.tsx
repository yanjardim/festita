import * as React from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Check,
  Flag,
  ImagePlus,
  Lock,
  MessageSquare,
  MoreHorizontal,
  Pin,
  Send,
  SmilePlus,
  Trash2,
  Unlock,
  UserX,
  X,
} from "lucide-react";
import {
  CHAT_REACTIONS,
  type ChatReaction,
  type CommunityPostDto,
  type CommunityRole,
} from "@festita/shared";
import { formatChatTime, formatShortDate, useFestitaLocale, useTranslation } from "@festita/i18n";
import { getApiClient } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { useResolveMediaUrl } from "@/lib/media";
import { AvatarStack, UserAvatar } from "@/components/UserAvatar";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { CommunityPennant } from "./CommunityPennant";
import { RichText } from "./RichText";
import { cn } from "@/lib/utils";
import { useSafetyActions } from "../safety/SafetyDialogs";

export interface CommunityPostCardProps {
  communitySlug: string;
  communityName: string;
  communityAccent: string;
  post: CommunityPostDto;
  isMember: boolean;
  isArchived: boolean;
  initialOpen?: boolean;
  onChanged: () => void;
}

function RoleBadge({ role }: { role: CommunityRole | null }) {
  const { t } = useTranslation();
  if (!role || role === "member") return null;
  return (
    <span
      className="rounded-full px-2 py-0.5 text-[11px] font-bold"
      style={{
        backgroundColor: "var(--community-tint)",
        color: "var(--community-ink)",
      }}
    >
      {t(`communities.roles.${role}`)}
    </span>
  );
}

function PostImage({ url }: { url: string }) {
  const src = useResolveMediaUrl(url);
  if (!src) return null;
  return (
    <a
      href={src}
      target="_blank"
      rel="noopener noreferrer"
      className="block aspect-[4/3] overflow-hidden rounded-xl bg-[var(--secondary)]"
    >
      <img src={src} alt="" className="h-full w-full object-cover transition-transform hover:scale-[1.02]" loading="lazy" />
    </a>
  );
}

export function CommunityPostCard({
  communitySlug,
  communityName,
  communityAccent,
  post,
  isMember,
  isArchived,
  initialOpen = false,
  onChanged,
}: CommunityPostCardProps) {
  const { t } = useTranslation();
  const { locale } = useFestitaLocale();
  const { user, toast } = useAuth();
  const queryClient = useQueryClient();
  const [repliesOpen, setRepliesOpen] = React.useState(initialOpen);
  const [replyBody, setReplyBody] = React.useState("");
  const [replyImageUrl, setReplyImageUrl] = React.useState<string | null>(null);
  const [uploadingReplyImg, setUploadingReplyImg] = React.useState(false);
  const [showReactionTray, setShowReactionTray] = React.useState(false);
  const replyFileRef = React.useRef<HTMLInputElement | null>(null);
  const resolvedReplyPreview = useResolveMediaUrl(replyImageUrl);

  const postDetailQuery = useQuery({
    queryKey: ["community-post", communitySlug, post.id],
    queryFn: () => getApiClient().getCommunityPost(communitySlug, post.id),
    enabled: repliesOpen,
  });

  const voteMutation = useMutation({
    mutationFn: (optionId: string) => getApiClient().voteCommunityPoll(communitySlug, post.id, optionId),
    onSuccess: () => onChanged(),
    onError: (err) => toast(err instanceof Error ? err.message : t("common.tryAgain"), "error"),
  });

  const reactMutation = useMutation({
    mutationFn: (emoji: ChatReaction) =>
      getApiClient().toggleCommunityPostReaction(communitySlug, post.id, emoji),
    onSuccess: () => {
      setShowReactionTray(false);
      onChanged();
    },
    onError: (err) => toast(err instanceof Error ? err.message : t("common.tryAgain"), "error"),
  });

  const replyMutation = useMutation({
    mutationFn: () =>
      getApiClient().createCommunityReply(communitySlug, post.id, {
        body: replyBody.trim(),
        imageUrl: replyImageUrl,
      }),
    onSuccess: () => {
      setReplyBody("");
      setReplyImageUrl(null);
      void queryClient.invalidateQueries({ queryKey: ["community-post", communitySlug, post.id] });
      onChanged();
    },
    onError: (err) => toast(err instanceof Error ? err.message : t("common.tryAgain"), "error"),
  });

  const deleteReplyMutation = useMutation({
    mutationFn: (replyId: string) =>
      getApiClient().deleteCommunityReply(communitySlug, post.id, replyId),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ["community-post", communitySlug, post.id] });
      onChanged();
    },
  });

  const moderateMutation = useMutation({
    mutationFn: (input: { pinned?: boolean; locked?: boolean }) =>
      getApiClient().moderateCommunityPost(communitySlug, post.id, input),
    onSuccess: () => onChanged(),
  });

  const deletePostMutation = useMutation({
    mutationFn: () => getApiClient().deleteCommunityPost(communitySlug, post.id),
    onSuccess: () => onChanged(),
  });

  const safety = useSafetyActions({
    onBlocked: () => {
      void queryClient.invalidateQueries({ queryKey: ["community-post", communitySlug, post.id] });
      onChanged();
    },
  });
  // One report reaches the Festita team and, for members, this community's moderators too.
  const moderatorQueue = (replyId?: string) =>
    isMember
      ? {
          communityName,
          send: (reason: string) =>
            getApiClient().reportCommunityPost(communitySlug, post.id, { reason, replyId }),
        }
      : null;
  const canReport = Boolean(user) && !isArchived;

  const handleUploadReplyImage = async (file: File | undefined) => {
    if (!file) return;
    setUploadingReplyImg(true);
    try {
      const { url } = await getApiClient().uploadImage(file, "cover", file.name);
      setReplyImageUrl(url);
    } catch (err) {
      toast(err instanceof Error ? err.message : t("create.uploadFailedTitle"), "error");
    } finally {
      setUploadingReplyImg(false);
    }
  };

  const isAnnouncement = post.type === "announcement";
  const replies = postDetailQuery.data?.replies ?? [];

  return (
    <article
      className={cn(
        isAnnouncement
          ? "mb-2 rounded-2xl p-5"
          : "border-b border-[var(--border)] py-5 last:border-b-0",
      )}
      style={isAnnouncement ? { backgroundColor: "var(--community-tint)" } : undefined}
    >
      {/* Top author / notice line */}
      <div className="flex items-center justify-between gap-2">
        {isAnnouncement ? (
          <span
            className="inline-flex items-center gap-2 text-xs font-extrabold"
            style={{ color: "var(--community-ink)" }}
          >
            <CommunityPennant name={communityName} accent={communityAccent} size="xs" />
            {t("communities.feed.pinnedNotice")}
          </span>
        ) : (
          <div className="flex flex-wrap items-center gap-2 text-xs text-[var(--muted-foreground)]">
            {post.isUnread && (
              <span
                className="inline-block h-2 w-2 rounded-full bg-[var(--primary)]"
                aria-label={t("communities.feed.newBadge")}
              />
            )}
            <UserAvatar
              name={post.author.displayName}
              avatarUrl={post.author.avatarUrl}
              size="sm"
            />
            <strong className="text-[13px] font-bold text-[var(--foreground)]">
              {post.author.displayName}
            </strong>
            <RoleBadge role={post.authorRole} />
            <span>{formatChatTime(post.createdAt, locale)}</span>
            {post.pinned && (
              <span className="inline-flex items-center gap-1 font-bold text-[var(--foreground)]">
                <Pin className="h-3 w-3" />
                {t("communities.feed.pinnedPost")}
              </span>
            )}
            {post.locked && (
              <span className="inline-flex items-center gap-1 font-semibold">
                <Lock className="h-3 w-3" />
                {t("communities.feed.lockedPost")}
              </span>
            )}
          </div>
        )}

        {/* Context menu (moderation / author delete / report) */}
        {!isArchived && (post.canModerate || post.canDelete || user) && (
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <button
                type="button"
                className="flex h-7 w-7 cursor-pointer items-center justify-center rounded-full text-[var(--muted-foreground)] hover:bg-black/6 dark:hover:bg-white/10"
                aria-label="More actions"
              >
                <MoreHorizontal className="h-4 w-4" />
              </button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-44">
              {post.canModerate && (
                <>
                  <DropdownMenuItem
                    onSelect={() => moderateMutation.mutate({ pinned: !post.pinned })}
                  >
                    <Pin className="h-4 w-4" />
                    {post.pinned ? t("communities.feed.unpin") : t("communities.feed.pin")}
                  </DropdownMenuItem>
                  <DropdownMenuItem
                    onSelect={() => moderateMutation.mutate({ locked: !post.locked })}
                  >
                    {post.locked ? <Unlock className="h-4 w-4" /> : <Lock className="h-4 w-4" />}
                    {post.locked ? t("communities.feed.unlock") : t("communities.feed.lock")}
                  </DropdownMenuItem>
                </>
              )}
              {canReport && user && post.author.id !== user.id && (
                <>
                  <DropdownMenuItem
                    onSelect={() =>
                      safety.report({
                        type: "community_post",
                        id: post.id,
                        person: post.author,
                        moderators: moderatorQueue(),
                      })
                    }
                  >
                    <Flag className="h-4 w-4" />
                    {t("safety.report")}
                  </DropdownMenuItem>
                  <DropdownMenuItem onSelect={() => safety.block(post.author)} className="text-[var(--destructive)]">
                    <UserX className="h-4 w-4" />
                    {t("safety.blockPerson", { name: post.author.displayName })}
                  </DropdownMenuItem>
                </>
              )}
              {post.canDelete && (
                <DropdownMenuItem
                  onSelect={() => deletePostMutation.mutate()}
                  className="text-[var(--destructive)]"
                >
                  <Trash2 className="h-4 w-4" />
                  {t("communities.feed.remove")}
                </DropdownMenuItem>
              )}
            </DropdownMenuContent>
          </DropdownMenu>
        )}
      </div>

      {/* Title & Body */}
      <h3 className="mt-2.5 text-[17px] font-extrabold leading-snug tracking-[-0.015em] text-[var(--foreground)]">
        {post.title}
      </h3>
      {post.body && (
        <p className="mt-1.5 max-w-[62ch] text-[15px] leading-relaxed text-[var(--foreground)]/85">
          <RichText text={post.body} />
        </p>
      )}

      {/* Images (up to 4) */}
      {post.images.length > 0 && (
        <div
          className={cn(
            "mt-3 grid max-w-[500px] gap-1.5",
            post.images.length === 1
              ? "grid-cols-1 max-w-[380px]"
              : post.images.length === 2
                ? "grid-cols-2"
                : "grid-cols-3",
          )}
        >
          {post.images.map((url) => (
            <PostImage key={url} url={url} />
          ))}
        </div>
      )}

      {/* Poll Options */}
      {post.poll && (
        <div className="mt-3.5 max-w-[520px] space-y-2">
          {post.poll.options.map((opt) => {
            const pct =
              !post.poll!.resultsHidden && post.poll!.totalVotes > 0
                ? Math.round((opt.voteCount / post.poll!.totalVotes) * 100)
                : 0;
            const disabled = !isMember || isArchived || post.poll!.closed || voteMutation.isPending;
            return (
              <button
                key={opt.id}
                type="button"
                disabled={disabled}
                onClick={() => voteMutation.mutate(opt.id)}
                className={cn(
                  "relative flex h-11 w-full items-center justify-between overflow-hidden rounded-xl bg-[var(--secondary)] px-3.5 text-left text-sm font-semibold text-[var(--foreground)] transition-opacity",
                  !disabled && "cursor-pointer hover:opacity-95",
                  disabled && "cursor-default",
                )}
              >
                {!post.poll!.resultsHidden && (
                  <span
                    aria-hidden="true"
                    className="pointer-events-none absolute inset-y-0 left-0 transition-all duration-300"
                    style={{
                      width: `${pct}%`,
                      backgroundColor: "var(--community-accent)",
                      opacity: opt.votedByMe ? 0.42 : 0.2,
                    }}
                  />
                )}
                <span className="relative z-10 inline-flex items-center gap-2 truncate">
                  {opt.votedByMe && <Check className="h-4 w-4 shrink-0 stroke-[2.6]" />}
                  <span className="truncate">{opt.label}</span>
                </span>
                {!post.poll!.resultsHidden && (
                  <span className="relative z-10 ml-2 shrink-0 font-extrabold tabular-nums">
                    {pct}%
                  </span>
                )}
              </button>
            );
          })}
          <p className="pt-0.5 text-xs text-[var(--muted-foreground)]">
            {post.poll.resultsHidden
              ? t("communities.feed.resultsHiddenHint")
              : t("communities.feed.voteCount", { count: post.poll.totalVotes })}
            {post.poll.closed
              ? ` · ${t("communities.feed.pollClosed")}`
              : post.poll.closesAt
                ? ` · ${t("communities.feed.pollCloses", {
                    date: formatShortDate(post.poll.closesAt, locale),
                  })}`
                : ""}
          </p>
        </div>
      )}

      {/* Announcement footer metadata */}
      {isAnnouncement && (
        <div className="mt-3 flex items-center gap-2 text-xs text-[var(--muted-foreground)]">
          <UserAvatar
            name={post.author.displayName}
            avatarUrl={post.author.avatarUrl}
            size="xs"
          />
          <strong className="text-[var(--foreground)]">{post.author.displayName}</strong>
          <RoleBadge role={post.authorRole} />
          <span>{formatChatTime(post.createdAt, locale)}</span>
        </div>
      )}

      {/* Reactions + Replies Footer */}
      <div className="mt-3.5 flex flex-wrap items-center gap-2">
        {post.reactions.map((r) => (
          <button
            key={r.emoji}
            type="button"
            disabled={!isMember || isArchived}
            onClick={() => reactMutation.mutate(r.emoji)}
            className={cn(
              "inline-flex h-7 items-center gap-1 rounded-full border px-2.5 text-xs font-bold tabular-nums transition-colors",
              isMember && !isArchived && "cursor-pointer",
              r.reactedByMe
                ? "border-transparent"
                : "border-[var(--border)] bg-[var(--card)] text-[var(--foreground)] hover:bg-[var(--secondary)]",
            )}
            style={
              r.reactedByMe
                ? {
                    backgroundColor: "var(--community-tint)",
                    color: "var(--community-ink)",
                    borderColor: "var(--community-accent)",
                  }
                : undefined
            }
          >
            <span>{r.emoji}</span>
            <span>{r.count}</span>
          </button>
        ))}

        {isMember && !isArchived && (
          <div className="relative">
            <button
              type="button"
              onClick={() => setShowReactionTray((v) => !v)}
              className="inline-flex h-7 w-7 cursor-pointer items-center justify-center rounded-full border border-[var(--border)] bg-[var(--card)] text-[var(--muted-foreground)] hover:bg-[var(--secondary)]"
              aria-label="Add reaction"
            >
              <SmilePlus className="h-3.5 w-3.5" />
            </button>
            {showReactionTray && (
              <div className="absolute bottom-9 left-0 z-20 flex items-center gap-1 rounded-full border border-[var(--border)] bg-[var(--popover)] p-1 shadow-[var(--shadow-ticket)]">
                {CHAT_REACTIONS.map((emoji) => (
                  <button
                    key={emoji}
                    type="button"
                    onClick={() => reactMutation.mutate(emoji)}
                    className="flex h-7 w-7 cursor-pointer items-center justify-center rounded-full text-sm hover:bg-[var(--secondary)]"
                  >
                    {emoji}
                  </button>
                ))}
              </div>
            )}
          </div>
        )}

        <button
          type="button"
          onClick={() => setRepliesOpen((v) => !v)}
          className="ml-auto inline-flex cursor-pointer items-center gap-2 text-xs font-semibold text-[var(--muted-foreground)] hover:text-[var(--foreground)]"
        >
          {post.replyPreviewAuthors.length > 0 && (
            <AvatarStack users={post.replyPreviewAuthors} size="xs" max={3} />
          )}
          <MessageSquare className="h-3.5 w-3.5" />
          <span>{t("communities.feed.replies", { count: post.replyCount })}</span>
        </button>
      </div>

      {safety.dialogs}

      {/* 1-level Replies Drawer */}
      {repliesOpen && (
        <div className="mt-4 space-y-3 border-l-2 border-[var(--border)] pl-4">
          {postDetailQuery.isLoading ? (
            <p className="text-xs text-[var(--muted-foreground)]">{t("common.loading")}</p>
          ) : (
            replies.map((reply) => (
              <div key={reply.id} className="group space-y-1">
                <div className="flex items-center justify-between gap-2 text-xs">
                  <div className="flex items-center gap-2">
                    <UserAvatar
                      name={reply.author.displayName}
                      avatarUrl={reply.author.avatarUrl}
                      size="xs"
                    />
                    <strong className="font-bold text-[var(--foreground)]">
                      {reply.author.displayName}
                    </strong>
                    <RoleBadge role={reply.authorRole} />
                    <span className="text-[var(--muted-foreground)]">
                      {formatChatTime(reply.createdAt, locale)}
                    </span>
                  </div>
                  <div className="flex items-center gap-1">
                    {canReport && user && reply.author.id !== user.id && (
                      <DropdownMenu>
                        <DropdownMenuTrigger asChild>
                          <button
                            type="button"
                            className="flex h-6 w-6 cursor-pointer items-center justify-center rounded-full text-[var(--muted-foreground)] opacity-60 transition-opacity hover:bg-black/6 hover:opacity-100 focus-visible:opacity-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ring)] group-hover:opacity-100 dark:hover:bg-white/10"
                            aria-label={t("safety.moreActions")}
                          >
                            <MoreHorizontal className="h-3.5 w-3.5" />
                          </button>
                        </DropdownMenuTrigger>
                        <DropdownMenuContent align="end" className="min-w-[200px]">
                          <DropdownMenuItem
                            onSelect={() =>
                              safety.report({
                                type: "community_reply",
                                id: reply.id,
                                person: reply.author,
                                moderators: moderatorQueue(reply.id),
                              })
                            }
                          >
                            <Flag className="h-4 w-4" />
                            {t("safety.report")}
                          </DropdownMenuItem>
                          <DropdownMenuItem
                            onSelect={() => safety.block(reply.author)}
                            className="text-[var(--destructive)]"
                          >
                            <UserX className="h-4 w-4" />
                            {t("safety.blockPerson", { name: reply.author.displayName })}
                          </DropdownMenuItem>
                        </DropdownMenuContent>
                      </DropdownMenu>
                    )}
                    {reply.canDelete && (
                      <button
                        type="button"
                        onClick={() => deleteReplyMutation.mutate(reply.id)}
                        className="cursor-pointer text-[var(--muted-foreground)] opacity-0 transition-opacity hover:text-[var(--destructive)] focus-visible:opacity-100 group-hover:opacity-100"
                        aria-label={t("communities.feed.remove")}
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    )}
                  </div>
                </div>
                <p className="text-sm leading-relaxed text-[var(--foreground)]/90">
                  <RichText text={reply.body} />
                </p>
                {reply.imageUrl && (
                  <div className="max-w-[240px] pt-1">
                    <PostImage url={reply.imageUrl} />
                  </div>
                )}
              </div>
            ))
          )}

          {post.locked ? (
            <p className="inline-flex items-center gap-1.5 text-xs font-medium text-[var(--muted-foreground)]">
              <Lock className="h-3.5 w-3.5" />
              {t("communities.feed.lockedClosed")}
            </p>
          ) : isMember && !isArchived ? (
            <div className="space-y-2 pt-1">
              {resolvedReplyPreview && (
                <div className="relative h-16 w-20 overflow-hidden rounded-lg border border-[var(--border)]">
                  <img src={resolvedReplyPreview} alt="" className="h-full w-full object-cover" />
                  <button
                    type="button"
                    onClick={() => setReplyImageUrl(null)}
                    className="absolute right-1 top-1 flex h-5 w-5 cursor-pointer items-center justify-center rounded-full bg-black/70 text-white"
                  >
                    <X className="h-3 w-3" />
                  </button>
                </div>
              )}
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  if (replyBody.trim()) replyMutation.mutate();
                }}
                className="flex items-center gap-2"
              >
                <input
                  ref={replyFileRef}
                  type="file"
                  accept="image/jpeg,image/png,image/webp"
                  className="hidden"
                  onChange={(e) => {
                    void handleUploadReplyImage(e.target.files?.[0]);
                    e.target.value = "";
                  }}
                />
                <button
                  type="button"
                  disabled={uploadingReplyImg}
                  onClick={() => replyFileRef.current?.click()}
                  className="flex h-9 w-9 shrink-0 cursor-pointer items-center justify-center rounded-full border border-[var(--border)] bg-[var(--card)] text-[var(--muted-foreground)] hover:text-[var(--foreground)]"
                  title={t("communities.feed.addPhoto")}
                >
                  <ImagePlus className="h-4 w-4" />
                </button>
                <Input
                  value={replyBody}
                  maxLength={2000}
                  onChange={(e) => setReplyBody(e.target.value)}
                  placeholder={t("communities.feed.replyPlaceholder")}
                  className="h-9 text-sm"
                />
                <Button
                  type="submit"
                  size="sm"
                  className="h-9 rounded-full px-3.5"
                  disabled={!replyBody.trim() || replyMutation.isPending}
                >
                  <Send className="h-3.5 w-3.5" />
                </Button>
              </form>
            </div>
          ) : null}
        </div>
      )}
    </article>
  );
}
