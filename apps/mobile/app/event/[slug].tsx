import * as React from "react";
import {
  Alert,
  Pressable,
  ScrollView,
  Share,
  StyleSheet,
  Text,
  View,
} from "react-native";
import { useLocalSearchParams, useRouter } from "expo-router";
import Reanimated, {
  Extrapolation,
  interpolate,
  useAnimatedScrollHandler,
  useAnimatedStyle,
  useSharedValue,
} from "react-native-reanimated";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useQuery } from "@tanstack/react-query";
import {
  CalendarPlus,
  Check,
  ChevronLeft,
  Lock,
  MapPin,
  Megaphone,
  MessageCircle,
  MoreHorizontal,
  Plus,
  BarChart3,
  PackageCheck,
  X,
  Send,
  Share2,
  SlidersHorizontal,
  Trash2,
  Users,
} from "lucide-react-native";
import { ApiError } from "@festita/api-client";
import { buildEventViewedProps, getHostCtaVisibility, type CommunityBadgeDto, type HostCtaSource } from "@festita/shared";
import { festitaColors, festitaRadii } from "@festita/design-tokens";
import {
  formatShortDate,
  formatTime24,
  normalizeLocale,
  useTranslation,
} from "@festita/i18n";
import { mobileApi, useMobileAuth } from "@/lib/auth";
import { saveEventToDeviceCalendar } from "@/lib/calendar";
import { track } from "@/lib/analytics";
import { trackMobileEventSignal } from "@/lib/signals";
import { Button } from "@/components/ui/button";
import { Badge, Input, TicketCard, TicketDivider } from "@/components/ui/card";
import { KeyboardFormScrollView } from "@/components/ui/keyboard";
import { EventPosterArt } from "@/components/ui/FestitaMark";
import { MobileVenueMiniMap } from "@/components/ui/LocationAddressPicker";
import { UserAvatar } from "@/components/ui/UserAvatar";
import { MobilePaidAdmission } from "@/components/payments/MobilePaidAdmission";
import { EventConversation } from "@/components/ui/EventConversation";
import { MobileCommunityPennant } from "@/components/communities/MobileCommunityPennant";
import { useEventStream } from "@/lib/event-stream";
import { useMobileSafety } from "@/components/safety/MobileSafety";
import { HostCtaFooterPrompt, HostCtaRsvpPrompt } from "@/components/HostCtaPrompt";
import { dismissMobileHostCta, readMobileHostCtaDismissedAt } from "@/lib/host-cta";

const C = festitaColors.light;
const HERO_HEIGHT = 286;

export default function MobileEventDetailScreen() {
  const { t, i18n } = useTranslation();
  const locale = normalizeLocale(i18n.language);
  const { slug } = useLocalSearchParams<{ slug: string }>();
  const router = useRouter();
  const { user, loading: authLoading } = useMobileAuth();
  const insets = useSafeAreaInsets();

  const scrollY = useSharedValue(0);
  const onScroll = useAnimatedScrollHandler((e) => {
    scrollY.value = e.contentOffset.y;
  });

  const [guestName, setGuestName] = React.useState("");
  const [guestEmail, setGuestEmail] = React.useState("");
  const [broadcastText, setBroadcastText] = React.useState("");
  const [newBringLabel, setNewBringLabel] = React.useState("");
  const [newBringQty, setNewBringQty] = React.useState("1");
  const [showPollForm, setShowPollForm] = React.useState(false);
  const [pollQuestion, setPollQuestion] = React.useState("");
  const [pollOptionsText, setPollOptionsText] = React.useState("");
  const [showBringForm, setShowBringForm] = React.useState(false);
  const [busy, setBusy] = React.useState(false);
  // "Host your own plan" prompt: shown after this visitor saves an RSVP, hidden for 30 days once dismissed.
  const [justRsvped, setJustRsvped] = React.useState(false);
  const [hostCtaDismissal, setHostCtaDismissal] = React.useState<{
    ready: boolean;
    at: number | null;
  }>({ ready: false, at: null });

  React.useEffect(() => {
    setJustRsvped(false);
  }, [slug]);

  React.useEffect(() => {
    let cancelled = false;
    void readMobileHostCtaDismissedAt().then((at) => {
      if (!cancelled) setHostCtaDismissal({ ready: true, at });
    });
    return () => {
      cancelled = true;
    };
  }, []);

  const handleHostCtaDismiss = React.useCallback(() => {
    const now = Date.now();
    setHostCtaDismissal({ ready: true, at: now });
    void dismissMobileHostCta(now);
  }, []);

  const handleHostCtaCreate = React.useCallback((source: HostCtaSource) => {
    if (user) router.push({ pathname: "/(tabs)/create", params: { source } });
    // Signed-out guests sign up first, then land on Create.
    else router.push({ pathname: "/(tabs)/profile", params: { next: "create" } });
  }, [user, router]);

  const { data, refetch, isLoading, error } = useQuery({
    queryKey: ["mobile-event", slug, guestEmail],
    queryFn: () => mobileApi.getEvent(slug, guestEmail || undefined),
    enabled: Boolean(slug),
    retry: (count, err) =>
      !(err instanceof ApiError && (err.status === 403 || err.status === 404)) && count < 2,
  });

  const event = data?.event;
  const membersOnlyError =
    error instanceof ApiError && error.code === "community_members_only" ? error : null;
  const lockedCommunity =
    (membersOnlyError?.details as { community?: CommunityBadgeDto } | null)?.community ?? null;

  // Once per event per visit, after auth settles so host/guest are known.
  const viewedEventIdRef = React.useRef<string | null>(null);
  React.useEffect(() => {
    if (!event || authLoading || viewedEventIdRef.current === event.id) return;
    viewedEventIdRef.current = event.id;
    track("event_viewed", buildEventViewedProps(event, user?.id ?? null));
  }, [event, authLoading, user?.id]);

  // Live: RSVPs, polls, bring list and chat changes from other people refresh the screen.
  useEventStream(slug, () => void refetch());
  const safety = useMobileSafety({ onBlocked: () => void refetch() });

  const openChat = React.useCallback(() => {
    if (!slug) return;
    if (user) router.push({ pathname: "/chat/[slug]", params: { slug } });
    else router.push({ pathname: "/(tabs)/profile", params: { chat: slug } });
  }, [slug, user, router]);

  React.useEffect(() => {
    if (!event) return;
    trackMobileEventSignal(
      "view",
      { id: event.id, category: event.category, neighborhood: event.neighborhood },
      "event_detail",
      event.promotion?.campaignId,
    );
  }, [event?.id]);
  const topBarHeight = insets.top + 56;

  // Smooth scroll-driven poster-to-topbar interpolations (run on the UI thread via Reanimated)
  const collapsedBarStyle = useAnimatedStyle(() => ({
    opacity: interpolate(scrollY.value, [130, 215], [0, 1], Extrapolation.CLAMP),
  }));

  const collapsedTitleStyle = useAnimatedStyle(() => ({
    transform: [
      { translateY: interpolate(scrollY.value, [145, 220], [10, 0], Extrapolation.CLAMP) },
    ],
  }));

  const heroStyle = useAnimatedStyle(() => ({
    transform: [
      {
        translateY: interpolate(
          scrollY.value,
          [-120, 0, HERO_HEIGHT],
          [-60, 0, HERO_HEIGHT * 0.42],
          Extrapolation.CLAMP,
        ),
      },
      { scale: interpolate(scrollY.value, [-140, 0], [1.22, 1], Extrapolation.CLAMP) },
    ],
  }));

  const handleBack = () => {
    if (router.canGoBack()) {
      router.back();
    } else {
      router.replace("/");
    }
  };

  const handleRsvp = async (status: "going" | "maybe" | "cant_go") => {
    if (!event) return;
    if (!user && (!guestName.trim() || !guestEmail.trim())) {
      Alert.alert(t("attendance.joinAsGuestTitle"), t("attendance.guestPromptAlert"));
      return;
    }
    setBusy(true);
    try {
      const res = await mobileApi.rsvp(event.slug, {
        status,
        plusOnes: 0,
        guestName: user ? undefined : guestName.trim(),
        guestEmail: user ? undefined : guestEmail.trim(),
      });
      await refetch();
      setJustRsvped(res.rsvp.status !== "cant_go");
      if (res.rsvp.status === "waitlisted") {
        Alert.alert(
          t("attendance.waitlistedBadge"),
          t("attendance.toastWaitlist", { position: res.rsvp.waitlistPosition ?? 1 }),
        );
      }
    } catch (err) {
      Alert.alert(
        t("attendance.errorSave"),
        err instanceof Error ? err.message : t("common.tryAgain"),
      );
    } finally {
      setBusy(false);
    }
  };

  const handleShare = async () => {
    if (!event) return;
    const shareUrl = `https://festita.com/e/${event.slug}`;
    const result = await Share.share({
      title: event.title,
      message: t("eventDetail.shareMessage", {
        title: event.title,
        date: formatShortDate(event.startsAt, locale),
        time: formatTime24(event.startsAt, locale),
        url: shareUrl,
      }),
      url: shareUrl,
    });
    // iOS reports a dismissed sheet; Android always reports sharedAction.
    if (result.action === Share.sharedAction) track("event_shared", { channel: "native" });
  };

  const handleSaveCalendar = async () => {
    if (!event) return;
    const location = event.addressHidden
      ? `${event.neighborhood} (${t("eventDetail.addressHiddenShort")})`
      : [event.venueName, event.address].filter(Boolean).join(", ");
    const res = await saveEventToDeviceCalendar({
      id: event.id,
      slug: event.slug,
      title: event.title,
      description: event.description,
      startsAt: event.startsAt,
      endsAt: event.endsAt,
      location,
      url: `https://festita.com/e/${event.slug}`,
    });
    // Without calendar permission it falls back to opening Google Calendar.
    track("calendar_added", { channel: res.savedNatively ? "native" : "google" });
    if (res.savedNatively) {
      Alert.alert(t("calendar.savedToPhoneTitle"), t("calendar.savedReminderMsg"));
    }
  };

  if (membersOnlyError) {
    return (
      <View style={styles.lockedScreen}>
        <Pressable
          onPress={handleBack}
          style={[styles.backCircle, { position: "absolute", top: insets.top + 8, left: 16 }]}
          accessibilityLabel={t("common.back")}
        >
          <ChevronLeft size={22} color="#FFFFFF" />
        </Pressable>
        <View style={styles.lockedBox}>
          {lockedCommunity ? (
            <MobileCommunityPennant
              name={lockedCommunity.name}
              accent={lockedCommunity.accent}
              avatarUrl={lockedCommunity.avatarUrl}
              size="lg"
            />
          ) : (
            <Lock size={34} color={C.marigold} />
          )}
          <Text style={styles.lockedScreenTitle}>
            {t("communities.hosting.membersOnlyEventTitle")}
          </Text>
          <Text style={styles.lockedScreenSub}>
            {t("communities.hosting.membersOnlyEventDesc", {
              name: lockedCommunity?.name ?? t("communities.hosting.communityBadge"),
            })}
          </Text>
          {lockedCommunity ? (
            <View style={{ width: "100%", marginTop: 8 }}>
              <Button
                label={t("communities.hosting.goToCommunity")}
                onPress={() =>
                  router.push({
                    pathname: "/community/[slug]" as never,
                    params: { slug: lockedCommunity.slug },
                  })
                }
              />
            </View>
          ) : null}
        </View>
      </View>
    );
  }

  if (isLoading || !event) {
    return (
      <View style={styles.loading}>
        <Pressable
          onPress={handleBack}
          style={[styles.backCircle, { position: "absolute", top: insets.top + 8, left: 16 }]}
          accessibilityLabel={t("common.back")}
        >
          <ChevronLeft size={22} color="#FFFFFF" />
        </Pressable>
        <Text style={styles.sub}>{t("eventDetail.loading")}</Text>
      </View>
    );
  }

  const whenLabel = t("common.atTime", {
    date: formatShortDate(event.startsAt, locale),
    time: formatTime24(event.startsAt, locale),
  });

  const hasPolls = event.polls.length > 0;
  const hasBring = event.bringItems.length > 0;
  const showPolls = hasPolls || showPollForm;
  const showBring = hasBring || showBringForm;
  const hostCta =
    hostCtaDismissal.ready && !authLoading
      ? getHostCtaVisibility({
          event,
          viewerId: user?.id ?? null,
          justRsvped,
          dismissedAt: hostCtaDismissal.at,
        })
      : { rsvpConfirmation: false, footer: false };

  const canStartPoll = Boolean(user) && !showPolls;
  const canStartBring = Boolean(user) && !showBring;

  return (
    <View style={styles.root}>
      <KeyboardFormScrollView
        style={styles.screen}
        scrollEventThrottle={16}
        onScroll={onScroll}
        contentContainerStyle={{ paddingBottom: Math.max(insets.bottom, 20) + 32 }}
      >
        {/* Full-bleed Parallax Hero Poster */}
        <View style={styles.heroContainer}>
          <Reanimated.View style={[styles.heroArtWrap, heroStyle]}>
            <EventPosterArt
              coverUrl={event.coverUrl}
              coverPreset={event.coverPreset}
              height={HERO_HEIGHT}
            />
            <View style={styles.heroScrim} />
          </Reanimated.View>

          <View style={styles.heroBadgeRow}>
            <Badge label={t(`categories.${event.category}`)} tone="marigold" />
          </View>
        </View>

        {/* Layered Porcelain Linen Sheet curving up over the poster */}
        <View style={styles.sheet}>
          {/* Title, Host & Event Description immediately below poster */}
          <View style={styles.leadBlock}>
            <Text style={styles.title}>{event.title}</Text>

            {event.community ? (
              <Pressable
                onPress={() =>
                  router.push({
                    pathname: "/community/[slug]" as never,
                    params: { slug: event.community!.slug },
                  })
                }
                style={styles.communityHostCard}
              >
                <MobileCommunityPennant
                  name={event.community.name}
                  accent={event.community.accent}
                  avatarUrl={event.community.avatarUrl}
                  size="sm"
                />
                <View style={{ flex: 1, minWidth: 0 }}>
                  <Text style={styles.hostText} numberOfLines={1}>
                    {event.community.name}
                  </Text>
                  <Text style={styles.sub} numberOfLines={1}>
                    {t("communities.hosting.createdBy", { name: event.host.displayName })}
                  </Text>
                </View>
              </Pressable>
            ) : (
              <View style={styles.hostRow}>
                <UserAvatar
                  name={event.host.displayName}
                  avatarUrl={event.host.avatarUrl}
                  size={28}
                />
                <Text style={styles.hostText} numberOfLines={1}>
                  {t("eventDetail.hostedBy", { name: event.host.displayName })}
                </Text>
              </View>
            )}

            {event.discussionEnabled && (
              <Pressable
                onPress={openChat}
                style={styles.jumpChip}
                accessibilityRole="button"
              >
                <MessageCircle size={14} color={C.fiesta} />
                <Text style={styles.jumpChipText}>
                  {event.commentCount > 0
                    ? t("eventDetail.conversationCount", { count: event.commentCount })
                    : t("eventDetail.conversationJumpEmpty")}
                </Text>
              </Pressable>
            )}

            {event.description ? (
              <Text style={styles.leadDescription}>{event.description}</Text>
            ) : null}
          </View>

          {/* Date & Venue Card */}
          <View style={styles.infoBox}>
            <Text style={styles.dateText}>{whenLabel}</Text>
            <View style={styles.row}>
              <MapPin size={15} color={C.fiesta} />
              <Text style={styles.venueText}>
                {event.venueName}, {event.neighborhood}
              </Text>
            </View>
            {event.addressHidden ? (
              <View style={styles.row}>
                <Lock size={14} color={C.fiestaDeep} />
                <Text style={styles.lockedText}>{t("eventDetail.addressHiddenShort")}</Text>
              </View>
            ) : (
              <>
                {event.address ? <Text style={styles.sub}>{event.address}</Text> : null}
                {event.accessInstructions ? (
                  <Text style={styles.accessNote}>{event.accessInstructions}</Text>
                ) : null}
              </>
            )}
          </View>

          {/* Embedded Venue Map Preview */}
          <MobileVenueMiniMap
            latitude={event.latitude}
            longitude={event.longitude}
            addressHidden={event.addressHidden}
            label={
              event.addressHidden
                ? t("eventDetail.approxArea", { neighborhood: event.neighborhood })
                : `${event.venueName}, ${event.neighborhood}`
            }
          />

          {/* Ticket Response Dock — crisp single-line pills (zero awkward wrapping) */}
          <TicketCard style={{ gap: 10 }}>
            <View style={styles.between}>
              <Text style={styles.sectionTitle}>{t("attendance.areYouComing")}</Text>
              <View style={styles.row}>
                <Users size={14} color={C.verdigris} />
                <Text style={styles.goingCount}>
                  {t("common.goingCount", { count: event.goingCount })}
                </Text>
              </View>
            </View>

            {event.ticketingDetail ? (
              <MobilePaidAdmission event={event} onRefresh={refetch} />
            ) : (
              <>
                {!user && (
                  <View style={{ gap: 8 }}>
                    <Input
                      placeholder={t("attendance.yourNameGuestPlaceholder")}
                      value={guestName}
                      onChangeText={setGuestName}
                    />
                    <Input
                      autoCapitalize="none"
                      keyboardType="email-address"
                      placeholder={t("attendance.yourEmailPlaceholder")}
                      value={guestEmail}
                      onChangeText={setGuestEmail}
                    />
                  </View>
                )}

                <View style={styles.responseRow}>
                  <Pressable
                    disabled={busy}
                    onPress={() => void handleRsvp("going")}
                    style={[
                      styles.responseBtn,
                      { flex: 1 },
                      event.myRsvpStatus === "going"
                        ? styles.responseGoing
                        : styles.responsePrimary,
                      busy && { opacity: 0.55 },
                    ]}
                  >
                    {event.myRsvpStatus === "going" && <Check size={13} color="#FFFFFF" />}
                    <Text
                      numberOfLines={1}
                      adjustsFontSizeToFit
                      minimumFontScale={0.85}
                      style={styles.responseTextLight}
                    >
                      {t("attendance.going")}
                    </Text>
                  </Pressable>

                  <Pressable
                    disabled={busy}
                    onPress={() => void handleRsvp("maybe")}
                    style={[
                      styles.responseBtn,
                      { flex: 0.95 },
                      event.myRsvpStatus === "maybe"
                        ? styles.responseInk
                        : styles.responseOutline,
                      busy && { opacity: 0.55 },
                    ]}
                  >
                    <Text
                      numberOfLines={1}
                      adjustsFontSizeToFit
                      minimumFontScale={0.85}
                      style={
                        event.myRsvpStatus === "maybe"
                          ? styles.responseTextLight
                          : styles.responseTextDark
                      }
                    >
                      {t("attendance.maybe")}
                    </Text>
                  </Pressable>

                  <Pressable
                    disabled={busy}
                    onPress={() => void handleRsvp("cant_go")}
                    style={[
                      styles.responseBtn,
                      { flex: 1.15 },
                      event.myRsvpStatus === "cant_go"
                        ? styles.responseDanger
                        : styles.responseMuted,
                      busy && { opacity: 0.55 },
                    ]}
                  >
                    <Text
                      numberOfLines={1}
                      adjustsFontSizeToFit
                      minimumFontScale={0.82}
                      style={
                        event.myRsvpStatus === "cant_go"
                          ? styles.responseTextLight
                          : styles.responseTextDark
                      }
                    >
                      {t("attendance.cantMakeIt")}
                    </Text>
                  </Pressable>
                </View>
              </>
            )}

            <TicketDivider />

            <View style={styles.rsvpRow}>
              <View style={{ flex: 1 }}>
                <Button
                  label={t("eventDetail.saveToCalendar")}
                  variant="outline"
                  compact
                  icon={<CalendarPlus size={14} color={C.ink} />}
                  onPress={() => void handleSaveCalendar()}
                />
              </View>
              <View style={{ flex: 1 }}>
                <Button
                  label={t("eventDetail.shareInvite")}
                  variant="secondary"
                  compact
                  icon={<Share2 size={14} color={C.ink} />}
                  onPress={() => void handleShare()}
                />
              </View>
            </View>
          </TicketCard>

          {hostCta.rsvpConfirmation ? (
            <HostCtaRsvpPrompt onCreate={handleHostCtaCreate} onDismiss={handleHostCtaDismiss} />
          ) : null}

          {/* Who's going attendee facepile */}
          {event.attendees.filter((a) => a.status === "going" || a.status === "maybe").length >
            0 && (
            <View style={styles.infoBox}>
              <View style={styles.between}>
                <Text style={styles.sectionTitle}>{t("eventDetail.whosGoing")}</Text>
                <Text style={styles.sub}>
                  {t("common.goingAndMaybe", {
                    going: event.goingCount,
                    maybe: event.maybeCount,
                  })}
                </Text>
              </View>
              <View style={styles.attendeeWrap}>
                {event.attendees
                  .filter((a) => a.status === "going" || a.status === "maybe")
                  .slice(0, 12)
                  .map((attendee) => (
                    <View key={attendee.id} style={styles.attendeeChip}>
                      <UserAvatar
                        name={attendee.displayName}
                        avatarUrl={attendee.avatarUrl}
                        size={22}
                        tone={attendee.status === "going" ? "going" : "marigold"}
                      />
                      <Text style={styles.attendeeName}>{attendee.displayName}</Text>
                      {attendee.plusOnes > 0 && (
                        <Text style={styles.sub}>+{attendee.plusOnes}</Text>
                      )}
                    </View>
                  ))}
              </View>
            </View>
          )}

          {/* Pinned Broadcasts (visible to everyone when non-empty, and always to admins so they can post) */}
          {(event.broadcasts.length > 0 || event.canManage) && (
            <View style={styles.broadcastCard}>
              <View style={styles.row}>
                <Megaphone size={15} color={C.fiesta} />
                <Text style={styles.sectionTitle}>{t("eventDetail.hostUpdates")}</Text>
              </View>
              {event.broadcasts.length === 0 ? (
                <Text style={styles.sub}>{t("eventDetail.hostUpdatesEmpty")}</Text>
              ) : (
                event.broadcasts.map((b) => (
                  <View key={b.id} style={styles.broadcastItemRow}>
                    <View style={{ flex: 1, gap: 4 }}>
                      <Text style={styles.desc}>{b.message}</Text>
                      <View style={styles.row}>
                        <UserAvatar
                          name={b.author.displayName}
                          avatarUrl={b.author.avatarUrl}
                          size={18}
                        />
                        <Text style={styles.sub}>{b.author.displayName}</Text>
                      </View>
                    </View>
                    {event.canManage && (
                      <Pressable
                        onPress={async () => {
                          try {
                            await mobileApi.deleteBroadcast(event.slug, b.id);
                            await refetch();
                          } catch (err) {
                            Alert.alert(
                              t("manage.deleteItemLabel"),
                              err instanceof Error ? err.message : t("common.tryAgain"),
                            );
                          }
                        }}
                        style={styles.miniTrashBtn}
                        accessibilityLabel={t("manage.deleteItemLabel")}
                      >
                        <Trash2 size={14} color={C.crimson} />
                      </Pressable>
                    )}
                  </View>
                ))
              )}

              {event.canManage && (
                <View style={styles.rsvpRow}>
                  <View style={{ flex: 1 }}>
                    <Input
                      placeholder={t("eventDetail.pinUpdatePlaceholder")}
                      value={broadcastText}
                      onChangeText={setBroadcastText}
                    />
                  </View>
                  <Button
                    label={t("eventDetail.pinUpdateBtn")}
                    compact
                    icon={<Send size={13} color="#FFFFFF" />}
                    onPress={async () => {
                      if (!broadcastText.trim()) return;
                      try {
                        await mobileApi.addBroadcast(event.slug, broadcastText.trim(), true);
                        setBroadcastText("");
                        await refetch();
                      } catch (err) {
                        Alert.alert(
                          t("eventDetail.hostUpdates"),
                          err instanceof Error ? err.message : t("common.tryAgain"),
                        );
                      }
                    }}
                  />
                </View>
              )}
            </View>
          )}

          {/* Chat: first-class, right after host updates */}
          <EventConversation
            event={event}
            onRefresh={refetch}
            onOpenChat={openChat}
            onOpenManage={() =>
              router.push({ pathname: "/manage/[slug]", params: { slug: event.slug } })
            }
          />

          {showPolls && (
            <View style={styles.hubCard}>
              <View style={styles.row}>
                <BarChart3 size={16} color={C.fiesta} />
                <Text style={styles.sectionTitle}>{t("eventDetail.pollsTitle")}</Text>
              </View>
              <Text style={styles.sub}>{t("eventDetail.pollsSub")}</Text>
              {user && (
                <View style={{ gap: 8 }}>
                  <Button
                    label={showPollForm ? t("common.cancel") : t("eventDetail.newPoll")}
                    variant="outline"
                    compact
                    icon={!showPollForm ? <Plus size={14} color={C.ink} /> : undefined}
                    onPress={() => setShowPollForm((v) => !v)}
                  />
                  {showPollForm && (
                    <View style={styles.pollBox}>
                      <Input
                        autoFocus
                        placeholder={t("eventDetail.pollQuestionPlaceholder")}
                        value={pollQuestion}
                        onChangeText={setPollQuestion}
                      />
                      <Input
                        multiline
                        numberOfLines={3}
                        placeholder={t("eventDetail.pollOptionsPlaceholder")}
                        value={pollOptionsText}
                        onChangeText={setPollOptionsText}
                        style={{ minHeight: 74, textAlignVertical: "top" }}
                      />
                      <Button
                        label={t("eventDetail.publishPoll")}
                        onPress={async () => {
                          const options = pollOptionsText
                            .split("\n")
                            .map((s) => s.trim())
                            .filter(Boolean);
                          if (!pollQuestion.trim() || options.length < 2) {
                            Alert.alert(
                              t("eventDetail.pollsTitle"),
                              t("eventDetail.pollValidationToast"),
                            );
                            return;
                          }
                          try {
                            await mobileApi.createPoll(event.slug, {
                              question: pollQuestion.trim(),
                              options,
                            });
                            setPollQuestion("");
                            setPollOptionsText("");
                            setShowPollForm(false);
                            await refetch();
                          } catch (err) {
                            Alert.alert(
                              t("eventDetail.pollsTitle"),
                              err instanceof Error ? err.message : t("common.tryAgain"),
                            );
                          }
                        }}
                      />
                    </View>
                  )}
                </View>
              )}

              {event.polls.map((poll) => (
                <View key={poll.id} style={styles.pollBox}>
                  <View style={styles.between}>
                    <Text style={[styles.itemTitle, { flex: 1 }]}>{poll.question}</Text>
                    {event.canManage && (
                      <Pressable
                        onPress={async () => {
                          try {
                            await mobileApi.deletePoll(event.slug, poll.id);
                            await refetch();
                          } catch (err) {
                            Alert.alert(
                              t("manage.deleteItemLabel"),
                              err instanceof Error ? err.message : t("common.tryAgain"),
                            );
                          }
                        }}
                        style={styles.miniTrashBtn}
                        accessibilityLabel={t("manage.deleteItemLabel")}
                      >
                        <Trash2 size={14} color={C.crimson} />
                      </Pressable>
                    )}
                  </View>
                  {poll.options.map((opt) => {
                    const pct =
                      poll.totalVotes > 0 ? Math.round((opt.voteCount / poll.totalVotes) * 100) : 0;
                    return (
                      <Pressable
                        key={opt.id}
                        onPress={async () => {
                          if (!user) {
                            Alert.alert(t("common.signIn"), t("eventDetail.signInToVoteMobile"));
                            return;
                          }
                          await mobileApi.votePoll(event.slug, poll.id, opt.id);
                          await refetch();
                        }}
                        style={[styles.pollOpt, opt.votedByMe && styles.pollOptActive]}
                      >
                        <View style={[styles.pollFill, { width: `${pct}%` }]} />
                        <Text style={styles.itemTitle}>{opt.label}</Text>
                        <Text style={styles.sub}>
                          {pct}% ({opt.voteCount})
                        </Text>
                      </Pressable>
                    );
                  })}
                </View>
              ))}
            </View>
          )}

          {showBring && (
            <View style={styles.hubCard}>
              <View style={styles.between}>
                <View style={[styles.row, { flex: 1 }]}>
                  <PackageCheck size={16} color={C.fiesta} />
                  <Text style={styles.sectionTitle}>{t("eventDetail.bringTitle")}</Text>
                </View>
                {!hasBring && (
                  <Pressable
                    onPress={() => setShowBringForm(false)}
                    hitSlop={8}
                    accessibilityLabel={t("common.cancel")}
                  >
                    <X size={16} color={C.graphite} />
                  </Pressable>
                )}
              </View>
              <Text style={styles.sub}>{t("eventDetail.bringSub")}</Text>
              {user && (
                <View style={styles.rsvpRow}>
                  <View style={{ flex: 1 }}>
                    <Input
                      autoFocus={!hasBring}
                      placeholder={t("eventDetail.addBringPlaceholder")}
                      value={newBringLabel}
                      onChangeText={setNewBringLabel}
                    />
                  </View>
                  <View style={{ width: 60 }}>
                    <Input
                      placeholder={t("create.qtyPlaceholder")}
                      value={newBringQty}
                      onChangeText={setNewBringQty}
                    />
                  </View>
                  <Pressable
                    onPress={async () => {
                      if (!newBringLabel.trim()) return;
                      try {
                        await mobileApi.addBringItem(event.slug, {
                          label: newBringLabel.trim(),
                          quantity: newBringQty.trim() || "1",
                        });
                        setNewBringLabel("");
                        setNewBringQty("1");
                        setShowBringForm(false);
                        await refetch();
                      } catch (err) {
                        Alert.alert(
                          t("eventDetail.bringTitle"),
                          err instanceof Error ? err.message : t("common.tryAgain"),
                        );
                      }
                    }}
                    style={styles.addItemCircle}
                    accessibilityLabel={t("common.add")}
                  >
                    <Plus size={17} color="#FFFFFF" />
                  </Pressable>
                </View>
              )}

              {event.bringItems.map((item) => {
                const isMine =
                  (user && item.claimedByUserId === user.id) ||
                  (!user && guestName.trim() && item.claimedByName === guestName.trim());
                const claimed = Boolean(item.claimedByName);
                return (
                  <View key={item.id} style={styles.hubItemInset}>
                    <View style={{ flex: 1 }}>
                      <Text style={styles.itemTitle}>
                        {item.label} ({item.quantity})
                      </Text>
                      {claimed && (
                        <Text style={styles.claimedText}>
                          {t("eventDetail.claimedBy", { name: item.claimedByName })}
                        </Text>
                      )}
                    </View>
                    <Button
                      label={
                        isMine
                          ? t("eventDetail.unclaim")
                          : claimed
                            ? t("eventDetail.claimed")
                            : t("eventDetail.claim")
                      }
                      variant={isMine ? "outline" : claimed ? "secondary" : "going"}
                      disabled={claimed && !isMine}
                      compact
                      onPress={async () => {
                        try {
                          await mobileApi.toggleClaimBringItem(
                            event.slug,
                            item.id,
                            user ? undefined : guestName.trim() || t("common.guest"),
                          );
                          await refetch();
                        } catch (err) {
                          Alert.alert(
                            t("eventDetail.bringTitle"),
                            err instanceof Error ? err.message : t("common.tryAgain"),
                          );
                        }
                      }}
                    />
                    {event.canManage && (
                      <Pressable
                        onPress={async () => {
                          try {
                            await mobileApi.deleteBringItem(event.slug, item.id);
                            await refetch();
                          } catch (err) {
                            Alert.alert(
                              t("manage.deleteItemLabel"),
                              err instanceof Error ? err.message : t("common.tryAgain"),
                            );
                          }
                        }}
                        style={styles.miniTrashBtn}
                        accessibilityLabel={t("manage.deleteItemLabel")}
                      >
                        <Trash2 size={14} color={C.crimson} />
                      </Pressable>
                    )}
                  </View>
                );
              })}
            </View>
          )}

          {(canStartPoll || canStartBring) && (
            <View style={styles.starterRow}>
              {canStartPoll && (
                <Button
                  label={t("eventDetail.startPoll")}
                  variant="outline"
                  compact
                  icon={<BarChart3 size={14} color={C.ink} />}
                  onPress={() => setShowPollForm(true)}
                />
              )}
              {canStartBring && (
                <Button
                  label={t("eventDetail.startBringList")}
                  variant="outline"
                  compact
                  icon={<PackageCheck size={14} color={C.ink} />}
                  onPress={() => setShowBringForm(true)}
                />
              )}
            </View>
          )}

          {hostCta.footer ? (
            <HostCtaFooterPrompt onCreate={handleHostCtaCreate} onDismiss={handleHostCtaDismiss} />
          ) : null}
        </View>
      </KeyboardFormScrollView>

      {/* Scroll-Triggered Collapsed Poster Top Bar (morphs poster + title into the header) */}
      <Reanimated.View
        pointerEvents="none"
        style={[styles.collapsedTopBar, { height: topBarHeight }, collapsedBarStyle]}
      >
        <View style={StyleSheet.absoluteFill}>
          <EventPosterArt
            coverUrl={event.coverUrl}
            coverPreset={event.coverPreset}
            height={topBarHeight}
          />
          <View style={styles.collapsedTint} />
        </View>

        <Reanimated.View
          style={[
            styles.collapsedTitleWrap,
            {
              paddingTop: insets.top,
              paddingRight: event.canManage ? 124 : user ? 64 : 18,
            },
            collapsedTitleStyle,
          ]}
        >
          <Text style={styles.collapsedTitle} numberOfLines={1}>
            {event.title}
          </Text>
          <Text style={styles.collapsedMeta} numberOfLines={1}>
            {whenLabel}
          </Text>
        </Reanimated.View>
      </Reanimated.View>

      {/* Clean Floating Back Button + Admin Manage Pill */}
      <View
        pointerEvents="box-none"
        style={[styles.floatingBar, { top: insets.top + 8 }]}
      >
        <Pressable
          onPress={handleBack}
          style={styles.backCircle}
          accessibilityLabel={t("common.back")}
        >
          <ChevronLeft size={22} color="#FFFFFF" />
        </Pressable>

        {event.canManage && (
          <Pressable
            onPress={() =>
              router.push({ pathname: "/manage/[slug]", params: { slug: event.slug } })
            }
            style={styles.managePill}
            accessibilityLabel={t("manage.manageEvent")}
          >
            <SlidersHorizontal size={14} color="#FFFFFF" />
            <Text style={styles.managePillText}>{t("manage.button")}</Text>
          </Pressable>
        )}
        {!event.canManage && user ? (
          <Pressable
            onPress={() => safety.openMenu({ type: "event", id: event.id }, event.host)}
            style={styles.backCircle}
            hitSlop={6}
            accessibilityRole="button"
            accessibilityLabel={t("safety.moreActions")}
          >
            <MoreHorizontal size={20} color="#FFFFFF" />
          </Pressable>
        ) : null}
      </View>
      {safety.element}
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: C.canvas },
  screen: { flex: 1, backgroundColor: C.canvas },
  loading: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: C.stage,
  },
  lockedScreen: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: C.stage,
    paddingHorizontal: 24,
  },
  lockedBox: {
    width: "100%",
    maxWidth: 340,
    alignItems: "center",
    gap: 12,
  },
  lockedScreenTitle: {
    fontSize: 22,
    fontWeight: "800",
    color: C.stageInk,
    textAlign: "center",
    letterSpacing: -0.4,
  },
  lockedScreenSub: {
    fontSize: 14,
    lineHeight: 20,
    color: C.stageMuted,
    textAlign: "center",
  },
  heroContainer: {
    height: HERO_HEIGHT,
    width: "100%",
    overflow: "hidden",
    backgroundColor: C.stage,
    position: "relative",
  },
  heroArtWrap: {
    width: "100%",
    height: HERO_HEIGHT,
  },
  heroScrim: {
    position: "absolute",
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    backgroundColor: "rgba(11, 31, 30, 0.24)",
  },
  heroBadgeRow: {
    position: "absolute",
    bottom: 36,
    left: 16,
  },
  sheet: {
    marginTop: -24,
    backgroundColor: C.canvas,
    borderTopLeftRadius: 26,
    borderTopRightRadius: 26,
    paddingHorizontal: 16,
    paddingTop: 20,
    gap: 14,
  },
  leadBlock: {
    gap: 8,
  },
  title: {
    fontSize: 26,
    fontWeight: "800",
    color: C.ink,
    letterSpacing: -0.6,
    lineHeight: 31,
  },
  hostRow: { flexDirection: "row", alignItems: "center", gap: 8 },
  communityHostCard: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    paddingHorizontal: 10,
    paddingVertical: 8,
    borderRadius: festitaRadii.control,
    borderWidth: 1,
    borderColor: C.hairline,
    backgroundColor: C.surface,
  },
  hostText: { fontSize: 13, fontWeight: "700", color: C.ink },
  leadDescription: {
    fontSize: 15,
    lineHeight: 22,
    color: C.ink,
    marginTop: 2,
  },
  sub: { fontSize: 13, color: C.graphite },
  desc: { fontSize: 14, lineHeight: 21, color: C.ink },
  infoBox: {
    backgroundColor: C.surface,
    borderRadius: festitaRadii.poster,
    borderWidth: 1,
    borderColor: C.hairline,
    padding: 14,
    gap: 6,
  },
  dateText: { fontSize: 14, fontWeight: "800", color: C.fiesta },
  venueText: { fontSize: 14, fontWeight: "700", color: C.ink, flex: 1 },
  lockedText: { fontSize: 12, fontWeight: "700", color: C.fiestaDeep },
  accessNote: {
    fontSize: 12,
    fontWeight: "600",
    color: C.verdigrisDeep,
    backgroundColor: C.verdigrisTint,
    paddingHorizontal: 10,
    paddingVertical: 7,
    borderRadius: festitaRadii.control,
  },
  row: { flexDirection: "row", alignItems: "center", gap: 6 },
  between: { flexDirection: "row", alignItems: "center", justifyContent: "space-between" },
  sectionTitle: { fontSize: 16, fontWeight: "800", color: C.ink },
  goingCount: { fontSize: 13, fontWeight: "700", color: C.ink },
  responseRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 7,
  },
  responseBtn: {
    height: 40,
    borderRadius: festitaRadii.pill,
    paddingHorizontal: 8,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 4,
  },
  responsePrimary: { backgroundColor: C.fiesta },
  responseGoing: { backgroundColor: C.verdigris },
  responseInk: { backgroundColor: C.stage },
  responseOutline: {
    backgroundColor: C.surface,
    borderWidth: 1,
    borderColor: C.hairline,
  },
  responseMuted: {
    backgroundColor: C.surfaceMuted,
    borderWidth: 1,
    borderColor: C.hairline,
  },
  responseDanger: { backgroundColor: C.crimson },
  responseTextLight: { fontSize: 12, fontWeight: "700", color: "#FFFFFF" },
  responseTextDark: { fontSize: 12, fontWeight: "700", color: C.ink },
  rsvpRow: { flexDirection: "row", gap: 8, alignItems: "center" },
  attendeeWrap: { flexDirection: "row", flexWrap: "wrap", gap: 8, marginTop: 4 },
  attendeeChip: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    paddingLeft: 4,
    paddingRight: 10,
    paddingVertical: 4,
    borderRadius: festitaRadii.pill,
    backgroundColor: C.canvas,
    borderWidth: 1,
    borderColor: C.hairline,
  },
  attendeeName: { fontSize: 12, fontWeight: "700", color: C.ink },
  broadcastCard: {
    backgroundColor: C.marigoldTint,
    borderRadius: festitaRadii.poster,
    borderWidth: 1,
    borderColor: "rgba(255, 184, 0, 0.45)",
    padding: 14,
    gap: 10,
  },
  broadcastItemRow: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: 8,
  },
  miniTrashBtn: {
    width: 30,
    height: 30,
    borderRadius: 15,
    backgroundColor: C.canvas,
    borderWidth: 1,
    borderColor: C.hairline,
    alignItems: "center",
    justifyContent: "center",
  },
  addItemCircle: {
    width: 42,
    height: 42,
    borderRadius: 21,
    backgroundColor: C.fiesta,
    alignItems: "center",
    justifyContent: "center",
  },
  managePill: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    height: 38,
    paddingHorizontal: 13,
    borderRadius: 19,
    backgroundColor: "rgba(11, 31, 30, 0.78)",
    borderWidth: 1,
    borderColor: "rgba(255, 255, 255, 0.28)",
  },
  managePillText: {
    fontSize: 12,
    fontWeight: "700",
    color: "#FFFFFF",
  },
  jumpChip: {
    alignSelf: "flex-start",
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: festitaRadii.pill,
    borderWidth: 1,
    borderColor: C.hairline,
    backgroundColor: C.surface,
  },
  jumpChipText: { fontSize: 12, fontWeight: "700", color: C.ink },
  hubCard: {
    backgroundColor: C.surface,
    borderRadius: festitaRadii.poster,
    borderWidth: 1,
    borderColor: C.hairline,
    padding: 14,
    gap: 10,
  },
  pollBox: {
    backgroundColor: C.canvas,
    borderRadius: festitaRadii.control,
    borderWidth: 1,
    borderColor: C.hairline,
    padding: 12,
    gap: 6,
  },
  hubItemInset: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    backgroundColor: C.canvas,
    borderRadius: festitaRadii.control,
    borderWidth: 1,
    borderColor: C.hairline,
    padding: 12,
  },
  starterRow: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  itemTitle: { fontSize: 14, fontWeight: "700", color: C.ink },
  claimedText: { fontSize: 12, fontWeight: "600", color: C.verdigris, marginTop: 2 },
  pollOpt: {
    position: "relative",
    overflow: "hidden",
    flexDirection: "row",
    justifyContent: "space-between",
    padding: 11,
    borderRadius: festitaRadii.control,
    borderWidth: 1,
    borderColor: C.hairline,
    backgroundColor: C.canvas,
  },
  pollOptActive: { borderColor: C.fiesta, backgroundColor: C.surface },
  pollFill: {
    position: "absolute",
    top: 0,
    bottom: 0,
    left: 0,
    backgroundColor: "rgba(255, 184, 0, 0.24)",
  },
  collapsedTopBar: {
    position: "absolute",
    top: 0,
    left: 0,
    right: 0,
    overflow: "hidden",
    borderBottomWidth: 1,
    borderBottomColor: "rgba(248, 246, 241, 0.14)",
    justifyContent: "center",
  },
  collapsedTint: {
    position: "absolute",
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    backgroundColor: "rgba(11, 31, 30, 0.76)",
  },
  collapsedTitleWrap: {
    flex: 1,
    justifyContent: "center",
    paddingLeft: 66,
    paddingRight: 18,
  },
  collapsedTitle: {
    fontSize: 16,
    fontWeight: "800",
    color: "#FFFFFF",
    letterSpacing: -0.3,
  },
  collapsedMeta: {
    fontSize: 11,
    fontWeight: "600",
    color: "rgba(248, 246, 241, 0.78)",
    marginTop: 1,
  },
  floatingBar: {
    position: "absolute",
    left: 16,
    right: 16,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  backCircle: {
    width: 38,
    height: 38,
    borderRadius: 19,
    backgroundColor: "rgba(11, 31, 30, 0.68)",
    borderWidth: 1,
    borderColor: "rgba(248, 246, 241, 0.22)",
    alignItems: "center",
    justifyContent: "center",
  },
});
