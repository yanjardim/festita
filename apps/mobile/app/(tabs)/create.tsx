import * as React from "react";
import { Alert, Pressable, ScrollView, StyleSheet, Switch, Text, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { useRouter } from "expo-router";
import * as ImagePicker from "expo-image-picker";
import { ImagePlus, X } from "lucide-react-native";
import {
  EVENT_CATEGORIES,
  isValidTicketPrice,
  parsePriceInputToCents,
  type EventCategory,
  type EventVisibility,
  type GeoPlaceDto,
  type RefundPolicy,
  type TicketingMode,
} from "@festita/shared";
import { festitaColors, festitaCoverPresets, festitaRadii } from "@festita/design-tokens";
import { useTranslation } from "@festita/i18n";
import { mobileApi, useMobileAuth } from "@/lib/auth";
import { Button } from "@/components/ui/button";
import { Input, TicketCard } from "@/components/ui/card";
import { KeyboardFormScrollView } from "@/components/ui/keyboard";
import { EventPosterArt } from "@/components/ui/FestitaMark";
import { DateTimeCalendarField } from "@/components/ui/DateTimeCalendarPicker";
import { MobileLocationAddressPicker } from "@/components/ui/LocationAddressPicker";
import { MobileAdmissionFields, MobilePosterPriceSeal } from "@/components/payments/MobileAdmissionFields";
import {
  useMoney,
  usePaymentErrorMessage,
  usePaymentsConfig,
  usePayoutAccount,
  usePayoutEstimate,
  useStartPayoutOnboarding,
} from "@/lib/payments";

const C = festitaColors.light;

function defaultStartDate(): Date {
  const d = new Date();
  d.setDate(d.getDate() + 1);
  d.setHours(19, 30, 0, 0);
  return d;
}

export default function CreateEventScreen() {
  const { t } = useTranslation();
  const { user } = useMobileAuth();
  const router = useRouter();

  const [title, setTitle] = React.useState("");
  const [description, setDescription] = React.useState("");
  const [category, setCategory] = React.useState<EventCategory>("house_party");
  const [coverPreset, setCoverPreset] = React.useState(festitaCoverPresets[0]!.id);
  const [coverUrl, setCoverUrl] = React.useState<string | null>(null);
  const [uploadingCover, setUploadingCover] = React.useState(false);

  const [startsAt, setStartsAt] = React.useState<Date>(defaultStartDate);
  const [endsAt, setEndsAt] = React.useState<Date | null>(null);

  const [venueName, setVenueName] = React.useState("");
  const [neighborhood, setNeighborhood] = React.useState("Pinheiros");
  const [address, setAddress] = React.useState("");
  const [latitude, setLatitude] = React.useState(-23.5665);
  const [longitude, setLongitude] = React.useState(-46.6918);
  const [revealAddressOnRsvp, setRevealAddressOnRsvp] = React.useState(false);
  const [discussionEnabled, setDiscussionEnabled] = React.useState(true);
  const [visibility, setVisibility] = React.useState<EventVisibility>("public");
  const [capacity, setCapacity] = React.useState("");
  const [submitting, setSubmitting] = React.useState(false);

  // Admission: free, or paid from the start.
  const [admission, setAdmission] = React.useState<TicketingMode>("free");
  const [price, setPrice] = React.useState("40");
  const [refundPolicy, setRefundPolicy] = React.useState<RefundPolicy>("until_48h");
  const isPaid = admission === "paid";
  const priceCents = parsePriceInputToCents(price);
  const priceValid = isValidTicketPrice(priceCents);
  const payoutQuery = usePayoutAccount(Boolean(user) && isPaid);
  const payoutAccount = payoutQuery.data?.account ?? null;
  const payoutsReady = Boolean(payoutAccount?.chargesEnabled);
  const onboarding = useStartPayoutOnboarding("/create");
  const estimate = usePayoutEstimate(isPaid ? priceCents : null);
  const paymentsConfig = usePaymentsConfig();
  const money = useMoney();
  const paymentErrorMessage = usePaymentErrorMessage();
  const paidBlocker = !isPaid
    ? null
    : !priceValid
      ? t("tickets.create.publishBlockedPrice")
      : !payoutsReady
        ? t("tickets.create.publishBlockedPayouts")
        : null;

  const handlePlaceResolved = (place: GeoPlaceDto, source: "search" | "map") => {
    if (place.address) setAddress(place.address);
    if (place.neighborhood) setNeighborhood(place.neighborhood);
    if (source === "search" && (!venueName.trim() || place.venueName !== place.address)) {
      setVenueName(place.venueName);
    } else if (!venueName.trim() && place.venueName) {
      setVenueName(place.venueName);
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
      const mimeType =
        rawMime === "image/png" || rawMime === "image/webp" ? rawMime : "image/jpeg";
      const ext = mimeType === "image/png" ? "png" : mimeType === "image/webp" ? "webp" : "jpg";
      const filename = asset.fileName ?? `poster.${ext}`;

      const uploaded = asset.base64
        ? await mobileApi.uploadCover({
            base64: asset.base64,
            name: filename,
            type: mimeType,
          })
        : await mobileApi.uploadCover({
            uri: asset.uri,
            name: filename,
            type: mimeType,
          });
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

  const handleCreate = async () => {
    if (!title.trim() || !venueName.trim() || !neighborhood.trim()) {
      Alert.alert(t("create.missingDetailsTitle"), t("create.missingDetailsSub"));
      return;
    }
    if (paidBlocker) {
      Alert.alert(t("tickets.create.paidTitle"), paidBlocker);
      return;
    }
    setSubmitting(true);
    try {
      const res = await mobileApi.createEvent({
        title: title.trim(),
        description: description.trim(),
        category,
        coverUrl,
        coverPreset,
        startsAt: startsAt.toISOString(),
        endsAt: endsAt ? endsAt.toISOString() : null,
        timezone: Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC",
        venueName: venueName.trim(),
        neighborhood: neighborhood.trim(),
        address: address.trim(),
        revealAddressOnRsvp,
        discussionEnabled,
        latitude,
        longitude,
        visibility,
        capacity: capacity ? Number(capacity) : null,
        cohostIds: [],
        initialBringItems: [],
        inviteUserIds: [],
        inviteCircleIds: [],
        ticketing: isPaid && priceValid ? { priceCents, currency: "BRL", refundPolicy } : null,
      });
      setTitle("");
      setDescription("");
      setVenueName("");
      setAddress("");
      setCoverUrl(null);
      setEndsAt(null);
      setAdmission("free");
      router.push({ pathname: "/event/[slug]", params: { slug: res.event.slug } });
    } catch (err) {
      Alert.alert(
        t("create.publishFailedTitle"),
        isPaid ? paymentErrorMessage(err) : err instanceof Error ? err.message : t("common.tryAgain"),
      );
    } finally {
      setSubmitting(false);
    }
  };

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
          <KeyboardFormScrollView contentContainerStyle={styles.content}>
            {/* Live Poster Preview + Photo Upload Overlay */}
            <View style={styles.posterPreview}>
              <EventPosterArt coverUrl={coverUrl} coverPreset={coverPreset} height={172} />
              {isPaid && priceValid && <MobilePosterPriceSeal priceCents={priceCents} />}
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
              <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.rowGap}>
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
              <Input
                placeholder={t("create.eventTitlePlaceholder")}
                value={title}
                onChangeText={setTitle}
              />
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
              onCoordinatesChange={(lat, lng) => {
                setLatitude(lat);
                setLongitude(lng);
              }}
              onPlaceResolved={handlePlaceResolved}
            />

            <View style={styles.field}>
              <Text style={styles.label}>{t("create.venueLabel")}</Text>
              <Input
                placeholder={t("create.venuePlaceholder")}
                value={venueName}
                onChangeText={setVenueName}
              />
            </View>

            <View style={styles.field}>
              <Text style={styles.label}>{t("create.neighborhoodLabel")}</Text>
              <Input
                placeholder={t("create.neighborhoodPlaceholder")}
                value={neighborhood}
                onChangeText={setNeighborhood}
              />
            </View>

            <View style={styles.field}>
              <Text style={styles.label}>{t("create.addressLabel")}</Text>
              <Input
                placeholder={t("create.addressPlaceholder")}
                value={address}
                onChangeText={setAddress}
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
              <View style={styles.rowGap}>
                {(["public", "friends", "invite_only"] as const).map((v) => (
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
              <Text style={styles.label}>{t("tickets.manage.admissionTitle")}</Text>
              <MobileAdmissionFields
                mode={admission}
                onModeChange={setAdmission}
                price={price}
                onPriceChange={setPrice}
                priceValid={priceValid}
                policy={refundPolicy}
                onPolicyChange={setRefundPolicy}
                estimate={estimate}
                feePct={((paymentsConfig?.platformFeeBps ?? 500) / 100).toLocaleString()}
                account={payoutAccount}
                accountLoading={payoutQuery.isLoading}
                onStartOnboarding={() => {
                  onboarding
                    .start()
                    .catch((err) => Alert.alert(t("common.tryAgain"), paymentErrorMessage(err)));
                }}
                startingOnboarding={onboarding.starting}
                onRefreshAccount={() => void payoutQuery.refetch()}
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
              label={
                submitting
                  ? t("create.publishingCta")
                  : isPaid && priceValid
                    ? t("tickets.create.publishPaid", { price: money(priceCents) })
                    : t("create.publishCta")
              }
              disabled={submitting || uploadingCover || paidBlocker !== null}
              onPress={() => void handleCreate()}
            />
            {paidBlocker && <Text style={[styles.helper, { textAlign: "center" }]}>{paidBlocker}</Text>}
          </KeyboardFormScrollView>
        )}
      </View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: C.stage },
  stageHeader: {
    backgroundColor: C.stage,
    paddingHorizontal: 18,
    paddingTop: 8,
    paddingBottom: 16,
  },
  stageTitle: { fontSize: 24, fontWeight: "800", color: C.stageInk, letterSpacing: -0.6 },
  stageSub: { fontSize: 13, fontWeight: "600", color: C.stageMuted, marginTop: 3 },
  body: {
    flex: 1,
    backgroundColor: C.canvas,
    borderRadius: 26,
    overflow: "hidden",
  },
  authGate: { flex: 1, justifyContent: "center", padding: 20 },
  content: { padding: 16, gap: 14, paddingBottom: 48 },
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
  heading: { fontSize: 22, fontWeight: "800", color: C.ink },
  sub: { fontSize: 13, color: C.graphite },
  field: { gap: 6 },
  label: { fontSize: 12, fontWeight: "700", color: C.ink },
  helper: { fontSize: 12, color: C.graphite, marginTop: 2 },
  rowGap: { flexDirection: "row", gap: 8 },
  wrapRow: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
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
});
