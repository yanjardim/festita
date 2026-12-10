import * as React from "react";
import {
  Alert,
  AppState,
  Keyboard,
  Linking,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Switch,
  Text,
  TextInput,
  View,
  type TextInputInstance,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { useFocusEffect, useLocalSearchParams, useRouter } from "expo-router";
import * as ExpoLinking from "expo-linking";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useForm, useStore, type AnyFieldApi } from "@tanstack/react-form";
import * as ImagePicker from "expo-image-picker";
import Svg, { Defs, Line, LinearGradient, Rect, Stop } from "react-native-svg";
import {
  AlertCircle,
  AlignLeft,
  CalendarDays,
  Check,
  ChevronDown,
  Globe,
  ImagePlus,
  Lock,
  Mail,
  MapPin,
  MessageCircle,
  PencilLine,
  Plus,
  ShoppingBag,
  Ticket,
  Trash2,
  Users,
  X,
} from "lucide-react-native";
import {
  EVENT_CATEGORIES,
  canManageCommunityEvents,
  createEventFormSchema,
  defaultEventVisibilityForCommunity,
  formErrorMessage,
  isValidTicketPrice,
  parsePriceInputToCents,
  toCreateEventRequest,
  type EventFormMessages,
  type EventFormValues,
  type EventVisibility,
  type GeoPlaceDto,
  parseAnalyticsSource,
} from "@festita/shared";
import { festitaColors, festitaCoverPresets, festitaRadii } from "@festita/design-tokens";
import { formatFriendlyDateTime, formatTime24, normalizeLocale, useTranslation } from "@festita/i18n";
import { mobileApi, useMobileAuth } from "@/lib/auth";
import { track } from "@/lib/analytics";
import { Button } from "@/components/ui/button";
import { Input, TicketCard } from "@/components/ui/card";
import { KeyboardFormScrollView } from "@/components/ui/keyboard";
import { EventPosterArt } from "@/components/ui/FestitaMark";
import { DateTimeCalendarField } from "@/components/ui/DateTimeCalendarPicker";
import { MobileLocationAddressPicker } from "@/components/ui/LocationAddressPicker";
import { MobileAdmissionFields, MobilePosterPriceSeal } from "@/components/payments/MobileAdmissionFields";
import { MobileCommunityPennant } from "@/components/communities/MobileCommunityPennant";
import {
  useMoney,
  usePaymentErrorMessage,
  usePaymentsConfig,
  usePayoutAccount,
  usePayoutEstimate,
  useStartPayoutOnboarding,
} from "@/lib/payments";

const C = festitaColors.light;

type RowId = "when" | "where" | "about" | "who" | "entry" | "bring";
type FieldName = keyof EventFormValues;
type RowTone = "done" | "todo" | "warn" | "accent" | "neutral";

/** Which form fields live inside each collapsible row, so errors open the right row. */
const ROW_FIELDS: Record<RowId, readonly FieldName[]> = {
  when: ["startsAt", "endsAt"],
  where: ["venueName", "neighborhood", "address", "accessInstructions"],
  about: ["description"],
  who: ["capacity"],
  entry: ["price"],
  bring: [],
};

const FORM_FIELDS: readonly FieldName[] = [
  "title",
  "startsAt",
  "endsAt",
  "venueName",
  "neighborhood",
  "address",
  "accessInstructions",
  "description",
  "capacity",
  "price",
];

/** Text fields that can receive focus after a failed publish, in screen order. */
const FOCUS_ORDER = [
  "title",
  "venueName",
  "neighborhood",
  "address",
  "accessInstructions",
  "description",
  "capacity",
] as const;

const PERSONAL_VISIBILITY_OPTIONS: ReadonlyArray<{
  value: EventVisibility;
  icon: React.ComponentType<{ size?: number; color?: string }>;
}> = [
  { value: "public", icon: Globe },
  { value: "friends", icon: Users },
  { value: "invite_only", icon: Mail },
];

const COMMUNITY_VISIBILITY_OPTIONS: ReadonlyArray<{
  value: EventVisibility;
  icon: React.ComponentType<{ size?: number; color?: string }>;
}> = [
  { value: "public", icon: Globe },
  { value: "members_only", icon: Lock },
  { value: "invite_only", icon: Mail },
];

function defaultStartDate(): Date {
  const d = new Date();
  d.setDate(d.getDate() + 1);
  d.setHours(19, 30, 0, 0);
  return d;
}

function randomPresetId(): string {
  return festitaCoverPresets[Math.floor(Math.random() * festitaCoverPresets.length)]!.id;
}

function createInitialValues(): EventFormValues {
  return {
    title: "",
    description: "",
    category: "house_party",
    coverPreset: randomPresetId(),
    coverUrl: null,
    startsAt: defaultStartDate(),
    endsAt: null,
    venueName: "",
    neighborhood: "Pinheiros",
    address: "",
    accessInstructions: "",
    revealAddressOnRsvp: false,
    discussionEnabled: true,
    latitude: -23.5665,
    longitude: -46.6918,
    visibility: "public",
    communityId: null,
    capacity: "",
    admission: "free",
    price: "40",
    refundPolicy: "until_48h",
    bringItems: [],
  };
}

function useEventFormMessages(): EventFormMessages {
  const { t } = useTranslation();
  return React.useMemo(
    () => ({
      titleRequired: t("create.errTitleRequired"),
      titleShort: t("create.errTitleShort"),
      startsRequired: t("create.errStartsRequired"),
      startsPast: t("create.errStartsPast"),
      endsBeforeStart: t("create.errEndsBeforeStart"),
      venueRequired: t("create.errVenueRequired"),
      neighborhoodRequired: t("create.errNeighborhoodRequired"),
      tooLong: (max: number) => t("create.errTooLong", { max }),
      capacityInvalid: t("create.errCapacityInvalid"),
      priceInvalid: t("create.errPriceInvalid"),
    }),
    [t],
  );
}

/** True while the software keyboard is open, so the publish dock steps out of the way. */
function useKeyboardOpen(): boolean {
  const [open, setOpen] = React.useState(false);
  React.useEffect(() => {
    const showEvent = Platform.OS === "ios" ? "keyboardWillShow" : "keyboardDidShow";
    const hideEvent = Platform.OS === "ios" ? "keyboardWillHide" : "keyboardDidHide";
    const show = Keyboard.addListener(showEvent, () => setOpen(true));
    const hide = Keyboard.addListener(hideEvent, () => setOpen(false));
    return () => {
      show.remove();
      hide.remove();
    };
  }, []);
  return open;
}

export default function CreateEventScreen() {
  const { t, i18n } = useTranslation();
  const locale = normalizeLocale(i18n.language);
  const { user } = useMobileAuth();
  const router = useRouter();
  const queryClient = useQueryClient();
  const { communityId: routeCommunityId, source: routeSource } = useLocalSearchParams<{
    communityId?: string;
    source?: string;
  }>();
  const keyboardOpen = useKeyboardOpen();
  const messages = useEventFormMessages();
  const schema = React.useMemo(() => createEventFormSchema(messages), [messages]);

  const titleRef = React.useRef<TextInputInstance>(null);
  const venueRef = React.useRef<TextInputInstance>(null);
  const neighborhoodRef = React.useRef<TextInputInstance>(null);
  const addressRef = React.useRef<TextInputInstance>(null);
  const accessRef = React.useRef<TextInputInstance>(null);
  const descriptionRef = React.useRef<TextInputInstance>(null);
  const capacityRef = React.useRef<TextInputInstance>(null);
  const refs: Record<(typeof FOCUS_ORDER)[number], React.RefObject<TextInputInstance | null>> = {
    title: titleRef,
    venueName: venueRef,
    neighborhood: neighborhoodRef,
    address: addressRef,
    accessInstructions: accessRef,
    description: descriptionRef,
    capacity: capacityRef,
  };

  const defaultValues = React.useMemo<EventFormValues>(createInitialValues, []);
  const firstFocusRef = React.useRef(true);
  const [openRows, setOpenRows] = React.useState<ReadonlySet<RowId>>(() => new Set());
  const [titleFocused, setTitleFocused] = React.useState(false);
  const [newBringLabel, setNewBringLabel] = React.useState("");
  const [newBringQty, setNewBringQty] = React.useState("1");

  const form = useForm({
    defaultValues,
    validators: { onMount: schema, onChange: schema },
    onSubmit: async ({ value }) => {
      if (paidBlocker) return;
      try {
        const res = await mobileApi.createEvent(
          toCreateEventRequest(value, Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC"),
        );
        void queryClient.invalidateQueries({ queryKey: ["mobile-events"] });
        void queryClient.invalidateQueries({ queryKey: ["mobile-communities"] });
        if (selectedCommunity) {
          void queryClient.invalidateQueries({ queryKey: ["mobile-community", selectedCommunity.slug] });
        }
        form.reset(createInitialValues());
        setOpenRows(new Set());
        setNewBringLabel("");
        setNewBringQty("1");
        router.push({ pathname: "/event/[slug]", params: { slug: res.event.slug } });
      } catch (err) {
        Alert.alert(
          t("create.publishFailedTitle"),
          value.admission === "paid"
            ? paymentErrorMessage(err)
            : err instanceof Error
              ? err.message
              : t("common.tryAgain"),
        );
      }
    },
  });

  // Each time the form is opened (the tab stays mounted, so on focus), once signed in.
  // `source` is consumed so a later tap on the tab isn't credited to the same prompt.
  // Read through a ref: clearing the param must not re-run the effect and count twice.
  const signedIn = Boolean(user);
  const routeSourceRef = React.useRef(routeSource);
  routeSourceRef.current = routeSource;
  useFocusEffect(
    React.useCallback(() => {
      if (!signedIn) return;
      const raw = routeSourceRef.current;
      const source = parseAnalyticsSource(raw);
      track("event_create_started", source ? { source } : undefined);
      if (raw !== undefined) router.setParams({ source: undefined });
    }, [signedIn, router]),
  );

  // Assign a fresh random backdrop when entering the Create tab with an untouched form.
  useFocusEffect(
    React.useCallback(() => {
      if (firstFocusRef.current) {
        firstFocusRef.current = false;
        return;
      }
      const v = form.state.values;
      if (!form.state.isDirty && !v.coverUrl && !v.title.trim() && !v.venueName.trim()) {
        form.setFieldValue("coverPreset", randomPresetId(), { dontUpdateMeta: true });
      }
    }, [form]),
  );

  const values = useStore(form.store, (s) => s.values);
  const fieldMeta = useStore(form.store, (s) => s.fieldMeta);
  const submissionAttempts = useStore(form.store, (s) => s.submissionAttempts);
  const isSubmitting = useStore(form.store, (s) => s.isSubmitting);

  const myCommunitiesQuery = useQuery({
    queryKey: ["mobile-my-communities", user?.id],
    queryFn: () => mobileApi.listMyCommunities(),
    enabled: Boolean(user),
  });
  const manageableCommunities = React.useMemo(
    () =>
      (myCommunitiesQuery.data?.communities ?? []).filter(
        (c) => canManageCommunityEvents(c.myRole) && !c.archivedAt,
      ),
    [myCommunitiesQuery.data],
  );
  const selectedCommunity = React.useMemo(
    () => manageableCommunities.find((c) => c.id === values.communityId) ?? null,
    [manageableCommunities, values.communityId],
  );

  const appliedRouteCommunityRef = React.useRef<string | null>(null);
  React.useEffect(() => {
    if (!routeCommunityId || appliedRouteCommunityRef.current === routeCommunityId) return;
    const match = manageableCommunities.find((c) => c.id === routeCommunityId);
    if (!match) return;
    appliedRouteCommunityRef.current = routeCommunityId;
    form.setFieldValue("communityId", match.id);
    form.setFieldValue("visibility", defaultEventVisibilityForCommunity(match.visibility));
  }, [routeCommunityId, manageableCommunities, form]);

  const [uploadingCover, setUploadingCover] = React.useState(false);
  const [startingCommunityOnboarding, setStartingCommunityOnboarding] = React.useState(false);
  const isPaid = values.admission === "paid";
  const priceCents = parsePriceInputToCents(values.price);
  const priceValid = isValidTicketPrice(priceCents);
  const personalPayoutQuery = usePayoutAccount(Boolean(user) && isPaid && !selectedCommunity);
  const communityPayoutQuery = useQuery({
    queryKey: ["community-payout-account", selectedCommunity?.slug],
    queryFn: () => mobileApi.getCommunityPayoutAccount(selectedCommunity!.slug),
    enabled: Boolean(user) && isPaid && Boolean(selectedCommunity),
  });
  const refetchCommunityPayout = communityPayoutQuery.refetch;
  React.useEffect(() => {
    if (!user || !isPaid || !selectedCommunity) return;
    const sub = AppState.addEventListener("change", (state) => {
      if (state === "active") void refetchCommunityPayout();
    });
    return () => sub.remove();
  }, [user, isPaid, selectedCommunity, refetchCommunityPayout]);

  const payoutQuery = selectedCommunity ? communityPayoutQuery : personalPayoutQuery;
  const payoutAccount = payoutQuery.data?.account ?? null;
  const payoutsReady = Boolean(payoutAccount?.chargesEnabled);
  const canConnectPayouts = !selectedCommunity || selectedCommunity.myRole === "owner";
  const onboarding = useStartPayoutOnboarding("/create");
  const startActiveOnboarding = async () => {
    if (!selectedCommunity) {
      await onboarding.start();
      return;
    }
    setStartingCommunityOnboarding(true);
    try {
      const { account } = await mobileApi.startCommunityPayoutOnboarding(
        selectedCommunity.slug,
        ExpoLinking.createURL("/create"),
      );
      queryClient.setQueryData(["community-payout-account", selectedCommunity.slug], { account });
      if (account.onboardingUrl) await Linking.openURL(account.onboardingUrl);
    } finally {
      setStartingCommunityOnboarding(false);
    }
  };
  const estimate = usePayoutEstimate(isPaid ? priceCents : null);
  const paymentsConfig = usePaymentsConfig();
  const money = useMoney();
  const paymentErrorMessage = usePaymentErrorMessage();
  const paidBlocker = !isPaid
    ? null
    : !priceValid
      ? t("tickets.create.publishBlockedPrice")
      : !payoutsReady
        ? canConnectPayouts
          ? t("tickets.create.publishBlockedPayouts")
          : t("communities.settings.payoutsOwnerOnly")
        : null;
  const visibilityOptions = selectedCommunity ? COMMUNITY_VISIBILITY_OPTIONS : PERSONAL_VISIBILITY_OPTIONS;

  const toggleRow = (id: RowId) =>
    setOpenRows((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

  /** Errors show once a field has been left or publish was attempted, never while typing. */
  const shownError = (name: FieldName): string | null => {
    const meta = fieldMeta[name];
    if (!meta || !(meta.isBlurred || submissionAttempts > 0)) return null;
    return formErrorMessage(meta.errors);
  };
  const errorFor = (field: AnyFieldApi) =>
    field.state.meta.isBlurred || submissionAttempts > 0 ? formErrorMessage(field.state.meta.errors) : null;
  const rowError = (id: RowId) => ROW_FIELDS[id].map(shownError).find(Boolean) ?? null;
  const invalidCount = submissionAttempts > 0 ? FORM_FIELDS.filter((n) => fieldMeta[n]?.errors?.length).length : 0;

  const submitForm = async () => {
    await form.handleSubmit();
    const invalid = FORM_FIELDS.filter((name) => form.getFieldMeta(name)?.errors.length);
    if (invalid.length === 0) return;

    const rowsWithErrors = (Object.keys(ROW_FIELDS) as RowId[]).filter((id) =>
      ROW_FIELDS[id].some((f) => invalid.includes(f)),
    );
    if (rowsWithErrors.length > 0) {
      setOpenRows((prev) => new Set([...prev, ...rowsWithErrors]));
    }

    const firstText = FOCUS_ORDER.find((name) => invalid.includes(name));
    if (firstText) {
      setTimeout(() => refs[firstText].current?.focus(), 80);
    }
  };

  const handlePlaceResolved = (place: GeoPlaceDto, source: "search" | "map") => {
    if (place.address) form.setFieldValue("address", place.address);
    if (place.neighborhood) form.setFieldValue("neighborhood", place.neighborhood);
    const venue = form.getFieldValue("venueName").trim();
    if (source === "search" && (!venue || place.venueName !== place.address)) {
      form.setFieldValue("venueName", place.venueName);
    } else if (!venue && place.venueName) {
      form.setFieldValue("venueName", place.venueName);
    }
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
      const mimeType = rawMime === "image/png" || rawMime === "image/webp" ? rawMime : "image/jpeg";
      const ext = mimeType === "image/png" ? "png" : mimeType === "image/webp" ? "webp" : "jpg";
      const filename = asset.fileName ?? `poster.${ext}`;

      const uploaded = asset.base64
        ? await mobileApi.uploadCover({ base64: asset.base64, name: filename, type: mimeType })
        : await mobileApi.uploadCover({ uri: asset.uri, name: filename, type: mimeType });
      form.setFieldValue("coverUrl", uploaded.url);
    } catch (err) {
      Alert.alert(
        t("create.uploadFailedTitle"),
        err instanceof Error ? err.message : t("common.tryAgain"),
      );
    } finally {
      setUploadingCover(false);
    }
  };

  const addBringItem = () => {
    const label = newBringLabel.trim();
    if (!label) return;
    form.pushFieldValue("bringItems", { label, quantity: newBringQty.trim() || "1" });
    setNewBringLabel("");
    setNewBringQty("1");
  };

  // --- Live summaries displayed on the poster and inside each collapsible row ---
  const whenSummary = values.startsAt
    ? values.endsAt
      ? t("create.summaryWhenRange", {
          start: formatFriendlyDateTime(values.startsAt, locale),
          end: formatTime24(values.endsAt, locale),
        })
      : formatFriendlyDateTime(values.startsAt, locale)
    : t("create.errStartsRequired");
  const venue = values.venueName.trim();
  const whereDone = Boolean(venue && values.neighborhood.trim());
  const whereSummary = venue
    ? [venue, values.neighborhood.trim()].filter(Boolean).join(", ")
    : t("create.summaryWhereEmpty");
  const capacityCount = Number(values.capacity.trim());
  const whoParts = [
    ...(selectedCommunity ? [selectedCommunity.name] : []),
    t(`visibility.${values.visibility}`),
    values.capacity.trim() && capacityCount > 0
      ? t("create.summaryCapacity", { count: capacityCount })
      : t("create.summaryNoLimit"),
  ];
  const whoSummary = whoParts.join(" · ");
  const entrySummary = !isPaid
    ? t("tickets.manage.free")
    : !priceValid || priceCents === null
      ? t("create.summaryPriceMissing")
      : !payoutsReady
        ? `${money(priceCents)} · ${t("create.summaryPayoutsMissing").toLowerCase()}`
        : money(priceCents);
  const aboutSummary = values.description.trim() || t("create.summaryAboutEmpty");
  const bringSummary = values.bringItems.length
    ? t("create.summaryBring", { count: values.bringItems.length })
    : t("create.summaryBringEmpty");

  const titleError = shownError("title");
  const hasTitle = values.title.trim().length > 0;

  const statusText = paidBlocker
    ? paidBlocker
    : invalidCount > 0
      ? t("create.fixFields", { count: invalidCount })
      : t("create.publishHint");
  const hasStatusWarning = Boolean(paidBlocker || invalidCount > 0);

  return (
    <SafeAreaView style={styles.screen} edges={["top"]}>
      <View style={styles.stageHeader}>
        <Text style={styles.stageTitle}>{t("create.title")}</Text>
        <Text style={styles.stageSub}>{t("create.subtitle")}</Text>
      </View>

      <View style={styles.body}>
        {!user ? (
          <View style={styles.authGate}>
            <TicketCard style={{ gap: 12 }}>
              <Text style={styles.heading}>{t("create.signInTitle")}</Text>
              <Text style={styles.sub}>{t("create.signInMobileSub")}</Text>
              <Button label={t("create.goToProfile")} onPress={() => router.push("/profile")} />
            </TicketCard>
          </View>
        ) : (
          <>
            <KeyboardFormScrollView contentContainerStyle={styles.content} showsVerticalScrollIndicator={false}>
              {/* Single Festita Ticket card: random poster on top, perforated stub below. */}
              <View style={styles.ticketShell}>
                {/* Poster hero: random preset on entry (no picker), optional photo upload, editable title. */}
                <View style={styles.posterWrap}>
                  <View style={StyleSheet.absoluteFill} pointerEvents="none">
                    <EventPosterArt coverUrl={values.coverUrl} coverPreset={values.coverPreset} height={340} />
                  </View>

                  <Svg
                    style={StyleSheet.absoluteFill}
                    viewBox="0 0 100 100"
                    preserveAspectRatio="none"
                    pointerEvents="none"
                  >
                    <Defs>
                      <LinearGradient id="create-poster-scrim" x1="0" y1="0" x2="0" y2="1">
                        <Stop offset="0" stopColor="#0B1F1E" stopOpacity="0.2" />
                        <Stop offset="0.45" stopColor="#0B1F1E" stopOpacity="0.28" />
                        <Stop offset="1" stopColor="#0B1F1E" stopOpacity="0.86" />
                      </LinearGradient>
                    </Defs>
                    <Rect x="0" y="0" width="100" height="100" fill="url(#create-poster-scrim)" />
                  </Svg>

                  {isPaid && priceValid && priceCents !== null && <MobilePosterPriceSeal priceCents={priceCents} />}

                  <View style={styles.posterTopRow}>
                    <Pressable
                      onPress={() => void handlePickPoster()}
                      disabled={uploadingCover}
                      style={({ pressed }) => [styles.uploadBtn, pressed && { opacity: 0.85 }]}
                    >
                      <ImagePlus size={14} color="#FFFFFF" />
                      <Text style={styles.uploadBtnText}>
                        {uploadingCover
                          ? t("create.uploading")
                          : values.coverUrl
                            ? t("create.changePoster")
                            : t("create.uploadPhoto")}
                      </Text>
                    </Pressable>
                    {values.coverUrl && (
                      <Pressable
                        onPress={() => form.setFieldValue("coverUrl", null)}
                        style={({ pressed }) => [styles.removePhotoBtn, pressed && { opacity: 0.85 }]}
                        accessibilityLabel={t("create.removePoster")}
                      >
                        <X size={14} color="#FFFFFF" />
                      </Pressable>
                    )}
                  </View>

                  <View style={styles.posterBottom}>
                    <View style={styles.posterBadgeRow}>
                      <View style={styles.posterCategoryBadge}>
                        <Text style={styles.posterCategoryText}>{t(`categories.${values.category}`)}</Text>
                      </View>
                      {selectedCommunity && (
                        <View style={styles.posterCommunityBadge}>
                          <MobileCommunityPennant
                            name={selectedCommunity.name}
                            accent={selectedCommunity.accent}
                            avatarUrl={selectedCommunity.avatarUrl}
                            size="xs"
                          />
                          <Text style={styles.posterCategoryText} numberOfLines={1}>
                            {selectedCommunity.name}
                          </Text>
                        </View>
                      )}
                    </View>

                    <form.Field name="title">
                      {(field) => (
                        <>
                          <View style={[styles.posterTitleWrap, titleFocused && styles.posterTitleWrapFocused]}>
                            <TextInput
                              ref={titleRef}
                              multiline
                              maxLength={120}
                              placeholder={t("create.posterTitlePlaceholder")}
                              placeholderTextColor="rgba(255, 255, 255, 0.65)"
                              value={field.state.value}
                              onFocus={() => setTitleFocused(true)}
                              onBlur={() => {
                                setTitleFocused(false);
                                field.handleBlur();
                              }}
                              onChangeText={(next) => field.handleChange(next.replace(/\n/g, " "))}
                              returnKeyType="done"
                              blurOnSubmit
                              accessibilityLabel={t("create.eventTitleLabel")}
                              style={styles.posterTitleInput}
                            />
                            {!hasTitle && <PencilLine size={18} color="rgba(255, 255, 255, 0.65)" style={styles.titlePencil} />}
                          </View>

                          {titleError && (
                            <View style={styles.posterErrorPill}>
                              <AlertCircle size={13} color="#FFFFFF" />
                              <Text style={styles.posterErrorText}>{titleError}</Text>
                            </View>
                          )}
                        </>
                      )}
                    </form.Field>

                    <View style={styles.posterMetaRow}>
                      <View style={styles.posterMetaItem}>
                        <CalendarDays size={13} color={C.marigold} />
                        <Text style={styles.posterMetaText} numberOfLines={1}>
                          {whenSummary}
                        </Text>
                      </View>
                      {venue ? (
                        <View style={styles.posterMetaItem}>
                          <MapPin size={13} color={C.marigold} />
                          <Text style={styles.posterMetaText} numberOfLines={1}>
                            {whereSummary}
                          </Text>
                        </View>
                      ) : null}
                    </View>
                  </View>
                </View>

                {/* Category strip */}
                <form.Field name="category">
                  {(field) => (
                    <ScrollView
                      horizontal
                      showsHorizontalScrollIndicator={false}
                      contentContainerStyle={styles.categoryRow}
                      accessibilityRole="radiogroup"
                      accessibilityLabel={t("create.categoryLabel")}
                    >
                      {EVENT_CATEGORIES.map((cat) => {
                        const selected = field.state.value === cat;
                        return (
                          <Pressable
                            key={cat}
                            accessibilityRole="radio"
                            accessibilityState={{ checked: selected }}
                            onPress={() => field.handleChange(cat)}
                            style={[styles.catChip, selected && styles.catChipActive]}
                          >
                            <Text style={[styles.catText, selected && styles.catTextActive]}>
                              {t(`categories.${cat}`)}
                            </Text>
                          </Pressable>
                        );
                      })}
                    </ScrollView>
                  )}
                </form.Field>

                {/* Perforated ticket tear line with side punch-outs */}
                <TicketPerforation />

                {/* Essential rows: When & Where */}
                <View style={styles.rowsSection}>
                  <DetailRow
                    icon={CalendarDays}
                    label={t("create.rowWhen")}
                    summary={whenSummary}
                    tone={values.startsAt ? "done" : "todo"}
                    error={rowError("when")}
                    open={openRows.has("when")}
                    onToggle={() => toggleRow("when")}
                  >
                    <form.Field name="startsAt">
                      {(field) => (
                        <View>
                          <DateTimeCalendarField
                            label={t("create.startsLabel")}
                            value={field.state.value}
                            onChange={(next) => {
                              field.handleChange(next);
                              field.handleBlur();
                            }}
                          />
                          <FieldError error={errorFor(field)} />
                        </View>
                      )}
                    </form.Field>

                    <form.Field name="endsAt">
                      {(field) => (
                        <View>
                          <DateTimeCalendarField
                            label={t("create.endsLabel")}
                            value={field.state.value}
                            optional
                            onChange={(next) => {
                              field.handleChange(next);
                              field.handleBlur();
                            }}
                            onClear={() => {
                              field.handleChange(null);
                              field.handleBlur();
                            }}
                          />
                          <FieldError error={errorFor(field)} />
                        </View>
                      )}
                    </form.Field>
                  </DetailRow>

                  <View style={styles.rowSeparator} />

                  <DetailRow
                    icon={MapPin}
                    label={t("create.rowWhere")}
                    summary={whereSummary}
                    tone={whereDone ? "done" : "todo"}
                    badge={!whereDone ? t("create.requiredBadge") : undefined}
                    error={rowError("where")}
                    open={openRows.has("where")}
                    onToggle={() => toggleRow("where")}
                  >
                    <MobileLocationAddressPicker
                      latitude={values.latitude}
                      longitude={values.longitude}
                      onCoordinatesChange={(lat, lng) => {
                        form.setFieldValue("latitude", lat);
                        form.setFieldValue("longitude", lng);
                      }}
                      onPlaceResolved={handlePlaceResolved}
                    />

                    <form.Field name="venueName">
                      {(field) => (
                        <FieldBlock label={t("create.venueLabel")} error={errorFor(field)}>
                          <Input
                            ref={venueRef}
                            placeholder={t("create.venuePlaceholder")}
                            value={field.state.value}
                            onBlur={field.handleBlur}
                            onChangeText={field.handleChange}
                            returnKeyType="next"
                            onSubmitEditing={() => neighborhoodRef.current?.focus()}
                            style={errorFor(field) ? styles.inputError : undefined}
                          />
                        </FieldBlock>
                      )}
                    </form.Field>

                    <form.Field name="neighborhood">
                      {(field) => (
                        <FieldBlock label={t("create.neighborhoodLabel")} error={errorFor(field)}>
                          <Input
                            ref={neighborhoodRef}
                            placeholder={t("create.neighborhoodPlaceholder")}
                            value={field.state.value}
                            onBlur={field.handleBlur}
                            onChangeText={field.handleChange}
                            returnKeyType="next"
                            onSubmitEditing={() => addressRef.current?.focus()}
                            style={errorFor(field) ? styles.inputError : undefined}
                          />
                        </FieldBlock>
                      )}
                    </form.Field>

                    <form.Field name="address">
                      {(field) => (
                        <FieldBlock label={t("create.addressLabel")} error={errorFor(field)}>
                          <Input
                            ref={addressRef}
                            placeholder={t("create.addressPlaceholder")}
                            value={field.state.value}
                            onBlur={field.handleBlur}
                            onChangeText={field.handleChange}
                            returnKeyType="next"
                            onSubmitEditing={() => accessRef.current?.focus()}
                            style={errorFor(field) ? styles.inputError : undefined}
                          />
                        </FieldBlock>
                      )}
                    </form.Field>

                    <form.Field name="accessInstructions">
                      {(field) => (
                        <FieldBlock label={t("create.accessLabel")} error={errorFor(field)}>
                          <Input
                            ref={accessRef}
                            placeholder={t("create.accessPlaceholder")}
                            value={field.state.value}
                            onBlur={field.handleBlur}
                            onChangeText={field.handleChange}
                            returnKeyType="done"
                            style={errorFor(field) ? styles.inputError : undefined}
                          />
                        </FieldBlock>
                      )}
                    </form.Field>

                    <form.Field name="revealAddressOnRsvp">
                      {(field) => (
                        <View style={styles.inlineSwitchCard}>
                          <Lock size={16} color={C.graphite} style={{ marginTop: 2 }} />
                          <View style={{ flex: 1 }}>
                            <Text style={styles.label}>{t("create.revealTitle")}</Text>
                            <Text style={styles.helper}>{t("create.revealSub")}</Text>
                          </View>
                          <Switch
                            value={field.state.value}
                            onValueChange={field.handleChange}
                            trackColor={{ false: C.hairline, true: C.fiesta }}
                            accessibilityLabel={t("create.revealTitle")}
                          />
                        </View>
                      )}
                    </form.Field>
                  </DetailRow>
                </View>

                {/* Optional details group */}
                <View style={styles.moreSectionHeader}>
                  <Text style={styles.moreSectionLabel}>{t("create.moreOptionsLabel")}</Text>
                </View>

                <View style={styles.rowsSection}>
                  <DetailRow
                    icon={AlignLeft}
                    label={t("create.rowAbout")}
                    summary={aboutSummary}
                    muted={!values.description.trim()}
                    tone="neutral"
                    error={rowError("about")}
                    open={openRows.has("about")}
                    onToggle={() => toggleRow("about")}
                  >
                    <form.Field name="description">
                      {(field) => (
                        <FieldBlock label={t("create.detailsLabel")} error={errorFor(field)}>
                          <Input
                            ref={descriptionRef}
                            multiline
                            placeholder={t("create.detailsPlaceholder")}
                            value={field.state.value}
                            onBlur={field.handleBlur}
                            onChangeText={field.handleChange}
                            style={[styles.multiline, errorFor(field) ? styles.inputError : undefined]}
                          />
                        </FieldBlock>
                      )}
                    </form.Field>
                  </DetailRow>

                  <View style={styles.rowSeparator} />

                  <DetailRow
                    icon={Users}
                    label={t("create.rowWho")}
                    summary={whoSummary}
                    tone="neutral"
                    error={rowError("who")}
                    open={openRows.has("who")}
                    onToggle={() => toggleRow("who")}
                  >
                    {manageableCommunities.length > 0 && (
                      <View style={{ gap: 8 }}>
                        <Text style={styles.label}>{t("communities.hosting.hostAs")}</Text>
                        <ScrollView
                          horizontal
                          showsHorizontalScrollIndicator={false}
                          contentContainerStyle={{ gap: 8 }}
                        >
                          <Pressable
                            onPress={() => {
                              form.setFieldValue("communityId", null);
                              if (values.visibility === "members_only") {
                                form.setFieldValue("visibility", "public");
                              }
                            }}
                            style={[styles.hostChip, !selectedCommunity && styles.hostChipActive]}
                          >
                            <Text
                              style={[
                                styles.hostChipText,
                                !selectedCommunity && styles.hostChipTextActive,
                              ]}
                            >
                              {t("communities.hosting.personal")}
                            </Text>
                          </Pressable>
                          {manageableCommunities.map((c) => {
                            const active = selectedCommunity?.id === c.id;
                            return (
                              <Pressable
                                key={c.id}
                                onPress={() => {
                                  form.setFieldValue("communityId", c.id);
                                  form.setFieldValue(
                                    "visibility",
                                    defaultEventVisibilityForCommunity(c.visibility),
                                  );
                                }}
                                style={[styles.hostChip, active && styles.hostChipActive]}
                              >
                                <MobileCommunityPennant
                                  name={c.name}
                                  accent={c.accent}
                                  avatarUrl={c.avatarUrl}
                                  size="xs"
                                />
                                <Text
                                  style={[styles.hostChipText, active && styles.hostChipTextActive]}
                                  numberOfLines={1}
                                >
                                  {c.name}
                                </Text>
                              </Pressable>
                            );
                          })}
                        </ScrollView>
                      </View>
                    )}

                    <form.Field name="visibility">
                      {(field) => (
                        <View style={{ gap: 8 }}>
                          <Text style={styles.label}>{t("create.visibilityLabel")}</Text>
                          <View style={styles.visibilityStack} accessibilityRole="radiogroup">
                            {visibilityOptions.map(({ value, icon: Icon }) => {
                              const selected = field.state.value === value;
                              return (
                                <Pressable
                                  key={value}
                                  accessibilityRole="radio"
                                  accessibilityState={{ checked: selected }}
                                  onPress={() => field.handleChange(value)}
                                  style={[styles.visCard, selected && styles.visCardActive]}
                                >
                                  <View style={[styles.visIconBox, selected && styles.visIconBoxActive]}>
                                    <Icon size={15} color={selected ? C.marigold : C.graphite} />
                                  </View>
                                  <View style={{ flex: 1 }}>
                                    <Text style={[styles.visTitle, selected && { color: C.stageInk }]}>
                                      {t(`visibility.${value}`)}
                                    </Text>
                                    <Text style={[styles.visHint, selected && { color: C.stageMuted }]}>
                                      {t(`create.visibilityHints.${value}`)}
                                    </Text>
                                  </View>
                                  <View style={[styles.visDot, selected && styles.visDotActive]}>
                                    {selected && <Check size={10} color={C.stage} strokeWidth={3} />}
                                  </View>
                                </Pressable>
                              );
                            })}
                          </View>
                        </View>
                      )}
                    </form.Field>

                    <form.Field name="capacity">
                      {(field) => (
                        <FieldBlock label={t("create.capacityLabel")} error={errorFor(field)}>
                          <Input
                            ref={capacityRef}
                            keyboardType="number-pad"
                            placeholder={t("create.capacityPlaceholder")}
                            value={field.state.value}
                            onBlur={field.handleBlur}
                            onChangeText={(v) => field.handleChange(v.replace(/[^\d]/g, ""))}
                            returnKeyType="done"
                            style={errorFor(field) ? styles.inputError : undefined}
                          />
                        </FieldBlock>
                      )}
                    </form.Field>
                  </DetailRow>

                  <View style={styles.rowSeparator} />

                  <DetailRow
                    icon={Ticket}
                    label={t("create.rowEntry")}
                    summary={entrySummary}
                    tone={isPaid ? (!priceValid || !payoutsReady ? "warn" : "accent") : "neutral"}
                    error={rowError("entry")}
                    open={openRows.has("entry")}
                    onToggle={() => toggleRow("entry")}
                  >
                    <form.Field name="admission">
                      {(admission) => (
                        <form.Field name="price">
                          {(price) => (
                            <form.Field name="refundPolicy">
                              {(policy) => (
                                <View style={{ gap: 6 }}>
                                  <MobileAdmissionFields
                                    mode={admission.state.value}
                                    onModeChange={admission.handleChange}
                                    price={price.state.value}
                                    onPriceChange={(v) => price.handleChange(v.replace(/[^\d.,]/g, ""))}
                                    priceValid={priceValid}
                                    policy={policy.state.value}
                                    onPolicyChange={policy.handleChange}
                                    estimate={estimate}
                                    feePct={((paymentsConfig?.platformFeeBps ?? 500) / 100).toLocaleString()}
                                    account={payoutAccount}
                                    accountLoading={payoutQuery.isLoading}
                                    onStartOnboarding={() => {
                                      startActiveOnboarding().catch((err) =>
                                        Alert.alert(t("common.tryAgain"), paymentErrorMessage(err)),
                                      );
                                    }}
                                    startingOnboarding={onboarding.starting || startingCommunityOnboarding}
                                    onRefreshAccount={() => void payoutQuery.refetch()}
                                    canConnectPayouts={canConnectPayouts}
                                    payoutOwnerOnlyMessage={t("communities.settings.payoutsOwnerOnly")}
                                  />
                                  <FieldError error={errorFor(price)} />
                                </View>
                              )}
                            </form.Field>
                          )}
                        </form.Field>
                      )}
                    </form.Field>
                  </DetailRow>

                  <View style={styles.rowSeparator} />

                  <DetailRow
                    icon={ShoppingBag}
                    label={t("create.rowBring")}
                    summary={bringSummary}
                    muted={values.bringItems.length === 0}
                    tone="neutral"
                    open={openRows.has("bring")}
                    onToggle={() => toggleRow("bring")}
                  >
                    <form.Field name="bringItems" mode="array">
                      {(items) => (
                        <View style={{ gap: 10 }}>
                          <Text style={styles.helper}>{t("create.bringListSub")}</Text>
                          {items.state.value.length > 0 && (
                            <View style={{ gap: 6 }}>
                              {items.state.value.map((item, idx) => (
                                <View key={`${item.label}-${idx}`} style={styles.bringItemRow}>
                                  <Text style={styles.bringItemText} numberOfLines={1}>
                                    {item.label}{" "}
                                    <Text style={styles.bringItemQty}>×{item.quantity}</Text>
                                  </Text>
                                  <Pressable
                                    onPress={() => items.removeValue(idx)}
                                    accessibilityLabel={t("create.removeItem", { item: item.label })}
                                    hitSlop={8}
                                    style={styles.bringRemoveBtn}
                                  >
                                    <Trash2 size={15} color={C.graphite} />
                                  </Pressable>
                                </View>
                              ))}
                            </View>
                          )}
                          <View style={styles.bringAddRow}>
                            <Input
                              placeholder={t("create.addItemPlaceholder")}
                              value={newBringLabel}
                              onChangeText={setNewBringLabel}
                              returnKeyType="done"
                              onSubmitEditing={addBringItem}
                              style={{ flex: 1 }}
                            />
                            <Input
                              placeholder={t("create.qtyPlaceholder")}
                              keyboardType="number-pad"
                              value={newBringQty}
                              onChangeText={setNewBringQty}
                              style={styles.bringQtyInput}
                            />
                            <Pressable
                              onPress={addBringItem}
                              accessibilityLabel={t("create.addBringItemBtn")}
                              style={({ pressed }) => [styles.bringAddBtn, pressed && { opacity: 0.85 }]}
                            >
                              <Plus size={18} color={C.ink} />
                            </Pressable>
                          </View>
                        </View>
                      )}
                    </form.Field>
                  </DetailRow>

                  <View style={styles.rowSeparator} />

                  <form.Field name="discussionEnabled">
                    {(field) => (
                      <View style={styles.chatRow}>
                        <View style={[styles.iconTile, { backgroundColor: C.surfaceMuted }]}>
                          <MessageCircle size={17} color={C.ink} />
                        </View>
                        <View style={styles.rowCopy}>
                          <Text style={styles.rowLabel}>{t("create.rowChat")}</Text>
                          <Text style={styles.rowSummary} numberOfLines={2}>
                            {t("create.discussionToggleSub")}
                          </Text>
                        </View>
                        <Switch
                          value={field.state.value}
                          onValueChange={field.handleChange}
                          trackColor={{ false: C.hairline, true: C.fiesta }}
                          accessibilityLabel={t("create.discussionToggleTitle")}
                        />
                      </View>
                    )}
                  </form.Field>
                </View>
              </View>
            </KeyboardFormScrollView>

            {/* Dark pine-teal publish dock matching web; hides cleanly while keyboard is visible. */}
            {!keyboardOpen && (
              <View style={styles.publishDockWrap}>
                <View style={styles.publishDock}>
                  <Pressable
                    disabled={!paidBlocker}
                    onPress={() => {
                      if (paidBlocker) {
                        setOpenRows((prev) => new Set([...prev, "entry"]));
                      }
                    }}
                    style={styles.publishStatusWrap}
                  >
                    {hasStatusWarning && <AlertCircle size={15} color={C.marigold} style={{ flexShrink: 0 }} />}
                    <Text
                      accessibilityLiveRegion="polite"
                      style={[styles.publishStatus, hasStatusWarning && styles.publishStatusWarn]}
                      numberOfLines={2}
                    >
                      {statusText}
                    </Text>
                  </Pressable>

                  <Button
                    label={
                      isSubmitting
                        ? t("create.publishingCta")
                        : isPaid && priceValid && priceCents !== null
                          ? t("tickets.create.publishPaid", { price: money(priceCents) })
                          : t("create.publishCta")
                    }
                    compact
                    disabled={isSubmitting || uploadingCover || paidBlocker !== null}
                    onPress={() => void submitForm()}
                    style={styles.publishBtn}
                  />
                </View>
              </View>
            )}
          </>
        )}
      </View>
    </SafeAreaView>
  );
}

function TicketPerforation() {
  return (
    <View style={styles.perforationWrap} accessible={false}>
      <View style={[styles.notch, styles.notchLeft]} />
      <View style={styles.perforationLineWrap}>
        <Svg height={2} width="100%">
          <Line x1="0" y1="1" x2="100%" y2="1" stroke={C.hairline} strokeWidth={1.5} strokeDasharray="5 5" />
        </Svg>
      </View>
      <View style={[styles.notch, styles.notchRight]} />
    </View>
  );
}

function DetailRow({
  icon: Icon,
  label,
  summary,
  tone,
  badge,
  error,
  muted,
  open,
  onToggle,
  children,
}: {
  icon: React.ComponentType<{ size?: number; color?: string }>;
  label: string;
  summary: string;
  tone: RowTone;
  badge?: string;
  error?: string | null;
  muted?: boolean;
  open: boolean;
  onToggle: () => void;
  children: React.ReactNode;
}) {
  const iconBg = error
    ? C.crimsonTint
    : tone === "done"
      ? C.verdigrisTint
      : tone === "todo"
        ? C.fiestaTint
        : tone === "warn" || tone === "accent"
          ? C.marigoldTint
          : C.surfaceMuted;

  const iconColor = error
    ? C.crimson
    : tone === "done"
      ? C.verdigrisDeep
      : tone === "todo"
        ? C.fiesta
        : tone === "warn" || tone === "accent"
          ? C.marigoldInk
          : muted
            ? C.graphite
            : C.ink;

  return (
    <View>
      <Pressable
        onPress={onToggle}
        accessibilityRole="button"
        accessibilityState={{ expanded: open }}
        style={({ pressed }) => [styles.detailRowBtn, pressed && styles.detailRowBtnPressed]}
      >
        <View style={[styles.iconTile, { backgroundColor: iconBg }]}>
          {error ? <AlertCircle size={17} color={C.crimson} /> : <Icon size={17} color={iconColor} />}
        </View>

        <View style={styles.rowCopy}>
          <View style={styles.rowLabelLine}>
            <Text style={styles.rowLabel}>{label}</Text>
            {badge && !error ? (
              <View style={styles.requiredPill}>
                <Text style={styles.requiredPillText}>{badge}</Text>
              </View>
            ) : null}
          </View>
          <Text
            numberOfLines={1}
            style={[
              styles.rowSummary,
              error
                ? styles.rowSummaryError
                : tone === "todo"
                  ? styles.rowSummaryTodo
                  : tone === "warn"
                    ? styles.rowSummaryWarn
                    : muted
                      ? styles.rowSummaryMuted
                      : null,
            ]}
          >
            {error ?? summary}
          </Text>
        </View>

        <View style={styles.rowTrailing}>
          {tone === "done" && !error && (
            <View style={styles.doneCheck}>
              <Check size={11} color={C.verdigrisDeep} strokeWidth={3} />
            </View>
          )}
          <ChevronDown
            size={17}
            color={C.graphite}
            style={open ? { transform: [{ rotate: "180deg" }] } : undefined}
          />
        </View>
      </Pressable>

      {open && <View style={styles.rowBody}>{children}</View>}
    </View>
  );
}

function FieldBlock({ label, error, children }: { label: string; error?: string | null; children: React.ReactNode }) {
  return (
    <View style={styles.field}>
      <Text style={styles.label}>{label}</Text>
      {children}
      <FieldError error={error} />
    </View>
  );
}

function FieldError({ error }: { error?: string | null }) {
  if (!error) return null;
  return (
    <View style={styles.errorRow}>
      <AlertCircle size={13} color={C.crimson} />
      <Text accessibilityLiveRegion="polite" style={styles.errorText}>
        {error}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: C.stage },
  stageHeader: {
    backgroundColor: C.stage,
    paddingHorizontal: 18,
    paddingTop: 8,
    paddingBottom: 14,
  },
  stageTitle: { fontSize: 24, fontWeight: "800", color: C.stageInk, letterSpacing: -0.6 },
  stageSub: { fontSize: 13, fontWeight: "600", color: C.stageMuted, marginTop: 2 },
  body: {
    flex: 1,
    backgroundColor: C.canvas,
    borderRadius: 26,
    overflow: "hidden",
  },
  authGate: { flex: 1, justifyContent: "center", padding: 20 },
  heading: { fontSize: 22, fontWeight: "800", color: C.ink },
  sub: { fontSize: 13, color: C.graphite },
  content: { paddingHorizontal: 14, paddingTop: 14, paddingBottom: 24 },
  ticketShell: {
    backgroundColor: C.surface,
    borderRadius: festitaRadii.ticket,
    borderWidth: 1,
    borderColor: C.hairline,
    overflow: "hidden",
    shadowColor: "#0B1F1E",
    shadowOpacity: 0.09,
    shadowRadius: 18,
    shadowOffset: { width: 0, height: 8 },
    elevation: 4,
  },
  posterWrap: {
    minHeight: 246,
    position: "relative",
    overflow: "hidden",
    justifyContent: "space-between",
    padding: 14,
  },
  posterTopRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    zIndex: 2,
  },
  uploadBtn: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    backgroundColor: "rgba(11, 31, 30, 0.58)",
    borderWidth: 1,
    borderColor: "rgba(255, 255, 255, 0.24)",
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: festitaRadii.pill,
  },
  uploadBtnText: { fontSize: 12, fontWeight: "700", color: "#FFFFFF" },
  removePhotoBtn: {
    width: 30,
    height: 30,
    borderRadius: 15,
    backgroundColor: "rgba(11, 31, 30, 0.58)",
    borderWidth: 1,
    borderColor: "rgba(255, 255, 255, 0.24)",
    alignItems: "center",
    justifyContent: "center",
  },
  posterBottom: {
    marginTop: 56,
    gap: 8,
    zIndex: 2,
  },
  posterBadgeRow: {
    flexDirection: "row",
    flexWrap: "wrap",
    alignItems: "center",
    gap: 6,
  },
  posterCategoryBadge: {
    alignSelf: "flex-start",
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: festitaRadii.pill,
    backgroundColor: "rgba(11, 31, 30, 0.45)",
    borderWidth: 1,
    borderColor: "rgba(255, 255, 255, 0.22)",
  },
  posterCommunityBadge: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: festitaRadii.pill,
    backgroundColor: "rgba(11, 31, 30, 0.62)",
    borderWidth: 1,
    borderColor: "rgba(255, 255, 255, 0.26)",
    maxWidth: 200,
  },
  hostChip: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: festitaRadii.pill,
    borderWidth: 1,
    borderColor: C.hairline,
    backgroundColor: C.surface,
  },
  hostChipActive: {
    backgroundColor: C.stage,
    borderColor: C.stage,
  },
  hostChipText: {
    fontSize: 12.5,
    fontWeight: "700",
    color: C.ink,
    maxWidth: 160,
  },
  hostChipTextActive: {
    color: C.stageInk,
  },
  posterCategoryText: {
    fontSize: 11,
    fontWeight: "700",
    color: "rgba(255, 255, 255, 0.95)",
  },
  posterTitleWrap: {
    flexDirection: "row",
    alignItems: "flex-end",
    gap: 8,
    borderBottomWidth: 1.5,
    borderBottomColor: "rgba(255, 255, 255, 0.42)",
    paddingBottom: 6,
  },
  posterTitleWrapFocused: {
    borderBottomColor: "#FFFFFF",
  },
  posterTitleInput: {
    flex: 1,
    fontSize: 26,
    lineHeight: 30,
    fontWeight: "800",
    letterSpacing: -0.6,
    color: "#FFFFFF",
    padding: 0,
    maxHeight: 94,
  },
  titlePencil: { marginBottom: 5 },
  posterErrorPill: {
    alignSelf: "flex-start",
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    backgroundColor: C.crimson,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: festitaRadii.pill,
  },
  posterErrorText: { fontSize: 12, fontWeight: "700", color: "#FFFFFF" },
  posterMetaRow: {
    flexDirection: "row",
    flexWrap: "wrap",
    alignItems: "center",
    gap: 12,
    marginTop: 2,
  },
  posterMetaItem: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    maxWidth: "100%",
  },
  posterMetaText: {
    fontSize: 12,
    fontWeight: "600",
    color: "rgba(255, 255, 255, 0.92)",
    flexShrink: 1,
  },
  categoryRow: {
    paddingHorizontal: 14,
    paddingVertical: 12,
    gap: 6,
  },
  catChip: {
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: festitaRadii.pill,
    borderWidth: 1,
    borderColor: C.hairline,
    backgroundColor: C.canvas,
  },
  catChipActive: {
    backgroundColor: C.stage,
    borderColor: C.stage,
  },
  catText: { fontSize: 12, fontWeight: "700", color: C.ink },
  catTextActive: { color: C.stageInk },
  perforationWrap: {
    height: 20,
    flexDirection: "row",
    alignItems: "center",
    position: "relative",
  },
  notch: {
    width: 20,
    height: 20,
    borderRadius: 10,
    backgroundColor: C.canvas,
    borderWidth: 1,
    borderColor: C.hairline,
  },
  notchLeft: { marginLeft: -11 },
  notchRight: { marginRight: -11 },
  perforationLineWrap: {
    flex: 1,
    marginHorizontal: 4,
    justifyContent: "center",
  },
  rowsSection: {
    paddingHorizontal: 14,
    paddingBottom: 6,
  },
  rowSeparator: {
    height: 1,
    backgroundColor: C.hairline,
  },
  moreSectionHeader: {
    borderTopWidth: 1,
    borderTopColor: C.hairline,
    paddingHorizontal: 16,
    paddingTop: 12,
    paddingBottom: 2,
    marginTop: 4,
  },
  moreSectionLabel: {
    fontSize: 11,
    fontWeight: "800",
    textTransform: "uppercase",
    letterSpacing: 0.9,
    color: C.graphite,
  },
  detailRowBtn: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    paddingVertical: 13,
    paddingHorizontal: 2,
    borderRadius: 12,
  },
  detailRowBtnPressed: {
    backgroundColor: C.canvas,
  },
  iconTile: {
    width: 36,
    height: 36,
    borderRadius: 11,
    alignItems: "center",
    justifyContent: "center",
  },
  rowCopy: {
    flex: 1,
    minWidth: 0,
    gap: 2,
  },
  rowLabelLine: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
  },
  rowLabel: {
    fontSize: 12,
    fontWeight: "600",
    color: C.graphite,
  },
  requiredPill: {
    backgroundColor: C.fiestaTint,
    paddingHorizontal: 7,
    paddingVertical: 2,
    borderRadius: festitaRadii.pill,
  },
  requiredPillText: {
    fontSize: 10,
    fontWeight: "800",
    color: C.fiestaDeep,
  },
  rowSummary: {
    fontSize: 14,
    fontWeight: "700",
    color: C.ink,
  },
  rowSummaryTodo: {
    color: C.fiesta,
  },
  rowSummaryWarn: {
    color: C.marigoldInk,
  },
  rowSummaryError: {
    color: C.crimson,
  },
  rowSummaryMuted: {
    fontWeight: "500",
    color: C.graphite,
  },
  rowTrailing: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
  },
  doneCheck: {
    width: 20,
    height: 20,
    borderRadius: 10,
    backgroundColor: C.verdigrisTint,
    alignItems: "center",
    justifyContent: "center",
  },
  rowBody: {
    backgroundColor: C.canvas,
    borderRadius: festitaRadii.poster,
    borderWidth: 1,
    borderColor: C.hairline,
    padding: 13,
    gap: 13,
    marginBottom: 12,
  },
  field: { gap: 6 },
  label: { fontSize: 12, fontWeight: "700", color: C.ink },
  helper: { fontSize: 12, lineHeight: 17, color: C.graphite },
  multiline: { minHeight: 96, borderRadius: festitaRadii.poster, textAlignVertical: "top" },
  inputError: { borderColor: C.crimson },
  errorRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    marginTop: 2,
  },
  errorText: { fontSize: 12, fontWeight: "600", color: C.crimson, flex: 1 },
  inlineSwitchCard: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    backgroundColor: C.surface,
    borderRadius: festitaRadii.poster,
    borderWidth: 1,
    borderColor: C.hairline,
    padding: 12,
  },
  visibilityStack: { gap: 8 },
  visCard: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    padding: 11,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: C.hairline,
    backgroundColor: C.surface,
  },
  visCardActive: {
    backgroundColor: C.stage,
    borderColor: C.stage,
  },
  visIconBox: {
    width: 30,
    height: 30,
    borderRadius: 9,
    backgroundColor: C.canvas,
    alignItems: "center",
    justifyContent: "center",
  },
  visIconBoxActive: {
    backgroundColor: "rgba(248, 246, 241, 0.14)",
  },
  visTitle: { fontSize: 13, fontWeight: "800", color: C.ink },
  visHint: { fontSize: 11, color: C.graphite, marginTop: 1 },
  visDot: {
    width: 17,
    height: 17,
    borderRadius: 9,
    borderWidth: 1,
    borderColor: C.graphite,
    alignItems: "center",
    justifyContent: "center",
  },
  visDotActive: {
    backgroundColor: C.marigold,
    borderColor: C.marigold,
  },
  bringItemRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 10,
    backgroundColor: C.surface,
    borderRadius: 11,
    borderWidth: 1,
    borderColor: C.hairline,
    paddingLeft: 12,
    paddingRight: 8,
    paddingVertical: 9,
  },
  bringItemText: { flex: 1, fontSize: 13, fontWeight: "600", color: C.ink },
  bringItemQty: { color: C.graphite, fontWeight: "700" },
  bringRemoveBtn: { padding: 4 },
  bringAddRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
  },
  bringQtyInput: {
    width: 58,
    textAlign: "center",
    paddingHorizontal: 8,
  },
  bringAddBtn: {
    width: 44,
    height: 44,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: C.hairline,
    backgroundColor: C.surface,
    alignItems: "center",
    justifyContent: "center",
  },
  chatRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    paddingVertical: 13,
    paddingHorizontal: 2,
  },
  publishDockWrap: {
    paddingHorizontal: 14,
    paddingTop: 8,
    paddingBottom: 10,
    backgroundColor: C.canvas,
    borderTopWidth: 1,
    borderTopColor: C.hairline,
  },
  publishDock: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    backgroundColor: C.stage,
    borderRadius: festitaRadii.ticket,
    paddingVertical: 9,
    paddingLeft: 14,
    paddingRight: 9,
  },
  publishStatusWrap: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    gap: 7,
  },
  publishStatus: {
    flex: 1,
    fontSize: 12,
    fontWeight: "600",
    color: C.stageMuted,
    lineHeight: 16,
  },
  publishStatusWarn: {
    color: C.marigold,
    fontWeight: "700",
  },
  publishBtn: {
    paddingVertical: 10,
    paddingHorizontal: 16,
  },
});
