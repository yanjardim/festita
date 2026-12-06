import * as React from "react";
import { createFileRoute, Link } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowLeft, Calendar, Clock, Lock, MapPin, ShieldCheck, SlidersHorizontal } from "lucide-react";
import type { EventDetailDto } from "@festita/shared";
import {
  DEFAULT_LOCALE,
  formatDateRange,
  formatShortDate,
  formatTime24,
  normalizeLocale,
  ptBR,
  useTranslation,
} from "@festita/i18n";
import { getApiClient } from "@/lib/api";
import { trackWebEventSignal } from "@/lib/signals";
import { EventPosterArt } from "@/components/EventPosterArt";
import { TicketRsvpDock } from "@/components/TicketRsvpDock";
import { EventHub } from "@/components/EventHub";
import { AvatarStack, UserAvatar } from "@/components/UserAvatar";
import { Map, MapMarker, useMap } from "@/components/ui/map";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { cn } from "@/lib/utils";

export const Route = createFileRoute("/e/$slug")({
  loader: async ({ params }) => {
    try {
      const res = await getApiClient().getEvent(params.slug);
      return { initialEvent: res.event };
    } catch {
      return { initialEvent: null as EventDetailDto | null };
    }
  },
  head: ({ loaderData }) => {
    const evt = loaderData?.initialEvent;
    if (!evt) {
      return {
        meta: [{ title: `${ptBR.eventDetail.notFoundTitle} — Festita` }],
      };
    }
    const when = formatDateRange(evt.startsAt, evt.endsAt, DEFAULT_LOCALE);
    const desc = `${when}, ${evt.neighborhood}, ${evt.goingCount} vão. Participe no Festita.`;
    return {
      meta: [
        { title: `${evt.title} — Festita` },
        { name: "description", content: desc },
        { property: "og:title", content: evt.title },
        { property: "og:description", content: desc },
        { property: "og:type", content: "website" },
        ...(evt.coverUrl ? [{ property: "og:image", content: evt.coverUrl }] : []),
      ],
    };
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

function EventDetailPage() {
  const { t, i18n } = useTranslation();
  const locale = normalizeLocale(i18n.language);
  const { slug } = Route.useParams();
  const { initialEvent } = Route.useLoaderData();
  const queryClient = useQueryClient();
  const [guestEmail, setGuestEmail] = React.useState("");
  const [scrolledPastPoster, setScrolledPastPoster] = React.useState(false);

  React.useEffect(() => {
    const saved = window.localStorage.getItem(`festita_guest_email_${slug}`);
    if (saved) setGuestEmail(saved);
  }, [slug]);

  React.useEffect(() => {
    const onScroll = () => {
      setScrolledPastPoster(window.scrollY > 280);
    };
    onScroll();
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, []);

  const { data, refetch, isLoading } = useQuery({
    queryKey: ["event", slug, guestEmail],
    queryFn: () => getApiClient().getEvent(slug, guestEmail || undefined),
    initialData: initialEvent && !guestEmail ? { event: initialEvent } : undefined,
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

  return (
    <div className="bg-[var(--background)] pb-12">
      {/* Scroll-triggered collapsing poster top bar */}
      <div
        aria-hidden={!scrolledPastPoster}
        className={cn(
          "fixed left-0 right-0 top-14 z-30 overflow-hidden border-b border-white/15 transition-all duration-200 md:top-16",
          scrolledPastPoster
            ? "pointer-events-auto translate-y-0 opacity-100"
            : "pointer-events-none -translate-y-2 opacity-0",
        )}
      >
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

      {/* Mobile-web full-bleed hero poster with floating back & manage buttons */}
      <div className="relative h-64 w-full overflow-hidden bg-[var(--stage)] md:hidden">
        <EventPosterArt
          coverUrl={event.coverUrl}
          coverPreset={event.coverPreset}
          title={event.title}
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
          <div className="mb-5 hidden items-center justify-between gap-3 md:flex">
            <Link
              to="/discover"
              className="inline-flex items-center gap-1.5 text-sm font-semibold text-[var(--muted-foreground)] hover:text-[var(--foreground)]"
            >
              <ArrowLeft className="h-4 w-4" />
              {t("common.backToDiscover")}
            </Link>

            {event.canManage && (
              <Button asChild size="sm" variant="outline">
                <Link to="/e/$slug/manage" params={{ slug: event.slug }}>
                  <SlidersHorizontal className="h-3.5 w-3.5" />
                  {t("manage.manageEvent")}
                </Link>
              </Button>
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

              {/* Title, Host & Description immediately below the poster */}
              <div className="space-y-3">
                <h1 className="font-display text-3xl font-extrabold leading-tight text-[var(--foreground)] sm:text-4xl">
                  {event.title}
                </h1>

                <div className="flex flex-wrap items-center gap-3 text-sm text-[var(--muted-foreground)]">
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

              {/* Embedded Mini Venue Map */}
              <div className="overflow-hidden rounded-[var(--radius-poster)] border border-[var(--border)]">
                <div className="h-52 w-full">
                  <Map center={[event.longitude, event.latitude]} zoom={event.addressHidden ? 13 : 15}>
                    <VenueMapCameraSync
                      lat={event.latitude}
                      lng={event.longitude}
                      zoom={event.addressHidden ? 13 : 15}
                    />
                    <MapMarker longitude={event.longitude} latitude={event.latitude}>
                      <div className="flex h-8 w-8 items-center justify-center rounded-full border-2 border-white bg-[var(--primary)] text-[var(--primary-foreground)] shadow-md">
                        <MapPin className="h-4 w-4" />
                      </div>
                    </MapMarker>
                  </Map>
                </div>
                <div className="flex items-center justify-between bg-[var(--card)] px-3.5 py-2 text-xs text-[var(--muted-foreground)]">
                  <span>
                    {event.addressHidden
                      ? t("eventDetail.approxArea", { neighborhood: event.neighborhood })
                      : `${event.venueName}, ${event.neighborhood}`}
                  </span>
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

              {/* Live Event Hub (Broadcasts, Bring List, Polls, Discussion) */}
              <EventHub event={event} onRefresh={handleRefresh} />
            </div>

            {/* Right Sticky Ticket Response Dock */}
            <aside className="lg:col-span-5 xl:col-span-4">
              <div className="lg:sticky lg:top-32">
                <TicketRsvpDock
                  event={event}
                  guestEmail={guestEmail}
                  onGuestEmailSaved={handleGuestEmailSaved}
                  onEventUpdated={handleEventUpdated}
                />
              </div>
            </aside>
          </div>
      </div>
    </div>
  );
}
