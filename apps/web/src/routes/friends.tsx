import * as React from "react";
import { createFileRoute, Link } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Check, Search, Settings, UserPlus, X } from "lucide-react";
import type { UserSummary } from "@festita/shared";
import { getApiClient } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { AvatarStack, UserAvatar } from "@/components/UserAvatar";
import { EventPosterArt } from "@/components/EventPosterArt";
import { Button } from "@/components/ui/button";
import { Card, TicketCard } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { formatEventDateShort, formatEventTime } from "@/lib/utils";

function formatFriendNames(friends: UserSummary[]): string {
  const names = friends.map((f) => f.displayName.split(" ")[0] ?? f.displayName);
  if (names.length === 0) return "";
  if (names.length === 1) return `${names[0]} is going`;
  if (names.length === 2) return `${names[0]} and ${names[1]} are going`;
  return `${names[0]}, ${names[1]} and ${names.length - 2} more are going`;
}

export const Route = createFileRoute("/friends")({
  component: FriendsPage,
});

function FriendsPage() {
  const { user, toast } = useAuth();
  const queryClient = useQueryClient();

  const [searchQ, setSearchQ] = React.useState("");
  const [searchResults, setSearchResults] = React.useState<UserSummary[]>([]);

  const friendsQuery = useQuery({
    queryKey: ["friends", user?.id],
    queryFn: () => getApiClient().listFriends(),
    enabled: Boolean(user),
  });

  const eventsQuery = useQuery({
    queryKey: ["friends-activity-events", user?.id],
    queryFn: () => getApiClient().discoverEvents({ time: "all", limit: 50 }),
    enabled: Boolean(user),
  });

  const runSearch = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!searchQ.trim()) return;
    try {
      const res = await getApiClient().searchUsers(searchQ.trim());
      setSearchResults(res.users);
    } catch {
      toast("Couldn't search users", "error");
    }
  };

  const addFriend = async (targetUserId: string) => {
    try {
      await getApiClient().sendFriendRequest({ targetUserId });
      toast("Friend request sent", "success");
      await queryClient.invalidateQueries({ queryKey: ["friends"] });
    } catch (err) {
      toast(err instanceof Error ? err.message : "Couldn't send request", "error");
    }
  };

  const respond = async (friendshipId: string, action: "accept" | "decline") => {
    try {
      await getApiClient().respondFriendRequest(friendshipId, action);
      toast(action === "accept" ? "Friend added" : "Request declined", "success");
      await queryClient.invalidateQueries({ queryKey: ["friends"] });
      await queryClient.invalidateQueries({ queryKey: ["friends-activity-events"] });
    } catch {
      toast("Couldn't update request", "error");
    }
  };

  if (!user) {
    return (
      <div className="bg-[var(--stage)] pb-4">
        <div className="mx-auto max-w-[1440px] px-0 sm:px-3 lg:px-4">
          <div className="festita-sheet mx-auto px-4 py-16 text-center">
            <TicketCard className="mx-auto max-w-md p-8">
              <h1 className="font-display text-2xl font-extrabold">Friends &amp; activity</h1>
              <p className="mt-2 text-sm text-[var(--muted-foreground)]">
                Sign in to see what gatherings your friends are attending and connect with people you know.
              </p>
              <Button asChild className="mt-6 w-full">
                <Link to="/auth">Sign in</Link>
              </Button>
            </TicketCard>
          </div>
        </div>
      </div>
    );
  }

  const allFriendships = friendsQuery.data?.friends ?? [];
  const accepted = allFriendships.filter((f) => f.status === "accepted");
  const incoming = allFriendships.filter(
    (f) => f.status === "pending" && f.direction === "incoming",
  );
  const suggestions = friendsQuery.data?.suggestions ?? [];
  const friendActivity = (eventsQuery.data?.events ?? []).filter(
    (e) => e.friendsGoing.length > 0,
  );

  return (
    <div className="bg-[var(--stage)] pb-4">
      <section className="festita-stage">
        <div className="mx-auto flex max-w-[1440px] flex-wrap items-center justify-between gap-4 px-4 py-6 sm:px-6">
          <div>
            <h1 className="font-display text-3xl font-extrabold text-[var(--stage-foreground)]">
              Friends &amp; activity
            </h1>
            <p className="mt-1 text-sm font-medium text-[var(--stage-muted)]">
              {accepted.length} {accepted.length === 1 ? "friend" : "friends"},{" "}
              {friendActivity.length} active {friendActivity.length === 1 ? "plan" : "plans"}
            </p>
          </div>

          <Link
            to="/profile"
            className="inline-flex items-center gap-2.5 rounded-full border border-white/16 bg-white/10 py-1.5 pl-1.5 pr-4 text-xs font-bold text-white transition-colors hover:bg-white/16"
          >
            <UserAvatar
              name={user.displayName}
              avatarUrl={user.avatarUrl}
              size="md"
              className="ring-1 ring-white/25"
            />
            <span>Profile &amp; settings</span>
            <Settings className="h-3.5 w-3.5 text-[var(--stage-muted)]" />
          </Link>
        </div>
      </section>

      <div className="mx-auto max-w-[1440px] px-0 sm:px-3 lg:px-4">
        <div className="festita-sheet px-4 py-6 shadow-[0_24px_60px_rgba(0,0,0,0.22)] sm:px-6">
          <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
            {/* Left: Live Friend Activity Feed */}
            <div className="space-y-5 lg:col-span-7">
              {incoming.length > 0 && (
                <Card className="p-4">
                  <h2 className="font-display text-base font-bold">Friend requests</h2>
                  <div className="mt-3 space-y-2">
                    {incoming.map((req) => (
                      <div
                        key={req.id}
                        className="flex items-center justify-between gap-2 rounded-[var(--radius-control)] bg-[var(--background)] p-2.5"
                      >
                        <div className="flex min-w-0 items-center gap-2.5">
                          <UserAvatar
                            name={req.friend.displayName}
                            avatarUrl={req.friend.avatarUrl}
                            size="lg"
                          />
                          <div className="min-w-0">
                            <p className="truncate text-sm font-semibold">
                              {req.friend.displayName}
                            </p>
                            <p className="truncate text-xs text-[var(--muted-foreground)]">
                              @{req.friend.handle}
                            </p>
                          </div>
                        </div>
                        <div className="flex gap-1.5">
                          <Button
                            size="sm"
                            variant="going"
                            onClick={() => void respond(req.id, "accept")}
                          >
                            <Check className="h-3.5 w-3.5" />
                            Accept
                          </Button>
                          <Button
                            size="sm"
                            variant="secondary"
                            onClick={() => void respond(req.id, "decline")}
                          >
                            <X className="h-3.5 w-3.5" />
                          </Button>
                        </div>
                      </div>
                    ))}
                  </div>
                </Card>
              )}

              <div className="space-y-3">
                <h2 className="font-display text-xl font-bold text-[var(--foreground)]">
                  What friends are up to
                </h2>

                {friendActivity.length === 0 ? (
                  <Card className="border-dashed p-8 text-center">
                    <p className="font-display text-base font-bold">No friend activity yet</p>
                    <p className="mt-1 text-sm text-[var(--muted-foreground)]">
                      When your friends mark Going on an event, their plans appear here.
                    </p>
                    <Button asChild size="sm" variant="outline" className="mt-4">
                      <Link to="/discover">Explore nearby events</Link>
                    </Button>
                  </Card>
                ) : (
                  friendActivity.map((evt) => (
                    <Link
                      key={evt.id}
                      to="/e/$slug"
                      params={{ slug: evt.slug }}
                      className="group block rounded-[var(--radius-poster)] border border-[var(--border)] bg-[var(--card)] p-4 shadow-[var(--shadow-card)] transition-colors hover:border-[var(--border-strong)]"
                    >
                      <div className="flex items-center gap-3">
                        <AvatarStack users={evt.friendsGoing} max={4} size="sm" />
                        <p className="text-sm font-bold text-[var(--foreground)]">
                          {formatFriendNames(evt.friendsGoing)}
                        </p>
                      </div>

                      <div className="mt-3 flex items-center gap-4 rounded-xl bg-[var(--background)] p-3">
                        <div className="h-20 w-24 shrink-0 overflow-hidden rounded-lg">
                          <EventPosterArt
                            coverUrl={evt.coverUrl}
                            coverPreset={evt.coverPreset}
                            title={evt.title}
                          />
                        </div>
                        <div className="min-w-0 flex-1">
                          <p className="tabular-nums text-xs font-bold text-[var(--primary)]">
                            {formatEventDateShort(evt.startsAt)} at {formatEventTime(evt.startsAt)}
                          </p>
                          <p className="truncate font-display text-base font-bold text-[var(--foreground)] group-hover:text-[var(--primary)]">
                            {evt.title}
                          </p>
                          {evt.description && (
                            <p className="mt-0.5 line-clamp-1 text-xs text-[var(--muted-foreground)]">
                              {evt.description}
                            </p>
                          )}
                          <p className="mt-1 truncate text-xs font-medium text-[var(--muted-foreground)]">
                            {evt.venueName}, {evt.neighborhood}
                          </p>
                        </div>
                      </div>
                    </Link>
                  ))
                )}
              </div>
            </div>

            {/* Right: Find People & Your Friends */}
            <div className="space-y-5 lg:col-span-5">
              <Card className="p-4">
                <h2 className="font-display text-base font-bold">Find people</h2>
                <form onSubmit={runSearch} className="mt-2.5 flex gap-2">
                  <div className="relative flex-1">
                    <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--muted-foreground)]" />
                    <Input
                      placeholder="Search by name or @handle..."
                      value={searchQ}
                      onChange={(e) => setSearchQ(e.target.value)}
                      className="rounded-full pl-9"
                    />
                  </div>
                  <Button type="submit" variant="outline">
                    Search
                  </Button>
                </form>

                {searchResults.length > 0 && (
                  <div className="mt-3 space-y-2">
                    {searchResults.map((u) => (
                      <div
                        key={u.id}
                        className="flex items-center justify-between gap-3 rounded-[var(--radius-control)] border border-[var(--border)] bg-[var(--background)] px-3 py-2"
                      >
                        <div className="flex min-w-0 items-center gap-2.5">
                          <UserAvatar name={u.displayName} avatarUrl={u.avatarUrl} size="lg" />
                          <div className="min-w-0">
                            <p className="truncate text-sm font-semibold">{u.displayName}</p>
                            <p className="truncate text-xs text-[var(--muted-foreground)]">
                              @{u.handle}
                            </p>
                          </div>
                        </div>
                        <Button size="sm" variant="outline" onClick={() => void addFriend(u.id)}>
                          <UserPlus className="h-3.5 w-3.5" />
                          Add
                        </Button>
                      </div>
                    ))}
                  </div>
                )}
              </Card>

              <Card className="p-4">
                <h2 className="font-display text-base font-bold">
                  Your friends ({accepted.length})
                </h2>
                <div className="mt-3 grid grid-cols-1 gap-2 sm:grid-cols-2">
                  {accepted.map((item) => (
                    <div
                      key={item.id}
                      className="flex items-center gap-3 rounded-[var(--radius-control)] border border-[var(--border)] bg-[var(--background)] p-3"
                    >
                      <UserAvatar
                        name={item.friend.displayName}
                        avatarUrl={item.friend.avatarUrl}
                        size="lg"
                      />
                      <div className="min-w-0">
                        <p className="truncate text-sm font-bold">{item.friend.displayName}</p>
                        <p className="truncate text-xs text-[var(--muted-foreground)]">
                          @{item.friend.handle}
                        </p>
                      </div>
                    </div>
                  ))}
                  {accepted.length === 0 && (
                    <p className="text-sm text-[var(--muted-foreground)]">
                      Add a few friends so you see who's going nearby.
                    </p>
                  )}
                </div>

                {suggestions.length > 0 && (
                  <div className="mt-5 border-t border-[var(--border)] pt-4">
                    <p className="mb-2 text-xs font-bold text-[var(--muted-foreground)]">
                      People on Festita
                    </p>
                    <div className="space-y-2">
                      {suggestions.map((s) => (
                        <div
                          key={s.id}
                          className="flex items-center justify-between gap-3 rounded-[var(--radius-control)] border border-[var(--border)] px-3 py-2"
                        >
                          <div className="flex min-w-0 items-center gap-2.5">
                            <UserAvatar name={s.displayName} avatarUrl={s.avatarUrl} size="lg" />
                            <div className="min-w-0">
                              <p className="truncate text-sm font-semibold">{s.displayName}</p>
                              <p className="truncate text-xs text-[var(--muted-foreground)]">
                                @{s.handle}
                              </p>
                            </div>
                          </div>
                          <Button size="sm" variant="outline" onClick={() => void addFriend(s.id)}>
                            <UserPlus className="h-3.5 w-3.5" />
                            Add
                          </Button>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </Card>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
