import { Link } from "@tanstack/react-router";
import { Calendar, Lock, MapPin, Users } from "lucide-react";
import type { EventCardDto } from "@festita/shared";
import { EVENT_CATEGORY_LABELS } from "@festita/shared";
import { EventPosterArt } from "./EventPosterArt";
import { Badge } from "./ui/badge";
import {
  cn,
  formatEventDateShort,
  formatEventTime,
  isHappeningTonight,
} from "@/lib/utils";

export interface EventCardProps {
  event: EventCardDto;
  featured?: boolean;
  isHighlighted?: boolean;
  onHover?: (id: string | null) => void;
}

export function EventCard({ event, featured = false, isHighlighted = false, onHover }: EventCardProps) {
  const tonight = isHappeningTonight(event.startsAt);
  const spotsLeft =
    event.capacity !== null ? Math.max(0, event.capacity - event.goingCount) : null;

  if (featured) {
    return (
      <Link
        to="/e/$slug"
        params={{ slug: event.slug }}
        onMouseEnter={() => onHover?.(event.id)}
        onMouseLeave={() => onHover?.(null)}
        className={cn(
          "group block overflow-hidden rounded-[var(--radius-ticket)] border-[1.5px] bg-[var(--card)] transition-all",
          isHighlighted
            ? "border-[var(--primary)] shadow-[var(--shadow-press-lg)]"
            : "border-[var(--border-strong)] shadow-[var(--shadow-press)] hover:-translate-y-0.5",
        )}
      >
        <div className="relative aspect-[16/9] w-full overflow-hidden">
          <EventPosterArt
            coverUrl={event.coverUrl}
            coverPreset={event.coverPreset}
            title={event.title}
            className="transition-transform duration-300 group-hover:scale-[1.02]"
          />
          <div className="absolute left-3 top-3 flex flex-wrap items-center gap-2">
            {tonight && <Badge variant="marigold">Tonight</Badge>}
            <Badge variant="outline" className="bg-[var(--card)]/95">
              {EVENT_CATEGORY_LABELS[event.category]}
            </Badge>
          </div>
          {event.myRsvpStatus === "going" && (
            <Badge variant="going" className="absolute right-3 top-3 bg-[var(--going)] text-[var(--going-foreground)]">
              You're going
            </Badge>
          )}
        </div>

        <div className="p-4 sm:p-5">
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs font-semibold text-[var(--primary)]">
            <span className="tabular-nums inline-flex items-center gap-1.5">
              <Calendar className="h-3.5 w-3.5" />
              {formatEventDateShort(event.startsAt)} at {formatEventTime(event.startsAt)}
            </span>
            {event.distanceKm !== null && (
              <span className="tabular-nums text-[var(--muted-foreground)]">
                {event.distanceKm.toFixed(1)} km away
              </span>
            )}
          </div>

          <h2 className="mt-1.5 font-display text-xl font-bold leading-snug text-[var(--foreground)] group-hover:text-[var(--primary)]">
            {event.title}
          </h2>

          <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1 text-sm text-[var(--muted-foreground)]">
            <span className="inline-flex items-center gap-1.5">
              <MapPin className="h-4 w-4 shrink-0" />
              {event.venueName} ({event.neighborhood})
            </span>
            {event.isApproximateLocation && (
              <span className="inline-flex items-center gap-1 text-xs font-medium text-[var(--foreground)]">
                <Lock className="h-3 w-3" />
                Exact address on RSVP
              </span>
            )}
          </div>

          <div className="mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-[var(--border)] pt-3">
            <div className="flex items-center gap-2.5">
              <span className="tabular-nums inline-flex items-center gap-1.5 text-sm font-semibold text-[var(--foreground)]">
                <Users className="h-4 w-4 text-[var(--going)]" />
                {event.goingCount} going
              </span>
              {event.friendsGoing.length > 0 && (
                <Badge variant="marigold" className="text-[11px]">
                  {event.friendsGoing.length}{" "}
                  {event.friendsGoing.length === 1 ? "friend" : "friends"} going
                </Badge>
              )}
            </div>

            {spotsLeft !== null && (
              <span className="tabular-nums text-xs font-semibold text-[var(--muted-foreground)]">
                {spotsLeft === 0 ? "Waitlist open" : `${spotsLeft} spots left`}
              </span>
            )}
          </div>
        </div>
      </Link>
    );
  }

  return (
    <Link
      to="/e/$slug"
      params={{ slug: event.slug }}
      onMouseEnter={() => onHover?.(event.id)}
      onMouseLeave={() => onHover?.(null)}
      className={cn(
        "group flex gap-3.5 rounded-[var(--radius-poster)] border bg-[var(--card)] p-3 transition-colors",
        isHighlighted
          ? "border-[var(--primary)] ring-1 ring-[var(--primary)]"
          : "border-[var(--border)] hover:border-[var(--border-strong)]",
      )}
    >
      <div className="relative h-24 w-28 shrink-0 overflow-hidden rounded-[var(--radius-control)] border border-[var(--border)] sm:h-28 sm:w-36">
        <EventPosterArt
          coverUrl={event.coverUrl}
          coverPreset={event.coverPreset}
          title={event.title}
        />
        {tonight && (
          <span className="absolute left-1.5 top-1.5 rounded bg-[var(--accent)] px-1.5 py-0.5 text-[10px] font-bold text-[var(--accent-foreground)]">
            Tonight
          </span>
        )}
      </div>

      <div className="flex min-w-0 flex-1 flex-col justify-between">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <span className="tabular-nums text-xs font-bold text-[var(--primary)]">
              {formatEventDateShort(event.startsAt)} at {formatEventTime(event.startsAt)}
            </span>
            <span className="text-xs text-[var(--muted-foreground)]">
              {EVENT_CATEGORY_LABELS[event.category]}
            </span>
          </div>

          <h3 className="mt-1 line-clamp-2 font-display text-base font-bold leading-snug text-[var(--foreground)] group-hover:text-[var(--primary)] sm:text-lg">
            {event.title}
          </h3>

          <p className="mt-1 flex items-center gap-1.5 truncate text-xs text-[var(--muted-foreground)]">
            <MapPin className="h-3.5 w-3.5 shrink-0" />
            <span className="truncate">
              {event.venueName} — {event.neighborhood}
            </span>
          </p>
        </div>

        <div className="mt-2 flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <span className="tabular-nums inline-flex items-center gap-1 text-xs font-semibold text-[var(--foreground)]">
              <Users className="h-3.5 w-3.5 text-[var(--going)]" />
              {event.goingCount} going
            </span>
            {event.friendsGoing.length > 0 && (
              <span className="inline-flex items-center gap-1 rounded bg-[var(--marigold-tint)] px-2 py-0.5 text-[11px] font-semibold text-[var(--marigold-ink)]">
                {event.friendsGoing.length} {event.friendsGoing.length === 1 ? "friend" : "friends"}
              </span>
            )}
            {event.myRsvpStatus === "going" && (
              <span className="rounded bg-[var(--going-tint)] px-2 py-0.5 text-[11px] font-semibold text-[var(--going)]">
                Going
              </span>
            )}
          </div>
          {event.distanceKm !== null && (
            <span className="tabular-nums text-xs text-[var(--muted-foreground)]">
              {event.distanceKm.toFixed(1)} km
            </span>
          )}
        </div>
      </div>
    </Link>
  );
}
