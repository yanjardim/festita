import * as React from "react";
import {
  BarChart3,
  CheckCircle2,
  Megaphone,
  MessageSquare,
  PackageCheck,
  Plus,
  Send,
  Trash2,
} from "lucide-react";
import type { EventDetailDto } from "@festita/shared";
import { formatShortDate, formatTime24, useFestitaLocale, useTranslation } from "@festita/i18n";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "./ui/tabs";
import { Card } from "./ui/card";
import { Button } from "./ui/button";
import { Input, Textarea } from "./ui/input";
import { Badge } from "./ui/badge";
import { getApiClient } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { UserAvatar } from "./UserAvatar";

export interface EventHubProps {
  event: EventDetailDto;
  onRefresh: () => void;
}

export function EventHub({ event, onRefresh }: EventHubProps) {
  const { t } = useTranslation();
  const { locale } = useFestitaLocale();
  const { user, toast } = useAuth();

  const [broadcastMsg, setBroadcastMsg] = React.useState("");
  const [pollQuestion, setPollQuestion] = React.useState("");
  const [pollOptionsText, setPollOptionsText] = React.useState("");
  const [showPollForm, setShowPollForm] = React.useState(false);

  const [itemLabel, setItemLabel] = React.useState("");
  const [itemQty, setItemQty] = React.useState("1");
  const [guestClaimName, setGuestClaimName] = React.useState("");

  const [commentBody, setCommentBody] = React.useState("");
  const [guestCommentName, setGuestCommentName] = React.useState("");

  React.useEffect(() => {
    if (typeof window === "undefined" || typeof EventSource === "undefined") return;
    const url = getApiClient().getEventStreamUrl(event.slug);
    const source = new EventSource(url);
    source.addEventListener("update", () => {
      onRefresh();
    });
    return () => {
      source.close();
    };
  }, [event.slug, onRefresh]);

  const postBroadcast = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!broadcastMsg.trim()) return;
    try {
      await getApiClient().addBroadcast(event.slug, broadcastMsg.trim(), true);
      setBroadcastMsg("");
      toast(t("eventDetail.updatePinnedToast"), "success");
      onRefresh();
    } catch (err) {
      toast(err instanceof Error ? err.message : t("common.tryAgain"), "error");
    }
  };

  const createPoll = async (e: React.FormEvent) => {
    e.preventDefault();
    const options = pollOptionsText
      .split("\n")
      .map((s) => s.trim())
      .filter(Boolean);
    if (!pollQuestion.trim() || options.length < 2) {
      toast(t("eventDetail.pollValidationToast"), "error");
      return;
    }
    try {
      await getApiClient().createPoll(event.slug, { question: pollQuestion.trim(), options });
      setPollQuestion("");
      setPollOptionsText("");
      setShowPollForm(false);
      toast(t("eventDetail.pollCreatedToast"), "success");
      onRefresh();
    } catch (err) {
      toast(err instanceof Error ? err.message : t("common.tryAgain"), "error");
    }
  };

  const vote = async (pollId: string, optionId: string) => {
    if (!user) {
      toast(t("eventDetail.signInToVoteToast"), "error");
      return;
    }
    try {
      await getApiClient().votePoll(event.slug, pollId, optionId);
      onRefresh();
    } catch (err) {
      toast(err instanceof Error ? err.message : t("common.tryAgain"), "error");
    }
  };

  const addBringItem = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!itemLabel.trim()) return;
    try {
      await getApiClient().addBringItem(event.slug, {
        label: itemLabel.trim(),
        quantity: itemQty.trim() || "1",
      });
      setItemLabel("");
      setItemQty("1");
      toast(t("eventDetail.bringAddedToast"), "success");
      onRefresh();
    } catch (err) {
      toast(err instanceof Error ? err.message : t("common.tryAgain"), "error");
    }
  };

  const claimItem = async (itemId: string) => {
    if (!user && !guestClaimName.trim()) {
      toast(t("eventDetail.enterNameToClaimToast"), "error");
      return;
    }
    try {
      await getApiClient().toggleClaimBringItem(
        event.slug,
        itemId,
        user ? undefined : guestClaimName.trim(),
      );
      toast(t("eventDetail.bringUpdatedToast"), "success");
      onRefresh();
    } catch (err) {
      toast(err instanceof Error ? err.message : t("common.tryAgain"), "error");
    }
  };

  const deleteBroadcast = async (broadcastId: string) => {
    try {
      await getApiClient().deleteBroadcast(event.slug, broadcastId);
      toast(t("manage.broadcastDeletedToast"), "success");
      onRefresh();
    } catch (err) {
      toast(err instanceof Error ? err.message : t("common.tryAgain"), "error");
    }
  };

  const deleteBringItem = async (itemId: string) => {
    try {
      await getApiClient().deleteBringItem(event.slug, itemId);
      toast(t("manage.bringDeletedToast"), "success");
      onRefresh();
    } catch (err) {
      toast(err instanceof Error ? err.message : t("common.tryAgain"), "error");
    }
  };

  const deletePoll = async (pollId: string) => {
    try {
      await getApiClient().deletePoll(event.slug, pollId);
      toast(t("manage.pollDeletedToast"), "success");
      onRefresh();
    } catch (err) {
      toast(err instanceof Error ? err.message : t("common.tryAgain"), "error");
    }
  };

  const deleteComment = async (commentId: string) => {
    try {
      await getApiClient().deleteComment(event.slug, commentId);
      toast(t("manage.commentDeletedToast"), "success");
      onRefresh();
    } catch (err) {
      toast(err instanceof Error ? err.message : t("common.tryAgain"), "error");
    }
  };

  const postComment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!commentBody.trim()) return;
    if (!user && !guestCommentName.trim()) {
      toast(t("eventDetail.enterNameToPostToast"), "error");
      return;
    }
    try {
      await getApiClient().addComment(
        event.slug,
        commentBody.trim(),
        user ? undefined : guestCommentName.trim(),
      );
      setCommentBody("");
      onRefresh();
    } catch (err) {
      toast(err instanceof Error ? err.message : t("common.tryAgain"), "error");
    }
  };

  return (
    <div className="space-y-6">
      {(event.broadcasts.length > 0 || event.canManage) && (
        <Card className="border-[var(--accent)]/40 bg-[var(--marigold-tint)]/55 p-4">
          <div className="flex items-center gap-2">
            <Megaphone className="h-4 w-4 text-[var(--primary)]" />
            <h2 className="font-display text-base font-bold text-[var(--foreground)]">
              {t("eventDetail.hostUpdates")}
            </h2>
          </div>

          <div className="mt-3 space-y-2.5">
            {event.broadcasts.map((bc) => (
              <div
                key={bc.id}
                className="flex items-start justify-between gap-2 rounded-[var(--radius-control)] border border-[var(--border)] bg-[var(--card)] p-3"
              >
                <div className="min-w-0 flex-1">
                  <p className="text-sm text-[var(--foreground)]">{bc.message}</p>
                  <div className="mt-2 flex flex-wrap items-center gap-x-2 text-xs text-[var(--muted-foreground)]">
                    <UserAvatar
                      name={bc.author.displayName}
                      avatarUrl={bc.author.avatarUrl}
                      size="xs"
                    />
                    <span className="font-semibold text-[var(--foreground)]">
                      {bc.author.displayName}
                    </span>
                    <span className="tabular-nums">
                      {t("common.atTime", {
                        date: formatShortDate(bc.createdAt, locale),
                        time: formatTime24(bc.createdAt, locale),
                      })}
                    </span>
                  </div>
                </div>
                {event.canManage && (
                  <button
                    type="button"
                    onClick={() => void deleteBroadcast(bc.id)}
                    aria-label={t("manage.deleteItemLabel")}
                    className="shrink-0 rounded-lg p-1.5 text-[var(--muted-foreground)] transition-colors hover:bg-[var(--secondary)] hover:text-[var(--destructive)] cursor-pointer"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                )}
              </div>
            ))}
            {event.broadcasts.length === 0 && (
              <p className="text-xs text-[var(--muted-foreground)]">
                {t("eventDetail.hostUpdatesEmpty")}
              </p>
            )}
          </div>

          {event.canManage && (
            <form onSubmit={postBroadcast} className="mt-3 flex min-w-0 gap-2">
              <Input
                placeholder={t("eventDetail.pinUpdatePlaceholder")}
                value={broadcastMsg}
                onChange={(e) => setBroadcastMsg(e.target.value)}
                className="min-w-0 flex-1"
              />
              <Button type="submit" size="sm" className="h-10 shrink-0 px-3.5 sm:px-4">
                {t("eventDetail.pinUpdateBtn")}
              </Button>
            </form>
          )}
        </Card>
      )}

      <Tabs defaultValue="bring">
        <TabsList className="w-full justify-start overflow-x-auto">
          <TabsTrigger value="bring">
            <PackageCheck className="h-4 w-4" />
            {t("eventDetail.bringTab", { count: event.bringItems.length })}
          </TabsTrigger>
          <TabsTrigger value="polls">
            <BarChart3 className="h-4 w-4" />
            {t("eventDetail.pollsTab", { count: event.polls.length })}
          </TabsTrigger>
          <TabsTrigger value="discussion">
            <MessageSquare className="h-4 w-4" />
            {t("eventDetail.discussionTab", { count: event.comments.length })}
          </TabsTrigger>
        </TabsList>

        <TabsContent value="bring" forceMount>
          <Card className="p-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="font-display text-base font-bold">{t("eventDetail.bringTitle")}</h2>
                <p className="text-xs text-[var(--muted-foreground)]">
                  {t("eventDetail.bringSub")}
                </p>
              </div>
              {!user && (
                <Input
                  placeholder={t("eventDetail.yourNameToClaim")}
                  value={guestClaimName}
                  onChange={(e) => setGuestClaimName(e.target.value)}
                  className="h-8 w-44 text-xs"
                />
              )}
            </div>

            <div className="mt-4 space-y-2">
              {event.bringItems.map((item) => {
                const isMine =
                  (user && item.claimedByUserId === user.id) ||
                  (!user && guestClaimName && item.claimedByName === guestClaimName);
                const claimed = Boolean(item.claimedByName);

                return (
                  <div
                    key={item.id}
                    className="flex items-center justify-between gap-3 rounded-[var(--radius-control)] border border-[var(--border)] bg-[var(--background)] px-3 py-2.5"
                  >
                    <div className="min-w-0">
                      <p className="text-sm font-semibold text-[var(--foreground)]">
                        {item.label}{" "}
                        <span className="font-normal text-[var(--muted-foreground)]">
                          ({item.quantity})
                        </span>
                      </p>
                      {claimed && (
                        <p className="mt-0.5 inline-flex items-center gap-1 text-xs font-medium text-[var(--going)]">
                          <CheckCircle2 className="h-3.5 w-3.5" />
                          {t("eventDetail.claimedBy", { name: item.claimedByName })}
                        </p>
                      )}
                    </div>

                    <div className="flex shrink-0 items-center gap-1.5">
                      <Button
                        size="sm"
                        variant={isMine ? "outline" : claimed ? "secondary" : "going"}
                        disabled={claimed && !isMine}
                        onClick={() => void claimItem(item.id)}
                        className="shrink-0 whitespace-nowrap"
                      >
                        {isMine
                          ? t("eventDetail.unclaim")
                          : claimed
                            ? t("eventDetail.claimed")
                            : t("eventDetail.claim")}
                      </Button>
                      {event.canManage && (
                        <button
                          type="button"
                          onClick={() => void deleteBringItem(item.id)}
                          aria-label={t("manage.deleteItemLabel")}
                          className="rounded-lg p-1.5 text-[var(--muted-foreground)] transition-colors hover:bg-[var(--secondary)] hover:text-[var(--destructive)] cursor-pointer"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}

              {event.bringItems.length === 0 && (
                <p className="py-4 text-center text-sm text-[var(--muted-foreground)]">
                  {t("eventDetail.bringEmpty")}
                </p>
              )}
            </div>

            {user && (
              <form onSubmit={addBringItem} className="mt-4 flex flex-col gap-2 sm:flex-row">
                <Input
                  placeholder={t("eventDetail.addBringPlaceholder")}
                  value={itemLabel}
                  onChange={(e) => setItemLabel(e.target.value)}
                  className="flex-1"
                />
                <Input
                  placeholder={t("create.qtyPlaceholder")}
                  value={itemQty}
                  onChange={(e) => setItemQty(e.target.value)}
                  className="sm:w-28"
                />
                <Button type="submit" variant="outline">
                  <Plus className="h-4 w-4" />
                  {t("eventDetail.addItemBtn")}
                </Button>
              </form>
            )}
          </Card>
        </TabsContent>

        <TabsContent value="polls" forceMount>
          <Card className="p-4">
            <div className="flex items-center justify-between gap-2">
              <div>
                <h2 className="font-display text-base font-bold">{t("eventDetail.pollsTitle")}</h2>
                <p className="text-xs text-[var(--muted-foreground)]">
                  {t("eventDetail.pollsSub")}
                </p>
              </div>
              {user && (
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => setShowPollForm((v) => !v)}
                >
                  <Plus className="h-3.5 w-3.5" />
                  {t("eventDetail.newPoll")}
                </Button>
              )}
            </div>

            {showPollForm && (
              <form
                onSubmit={createPoll}
                className="mt-4 space-y-2.5 rounded-[var(--radius-poster)] border border-[var(--border)] bg-[var(--background)] p-3"
              >
                <Input
                  placeholder={t("eventDetail.pollQuestionPlaceholder")}
                  value={pollQuestion}
                  onChange={(e) => setPollQuestion(e.target.value)}
                  required
                />
                <Textarea
                  placeholder={t("eventDetail.pollOptionsPlaceholder")}
                  value={pollOptionsText}
                  onChange={(e) => setPollOptionsText(e.target.value)}
                  rows={3}
                  required
                />
                <Button type="submit" size="sm">
                  {t("eventDetail.publishPoll")}
                </Button>
              </form>
            )}

            <div className="mt-4 space-y-4">
              {event.polls.map((poll) => (
                <div
                  key={poll.id}
                  className="rounded-[var(--radius-poster)] border border-[var(--border)] bg-[var(--background)] p-3.5"
                >
                  <div className="flex items-center justify-between gap-2">
                    <h3 className="font-display text-sm font-bold text-[var(--foreground)]">
                      {poll.question}
                    </h3>
                    <div className="flex shrink-0 items-center gap-1.5">
                      <Badge variant="default" className="tabular-nums">
                        {t("eventDetail.votes", { count: poll.totalVotes })}
                      </Badge>
                      {event.canManage && (
                        <button
                          type="button"
                          onClick={() => void deletePoll(poll.id)}
                          aria-label={t("manage.deleteItemLabel")}
                          className="rounded-lg p-1 text-[var(--muted-foreground)] transition-colors hover:bg-[var(--secondary)] hover:text-[var(--destructive)] cursor-pointer"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      )}
                    </div>
                  </div>
                  <div className="mt-3 space-y-2">
                    {poll.options.map((opt) => {
                      const pct =
                        poll.totalVotes > 0 ? Math.round((opt.voteCount / poll.totalVotes) * 100) : 0;
                      return (
                        <button
                          key={opt.id}
                          type="button"
                          onClick={() => void vote(poll.id, opt.id)}
                          className={`relative w-full overflow-hidden rounded-xl border px-3.5 py-2.5 text-left text-sm transition-colors cursor-pointer ${
                            opt.votedByMe
                              ? "border-[var(--primary)] bg-[var(--card)] font-semibold"
                              : "border-[var(--border)] bg-[var(--card)] hover:border-[var(--border-strong)]"
                          }`}
                        >
                          <div
                            className={`absolute inset-y-0 left-0 transition-all ${
                              opt.votedByMe ? "bg-[var(--accent)]/40" : "bg-[var(--secondary)]"
                            }`}
                            style={{ width: `${pct}%` }}
                          />
                          <div className="relative flex items-center justify-between gap-2">
                            <span>{opt.label}</span>
                            <span className="tabular-nums text-xs font-semibold text-[var(--muted-foreground)]">
                              {pct}% ({opt.voteCount})
                            </span>
                          </div>
                        </button>
                      );
                    })}
                  </div>
                </div>
              ))}

              {event.polls.length === 0 && (
                <p className="py-4 text-center text-sm text-[var(--muted-foreground)]">
                  {t("eventDetail.pollsEmpty")}
                </p>
              )}
            </div>
          </Card>
        </TabsContent>

        <TabsContent value="discussion" forceMount>
          <Card className="p-4">
            <h2 className="font-display text-base font-bold">
              {t("eventDetail.discussionTitle")}
            </h2>
            <form onSubmit={postComment} className="mt-3 space-y-2">
              {!user && (
                <Input
                  placeholder={t("attendance.yourName")}
                  value={guestCommentName}
                  onChange={(e) => setGuestCommentName(e.target.value)}
                />
              )}
              <div className="flex min-w-0 gap-2">
                <Input
                  placeholder={t("eventDetail.discussionPlaceholder")}
                  value={commentBody}
                  onChange={(e) => setCommentBody(e.target.value)}
                  className="min-w-0 flex-1"
                />
                <Button type="submit" size="sm" className="h-10 shrink-0 px-3.5 sm:px-4">
                  <Send className="h-4 w-4" />
                  {t("common.post")}
                </Button>
              </div>
            </form>

            <div className="mt-4 space-y-3">
              {event.comments.map((cm) => {
                const name = cm.author?.displayName ?? cm.guestName ?? t("common.guest");
                const canDeleteComment =
                  event.canManage || Boolean(user && cm.author?.id === user.id);
                return (
                  <div
                    key={cm.id}
                    className="flex gap-3 rounded-[var(--radius-control)] border border-[var(--border)] bg-[var(--background)] p-3"
                  >
                    <UserAvatar
                      name={name}
                      avatarUrl={cm.author?.avatarUrl}
                      size="lg"
                      tone="neutral"
                    />
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="text-sm font-semibold text-[var(--foreground)]">
                          {name}
                        </span>
                        <span className="tabular-nums text-xs text-[var(--muted-foreground)]">
                          {t("common.atTime", {
                            date: formatShortDate(cm.createdAt, locale),
                            time: formatTime24(cm.createdAt, locale),
                          })}
                        </span>
                      </div>
                      <p className="mt-1 text-sm text-[var(--foreground)]">{cm.body}</p>
                    </div>
                    {canDeleteComment && (
                      <button
                        type="button"
                        onClick={() => void deleteComment(cm.id)}
                        aria-label={t("manage.deleteItemLabel")}
                        className="shrink-0 self-start rounded-lg p-1.5 text-[var(--muted-foreground)] transition-colors hover:bg-[var(--secondary)] hover:text-[var(--destructive)] cursor-pointer"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    )}
                  </div>
                );
              })}

              {event.comments.length === 0 && (
                <p className="py-4 text-center text-sm text-[var(--muted-foreground)]">
                  {t("eventDetail.discussionEmpty")}
                </p>
              )}
            </div>
          </Card>
        </TabsContent>
      </Tabs>
    </div>
  );
}
