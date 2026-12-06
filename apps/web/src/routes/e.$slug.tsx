import * as React from "react";
import { createFileRoute, Link } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowLeft, Calendar, Clock, Lock, MapPin, ShieldCheck } from "lucide-react";
import { EVENT_CATEGORY_LABELS, type EventDetailDto } from "@festita/shared";
import { getApiClient } from "@/lib/api";
import { EventPosterArt } from "@/components/EventPosterArt";
import { TicketRsvpDock } from "@/components/TicketRsvpDock";
import { EventHub } from "@/components/EventHub";
import { AvatarStack, UserAvatar } from "@/components/UserAvatar";
import { Map, MapMarker } from "@/components/ui/map";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { formatEventRange } from "@/lib/utils";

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
        meta: [{ title: "Event not found — Festita" }],
      };
    }
    const when = formatEventRange(evt.startsAt, evt.endsAt);
    const desc = `${when} in ${evt.neighborhood} — ${evt.goingCount} going. Join on Festita.`;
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

function EventDetailPage() {
  const { slug } = Route.useParams();
  const { initialEvent } = Route.useLoaderData();
  const queryClient = useQueryClient();
  const [guestEmail, setGuestEmail] = React.useState("");

  React.useEffect(() => {
    const saved = window.localStorage.getItem(`festita_guest_email_${slug}`);
    if (saved) setGuestEmail(saved);
  }, [slug]);

  const { data, refetch, isLoading } = useQuery({
    queryKey: ["event", slug, guestEmail],
    queryFn: () => getApiClient().getEvent(slug, guestEmail || undefined),
    initialData: initialEvent && !guestEmail ? { event: initialEvent } : undefined,
  });

  const event = data?.event ?? initialEvent;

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
      <div className="mx-auto max-w-5xl px-4 py-12 text-center text-sm text-[var(--muted-foreground)]">
        Loading event...
      </div>
    );
  }

  if (!event) {
    return (
      <div className="mx-auto max-w-xl px-4 py-16 text-center">
        <h1 className="font-display text-2xl font-bold">Event not found</h1>
        <p className="mt-2 text-sm text-[var(--muted-foreground)]">
          The link may have expired or the host removed this event.
        </p>
        <Button asChild className="mt-6">
          <Link to="/">Back to Discover</Link>
        </Button>
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-6xl px-4 py-6 sm:px-6">
      <Link
        to="/"
        className="mb-5 inline-flex items-center gap-1.5 text-sm font-semibold text-[var(--muted-foreground)] hover:text-[var(--foreground)]"
      >
        <ArrowLeft className="h-4 w-4" />
        Back to Discover
      </Link>

      <div className="grid grid-cols-1 gap-8 lg:grid-cols-12">
        {/* Left Editorial Column (62%) */}
        <div className="space-y-6 lg:col-span-7 xl:col-span-8">
          <div className="relative aspect-[16/9] w-full overflow-hidden rounded-[var(--radius-ticket)] border border-[var(--border)] shadow-[var(--shadow-ticket)]">
            <EventPosterArt
              coverUrl={event.coverUrl}
              coverPreset={event.coverPreset}
              title={event.title}
            />
            <div className="absolute left-4 top-4 flex flex-wrap gap-2">
              <Badge variant="marigold">{EVENT_CATEGORY_LABELS[event.category]}</Badge>
              {event.status === "cancelled" && <Badge variant="destructive">Cancelled</Badge>}
              {event.visibility === "invite_only" && (
                <Badge variant="outline" className="bg-[var(--card)]/95">
                  Invite only
                </Badge>
              )}
            </div>
          </div>

          <div>
            <h1 className="font-display text-3xl font-extrabold leading-tight text-[var(--foreground)] sm:text-4xl">
              {event.title}
            </h1>

            <div className="mt-3 flex flex-wrap items-center gap-3 text-sm text-[var(--muted-foreground)]">
              <span className="inline-flex items-center gap-2 font-semibold text-[var(--foreground)]">
                <UserAvatar
                  name={event.host.displayName}
                  avatarUrl={event.host.avatarUrl}
                  size="md"
                />
                Hosted by {event.host.displayName}
              </span>
              {event.cohosts.length > 0 && (
                <span className="inline-flex items-center gap-2">
                  <AvatarStack users={event.cohosts} max={3} size="xs" />
                  <span>with {event.cohosts.map((c) => c.displayName).join(", ")}</span>
                </span>
              )}
            </div>
          </div>

          {/* Date, Time & Venue Strip */}
          <Card className="grid grid-cols-1 divide-y divide-[var(--border)] sm:grid-cols-2 sm:divide-x sm:divide-y-0">
            <div className="flex items-start gap-3 p-4">
              <Calendar className="mt-0.5 h-5 w-5 shrink-0 text-[var(--primary)]" />
              <div>
                <p className="tabular-nums text-sm font-bold text-[var(--foreground)]">
                  {formatEventRange(event.startsAt, event.endsAt)}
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
                    Confirm you're going to unlock the exact address and entry note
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

          {event.description && (
            <div className="max-w-[70ch] whitespace-pre-wrap text-[15px] leading-relaxed text-[var(--foreground)]">
              {event.description}
            </div>
          )}

          {/* Embedded Mini Venue Map (mapcn) */}
          <div className="overflow-hidden rounded-[var(--radius-poster)] border border-[var(--border)]">
            <div className="h-52 w-full">
              <Map center={[event.longitude, event.latitude]} zoom={event.addressHidden ? 13 : 15}>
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
                  ? `Approximate area: ${event.neighborhood}`
                  : `${event.venueName}, ${event.neighborhood}`}
              </span>
              {!event.addressHidden && (
                <a
                  href={`https://www.openstreetmap.org/?mlat=${event.latitude}&mlon=${event.longitude}#map=16/${event.latitude}/${event.longitude}`}
                  target="_blank"
                  rel="noreferrer"
                  className="font-semibold text-[var(--primary)] hover:underline"
                >
                  Open directions
                </a>
              )}
            </div>
          </div>

          {/* Live Event Hub (Broadcasts, Bring List, Polls, Discussion) */}
          <EventHub event={event} onRefresh={handleRefresh} />
        </div>

        {/* Right Sticky Ticket RSVP Dock (38%) */}
        <aside className="lg:col-span-5 xl:col-span-4">
          <div className="sticky top-20">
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
  );
}
