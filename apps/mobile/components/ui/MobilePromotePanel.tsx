import * as React from "react";
import { Alert, Pressable, StyleSheet, Text, View } from "react-native";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { AlertTriangle, BarChart3, Check, Megaphone, Pause, Play, XCircle } from "lucide-react-native";
import {
  CAMPAIGN_PLACEMENTS,
  CAMPAIGN_TIERS,
  CAMPAIGN_TIER_CONFIGS,
  EVENT_CATEGORIES,
  type CampaignPlacement,
  type CampaignStatus,
  type CampaignTier,
  type EventCategory,
  type EventDetailDto,
  type PromotionCampaignDto,
} from "@festita/shared";
import { festitaColors, festitaRadii } from "@festita/design-tokens";
import { normalizeLocale, useTranslation } from "@festita/i18n";
import { mobileApi } from "@/lib/auth";
import { Badge, Input } from "./card";
import { Button } from "./button";

const C = festitaColors.light;

function formatMoney(cents: number, currency: string, locale: string): string {
  try {
    return new Intl.NumberFormat(locale === "pt-BR" ? "pt-BR" : "en-US", {
      style: "currency",
      currency: currency || "BRL",
    }).format(cents / 100);
  } catch {
    return `${currency} ${(cents / 100).toFixed(2)}`;
  }
}

export function MobilePromotePanel({ event }: { event: EventDetailDto }) {
  const { t, i18n } = useTranslation();
  const locale = normalizeLocale(i18n.language);
  const queryClient = useQueryClient();

  const [tier, setTier] = React.useState<CampaignTier>("city_spotlight");
  const [tagline, setTagline] = React.useState("");
  const [targetCategories, setTargetCategories] = React.useState<EventCategory[]>([event.category]);
  const [targetPlacements, setTargetPlacements] = React.useState<CampaignPlacement[]>(
    CAMPAIGN_TIER_CONFIGS.city_spotlight.defaultPlacements,
  );
  const [radiusKm, setRadiusKm] = React.useState("15");
  const [launching, setLaunching] = React.useState(false);
  const [busyId, setBusyId] = React.useState<string | null>(null);

  const campaignsQuery = useQuery({
    queryKey: ["mobile-event-campaigns", event.slug],
    queryFn: () => mobileApi.getEventCampaigns(event.slug),
  });

  const handleSelectTier = (next: CampaignTier) => {
    setTier(next);
    setTargetPlacements(CAMPAIGN_TIER_CONFIGS[next].defaultPlacements);
  };

  const toggleCategory = (cat: EventCategory) => {
    setTargetCategories((prev) =>
      prev.includes(cat) ? prev.filter((c) => c !== cat) : [...prev, cat],
    );
  };

  const togglePlacement = (p: CampaignPlacement) => {
    setTargetPlacements((prev) => {
      if (prev.includes(p)) {
        if (prev.length === 1) return prev;
        return prev.filter((x) => x !== p);
      }
      return [...prev, p];
    });
  };

  const handleLaunch = async () => {
    setLaunching(true);
    try {
      const parsedRadius = Number(radiusKm);
      await mobileApi.createEventCampaign(event.slug, {
        tier,
        tagline: tagline.trim() || null,
        targetCategories,
        targetPlacements,
        targetRadiusKm: Number.isFinite(parsedRadius) && parsedRadius >= 1 ? parsedRadius : null,
        activateImmediately: true,
      });
      setTagline("");
      await queryClient.invalidateQueries({ queryKey: ["mobile-event-campaigns", event.slug] });
      await queryClient.invalidateQueries({ queryKey: ["mobile-events"] });
      await queryClient.invalidateQueries({ queryKey: ["mobile-events-all"] });
      Alert.alert(t("promote.launchedToast"));
    } catch (err) {
      Alert.alert(
        t("promote.launchFailed"),
        err instanceof Error ? err.message : t("common.tryAgain"),
      );
    } finally {
      setLaunching(false);
    }
  };

  const handleChangeStatus = async (
    cmp: PromotionCampaignDto,
    nextStatus: "active" | "paused" | "cancelled",
  ) => {
    setBusyId(cmp.id);
    try {
      await mobileApi.updateCampaign(cmp.id, { status: nextStatus });
      await queryClient.invalidateQueries({ queryKey: ["mobile-event-campaigns", event.slug] });
      await queryClient.invalidateQueries({ queryKey: ["mobile-events"] });
      await queryClient.invalidateQueries({ queryKey: ["mobile-events-all"] });
    } catch (err) {
      Alert.alert(
        t("promote.updateFailed"),
        err instanceof Error ? err.message : t("common.tryAgain"),
      );
    } finally {
      setBusyId(null);
    }
  };

  const campaigns = campaignsQuery.data?.campaigns ?? [];
  const canPromote = event.visibility === "public" && event.status === "published";

  const tierTitle = (id: CampaignTier) =>
    id === "boost_local"
      ? t("promote.tierBoostLocalName")
      : id === "city_spotlight"
        ? t("promote.tierCitySpotlightName")
        : t("promote.tierFeaturedTakeoverName");

  const tierDesc = (id: CampaignTier) =>
    id === "boost_local"
      ? t("promote.tierBoostLocalDesc")
      : id === "city_spotlight"
        ? t("promote.tierCitySpotlightDesc")
        : t("promote.tierFeaturedTakeoverDesc");

  const statusLabel = (s: CampaignStatus) => {
    switch (s) {
      case "active":
        return t("promote.statusActive");
      case "paused":
        return t("promote.statusPaused");
      case "completed":
        return t("promote.statusCompleted");
      case "cancelled":
        return t("promote.statusCancelled");
      case "pending_payment":
        return t("promote.statusPendingPayment");
      default:
        return t("promote.statusDraft");
    }
  };

  const placementLabel = (p: CampaignPlacement) =>
    p === "discover"
      ? t("promote.placementDiscover")
      : p === "landing"
        ? t("promote.placementLanding")
        : p === "map"
          ? t("promote.placementMap")
          : t("promote.placementCalendar");

  return (
    <View style={styles.wrap}>
      <View style={styles.card}>
        <View style={styles.headerRow}>
          <Megaphone size={18} color={C.fiesta} />
          <Text style={styles.title}>{t("promote.title")}</Text>
        </View>
        <Text style={styles.sub}>{t("promote.subtitle")}</Text>
        <View style={styles.noticeBox}>
          <Text style={styles.noticeText}>{t("promote.billingNotice")}</Text>
        </View>

        {!canPromote ? (
          <View style={styles.warnBox}>
            <AlertTriangle size={15} color={C.marigoldInk} />
            <Text style={styles.warnText}>{t("promote.publicOnlyWarning")}</Text>
          </View>
        ) : (
          <View style={styles.form}>
            <Text style={styles.label}>{t("promote.chooseTier")}</Text>
            <View style={{ gap: 8 }}>
              {CAMPAIGN_TIERS.map((tid) => {
                const cfg = CAMPAIGN_TIER_CONFIGS[tid];
                const active = tier === tid;
                return (
                  <Pressable
                    key={tid}
                    onPress={() => handleSelectTier(tid)}
                    style={[styles.tierCard, active && styles.tierCardActive]}
                  >
                    <View style={styles.tierTop}>
                      <Text style={styles.tierName}>{tierTitle(tid)}</Text>
                      <View style={styles.tierPriceWrap}>
                        <Text style={styles.tierPrice}>
                          {formatMoney(cfg.priceCents, cfg.currency, locale)}
                        </Text>
                        {active && <Check size={15} color={C.fiesta} />}
                      </View>
                    </View>
                    <Text style={styles.tierDesc}>{tierDesc(tid)}</Text>
                    <Text style={styles.tierMeta}>
                      {t("promote.daysLabel", { count: cfg.defaultDurationDays })} ·{" "}
                      {t("promote.upToImpressions", { count: cfg.defaultMaxImpressions })}
                    </Text>
                  </Pressable>
                );
              })}
            </View>

            <View style={{ gap: 6 }}>
              <Text style={styles.label}>{t("promote.taglineLabel")}</Text>
              <Input
                value={tagline}
                onChangeText={setTagline}
                placeholder={t("promote.taglinePlaceholder")}
                maxLength={160}
              />
            </View>

            <View style={{ gap: 6 }}>
              <Text style={styles.label}>{t("promote.targetRadiusLabel")}</Text>
              <Input
                value={radiusKm}
                onChangeText={setRadiusKm}
                keyboardType="number-pad"
                placeholder="15"
              />
            </View>

            <View style={{ gap: 6 }}>
              <Text style={styles.label}>{t("promote.targetCategoriesLabel")}</Text>
              <View style={styles.chipWrap}>
                {EVENT_CATEGORIES.map((cat) => {
                  const selected = targetCategories.includes(cat);
                  return (
                    <Pressable
                      key={cat}
                      onPress={() => toggleCategory(cat)}
                      style={[styles.chip, selected && styles.chipFiesta]}
                    >
                      <Text style={[styles.chipText, selected && styles.chipTextLight]}>
                        {t(`categories.${cat}`)}
                      </Text>
                    </Pressable>
                  );
                })}
              </View>
            </View>

            <View style={{ gap: 6 }}>
              <Text style={styles.label}>{t("promote.targetPlacementsLabel")}</Text>
              <View style={styles.chipWrap}>
                {CAMPAIGN_PLACEMENTS.map((p) => {
                  const selected = targetPlacements.includes(p);
                  return (
                    <Pressable
                      key={p}
                      onPress={() => togglePlacement(p)}
                      style={[styles.chip, selected && styles.chipStage]}
                    >
                      <Text style={[styles.chipText, selected && styles.chipTextLight]}>
                        {placementLabel(p)}
                      </Text>
                    </Pressable>
                  );
                })}
              </View>
            </View>

            <Button
              label={launching ? t("promote.launchingBtn") : t("promote.launchBtn")}
              disabled={launching}
              onPress={() => void handleLaunch()}
            />
          </View>
        )}
      </View>

      <View style={styles.card}>
        <View style={styles.headerRow}>
          <BarChart3 size={17} color={C.fiesta} />
          <Text style={styles.title}>{t("promote.activeCampaignsTitle")}</Text>
        </View>

        {campaigns.length === 0 ? (
          <View style={styles.emptyBox}>
            <Text style={styles.emptyTitle}>{t("promote.noCampaignsTitle")}</Text>
            <Text style={styles.sub}>{t("promote.noCampaignsSub")}</Text>
          </View>
        ) : (
          campaigns.map((cmp) => (
            <View key={cmp.id} style={styles.campaignBox}>
              <View style={styles.tierTop}>
                <View style={{ flex: 1, gap: 4 }}>
                  <View style={{ flexDirection: "row", alignItems: "center", gap: 6, flexWrap: "wrap" }}>
                    <Text style={styles.tierName}>{tierTitle(cmp.tier)}</Text>
                    <Badge
                      label={statusLabel(cmp.status)}
                      tone={
                        cmp.status === "active"
                          ? "going"
                          : cmp.status === "paused"
                            ? "marigold"
                            : "neutral"
                      }
                    />
                  </View>
                  {cmp.tagline ? <Text style={styles.tierDesc}>{cmp.tagline}</Text> : null}
                </View>
                <Text style={styles.tierPrice}>
                  {formatMoney(cmp.budgetCents, cmp.currency, locale)}
                </Text>
              </View>

              <View style={styles.metricsGrid}>
                <View style={styles.metricCell}>
                  <Text style={styles.metricLabel}>{t("promote.metricImpressions")}</Text>
                  <Text style={styles.metricValue}>{cmp.impressionsCount}</Text>
                </View>
                <View style={styles.metricCell}>
                  <Text style={styles.metricLabel}>{t("promote.metricClicks")}</Text>
                  <Text style={styles.metricValue}>{cmp.clicksCount}</Text>
                </View>
                <View style={styles.metricCell}>
                  <Text style={styles.metricLabel}>{t("promote.metricCtr")}</Text>
                  <Text style={[styles.metricValue, { color: C.fiesta }]}>{cmp.ctr}%</Text>
                </View>
                <View style={styles.metricCell}>
                  <Text style={styles.metricLabel}>{t("promote.metricRsvps")}</Text>
                  <Text style={[styles.metricValue, { color: C.verdigrisDeep }]}>
                    {cmp.rsvpsCount}
                  </Text>
                </View>
              </View>

              {(cmp.status === "active" || cmp.status === "paused") && (
                <View style={styles.actionsRow}>
                  {cmp.status === "active" ? (
                    <Button
                      label={t("promote.pauseBtn")}
                      variant="outline"
                      compact
                      disabled={busyId === cmp.id}
                      icon={<Pause size={13} color={C.ink} />}
                      onPress={() => void handleChangeStatus(cmp, "paused")}
                    />
                  ) : (
                    <Button
                      label={t("promote.resumeBtn")}
                      variant="going"
                      compact
                      disabled={busyId === cmp.id}
                      icon={<Play size={13} color="#FFFFFF" />}
                      onPress={() => void handleChangeStatus(cmp, "active")}
                    />
                  )}
                  <Button
                    label={t("promote.cancelBtn")}
                    variant="outline"
                    compact
                    disabled={busyId === cmp.id}
                    icon={<XCircle size={13} color={C.ink} />}
                    onPress={() => void handleChangeStatus(cmp, "cancelled")}
                  />
                </View>
              )}
            </View>
          ))
        )}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { gap: 14 },
  card: {
    backgroundColor: C.surface,
    borderRadius: festitaRadii.poster,
    borderWidth: 1,
    borderColor: C.hairline,
    padding: 14,
    gap: 10,
  },
  headerRow: { flexDirection: "row", alignItems: "center", gap: 8 },
  title: { fontSize: 16, fontWeight: "800", color: C.ink },
  sub: { fontSize: 12, lineHeight: 18, color: C.graphite },
  noticeBox: {
    backgroundColor: C.canvas,
    borderRadius: festitaRadii.control,
    borderWidth: 1,
    borderColor: C.hairline,
    padding: 10,
  },
  noticeText: { fontSize: 11, lineHeight: 16, color: C.graphite },
  warnBox: {
    flexDirection: "row",
    gap: 8,
    backgroundColor: C.marigoldTint,
    borderRadius: festitaRadii.control,
    padding: 10,
  },
  warnText: { flex: 1, fontSize: 12, fontWeight: "600", color: C.marigoldInk, lineHeight: 17 },
  form: { gap: 12, marginTop: 4 },
  label: { fontSize: 12, fontWeight: "700", color: C.ink },
  tierCard: {
    backgroundColor: C.canvas,
    borderRadius: festitaRadii.control,
    borderWidth: 1,
    borderColor: C.hairline,
    padding: 12,
    gap: 4,
  },
  tierCardActive: {
    borderColor: C.fiesta,
    backgroundColor: C.fiestaTint,
  },
  tierTop: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 8,
  },
  tierName: { fontSize: 14, fontWeight: "800", color: C.ink },
  tierPriceWrap: { flexDirection: "row", alignItems: "center", gap: 6 },
  tierPrice: { fontSize: 14, fontWeight: "800", color: C.ink },
  tierDesc: { fontSize: 12, color: C.graphite, lineHeight: 17 },
  tierMeta: { fontSize: 11, fontWeight: "600", color: C.graphite, marginTop: 2 },
  chipWrap: { flexDirection: "row", flexWrap: "wrap", gap: 6 },
  chip: {
    paddingHorizontal: 11,
    paddingVertical: 6,
    borderRadius: festitaRadii.pill,
    borderWidth: 1,
    borderColor: C.hairline,
    backgroundColor: C.canvas,
  },
  chipFiesta: { backgroundColor: C.fiesta, borderColor: C.fiesta },
  chipStage: { backgroundColor: C.stage, borderColor: C.stage },
  chipText: { fontSize: 12, fontWeight: "700", color: C.ink },
  chipTextLight: { color: "#FFFFFF" },
  emptyBox: {
    backgroundColor: C.canvas,
    borderRadius: festitaRadii.control,
    padding: 14,
    gap: 4,
    alignItems: "center",
  },
  emptyTitle: { fontSize: 14, fontWeight: "700", color: C.ink },
  campaignBox: {
    backgroundColor: C.canvas,
    borderRadius: festitaRadii.control,
    borderWidth: 1,
    borderColor: C.hairline,
    padding: 12,
    gap: 10,
  },
  metricsGrid: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 8,
  },
  metricCell: {
    width: "47%",
    backgroundColor: C.surface,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: C.hairline,
    padding: 9,
  },
  metricLabel: { fontSize: 11, fontWeight: "600", color: C.graphite },
  metricValue: { fontSize: 17, fontWeight: "800", color: C.ink, marginTop: 2 },
  actionsRow: { flexDirection: "row", gap: 8, flexWrap: "wrap" },
});
