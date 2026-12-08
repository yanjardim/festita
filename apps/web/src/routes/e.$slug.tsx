import * as React from "react";
import { createFileRoute, Link } from "@tanstack/react-router";
import { createIsomorphicFn } from "@tanstack/react-start";
import { setResponseStatus } from "@tanstack/react-start/server";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  ArrowLeft,
  Calendar,
  ChevronRight,
  Clock,
  History,
  Lock,
  MapPin,
  ShieldCheck,
  SlidersHorizontal,
} from "lucide-react";
import { buildEventViewedProps, getHostCtaVisibility, type EventCardDto, type EventDetailDto } from "@festita/shared";
import {
  DEFAULT_LOCALE,
  festitaI18n,
  formatDateRange,
  formatShortDate,
  formatTime24,
  normalizeLocale,
  ptBR,
  useTranslation,
} from "@festita/i18n";
import { getApiClient } from "@/lib/api";
import { buildBreadcrumbJsonLd, buildEventJsonLd, buildSeoHead, truncateMeta } from "@/lib/seo";
import { findSeoCategoryById } from "@/lib/seo-catalog";
import { trackWebEventSignal } from "@/lib/signals";
import { useAuth } from "@/lib/auth";
import { track } from "@/lib/analytics";
import { dismissHostCta, getBrowserStorage, readHostCtaDismissedAt } from "@/lib/host-cta";
import { HostCtaFooterPrompt, HostCtaRsvpPrompt } from "@/components/HostCtaPrompt";
import { EventPosterArt } from "@/components/EventPosterArt";
import { TicketRsvpDock } from "@/components/TicketRsvpDock";
import { EventHub } from "@/components/EventHub";
import { ConversationJumpChip } from "@/components/EventConversation";
import { AvatarStack, UserAvatar } from "@/components/UserAvatar";
import { CommunityPennant } from "@/components/communities/CommunityPennant";
import { SafetyMenuButton } from "@/components/safety/SafetyMenuButton";
import { ApiError } from "@festita/api-client";
import { Map, MapMarker, useMap } from "@/components/ui/map";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";

const setNotFoundStatus = createIsomorphicFn()
  .server(() => {
    setResponseStatus(404);
  })
  .client(() => {});

export const Route = createFileRoute("/e/$slug")({
  loader: async ({ params }) => {
    try {
      const res = await getApiClient().getEvent(params.slug);
      let relatedEvents: EventCardDto[] = [];
      if (res.event.visibility === "public") {
        try {
          const rel = await getApiClient().discoverEvents({
            category: res.event.category,
            time: "all",
            limit: 6,
          });
          relatedEvents = rel.events.filter((e) => e.id !== res.event.id).slice(0, 4);
        } catch {
          relatedEvents = [];
        }
      }
      return { initialEvent: res.event, relatedEvents, loadedAt: Date.now() };
    } catch {
      setNotFoundStatus();
      return {
        initialEvent: null as EventDetailDto | null,
        relatedEvents: [] as EventCardDto[],
        loadedAt: Date.now(),
      };
    }
  },
  head: ({ loaderData }) => {
    const evt = loaderData?.initialEvent;
    if (!evt) {
      return buildSeoHead({
        title: `${ptBR.eventDetail.notFoundTitle} — Festita`,
        description: ptBR.eventDetail.notFoundSub,
        noindex: true,
        nofollow: true,
        omitCanonical: true,
      });
    }
    const isPrivate = evt.visibility !== "public";
    const catEntry = findSeoCategoryById(evt.category);
    const when = formatDateRange(evt.startsAt, evt.endsAt, DEFAULT_LOCALE);
    const title = `${evt.title} em ${evt.neighborhood} — Festita`;
    const confirmedLabel = festitaI18n.t("common.goingCount", {
      count: evt.goingCount,
      lng: DEFAULT_LOCALE,
    });
    const fallbackDesc = `${when} em ${evt.neighborhood} (${confirmedLabel}). Veja detalhes e confirme presença no Festita.`;
    const description = evt.description?.trim()
      ? truncateMeta(`${evt.description.trim()} · ${when}, ${evt.neighborhood}.`, 160)
      : fallbackDesc;

    const breadcrumbItems = [
      { name: "Explorar", path: "/discover" },
      ...(catEntry ? [{ name: catEntry.labelPt, path: `/eventos/${catEntry.slug}` }] : []),
      { name: evt.title, path: `/e/${evt.slug}` },
    ];

    return buildSeoHead({
      title,
      description,
      canonicalUrl: `/e/${evt.slug}`,
      image: evt.coverUrl,
      imageAlt: evt.title,
      noindex: isPrivate,
      nofollow: isPrivate,
      jsonLd: isPrivate
        ? undefined
        : [buildEventJsonLd(evt), buildBreadcrumbJsonLd(breadcrumbItems)],
    });
  },
  component: EventDetailPage,
});

function VenueMapCameraSync({ lat, lng, zoom }: { lat: number; lng: number; zoom: number }) {
  const { map } = useMap();
  React.useEffect(() => {
    map?.easeTo({ center: [lng, lat], zoom, duration: 350 });
  }, [map, lat, lng, zoom]);
  return null;
}

function LazyVenueMap({
  latitude,
  longitude,
  addressHidden,
  locationLabel,
  loadMapLabel,
}: {
  latitude: number;
  longitude: number;
  addressHidden: boolean;
  locationLabel: string;
  loadMapLabel: string;
}) {
  const [shouldMountMap, setShouldMountMap] = React.useState(false);
  const zoom = addressHidden ? 13 : 15;

  return (
    <div className="relative h-52 w-full overflow-hidden bg-[var(--secondary)]">
      {shouldMountMap ? (
        <Map center={[longitude, latitude]} zoom={zoom}>
          <VenueMapCameraSync lat={latitude} lng={longitude} zoom={zoom} />
          <MapMarker longitude={longitude} latitude={latitude}>
            <div className="flex h-8 w-8 items-center justify-center rounded-full border-2 border-white bg-[var(--primary)] text-[var(--primary-foreground)] shadow-md">
              <MapPin className="h-4 w-4" />
            </div>
          </MapMarker>
        </Map>
      ) : (
        <div
          className="relative flex h-full w-full flex-col items-center justify-center gap-2.5 px-4 text-center"
          style={{
            backgroundImage: [
              "radial-gradient(circle at 50% 42%, color-mix(in srgb, var(--primary) 16%, transparent) 0%, transparent 58%)",
              "linear-gradient(to right, color-mix(in srgb, var(--border-strong) 45%, transparent) 1px, transparent 1px)",
              "linear-gradient(to bottom, color-mix(in srgb, var(--border-strong) 45%, transparent) 1px, transparent 1px)",
            ].join(", "),
            backgroundSize: "100% 100%, 28px 28px, 28px 28px",
            backgroundPosition: "center, center, center",
          }}
        >
          <div
            aria-hidden="true"
            className="flex h-10 w-10 items-center justify-center rounded-full border-2 border-[var(--card)] bg-[var(--primary)] text-[var(--primary-foreground)] shadow-md"
          >
            <MapPin className="h-5 w-5" />
          </div>
          <p className="max-w-xs truncate text-xs font-semibold text-[var(--foreground)]">
            {locationLabel}
          </p>
          <Button
            type="button"
            size="sm"
            variant="ink"
            onClick={() => setShouldMountMap(true)}
            aria-label={`${loadMapLabel} — ${locationLabel}`}
          >
            <MapPin className="h-3.5 w-3.5" aria-hidden="true" />
            {loadMapLabel}
          </Button>
        </div>
      )}
    </div>
  );
}

function EventDetailPage() {
  const { t, i18n } = useTranslation();
  const locale = normalizeLocale(i18n.language);
  const { slug } = Route.useParams();
  const { initialEvent, relatedEvents, loadedAt } = Route.useLoaderData();
  const queryClient = useQueryClient();
  const [guestEmail, setGuestEmail] = React.useState("");
  const [scrolledPastPoster, setScrolledPastPoster] = React.useState(false);
  const { user, loading: authLoading } = useAuth();
  // "Host your own plan" prompt: shown after this visitor saves an RSVP, hidden for 30 days once dismissed.
  const [justRsvped, setJustRsvped] = React.useState(false);
  const [hostCtaDismissal, setHostCtaDismissal] = React.useState<{
    ready: boolean;
    at: number | null;
  }>({ ready: false, at: null });

  React.useEffect(() => {
    const saved = window.localStorage.getItem(`festita_guest_email_${slug}`);
    if (saved) setGuestEmail(saved);
    setJustRsvped(false);
  }, [slug]);

  React.useEffect(() => {
    // Read after hydration so a dismissed prompt never flashes in the server-rendered page.
    setHostCtaDismissal({ ready: true, at: readHostCtaDismissedAt(getBrowserStorage()) });
  }, []);

  const handleHostCtaDismiss = React.useCallback(() => {
    const now = Date.now();
    dismissHostCta(getBrowserStorage(), now);
    setHostCtaDismissal({ ready: true, at: now });
  }, []);

  React.useEffect(() => {
    const onScroll = () => {
      setScrolledPastPoster(window.scrollY > 280);
    };
    onScroll();
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, []);

  const hasSsrInitialEvent = Boolean(initialEvent && !guestEmail);

  const { data, refetch, isLoading, error } = useQuery({
    queryKey: ["event", slug, guestEmail],
    queryFn: () => getApiClient().getEvent(slug, guestEmail || undefined),
    initialData: hasSsrInitialEvent && initialEvent ? { event: initialEvent } : undefined,
    initialDataUpdatedAt: hasSsrInitialEvent ? loadedAt : undefined,
    staleTime: 60_000,
    refetchOnMount: hasSsrInitialEvent ? false : undefined,
    retry: (count, err) => {
      if (err instanceof ApiError && (err.status === 403 || err.status === 404)) return false;
      return count < 1;
    },
  });

  const event = data?.event ?? initialEvent;

  React.useEffect(() => {
    if (!event) return;
    trackWebEventSignal(
      "view",
      { id: event.id, category: event.category, neighborhood: event.neighborhood },
      "event_detail",
      event.promotion?.campaignId,
    );
  }, [event?.id]);

  // Once per event per visit, after auth settles so host/guest are known (the guest funnel's middle step).
  const viewedEventIdRef = React.useRef<string | null>(null);
  React.useEffect(() => {
    if (!event || authLoading || viewedEventIdRef.current === event.id) return;
    viewedEventIdRef.current = event.id;
    track("event_viewed", buildEventViewedProps(event, user?.id ?? null));
  }, [event, authLoading, user?.id]);

  const handleRefresh = React.useCallback(() => {
    void refetch();
  }, [refetch]);

  const handleEventUpdated = (updated: EventDetailDto) => {
    queryClient.setQueryData(["event", slug, guestEmail], { event: updated });
  };

  const handleGuestEmailSaved = (email: string) => {
    setGuestEmail(email);
    window.localStorage.setItem(`festita_guest_email_${slug}`, email);
  };

  if (isLoading && !event) {
    return (
      <div className="bg-[var(--background)] px-4 py-16 text-center text-sm text-[var(--muted-foreground)] sm:px-6">
        {t("eventDetail.loading")}
      </div>
    );
  }

  const membersOnlyErr =
    !event && error instanceof ApiError && error.code === "community_members_only"
      ? (error.details as { community?: { slug: string; name: string; accent?: string; avatarUrl?: string | null } } | undefined)
      : null;

  if (membersOnlyErr) {
    return (
      <div className="mx-auto flex max-w-md flex-col items-center px-6 py-20 text-center">
        {membersOnlyErr.community && (
          <CommunityPennant
            name={membersOnlyErr.community.name}
            accent={membersOnlyErr.community.accent}
            avatarUrl={membersOnlyErr.community.avatarUrl}
            size="lg"
          />
        )}
        <h1 className="mt-5 font-display text-2xl font-extrabold text-[var(--foreground)]">
          {t("communities.hosting.membersOnlyEventTitle")}
        </h1>
        <p className="mt-2 text-sm text-[var(--muted-foreground)]">
          {t("communities.hosting.membersOnlyEventDesc", {
            name: membersOnlyErr.community?.name ?? t("communities.title"),
          })}
        </p>
        {membersOnlyErr.community?.slug && (
          <Button asChild className="mt-6 rounded-full px-6">
            <Link to="/c/$slug" params={{ slug: membersOnlyErr.community.slug }}>
              {t("communities.hosting.goToCommunity")}
            </Link>
          </Button>
        )}
      </div>
    );
  }

  if (!event) {
    return (
      <div className="bg-[var(--background)] px-4 py-16 text-center sm:px-6">
        <h1 className="font-display text-2xl font-bold">{t("eventDetail.notFoundTitle")}</h1>
        <p className="mt-2 text-sm text-[var(--muted-foreground)]">
          {t("eventDetail.notFoundSub")}
        </p>
        <Button asChild className="mt-6">
          <Link to="/discover">{t("common.backToDiscover")}</Link>
        </Button>
      </div>
    );
  }

  const shortDate = formatShortDate(event.startsAt, locale);
  const shortTime = formatTime24(event.startsAt, locale);
  const catEntry = findSeoCategoryById(event.category);
  const categoryLabel = t(`categories.${event.category}`);
  const eventEndMs = event.endsAt
    ? new Date(event.endsAt).getTime()
    : new Date(event.startsAt).getTime() + 3 * 60 * 60 * 1000;
  const isPastEvent = Number.isFinite(eventEndMs) && eventEndMs < Date.now();

  const locationLabel = event.addressHidden
    ? t("eventDetail.approxArea", { neighborhood: event.neighborhood })
    : `${event.venueName}, ${event.neighborhood}`;
  const loadMapLabel = locale === "en" ? "Load interactive map" : "Abrir mapa interativo";

  const hostCta =
    hostCtaDismissal.ready && !authLoading
      ? getHostCtaVisibility({
          event,
          viewerId: user?.id ?? null,
          justRsvped,
          dismissedAt: hostCtaDismissal.at,
        })
      : { rsvpConfirmation: false, footer: false };

  return (
    <div className="bg-[var(--background)] pb-12">
      {/* Scroll-triggered collapsing poster top bar */}
      {scrolledPastPoster && (
        <div className="fixed left-0 right-0 top-14 z-30 overflow-hidden border-b border-white/15 md:top-16">
          <div className="relative">
            <div className="pointer-events-none absolute inset-0 overflow-hidden">
              <EventPosterArt
                coverUrl={event.coverUrl}
                coverPreset={event.coverPreset}
                title={event.title}
                className="scale-105 opacity-75 blur-[2px]"
              />
              <div className="absolute inset-0 bg-[#0B1F1E]/78" />
            </div>

            <div className="relative mx-auto flex h-14 max-w-6xl items-center justify-between gap-4 px-4 sm:px-6">
              <div className="flex min-w-0 items-center gap-3">
                <Link
                  to="/discover"
                  aria-label={t("common.backToDiscover")}
                  className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full border border-white/20 bg-white/10 text-white transition-colors hover:bg-white/20"
                >
                  <ArrowLeft className="h-4 w-4" />
                </Link>
                <div className="min-w-0">
                  <p className="truncate font-display text-sm font-extrabold text-white sm:text-base">
                    {event.title}
                  </p>
                  <p className="tabular-nums truncate text-[11px] font-medium text-white/75">
                    {t("common.atTime", { date: shortDate, time: shortTime })}, {event.neighborhood}
                  </p>
                </div>
              </div>

              <div className="flex shrink-0 items-center gap-2">
                {event.canManage && (
                  <Link
                    to="/e/$slug/manage"
                    params={{ slug: event.slug }}
                    className="inline-flex items-center gap-1.5 rounded-full border border-white/25 bg-white/12 px-3 py-1.5 text-xs font-bold text-white transition-colors hover:bg-white/22"
                  >
                    <SlidersHorizontal className="h-3.5 w-3.5" />
                    {t("manage.button")}
                  </Link>
                )}
                <div className="hidden items-center gap-2 sm:flex">
                  {event.myRsvpStatus === "going" ? (
                    <Badge variant="going">{t("attendance.goingBadge")}</Badge>
                  ) : (
                    <span className="tabular-nums text-xs font-bold text-white/85">
                      {t("common.goingCount", { count: event.goingCount })}
                    </span>
                  )}
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Mobile-web full-bleed hero poster with floating back & manage buttons */}
      <div className="relative h-64 w-full overflow-hidden bg-[var(--stage)] md:hidden">
        <EventPosterArt
          coverUrl={event.coverUrl}
          coverPreset={event.coverPreset}
          title={event.title}
          priority
        />
        <div className="pointer-events-none absolute inset-0 bg-[#0B1F1E]/25" />
        <Link
          to="/discover"
          aria-label={t("common.backToDiscover")}
          className="absolute left-4 top-4 flex h-9 w-9 items-center justify-center rounded-full border border-white/25 bg-[#0B1F1E]/70 text-white backdrop-blur-xs"
        >
          <ArrowLeft className="h-4 w-4" />
        </Link>
        {event.canManage && (
          <Link
            to="/e/$slug/manage"
            params={{ slug: event.slug }}
            className="absolute right-4 top-4 inline-flex h-9 items-center gap-1.5 rounded-full border border-white/25 bg-[#0B1F1E]/78 px-3.5 text-xs font-bold text-white backdrop-blur-xs"
          >
            <SlidersHorizontal className="h-3.5 w-3.5" />
            {t("manage.button")}
          </Link>
        )}
        <div className="absolute bottom-9 left-4 flex flex-wrap gap-2">
          <Badge variant="marigold">{t(`categories.${event.category}`)}</Badge>
          {event.status === "cancelled" && (
            <Badge variant="destructive">{t("eventDetail.cancelled")}</Badge>
          )}
        </div>
      </div>

      {/* Event Content (mobile rounded sheet over hero poster, clean full-bleed canvas on desktop) */}
      <div className="relative z-10 mx-auto -mt-6 max-w-6xl rounded-t-[24px] bg-[var(--background)] px-4 py-5 sm:px-6 md:mt-0 md:rounded-none md:py-7">
          <div className="mb-4 flex flex-wrap items-center justify-between gap-3 md:mb-5">
            <nav
              aria-label="Breadcrumb"
              className="flex min-w-0 flex-wrap items-center gap-1.5 text-xs font-medium text-[var(--muted-foreground)] sm:text-sm"
            >
              <Link
                to="/discover"
                className="inline-flex items-center gap-1 font-semibold hover:text-[var(--foreground)]"
              >
                <ArrowLeft className="hidden h-3.5 w-3.5 md:inline" />
                {t("common.discover")}
              </Link>
              <ChevronRight className="h-3.5 w-3.5 shrink-0 opacity-60" aria-hidden="true" />
              {catEntry ? (
                <a
                  href={`/eventos/${catEntry.slug}`}
                  className="hover:text-[var(--foreground)] hover:underline"
                >
                  {categoryLabel}
                </a>
              ) : (
                <span>{categoryLabel}</span>
              )}
              <ChevronRight className="h-3.5 w-3.5 shrink-0 opacity-60" aria-hidden="true" />
              <span className="truncate font-semibold text-[var(--foreground)]">
                {event.neighborhood}
              </span>
            </nav>

            {event.canManage ? (
              <Button asChild size="sm" variant="outline" className="hidden md:inline-flex">
                <Link to="/e/$slug/manage" params={{ slug: event.slug }}>
                  <SlidersHorizontal className="h-3.5 w-3.5" />
                  {t("manage.manageEvent")}
                </Link>
              </Button>
            ) : (
              <SafetyMenuButton
                target={{ type: "event", id: event.id, person: event.host }}
                blockPerson={event.host}
                onBlocked={() => void refetch()}
              />
            )}
          </div>

          <div className="grid grid-cols-1 gap-6 lg:grid-cols-12 lg:gap-8">
            {/* Left Editorial Column */}
            <div className="space-y-5 lg:col-span-7 lg:space-y-6 xl:col-span-8">
              <div className="relative hidden aspect-[16/9] w-full overflow-hidden rounded-[var(--radius-ticket)] border border-[var(--border)] shadow-[var(--shadow-ticket)] md:block">
                <EventPosterArt
                  coverUrl={event.coverUrl}
                  coverPreset={event.coverPreset}
                  title={event.title}
                  priority
                />
                <div className="absolute left-4 top-4 flex flex-wrap gap-2">
                  <Badge variant="marigold">{t(`categories.${event.category}`)}</Badge>
                  {event.status === "cancelled" && (
                    <Badge variant="destructive">{t("eventDetail.cancelled")}</Badge>
                  )}
                  {event.visibility === "invite_only" && (
                    <Badge variant="outline" className="bg-[var(--card)]/95">
                      {t("visibility.invite_only")}
                    </Badge>
                  )}
                </div>
              </div>

              {isPastEvent && (
                <div className="flex flex-wrap items-center justify-between gap-3 rounded-[var(--radius-poster)] border border-[var(--border)] bg-[var(--secondary)]/75 px-4 py-3 text-sm">
                  <div className="flex items-center gap-2 text-[var(--foreground)]">
                    <History className="h-4 w-4 shrink-0 text-[var(--muted-foreground)]" />
                    <span className="font-semibold">Este evento já aconteceu.</span>
                  </div>
                  {catEntry ? (
                    <a
                      href={`/eventos/${catEntry.slug}`}
                      className="inline-flex items-center gap-1 text-xs font-bold text-[var(--primary)] hover:underline"
                    >
                      Ver próximos eventos de {catEntry.labelPt.toLowerCase()}
                      <ChevronRight className="h-3.5 w-3.5" />
                    </a>
                  ) : (
                    <Link
                      to="/discover"
                      className="inline-flex items-center gap-1 text-xs font-bold text-[var(--primary)] hover:underline"
                    >
                      Explorar próximos eventos
                      <ChevronRight className="h-3.5 w-3.5" />
                    </Link>
                  )}
                </div>
              )}

              {/* Title, Host & Description immediately below the poster */}
              <div className="space-y-3">
                <h1 className="font-display text-3xl font-extrabold leading-tight text-[var(--foreground)] sm:text-4xl">
                  {event.title}
                </h1>

                <div className="flex flex-wrap items-center gap-3 text-sm text-[var(--muted-foreground)]">
                  {event.community ? (
                    <>
                      <Link
                        to="/c/$slug"
                        params={{ slug: event.community.slug }}
                        className="inline-flex items-center gap-2 font-bold text-[var(--foreground)] hover:underline"
                      >
                        <CommunityPennant
                          name={event.community.name}
                          accent={event.community.accent}
                          avatarUrl={event.community.avatarUrl}
                          size="sm"
                        />
                        <span className="font-display text-base font-extrabold">{event.community.name}</span>
                      </Link>
                      <span className="text-xs text-[var(--muted-foreground)]">
                        {t("communities.hosting.createdBy", { name: event.host.displayName })}
                      </span>
                    </>
                  ) : (
                    <>
                      <span className="inline-flex items-center gap-2 font-semibold text-[var(--foreground)]">
                        <UserAvatar
                          name={event.host.displayName}
                          avatarUrl={event.host.avatarUrl}
                          size="md"
                        />
                        {t("eventDetail.hostedBy", { name: event.host.displayName })}
                      </span>
                      {event.cohosts.length > 0 && (
                        <span className="inline-flex items-center gap-2">
                          <AvatarStack users={event.cohosts} max={3} size="xs" />
                          <span>
                            {t("eventDetail.cohostedWith", {
                              names: event.cohosts.map((c) => c.displayName).join(", "),
                            })}
                          </span>
                        </span>
                      )}
                    </>
                  )}
                  <ConversationJumpChip event={event} />
                </div>

                {event.description && (
                  <p className="max-w-[70ch] whitespace-pre-wrap pt-1 text-[15px] leading-relaxed text-[var(--foreground)]">
                    {event.description}
                  </p>
                )}
              </div>

              {/* Date, Time & Venue Strip */}
              <Card className="grid grid-cols-1 divide-y divide-[var(--border)] sm:grid-cols-2 sm:divide-x sm:divide-y-0">
                <div className="flex items-start gap-3 p-4">
                  <Calendar className="mt-0.5 h-5 w-5 shrink-0 text-[var(--primary)]" />
                  <div>
                    <p className="tabular-nums text-sm font-bold text-[var(--foreground)]">
                      {formatDateRange(event.startsAt, event.endsAt, locale)}
                    </p>
                    <p className="mt-0.5 inline-flex items-center gap-1 text-xs text-[var(--muted-foreground)]">
                      <Clock className="h-3.5 w-3.5" />
                      {event.timezone}
                    </p>
                  </div>
                </div>

                <div className="flex items-start gap-3 p-4">
                  <MapPin className="mt-0.5 h-5 w-5 shrink-0 text-[var(--primary)]" />
                  <div className="min-w-0">
                    <p className="text-sm font-bold text-[var(--foreground)]">{event.venueName}</p>
                    {event.addressHidden ? (
                      <p className="mt-0.5 inline-flex items-center gap-1 text-xs font-semibold text-[var(--fiesta-deep)]">
                        <Lock className="h-3.5 w-3.5 shrink-0" />
                        {t("eventDetail.addressHiddenLong")}
                      </p>
                    ) : (
                      <>
                        {event.address && (
                          <p className="mt-0.5 text-xs text-[var(--muted-foreground)]">
                            {event.address}
                          </p>
                        )}
                        {event.accessInstructions && (
                          <p className="mt-1.5 inline-flex items-start gap-1.5 rounded-full bg-[var(--going-tint)] px-3 py-1 text-xs font-semibold text-[var(--going)]">
                            <ShieldCheck className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                            <span>{event.accessInstructions}</span>
                          </p>
                        )}
                      </>
                    )}
                  </div>
                </div>
              </Card>

              {/* Embedded Mini Venue Map (click-to-load to avoid upfront MapLibre payload) */}
              <div className="overflow-hidden rounded-[var(--radius-poster)] border border-[var(--border)]">
                <LazyVenueMap
                  latitude={event.latitude}
                  longitude={event.longitude}
                  addressHidden={event.addressHidden}
                  locationLabel={locationLabel}
                  loadMapLabel={loadMapLabel}
                />
                <div className="flex items-center justify-between bg-[var(--card)] px-3.5 py-2 text-xs text-[var(--muted-foreground)]">
                  <span>{locationLabel}</span>
                  {!event.addressHidden && (
                    <a
                      href={`https://www.openstreetmap.org/?mlat=${event.latitude}&mlon=${event.longitude}#map=16/${event.latitude}/${event.longitude}`}
                      target="_blank"
                      rel="noreferrer"
                      className="font-semibold text-[var(--primary)] hover:underline"
                    >
                      {t("eventDetail.openDirections")}
                    </a>
                  )}
                </div>
              </div>

              {/* Live Event Hub: host updates, conversation, then polls & bring list when they exist */}
              <EventHub event={event} onRefresh={handleRefresh} />

              {/* Related Events for internal linking & discovery */}
              {relatedEvents.length > 0 && (
                <section aria-labelledby="related-events-heading" className="pt-2">
                  <div className="mb-3 flex items-center justify-between gap-3">
                    <h2
                      id="related-events-heading"
                      className="font-display text-lg font-extrabold text-[var(--foreground)] sm:text-xl"
                    >
                      Mais eventos de {catEntry ? catEntry.labelPt : categoryLabel}
                    </h2>
                    {catEntry && (
                      <a
                        href={`/eventos/${catEntry.slug}`}
                        className="inline-flex shrink-0 items-center gap-1 text-xs font-bold text-[var(--primary)] hover:underline"
                      >
                        Ver todos
                        <ChevronRight className="h-3.5 w-3.5" />
                      </a>
                    )}
                  </div>
                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                    {relatedEvents.map((rel) => (
                      <Link
                        key={rel.id}
                        to="/e/$slug"
                        params={{ slug: rel.slug }}
                        className="group flex overflow-hidden rounded-[var(--radius-poster)] border border-[var(--border)] bg-[var(--card)] transition-colors hover:border-[var(--border-strong)]"
                      >
                        <div className="h-24 w-24 shrink-0 overflow-hidden bg-[var(--secondary)]">
                          <EventPosterArt
                            coverUrl={rel.coverUrl}
                            coverPreset={rel.coverPreset}
                            title={rel.title}
                            width={192}
                            height={192}
                          />
                        </div>
                        <div className="flex min-w-0 flex-1 flex-col justify-center p-3">
                          <p className="tabular-nums text-[11px] font-bold text-[var(--primary)]">
                            {t("common.atTime", {
                              date: formatShortDate(rel.startsAt, locale),
                              time: formatTime24(rel.startsAt, locale),
                            })}
                          </p>
                          <h3 className="mt-0.5 line-clamp-1 font-display text-sm font-bold text-[var(--foreground)] group-hover:text-[var(--primary)]">
                            {rel.title}
                          </h3>
                          <p className="mt-0.5 truncate text-xs text-[var(--muted-foreground)]">
                            {rel.venueName}, {rel.neighborhood}
                          </p>
                        </div>
                      </Link>
                    ))}
                  </div>
                </section>
              )}
            </div>

            {/* Right Sticky Ticket Response Dock */}
            <aside className="lg:col-span-5 xl:col-span-4">
              <div className="lg:sticky lg:top-32">
                <TicketRsvpDock
                  event={event}
                  guestEmail={guestEmail}
                  onGuestEmailSaved={handleGuestEmailSaved}
                  onEventUpdated={handleEventUpdated}
                  onRsvpSaved={(status) => setJustRsvped(status !== "cant_go")}
                  afterTicket={
                    hostCta.rsvpConfirmation ? (
                      <HostCtaRsvpPrompt onDismiss={handleHostCtaDismiss} />
                    ) : null
                  }
                />
              </div>
            </aside>
          </div>

          {hostCta.footer && (
            <HostCtaFooterPrompt onDismiss={handleHostCtaDismiss} className="mt-10" />
          )}
      </div>
    </div>
  );
}
