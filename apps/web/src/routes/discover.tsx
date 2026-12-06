import * as React from "react";
import { createFileRoute, Link } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Check, List, Map as MapIcon, Plus, Search, UserPlus, X } from "lucide-react";
import {
  EVENT_CATEGORIES,
  type EventCardDto,
  type EventCategory,
  type TimeFilter,
  type UserSummary,
} from "@festita/shared";
import { formatShortDate, formatTime24, useFestitaLocale, useTranslation } from "@festita/i18n";
import { getApiClient } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { EventCard } from "@/components/EventCard";
import { EventPosterArt } from "@/components/EventPosterArt";
import { DiscoveryMap } from "@/components/DiscoveryMap";
import { AvatarStack, UserAvatar } from "@/components/UserAvatar";
import type { MapBoundsPayload } from "@/components/ui/map";
import { Button } from "@/components/ui/button";
import { Card, TicketCard } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { cn, isHappeningTonight } from "@/lib/utils";

const TIME_FILTER_KEYS: TimeFilter[] = ["all", "tonight", "weekend", "week"];

export const Route = createFileRoute("/discover")({
  loader: async () => {
    try {
      const res = await getApiClient().discoverEvents({ time: "all", limit: 40 });
      return { initialEvents: res.events };
    } catch {
      return { initialEvents: [] as EventCardDto[] };
    }
  },
  component: DiscoverPage,
});

function DiscoverPage() {
  const { initialEvents } = Route.useLoaderData();
  const { t } = useTranslation();
  const { locale } = useFestitaLocale();
  const { user, toast } = useAuth();
  const queryClient = useQueryClient();

  const [view, setView] = React.useState<"nearby" | "friends">("nearby");
  const [searchText, setSearchText] = React.useState("");
  const [debouncedQuery, setDebouncedQuery] = React.useState("");
  const [timeFilter, setTimeFilter] = React.useState<TimeFilter>("all");
  const [category, setCategory] = React.useState<EventCategory | undefined>(undefined);
  const [bounds, setBounds] = React.useState<MapBoundsPayload | null>(null);
  const [userCoords, setUserCoords] = React.useState<{ latitude: number; longitude: number } | null>(
    null,
  );
  const [hoveredId, setHoveredId] = React.useState<string | null>(null);
  const [selectedEvent, setSelectedEvent] = React.useState<EventCardDto | null>(null);
  const [mobileMode, setMobileMode] = React.useState<"list" | "map">("list");

  const [friendSearchQ, setFriendSearchQ] = React.useState("");
  const [friendResults, setFriendResults] = React.useState<UserSummary[]>([]);

  React.useEffect(() => {
    const timer = setTimeout(() => setDebouncedQuery(searchText.trim()), 250);
    return () => clearTimeout(timer);
  }, [searchText]);

  const hasCustomFilters =
    Boolean(debouncedQuery) ||
    timeFilter !== "all" ||
    Boolean(category) ||
    Boolean(bounds) ||
    Boolean(userCoords);

  const { data, isFetching } = useQuery({
    queryKey: ["events", debouncedQuery, timeFilter, category, bounds, userCoords, user?.id],
    queryFn: () =>
      getApiClient().discoverEvents({
        q: debouncedQuery || undefined,
        time: timeFilter,
        category,
        north: bounds?.north,
        south: bounds?.south,
        east: bounds?.east,
        west: bounds?.west,
        lat: userCoords?.latitude,
        lng: userCoords?.longitude,
        limit: 50,
      }),
    initialData: !hasCustomFilters && !user ? { events: initialEvents } : undefined,
  });

  const friendsQuery = useQuery({
    queryKey: ["friends", user?.id],
    queryFn: () => getApiClient().listFriends(),
    enabled: Boolean(user),
  });

  const events = data?.events ?? initialEvents;
  const tonightCount = events.filter((e) => isHappeningTonight(e.startsAt)).length;
  const friendActivityEvents = events.filter((e) => e.friendsGoing.length > 0);

  const allFriendships = friendsQuery.data?.friends ?? [];
  const acceptedFriends = allFriendships.filter((f) => f.status === "accepted");
  const incomingRequests = allFriendships.filter(
    (f) => f.status === "pending" && f.direction === "incoming",
  );
  const suggestions = friendsQuery.data?.suggestions ?? [];

  const cityLabel = user?.homeCity || "São Paulo";
  const stageSummary =
    view === "nearby"
      ? tonightCount > 0
        ? t("discover.summaryNearbyTonight", {
            city: cityLabel,
            total: events.length,
            tonight: tonightCount,
          })
        : t("discover.summaryNearby", { city: cityLabel, total: events.length })
      : user
        ? t("discover.summaryFriends", {
            friends: acceptedFriends.length,
            plans: friendActivityEvents.length,
          })
        : t("discover.summaryFriendsSignedOut");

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

  const clearFilters = () => {
    setSearchText("");
    setDebouncedQuery("");
    setTimeFilter("all");
    setCategory(undefined);
    setBounds(null);
    setUserCoords(null);
  };

  const runFriendSearch = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!friendSearchQ.trim()) return;
    try {
      const res = await getApiClient().searchUsers(friendSearchQ.trim());
      setFriendResults(res.users);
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

  const respondFriend = async (id: string, action: "accept" | "decline") => {
    try {
      await getApiClient().respondFriendRequest(id, action);
      toast(
        action === "accept" ? t("discover.requestAccepted") : t("discover.requestDeclined"),
        "success",
      );
      await queryClient.invalidateQueries({ queryKey: ["friends"] });
      await queryClient.invalidateQueries({ queryKey: ["events"] });
    } catch {
      toast(t("discover.updateRequestError"), "error");
    }
  };

  return (
    <div className="bg-[var(--stage)] pb-4">
      <section className="festita-stage">
        <div className="mx-auto flex max-w-[1440px] flex-wrap items-center justify-between gap-4 px-4 py-5 sm:px-6 sm:py-6">
          <div>
            <h1 className="font-display text-3xl font-extrabold text-[var(--stage-foreground)]">
              {t("discover.title")}
            </h1>
            <p className="mt-1 text-sm font-medium text-[var(--stage-muted)]">
              {isFetching ? t("discover.updating") : stageSummary}
            </p>
          </div>

          <div className="flex items-center gap-3">
            <div className="inline-flex rounded-full border border-white/15 bg-white/10 p-1">
              <button
                type="button"
                onClick={() => setView("nearby")}
                className={cn(
                  "rounded-full px-4 py-1.5 text-xs font-bold transition-colors cursor-pointer",
                  view === "nearby"
                    ? "bg-[var(--background)] text-[var(--foreground)]"
                    : "text-[var(--stage-muted)] hover:text-white",
                )}
              >
                {t("discover.nearby")}
              </button>
              <button
                type="button"
                onClick={() => setView("friends")}
                className={cn(
                  "relative inline-flex items-center gap-1.5 rounded-full px-4 py-1.5 text-xs font-bold transition-colors cursor-pointer",
                  view === "friends"
                    ? "bg-[var(--background)] text-[var(--foreground)]"
                    : "text-[var(--stage-muted)] hover:text-white",
                )}
              >
                {t("discover.friends")}
                {incomingRequests.length > 0 && (
                  <span className="h-2 w-2 rounded-full bg-[#FFB800]" />
                )}
              </button>
            </div>
          </div>
        </div>
      </section>

      <div className="mx-auto max-w-[1440px] px-0 sm:px-3 lg:px-4">
        <div className="festita-sheet px-4 py-5 shadow-[0_24px_60px_rgba(0,0,0,0.22)] sm:px-6 sm:py-6">
          {view === "nearby" ? (
            <>
              <div className="flex flex-col gap-3 border-b border-[var(--border)] pb-4">
                <div className="flex flex-col gap-2.5 md:flex-row md:items-center md:justify-between">
                  <div className="flex items-center gap-2 md:w-full md:max-w-sm">
                    <div className="relative min-w-0 flex-1">
                      <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--muted-foreground)]" />
                      <Input
                        placeholder={t("discover.searchPlaceholder")}
                        value={searchText}
                        onChange={(e) => setSearchText(e.target.value)}
                        className="rounded-full pl-10 pr-9"
                      />
                      {searchText && (
                        <button
                          type="button"
                          aria-label={t("common.reset")}
                          onClick={() => setSearchText("")}
                          className="absolute right-3 top-1/2 -translate-y-1/2 rounded-full p-0.5 text-[var(--muted-foreground)] hover:text-[var(--foreground)] cursor-pointer"
                        >
                          <X className="h-3.5 w-3.5" />
                        </button>
                      )}
                    </div>

                    <div className="inline-flex shrink-0 rounded-full border border-[var(--border)] bg-[var(--secondary)] p-0.5 lg:hidden">
                      <button
                        type="button"
                        onClick={() => setMobileMode("list")}
                        className={cn(
                          "inline-flex items-center gap-1 rounded-full px-3 py-1.5 text-xs font-bold transition-colors cursor-pointer",
                          mobileMode === "list"
                            ? "bg-[var(--stage)] text-white"
                            : "text-[var(--foreground)]",
                        )}
                      >
                        <List className="h-3.5 w-3.5" />
                        {t("discover.list")}
                      </button>
                      <button
                        type="button"
                        onClick={() => setMobileMode("map")}
                        className={cn(
                          "inline-flex items-center gap-1 rounded-full px-3 py-1.5 text-xs font-bold transition-colors cursor-pointer",
                          mobileMode === "map"
                            ? "bg-[var(--stage)] text-white"
                            : "text-[var(--foreground)]",
                        )}
                      >
                        <MapIcon className="h-3.5 w-3.5" />
                        {t("discover.map")}
                      </button>
                    </div>
                  </div>

                  <div className="no-scrollbar flex flex-nowrap items-center gap-2 overflow-x-auto pb-0.5">
                    {TIME_FILTER_KEYS.map((tf) => {
                      const active = timeFilter === tf;
                      return (
                        <button
                          key={tf}
                          type="button"
                          onClick={() => setTimeFilter(tf)}
                          className={cn(
                            "shrink-0 whitespace-nowrap rounded-full px-3.5 py-1.5 text-xs font-bold transition-colors cursor-pointer",
                            active
                              ? "bg-[var(--accent)] text-[var(--accent-foreground)] shadow-xs"
                              : "border border-[var(--border)] bg-[var(--card)] text-[var(--foreground)] hover:bg-[var(--secondary)]",
                          )}
                        >
                          {t(`timeFilters.${tf}`)}
                        </button>
                      );
                    })}
                  </div>
                </div>

                <div className="no-scrollbar flex flex-nowrap items-center gap-1.5 overflow-x-auto pb-0.5">
                  <button
                    type="button"
                    onClick={() => setCategory(undefined)}
                    className={cn(
                      "shrink-0 whitespace-nowrap rounded-full px-3.5 py-1.5 text-xs font-semibold transition-colors cursor-pointer",
                      !category
                        ? "bg-[var(--stage)] text-[var(--stage-foreground)]"
                        : "bg-[var(--secondary)] text-[var(--foreground)] hover:bg-[var(--border)]/70",
                    )}
                  >
                    {t("categories.all")}
                  </button>
                  {EVENT_CATEGORIES.map((cat) => {
                    const active = category === cat;
                    return (
                      <button
                        key={cat}
                        type="button"
                        onClick={() => setCategory(active ? undefined : cat)}
                        className={cn(
                          "shrink-0 whitespace-nowrap rounded-full px-3.5 py-1.5 text-xs font-semibold transition-colors cursor-pointer",
                          active
                            ? "bg-[var(--primary)] text-[var(--primary-foreground)]"
                            : "bg-[var(--secondary)] text-[var(--foreground)] hover:bg-[var(--border)]/70",
                        )}
                      >
                        {t(`categories.${cat}`)}
                      </button>
                    );
                  })}
                  {hasCustomFilters && (
                    <button
                      type="button"
                      onClick={clearFilters}
                      className="ml-auto inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded-full px-3 py-1.5 text-xs font-semibold text-[var(--primary)] hover:bg-[var(--fiesta-tint)] cursor-pointer"
                    >
                      <X className="h-3.5 w-3.5" />
                      {t("common.reset")}
                    </button>
                  )}
                </div>
              </div>

              <div className="mt-6 grid grid-cols-1 gap-6 lg:grid-cols-12">
                <section
                  className={cn(
                    "space-y-4 lg:col-span-7",
                    mobileMode === "map" ? "hidden lg:block" : "block",
                  )}
                >
                  <div className="flex items-center justify-between">
                    <h2 className="font-display text-xl font-bold text-[var(--foreground)]">
                      {hasCustomFilters ? t("discover.matchingEvents") : t("discover.upcomingEvents")}
                    </h2>
                    {bounds && (
                      <button
                        type="button"
                        onClick={() => setBounds(null)}
                        className="text-xs font-semibold text-[var(--primary)] hover:underline cursor-pointer"
                      >
                        {t("discover.showFullCity")}
                      </button>
                    )}
                  </div>

                  {events.length === 0 ? (
                    <div className="rounded-[var(--radius-ticket)] border border-dashed border-[var(--border-strong)] bg-[var(--card)] p-10 text-center">
                      <h3 className="font-display text-xl font-bold text-[var(--foreground)]">
                        {t("discover.emptyTitle")}
                      </h3>
                      <p className="mx-auto mt-1.5 max-w-md text-sm text-[var(--muted-foreground)]">
                        {t("discover.emptySub")}
                      </p>
                      <div className="mt-5 flex flex-wrap justify-center gap-2">
                        {hasCustomFilters && (
                          <Button variant="outline" onClick={clearFilters}>
                            {t("common.clearFilters")}
                          </Button>
                        )}
                        <Button asChild>
                          <Link to="/create">
                            <Plus className="h-4 w-4" />
                            {t("common.createEvent")}
                          </Link>
                        </Button>
                      </div>
                    </div>
                  ) : (
                    <div className="grid grid-cols-1 gap-3.5">
                      {events.map((evt) => (
                        <EventCard
                          key={evt.id}
                          event={evt}
                          isHighlighted={hoveredId === evt.id || selectedEvent?.id === evt.id}
                          onHover={setHoveredId}
                        />
                      ))}
                    </div>
                  )}
                </section>

                <aside
                  className={cn(
                    "lg:col-span-5",
                    mobileMode === "list" ? "hidden lg:block" : "block",
                  )}
                >
                  <div className="h-[62dvh] min-h-[400px] lg:sticky lg:top-20 lg:h-[calc(100vh-6.5rem)]">
                    <DiscoveryMap
                      events={events}
                      hoveredEventId={hoveredId}
                      selectedEvent={selectedEvent}
                      onSelectEvent={setSelectedEvent}
                      onSearchArea={(b) => setBounds(b)}
                      onLocateUser={(coords) => {
                        setBounds(null);
                        setUserCoords(coords);
                      }}
                    />
                  </div>
                </aside>
              </div>
            </>
          ) : !user ? (
            <div className="mx-auto max-w-md py-12 text-center">
              <TicketCard className="p-8">
                <h2 className="font-display text-2xl font-extrabold">
                  {t("discover.friendsSignInTitle")}
                </h2>
                <p className="mt-2 text-sm text-[var(--muted-foreground)]">
                  {t("discover.friendsSignInSub")}
                </p>
                <Button asChild className="mt-6 w-full">
                  <Link to="/auth">{t("common.signIn")}</Link>
                </Button>
              </TicketCard>
            </div>
          ) : (
            <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
              <div className="space-y-4 lg:col-span-7">
                <h2 className="font-display text-xl font-bold text-[var(--foreground)]">
                  {t("discover.friendActivity")}
                </h2>

                {friendActivityEvents.length === 0 ? (
                  <Card className="p-8 text-center">
                    <p className="font-display text-base font-bold">
                      {t("discover.noFriendActivityTitle")}
                    </p>
                    <p className="mt-1 text-sm text-[var(--muted-foreground)]">
                      {t("discover.noFriendActivitySub")}
                    </p>
                  </Card>
                ) : (
                  <div className="space-y-3">
                    {friendActivityEvents.map((evt) => (
                      <Link
                        key={evt.id}
                        to="/e/$slug"
                        params={{ slug: evt.slug }}
                        className="group block rounded-[var(--radius-poster)] border border-[var(--border)] bg-[var(--card)] p-4 transition-colors hover:border-[var(--border-strong)]"
                      >
                        <div className="flex items-center gap-3">
                          <AvatarStack users={evt.friendsGoing} max={4} size="sm" />
                          <p className="text-sm font-bold text-[var(--foreground)]">
                            {formatFriendNames(evt.friendsGoing)}
                          </p>
                        </div>

                        <div className="mt-3 flex items-center gap-3.5 rounded-xl bg-[var(--background)] p-2.5">
                          <div className="h-16 w-20 shrink-0 overflow-hidden rounded-lg">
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
                            <p className="truncate text-xs text-[var(--muted-foreground)]">
                              {evt.venueName}, {evt.neighborhood}
                            </p>
                          </div>
                        </div>
                      </Link>
                    ))}
                  </div>
                )}
              </div>

              <div className="space-y-4 lg:col-span-5">
                {incomingRequests.length > 0 && (
                  <Card className="p-4">
                    <h3 className="font-display text-base font-bold">
                      {t("discover.friendRequests")}
                    </h3>
                    <div className="mt-3 space-y-2">
                      {incomingRequests.map((req) => (
                        <div
                          key={req.id}
                          className="flex items-center justify-between gap-2 rounded-xl bg-[var(--background)] p-2.5"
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
                              onClick={() => void respondFriend(req.id, "accept")}
                            >
                              <Check className="h-3.5 w-3.5" />
                            </Button>
                            <Button
                              size="sm"
                              variant="secondary"
                              onClick={() => void respondFriend(req.id, "decline")}
                            >
                              <X className="h-3.5 w-3.5" />
                            </Button>
                          </div>
                        </div>
                      ))}
                    </div>
                  </Card>
                )}

                <Card className="p-4">
                  <h3 className="font-display text-base font-bold">
                    {t("discover.yourFriends", { count: acceptedFriends.length })}
                  </h3>
                  <div className="mt-3 grid grid-cols-2 gap-2">
                    {acceptedFriends.map((item) => (
                      <div
                        key={item.id}
                        className="flex items-center gap-2.5 rounded-xl border border-[var(--border)] bg-[var(--background)] p-2.5"
                      >
                        <UserAvatar
                          name={item.friend.displayName}
                          avatarUrl={item.friend.avatarUrl}
                          size="lg"
                        />
                        <div className="min-w-0">
                          <p className="truncate text-xs font-bold">{item.friend.displayName}</p>
                          <p className="truncate text-[11px] text-[var(--muted-foreground)]">
                            @{item.friend.handle}
                          </p>
                        </div>
                      </div>
                    ))}
                  </div>
                </Card>

                <Card className="p-4">
                  <h3 className="font-display text-base font-bold">{t("discover.findPeople")}</h3>
                  <form onSubmit={runFriendSearch} className="mt-2.5 flex gap-2">
                    <Input
                      placeholder={t("discover.findPeoplePlaceholder")}
                      value={friendSearchQ}
                      onChange={(e) => setFriendSearchQ(e.target.value)}
                      className="rounded-full"
                    />
                    <Button type="submit" variant="outline" size="sm">
                      {t("common.search")}
                    </Button>
                  </form>

                  {friendResults.length > 0 && (
                    <div className="mt-3 space-y-2">
                      {friendResults.map((p) => (
                        <div
                          key={p.id}
                          className="flex items-center justify-between gap-2 rounded-xl border border-[var(--border)] bg-[var(--background)] p-2.5"
                        >
                          <div className="flex min-w-0 items-center gap-2.5">
                            <UserAvatar name={p.displayName} avatarUrl={p.avatarUrl} size="md" />
                            <div className="min-w-0">
                              <p className="truncate text-xs font-bold">{p.displayName}</p>
                              <p className="truncate text-[11px] text-[var(--muted-foreground)]">
                                @{p.handle}
                              </p>
                            </div>
                          </div>
                          <Button size="sm" variant="outline" onClick={() => void addFriend(p.id)}>
                            <UserPlus className="h-3.5 w-3.5" />
                            {t("common.add")}
                          </Button>
                        </div>
                      ))}
                    </div>
                  )}

                  {suggestions.length > 0 && (
                    <div className="mt-4 space-y-2 border-t border-[var(--border)] pt-3">
                      <p className="text-xs font-bold text-[var(--muted-foreground)]">
                        {t("discover.peopleOnFestita")}
                      </p>
                      {suggestions.map((s) => (
                        <div
                          key={s.id}
                          className="flex items-center justify-between gap-2 rounded-xl border border-[var(--border)] p-2.5"
                        >
                          <div className="flex min-w-0 items-center gap-2.5">
                            <UserAvatar name={s.displayName} avatarUrl={s.avatarUrl} size="md" />
                            <div className="min-w-0">
                              <p className="truncate text-xs font-bold">{s.displayName}</p>
                              <p className="truncate text-[11px] text-[var(--muted-foreground)]">
                                @{s.handle}
                              </p>
                            </div>
                          </div>
                          <Button size="sm" variant="outline" onClick={() => void addFriend(s.id)}>
                            <UserPlus className="h-3.5 w-3.5" />
                            {t("common.add")}
                          </Button>
                        </div>
                      ))}
                    </div>
                  )}
                </Card>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
