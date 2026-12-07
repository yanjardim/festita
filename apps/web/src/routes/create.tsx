import * as React from "react";
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { ImagePlus, Lock, MessageCircle, Plus, Trash2 } from "lucide-react";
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
import { festitaCoverPresets } from "@festita/design-tokens";
import { useTranslation } from "@festita/i18n";
import { getApiClient } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { RequireAuth } from "@/components/RequireAuth";
import { EventAccessFields } from "@/components/EventAccessFields";
import { EventPosterArt } from "@/components/EventPosterArt";
import { LocationAddressPicker } from "@/components/LocationAddressPicker";
import { Button } from "@/components/ui/button";
import { Card, TicketCard } from "@/components/ui/card";
import { Input, Textarea } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { DateCalendarPicker } from "@/components/ui/date-calendar-picker";
import { AdmissionFields } from "@/components/payments/AdmissionFields";
import { PosterPriceSeal } from "@/components/payments/PosterPriceSeal";
import {
  useMoney,
  usePaymentErrorMessage,
  usePaymentsConfig,
  usePayoutAccount,
  usePayoutEstimate,
  useStartPayoutOnboarding,
} from "@/lib/payments";
import { buildSeoHead } from "@/lib/seo";

export const Route = createFileRoute("/create")({
  head: () =>
    buildSeoHead({
      title: "Criar evento — Festita",
      description: "Crie um evento no Festita em menos de um minuto e compartilhe um único link com seus convidados.",
      noindex: true,
      nofollow: true,
      omitCanonical: true,
    }),
  component: () => (
    <RequireAuth returnTo="/create">
      <CreateEventPage />
    </RequireAuth>
  ),
});

function CreateEventPage() {
  const { t } = useTranslation();
  const { user, toast } = useAuth();
  const navigate = useNavigate();

  const defaultStart = React.useMemo(() => {
    const d = new Date();
    d.setDate(d.getDate() + 1);
    d.setHours(19, 30, 0, 0);
    return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
  }, []);

  const [title, setTitle] = React.useState("");
  const [description, setDescription] = React.useState("");
  const [category, setCategory] = React.useState<EventCategory>("house_party");
  const [coverPreset, setCoverPreset] = React.useState(festitaCoverPresets[0]!.id);
  const [coverUrl, setCoverUrl] = React.useState<string | null>(null);
  const [uploadingCover, setUploadingCover] = React.useState(false);

  const [startsAt, setStartsAt] = React.useState(defaultStart);
  const [endsAt, setEndsAt] = React.useState("");
  const [venueName, setVenueName] = React.useState("");
  const [neighborhood, setNeighborhood] = React.useState("Pinheiros");
  const [address, setAddress] = React.useState("");
  const [accessInstructions, setAccessInstructions] = React.useState("");
  const [revealAddressOnRsvp, setRevealAddressOnRsvp] = React.useState(false);
  const [discussionEnabled, setDiscussionEnabled] = React.useState(true);

  const [latitude, setLatitude] = React.useState(-23.5665);
  const [longitude, setLongitude] = React.useState(-46.6918);

  const [visibility, setVisibility] = React.useState<EventVisibility>("public");
  const [capacity, setCapacity] = React.useState("");
  const [bringItems, setBringItems] = React.useState<{ label: string; quantity: string }[]>(() => [
    { label: t("create.defaultBringIce"), quantity: "2" },
  ]);
  const [newBringLabel, setNewBringLabel] = React.useState("");
  const [newBringQty, setNewBringQty] = React.useState("1");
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
  const onboarding = useStartPayoutOnboarding();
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

  const startOnboarding = async () => {
    try {
      await onboarding.start();
    } catch (err) {
      toast(paymentErrorMessage(err), "error");
    }
  };

  const handlePlaceResolved = (place: GeoPlaceDto, source: "search" | "map") => {
    if (place.address) setAddress(place.address);
    if (place.neighborhood) setNeighborhood(place.neighborhood);
    if (source === "search" && (!venueName.trim() || place.venueName !== place.address)) {
      setVenueName(place.venueName);
    } else if (!venueName.trim() && place.venueName) {
      setVenueName(place.venueName);
    }
    toast(t("create.pinUpdatedToast"), "success");
  };

  const handleCoverUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploadingCover(true);
    try {
      const res = await getApiClient().uploadCover(file, file.name);
      setCoverUrl(res.url);
      toast(t("create.coverUploadedToast"), "success");
    } catch (err) {
      toast(err instanceof Error ? err.message : t("create.uploadFailedTitle"), "error");
    } finally {
      setUploadingCover(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user) {
      toast(t("create.signInTitle"), "error");
      return;
    }
    if (paidBlocker) {
      toast(paidBlocker, "error");
      return;
    }
    setSubmitting(true);
    try {
      const tz = Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC";
      const res = await getApiClient().createEvent({
        title: title.trim(),
        description: description.trim(),
        category,
        coverUrl,
        coverPreset,
        startsAt: new Date(startsAt).toISOString(),
        endsAt: endsAt ? new Date(endsAt).toISOString() : null,
        timezone: tz,
        venueName: venueName.trim(),
        address: address.trim(),
        neighborhood: neighborhood.trim(),
        accessInstructions: accessInstructions.trim() || null,
        revealAddressOnRsvp,
        discussionEnabled,
        latitude,
        longitude,
        visibility,
        capacity: capacity ? Number(capacity) : null,
        cohostIds: [],
        initialBringItems: bringItems.filter((i) => i.label.trim()),
        inviteUserIds: [],
        inviteCircleIds: [],
        ticketing: isPaid && priceValid ? { priceCents, currency: "BRL", refundPolicy } : null,
      });
      toast(t("create.publishedToast"), "success");
      await navigate({ to: "/e/$slug", params: { slug: res.event.slug } });
    } catch (err) {
      toast(isPaid ? paymentErrorMessage(err) : err instanceof Error ? err.message : t("create.publishFailedTitle"), "error");
    } finally {
      setSubmitting(false);
    }
  };

  if (!user) {
    return (
      <div className="bg-[var(--background)] px-4 py-16 text-center sm:px-6">
        <TicketCard className="mx-auto max-w-md p-8">
          <h1 className="font-display text-2xl font-extrabold">{t("create.signInTitle")}</h1>
          <p className="mt-2 text-sm text-[var(--muted-foreground)]">
            {t("create.signInWebSub")}
          </p>
          <Button asChild className="mt-6 w-full">
            <Link to="/auth">{t("create.signInOrCreate")}</Link>
          </Button>
        </TicketCard>
      </div>
    );
  }

  return (
    <div className="bg-[var(--background)] pb-12">
      <header className="border-b border-[var(--border)]">
        <div className="mx-auto max-w-5xl px-4 pb-6 pt-7 sm:px-6 sm:pt-8">
          <h1 className="font-display text-2xl font-extrabold tracking-tight text-[var(--foreground)] sm:text-3xl">
            {t("create.title")}
          </h1>
          <p className="mt-1 text-sm font-medium text-[var(--muted-foreground)]">
            {t("create.subtitle")}
          </p>
        </div>
      </header>

      <div className="mx-auto max-w-5xl px-4 pt-6 sm:px-6">
        <form onSubmit={handleSubmit} className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        {/* Left: Cover Artwork Preview + Presets */}
        <div className="space-y-4 lg:col-span-5">
          <div className="overflow-hidden rounded-[var(--radius-ticket)] border border-[var(--border)] shadow-[var(--shadow-card)]">
            <div className="relative aspect-[16/10] w-full">
              <EventPosterArt
                coverUrl={coverUrl}
                coverPreset={coverPreset}
                title={title || t("create.title")}
              />
              {isPaid && priceValid && <PosterPriceSeal priceCents={priceCents} />}
            </div>
          </div>

          <Card className="p-4">
            <div className="flex items-center justify-between gap-2">
              <p className="text-xs font-bold text-[var(--foreground)]">{t("create.posterStyle")}</p>
              <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-full border border-[var(--border)] bg-[var(--secondary)] px-3 py-1.5 text-xs font-semibold hover:bg-[var(--border)]/50">
                <ImagePlus className="h-3.5 w-3.5" />
                {uploadingCover ? t("create.uploading") : t("create.uploadPhoto")}
                <input
                  type="file"
                  accept="image/jpeg,image/png,image/webp"
                  onChange={handleCoverUpload}
                  className="hidden"
                />
              </label>
            </div>
            <div className="mt-3 grid grid-cols-3 gap-2">
              {festitaCoverPresets.map((preset) => (
                <button
                  key={preset.id}
                  type="button"
                  onClick={() => {
                    setCoverUrl(null);
                    setCoverPreset(preset.id);
                  }}
                  className={`rounded-xl border p-2 text-left text-xs font-semibold transition-all cursor-pointer ${
                    !coverUrl && coverPreset === preset.id
                      ? "border-[var(--primary)] ring-2 ring-[var(--primary)]/25"
                      : "border-[var(--border)] hover:border-[var(--border-strong)]"
                  }`}
                >
                  <div
                    className="mb-1.5 h-8 w-full rounded-lg"
                    style={{
                      background: `linear-gradient(135deg, ${preset.bg} 0%, ${preset.bgEnd} 100%)`,
                    }}
                  />
                  <span className="block truncate">
                    {t(`coverPresets.${preset.id}` as const, { defaultValue: preset.label })}
                  </span>
                </button>
              ))}
            </div>
          </Card>

          {/* Live Address Autocomplete + Interactive Map Pin Drop */}
          <Card className="p-4">
            <LocationAddressPicker
              latitude={latitude}
              longitude={longitude}
              onCoordinatesChange={(lat, lng) => {
                setLatitude(lat);
                setLongitude(lng);
              }}
              onPlaceResolved={handlePlaceResolved}
            />
          </Card>
        </div>

        {/* Right: Event Details Form */}
        <div className="space-y-4 lg:col-span-7">
          <Card className="space-y-4 p-5">
            <div>
              <label className="mb-1.5 block text-xs font-bold">
                {t("create.eventTitleLabel")}
              </label>
              <Input
                required
                minLength={3}
                placeholder={t("create.eventTitlePlaceholder")}
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                className="h-11 text-base font-semibold"
              />
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <DateCalendarPicker
                label={t("create.startsLabel")}
                value={startsAt}
                onChange={setStartsAt}
              />
              <DateCalendarPicker
                label={t("create.endsLabel")}
                value={endsAt}
                onChange={setEndsAt}
                optional
              />
            </div>

            <div>
              <label className="mb-1.5 block text-xs font-bold">{t("create.categoryLabel")}</label>
              <div className="flex flex-wrap gap-1.5">
                {EVENT_CATEGORIES.map((cat) => (
                  <button
                    key={cat}
                    type="button"
                    onClick={() => setCategory(cat)}
                    className={`rounded-full px-3.5 py-1.5 text-xs font-semibold transition-colors cursor-pointer ${
                      category === cat
                        ? "border border-[var(--primary)] bg-[var(--primary)] text-[var(--primary-foreground)] shadow-xs"
                        : "border border-[var(--border)] bg-[var(--secondary)] text-[var(--foreground)] hover:bg-[var(--border)]/50"
                    }`}
                  >
                    {t(`categories.${cat}`)}
                  </button>
                ))}
              </div>
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div>
                <label className="mb-1.5 block text-xs font-bold">{t("create.venueLabel")}</label>
                <Input
                  required
                  placeholder={t("create.venuePlaceholder")}
                  value={venueName}
                  onChange={(e) => setVenueName(e.target.value)}
                />
              </div>
              <div>
                <label className="mb-1.5 block text-xs font-bold">
                  {t("create.neighborhoodLabel")}
                </label>
                <Input
                  required
                  placeholder={t("create.neighborhoodPlaceholder")}
                  value={neighborhood}
                  onChange={(e) => setNeighborhood(e.target.value)}
                />
              </div>
            </div>

            <div>
              <label className="mb-1.5 block text-xs font-bold">{t("create.addressLabel")}</label>
              <Input
                placeholder={t("create.addressPlaceholder")}
                value={address}
                onChange={(e) => setAddress(e.target.value)}
              />
            </div>

            <div>
              <label className="mb-1.5 block text-xs font-bold">{t("create.accessLabel")}</label>
              <Input
                placeholder={t("create.accessPlaceholder")}
                value={accessInstructions}
                onChange={(e) => setAccessInstructions(e.target.value)}
              />
            </div>

            <div className="flex items-center justify-between gap-4 rounded-[var(--radius-poster)] border border-[var(--border)] bg-[var(--background)] p-3.5">
              <div className="flex items-start gap-2.5">
                <Lock className="mt-0.5 h-4 w-4 shrink-0 text-[var(--primary)]" />
                <div>
                  <p className="text-sm font-bold text-[var(--foreground)]">
                    {t("create.revealTitle")}
                  </p>
                  <p className="text-xs text-[var(--muted-foreground)]">
                    {t("create.revealSub")}
                  </p>
                </div>
              </div>
              <Switch checked={revealAddressOnRsvp} onCheckedChange={setRevealAddressOnRsvp} />
            </div>

            <div className="flex items-center justify-between gap-4 rounded-[var(--radius-poster)] border border-[var(--border)] bg-[var(--background)] p-3.5">
              <div className="flex items-start gap-2.5">
                <MessageCircle className="mt-0.5 h-4 w-4 shrink-0 text-[var(--primary)]" />
                <div>
                  <p className="text-sm font-bold text-[var(--foreground)]">
                    {t("create.discussionToggleTitle")}
                  </p>
                  <p className="text-xs text-[var(--muted-foreground)]">
                    {t("create.discussionToggleSub")}
                  </p>
                </div>
              </div>
              <Switch
                checked={discussionEnabled}
                onCheckedChange={setDiscussionEnabled}
                aria-label={t("create.discussionToggleTitle")}
              />
            </div>

            <div>
              <label className="mb-1.5 block text-xs font-bold">{t("create.detailsLabel")}</label>
              <Textarea
                placeholder={t("create.detailsPlaceholder")}
                value={description}
                onChange={(e) => setDescription(e.target.value)}
              />
            </div>

            <EventAccessFields
              visibility={visibility}
              onVisibilityChange={setVisibility}
              capacity={capacity}
              onCapacityChange={setCapacity}
            />
          </Card>

          {/* Admission: free or paid tickets */}
          <Card className="space-y-4 p-5">
            <div>
              <h2 className="font-display text-base font-bold">{t("tickets.manage.admissionTitle")}</h2>
              <p className="text-xs text-[var(--muted-foreground)]">
                {isPaid ? t("tickets.manage.paidHint") : t("tickets.manage.freeHint")}
              </p>
            </div>
            <AdmissionFields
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
              onStartOnboarding={() => void startOnboarding()}
              startingOnboarding={onboarding.starting}
              onRefreshAccount={() => void payoutQuery.refetch()}
            />
          </Card>

          {/* Initial Bring List */}
          <Card className="space-y-4 p-5">
            <div>
              <h2 className="font-display text-base font-bold">{t("create.bringListTitle")}</h2>
              <p className="text-xs text-[var(--muted-foreground)]">
                {t("create.bringListSub")}
              </p>
              <div className="mt-2.5 space-y-2">
                {bringItems.map((item, idx) => (
                  <div
                    key={`${item.label}-${idx}`}
                    className="flex items-center justify-between rounded-[var(--radius-control)] border border-[var(--border)] bg-[var(--background)] px-3 py-1.5 text-sm"
                  >
                    <span>
                      {item.label} <span className="text-[var(--muted-foreground)]">({item.quantity})</span>
                    </span>
                    <button
                      type="button"
                      onClick={() => setBringItems((prev) => prev.filter((_, i) => i !== idx))}
                      className="text-[var(--muted-foreground)] hover:text-[var(--destructive)] cursor-pointer"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </div>
                ))}
              </div>
              <div className="mt-2 flex min-w-0 gap-2">
                <Input
                  placeholder={t("create.addItemPlaceholder")}
                  value={newBringLabel}
                  onChange={(e) => setNewBringLabel(e.target.value)}
                  className="min-w-0 flex-1"
                />
                <Input
                  placeholder={t("create.qtyPlaceholder")}
                  value={newBringQty}
                  onChange={(e) => setNewBringQty(e.target.value)}
                  className="w-20 shrink-0"
                />
                <Button
                  type="button"
                  variant="outline"
                  className="shrink-0"
                  onClick={() => {
                    if (!newBringLabel.trim()) return;
                    setBringItems((prev) => [
                      ...prev,
                      { label: newBringLabel.trim(), quantity: newBringQty.trim() || "1" },
                    ]);
                    setNewBringLabel("");
                    setNewBringQty("1");
                  }}
                >
                  <Plus className="h-4 w-4" />
                </Button>
              </div>
            </div>
          </Card>

          <div>
            <Button
              type="submit"
              size="lg"
              disabled={submitting || paidBlocker !== null}
              aria-describedby={paidBlocker ? "publish-blocker" : undefined}
              className="w-full"
            >
              {submitting
                ? t("create.publishingCta")
                : isPaid && priceValid
                  ? t("tickets.create.publishPaid", { price: money(priceCents) })
                  : t("create.publishCta")}
            </Button>
            {paidBlocker && (
              <p id="publish-blocker" className="mt-2 text-center text-xs text-[var(--muted-foreground)]">
                {paidBlocker}
              </p>
            )}
          </div>
        </div>
        </form>
      </div>
    </div>
  );
}
