import * as React from "react";
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { useForm, useStore, type AnyFieldApi } from "@tanstack/react-form";
import {
  AlertCircle,
  AlignLeft,
  CalendarDays,
  Check,
  ChevronDown,
  ImagePlus,
  Lock,
  MapPin,
  MessageCircle,
  PencilLine,
  Plus,
  ShoppingBag,
  Ticket,
  Trash2,
  Users,
  X,
} from "lucide-react";
import {
  EVENT_CATEGORIES,
  parseAnalyticsSource,
  type AnalyticsSource,
  canManageCommunityEvents,
  createEventFormSchema,
  defaultEventVisibilityForCommunity,
  formErrorMessage,
  isValidTicketPrice,
  parsePriceInputToCents,
  toCreateEventRequest,
  type EventFormMessages,
  type EventFormValues,
  type GeoPlaceDto,
} from "@festita/shared";
import { festitaCoverPresets } from "@festita/design-tokens";
import { formatFriendlyDateTime, formatTime24, useFestitaLocale, useTranslation } from "@festita/i18n";
import { getApiClient } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { RequireAuth } from "@/components/RequireAuth";
import { EventAccessFields } from "@/components/EventAccessFields";
import { EventPosterArt } from "@/components/EventPosterArt";
import { CommunityPennant } from "@/components/communities/CommunityPennant";
import { LocationAddressPicker } from "@/components/LocationAddressPicker";
import { Button } from "@/components/ui/button";
import { TicketCard, TicketDivider } from "@/components/ui/card";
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
import { track } from "@/lib/analytics";
import { cn } from "@/lib/utils";

export const Route = createFileRoute("/create")({
  validateSearch: (raw: Record<string, unknown>): { community?: string; source?: AnalyticsSource } => ({
    community: typeof raw.community === "string" && raw.community.trim() ? raw.community.trim() : undefined,
    // Where the create flow was opened from, for analytics only; unknown values are dropped.
    source: parseAnalyticsSource(raw.source),
  }),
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

type RowId = "when" | "where" | "who" | "entry" | "about" | "bring";
type FieldName = keyof EventFormValues;
type RowTone = "done" | "todo" | "warn" | "accent" | "neutral";

/** Which form fields live inside each detail row, so a row can show and open on their errors. */
const ROW_FIELDS: Record<RowId, readonly FieldName[]> = {
  when: ["startsAt", "endsAt"],
  where: ["venueName", "neighborhood", "address", "accessInstructions"],
  who: ["capacity"],
  entry: ["price"],
  about: ["description"],
  bring: [],
};

/** Fields in page order, used to focus the first invalid one after a failed publish. */
const FIELD_ORDER: readonly FieldName[] = [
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

function defaultStartDate(): Date {
  const d = new Date();
  d.setDate(d.getDate() + 1);
  d.setHours(19, 30, 0, 0);
  return d;
}

function randomPresetId(): string {
  return festitaCoverPresets[Math.floor(Math.random() * festitaCoverPresets.length)]!.id;
}

/** Date-time value in the local timezone, in the `YYYY-MM-DDTHH:mm` form the calendar picker uses. */
function toLocalInput(date: Date | null): string {
  if (!date) return "";
  return new Date(date.getTime() - date.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
}

function fromLocalInput(value: string): Date | null {
  if (!value) return null;
  const parsed = new Date(value);
  return Number.isNaN(parsed.getTime()) ? null : parsed;
}

function focusField(name: string) {
  const el = document.getElementById(`create-${name}`);
  if (!el) return;
  el.scrollIntoView({ block: "center", behavior: "smooth" });
  const target = el.matches("input, textarea, button") ? el : el.querySelector<HTMLElement>("button, input, textarea");
  target?.focus({ preventScroll: true });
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

function CreateEventPage() {
  const { t } = useTranslation();
  const { locale } = useFestitaLocale();
  const { user, toast } = useAuth();
  const navigate = useNavigate();
  const search = Route.useSearch();
  const messages = useEventFormMessages();
  const schema = React.useMemo(() => createEventFormSchema(messages), [messages]);

  const myCommunitiesQuery = useQuery({
    queryKey: ["my-communities"],
    queryFn: () => getApiClient().listMyCommunities(),
    enabled: Boolean(user),
  });
  const hostableCommunities = React.useMemo(
    () => (myCommunitiesQuery.data?.communities ?? []).filter((c) => canManageCommunityEvents(c.myRole)),
    [myCommunitiesQuery.data],
  );

  // Once per visit to the form: the start of the host funnel (event_created is recorded by the API).
  const createStartTracked = React.useRef(false);
  React.useEffect(() => {
    if (createStartTracked.current) return;
    createStartTracked.current = true;
    track("event_create_started", search.source ? { source: search.source } : undefined);
  }, [search.source]);

  const titleInputRef = React.useRef<HTMLTextAreaElement>(null);
  const didPickPresetRef = React.useRef(false);

  const defaultValues = React.useMemo<EventFormValues>(
    () => ({
      title: "",
      description: "",
      category: "house_party",
      coverPreset: festitaCoverPresets[0]!.id,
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
      communityId: search.community ?? null,
      capacity: "",
      admission: "free",
      price: "40",
      refundPolicy: "until_48h",
      bringItems: [{ label: t("create.defaultBringIce"), quantity: "2" }],
    }),
    [t],
  );

  const form = useForm({
    defaultValues,
    validators: { onMount: schema, onChange: schema },
    onSubmit: async ({ value }) => {
      if (!user) {
        toast(t("create.signInTitle"), "error");
        return;
      }
      if (paidBlocker) {
        toast(paidBlocker, "error");
        return;
      }
      try {
        const tz = Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC";
        const res = await getApiClient().createEvent(toCreateEventRequest(value, tz));
        toast(t("create.publishedToast"), "success");
        await navigate({ to: "/e/$slug", params: { slug: res.event.slug } });
      } catch (err) {
        toast(
          value.admission === "paid"
            ? paymentErrorMessage(err)
            : err instanceof Error
              ? err.message
              : t("create.publishFailedTitle"),
          "error",
        );
      }
    },
  });

  // Every new event gets a random backdrop on entry; set after mount so SSR and client agree.
  React.useEffect(() => {
    if (didPickPresetRef.current) return;
    didPickPresetRef.current = true;
    form.setFieldValue("coverPreset", randomPresetId(), { dontUpdateMeta: true });
  }, [form]);

  const values = useStore(form.store, (s) => s.values);
  const fieldMeta = useStore(form.store, (s) => s.fieldMeta);
  const submissionAttempts = useStore(form.store, (s) => s.submissionAttempts);
  const isSubmitting = useStore(form.store, (s) => s.isSubmitting);

  // Cross-browser auto-grow for the poster title textarea (works on Safari, Firefox, and Chromium).
  React.useLayoutEffect(() => {
    const el = titleInputRef.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${el.scrollHeight}px`;
  }, [values.title]);

  const selectedCommunity = React.useMemo(
    () => hostableCommunities.find((c) => c.id === values.communityId) ?? null,
    [hostableCommunities, values.communityId],
  );

  // Sync default visibility when choosing a community from URL param or selector
  const syncedCommRef = React.useRef<string | null>(null);
  React.useEffect(() => {
    if (!selectedCommunity) return;
    if (syncedCommRef.current === selectedCommunity.id) return;
    syncedCommRef.current = selectedCommunity.id;
    const defVis = defaultEventVisibilityForCommunity(selectedCommunity.visibility);
    if (values.visibility === "friends" || search.community === selectedCommunity.id) {
      form.setFieldValue("visibility", defVis);
    }
  }, [selectedCommunity, values.visibility, search.community, form]);

  const isPaid = values.admission === "paid";
  const priceCents = parsePriceInputToCents(values.price);
  const priceValid = isValidTicketPrice(priceCents);
  const personalPayoutQuery = usePayoutAccount(Boolean(user) && isPaid && !selectedCommunity);
  const communityPayoutQuery = useQuery({
    queryKey: ["community-payout-account", selectedCommunity?.slug],
    queryFn: () => getApiClient().getCommunityPayoutAccount(selectedCommunity!.slug),
    enabled: Boolean(user && isPaid && selectedCommunity),
    refetchOnWindowFocus: true,
  });
  const payoutQuery = selectedCommunity ? communityPayoutQuery : personalPayoutQuery;
  const payoutAccount = payoutQuery.data?.account ?? null;
  const payoutsReady = Boolean(payoutAccount?.chargesEnabled);
  const onboarding = useStartPayoutOnboarding();
  const [startingCommunityOnboarding, setStartingCommunityOnboarding] = React.useState(false);
  const estimate = usePayoutEstimate(isPaid ? priceCents : null);
  const paymentsConfig = usePaymentsConfig();
  const money = useMoney();
  const paymentErrorMessage = usePaymentErrorMessage();
  const paidBlocker = !isPaid
    ? null
    : !priceValid
      ? t("tickets.create.publishBlockedPrice")
      : !payoutsReady
        ? selectedCommunity && selectedCommunity.myRole !== "owner"
          ? t("communities.settings.payoutsOwnerOnly")
          : t("tickets.create.publishBlockedPayouts")
        : null;

  const [openRows, setOpenRows] = React.useState<ReadonlySet<RowId>>(() => new Set());
  const toggleRow = (id: RowId) =>
    setOpenRows((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

  /** A field's error, shown once the field was left or a publish was attempted, never while typing. */
  const shownError = (name: FieldName): string | null => {
    const meta = fieldMeta[name];
    if (!meta || !(meta.isBlurred || submissionAttempts > 0)) return null;
    return formErrorMessage(meta.errors);
  };
  const errorFor = (field: AnyFieldApi) =>
    field.state.meta.isBlurred || submissionAttempts > 0 ? formErrorMessage(field.state.meta.errors) : null;
  const rowError = (id: RowId) => ROW_FIELDS[id].map(shownError).find(Boolean) ?? null;
  const invalidCount = submissionAttempts > 0 ? FIELD_ORDER.filter((n) => fieldMeta[n]?.errors?.length).length : 0;

  const openAndFocusRow = (rowId: RowId, fieldName: FieldName) => {
    setOpenRows((prev) => new Set([...prev, rowId]));
    requestAnimationFrame(() => focusField(fieldName));
  };

  const submitForm = async () => {
    await form.handleSubmit();
    const invalid = FIELD_ORDER.filter((name) => form.getFieldMeta(name)?.errors.length);
    if (invalid.length === 0) return;
    const rowsWithErrors = (Object.keys(ROW_FIELDS) as RowId[]).filter((id) =>
      ROW_FIELDS[id].some((f) => invalid.includes(f)),
    );
    setOpenRows((prev) => new Set([...prev, ...rowsWithErrors]));
    // Wait a frame so newly opened rows are in the DOM before focusing.
    requestAnimationFrame(() => focusField(invalid[0]!));
  };

  const startOnboarding = async () => {
    try {
      if (selectedCommunity) {
        if (selectedCommunity.myRole !== "owner") {
          toast(t("communities.settings.payoutsOwnerOnly"), "error");
          return;
        }
        setStartingCommunityOnboarding(true);
        const { account } = await getApiClient().startCommunityPayoutOnboarding(
          selectedCommunity.slug,
          `${window.location.origin}/payouts/return`,
        );
        if (account.onboardingUrl) {
          window.open(account.onboardingUrl, "_blank", "noopener");
        }
        await communityPayoutQuery.refetch();
        return;
      }
      await onboarding.start();
    } catch (err) {
      toast(paymentErrorMessage(err), "error");
    } finally {
      setStartingCommunityOnboarding(false);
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
    toast(t("create.pinUpdatedToast"), "success");
  };

  const [uploadingCover, setUploadingCover] = React.useState(false);
  const handleCoverUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    setUploadingCover(true);
    try {
      const res = await getApiClient().uploadCover(file, file.name);
      form.setFieldValue("coverUrl", res.url);
      toast(t("create.coverUploadedToast"), "success");
    } catch (err) {
      toast(err instanceof Error ? err.message : t("create.uploadFailedTitle"), "error");
    } finally {
      setUploadingCover(false);
    }
  };

  const [newBringLabel, setNewBringLabel] = React.useState("");
  const [newBringQty, setNewBringQty] = React.useState("1");
  const addBringItem = () => {
    const label = newBringLabel.trim();
    if (!label) return;
    form.pushFieldValue("bringItems", { label, quantity: newBringQty.trim() || "1" });
    setNewBringLabel("");
    setNewBringQty("1");
  };

  if (!user) {
    return (
      <div className="bg-[var(--background)] px-4 py-16 text-center sm:px-6">
        <TicketCard className="mx-auto max-w-md p-8">
          <h1 className="font-display text-2xl font-extrabold">{t("create.signInTitle")}</h1>
          <p className="mt-2 text-sm text-[var(--muted-foreground)]">{t("create.signInWebSub")}</p>
          <Button asChild className="mt-6 w-full">
            <Link to="/auth">{t("create.signInOrCreate")}</Link>
          </Button>
        </TicketCard>
      </div>
    );
  }

  // --- Summaries shown on the poster and inside each detail row ---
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
  const whoSummary = `${t(`visibility.${values.visibility}`)} · ${
    values.capacity.trim() && capacityCount > 0
      ? t("create.summaryCapacity", { count: capacityCount })
      : t("create.summaryNoLimit")
  }`;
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
    <div className="bg-[var(--background)] pb-12">
      <div className="mx-auto max-w-2xl px-4 pt-6 sm:px-6 sm:pt-10">
        <div className="mb-5 sm:mb-6">
          <h1 className="font-display text-2xl font-extrabold tracking-tight text-[var(--foreground)] sm:text-3xl">
            {t("create.title")}
          </h1>
          <p className="mt-1 text-sm text-[var(--muted-foreground)]">{t("create.subtitle")}</p>
        </div>

        <form
          id="create-event-form"
          noValidate
          onSubmit={(e) => {
            e.preventDefault();
            void submitForm();
          }}
        >
          {/* Keep the outer ticket shell unclipped so calendar and address popovers never get cut off. */}
          <div className="festita-ticket bg-[var(--card)]">
            {/* Poster canvas: random preset on entry (no preset picker), optional photo upload, editable title. */}
            <div className="relative aspect-[4/3] min-h-[260px] w-full overflow-hidden rounded-t-[calc(var(--radius-ticket)-1px)] sm:aspect-[16/10] sm:min-h-[300px]">
              <EventPosterArt
                coverUrl={values.coverUrl}
                coverPreset={values.coverPreset}
                title={values.title || t("create.posterTitlePlaceholder")}
                priority
              />
              <div
                aria-hidden="true"
                className="pointer-events-none absolute inset-0 bg-gradient-to-t from-black/80 via-black/30 to-black/15"
              />
              {isPaid && priceValid && priceCents !== null && <PosterPriceSeal priceCents={priceCents} />}

              <div className="absolute left-3 top-3 flex items-center gap-2 sm:left-4 sm:top-4">
                <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-full border border-white/20 bg-black/45 px-3 py-1.5 text-xs font-semibold text-white backdrop-blur-md transition-colors hover:bg-black/65 focus-within:ring-2 focus-within:ring-white">
                  <ImagePlus className="h-3.5 w-3.5" />
                  {uploadingCover
                    ? t("create.uploading")
                    : values.coverUrl
                      ? t("create.changePoster")
                      : t("create.uploadPhoto")}
                  <input
                    type="file"
                    accept="image/jpeg,image/png,image/webp"
                    onChange={handleCoverUpload}
                    disabled={uploadingCover}
                    className="sr-only"
                  />
                </label>
                {values.coverUrl && (
                  <button
                    type="button"
                    onClick={() => form.setFieldValue("coverUrl", null)}
                    aria-label={t("create.removePoster")}
                    className="flex h-7 w-7 cursor-pointer items-center justify-center rounded-full border border-white/20 bg-black/45 text-white backdrop-blur-md transition-colors hover:bg-black/65 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                )}
              </div>

              <div className="absolute inset-x-0 bottom-0 p-4 text-white sm:p-6">
                <span className="mb-2 inline-flex items-center rounded-full border border-white/20 bg-black/35 px-2.5 py-0.5 text-[11px] font-bold tracking-wide text-white/95 backdrop-blur-sm">
                  {t(`categories.${values.category}`)}
                </span>

                <form.Field name="title">
                  {(field) => (
                    <>
                      <label htmlFor="create-title" className="sr-only">
                        {t("create.eventTitleLabel")}
                      </label>
                      <div className="relative flex items-end gap-2 border-b border-dashed border-white/40 pb-1.5 transition-colors focus-within:border-solid focus-within:border-white">
                        <textarea
                          ref={titleInputRef}
                          id="create-title"
                          rows={1}
                          maxLength={120}
                          placeholder={t("create.posterTitlePlaceholder")}
                          value={field.state.value}
                          onBlur={field.handleBlur}
                          onChange={(e) => field.handleChange(e.target.value.replace(/\n/g, " "))}
                          onKeyDown={(e) => {
                            if (e.key === "Enter") e.preventDefault();
                          }}
                          aria-invalid={titleError ? true : undefined}
                          aria-describedby={titleError ? "create-title-error" : undefined}
                          className="block max-h-[3.4em] w-full resize-none overflow-hidden bg-transparent font-display text-[28px] font-extrabold leading-[1.12] tracking-tight text-white outline-none placeholder:text-white/65 sm:text-4xl"
                        />
                        {!hasTitle && (
                          <PencilLine
                            aria-hidden="true"
                            className="mb-1.5 h-5 w-5 shrink-0 text-white/60 sm:h-6 sm:w-6"
                          />
                        )}
                      </div>
                      {titleError && (
                        <p
                          id="create-title-error"
                          role="alert"
                          className="mt-2 inline-flex items-center gap-1.5 rounded-full bg-[var(--destructive)] px-2.5 py-1 text-xs font-semibold text-white shadow-sm"
                        >
                          <AlertCircle className="h-3.5 w-3.5" />
                          {titleError}
                        </p>
                      )}
                    </>
                  )}
                </form.Field>

                <div className="mt-2.5 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs font-semibold text-white/90 sm:text-sm">
                  <span className="inline-flex items-center gap-1.5">
                    <CalendarDays className="h-3.5 w-3.5 shrink-0 text-[var(--accent)]" aria-hidden="true" />
                    {whenSummary}
                  </span>
                  {venue && (
                    <span className="inline-flex min-w-0 items-center gap-1.5">
                      <MapPin className="h-3.5 w-3.5 shrink-0 text-[var(--accent)]" aria-hidden="true" />
                      <span className="truncate">{whereSummary}</span>
                    </span>
                  )}
                </div>
              </div>
            </div>

            {/* Category strip */}
            <div className="px-4 sm:px-5">
              <form.Field name="category">
                {(field) => (
                  <div
                    role="radiogroup"
                    aria-label={t("create.categoryLabel")}
                    className="no-scrollbar -mx-4 flex gap-1.5 overflow-x-auto px-4 py-3.5 sm:-mx-5 sm:flex-wrap sm:px-5"
                  >
                    {EVENT_CATEGORIES.map((cat) => {
                      const selected = field.state.value === cat;
                      return (
                        <button
                          key={cat}
                          type="button"
                          role="radio"
                          aria-checked={selected}
                          onClick={() => field.handleChange(cat)}
                          className={cn(
                            "shrink-0 cursor-pointer rounded-full border px-3 py-1.5 text-xs font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ring)]",
                            selected
                              ? "border-[var(--stage)] bg-[var(--stage)] text-[var(--stage-foreground)] dark:border-[var(--primary)] dark:bg-[var(--primary)] dark:text-[var(--primary-foreground)]"
                              : "border-[var(--border)] bg-[var(--background)]/65 text-[var(--foreground)] hover:border-[var(--border-strong)] hover:bg-[var(--secondary)]",
                          )}
                        >
                          {t(`categories.${cat}`)}
                        </button>
                      );
                    })}
                  </div>
                )}
              </form.Field>

              <div className="-mx-4 overflow-x-clip sm:-mx-5">
                <TicketDivider className="mx-0 my-1 sm:mx-0" />
              </div>

              {/* Core invite details: When & Where */}
              <div className="divide-y divide-[var(--border)]">
                <DetailRow
                  id="when"
                  icon={CalendarDays}
                  label={t("create.rowWhen")}
                  summary={whenSummary}
                  tone={values.startsAt ? "done" : "todo"}
                  error={rowError("when")}
                  open={openRows.has("when")}
                  onToggle={() => toggleRow("when")}
                >
                  <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                    <form.Field name="startsAt">
                      {(field) => (
                        <div id="create-startsAt">
                          <DateCalendarPicker
                            label={t("create.startsLabel")}
                            value={toLocalInput(field.state.value)}
                            onChange={(next) => {
                              field.handleChange(fromLocalInput(next));
                              field.handleBlur();
                            }}
                          />
                          <FieldError error={errorFor(field)} />
                        </div>
                      )}
                    </form.Field>
                    <form.Field name="endsAt">
                      {(field) => (
                        <div id="create-endsAt">
                          <DateCalendarPicker
                            label={t("create.endsLabel")}
                            value={toLocalInput(field.state.value)}
                            onChange={(next) => {
                              field.handleChange(fromLocalInput(next));
                              field.handleBlur();
                            }}
                            optional
                          />
                          <FieldError error={errorFor(field)} />
                        </div>
                      )}
                    </form.Field>
                  </div>
                </DetailRow>

                <DetailRow
                  id="where"
                  icon={MapPin}
                  label={t("create.rowWhere")}
                  summary={whereSummary}
                  tone={whereDone ? "done" : "todo"}
                  badge={!whereDone ? t("create.requiredBadge") : undefined}
                  error={rowError("where")}
                  open={openRows.has("where")}
                  onToggle={() => toggleRow("where")}
                >
                  <div className="rounded-[var(--radius-poster)] border border-[var(--border)] bg-[var(--card)] p-3">
                    <LocationAddressPicker
                      latitude={values.latitude}
                      longitude={values.longitude}
                      onCoordinatesChange={(lat, lng) => {
                        form.setFieldValue("latitude", lat);
                        form.setFieldValue("longitude", lng);
                      }}
                      onPlaceResolved={handlePlaceResolved}
                    />
                  </div>
                  <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                    <TextField
                      form={form}
                      name="venueName"
                      label={t("create.venueLabel")}
                      placeholder={t("create.venuePlaceholder")}
                      errorFor={errorFor}
                    />
                    <TextField
                      form={form}
                      name="neighborhood"
                      label={t("create.neighborhoodLabel")}
                      placeholder={t("create.neighborhoodPlaceholder")}
                      errorFor={errorFor}
                    />
                  </div>
                  <TextField
                    form={form}
                    name="address"
                    label={t("create.addressLabel")}
                    placeholder={t("create.addressPlaceholder")}
                    errorFor={errorFor}
                  />
                  <TextField
                    form={form}
                    name="accessInstructions"
                    label={t("create.accessLabel")}
                    placeholder={t("create.accessPlaceholder")}
                    errorFor={errorFor}
                  />
                  <form.Field name="revealAddressOnRsvp">
                    {(field) => (
                      <label className="flex cursor-pointer items-center justify-between gap-4 rounded-[var(--radius-poster)] border border-[var(--border)] bg-[var(--card)] p-3.5">
                        <span className="flex min-w-0 items-start gap-2.5">
                          <Lock className="mt-0.5 h-4 w-4 shrink-0 text-[var(--muted-foreground)]" />
                          <span className="min-w-0">
                            <span className="block text-sm font-semibold text-[var(--foreground)]">
                              {t("create.revealTitle")}
                            </span>
                            <span className="block text-xs text-[var(--muted-foreground)]">{t("create.revealSub")}</span>
                          </span>
                        </span>
                        <Switch
                          checked={field.state.value}
                          onCheckedChange={field.handleChange}
                          aria-label={t("create.revealTitle")}
                        />
                      </label>
                    )}
                  </form.Field>
                </DetailRow>
              </div>

              {/* Optional customizations */}
              <div className="mt-2 border-t border-[var(--border)] pt-3">
                <p className="px-1 pb-1 text-[11px] font-bold uppercase tracking-[0.08em] text-[var(--muted-foreground)]">
                  {t("create.moreOptionsLabel")}
                </p>

                <div className="divide-y divide-[var(--border)] pb-2">
                  <DetailRow
                    id="about"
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
                        <div className="space-y-1.5">
                          <label htmlFor="create-description" className="sr-only">
                            {t("create.detailsLabel")}
                          </label>
                          <Textarea
                            id="create-description"
                            placeholder={t("create.detailsPlaceholder")}
                            value={field.state.value}
                            onBlur={field.handleBlur}
                            onChange={(e) => field.handleChange(e.target.value)}
                            className="min-h-[120px]"
                          />
                          <FieldError error={errorFor(field)} />
                        </div>
                      )}
                    </form.Field>
                  </DetailRow>

                  <DetailRow
                    id="who"
                    icon={Users}
                    label={t("create.rowWho")}
                    summary={whoSummary}
                    tone="neutral"
                    error={rowError("who")}
                    open={openRows.has("who")}
                    onToggle={() => toggleRow("who")}
                  >
                    <form.Field name="visibility">
                      {(visibility) => (
                        <form.Field name="capacity">
                          {(capacity) => (
                            <div id="create-capacity" className="space-y-4">
                              {hostableCommunities.length > 0 && (
                                <div className="space-y-2">
                                  <label className="block text-xs font-bold text-[var(--foreground)]">
                                    {t("communities.hosting.hostAs")}
                                  </label>
                                  <div className="flex flex-wrap gap-2">
                                    <button
                                      type="button"
                                      onClick={() => {
                                        form.setFieldValue("communityId", null);
                                        if (visibility.state.value === "members_only") {
                                          visibility.handleChange("public");
                                        }
                                      }}
                                      className={cn(
                                        "inline-flex h-9 cursor-pointer items-center gap-2 rounded-full border px-3.5 text-xs font-bold transition-colors",
                                        !values.communityId
                                          ? "border-[var(--stage)] bg-[var(--stage)] text-[var(--stage-foreground)]"
                                          : "border-[var(--border)] bg-[var(--card)] text-[var(--foreground)] hover:bg-[var(--secondary)]",
                                      )}
                                    >
                                      {t("communities.hosting.personal")}
                                    </button>
                                    {hostableCommunities.map((comm) => {
                                      const active = values.communityId === comm.id;
                                      return (
                                        <button
                                          key={comm.id}
                                          type="button"
                                          onClick={() => {
                                            form.setFieldValue("communityId", comm.id);
                                            visibility.handleChange(
                                              defaultEventVisibilityForCommunity(comm.visibility),
                                            );
                                          }}
                                          className={cn(
                                            "inline-flex h-9 cursor-pointer items-center gap-2 rounded-full border px-3 text-xs font-bold transition-colors",
                                            active
                                              ? "border-[var(--stage)] bg-[var(--stage)] text-[var(--stage-foreground)]"
                                              : "border-[var(--border)] bg-[var(--card)] text-[var(--foreground)] hover:bg-[var(--secondary)]",
                                          )}
                                        >
                                          <CommunityPennant
                                            name={comm.name}
                                            accent={comm.accent}
                                            avatarUrl={comm.avatarUrl}
                                            size="xs"
                                          />
                                          <span>{comm.name}</span>
                                        </button>
                                      );
                                    })}
                                  </div>
                                </div>
                              )}
                              <EventAccessFields
                                visibility={visibility.state.value}
                                onVisibilityChange={visibility.handleChange}
                                capacity={capacity.state.value}
                                isCommunityEvent={Boolean(selectedCommunity)}
                                onCapacityChange={(v) => {
                                  capacity.handleChange(v);
                                  capacity.handleBlur();
                                }}
                              />
                              <FieldError error={errorFor(capacity)} />
                            </div>
                          )}
                        </form.Field>
                      )}
                    </form.Field>
                  </DetailRow>

                  <DetailRow
                    id="entry"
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
                                <div id="create-price" className="space-y-2">
                                  <AdmissionFields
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
                                    onStartOnboarding={() => void startOnboarding()}
                                    startingOnboarding={onboarding.starting || startingCommunityOnboarding}
                                    onRefreshAccount={() => void payoutQuery.refetch()}
                                  />
                                  <FieldError error={errorFor(price)} />
                                </div>
                              )}
                            </form.Field>
                          )}
                        </form.Field>
                      )}
                    </form.Field>
                  </DetailRow>

                  <DetailRow
                    id="bring"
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
                        <div className="space-y-3">
                          <p className="text-xs text-[var(--muted-foreground)]">{t("create.bringListSub")}</p>
                          {items.state.value.length > 0 && (
                            <ul className="space-y-1.5">
                              {items.state.value.map((item, idx) => (
                                <li
                                  key={`${item.label}-${idx}`}
                                  className="flex items-center justify-between gap-3 rounded-[var(--radius-control)] border border-[var(--border)] bg-[var(--card)] py-1.5 pl-3.5 pr-1.5 text-sm"
                                >
                                  <span className="min-w-0 truncate font-medium text-[var(--foreground)]">
                                    {item.label}{" "}
                                    <span className="tabular-nums text-[var(--muted-foreground)]">×{item.quantity}</span>
                                  </span>
                                  <button
                                    type="button"
                                    aria-label={t("create.removeItem", { item: item.label })}
                                    onClick={() => items.removeValue(idx)}
                                    className="cursor-pointer rounded-md p-1.5 text-[var(--muted-foreground)] hover:text-[var(--destructive)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ring)]"
                                  >
                                    <Trash2 className="h-4 w-4" />
                                  </button>
                                </li>
                              ))}
                            </ul>
                          )}
                          <div className="flex min-w-0 gap-2">
                            <Input
                              aria-label={t("create.addItemPlaceholder")}
                              placeholder={t("create.addItemPlaceholder")}
                              value={newBringLabel}
                              onChange={(e) => setNewBringLabel(e.target.value)}
                              onKeyDown={(e) => {
                                if (e.key === "Enter") {
                                  e.preventDefault();
                                  addBringItem();
                                }
                              }}
                              className="min-w-0 flex-1"
                            />
                            <Input
                              aria-label={t("create.qtyPlaceholder")}
                              placeholder={t("create.qtyPlaceholder")}
                              inputMode="numeric"
                              value={newBringQty}
                              onChange={(e) => setNewBringQty(e.target.value)}
                              className="w-16 shrink-0 text-center"
                            />
                            <Button type="button" variant="outline" className="shrink-0" onClick={addBringItem}>
                              <Plus className="h-4 w-4" />
                              <span className="sr-only sm:not-sr-only">{t("create.addBringItemBtn")}</span>
                            </Button>
                          </div>
                        </div>
                      )}
                    </form.Field>
                  </DetailRow>

                  <form.Field name="discussionEnabled">
                    {(field) => (
                      <label className="flex cursor-pointer items-center gap-3.5 py-3.5">
                        <span
                          aria-hidden="true"
                          className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[var(--secondary)] text-[var(--foreground)]"
                        >
                          <MessageCircle className="h-4 w-4" />
                        </span>
                        <span className="min-w-0 flex-1">
                          <span className="block text-xs font-semibold text-[var(--muted-foreground)]">
                            {t("create.rowChat")}
                          </span>
                          <span className="block truncate text-sm font-semibold text-[var(--foreground)]">
                            {t("create.discussionToggleSub")}
                          </span>
                        </span>
                        <Switch
                          checked={field.state.value}
                          onCheckedChange={field.handleChange}
                          aria-label={t("create.discussionToggleTitle")}
                        />
                      </label>
                    )}
                  </form.Field>
                </div>
              </div>
            </div>
          </div>

          {/* Publish dock: dark pine-teal stub pinned above the mobile bottom nav on narrow viewports. */}
          <div className="sticky bottom-[calc(4.75rem+env(safe-area-inset-bottom))] z-30 mt-5 md:bottom-5">
            <div className="flex items-center gap-3 rounded-[var(--radius-ticket)] border border-[var(--stage-border)] bg-[var(--stage)] py-2.5 pl-4 pr-2.5 text-[var(--stage-foreground)] shadow-[0_14px_34px_rgba(11,31,30,0.28)] sm:gap-4 sm:pl-5">
              {paidBlocker ? (
                <button
                  type="button"
                  onClick={() => openAndFocusRow("entry", "price")}
                  className="flex min-w-0 flex-1 cursor-pointer items-center gap-2 text-left text-xs font-semibold leading-snug text-[var(--accent)] hover:underline sm:text-sm"
                >
                  <AlertCircle className="h-4 w-4 shrink-0" aria-hidden="true" />
                  <span className="min-w-0">{statusText}</span>
                </button>
              ) : (
                <p
                  aria-live="polite"
                  className={cn(
                    "flex min-w-0 flex-1 items-center gap-2 text-xs leading-snug sm:text-sm",
                    hasStatusWarning ? "font-semibold text-[var(--accent)]" : "text-[var(--stage-muted)]",
                  )}
                >
                  {hasStatusWarning && <AlertCircle className="h-4 w-4 shrink-0" aria-hidden="true" />}
                  <span className="min-w-0">{statusText}</span>
                </p>
              )}

              <Button type="submit" size="lg" disabled={isSubmitting || paidBlocker !== null} className="shrink-0">
                {isSubmitting
                  ? t("create.publishingCta")
                  : isPaid && priceValid && priceCents !== null
                    ? t("tickets.create.publishPaid", { price: money(priceCents) })
                    : t("create.publishCta")}
              </Button>
            </div>
          </div>
        </form>
      </div>
    </div>
  );
}

/** One detail row of the ticket stub: icon tile + full-width label/summary, expanding in place. */
function DetailRow({
  id,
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
  id: RowId;
  icon: React.ComponentType<{ className?: string }>;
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
  const bodyId = `create-row-${id}`;
  const iconToneClass = error
    ? "bg-[var(--destructive)]/12 text-[var(--destructive)]"
    : tone === "done"
      ? "bg-[var(--going-tint)] text-[var(--going)]"
      : tone === "todo"
        ? "bg-[var(--fiesta-tint)] text-[var(--primary)]"
        : tone === "warn" || tone === "accent"
          ? "bg-[var(--marigold-tint)] text-[var(--marigold-ink)]"
          : muted
            ? "bg-[var(--secondary)]/70 text-[var(--muted-foreground)]"
            : "bg-[var(--secondary)] text-[var(--foreground)]";

  return (
    <div>
      <button
        type="button"
        aria-expanded={open}
        aria-controls={bodyId}
        onClick={onToggle}
        className="-mx-2 flex w-[calc(100%+1rem)] cursor-pointer items-center gap-3.5 rounded-xl px-2 py-3.5 text-left transition-colors hover:bg-[var(--secondary)]/55 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ring)]"
      >
        <span aria-hidden="true" className={cn("flex h-9 w-9 shrink-0 items-center justify-center rounded-xl", iconToneClass)}>
          {error ? <AlertCircle className="h-4 w-4" /> : <Icon className="h-4 w-4" />}
        </span>

        <span className="min-w-0 flex-1">
          <span className="flex items-center gap-2">
            <span className="text-xs font-semibold text-[var(--muted-foreground)]">{label}</span>
            {badge && !error && (
              <span className="rounded-full bg-[var(--fiesta-tint)] px-2 py-0.5 text-[10px] font-bold text-[var(--fiesta-deep)]">
                {badge}
              </span>
            )}
          </span>
          <span
            className={cn(
              "mt-0.5 block truncate text-sm leading-snug",
              error
                ? "font-semibold text-[var(--destructive)]"
                : tone === "todo"
                  ? "font-semibold text-[var(--primary)]"
                  : tone === "warn"
                    ? "font-semibold text-[var(--marigold-ink)]"
                    : muted
                      ? "font-medium text-[var(--muted-foreground)]"
                      : "font-bold text-[var(--foreground)]",
            )}
          >
            {error ?? summary}
          </span>
        </span>

        <span className="flex shrink-0 items-center gap-2">
          {tone === "done" && !error && (
            <span
              aria-hidden="true"
              className="flex h-5 w-5 items-center justify-center rounded-full bg-[var(--going-tint)] text-[var(--going)]"
            >
              <Check className="h-3 w-3 stroke-[3]" />
            </span>
          )}
          <ChevronDown
            aria-hidden="true"
            className={cn(
              "h-4 w-4 text-[var(--muted-foreground)] transition-transform duration-150 motion-reduce:transition-none",
              open && "rotate-180",
            )}
          />
        </span>
      </button>

      {open && (
        <div
          id={bodyId}
          className="mb-3.5 mt-0.5 space-y-4 rounded-[var(--radius-poster)] border border-[var(--border)]/80 bg-[var(--background)]/75 p-4"
        >
          {children}
        </div>
      )}
    </div>
  );
}

function TextField({
  form,
  name,
  label,
  placeholder,
  errorFor,
}: {
  // The create form; typed loosely so the helper stays reusable across text fields.
  form: { Field: React.ComponentType<{ name: FieldName; children: (field: AnyFieldApi) => React.ReactNode }> };
  name: "venueName" | "neighborhood" | "address" | "accessInstructions";
  label: string;
  placeholder: string;
  errorFor: (field: AnyFieldApi) => string | null;
}) {
  const id = `create-${name}`;
  return (
    <form.Field name={name}>
      {(field) => {
        const error = errorFor(field);
        return (
          <div className="space-y-1.5">
            <label htmlFor={id} className="block text-xs font-bold text-[var(--foreground)]">
              {label}
            </label>
            <Input
              id={id}
              placeholder={placeholder}
              value={field.state.value as string}
              onBlur={field.handleBlur}
              onChange={(e) => field.handleChange(e.target.value)}
              aria-invalid={error ? true : undefined}
              aria-describedby={error ? `${id}-error` : undefined}
              className={cn(error && "border-[var(--destructive)]")}
            />
            <FieldError id={`${id}-error`} error={error} />
          </div>
        );
      }}
    </form.Field>
  );
}

function FieldError({ id, error }: { id?: string; error?: string | null }) {
  if (!error) return null;
  return (
    <p id={id} role="alert" className="mt-1.5 flex items-center gap-1.5 text-xs font-semibold text-[var(--destructive)]">
      <AlertCircle className="h-3.5 w-3.5 shrink-0" />
      {error}
    </p>
  );
}
