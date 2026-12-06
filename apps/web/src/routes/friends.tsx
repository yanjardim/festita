import * as React from "react";
import { createFileRoute, Link } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Check, Camera, Plus, Search, Trash2, UserPlus, Users, X } from "lucide-react";
import type { UserSummary } from "@festita/shared";
import { getApiClient } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { UserAvatar } from "@/components/UserAvatar";
import { Button } from "@/components/ui/button";
import { Card, TicketCard } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";

export const Route = createFileRoute("/friends")({
  component: FriendsPage,
});

function FriendsPage() {
  const { user, uploadAvatar, toast } = useAuth();
  const queryClient = useQueryClient();
  const avatarInputRef = React.useRef<HTMLInputElement | null>(null);
  const [uploadingAvatar, setUploadingAvatar] = React.useState(false);

  const handleAvatarUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    setUploadingAvatar(true);
    try {
      await uploadAvatar(file);
    } catch (err) {
      toast(err instanceof Error ? err.message : "Could not upload photo", "error");
    } finally {
      setUploadingAvatar(false);
    }
  };

  const [searchQ, setSearchQ] = React.useState("");
  const [searchResults, setSearchResults] = React.useState<UserSummary[]>([]);
  const [circleName, setCircleName] = React.useState("");
  const [selectedMemberIds, setSelectedMemberIds] = React.useState<string[]>([]);

  const friendsQuery = useQuery({
    queryKey: ["friends", user?.id],
    queryFn: () => getApiClient().listFriends(),
    enabled: Boolean(user),
  });

  const circlesQuery = useQuery({
    queryKey: ["circles", user?.id],
    queryFn: () => getApiClient().listCircles(),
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
    } catch {
      toast("Couldn't update request", "error");
    }
  };

  const createCircle = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!circleName.trim()) return;
    try {
      await getApiClient().createCircle({
        name: circleName.trim(),
        memberIds: selectedMemberIds,
      });
      setCircleName("");
      setSelectedMemberIds([]);
      toast("Friend circle saved", "success");
      await queryClient.invalidateQueries({ queryKey: ["circles"] });
    } catch (err) {
      toast(err instanceof Error ? err.message : "Couldn't create circle", "error");
    }
  };

  const deleteCircle = async (id: string) => {
    await getApiClient().deleteCircle(id);
    toast("Circle removed", "default");
    await queryClient.invalidateQueries({ queryKey: ["circles"] });
  };

  if (!user) {
    return (
      <div className="mx-auto max-w-lg px-4 py-16 text-center">
        <TicketCard className="p-8">
          <h1 className="font-display text-2xl font-extrabold">Friends & invite circles</h1>
          <p className="mt-2 text-sm text-[var(--muted-foreground)]">
            Save reusable Friend Circles like "Friday Crew" or "Run Club" so inviting 12 friends takes one tap.
          </p>
          <Button asChild className="mt-6 w-full">
            <Link to="/auth">Sign in</Link>
          </Button>
        </TicketCard>
      </div>
    );
  }

  const allFriendships = friendsQuery.data?.friends ?? [];
  const accepted = allFriendships.filter((f) => f.status === "accepted");
  const incoming = allFriendships.filter((f) => f.status === "pending" && f.direction === "incoming");
  const suggestions = friendsQuery.data?.suggestions ?? [];
  const circles = circlesQuery.data?.circles ?? [];

  return (
    <div>
      <section className="festita-stage border-b border-white/10">
        <div className="mx-auto flex max-w-5xl flex-wrap items-center justify-between gap-4 px-4 py-6 sm:px-6">
          <div>
            <h1 className="font-display text-3xl font-extrabold text-[var(--stage-foreground)]">
              Friends &amp; circles
            </h1>
            <p className="mt-1 text-sm text-[var(--stage-muted)]">
              See which friends are going nearby and invite whole crews in one tap.
            </p>
          </div>
          <div className="flex items-center gap-3 rounded-full border border-white/15 bg-white/8 p-1.5 pr-4">
            <UserAvatar
              name={user.displayName}
              avatarUrl={user.avatarUrl}
              size="lg"
              className="ring-2 ring-white/25"
            />
            <div className="min-w-0">
              <p className="truncate text-sm font-bold text-white">{user.displayName}</p>
              <p className="truncate text-xs text-white/70">@{user.handle}</p>
            </div>
            <input
              ref={avatarInputRef}
              type="file"
              accept="image/jpeg,image/png,image/webp"
              onChange={(e) => void handleAvatarUpload(e)}
              className="hidden"
            />
            <button
              type="button"
              disabled={uploadingAvatar}
              onClick={() => avatarInputRef.current?.click()}
              className="ml-1 inline-flex items-center gap-1.5 rounded-full bg-white/15 px-3 py-1.5 text-xs font-semibold text-white transition-colors hover:bg-white/25 cursor-pointer"
            >
              <Camera className="h-3.5 w-3.5" />
              {uploadingAvatar ? "Saving..." : "Change photo"}
            </button>
          </div>
        </div>
      </section>

      <div className="mx-auto max-w-5xl px-4 py-6 sm:px-6">
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        {/* Friends & Discovery */}
        <div className="space-y-5 lg:col-span-7">
          <Card className="p-4">
            <h2 className="font-display text-base font-bold">Find friends</h2>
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
                        <p className="truncate text-xs text-[var(--muted-foreground)]">@{u.handle}</p>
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

          {incoming.length > 0 && (
            <Card className="p-4">
              <h2 className="font-display text-base font-bold">Pending requests</h2>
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
                        <p className="truncate text-sm font-semibold">{req.friend.displayName}</p>
                        <p className="truncate text-xs text-[var(--muted-foreground)]">
                          @{req.friend.handle}
                        </p>
                      </div>
                    </div>
                    <div className="flex gap-1.5">
                      <Button size="sm" variant="going" onClick={() => void respond(req.id, "accept")}>
                        <Check className="h-3.5 w-3.5" />
                        Accept
                      </Button>
                      <Button size="sm" variant="secondary" onClick={() => void respond(req.id, "decline")}>
                        <X className="h-3.5 w-3.5" />
                      </Button>
                    </div>
                  </div>
                ))}
              </div>
            </Card>
          )}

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
                  Add a few friends so you see who's going on the map.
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

        {/* Friend Circles Manager */}
        <div className="space-y-4 lg:col-span-5">
          <TicketCard className="p-5">
            <h2 className="flex items-center gap-2 font-display text-lg font-bold">
              <Users className="h-5 w-5 text-[var(--primary)]" />
              Friend circles
            </h2>
            <p className="mt-1 text-xs text-[var(--muted-foreground)]">
              Group your go-to crews so inviting everyone to a new Festita takes a single tap.
            </p>

            <div className="mt-4 space-y-2.5">
              {circles.map((circle) => (
                <div
                  key={circle.id}
                  className="rounded-[var(--radius-control)] border border-[var(--border)] bg-[var(--background)] p-3"
                >
                  <div className="flex items-center justify-between">
                    <p className="font-display text-sm font-bold">{circle.name}</p>
                    <button
                      type="button"
                      onClick={() => void deleteCircle(circle.id)}
                      aria-label="Delete circle"
                      className="text-[var(--muted-foreground)] hover:text-[var(--destructive)] cursor-pointer"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </div>
                  <div className="mt-2 flex flex-wrap gap-1.5">
                    {circle.members.map((m) => (
                      <Badge
                        key={m.id}
                        variant="default"
                        className="inline-flex items-center gap-1.5 pl-1 pr-2.5 py-0.5 text-[11px]"
                      >
                        <UserAvatar name={m.displayName} avatarUrl={m.avatarUrl} size="xs" />
                        {m.displayName}
                      </Badge>
                    ))}
                    {circle.members.length === 0 && (
                      <span className="text-xs text-[var(--muted-foreground)]">No members yet</span>
                    )}
                  </div>
                </div>
              ))}
            </div>

            <form onSubmit={createCircle} className="mt-5 space-y-3 border-t border-[var(--border)] pt-4">
              <p className="text-xs font-bold">Create a new circle</p>
              <Input
                placeholder="e.g. Friday Crew, Running Club"
                value={circleName}
                onChange={(e) => setCircleName(e.target.value)}
                required
              />
              {accepted.length > 0 && (
                <div className="flex flex-wrap gap-1.5">
                  {accepted.map((f) => {
                    const active = selectedMemberIds.includes(f.friend.id);
                    return (
                      <button
                        key={f.id}
                        type="button"
                        onClick={() =>
                          setSelectedMemberIds((prev) =>
                            active
                              ? prev.filter((id) => id !== f.friend.id)
                              : [...prev, f.friend.id],
                          )
                        }
                        className={`inline-flex items-center gap-1.5 rounded-full border pl-1 pr-3 py-1 text-xs font-semibold transition-colors cursor-pointer ${
                          active
                            ? "border-[var(--going)] bg-[var(--going)] text-[var(--going-foreground)]"
                            : "border-[var(--border)] bg-[var(--card)] text-[var(--foreground)] hover:bg-[var(--secondary)]"
                        }`}
                      >
                        <UserAvatar
                          name={f.friend.displayName}
                          avatarUrl={f.friend.avatarUrl}
                          size="xs"
                        />
                        {f.friend.displayName}
                      </button>
                    );
                  })}
                </div>
              )}
              <Button type="submit" className="w-full">
                <Plus className="h-4 w-4" />
                Save circle
              </Button>
            </form>
          </TicketCard>
        </div>
      </div>
      </div>
    </div>
  );
}
