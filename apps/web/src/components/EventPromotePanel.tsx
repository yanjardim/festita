import * as React from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  AlertTriangle,
  BarChart3,
  Check,
  CreditCard,
  Megaphone,
  Pause,
  Play,
  Sparkles,
  XCircle,
} from "lucide-react";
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
import { useFestitaLocale, useTranslation } from "@festita/i18n";
import { getApiClient } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";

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

export function EventPromotePanel({ event }: { event: EventDetailDto }) {
  const { t } = useTranslation();
  const { locale } = useFestitaLocale();
  const { toast } = useAuth();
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
    queryKey: ["event-campaigns", event.slug],
    queryFn: () => getApiClient().getEventCampaigns(event.slug),
  });

  const handleSelectTier = (nextTier: CampaignTier) => {
    setTier(nextTier);
    setTargetPlacements(CAMPAIGN_TIER_CONFIGS[nextTier].defaultPlacements);
  };

  const toggleCategory = (cat: EventCategory) => {
    setTargetCategories((prev) =>
      prev.includes(cat) ? prev.filter((c) => c !== cat) : [...prev, cat],
    );
  };

  const togglePlacement = (p: CampaignPlacement) => {
    setTargetPlacements((prev) => {
      if (prev.includes(p)) {
        if (prev.length === 1) return prev; // Keep at least one placement
        return prev.filter((x) => x !== p);
      }
      return [...prev, p];
    });
  };

  const handleLaunch = async (e: React.FormEvent) => {
    e.preventDefault();
    setLaunching(true);
    try {
      const parsedRadius = Number(radiusKm);
      await getApiClient().createEventCampaign(event.slug, {
        tier,
        tagline: tagline.trim() || null,
        targetCategories,
        targetPlacements,
        targetRadiusKm:
          Number.isFinite(parsedRadius) && parsedRadius >= 1 ? parsedRadius : null,
        activateImmediately: true,
      });
      setTagline("");
      toast(t("promote.launchedToast"), "success");
      await queryClient.invalidateQueries({ queryKey: ["event-campaigns", event.slug] });
      await queryClient.invalidateQueries({ queryKey: ["events"] });
      await queryClient.invalidateQueries({ queryKey: ["landing-events"] });
    } catch (err) {
      toast(err instanceof Error ? err.message : t("promote.launchFailed"), "error");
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
      await getApiClient().updateCampaign(cmp.id, { status: nextStatus });
      toast(t("promote.updatedToast"), "success");
      await queryClient.invalidateQueries({ queryKey: ["event-campaigns", event.slug] });
      await queryClient.invalidateQueries({ queryKey: ["events"] });
      await queryClient.invalidateQueries({ queryKey: ["landing-events"] });
    } catch (err) {
      toast(err instanceof Error ? err.message : t("promote.updateFailed"), "error");
    } finally {
      setBusyId(null);
    }
  };

  const campaigns = campaignsQuery.data?.campaigns ?? [];
  const canPromote = event.visibility === "public" && event.status === "published";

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

  const placementLabel = (p: CampaignPlacement) =>
    p === "discover"
      ? t("promote.placementDiscover")
      : p === "landing"
        ? t("promote.placementLanding")
        : p === "map"
          ? t("promote.placementMap")
          : t("promote.placementCalendar");

  return (
    <div className="space-y-6">
      <Card className="p-5 sm:p-6">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 className="inline-flex items-center gap-2 font-display text-xl font-extrabold text-[var(--foreground)]">
              <Megaphone className="h-5 w-5 text-[var(--primary)]" />
              {t("promote.title")}
            </h2>
            <p className="mt-1 text-sm text-[var(--muted-foreground)]">{t("promote.subtitle")}</p>
          </div>
          <span className="inline-flex items-center gap-1.5 rounded-full bg-[var(--marigold-tint)] px-3 py-1 text-xs font-bold text-[var(--marigold-ink)]">
            <CreditCard className="h-3.5 w-3.5" />
            {t("promote.paymentDemoCredited")}
          </span>
        </div>

        <p className="mt-3 rounded-xl border border-[var(--border)] bg-[var(--background)] px-3.5 py-2.5 text-xs text-[var(--muted-foreground)]">
          {t("promote.billingNotice")}
        </p>

        {!canPromote ? (
          <div className="mt-4 flex items-start gap-2.5 rounded-xl border border-[#FFB800]/45 bg-[#FFF5D6] p-3.5 text-xs font-semibold text-[#8A6200]">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
            <span>{t("promote.publicOnlyWarning")}</span>
          </div>
        ) : (
          <form onSubmit={handleLaunch} className="mt-5 space-y-5">
            <div>
              <label className="mb-2 block text-xs font-bold text-[var(--foreground)]">
                {t("promote.chooseTier")}
              </label>
              <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
                {CAMPAIGN_TIERS.map((tid) => {
                  const cfg = CAMPAIGN_TIER_CONFIGS[tid];
                  const active = tier === tid;
                  return (
                    <button
                      key={tid}
                      type="button"
                      onClick={() => handleSelectTier(tid)}
                      className={`flex flex-col justify-between rounded-2xl border p-4 text-left transition-colors cursor-pointer ${
                        active
                          ? "border-[var(--primary)] bg-[var(--fiesta-tint)]/35 ring-2 ring-[var(--primary)]/20"
                          : "border-[var(--border)] bg-[var(--background)] hover:border-[var(--border-strong)]"
                      }`}
                    >
                      <div>
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-display text-base font-extrabold text-[var(--foreground)]">
                            {tierTitle(tid)}
                          </span>
                          {active && <Check className="h-4 w-4 text-[var(--primary)]" />}
                        </div>
                        <p className="mt-1 text-xs leading-relaxed text-[var(--muted-foreground)]">
                          {tierDesc(tid)}
                        </p>
                      </div>
                      <div className="mt-3 border-t border-[var(--border)] pt-2.5">
                        <p className="tabular-nums font-display text-lg font-extrabold text-[var(--foreground)]">
                          {formatMoney(cfg.priceCents, cfg.currency, locale)}
                        </p>
                        <p className="text-[11px] font-medium text-[var(--muted-foreground)]">
                          {t("promote.daysLabel", { count: cfg.defaultDurationDays })} ·{" "}
                          {t("promote.upToImpressions", {
                            count: cfg.defaultMaxImpressions,
                          })}
                        </p>
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
              <div className="md:col-span-2">
                <label className="mb-1.5 block text-xs font-bold text-[var(--foreground)]">
                  {t("promote.taglineLabel")}
                </label>
                <Input
                  maxLength={160}
                  value={tagline}
                  onChange={(e) => setTagline(e.target.value)}
                  placeholder={t("promote.taglinePlaceholder")}
                />
              </div>
              <div>
                <label className="mb-1.5 block text-xs font-bold text-[var(--foreground)]">
                  {t("promote.targetRadiusLabel")}
                </label>
                <Input
                  type="number"
                  min={1}
                  max={200}
                  value={radiusKm}
                  onChange={(e) => setRadiusKm(e.target.value)}
                />
              </div>
            </div>

            <div>
              <label className="mb-1 block text-xs font-bold text-[var(--foreground)]">
                {t("promote.targetCategoriesLabel")}
              </label>
              <p className="mb-2 text-[11px] text-[var(--muted-foreground)]">
                {t("promote.targetCategoriesHint")}
              </p>
              <div className="flex flex-wrap gap-1.5">
                {EVENT_CATEGORIES.map((cat) => {
                  const selected = targetCategories.includes(cat);
                  return (
                    <button
                      key={cat}
                      type="button"
                      onClick={() => toggleCategory(cat)}
                      className={`rounded-full px-3 py-1 text-xs font-semibold transition-colors cursor-pointer ${
                        selected
                          ? "bg-[var(--primary)] text-[var(--primary-foreground)]"
                          : "bg-[var(--secondary)] text-[var(--foreground)] hover:bg-[var(--border)]"
                      }`}
                    >
                      {t(`categories.${cat}`)}
                    </button>
                  );
                })}
              </div>
            </div>

            <div>
              <label className="mb-2 block text-xs font-bold text-[var(--foreground)]">
                {t("promote.targetPlacementsLabel")}
              </label>
              <div className="flex flex-wrap gap-2">
                {CAMPAIGN_PLACEMENTS.map((p) => {
                  const selected = targetPlacements.includes(p);
                  return (
                    <button
                      key={p}
                      type="button"
                      onClick={() => togglePlacement(p)}
                      className={`rounded-full border px-3 py-1 text-xs font-bold transition-colors cursor-pointer ${
                        selected
                          ? "border-[var(--stage)] bg-[var(--stage)] text-[var(--stage-foreground)]"
                          : "border-[var(--border)] bg-[var(--background)] text-[var(--muted-foreground)]"
                      }`}
                    >
                      {placementLabel(p)}
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="flex justify-end">
              <Button type="submit" disabled={launching}>
                <Sparkles className="h-4 w-4" />
                {launching ? t("promote.launchingBtn") : t("promote.launchBtn")}
              </Button>
            </div>
          </form>
        )}
      </Card>

      {/* Active & Past Campaigns List with Live Conversion Metrics */}
      <Card className="p-5 sm:p-6">
        <h3 className="inline-flex items-center gap-2 font-display text-lg font-bold text-[var(--foreground)]">
          <BarChart3 className="h-4 w-4 text-[var(--primary)]" />
          {t("promote.activeCampaignsTitle")}
        </h3>

        {campaigns.length === 0 ? (
          <div className="mt-4 rounded-xl border border-dashed border-[var(--border)] bg-[var(--background)] p-6 text-center">
            <p className="font-display text-sm font-bold text-[var(--foreground)]">
              {t("promote.noCampaignsTitle")}
            </p>
            <p className="mt-1 text-xs text-[var(--muted-foreground)]">
              {t("promote.noCampaignsSub")}
            </p>
          </div>
        ) : (
          <div className="mt-4 space-y-3">
            {campaigns.map((cmp) => (
              <div
                key={cmp.id}
                className="rounded-2xl border border-[var(--border)] bg-[var(--background)] p-4"
              >
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-display text-base font-bold text-[var(--foreground)]">
                        {tierTitle(cmp.tier)}
                      </span>
                      <Badge
                        variant={
                          cmp.status === "active"
                            ? "going"
                            : cmp.status === "paused"
                              ? "marigold"
                              : "default"
                        }
                      >
                        {statusLabel(cmp.status)}
                      </Badge>
                      <span className="tabular-nums text-xs font-semibold text-[var(--muted-foreground)]">
                        {formatMoney(cmp.budgetCents, cmp.currency, locale)}
                      </span>
                    </div>
                    {cmp.tagline && (
                      <p className="mt-1 text-xs text-[var(--muted-foreground)]">{cmp.tagline}</p>
                    )}
                  </div>

                  <div className="flex items-center gap-1.5">
                    {cmp.status === "active" && (
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        disabled={busyId === cmp.id}
                        onClick={() => void handleChangeStatus(cmp, "paused")}
                      >
                        <Pause className="h-3.5 w-3.5" />
                        {t("promote.pauseBtn")}
                      </Button>
                    )}
                    {cmp.status === "paused" && (
                      <Button
                        type="button"
                        size="sm"
                        variant="going"
                        disabled={busyId === cmp.id}
                        onClick={() => void handleChangeStatus(cmp, "active")}
                      >
                        <Play className="h-3.5 w-3.5" />
                        {t("promote.resumeBtn")}
                      </Button>
                    )}
                    {(cmp.status === "active" || cmp.status === "paused") && (
                      <Button
                        type="button"
                        size="sm"
                        variant="ghost"
                        disabled={busyId === cmp.id}
                        onClick={() => void handleChangeStatus(cmp, "cancelled")}
                      >
                        <XCircle className="h-3.5 w-3.5" />
                        {t("promote.cancelBtn")}
                      </Button>
                    )}
                  </div>
                </div>

                <div className="mt-4 grid grid-cols-2 gap-2.5 sm:grid-cols-4">
                  <div className="rounded-xl border border-[var(--border)] bg-[var(--card)] p-2.5">
                    <p className="text-[11px] font-semibold text-[var(--muted-foreground)]">
                      {t("promote.metricImpressions")}
                    </p>
                    <p className="tabular-nums mt-0.5 font-display text-lg font-extrabold text-[var(--foreground)]">
                      {cmp.impressionsCount}
                    </p>
                  </div>
                  <div className="rounded-xl border border-[var(--border)] bg-[var(--card)] p-2.5">
                    <p className="text-[11px] font-semibold text-[var(--muted-foreground)]">
                      {t("promote.metricClicks")}
                    </p>
                    <p className="tabular-nums mt-0.5 font-display text-lg font-extrabold text-[var(--foreground)]">
                      {cmp.clicksCount}
                    </p>
                  </div>
                  <div className="rounded-xl border border-[var(--border)] bg-[var(--card)] p-2.5">
                    <p className="text-[11px] font-semibold text-[var(--muted-foreground)]">
                      {t("promote.metricCtr")}
                    </p>
                    <p className="tabular-nums mt-0.5 font-display text-lg font-extrabold text-[var(--primary)]">
                      {cmp.ctr}%
                    </p>
                  </div>
                  <div className="rounded-xl border border-[var(--border)] bg-[var(--card)] p-2.5">
                    <p className="text-[11px] font-semibold text-[var(--muted-foreground)]">
                      {t("promote.metricRsvps")}
                    </p>
                    <p className="tabular-nums mt-0.5 font-display text-lg font-extrabold text-[var(--going)]">
                      {cmp.rsvpsCount}
                    </p>
                  </div>
                </div>
              </div>
            ))}
          </div>
        )}
      </Card>
    </div>
  );
}
