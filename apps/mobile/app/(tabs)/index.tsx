import * as React from "react";
import {
  Alert,
  FlatList,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { useRouter } from "expo-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Check, MapPin, Megaphone, Search, Sparkles, UserPlus, X } from "lucide-react-native";
import {
  DISCOVERY_SORTS,
  EVENT_CATEGORIES,
  dateKeysToIsoBounds,
  resolveEventDistanceKm,
  type DiscoverySort,
  type EventCardDto,
  type EventCategory,
  type MatchReasonCode,
  type TimeFilter,
  type UserSummary,
  formatMoneyCents,
} from "@festita/shared";
import { festitaColors, festitaRadii } from "@festita/design-tokens";
import {
  formatEventDistance,
  formatShortDate,
  formatTime24,
  normalizeLocale,
  useTranslation,
} from "@festita/i18n";
import { mobileApi, useMobileAuth } from "@/lib/auth";
import { useDiscoverySearch } from "@/lib/discovery-search";
import {
  trackMobileCategoryFilter,
  trackMobileEventClick,
  trackMobileEventSignal,
  trackMobileImpressions,
} from "@/lib/signals";
import { useMobileLocation } from "@/lib/user-location";
import {
  DiscoverySearchModal,
  DiscoverySearchTrigger,
} from "@/components/ui/DiscoverySearchSheet";
import { DistancePill } from "@/components/ui/DistancePill";
import { MobileLocationHeaderPill } from "@/components/ui/HomeLocationPicker";
import { Badge, Input, TicketCard } from "@/components/ui/card";
import { KeyboardFormScrollView } from "@/components/ui/keyboard";
import { Button } from "@/components/ui/button";
import { EventPosterArt, FestitaWordmark } from "@/components/ui/FestitaMark";
import { AvatarStack, UserAvatar } from "@/components/ui/UserAvatar";

const C = festitaColors.light;

const TIME_VALUES: TimeFilter[] = ["all", "tonight", "weekend", "week"];

const SORT_LABELS: Record<DiscoverySort, string> = {
  recommended: "discovery.sortRecommended",
  soonest: "discovery.sortSoonest",
  nearby: "discovery.sortNearby",
  popular: "discovery.sortPopular",
};

const MATCH_REASON_KEYS: Record<MatchReasonCode, string> = {
  promoted: "discovery.reasonPromoted",
  friends_going: "discovery.reasonFriendsGoing",
  matches_interest: "discovery.reasonMatchesInterest",
  in_your_neighborhood: "discovery.reasonInYourNeighborhood",
  near_you: "discovery.reasonNearYou",
  happening_soon: "discovery.reasonHappeningSoon",
  trending: "discovery.reasonTrending",
  hosted_by_friend: "discovery.reasonHostedByFriend",
};

function isTonight(iso: string): boolean {
  const now = new Date();
  const target = new Date(iso);
  return (
    target.getFullYear() === now.getFullYear() &&
    target.getMonth() === now.getMonth() &&
    target.getDate() === now.getDate()
  );
}

export default function ExploreScreen() {
  const { t, i18n } = useTranslation();
  const locale = normalizeLocale(i18n.language);
  const router = useRouter();
  const queryClient = useQueryClient();
  const { user } = useMobileAuth();
  const {
    coords: userCoords,
    locationLabel,
    unit: distanceUnit,
    isApproximate: distanceIsApproximate,
  } = useMobileLocation();

  const [view, setView] = React.useState<"nearby" | "friends">("nearby");
  const {
    query: search,
    category,
    setCategory,
    timeFilter: time,
    selectTimePreset: setTime,
    dateFrom,
    dateTo,
    sortMode,
    setSortMode,
    locationMode,
    placeLabel,
    bounds,
    selectAnywhere,
  } = useDiscoverySearch();
  const [searchModalOpen, setSearchModalOpen] = React.useState(false);
  const [dismissedIds, setDismissedIds] = React.useState<Set<string>>(() => new Set());
  const isoDateBounds = React.useMemo(
    () => dateKeysToIsoBounds(dateFrom, dateTo),
    [dateFrom, dateTo],
  );

  // Friends search state
  const [friendSearch, setFriendSearch] = React.useState("");
  const [searchResults, setSearchResults] = React.useState<UserSummary[]>([]);
  const [searchingFriends, setSearchingFriends] = React.useState(false);

  const { data, isRefetching, refetch } = useQuery({
    queryKey: [
      "mobile-events",
      search.trim(),
      time,
      dateFrom,
      dateTo,
      sortMode,
      category,
      bounds?.north ?? null,
      bounds?.south ?? null,
      bounds?.east ?? null,
      bounds?.west ?? null,
      userCoords?.latitude,
      userCoords?.longitude,
      user?.id,
    ],
    queryFn: ({ signal }) =>
      mobileApi.discoverEvents(
        {
          q: search.trim() || undefined,
          time,
          dateFrom: isoDateBounds.dateFrom,
          dateTo: isoDateBounds.dateTo,
          sort: sortMode,
          surface: "discover",
          category,
          north: bounds?.north,
          south: bounds?.south,
          east: bounds?.east,
          west: bounds?.west,
          lat: userCoords?.latitude,
          lng: userCoords?.longitude,
          limit: 40,
        },
        { signal },
      ),
  });

  const allUpcomingQuery = useQuery({
    queryKey: ["mobile-events-all", user?.id],
    queryFn: () =>
      mobileApi.discoverEvents({
        time: "all",
        sort: "recommended",
        surface: "discover",
        limit: 50,
      }),
  });

  const friendsQuery = useQuery({
    queryKey: ["mobile-friends", user?.id],
    queryFn: () => mobileApi.listFriends(),
    enabled: Boolean(user),
  });

  const rawEvents = data?.events ?? [];
  const events = React.useMemo(
    () => rawEvents.filter((e) => !dismissedIds.has(e.id)),
    [rawEvents, dismissedIds],
  );
  const allEvents = allUpcomingQuery.data?.events ?? events;

  React.useEffect(() => {
    if (view === "nearby" && events.length > 0) {
      trackMobileImpressions(events, "discover");
    }
  }, [events, view]);

  const handleDismiss = React.useCallback((evt: EventCardDto) => {
    setDismissedIds((prev) => {
      const next = new Set(prev);
      next.add(evt.id);
      return next;
    });
    trackMobileEventSignal(
      "dismiss",
      { id: evt.id, category: evt.category, neighborhood: evt.neighborhood },
      "discover",
      evt.promotion?.campaignId,
    );
  }, []);
  const tonightCount = allEvents.filter((e) => isTonight(e.startsAt)).length;
  const friendActivityEvents = allEvents.filter((e) => e.friendsGoing.length > 0);

  const allFriendships = friendsQuery.data?.friends ?? [];
  const acceptedFriends = allFriendships.filter((f) => f.status === "accepted");
  const incomingRequests = allFriendships.filter(
    (f) => f.status === "pending" && f.direction === "incoming",
  );
  const suggestions = friendsQuery.data?.suggestions ?? [];

  const cityLabel =
    locationMode === "place" && placeLabel
      ? placeLabel
      : locationMode === "map_area"
        ? t("discover.mapArea")
        : locationMode === "anywhere"
          ? t("discover.anywhere")
          : locationLabel || user?.homeCity || t("common.yourLocation");
  const statusSummary =
    view === "nearby"
      ? tonightCount > 0
        ? t("discover.summaryNearbyTonight", {
            city: cityLabel,
            total: events.length,
            tonight: tonightCount,
          })
        : t("discover.summaryNearby", {
            city: cityLabel,
            total: events.length,
          })
      : user
        ? t("discover.summaryFriends", {
            friends: acceptedFriends.length,
            plans: friendActivityEvents.length,
          })
        : t("discover.summaryFriendsSignedOut");

  const formatFriendNames = (friends: UserSummary[]): string => {
    const names = friends.map((f) => f.displayName.split(" ")[0] ?? f.displayName);
    if (names.length === 0) return "";
    if (names.length === 1) return t("discover.friendGoingOne", { first: names[0] });
    if (names.length === 2) {
      return t("discover.friendGoingTwo", { first: names[0], second: names[1] });
    }
    return t("discover.friendGoingMany", {
      first: names[0],
      second: names[1],
      rest: names.length - 2,
    });
  };

  const handleSearchFriends = async () => {
    if (!friendSearch.trim()) {
      setSearchResults([]);
      return;
    }
    setSearchingFriends(true);
    try {
      const res = await mobileApi.searchUsers(friendSearch.trim());
      setSearchResults(res.users);
    } catch {
      Alert.alert(t("common.search"), t("discover.searchError"));
    } finally {
      setSearchingFriends(false);
    }
  };

  const handleAddFriend = async (targetUserId: string) => {
    try {
      await mobileApi.sendFriendRequest({ targetUserId });
      await queryClient.invalidateQueries({ queryKey: ["mobile-friends"] });
      Alert.alert(t("discover.requestSentTitle"), t("discover.requestSentSub"));
    } catch (err) {
      Alert.alert(
        t("discover.requestError"),
        err instanceof Error ? err.message : t("common.tryAgain"),
      );
    }
  };

  const handleRespondRequest = async (friendshipId: string, action: "accept" | "decline") => {
    try {
      await mobileApi.respondFriendRequest(friendshipId, action);
      await queryClient.invalidateQueries({ queryKey: ["mobile-friends"] });
      await queryClient.invalidateQueries({ queryKey: ["mobile-events-all"] });
    } catch {
      Alert.alert(t("discover.updateRequestError"), t("common.tryAgain"));
    }
  };

  return (
    <SafeAreaView style={styles.screen} edges={["top"]}>
      {/* Unified Pine-Teal Top Stage */}
      <View style={styles.stageHeader}>
        <View style={styles.stageTopRow}>
          <FestitaWordmark onDark />

          <View style={styles.segmentWrap}>
            <Pressable
              onPress={() => setView("nearby")}
              style={[styles.segmentBtn, view === "nearby" && styles.segmentBtnActive]}
            >
              <Text style={[styles.segmentText, view === "nearby" && styles.segmentTextActive]}>
                {t("discover.nearby")}
              </Text>
            </Pressable>
            <Pressable
              onPress={() => setView("friends")}
              style={[styles.segmentBtn, view === "friends" && styles.segmentBtnActive]}
            >
              <Text style={[styles.segmentText, view === "friends" && styles.segmentTextActive]}>
                {t("discover.friends")}
              </Text>
              {incomingRequests.length > 0 && <View style={styles.notifDot} />}
            </Pressable>
          </View>
        </View>

        <View style={styles.stageSummaryRow}>
          <Text style={styles.stageSummary} numberOfLines={1}>
            {statusSummary}
          </Text>
          <MobileLocationHeaderPill />
        </View>
      </View>

      {/* Floating Porcelain Canvas Layer (rounded top & bottom over dark stage) */}
      <View style={styles.body}>
        {view === "nearby" ? (
          <>
            <View style={styles.filters}>
              <DiscoverySearchTrigger onPress={() => setSearchModalOpen(true)} />

              <ScrollView
                horizontal
                showsHorizontalScrollIndicator={false}
                contentContainerStyle={styles.chipRow}
              >
                {TIME_VALUES.map((val) => {
                  const active = !dateFrom && time === val;
                  return (
                    <Pressable
                      key={val}
                      onPress={() => setTime(val)}
                      style={[styles.chip, active && styles.chipMarigold]}
                    >
                      <Text style={styles.chipText}>{t(`timeFilters.${val}`)}</Text>
                    </Pressable>
                  );
                })}
                {DISCOVERY_SORTS.map((s) => {
                  const active = sortMode === s;
                  return (
                    <Pressable
                      key={`sort-${s}`}
                      onPress={() => setSortMode(s)}
                      style={[styles.chip, active && styles.chipStage]}
                    >
                      <Text style={[styles.chipText, active && styles.chipTextLight]}>
                        {t(SORT_LABELS[s] as never)}
                      </Text>
                    </Pressable>
                  );
                })}
              </ScrollView>

              <ScrollView
                horizontal
                showsHorizontalScrollIndicator={false}
                contentContainerStyle={styles.chipRow}
              >
                <Pressable
                  onPress={() => setCategory(undefined)}
                  style={[styles.chip, !category && styles.chipStage]}
                >
                  <Text style={[styles.chipText, !category && styles.chipTextLight]}>
                    {t("categories.all")}
                  </Text>
                </Pressable>
                {EVENT_CATEGORIES.map((cat) => {
                  const active = category === cat;
                  return (
                    <Pressable
                      key={cat}
                      onPress={() => {
                        const next = active ? undefined : cat;
                        setCategory(next);
                        if (next) trackMobileCategoryFilter(next, "discover");
                      }}
                      style={[styles.chip, active && styles.chipFiesta]}
                    >
                      <Text style={[styles.chipText, active && styles.chipTextLight]}>
                        {t(`categories.${cat}`)}
                      </Text>
                    </Pressable>
                  );
                })}
              </ScrollView>
            </View>

            <FlatList
              data={events}
              keyExtractor={(item) => item.id}
              contentContainerStyle={styles.list}
              refreshControl={
                <RefreshControl
                  refreshing={isRefetching}
                  onRefresh={() => void refetch()}
                  tintColor={C.fiesta}
                />
              }
              ListEmptyComponent={
                <View style={styles.empty}>
                  <Text style={styles.emptyTitle}>
                    {search.trim() && bounds
                      ? t("discover.noLocalMatchesPrompt", { query: search.trim() })
                      : t("discover.emptyTitle")}
                  </Text>
                  <Text style={styles.emptySub}>{t("discover.emptySub")}</Text>
                  {search.trim() && bounds ? (
                    <View style={{ marginTop: 14 }}>
                      <Button
                        label={t("discover.searchEverywhere")}
                        onPress={selectAnywhere}
                        compact
                      />
                    </View>
                  ) : null}
                </View>
              }
              renderItem={({ item }) => {
                const distanceLabel = formatEventDistance(
                  resolveEventDistanceKm(item, userCoords),
                  { unit: distanceUnit, locale, style: "away", approximate: distanceIsApproximate },
                );
                const isPromoted = Boolean(item.promotion);
                const secondaryReason = item.matchReasons?.find(
                  (r) => r !== "promoted" && r !== "friends_going",
                );
                return (
                  <Pressable
                    onPress={() => {
                      trackMobileEventClick(item, "discover");
                      router.push({ pathname: "/event/[slug]", params: { slug: item.slug } });
                    }}
                    style={[styles.card, isPromoted && styles.cardPromoted]}
                  >
                    <View style={styles.posterWrap}>
                      <EventPosterArt
                        coverUrl={item.coverUrl}
                        coverPreset={item.coverPreset}
                        height={164}
                      />
                      {isPromoted && (
                        <View style={styles.promotedTopBadge}>
                          <Megaphone size={11} color="#0B1F1E" />
                          <Text style={styles.promotedTopBadgeText}>
                            {t("discovery.promotedBadge")}
                          </Text>
                        </View>
                      )}
                      <View style={styles.posterBadge}>
                        <Badge label={t(`categories.${item.category}`)} tone="marigold" />
                        {item.ticketing?.priceCents != null && (
                          <Badge
                            label={
                              item.ticketing.soldOut
                                ? t("tickets.soldOut")
                                : formatMoneyCents(
                                    item.ticketing.priceCents,
                                    item.ticketing.currency ?? "BRL",
                                    locale,
                                  )
                            }
                            tone={item.ticketing.soldOut ? "fiesta" : "neutral"}
                          />
                        )}
                      </View>
                    </View>
                    <View style={styles.cardBody}>
                      <View style={styles.cardTopRow}>
                        <Text style={styles.dateText}>
                          {t("common.atTime", {
                            date: formatShortDate(item.startsAt, locale),
                            time: formatTime24(item.startsAt, locale),
                          })}
                        </Text>
                        <View style={styles.cardTopRight}>
                          {!isPromoted && secondaryReason && (
                            <View style={styles.reasonPill}>
                              <Sparkles size={11} color={C.fiesta} />
                              <Text style={styles.reasonPillText}>
                                {t(MATCH_REASON_KEYS[secondaryReason] as never)}
                              </Text>
                            </View>
                          )}
                          <Pressable
                            onPress={(e) => {
                              e.stopPropagation();
                              handleDismiss(item);
                            }}
                            hitSlop={8}
                            style={styles.dismissBtn}
                            accessibilityLabel={t("discovery.notInterested")}
                          >
                            <X size={13} color={C.graphite} />
                          </Pressable>
                        </View>
                      </View>
                      <Text style={styles.title} numberOfLines={2}>
                        {item.title}
                      </Text>
                      {(item.promotion?.tagline || item.description) ? (
                        <Text style={styles.description} numberOfLines={2}>
                          {item.promotion?.tagline || item.description}
                        </Text>
                      ) : null}
                      <View style={styles.locationRow}>
                        <View style={styles.locationPlace}>
                          <MapPin size={14} color={C.graphite} />
                          <Text style={styles.metaText} numberOfLines={1}>
                            {item.venueName}, {item.neighborhood}
                          </Text>
                        </View>
                        {distanceLabel ? <DistancePill label={distanceLabel} /> : null}
                      </View>
                      <View style={styles.footerRow}>
                        <View style={styles.metaRow}>
                          <AvatarStack
                            users={item.goingPreview}
                            totalCount={item.goingCount}
                            max={3}
                            size={24}
                            borderColor={C.surface}
                          />
                          <Text style={styles.goingText}>
                            {t("common.goingCount", { count: item.goingCount })}
                          </Text>
                        </View>
                        {item.friendsGoing.length > 0 ? (
                          <Badge
                            label={t("common.friendCount", { count: item.friendsGoing.length })}
                            tone="marigold"
                          />
                        ) : (
                          <View
                            style={[
                              styles.rsvpPill,
                              item.myRsvpStatus === "going" && styles.rsvpPillGoing,
                            ]}
                          >
                            <Text
                              style={[
                                styles.rsvpPillText,
                                item.myRsvpStatus === "going" && styles.rsvpPillGoingText,
                              ]}
                            >
                              {item.myRsvpStatus === "going"
                                ? t("attendance.goingBadge")
                                : t("attendance.join")}
                            </Text>
                          </View>
                        )}
                      </View>
                    </View>
                  </Pressable>
                );
              }}
            />
          </>
        ) : !user ? (
          <View style={styles.authGate}>
            <TicketCard style={{ gap: 12 }}>
              <Text style={styles.emptyTitle}>{t("discover.friendsSignInTitle")}</Text>
              <Text style={styles.emptySub}>{t("discover.friendsSignInSub")}</Text>
              <Button
                label={t("discover.signInOnProfile")}
                onPress={() => router.push("/profile")}
              />
            </TicketCard>
          </View>
        ) : (
          <KeyboardFormScrollView
            contentContainerStyle={styles.friendsContent}
            refreshControl={
              <RefreshControl
                refreshing={friendsQuery.isRefetching || allUpcomingQuery.isRefetching}
                onRefresh={() => {
                  void friendsQuery.refetch();
                  void allUpcomingQuery.refetch();
                }}
                tintColor={C.fiesta}
              />
            }
          >
            {/* Pending incoming requests */}
            {incomingRequests.length > 0 && (
              <View style={styles.section}>
                <Text style={styles.sectionTitle}>{t("discover.friendRequests")}</Text>
                {incomingRequests.map((req) => (
                  <View key={req.id} style={styles.personRow}>
                    <UserAvatar
                      name={req.friend.displayName}
                      avatarUrl={req.friend.avatarUrl}
                      size={40}
                    />
                    <View style={{ flex: 1 }}>
                      <Text style={styles.personName}>{req.friend.displayName}</Text>
                      <Text style={styles.personHandle}>@{req.friend.handle}</Text>
                    </View>
                    <Pressable
                      onPress={() => void handleRespondRequest(req.id, "accept")}
                      style={styles.acceptBtn}
                      accessibilityLabel={t("discover.requestAccepted")}
                    >
                      <Check size={16} color="#FFFFFF" />
                    </Pressable>
                    <Pressable
                      onPress={() => void handleRespondRequest(req.id, "decline")}
                      style={styles.declineBtn}
                      accessibilityLabel={t("discover.requestDeclined")}
                    >
                      <X size={16} color={C.ink} />
                    </Pressable>
                  </View>
                ))}
              </View>
            )}

            {/* Friend Activity Feed */}
            <View style={styles.section}>
              <Text style={styles.sectionTitle}>{t("discover.friendActivity")}</Text>
              {friendActivityEvents.length === 0 ? (
                <View style={styles.quietBox}>
                  <Text style={styles.quietTitle}>{t("discover.noFriendActivityTitle")}</Text>
                  <Text style={styles.quietSub}>{t("discover.noFriendActivitySub")}</Text>
                </View>
              ) : (
                friendActivityEvents.map((evt) => (
                  <Pressable
                    key={evt.id}
                    onPress={() =>
                      router.push({ pathname: "/event/[slug]", params: { slug: evt.slug } })
                    }
                    style={styles.activityCard}
                  >
                    <View style={styles.activityTop}>
                      <AvatarStack
                        users={evt.friendsGoing}
                        max={3}
                        size={28}
                        borderColor={C.surface}
                      />
                      <Text style={styles.activityHeadline} numberOfLines={2}>
                        {formatFriendNames(evt.friendsGoing)}
                      </Text>
                    </View>
                    <View style={styles.activityBody}>
                      <View style={styles.activityThumb}>
                        <EventPosterArt
                          coverUrl={evt.coverUrl}
                          coverPreset={evt.coverPreset}
                          height={64}
                        />
                      </View>
                      <View style={{ flex: 1, gap: 2 }}>
                        <Text style={styles.activityDate}>
                          {t("common.atTime", {
                            date: formatShortDate(evt.startsAt, locale),
                            time: formatTime24(evt.startsAt, locale),
                          })}
                        </Text>
                        <Text style={styles.activityTitle} numberOfLines={1}>
                          {evt.title}
                        </Text>
                        <View style={styles.locationRow}>
                          <Text style={[styles.personHandle, { flex: 1 }]} numberOfLines={1}>
                            {evt.venueName}, {evt.neighborhood}
                          </Text>
                          {(() => {
                            const label = formatEventDistance(
                              resolveEventDistanceKm(evt, userCoords),
                              { unit: distanceUnit, locale, style: "away", approximate: distanceIsApproximate },
                            );
                            return label ? <DistancePill label={label} /> : null;
                          })()}
                        </View>
                      </View>
                    </View>
                  </Pressable>
                ))
              )}
            </View>

            {/* Your Friends Strip */}
            <View style={styles.section}>
              <Text style={styles.sectionTitle}>
                {t("discover.yourFriends", { count: acceptedFriends.length })}
              </Text>
              {acceptedFriends.length === 0 ? (
                <Text style={styles.quietSub}>{t("discover.noFriendsYet")}</Text>
              ) : (
                <ScrollView
                  horizontal
                  showsHorizontalScrollIndicator={false}
                  contentContainerStyle={styles.friendRail}
                >
                  {acceptedFriends.map((item) => (
                    <View key={item.id} style={styles.friendTile}>
                      <UserAvatar
                        name={item.friend.displayName}
                        avatarUrl={item.friend.avatarUrl}
                        size={48}
                      />
                      <Text style={styles.friendTileName} numberOfLines={1}>
                        {item.friend.displayName.split(" ")[0]}
                      </Text>
                      <Text style={styles.friendTileHandle} numberOfLines={1}>
                        @{item.friend.handle}
                      </Text>
                    </View>
                  ))}
                </ScrollView>
              )}
            </View>

            {/* Find People */}
            <View style={styles.section}>
              <Text style={styles.sectionTitle}>{t("discover.findPeople")}</Text>
              <View style={styles.searchRow}>
                <View style={{ flex: 1 }}>
                  <Input
                    placeholder={t("discover.findPeoplePlaceholder")}
                    value={friendSearch}
                    onChangeText={setFriendSearch}
                    onSubmitEditing={() => void handleSearchFriends()}
                    returnKeyType="search"
                    style={{ borderRadius: festitaRadii.pill, paddingHorizontal: 16 }}
                  />
                </View>
                <Pressable
                  onPress={() => void handleSearchFriends()}
                  disabled={searchingFriends}
                  style={styles.searchBtn}
                  accessibilityLabel={t("common.search")}
                >
                  <Search size={17} color="#FFFFFF" />
                </Pressable>
              </View>

              {searchResults.map((person) => (
                <View key={person.id} style={styles.personRow}>
                  <UserAvatar
                    name={person.displayName}
                    avatarUrl={person.avatarUrl}
                    size={38}
                  />
                  <View style={{ flex: 1 }}>
                    <Text style={styles.personName}>{person.displayName}</Text>
                    <Text style={styles.personHandle}>@{person.handle}</Text>
                  </View>
                  <Button
                    label={t("common.add")}
                    variant="outline"
                    compact
                    icon={<UserPlus size={13} color={C.ink} />}
                    onPress={() => void handleAddFriend(person.id)}
                  />
                </View>
              ))}

              {suggestions.length > 0 && (
                <View style={{ gap: 8, marginTop: 4 }}>
                  <Text style={styles.subLabel}>{t("discover.peopleOnFestita")}</Text>
                  {suggestions.map((person) => (
                    <View key={person.id} style={styles.personRow}>
                      <UserAvatar
                        name={person.displayName}
                        avatarUrl={person.avatarUrl}
                        size={38}
                      />
                      <View style={{ flex: 1 }}>
                        <Text style={styles.personName}>{person.displayName}</Text>
                        <Text style={styles.personHandle}>@{person.handle}</Text>
                      </View>
                      <Button
                        label={t("common.add")}
                        variant="outline"
                        compact
                        icon={<UserPlus size={13} color={C.ink} />}
                        onPress={() => void handleAddFriend(person.id)}
                      />
                    </View>
                  ))}
                </View>
              )}
            </View>
          </KeyboardFormScrollView>
        )}
      </View>
      <DiscoverySearchModal
        visible={searchModalOpen}
        onClose={() => setSearchModalOpen(false)}
        currentEvents={events}
        onPickedEvent={() => {
          router.push("/(tabs)/map");
        }}
      />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: C.stage },
  stageHeader: {
    backgroundColor: C.stage,
    paddingHorizontal: 18,
    paddingTop: 10,
    paddingBottom: 16,
  },
  stageTopRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 12,
  },
  segmentWrap: {
    flexDirection: "row",
    backgroundColor: "rgba(248, 246, 241, 0.1)",
    borderRadius: festitaRadii.pill,
    padding: 3,
    borderWidth: 1,
    borderColor: "rgba(248, 246, 241, 0.14)",
  },
  segmentBtn: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    paddingHorizontal: 13,
    paddingVertical: 6,
    borderRadius: festitaRadii.pill,
  },
  segmentBtnActive: {
    backgroundColor: C.canvas,
  },
  segmentText: {
    fontSize: 12,
    fontWeight: "700",
    color: C.stageMuted,
  },
  segmentTextActive: {
    color: C.ink,
  },
  notifDot: {
    width: 6,
    height: 6,
    borderRadius: 3,
    backgroundColor: C.marigold,
  },
  stageSummaryRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 10,
    marginTop: 8,
  },
  stageSummary: {
    flex: 1,
    fontSize: 13,
    fontWeight: "600",
    color: C.stageMuted,
  },
  body: {
    flex: 1,
    backgroundColor: C.canvas,
    borderRadius: 26,
    overflow: "hidden",
  },
  filters: { paddingHorizontal: 16, paddingTop: 14, gap: 8, paddingBottom: 8 },
  chipRow: { gap: 8, paddingVertical: 2 },
  chip: {
    paddingHorizontal: 14,
    paddingVertical: 7,
    borderRadius: festitaRadii.pill,
    borderWidth: 1,
    borderColor: C.hairline,
    backgroundColor: C.surface,
  },
  chipMarigold: { backgroundColor: C.marigold, borderColor: C.marigold },
  chipStage: { backgroundColor: C.stage, borderColor: C.stage },
  chipFiesta: { backgroundColor: C.fiesta, borderColor: C.fiesta },
  chipText: { fontSize: 12, fontWeight: "700", color: C.ink },
  chipTextLight: { color: "#FFFFFF" },
  list: { padding: 16, gap: 14, paddingBottom: 24 },
  card: {
    backgroundColor: C.surface,
    borderRadius: festitaRadii.ticket,
    borderWidth: 1,
    borderColor: C.hairline,
    overflow: "hidden",
    shadowColor: "#0B1F1E",
    shadowOpacity: 0.07,
    shadowRadius: 12,
    shadowOffset: { width: 0, height: 4 },
    elevation: 2,
  },
  cardPromoted: {
    borderColor: C.marigold,
    borderWidth: 1.5,
  },
  posterWrap: { position: "relative" },
  promotedTopBadge: {
    position: "absolute",
    top: 12,
    left: 12,
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    backgroundColor: C.marigold,
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: festitaRadii.pill,
    borderWidth: 1,
    borderColor: "transparent",
  },
  promotedTopBadgeText: {
    fontSize: 11,
    fontWeight: "700",
    color: C.ink,
  },
  posterBadge: { position: "absolute", top: 12, right: 12, alignItems: "flex-end", gap: 6 },
  cardBody: { padding: 14, gap: 5 },
  cardTopRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 8,
  },
  cardTopRight: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
  },
  reasonPill: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    backgroundColor: C.surfaceMuted,
    borderRadius: festitaRadii.pill,
    borderWidth: 1,
    borderColor: C.hairline,
    paddingHorizontal: 10,
    paddingVertical: 4,
  },
  reasonPillText: {
    fontSize: 11,
    fontWeight: "700",
    color: C.ink,
  },
  dismissBtn: {
    width: 24,
    height: 24,
    borderRadius: 12,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: C.canvas,
  },
  dateText: { fontSize: 12, fontWeight: "700", color: C.fiesta },
  title: { fontSize: 18, fontWeight: "800", color: C.ink },
  description: { fontSize: 13, lineHeight: 19, color: C.graphite, marginTop: 1 },
  metaRow: { flexDirection: "row", alignItems: "center", gap: 6, marginTop: 2 },
  locationRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 8,
    marginTop: 2,
  },
  locationPlace: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    flex: 1,
    minWidth: 0,
  },
  metaText: { fontSize: 13, color: C.graphite, flex: 1 },
  footerRow: {
    marginTop: 6,
    paddingTop: 10,
    borderTopWidth: 1,
    borderTopColor: C.hairline,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  goingText: { fontSize: 13, fontWeight: "700", color: C.ink },
  rsvpPill: {
    backgroundColor: C.surfaceMuted,
    paddingHorizontal: 12,
    paddingVertical: 5,
    borderRadius: festitaRadii.pill,
  },
  rsvpPillGoing: {
    backgroundColor: C.verdigrisTint,
  },
  rsvpPillText: { fontSize: 12, fontWeight: "700", color: C.ink },
  rsvpPillGoingText: { color: C.verdigrisDeep },
  empty: { paddingVertical: 48, alignItems: "center", paddingHorizontal: 20 },
  emptyTitle: { fontSize: 17, fontWeight: "800", color: C.ink },
  emptySub: { fontSize: 13, color: C.graphite, marginTop: 4, textAlign: "center", lineHeight: 19 },
  authGate: { flex: 1, justifyContent: "center", padding: 20 },
  friendsContent: { padding: 16, gap: 20, paddingBottom: 28 },
  section: { gap: 10 },
  sectionTitle: { fontSize: 16, fontWeight: "800", color: C.ink },
  subLabel: { fontSize: 12, fontWeight: "700", color: C.graphite },
  quietBox: {
    backgroundColor: C.surface,
    borderRadius: festitaRadii.poster,
    borderWidth: 1,
    borderColor: C.hairline,
    padding: 16,
    gap: 4,
  },
  quietTitle: { fontSize: 14, fontWeight: "700", color: C.ink },
  quietSub: { fontSize: 13, color: C.graphite, lineHeight: 19 },
  activityCard: {
    backgroundColor: C.surface,
    borderRadius: festitaRadii.poster,
    borderWidth: 1,
    borderColor: C.hairline,
    padding: 13,
    gap: 10,
  },
  activityTop: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
  },
  activityHeadline: {
    flex: 1,
    fontSize: 13,
    fontWeight: "700",
    color: C.ink,
    lineHeight: 18,
  },
  activityBody: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    backgroundColor: C.canvas,
    borderRadius: festitaRadii.control,
    padding: 8,
  },
  activityThumb: {
    width: 64,
    height: 64,
    borderRadius: 10,
    overflow: "hidden",
  },
  activityDate: { fontSize: 11, fontWeight: "700", color: C.fiesta },
  activityTitle: { fontSize: 14, fontWeight: "800", color: C.ink },
  friendRail: { gap: 12, paddingVertical: 2 },
  friendTile: {
    width: 82,
    alignItems: "center",
    backgroundColor: C.surface,
    borderRadius: festitaRadii.poster,
    borderWidth: 1,
    borderColor: C.hairline,
    paddingVertical: 10,
    paddingHorizontal: 8,
    gap: 4,
  },
  friendTileName: { fontSize: 12, fontWeight: "700", color: C.ink },
  friendTileHandle: { fontSize: 11, color: C.graphite },
  searchRow: { flexDirection: "row", alignItems: "center", gap: 8 },
  searchBtn: {
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: C.stage,
    alignItems: "center",
    justifyContent: "center",
  },
  personRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    backgroundColor: C.surface,
    borderRadius: festitaRadii.poster,
    borderWidth: 1,
    borderColor: C.hairline,
    padding: 10,
  },
  personName: { fontSize: 14, fontWeight: "700", color: C.ink },
  personHandle: { fontSize: 12, color: C.graphite },
  acceptBtn: {
    width: 34,
    height: 34,
    borderRadius: 17,
    backgroundColor: C.verdigris,
    alignItems: "center",
    justifyContent: "center",
  },
  declineBtn: {
    width: 34,
    height: 34,
    borderRadius: 17,
    backgroundColor: C.surfaceMuted,
    alignItems: "center",
    justifyContent: "center",
  },
});
