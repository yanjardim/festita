import * as React from "react";
import {
  Alert,
  Pressable,
  ScrollView,
  StyleSheet,
  Switch,
  Text,
  View,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { useLocalSearchParams, useRouter } from "expo-router";
import * as ImagePicker from "expo-image-picker";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  AlertTriangle,
  BarChart3,
  CheckCircle2,
  ChevronLeft,
  ImagePlus,
  Megaphone,
  PackageCheck,
  Plus,
  Send,
  Shield,
  SlidersHorizontal,
  Ticket,
  Trash2,
  UserPlus,
  Users,
  X,
} from "lucide-react-native";
import {
  EVENT_CATEGORIES,
  type EventCategory,
  type EventDetailDto,
  type EventVisibility,
  type GeoPlaceDto,
  type RsvpAttendeeDto,
} from "@festita/shared";
import { festitaColors, festitaCoverPresets, festitaRadii } from "@festita/design-tokens";
import {
  formatShortDate,
  formatTime24,
  normalizeLocale,
  useTranslation,
} from "@festita/i18n";
import { mobileApi, useMobileAuth } from "@/lib/auth";
import { Button } from "@/components/ui/button";
import { Badge, Input, TicketCard } from "@/components/ui/card";
import { KeyboardFormScrollView } from "@/components/ui/keyboard";
import { EventPosterArt } from "@/components/ui/FestitaMark";
import { UserAvatar } from "@/components/ui/UserAvatar";
import { DateTimeCalendarField } from "@/components/ui/DateTimeCalendarPicker";
import { MobileLocationAddressPicker } from "@/components/ui/LocationAddressPicker";
import { MobilePromotePanel } from "@/components/ui/MobilePromotePanel";
import { MobileTicketsPanel } from "@/components/payments/MobileTicketsPanel";

const C = festitaColors.light;

type ManageTab = "details" | "content" | "people" | "tickets" | "promote" | "status";

export default function MobileManageEventScreen() {
  const { t, i18n } = useTranslation();
  const locale = normalizeLocale(i18n.language);
  const { slug } = useLocalSearchParams<{ slug: string }>();
  const router = useRouter();
  const queryClient = useQueryClient();
  const { user } = useMobileAuth();

  const [tab, setTab] = React.useState<ManageTab>("details");

  const eventQuery = useQuery({
    queryKey: ["mobile-event-manage", slug, user?.id],
    queryFn: () => mobileApi.getEvent(slug),
    enabled: Boolean(slug && user),
  });

  const friendsQuery = useQuery({
    queryKey: ["mobile-friends", user?.id],
    queryFn: () => mobileApi.listFriends(),
    enabled: Boolean(user),
  });

  const event = eventQuery.data?.event ?? null;
  const isPrimaryHost = Boolean(
    user && event && (event.community ? event.canManage : event.host.id === user.id),
  );

  // Details state
  const [hydratedId, setHydratedId] = React.useState<string | null>(null);
  const [title, setTitle] = React.useState("");
  const [description, setDescription] = React.useState("");
  const [category, setCategory] = React.useState<EventCategory>("house_party");
  const [coverPreset, setCoverPreset] = React.useState(festitaCoverPresets[0]!.id);
  const [coverUrl, setCoverUrl] = React.useState<string | null>(null);
  const [uploadingCover, setUploadingCover] = React.useState(false);
  const [startsAt, setStartsAt] = React.useState<Date>(() => new Date());
  const [endsAt, setEndsAt] = React.useState<Date | null>(null);
  const [venueName, setVenueName] = React.useState("");
  const [neighborhood, setNeighborhood] = React.useState("");
  const [address, setAddress] = React.useState("");
  const [accessInstructions, setAccessInstructions] = React.useState("");
  const [revealAddressOnRsvp, setRevealAddressOnRsvp] = React.useState(false);
  const [discussionEnabled, setDiscussionEnabled] = React.useState(true);
  const [latitude, setLatitude] = React.useState(-23.5665);
  const [longitude, setLongitude] = React.useState(-46.6918);
  const [visibility, setVisibility] = React.useState<EventVisibility>("public");
  const [capacity, setCapacity] = React.useState("");
  const [savingDetails, setSavingDetails] = React.useState(false);

  // Content state
  const [broadcastMsg, setBroadcastMsg] = React.useState("");
  const [postingBroadcast, setPostingBroadcast] = React.useState(false);

  const [bringLabel, setBringLabel] = React.useState("");
  const [bringQty, setBringQty] = React.useState("1");
  const [addingBring, setAddingBring] = React.useState(false);

  const [pollQuestion, setPollQuestion] = React.useState("");
  const [pollOptions, setPollOptions] = React.useState<string[]>(["", ""]);
  const [pollAllowMultiple, setPollAllowMultiple] = React.useState(false);
  const [creatingPoll, setCreatingPoll] = React.useState(false);

  // People state
  const [selectedInviteIds, setSelectedInviteIds] = React.useState<string[]>([]);
  const [inviteEmails, setInviteEmails] = React.useState("");
  const [sendingInvites, setSendingInvites] = React.useState(false);
  const [savingCohosts, setSavingCohosts] = React.useState(false);

  // Status state
  const [togglingStatus, setTogglingStatus] = React.useState(false);
  const [deletingEvent, setDeletingEvent] = React.useState(false);

  React.useEffect(() => {
    if (!event || hydratedId === event.id) return;
    setHydratedId(event.id);
    setTitle(event.title);
    setDescription(event.description ?? "");
    setCategory(event.category);
    setCoverPreset(event.coverPreset || festitaCoverPresets[0]!.id);
    setCoverUrl(event.coverUrl ?? null);
    setStartsAt(new Date(event.startsAt));
    setEndsAt(event.endsAt ? new Date(event.endsAt) : null);
    setVenueName(event.venueName);
    setNeighborhood(event.neighborhood);
    setAddress(event.address ?? "");
    setAccessInstructions(event.accessInstructions ?? "");
    setRevealAddressOnRsvp(event.revealAddressOnRsvp);
    setDiscussionEnabled(event.discussionEnabled);
    setLatitude(event.latitude);
    setLongitude(event.longitude);
    setVisibility(event.visibility);
    setCapacity(event.capacity !== null ? String(event.capacity) : "");
  }, [event, hydratedId]);

  const handleBack = () => {
    if (router.canGoBack()) {
      router.back();
    } else {
      router.replace({ pathname: "/event/[slug]", params: { slug } });
    }
  };

  const syncUpdatedEvent = (updated: EventDetailDto) => {
    queryClient.setQueryData(["mobile-event-manage", slug, user?.id], { event: updated });
    void queryClient.invalidateQueries({ queryKey: ["mobile-event", slug] });
    void queryClient.invalidateQueries({ queryKey: ["mobile-schedule"] });
    void queryClient.invalidateQueries({ queryKey: ["mobile-events"] });
  };

  const refreshAll = async () => {
    await eventQuery.refetch();
    void queryClient.invalidateQueries({ queryKey: ["mobile-event", slug] });
    void queryClient.invalidateQueries({ queryKey: ["mobile-schedule"] });
  };

  const handlePickPoster = async () => {
    try {
      const permission = await ImagePicker.requestMediaLibraryPermissionsAsync();
      if (!permission.granted) {
        Alert.alert(t("create.photoAccessTitle"), t("create.photoAccessPosterSub"));
        return;
      }
      const result = await ImagePicker.launchImageLibraryAsync({
        mediaTypes: ["images"],
        allowsEditing: true,
        aspect: [16, 10],
        quality: 0.72,
        base64: true,
      });
      if (result.canceled || !result.assets[0]) return;
      const asset = result.assets[0];
      setUploadingCover(true);
      const rawMime = (asset.mimeType ?? "image/jpeg").toLowerCase();
      const mimeType =
        rawMime === "image/png" || rawMime === "image/webp" ? rawMime : "image/jpeg";
      const ext = mimeType === "image/png" ? "png" : mimeType === "image/webp" ? "webp" : "jpg";
      const filename = asset.fileName ?? `poster.${ext}`;
      const uploaded = asset.base64
        ? await mobileApi.uploadCover({ base64: asset.base64, name: filename, type: mimeType })
        : await mobileApi.uploadCover({ uri: asset.uri, name: filename, type: mimeType });
      setCoverUrl(uploaded.url);
    } catch (err) {
      Alert.alert(
        t("create.uploadFailedTitle"),
        err instanceof Error ? err.message : t("common.tryAgain"),
      );
    } finally {
      setUploadingCover(false);
    }
  };

  const handleSaveDetails = async () => {
    if (!event) return;
    if (!title.trim() || !venueName.trim() || !neighborhood.trim()) {
      Alert.alert(t("create.missingDetailsTitle"), t("create.missingDetailsSub"));
      return;
    }
    setSavingDetails(true);
    try {
      const res = await mobileApi.updateEvent(event.slug, {
        title: title.trim(),
        description: description.trim(),
        category,
        coverUrl,
        coverPreset,
        startsAt: startsAt.toISOString(),
        endsAt: endsAt ? endsAt.toISOString() : null,
        venueName: venueName.trim(),
        neighborhood: neighborhood.trim(),
        address: address.trim(),
        accessInstructions: accessInstructions.trim() || null,
        revealAddressOnRsvp,
        discussionEnabled,
        latitude,
        longitude,
        visibility,
        capacity: capacity.trim() ? Number(capacity) : null,
      });
      syncUpdatedEvent(res.event);
      Alert.alert(t("manage.savedToast"));
    } catch (err) {
      Alert.alert(
        t("manage.saveFailed"),
        err instanceof Error ? err.message : t("common.tryAgain"),
      );
    } finally {
      setSavingDetails(false);
    }
  };

  const handleAddBroadcast = async () => {
    if (!event || !broadcastMsg.trim()) return;
    setPostingBroadcast(true);
    try {
      await mobileApi.addBroadcast(event.slug, broadcastMsg.trim(), true);
      setBroadcastMsg("");
      await refreshAll();
    } catch (err) {
      Alert.alert(
        t("eventDetail.hostUpdates"),
        err instanceof Error ? err.message : t("common.tryAgain"),
      );
    } finally {
      setPostingBroadcast(false);
    }
  };

  const handleDeleteBroadcast = async (id: string) => {
    if (!event) return;
    try {
      await mobileApi.deleteBroadcast(event.slug, id);
      await refreshAll();
    } catch (err) {
      Alert.alert(t("manage.deleteItemLabel"), err instanceof Error ? err.message : t("common.tryAgain"));
    }
  };

  const handleAddBring = async () => {
    if (!event || !bringLabel.trim()) return;
    setAddingBring(true);
    try {
      await mobileApi.addBringItem(event.slug, {
        label: bringLabel.trim(),
        quantity: bringQty.trim() || "1",
      });
      setBringLabel("");
      setBringQty("1");
      await refreshAll();
    } catch (err) {
      Alert.alert(
        t("eventDetail.bringTitle"),
        err instanceof Error ? err.message : t("common.tryAgain"),
      );
    } finally {
      setAddingBring(false);
    }
  };

  const handleDeleteBring = async (id: string) => {
    if (!event) return;
    try {
      await mobileApi.deleteBringItem(event.slug, id);
      await refreshAll();
    } catch (err) {
      Alert.alert(t("manage.deleteItemLabel"), err instanceof Error ? err.message : t("common.tryAgain"));
    }
  };

  const handleCreatePoll = async () => {
    if (!event) return;
    const cleanOptions = pollOptions.map((o) => o.trim()).filter(Boolean);
    if (!pollQuestion.trim() || cleanOptions.length < 2) {
      Alert.alert(t("eventDetail.pollsTitle"), t("eventDetail.pollValidationToast"));
      return;
    }
    setCreatingPoll(true);
    try {
      await mobileApi.createPoll(event.slug, {
        question: pollQuestion.trim(),
        options: cleanOptions,
        allowMultiple: pollAllowMultiple,
      });
      setPollQuestion("");
      setPollOptions(["", ""]);
      setPollAllowMultiple(false);
      await refreshAll();
    } catch (err) {
      Alert.alert(
        t("eventDetail.pollsTitle"),
        err instanceof Error ? err.message : t("common.tryAgain"),
      );
    } finally {
      setCreatingPoll(false);
    }
  };

  const handleDeletePoll = async (id: string) => {
    if (!event) return;
    try {
      await mobileApi.deletePoll(event.slug, id);
      await refreshAll();
    } catch (err) {
      Alert.alert(t("manage.deleteItemLabel"), err instanceof Error ? err.message : t("common.tryAgain"));
    }
  };

  const handleToggleCohost = async (friendUserId: string) => {
    if (!event) return;
    setSavingCohosts(true);
    try {
      const currentIds = event.cohosts.map((c) => c.id);
      const nextIds = currentIds.includes(friendUserId)
        ? currentIds.filter((id) => id !== friendUserId)
        : [...currentIds, friendUserId];
      const res = await mobileApi.updateEvent(event.slug, { cohostIds: nextIds });
      syncUpdatedEvent(res.event);
    } catch (err) {
      Alert.alert(
        t("manage.cohostsTitle"),
        err instanceof Error ? err.message : t("common.tryAgain"),
      );
    } finally {
      setSavingCohosts(false);
    }
  };

  const handleSendInvites = async () => {
    if (!event) return;
    const emails = inviteEmails
      .split(/[,\n]+/)
      .map((s) => s.trim())
      .filter(Boolean);
    if (selectedInviteIds.length === 0 && emails.length === 0) return;
    setSendingInvites(true);
    try {
      const res = await mobileApi.sendInvites(event.slug, {
        userIds: selectedInviteIds,
        circleIds: [],
        emails,
      });
      Alert.alert(
        t("manage.inviteTitle"),
        res.sentCount > 0
          ? t("eventDetail.invitedCountToast", { count: res.sentCount })
          : t("eventDetail.alreadyInvitedToast"),
      );
      setSelectedInviteIds([]);
      setInviteEmails("");
    } catch (err) {
      Alert.alert(
        t("manage.inviteTitle"),
        err instanceof Error ? err.message : t("common.tryAgain"),
      );
    } finally {
      setSendingInvites(false);
    }
  };

  const handleToggleStatus = async () => {
    if (!event) return;
    const nextStatus = event.status === "cancelled" ? "published" : "cancelled";
    setTogglingStatus(true);
    try {
      const res = await mobileApi.updateEvent(event.slug, { status: nextStatus });
      syncUpdatedEvent(res.event);
      Alert.alert(
        nextStatus === "cancelled" ? t("manage.cancelledToast") : t("manage.restoredToast"),
      );
    } catch (err) {
      Alert.alert(t("manage.tabStatusShort"), err instanceof Error ? err.message : t("common.tryAgain"));
    } finally {
      setTogglingStatus(false);
    }
  };

  const confirmDeleteEvent = () => {
    if (!event) return;
    Alert.alert(t("manage.deleteConfirmTitle"), t("manage.deleteConfirmDesc"), [
      { text: t("common.cancel"), style: "cancel" },
      {
        text: t("manage.deleteConfirmBtn"),
        style: "destructive",
        onPress: async () => {
          setDeletingEvent(true);
          try {
            await mobileApi.deleteEvent(event.slug);
            void queryClient.invalidateQueries({ queryKey: ["mobile-schedule"] });
            void queryClient.invalidateQueries({ queryKey: ["mobile-events"] });
            router.replace("/profile");
          } catch (err) {
            Alert.alert(
              t("manage.deleteEventBtn"),
              err instanceof Error ? err.message : t("common.tryAgain"),
            );
          } finally {
            setDeletingEvent(false);
          }
        },
      },
    ]);
  };

  if (eventQuery.isLoading || !event || !event.canManage) {
    return (
      <SafeAreaView style={styles.screen} edges={["top"]}>
        <View style={styles.stageHeader}>
          <Pressable onPress={handleBack} style={styles.backBtn} accessibilityLabel={t("common.back")}>
            <ChevronLeft size={20} color={C.stageInk} />
          </Pressable>
        </View>
        <View style={styles.body}>
          <View style={styles.centerBox}>
            {eventQuery.isLoading ? (
              <Text style={styles.sub}>{t("eventDetail.loading")}</Text>
            ) : (
              <TicketCard style={{ gap: 10 }}>
                <Text style={styles.cardTitle}>{t("manage.noAccessTitle")}</Text>
                <Text style={styles.sub}>{t("manage.noAccessSub")}</Text>
                <Button label={t("manage.backToEvent")} onPress={handleBack} />
              </TicketCard>
            )}
          </View>
        </View>
      </SafeAreaView>
    );
  }

  const acceptedFriends = (friendsQuery.data?.friends ?? []).filter((f) => f.status === "accepted");
  const cohostIdSet = new Set(event.cohosts.map((c) => c.id));
  const groupedAttendees: { label: string; tone: "going" | "marigold"; list: RsvpAttendeeDto[] }[] = [
    {
      label: t("manage.groupGoing", { count: event.attendees.filter((a) => a.status === "going").length }),
      tone: "going",
      list: event.attendees.filter((a) => a.status === "going"),
    },
    {
      label: t("manage.groupMaybe", { count: event.attendees.filter((a) => a.status === "maybe").length }),
      tone: "marigold",
      list: event.attendees.filter((a) => a.status === "maybe"),
    },
    {
      label: t("manage.groupWaitlisted", { count: event.attendees.filter((a) => a.status === "waitlisted").length }),
      tone: "marigold",
      list: event.attendees.filter((a) => a.status === "waitlisted"),
    },
    {
      label: t("manage.groupCantGo", { count: event.attendees.filter((a) => a.status === "cant_go").length }),
      tone: "marigold",
      list: event.attendees.filter((a) => a.status === "cant_go"),
    },
  ];

  return (
    <SafeAreaView style={styles.screen} edges={["top"]}>
      {/* Velvet Frame Backstage Header */}
      <View style={styles.stageHeader}>
        <View style={styles.topRow}>
          <Pressable
            onPress={handleBack}
            style={styles.backBtn}
            accessibilityLabel={t("manage.backToEvent")}
          >
            <ChevronLeft size={20} color={C.stageInk} />
          </Pressable>
          <View style={styles.thumbWrap}>
            <EventPosterArt coverUrl={coverUrl} coverPreset={coverPreset} height={42} />
          </View>
          <View style={{ flex: 1 }}>
            <Text style={styles.stageTitle} numberOfLines={1}>
              {event.title}
            </Text>
            <Text style={styles.stageSub} numberOfLines={1}>
              {t("common.atTime", {
                date: formatShortDate(event.startsAt, locale),
                time: formatTime24(event.startsAt, locale),
              })}
              {", "}
              {t("common.goingCount", { count: event.goingCount })}
            </Text>
          </View>
        </View>

        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={styles.tabRow}
        >
          {(
            [
              { id: "details", label: t("manage.tabDetailsShort"), icon: SlidersHorizontal },
              { id: "content", label: t("manage.tabContentShort"), icon: Megaphone },
              { id: "people", label: t("manage.tabPeopleShort"), icon: Users },
              { id: "tickets", label: t("tickets.manage.tab"), icon: Ticket },
              { id: "promote", label: t("manage.tabPromoteShort"), icon: BarChart3 },
              { id: "status", label: t("manage.tabStatusShort"), icon: Shield },
            ] as const
          ).map((item) => {
            const Icon = item.icon;
            const active = tab === item.id;
            return (
              <Pressable
                key={item.id}
                onPress={() => setTab(item.id)}
                style={[styles.tabPill, active && styles.tabPillActive]}
              >
                <Icon size={13} color={active ? C.ink : C.stageMuted} />
                <Text style={[styles.tabText, active && styles.tabTextActive]}>{item.label}</Text>
              </Pressable>
            );
          })}
        </ScrollView>
      </View>

      {/* Floating Porcelain Linen Sheet */}
      <View style={styles.body}>
        <KeyboardFormScrollView contentContainerStyle={styles.content}>
          {/* TAB 1: DETAILS & POSTER */}
          {tab === "details" && (
            <>
              <View style={styles.posterPreview}>
                <EventPosterArt coverUrl={coverUrl} coverPreset={coverPreset} height={172} />
                <View style={styles.posterActions}>
                  <Pressable
                    onPress={() => void handlePickPoster()}
                    disabled={uploadingCover}
                    style={styles.uploadBtn}
                  >
                    <ImagePlus size={15} color={C.stageInk} />
                    <Text style={styles.uploadBtnText}>
                      {uploadingCover
                        ? t("create.uploading")
                        : coverUrl
                          ? t("create.changePoster")
                          : t("create.uploadPoster")}
                    </Text>
                  </Pressable>
                  {coverUrl && (
                    <Pressable
                      onPress={() => setCoverUrl(null)}
                      style={styles.removePhotoBtn}
                      accessibilityLabel={t("create.removePoster")}
                    >
                      <X size={15} color="#FFFFFF" />
                    </Pressable>
                  )}
                </View>
              </View>

              <View style={styles.field}>
                <Text style={styles.label}>{t("create.orPickBackdrop")}</Text>
                <ScrollView
                  horizontal
                  showsHorizontalScrollIndicator={false}
                  contentContainerStyle={styles.rowGap}
                >
                  {festitaCoverPresets.map((p) => {
                    const active = !coverUrl && coverPreset === p.id;
                    return (
                      <Pressable
                        key={p.id}
                        onPress={() => {
                          setCoverUrl(null);
                          setCoverPreset(p.id);
                        }}
                        style={[
                          styles.presetChip,
                          { backgroundColor: p.bg },
                          active && styles.presetActive,
                        ]}
                      >
                        <Text style={[styles.presetText, { color: p.ink }]}>
                          {t(`coverPresets.${p.id}` as const, { defaultValue: p.label })}
                        </Text>
                      </Pressable>
                    );
                  })}
                </ScrollView>
              </View>

              <View style={styles.field}>
                <Text style={styles.label}>{t("create.eventTitleLabel")}</Text>
                <Input value={title} onChangeText={setTitle} />
              </View>

              <DateTimeCalendarField
                label={t("create.startsLabel")}
                value={startsAt}
                onChange={(next) => setStartsAt(next)}
              />

              <DateTimeCalendarField
                label={t("create.endsLabel")}
                value={endsAt}
                optional
                onChange={(next) => setEndsAt(next)}
                onClear={() => setEndsAt(null)}
              />

              <View style={styles.field}>
                <Text style={styles.label}>{t("create.categoryLabel")}</Text>
                <View style={styles.wrapRow}>
                  {EVENT_CATEGORIES.map((cat) => (
                    <Pressable
                      key={cat}
                      onPress={() => setCategory(cat)}
                      style={[styles.catChip, category === cat && styles.catChipFiesta]}
                    >
                      <Text style={[styles.catText, category === cat && styles.catTextActive]}>
                        {t(`categories.${cat}`)}
                      </Text>
                    </Pressable>
                  ))}
                </View>
              </View>

              <MobileLocationAddressPicker
                latitude={latitude}
                longitude={longitude}
                initialQuery={event.address || `${event.venueName}, ${event.neighborhood}`}
                onCoordinatesChange={(lat, lng) => {
                  setLatitude(lat);
                  setLongitude(lng);
                }}
                onPlaceResolved={(place: GeoPlaceDto, source) => {
                  if (place.address) setAddress(place.address);
                  if (place.neighborhood) setNeighborhood(place.neighborhood);
                  if (
                    source === "search" &&
                    (!venueName.trim() || place.venueName !== place.address)
                  ) {
                    setVenueName(place.venueName);
                  }
                }}
              />

              <View style={styles.field}>
                <Text style={styles.label}>{t("create.venueLabel")}</Text>
                <Input value={venueName} onChangeText={setVenueName} />
              </View>

              <View style={styles.field}>
                <Text style={styles.label}>{t("create.neighborhoodLabel")}</Text>
                <Input value={neighborhood} onChangeText={setNeighborhood} />
              </View>

              <View style={styles.field}>
                <Text style={styles.label}>{t("create.addressLabel")}</Text>
                <Input value={address} onChangeText={setAddress} />
              </View>

              <View style={styles.field}>
                <Text style={styles.label}>{t("create.accessLabel")}</Text>
                <Input
                  placeholder={t("create.accessPlaceholder")}
                  value={accessInstructions}
                  onChangeText={setAccessInstructions}
                />
              </View>

              <View style={styles.switchRow}>
                <View style={{ flex: 1 }}>
                  <Text style={styles.label}>{t("create.revealTitle")}</Text>
                  <Text style={styles.helper}>{t("create.revealSub")}</Text>
                </View>
                <Switch
                  value={revealAddressOnRsvp}
                  onValueChange={setRevealAddressOnRsvp}
                  trackColor={{ false: C.hairline, true: C.fiesta }}
                />
              </View>

              <View style={styles.switchRow}>
                <View style={{ flex: 1 }}>
                  <Text style={styles.label}>{t("create.discussionToggleTitle")}</Text>
                  <Text style={styles.helper}>{t("create.discussionToggleSub")}</Text>
                </View>
                <Switch
                  value={discussionEnabled}
                  onValueChange={setDiscussionEnabled}
                  trackColor={{ false: C.hairline, true: C.fiesta }}
                  accessibilityLabel={t("create.discussionToggleTitle")}
                />
              </View>

              <View style={styles.field}>
                <Text style={styles.label}>{t("create.visibilityLabel")}</Text>
                <View style={styles.wrapRow}>
                  {(
                    event.community
                      ? (["public", "members_only", "invite_only"] as const)
                      : (["public", "friends", "invite_only"] as const)
                  ).map((v) => (
                    <Pressable
                      key={v}
                      onPress={() => setVisibility(v)}
                      style={[styles.catChip, visibility === v && styles.catChipActive]}
                    >
                      <Text style={[styles.catText, visibility === v && styles.catTextActive]}>
                        {t(`visibility.${v}`)}
                      </Text>
                    </Pressable>
                  ))}
                </View>
              </View>

              <View style={styles.field}>
                <Text style={styles.label}>{t("create.capacityLabel")}</Text>
                <Input
                  keyboardType="number-pad"
                  placeholder={t("create.capacityPlaceholder")}
                  value={capacity}
                  onChangeText={setCapacity}
                />
              </View>

              <View style={styles.field}>
                <Text style={styles.label}>{t("create.detailsLabel")}</Text>
                <Input
                  multiline
                  numberOfLines={3}
                  placeholder={t("create.detailsPlaceholder")}
                  value={description}
                  onChangeText={setDescription}
                  style={{ minHeight: 88, borderRadius: festitaRadii.poster, textAlignVertical: "top" }}
                />
              </View>

              <Button
                label={savingDetails ? t("common.saving") : t("common.saveChanges")}
                disabled={savingDetails || uploadingCover}
                onPress={() => void handleSaveDetails()}
              />
            </>
          )}

          {/* TAB 2: ANNOUNCEMENTS, BRING LIST & POLLS */}
          {tab === "content" && (
            <>
              {/* Announcements */}
              <View style={styles.broadcastCard}>
                <View style={styles.row}>
                  <Megaphone size={16} color={C.fiesta} />
                  <Text style={styles.cardTitle}>{t("eventDetail.hostUpdates")}</Text>
                </View>
                <Text style={styles.sub}>{t("eventDetail.hostUpdatesEmpty")}</Text>
                <View style={styles.inlineRow}>
                  <View style={{ flex: 1 }}>
                    <Input
                      placeholder={t("eventDetail.pinUpdatePlaceholder")}
                      value={broadcastMsg}
                      onChangeText={setBroadcastMsg}
                    />
                  </View>
                  <Button
                    label={t("eventDetail.pinUpdateBtn")}
                    compact
                    disabled={postingBroadcast || !broadcastMsg.trim()}
                    icon={<Send size={13} color="#FFFFFF" />}
                    onPress={() => void handleAddBroadcast()}
                  />
                </View>

                {event.broadcasts.map((bc) => (
                  <View key={bc.id} style={styles.itemRow}>
                    <View style={{ flex: 1, gap: 2 }}>
                      <Text style={styles.itemTitle}>{bc.message}</Text>
                      <Text style={styles.sub}>{bc.author.displayName}</Text>
                    </View>
                    <Pressable
                      onPress={() => void handleDeleteBroadcast(bc.id)}
                      style={styles.trashBtn}
                      accessibilityLabel={t("manage.deleteItemLabel")}
                    >
                      <Trash2 size={15} color={C.crimson} />
                    </Pressable>
                  </View>
                ))}
              </View>

              {/* Bring List */}
              <View style={styles.cardBox}>
                <View style={styles.row}>
                  <PackageCheck size={16} color={C.verdigris} />
                  <Text style={styles.cardTitle}>{t("eventDetail.bringTitle")}</Text>
                </View>
                <Text style={styles.sub}>{t("eventDetail.bringSub")}</Text>
                <View style={styles.inlineRow}>
                  <View style={{ flex: 1 }}>
                    <Input
                      placeholder={t("eventDetail.addBringPlaceholder")}
                      value={bringLabel}
                      onChangeText={setBringLabel}
                    />
                  </View>
                  <View style={{ width: 64 }}>
                    <Input
                      placeholder={t("create.qtyPlaceholder")}
                      value={bringQty}
                      onChangeText={setBringQty}
                    />
                  </View>
                  <Pressable
                    onPress={() => void handleAddBring()}
                    disabled={addingBring || !bringLabel.trim()}
                    style={styles.addCircle}
                    accessibilityLabel={t("common.add")}
                  >
                    <Plus size={18} color="#FFFFFF" />
                  </Pressable>
                </View>

                {event.bringItems.length === 0 ? (
                  <Text style={styles.sub}>{t("eventDetail.bringEmpty")}</Text>
                ) : (
                  event.bringItems.map((item) => (
                    <View key={item.id} style={styles.itemRow}>
                      <View style={{ flex: 1, gap: 2 }}>
                        <Text style={styles.itemTitle}>
                          {item.label} ({item.quantity})
                        </Text>
                        {item.claimedByName && (
                          <View style={styles.row}>
                            <CheckCircle2 size={12} color={C.verdigris} />
                            <Text style={styles.claimedText}>
                              {t("eventDetail.claimedBy", { name: item.claimedByName })}
                            </Text>
                          </View>
                        )}
                      </View>
                      <Pressable
                        onPress={() => void handleDeleteBring(item.id)}
                        style={styles.trashBtn}
                        accessibilityLabel={t("manage.deleteItemLabel")}
                      >
                        <Trash2 size={15} color={C.crimson} />
                      </Pressable>
                    </View>
                  ))
                )}
              </View>

              {/* Polls */}
              <View style={styles.cardBox}>
                <View style={styles.row}>
                  <BarChart3 size={16} color={C.fiesta} />
                  <Text style={styles.cardTitle}>{t("eventDetail.pollsTitle")}</Text>
                </View>
                <Text style={styles.sub}>{t("eventDetail.pollsSub")}</Text>

                <View style={styles.pollComposer}>
                  <Input
                    placeholder={t("eventDetail.pollQuestionPlaceholder")}
                    value={pollQuestion}
                    onChangeText={setPollQuestion}
                  />
                  {pollOptions.map((opt, idx) => (
                    <View key={idx} style={styles.inlineRow}>
                      <View style={{ flex: 1 }}>
                        <Input
                          placeholder={t("manage.pollOptionPlaceholder", { num: idx + 1 })}
                          value={opt}
                          onChangeText={(txt) =>
                            setPollOptions((prev) => prev.map((v, i) => (i === idx ? txt : v)))
                          }
                        />
                      </View>
                      {pollOptions.length > 2 && (
                        <Pressable
                          onPress={() =>
                            setPollOptions((prev) => prev.filter((_, i) => i !== idx))
                          }
                          style={styles.trashBtn}
                        >
                          <X size={16} color={C.graphite} />
                        </Pressable>
                      )}
                    </View>
                  ))}
                  {pollOptions.length < 6 && (
                    <Button
                      label={t("manage.addPollOption")}
                      variant="secondary"
                      compact
                      icon={<Plus size={13} color={C.ink} />}
                      onPress={() => setPollOptions((prev) => [...prev, ""])}
                    />
                  )}
                  <View style={styles.switchInline}>
                    <Text style={[styles.sub, { flex: 1 }]}>{t("manage.allowMultipleLabel")}</Text>
                    <Switch
                      value={pollAllowMultiple}
                      onValueChange={setPollAllowMultiple}
                      trackColor={{ false: C.hairline, true: C.fiesta }}
                    />
                  </View>
                  <Button
                    label={t("eventDetail.publishPoll")}
                    disabled={creatingPoll}
                    onPress={() => void handleCreatePoll()}
                  />
                </View>

                {event.polls.length === 0 ? (
                  <Text style={styles.sub}>{t("eventDetail.pollsEmptyMobile")}</Text>
                ) : (
                  event.polls.map((poll) => (
                    <View key={poll.id} style={styles.pollCard}>
                      <View style={styles.between}>
                        <View style={{ flex: 1 }}>
                          <Text style={styles.itemTitle}>{poll.question}</Text>
                          <Text style={styles.sub}>
                            {t("eventDetail.votes", { count: poll.totalVotes })}
                          </Text>
                        </View>
                        <Pressable
                          onPress={() => void handleDeletePoll(poll.id)}
                          style={styles.trashBtn}
                          accessibilityLabel={t("manage.deleteItemLabel")}
                        >
                          <Trash2 size={15} color={C.crimson} />
                        </Pressable>
                      </View>
                      {poll.options.map((opt) => {
                        const pct =
                          poll.totalVotes > 0
                            ? Math.round((opt.voteCount / poll.totalVotes) * 100)
                            : 0;
                        return (
                          <View key={opt.id} style={styles.pollBarRow}>
                            <View style={[styles.pollBarFill, { width: `${pct}%` }]} />
                            <Text style={styles.pollBarLabel}>{opt.label}</Text>
                            <Text style={styles.sub}>
                              {pct}% ({opt.voteCount})
                            </Text>
                          </View>
                        );
                      })}
                    </View>
                  ))
                )}
              </View>
            </>
          )}

          {/* TAB 3: PEOPLE (CO-HOSTS, INVITES, GUESTS) */}
          {tab === "people" && (
            <>
              <View style={styles.cardBox}>
                <Text style={styles.cardTitle}>{t("manage.cohostsTitle")}</Text>
                <Text style={styles.sub}>{t("manage.cohostsSub")}</Text>

                <View style={styles.itemRow}>
                  <UserAvatar
                    name={event.host.displayName}
                    avatarUrl={event.host.avatarUrl}
                    size={34}
                  />
                  <View style={{ flex: 1 }}>
                    <Text style={styles.itemTitle}>{event.host.displayName}</Text>
                    <Text style={styles.sub}>@{event.host.handle}</Text>
                  </View>
                  <Badge label={t("manage.roleHost")} tone="marigold" />
                </View>

                {event.cohosts.map((ch) => (
                  <View key={ch.id} style={styles.itemRow}>
                    <UserAvatar name={ch.displayName} avatarUrl={ch.avatarUrl} size={34} />
                    <View style={{ flex: 1 }}>
                      <Text style={styles.itemTitle}>{ch.displayName}</Text>
                      <Text style={styles.sub}>@{ch.handle}</Text>
                    </View>
                    <Button
                      label={t("manage.deleteItemLabel")}
                      variant="outline"
                      compact
                      disabled={savingCohosts}
                      onPress={() => void handleToggleCohost(ch.id)}
                    />
                  </View>
                ))}

                <Text style={[styles.label, { marginTop: 6 }]}>{t("manage.addCohostTitle")}</Text>
                {acceptedFriends.filter(
                  (f) => f.friend.id !== event.host.id && !cohostIdSet.has(f.friend.id),
                ).length === 0 ? (
                  <Text style={styles.sub}>{t("manage.noFriendsForCohost")}</Text>
                ) : (
                  <View style={styles.wrapRow}>
                    {acceptedFriends
                      .filter(
                        (f) => f.friend.id !== event.host.id && !cohostIdSet.has(f.friend.id),
                      )
                      .map((f) => (
                        <Pressable
                          key={f.friend.id}
                          disabled={savingCohosts}
                          onPress={() => void handleToggleCohost(f.friend.id)}
                          style={styles.friendChip}
                        >
                          <UserAvatar
                            name={f.friend.displayName}
                            avatarUrl={f.friend.avatarUrl}
                            size={22}
                          />
                          <Text style={styles.catText}>{f.friend.displayName}</Text>
                          <Plus size={13} color={C.fiesta} />
                        </Pressable>
                      ))}
                  </View>
                )}
              </View>

              <View style={styles.cardBox}>
                <Text style={styles.cardTitle}>{t("manage.inviteTitle")}</Text>
                <Text style={styles.sub}>{t("manage.inviteSub")}</Text>
                {acceptedFriends.length > 0 && (
                  <View style={styles.wrapRow}>
                    {acceptedFriends.map((f) => {
                      const active = selectedInviteIds.includes(f.friend.id);
                      return (
                        <Pressable
                          key={f.friend.id}
                          onPress={() =>
                            setSelectedInviteIds((prev) =>
                              active
                                ? prev.filter((id) => id !== f.friend.id)
                                : [...prev, f.friend.id],
                            )
                          }
                          style={[styles.friendChip, active && styles.catChipFiesta]}
                        >
                          <UserAvatar
                            name={f.friend.displayName}
                            avatarUrl={f.friend.avatarUrl}
                            size={22}
                          />
                          <Text style={[styles.catText, active && styles.catTextActive]}>
                            {f.friend.displayName}
                          </Text>
                        </Pressable>
                      );
                    })}
                  </View>
                )}
                <Input
                  placeholder={t("eventDetail.inviteByEmailPlaceholder")}
                  value={inviteEmails}
                  onChangeText={setInviteEmails}
                />
                <Button
                  label={t("eventDetail.sendInvitesBtn")}
                  disabled={
                    sendingInvites || (selectedInviteIds.length === 0 && !inviteEmails.trim())
                  }
                  icon={<UserPlus size={14} color="#FFFFFF" />}
                  onPress={() => void handleSendInvites()}
                />
              </View>

              <View style={styles.cardBox}>
                <View style={styles.between}>
                  <Text style={styles.cardTitle}>{t("manage.guestsTitle")}</Text>
                  <Badge
                    label={t("common.goingCount", { count: event.goingCount })}
                    tone="going"
                  />
                </View>

                {event.attendees.length === 0 ? (
                  <Text style={styles.sub}>{t("manage.guestsEmpty")}</Text>
                ) : (
                  groupedAttendees
                    .filter((g) => g.list.length > 0)
                    .map((group) => (
                      <View key={group.label} style={{ gap: 6, marginTop: 4 }}>
                        <Text style={styles.label}>{group.label}</Text>
                        {group.list.map((attendee) => (
                          <View key={attendee.id} style={styles.itemRow}>
                            <UserAvatar
                              name={attendee.displayName}
                              avatarUrl={attendee.avatarUrl}
                              size={32}
                              tone={group.tone}
                            />
                            <View style={{ flex: 1 }}>
                              <Text style={styles.itemTitle}>{attendee.displayName}</Text>
                              {attendee.note ? (
                                <Text style={styles.sub}>“{attendee.note}”</Text>
                              ) : attendee.handle ? (
                                <Text style={styles.sub}>@{attendee.handle}</Text>
                              ) : null}
                            </View>
                            {attendee.plusOnes > 0 && (
                              <Badge
                                label={t("manage.plusOnesBadge", { count: attendee.plusOnes })}
                                tone="neutral"
                              />
                            )}
                          </View>
                        ))}
                      </View>
                    ))
                )}
              </View>
            </>
          )}

          {tab === "tickets" && (
            <MobileTicketsPanel
              event={event}
              isPrimaryHost={isPrimaryHost}
              onUpdated={() => eventQuery.refetch()}
            />
          )}

          {/* TAB 4: PROMOTE & CAMPAIGNS */}
          {tab === "promote" && <MobilePromotePanel event={event} />}

          {/* TAB 5: STATUS & DANGER */}
          {tab === "status" && (
            <>
              <View style={styles.cardBox}>
                <Text style={styles.cardTitle}>
                  {event.status === "cancelled"
                    ? t("manage.restoreEventTitle")
                    : t("manage.cancelEventTitle")}
                </Text>
                <Text style={styles.sub}>
                  {event.status === "cancelled"
                    ? t("manage.restoreEventSub")
                    : t("manage.cancelEventSub")}
                </Text>
                <Button
                  label={
                    event.status === "cancelled"
                      ? t("manage.restoreEventBtn")
                      : t("manage.cancelEventBtn")
                  }
                  variant={event.status === "cancelled" ? "going" : "outline"}
                  disabled={togglingStatus}
                  onPress={() => void handleToggleStatus()}
                />
              </View>

              <View style={[styles.cardBox, styles.dangerBox]}>
                <View style={styles.row}>
                  <AlertTriangle size={16} color={C.crimson} />
                  <Text style={[styles.cardTitle, { color: C.crimson }]}>
                    {t("manage.dangerTitle")}
                  </Text>
                </View>
                <Text style={styles.sub}>
                  {isPrimaryHost ? t("manage.dangerSub") : t("manage.onlyHostCanDelete")}
                </Text>
                {isPrimaryHost && (
                  <Button
                    label={t("manage.deleteEventBtn")}
                    variant="destructive"
                    disabled={deletingEvent}
                    icon={<Trash2 size={14} color="#FFFFFF" />}
                    onPress={confirmDeleteEvent}
                  />
                )}
              </View>
            </>
          )}
        </KeyboardFormScrollView>
      </View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: C.stage },
  stageHeader: {
    backgroundColor: C.stage,
    paddingHorizontal: 16,
    paddingTop: 8,
    paddingBottom: 14,
    gap: 12,
  },
  topRow: { flexDirection: "row", alignItems: "center", gap: 10 },
  backBtn: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: "rgba(248, 246, 241, 0.12)",
    borderWidth: 1,
    borderColor: "rgba(248, 246, 241, 0.18)",
    alignItems: "center",
    justifyContent: "center",
  },
  thumbWrap: {
    width: 56,
    height: 42,
    borderRadius: 10,
    overflow: "hidden",
    borderWidth: 1,
    borderColor: "rgba(248, 246, 241, 0.22)",
  },
  stageTitle: { fontSize: 18, fontWeight: "800", color: C.stageInk, letterSpacing: -0.4 },
  stageSub: { fontSize: 12, fontWeight: "600", color: C.stageMuted, marginTop: 1 },
  tabRow: { gap: 8, paddingRight: 8 },
  tabPill: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    paddingHorizontal: 13,
    paddingVertical: 8,
    borderRadius: festitaRadii.pill,
    backgroundColor: "rgba(248, 246, 241, 0.1)",
    borderWidth: 1,
    borderColor: "rgba(248, 246, 241, 0.16)",
  },
  tabPillActive: { backgroundColor: C.canvas, borderColor: C.canvas },
  tabText: { fontSize: 12, fontWeight: "700", color: C.stageMuted },
  tabTextActive: { color: C.ink },
  body: {
    flex: 1,
    backgroundColor: C.canvas,
    borderTopLeftRadius: 26,
    borderTopRightRadius: 26,
    overflow: "hidden",
  },
  centerBox: { flex: 1, justifyContent: "center", padding: 20 },
  content: { padding: 16, gap: 14, paddingBottom: 42 },
  posterPreview: {
    borderRadius: festitaRadii.ticket,
    overflow: "hidden",
    borderWidth: 1,
    borderColor: C.hairline,
    position: "relative",
  },
  posterActions: {
    position: "absolute",
    right: 12,
    bottom: 12,
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
  },
  uploadBtn: {
    flexDirection: "row",
    alignItems: "center",
    gap: 7,
    backgroundColor: "rgba(11, 31, 30, 0.86)",
    borderWidth: 1,
    borderColor: "rgba(248, 246, 241, 0.25)",
    paddingHorizontal: 13,
    paddingVertical: 8,
    borderRadius: festitaRadii.pill,
  },
  uploadBtnText: { fontSize: 12, fontWeight: "700", color: C.stageInk },
  removePhotoBtn: {
    width: 34,
    height: 34,
    borderRadius: 17,
    backgroundColor: "rgba(217, 45, 32, 0.88)",
    alignItems: "center",
    justifyContent: "center",
  },
  field: { gap: 6 },
  label: { fontSize: 12, fontWeight: "700", color: C.ink },
  helper: { fontSize: 12, color: C.graphite, marginTop: 2 },
  sub: { fontSize: 12, color: C.graphite, lineHeight: 18 },
  row: { flexDirection: "row", alignItems: "center", gap: 6 },
  between: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 8 },
  rowGap: { flexDirection: "row", gap: 8 },
  wrapRow: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  inlineRow: { flexDirection: "row", alignItems: "center", gap: 8 },
  presetChip: {
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderRadius: festitaRadii.pill,
    borderWidth: 2,
    borderColor: "transparent",
  },
  presetActive: { borderColor: C.fiesta },
  presetText: { fontSize: 12, fontWeight: "700" },
  catChip: {
    paddingHorizontal: 13,
    paddingVertical: 8,
    borderRadius: festitaRadii.pill,
    borderWidth: 1,
    borderColor: C.hairline,
    backgroundColor: C.surface,
  },
  catChipActive: { backgroundColor: C.stage, borderColor: C.stage },
  catChipFiesta: { backgroundColor: C.fiesta, borderColor: C.fiesta },
  catText: { fontSize: 12, fontWeight: "700", color: C.ink },
  catTextActive: { color: "#FFFFFF" },
  switchRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    backgroundColor: C.surface,
    padding: 14,
    borderRadius: festitaRadii.poster,
    borderWidth: 1,
    borderColor: C.hairline,
  },
  switchInline: { flexDirection: "row", alignItems: "center", gap: 10 },
  cardBox: {
    backgroundColor: C.surface,
    borderRadius: festitaRadii.poster,
    borderWidth: 1,
    borderColor: C.hairline,
    padding: 14,
    gap: 10,
  },
  dangerBox: {
    borderColor: "rgba(217, 45, 32, 0.35)",
  },
  broadcastCard: {
    backgroundColor: C.marigoldTint,
    borderRadius: festitaRadii.poster,
    borderWidth: 1,
    borderColor: "rgba(255, 184, 0, 0.45)",
    padding: 14,
    gap: 10,
  },
  cardTitle: { fontSize: 16, fontWeight: "800", color: C.ink },
  itemRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    backgroundColor: C.canvas,
    borderRadius: festitaRadii.control,
    borderWidth: 1,
    borderColor: C.hairline,
    padding: 10,
  },
  itemTitle: { fontSize: 14, fontWeight: "700", color: C.ink },
  claimedText: { fontSize: 12, fontWeight: "600", color: C.verdigrisDeep },
  trashBtn: {
    width: 32,
    height: 32,
    borderRadius: 16,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: C.surface,
    borderWidth: 1,
    borderColor: C.hairline,
  },
  addCircle: {
    width: 42,
    height: 42,
    borderRadius: 21,
    backgroundColor: C.fiesta,
    alignItems: "center",
    justifyContent: "center",
  },
  pollComposer: {
    backgroundColor: C.canvas,
    borderRadius: festitaRadii.control,
    borderWidth: 1,
    borderColor: C.hairline,
    padding: 12,
    gap: 8,
  },
  pollCard: {
    backgroundColor: C.canvas,
    borderRadius: festitaRadii.control,
    borderWidth: 1,
    borderColor: C.hairline,
    padding: 12,
    gap: 8,
  },
  pollBarRow: {
    position: "relative",
    overflow: "hidden",
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    backgroundColor: C.surface,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: C.hairline,
    paddingHorizontal: 10,
    paddingVertical: 8,
  },
  pollBarFill: {
    position: "absolute",
    top: 0,
    bottom: 0,
    left: 0,
    backgroundColor: C.marigoldTint,
  },
  pollBarLabel: { fontSize: 13, fontWeight: "600", color: C.ink },
  friendChip: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    paddingLeft: 5,
    paddingRight: 11,
    paddingVertical: 5,
    borderRadius: festitaRadii.pill,
    borderWidth: 1,
    borderColor: C.hairline,
    backgroundColor: C.canvas,
  },
});
