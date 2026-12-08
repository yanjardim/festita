import * as React from "react";
import { createFileRoute, Link } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Check, Search, Settings, UserPlus, X } from "lucide-react";
import { resolveEventDistanceKm, type UserSummary } from "@festita/shared";
import {
  formatEventDistance,
  formatShortDate,
  formatTime24,
  useFestitaLocale,
  useTranslation,
} from "@festita/i18n";
import { getApiClient } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { RequireAuth } from "@/components/RequireAuth";
import { useUserLocation } from "@/lib/location";
import { DistancePill } from "@/components/DistancePill";
import { AvatarStack, UserAvatar } from "@/components/UserAvatar";
import { SafetyMenuButton } from "@/components/safety/SafetyMenuButton";
import { EventPosterArt } from "@/components/EventPosterArt";
import { Button } from "@/components/ui/button";
import { Card, TicketCard } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { buildSeoHead } from "@/lib/seo";

export const Route = createFileRoute("/friends")({
  head: () =>
    buildSeoHead({
      title: "Amigos — Festita",
      description: "Veja seus amigos no Festita e descubra os eventos que eles vão.",
      noindex: true,
      nofollow: true,
      omitCanonical: true,
    }),
  component: () => (
    <RequireAuth>
      <FriendsPage />
    </RequireAuth>
  ),
});

function FriendsPage() {
  const { t } = useTranslation();
  const { locale } = useFestitaLocale();
  const { user, toast } = useAuth();
  const {
    coords: userCoords,
    unit: distanceUnit,
    isApproximate: distanceIsApproximate,
  } = useUserLocation();
  const queryClient = useQueryClient();

  const [searchQ, setSearchQ] = React.useState("");
  const [searchResults, setSearchResults] = React.useState<UserSummary[]>([]);
  // Report or block someone from any list; blocking drops them from every list here.
  const personMenu = (person: UserSummary) => (
    <SafetyMenuButton
      target={{ type: "user", id: person.id, person }}
      blockPerson={person}
      onBlocked={(blocked) => {
        setSearchResults((list) => list.filter((u) => u.id !== blocked.id));
        void queryClient.invalidateQueries({ queryKey: ["friends"] });
      }}
    />
  );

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

  const formatFriendNames = (friends: UserSummary[]) => {
    const names = friends.map((f) => f.displayName.split(" ")[0] ?? f.displayName);
    if (names.length === 0) return "";
    if (names.length === 1) return t("discover.friendGoingOne", { first: names[0] });
    if (names.length === 2)
      return t("discover.friendGoingTwo", { first: names[0], second: names[1] });
    return t("discover.friendGoingMany", {
      first: names[0],
      second: names[1],
      rest: names.length - 2,
    });
  };

  const runSearch = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!searchQ.trim()) return;
    try {
      const res = await getApiClient().searchUsers(searchQ.trim());
      setSearchResults(res.users);
    } catch {
      toast(t("discover.searchError"), "error");
    }
  };

  const addFriend = async (targetUserId: string) => {
    try {
      await getApiClient().sendFriendRequest({ targetUserId });
      toast(t("discover.requestSentTitle"), "success");
      await queryClient.invalidateQueries({ queryKey: ["friends"] });
    } catch (err) {
      toast(err instanceof Error ? err.message : t("discover.requestError"), "error");
    }
  };

  const respond = async (friendshipId: string, action: "accept" | "decline") => {
    try {
      await getApiClient().respondFriendRequest(friendshipId, action);
      toast(
        action === "accept" ? t("discover.requestAccepted") : t("discover.requestDeclined"),
        "success",
      );
      await queryClient.invalidateQueries({ queryKey: ["friends"] });
      await queryClient.invalidateQueries({ queryKey: ["friends-activity-events"] });
    } catch {
      toast(t("discover.updateRequestError"), "error");
    }
  };

  if (!user) {
    return (
      <div className="bg-[var(--background)] px-4 py-16 text-center sm:px-6">
        <TicketCard className="mx-auto max-w-md p-8">
          <h1 className="font-display text-2xl font-extrabold">
            {t("discover.friendsSignInTitle")}
          </h1>
          <p className="mt-2 text-sm text-[var(--muted-foreground)]">
            {t("discover.friendsSignInSub")}
          </p>
          <Button asChild className="mt-6 w-full">
            <Link to="/auth">{t("common.signIn")}</Link>
          </Button>
        </TicketCard>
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
    <div className="bg-[var(--background)] pb-12">
      <header className="border-b border-[var(--border)]">
        <div className="mx-auto flex max-w-[1440px] flex-wrap items-end justify-between gap-4 px-4 pb-6 pt-7 sm:px-6 sm:pt-8">
          <div>
            <h1 className="font-display text-2xl font-extrabold tracking-tight text-[var(--foreground)] sm:text-3xl">
              {t("common.friends")}
            </h1>
            <p className="mt-1 text-sm font-medium text-[var(--muted-foreground)]">
              {t("discover.summaryFriends", {
                friends: accepted.length,
                plans: friendActivity.length,
              })}
            </p>
          </div>

          <Link
            to="/profile"
            className="inline-flex items-center gap-2.5 rounded-full border border-[var(--border)] bg-[var(--card)] py-1.5 pl-1.5 pr-4 text-xs font-bold text-[var(--foreground)] shadow-xs transition-colors hover:border-[var(--border-strong)] hover:bg-[var(--secondary)]"
          >
            <UserAvatar
              name={user.displayName}
              avatarUrl={user.avatarUrl}
              size="md"
              className="ring-1 ring-[var(--border)]"
            />
            <span>{t("common.profileAndSettings")}</span>
            <Settings className="h-3.5 w-3.5 text-[var(--muted-foreground)]" />
          </Link>
        </div>
      </header>

      <div className="mx-auto max-w-[1440px] px-4 pt-6 sm:px-6">
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
            <div className="space-y-5 lg:col-span-7">
              {incoming.length > 0 && (
                <Card className="p-4">
                  <h2 className="font-display text-base font-bold">
                    {t("discover.friendRequests")}
                  </h2>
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
                        <div className="flex items-center gap-1.5">
                          {personMenu(req.friend)}
                          <Button
                            size="sm"
                            variant="going"
                            onClick={() => void respond(req.id, "accept")}
                          >
                            <Check className="h-3.5 w-3.5" />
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
                  {t("discover.whatFriendsAreUpTo")}
                </h2>

                {friendActivity.length === 0 ? (
                  <Card className="border-dashed p-8 text-center">
                    <p className="font-display text-base font-bold">
                      {t("discover.noFriendActivityTitle")}
                    </p>
                    <p className="mt-1 text-sm text-[var(--muted-foreground)]">
                      {t("discover.noFriendActivitySub")}
                    </p>
                    <Button asChild size="sm" variant="outline" className="mt-4">
                      <Link to="/discover">{t("landing.exploreCta")}</Link>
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
                            {t("common.atTime", {
                              date: formatShortDate(evt.startsAt, locale),
                              time: formatTime24(evt.startsAt, locale),
                            })}
                          </p>
                          <p className="truncate font-display text-base font-bold text-[var(--foreground)] group-hover:text-[var(--primary)]">
                            {evt.title}
                          </p>
                          {evt.description && (
                            <p className="mt-0.5 line-clamp-1 text-xs text-[var(--muted-foreground)]">
                              {evt.description}
                            </p>
                          )}
                          <div className="mt-1 flex flex-wrap items-center justify-between gap-2">
                            <p className="min-w-0 truncate text-xs font-medium text-[var(--muted-foreground)]">
                              {evt.venueName}, {evt.neighborhood}
                            </p>
                            {(() => {
                              const label = formatEventDistance(
                                resolveEventDistanceKm(evt, userCoords),
                                { unit: distanceUnit, locale, style: "away", approximate: distanceIsApproximate },
                              );
                              return label ? <DistancePill label={label} /> : null;
                            })()}
                          </div>
                        </div>
                      </div>
                    </Link>
                  ))
                )}
              </div>
            </div>

            <div className="space-y-5 lg:col-span-5">
              <Card className="p-4">
                <h2 className="font-display text-base font-bold">{t("discover.findPeople")}</h2>
                <form onSubmit={runSearch} className="mt-2.5 flex min-w-0 gap-2">
                  <div className="relative min-w-0 flex-1">
                    <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--muted-foreground)]" />
                    <Input
                      placeholder={t("discover.findPeoplePlaceholder")}
                      value={searchQ}
                      onChange={(e) => setSearchQ(e.target.value)}
                      className="rounded-full pl-9"
                    />
                  </div>
                  <Button type="submit" variant="outline" className="shrink-0">
                    {t("common.search")}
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
                        <div className="flex shrink-0 items-center gap-1.5">
                          {personMenu(u)}
                          <Button size="sm" variant="outline" onClick={() => void addFriend(u.id)}>
                            <UserPlus className="h-3.5 w-3.5" />
                            {t("common.add")}
                          </Button>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </Card>

              <Card className="p-4">
                <h2 className="font-display text-base font-bold">
                  {t("discover.yourFriends", { count: accepted.length })}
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
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-sm font-bold">{item.friend.displayName}</p>
                        <p className="truncate text-xs text-[var(--muted-foreground)]">
                          @{item.friend.handle}
                        </p>
                      </div>
                      {personMenu(item.friend)}
                    </div>
                  ))}
                  {accepted.length === 0 && (
                    <p className="text-sm text-[var(--muted-foreground)]">
                      {t("discover.noFriendsYet")}
                    </p>
                  )}
                </div>

                {suggestions.length > 0 && (
                  <div className="mt-5 border-t border-[var(--border)] pt-4">
                    <p className="mb-2 text-xs font-bold text-[var(--muted-foreground)]">
                      {t("discover.peopleOnFestita")}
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
                          <div className="flex shrink-0 items-center gap-1.5">
                            {personMenu(s)}
                            <Button size="sm" variant="outline" onClick={() => void addFriend(s.id)}>
                              <UserPlus className="h-3.5 w-3.5" />
                              {t("common.add")}
                            </Button>
                          </div>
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
  );
}
