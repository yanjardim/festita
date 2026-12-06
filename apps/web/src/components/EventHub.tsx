import * as React from "react";
import {
  BarChart3,
  CheckCircle2,
  Megaphone,
  MessageSquare,
  PackageCheck,
  Plus,
  Send,
} from "lucide-react";
import type { EventDetailDto } from "@festita/shared";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "./ui/tabs";
import { Card } from "./ui/card";
import { Button } from "./ui/button";
import { Input, Textarea } from "./ui/input";
import { Badge } from "./ui/badge";
import { getApiClient } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { formatEventDateShort, formatEventTime } from "@/lib/utils";
import { UserAvatar } from "./UserAvatar";

export interface EventHubProps {
  event: EventDetailDto;
  onRefresh: () => void;
}

export function EventHub({ event, onRefresh }: EventHubProps) {
  const { user, toast } = useAuth();

  // Broadcast state
  const [broadcastMsg, setBroadcastMsg] = React.useState("");

  // Poll state
  const [pollQuestion, setPollQuestion] = React.useState("");
  const [pollOptionsText, setPollOptionsText] = React.useState("");
  const [showPollForm, setShowPollForm] = React.useState(false);

  // Bring list state
  const [itemLabel, setItemLabel] = React.useState("");
  const [itemQty, setItemQty] = React.useState("1");
  const [guestClaimName, setGuestClaimName] = React.useState("");

  // Comment state
  const [commentBody, setCommentBody] = React.useState("");
  const [guestCommentName, setGuestCommentName] = React.useState("");

  // Live SSE updates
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
      toast("Update pinned for guests", "success");
      onRefresh();
    } catch (err) {
      toast(err instanceof Error ? err.message : "Couldn't post update.", "error");
    }
  };

  const createPoll = async (e: React.FormEvent) => {
    e.preventDefault();
    const options = pollOptionsText
      .split("\n")
      .map((s) => s.trim())
      .filter(Boolean);
    if (!pollQuestion.trim() || options.length < 2) {
      toast("Add a question and at least 2 options (one per line).", "error");
      return;
    }
    try {
      await getApiClient().createPoll(event.slug, { question: pollQuestion.trim(), options });
      setPollQuestion("");
      setPollOptionsText("");
      setShowPollForm(false);
      toast("Poll created", "success");
      onRefresh();
    } catch (err) {
      toast(err instanceof Error ? err.message : "Couldn't create poll.", "error");
    }
  };

  const vote = async (pollId: string, optionId: string) => {
    if (!user) {
      toast("Sign in to vote in polls", "error");
      return;
    }
    try {
      await getApiClient().votePoll(event.slug, pollId, optionId);
      onRefresh();
    } catch (err) {
      toast(err instanceof Error ? err.message : "Couldn't record vote.", "error");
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
      toast("Added to bring list", "success");
      onRefresh();
    } catch (err) {
      toast(err instanceof Error ? err.message : "Couldn't add item.", "error");
    }
  };

  const claimItem = async (itemId: string) => {
    if (!user && !guestClaimName.trim()) {
      toast("Enter your name above to claim an item", "error");
      return;
    }
    try {
      await getApiClient().toggleClaimBringItem(
        event.slug,
        itemId,
        user ? undefined : guestClaimName.trim(),
      );
      toast("Bring list updated", "success");
      onRefresh();
    } catch (err) {
      toast(err instanceof Error ? err.message : "Couldn't update claim.", "error");
    }
  };

  const postComment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!commentBody.trim()) return;
    if (!user && !guestCommentName.trim()) {
      toast("Enter your name to post a message", "error");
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
      toast(err instanceof Error ? err.message : "Couldn't post comment.", "error");
    }
  };

  return (
    <div className="space-y-6">
      {/* Pinned Host Broadcasts — always visible so key logistics never get buried */}
      {(event.broadcasts.length > 0 || event.canManage) && (
        <Card className="border-[var(--accent)]/40 bg-[var(--marigold-tint)]/55 p-4">
          <div className="flex items-center gap-2">
            <Megaphone className="h-4 w-4 text-[var(--primary)]" />
            <h3 className="font-display text-base font-bold text-[var(--foreground)]">
              Host updates
            </h3>
          </div>

          <div className="mt-3 space-y-2.5">
            {event.broadcasts.map((bc) => (
              <div
                key={bc.id}
                className="rounded-[var(--radius-control)] border border-[var(--border)] bg-[var(--card)] p-3"
              >
                <p className="text-sm text-[var(--foreground)]">{bc.message}</p>
                <div className="mt-2 flex flex-wrap items-center gap-x-2 text-xs text-[var(--muted-foreground)]">
                  <UserAvatar
                    name={bc.author.displayName}
                    avatarUrl={bc.author.avatarUrl}
                    size="xs"
                  />
                  <span className="font-semibold text-[var(--foreground)]">{bc.author.displayName}</span>
                  <span className="tabular-nums">
                    {formatEventDateShort(bc.createdAt)} at {formatEventTime(bc.createdAt)}
                  </span>
                </div>
              </div>
            ))}
            {event.broadcasts.length === 0 && (
              <p className="text-xs text-[var(--muted-foreground)]">
                Pin logistics like weather changes or entrance tips here so guests see them right away.
              </p>
            )}
          </div>

          {event.canManage && (
            <form onSubmit={postBroadcast} className="mt-3 flex min-w-0 gap-2">
              <Input
                placeholder="Pin an update for all guests..."
                value={broadcastMsg}
                onChange={(e) => setBroadcastMsg(e.target.value)}
                className="min-w-0 flex-1"
              />
              <Button type="submit" size="sm" className="h-10 shrink-0 px-3.5 sm:px-4">
                Pin update
              </Button>
            </form>
          )}
        </Card>
      )}

      {/* Structured Event Hub Tabs */}
      <Tabs defaultValue="bring">
        <TabsList className="w-full justify-start overflow-x-auto">
          <TabsTrigger value="bring">
            <PackageCheck className="h-4 w-4" />
            Bring list ({event.bringItems.length})
          </TabsTrigger>
          <TabsTrigger value="polls">
            <BarChart3 className="h-4 w-4" />
            Polls ({event.polls.length})
          </TabsTrigger>
          <TabsTrigger value="discussion">
            <MessageSquare className="h-4 w-4" />
            Discussion ({event.comments.length})
          </TabsTrigger>
        </TabsList>

        {/* Potluck Bring List */}
        <TabsContent value="bring">
          <Card className="p-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="font-display text-base font-bold">Bring list</h3>
                <p className="text-xs text-[var(--muted-foreground)]">
                  Claim an item in one tap so three people don't bring chips and nobody brings ice.
                </p>
              </div>
              {!user && (
                <Input
                  placeholder="Your name to claim"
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
                          Claimed by {item.claimedByName}
                        </p>
                      )}
                    </div>

                    <Button
                      size="sm"
                      variant={isMine ? "outline" : claimed ? "secondary" : "going"}
                      disabled={claimed && !isMine}
                      onClick={() => void claimItem(item.id)}
                      className="shrink-0 whitespace-nowrap"
                    >
                      {isMine ? "Unclaim" : claimed ? "Claimed" : "Claim"}
                    </Button>
                  </div>
                );
              })}

              {event.bringItems.length === 0 && (
                <p className="py-4 text-center text-sm text-[var(--muted-foreground)]">
                  Nothing on the bring list yet.
                </p>
              )}
            </div>

            {user && (
              <form onSubmit={addBringItem} className="mt-4 flex flex-col gap-2 sm:flex-row">
                <Input
                  placeholder="Add item (e.g. Bags of ice)"
                  value={itemLabel}
                  onChange={(e) => setItemLabel(e.target.value)}
                  className="flex-1"
                />
                <Input
                  placeholder="Qty"
                  value={itemQty}
                  onChange={(e) => setItemQty(e.target.value)}
                  className="sm:w-28"
                />
                <Button type="submit" variant="outline">
                  <Plus className="h-4 w-4" />
                  Add item
                </Button>
              </form>
            )}
          </Card>
        </TabsContent>

        {/* Live Polls */}
        <TabsContent value="polls">
          <Card className="p-4">
            <div className="flex items-center justify-between gap-2">
              <div>
                <h3 className="font-display text-base font-bold">Quick polls</h3>
                <p className="text-xs text-[var(--muted-foreground)]">
                  Settle food, start times, or playlists without 40 chat replies.
                </p>
              </div>
              {user && (
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => setShowPollForm((v) => !v)}
                >
                  <Plus className="h-3.5 w-3.5" />
                  New poll
                </Button>
              )}
            </div>

            {showPollForm && (
              <form
                onSubmit={createPoll}
                className="mt-4 space-y-2.5 rounded-[var(--radius-poster)] border border-[var(--border)] bg-[var(--background)] p-3"
              >
                <Input
                  placeholder="Question (e.g. Pizza or tacos?)"
                  value={pollQuestion}
                  onChange={(e) => setPollQuestion(e.target.value)}
                  required
                />
                <Textarea
                  placeholder={"One option per line:\nSourdough pizza\nStreet tacos\nCheese board"}
                  value={pollOptionsText}
                  onChange={(e) => setPollOptionsText(e.target.value)}
                  rows={3}
                  required
                />
                <Button type="submit" size="sm">
                  Publish poll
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
                    <h4 className="font-display text-sm font-bold text-[var(--foreground)]">
                      {poll.question}
                    </h4>
                    <Badge variant="default" className="tabular-nums">
                      {poll.totalVotes} {poll.totalVotes === 1 ? "vote" : "votes"}
                    </Badge>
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
                  No polls yet. Create one to ask the group.
                </p>
              )}
            </div>
          </Card>
        </TabsContent>

        {/* Discussion Wall */}
        <TabsContent value="discussion">
          <Card className="p-4">
            <h3 className="font-display text-base font-bold">Discussion</h3>
            <form onSubmit={postComment} className="mt-3 space-y-2">
              {!user && (
                <Input
                  placeholder="Your name"
                  value={guestCommentName}
                  onChange={(e) => setGuestCommentName(e.target.value)}
                />
              )}
              <div className="flex min-w-0 gap-2">
                <Input
                  placeholder="Ask a question or drop a note..."
                  value={commentBody}
                  onChange={(e) => setCommentBody(e.target.value)}
                  className="min-w-0 flex-1"
                />
                <Button type="submit" size="sm" className="h-10 shrink-0 px-3.5 sm:px-4">
                  <Send className="h-4 w-4" />
                  Post
                </Button>
              </div>
            </form>

            <div className="mt-4 space-y-3">
              {event.comments.map((cm) => {
                const name = cm.author?.displayName ?? cm.guestName ?? "Guest";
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
                        <span className="text-sm font-semibold text-[var(--foreground)]">{name}</span>
                        <span className="tabular-nums text-xs text-[var(--muted-foreground)]">
                          {formatEventDateShort(cm.createdAt)} at {formatEventTime(cm.createdAt)}
                        </span>
                      </div>
                      <p className="mt-1 text-sm text-[var(--foreground)]">{cm.body}</p>
                    </div>
                  </div>
                );
              })}

              {event.comments.length === 0 && (
                <p className="py-4 text-center text-sm text-[var(--muted-foreground)]">
                  No messages yet. Say hi or ask about parking, drinks, or timing.
                </p>
              )}
            </div>
          </Card>
        </TabsContent>
      </Tabs>
    </div>
  );
}
