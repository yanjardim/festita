import * as React from "react";
import { useMutation } from "@tanstack/react-query";
import { BarChart3, ImagePlus, Megaphone, MessageSquare, Plus, X } from "lucide-react";
import { COMMUNITY_MAX_POST_IMAGES, type CommunityPostDto, type CommunityPostType } from "@festita/shared";
import { useTranslation } from "@festita/i18n";
import { getApiClient } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { useResolveMediaUrl } from "@/lib/media";
import { UserAvatar } from "@/components/UserAvatar";
import { Button } from "@/components/ui/button";
import { Input, Textarea } from "@/components/ui/input";
import { cn } from "@/lib/utils";

export interface CommunityComposerProps {
  communitySlug: string;
  canAdmin: boolean;
  onCreated: (post: CommunityPostDto) => void;
}

function ImageThumb({ url, onRemove }: { url: string; onRemove: () => void }) {
  const src = useResolveMediaUrl(url);
  return (
    <div className="relative h-20 w-24 overflow-hidden rounded-xl border border-[var(--border)] bg-[var(--secondary)]">
      {src && <img src={src} alt="" className="h-full w-full object-cover" />}
      <button
        type="button"
        onClick={onRemove}
        className="absolute right-1 top-1 flex h-5 w-5 cursor-pointer items-center justify-center rounded-full bg-black/70 text-white hover:bg-black"
        aria-label="Remove"
      >
        <X className="h-3 w-3" />
      </button>
    </div>
  );
}

export function CommunityComposer({ communitySlug, canAdmin, onCreated }: CommunityComposerProps) {
  const { t } = useTranslation();
  const { user, toast } = useAuth();
  const [expanded, setExpanded] = React.useState(false);
  const [postType, setPostType] = React.useState<CommunityPostType>("thread");
  const [title, setTitle] = React.useState("");
  const [body, setBody] = React.useState("");
  const [images, setImages] = React.useState<string[]>([]);
  const [uploading, setUploading] = React.useState(false);
  const [pollOptions, setPollOptions] = React.useState<string[]>(["", ""]);
  const [allowMultiple, setAllowMultiple] = React.useState(false);
  const [hideResultsUntilVote, setHideResultsUntilVote] = React.useState(false);
  const [closesAt, setClosesAt] = React.useState("");
  const fileRef = React.useRef<HTMLInputElement | null>(null);

  const createMutation = useMutation({
    mutationFn: () => {
      const cleanOptions = pollOptions.map((o) => o.trim()).filter(Boolean);
      return getApiClient().createCommunityPost(communitySlug, {
        type: postType,
        title: title.trim(),
        body: body.trim(),
        images: postType === "poll" ? [] : images,
        poll:
          postType === "poll"
            ? {
                options: cleanOptions,
                allowMultiple,
                hideResultsUntilVote,
                closesAt: closesAt ? new Date(closesAt).toISOString() : null,
              }
            : undefined,
      });
    },
    onSuccess: ({ post }) => {
      setTitle("");
      setBody("");
      setImages([]);
      setPollOptions(["", ""]);
      setAllowMultiple(false);
      setHideResultsUntilVote(false);
      setClosesAt("");
      setExpanded(false);
      onCreated(post);
    },
    onError: (err) => {
      toast(err instanceof Error ? err.message : t("common.tryAgain"), "error");
    },
  });

  if (!user) return null;

  const openMode = (mode: CommunityPostType) => {
    setPostType(mode);
    setExpanded(true);
  };

  const handleUploadFiles = async (fileList: FileList | null) => {
    if (!fileList || fileList.length === 0) return;
    const remaining = COMMUNITY_MAX_POST_IMAGES - images.length;
    const picked = Array.from(fileList).slice(0, remaining);
    if (picked.length === 0) return;
    setUploading(true);
    try {
      const uploaded: string[] = [];
      for (const f of picked) {
        const { url } = await getApiClient().uploadImage(f, "cover", f.name);
        uploaded.push(url);
      }
      setImages((prev) => [...prev, ...uploaded].slice(0, COMMUNITY_MAX_POST_IMAGES));
    } catch (err) {
      toast(err instanceof Error ? err.message : t("create.uploadFailedTitle"), "error");
    } finally {
      setUploading(false);
    }
  };

  if (!expanded) {
    return (
      <div className="flex flex-wrap items-center gap-2.5 rounded-2xl border border-[var(--border)] bg-[var(--card)] p-2.5 pl-3.5">
        <UserAvatar name={user.displayName} avatarUrl={user.avatarUrl} size="sm" />
        <button
          type="button"
          onClick={() => openMode("thread")}
          className="min-w-[140px] flex-1 cursor-text text-left text-sm text-[var(--muted-foreground)]"
        >
          {t("communities.feed.composerPlaceholder")}
        </button>
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => openMode("thread")}
            className="inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-full border border-[var(--border)] bg-[var(--background)] px-3.5 text-xs font-bold text-[var(--foreground)] transition-colors hover:bg-[var(--secondary)]"
          >
            <MessageSquare className="h-3.5 w-3.5" />
            {t("communities.feed.newThread")}
          </button>
          <button
            type="button"
            onClick={() => openMode("poll")}
            className="inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-full border border-[var(--border)] bg-[var(--background)] px-3.5 text-xs font-bold text-[var(--foreground)] transition-colors hover:bg-[var(--secondary)]"
          >
            <BarChart3 className="h-3.5 w-3.5" />
            {t("communities.feed.newPoll")}
          </button>
          {canAdmin && (
            <button
              type="button"
              onClick={() => openMode("announcement")}
              className="inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-full border px-3.5 text-xs font-bold transition-colors"
              style={{
                backgroundColor: "var(--community-tint)",
                color: "var(--community-ink)",
                borderColor: "transparent",
              }}
            >
              <Megaphone className="h-3.5 w-3.5" />
              {t("communities.feed.newAnnouncement")}
            </button>
          )}
        </div>
      </div>
    );
  }

  const canSubmit =
    title.trim().length >= 2 &&
    (postType !== "poll" || pollOptions.filter((o) => o.trim().length > 0).length >= 2);

  return (
    <div className="space-y-3.5 rounded-2xl border border-[var(--border-strong)] bg-[var(--card)] p-4 shadow-[var(--shadow-card)]">
      <div className="flex items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-1.5">
          {(["thread", "poll", ...(canAdmin ? ["announcement"] : [])] as CommunityPostType[]).map(
            (mode) => {
              const active = postType === mode;
              return (
                <button
                  key={mode}
                  type="button"
                  onClick={() => setPostType(mode)}
                  className={cn(
                    "inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-full px-3 text-xs font-bold transition-colors",
                    active
                      ? "bg-[var(--stage)] text-[var(--stage-foreground)] dark:bg-[var(--primary)] dark:text-[var(--primary-foreground)]"
                      : "bg-[var(--secondary)] text-[var(--muted-foreground)] hover:text-[var(--foreground)]",
                  )}
                >
                  {mode === "thread" && <MessageSquare className="h-3.5 w-3.5" />}
                  {mode === "poll" && <BarChart3 className="h-3.5 w-3.5" />}
                  {mode === "announcement" && <Megaphone className="h-3.5 w-3.5" />}
                  {mode === "thread"
                    ? t("communities.feed.newThread")
                    : mode === "poll"
                      ? t("communities.feed.newPoll")
                      : t("communities.feed.newAnnouncement")}
                </button>
              );
            },
          )}
        </div>
        <button
          type="button"
          onClick={() => setExpanded(false)}
          className="flex h-7 w-7 cursor-pointer items-center justify-center rounded-full text-[var(--muted-foreground)] hover:bg-[var(--secondary)]"
          aria-label={t("common.cancel")}
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      <Input
        value={title}
        maxLength={160}
        onChange={(e) => setTitle(e.target.value)}
        placeholder={
          postType === "poll"
            ? t("communities.feed.pollQuestionPlaceholder")
            : t("communities.feed.titlePlaceholder")
        }
        className="font-bold"
      />

      <Textarea
        rows={3}
        maxLength={4000}
        value={body}
        onChange={(e) => setBody(e.target.value)}
        placeholder={t("communities.feed.bodyPlaceholder")}
      />

      {postType === "poll" ? (
        <div className="space-y-2.5 rounded-xl bg-[var(--background)] p-3.5">
          {pollOptions.map((opt, idx) => (
            <div key={idx} className="flex items-center gap-2">
              <Input
                value={opt}
                maxLength={120}
                placeholder={t("communities.feed.pollOptionPlaceholder", { index: idx + 1 })}
                onChange={(e) => {
                  const next = [...pollOptions];
                  next[idx] = e.target.value;
                  setPollOptions(next);
                }}
              />
              {pollOptions.length > 2 && (
                <button
                  type="button"
                  onClick={() => setPollOptions(pollOptions.filter((_, i) => i !== idx))}
                  className="flex h-9 w-9 shrink-0 cursor-pointer items-center justify-center rounded-lg text-[var(--muted-foreground)] hover:bg-[var(--secondary)]"
                >
                  <X className="h-4 w-4" />
                </button>
              )}
            </div>
          ))}
          {pollOptions.length < 8 && (
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="h-8 rounded-full text-xs"
              onClick={() => setPollOptions([...pollOptions, ""])}
            >
              <Plus className="h-3.5 w-3.5" />
              {t("communities.feed.addOption")}
            </Button>
          )}
          <div className="flex flex-wrap items-center gap-x-5 gap-y-2 pt-2 text-xs font-semibold text-[var(--foreground)]">
            <label className="inline-flex cursor-pointer items-center gap-2">
              <input
                type="checkbox"
                checked={allowMultiple}
                onChange={(e) => setAllowMultiple(e.target.checked)}
                className="h-4 w-4 accent-[var(--primary)]"
              />
              {t("communities.feed.allowMultiple")}
            </label>
            <label className="inline-flex cursor-pointer items-center gap-2">
              <input
                type="checkbox"
                checked={hideResultsUntilVote}
                onChange={(e) => setHideResultsUntilVote(e.target.checked)}
                className="h-4 w-4 accent-[var(--primary)]"
              />
              {t("communities.feed.hideResultsUntilVote")}
            </label>
            <label className="inline-flex items-center gap-2 text-[var(--muted-foreground)]">
              <span>{t("communities.feed.closesAt")}:</span>
              <input
                type="datetime-local"
                value={closesAt}
                onChange={(e) => setClosesAt(e.target.value)}
                className="rounded-lg border border-[var(--input)] bg-[var(--card)] px-2 py-1 text-xs text-[var(--foreground)]"
              />
            </label>
          </div>
        </div>
      ) : (
        <div className="space-y-2">
          {images.length > 0 && (
            <div className="flex flex-wrap gap-2">
              {images.map((url, idx) => (
                <ImageThumb
                  key={url}
                  url={url}
                  onRemove={() => setImages(images.filter((_, i) => i !== idx))}
                />
              ))}
            </div>
          )}
          <input
            ref={fileRef}
            type="file"
            accept="image/jpeg,image/png,image/webp"
            multiple
            className="hidden"
            onChange={(e) => {
              void handleUploadFiles(e.target.files);
              e.target.value = "";
            }}
          />
        </div>
      )}

      <div className="flex items-center justify-between gap-2 pt-1">
        <div>
          {postType !== "poll" && images.length < COMMUNITY_MAX_POST_IMAGES && (
            <Button
              type="button"
              variant="ghost"
              size="sm"
              className="rounded-full text-xs"
              disabled={uploading}
              onClick={() => fileRef.current?.click()}
            >
              <ImagePlus className="h-4 w-4" />
              {uploading ? t("common.uploadingPhoto") : t("communities.feed.addPhotos")}
            </Button>
          )}
        </div>
        <div className="flex items-center gap-2">
          <Button
            type="button"
            variant="ghost"
            size="sm"
            className="rounded-full"
            onClick={() => setExpanded(false)}
          >
            {t("common.cancel")}
          </Button>
          <Button
            type="button"
            size="sm"
            className="rounded-full px-5"
            disabled={!canSubmit || createMutation.isPending}
            onClick={() => createMutation.mutate()}
          >
            {createMutation.isPending ? t("communities.feed.publishing") : t("communities.feed.publish")}
          </Button>
        </div>
      </div>
    </div>
  );
}
