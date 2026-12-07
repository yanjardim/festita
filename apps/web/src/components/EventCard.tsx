import { Link } from "@tanstack/react-router";
import { Calendar, Lock, MapPin, Megaphone, Sparkles, Ticket, X } from "lucide-react";
import {
  resolveEventDistanceKm,
  type DistanceUnit,
  type EventCardDto,
  type GeoCoordinates,
  type MatchReasonCode,
  formatMoneyCents,
} from "@festita/shared";
import {
  formatEventDistance,
  formatShortDate,
  formatTime24,
  useFestitaLocale,
  useTranslation,
} from "@festita/i18n";
import { DistancePill } from "./DistancePill";
import { EventPosterArt } from "./EventPosterArt";
import { AvatarStack } from "./UserAvatar";
import { Badge } from "./ui/badge";
import { useUserLocation } from "@/lib/location";
import { cn, isHappeningTonight } from "@/lib/utils";

const MATCH_REASON_KEYS: Record<MatchReasonCode, string> = {
  promoted: "discovery.reasonPromoted",
  friends_going: "discovery.reasonFriendsGoing",
  matches_interest: "discovery.reasonMatchesInterest",
  in_your_neighborhood: "discovery.reasonInYourNeighborhood",
  near_you: "discovery.reasonNearYou",
  happening_soon: "discovery.reasonHappeningSoon",
  trending: "discovery.reasonTrending",
  hosted_by_friend: "discovery.reasonHostedByFriend",
};

export interface EventCardProps {
  event: EventCardDto;
  featured?: boolean;
  onDarkStage?: boolean;
  isHighlighted?: boolean;
  onHover?: (id: string | null) => void;
  onSelect?: (event: EventCardDto) => void;
  onDismiss?: (event: EventCardDto) => void;
  userCoords?: GeoCoordinates | null;
  distanceUnit?: DistanceUnit;
}

export function EventCard({
  event,
  featured = false,
  onDarkStage = false,
  isHighlighted = false,
  onHover,
  onSelect,
  onDismiss,
  userCoords,
  distanceUnit,
}: EventCardProps) {
  const { t } = useTranslation();
  const { locale } = useFestitaLocale();
  const location = useUserLocation();
  const effectiveCoords = userCoords !== undefined ? userCoords : location.coords;
  const effectiveUnit = distanceUnit ?? location.unit;
  const distanceKm = resolveEventDistanceKm(event, effectiveCoords);
  const distanceLabel = formatEventDistance(distanceKm, {
    unit: effectiveUnit,
    locale,
    style: "away",
    // Only flag as approximate when we fall back to the provider's home/IP coords
    approximate: userCoords === undefined && location.isApproximate,
  });
  const tonight = isHappeningTonight(event.startsAt);
  const isPromoted = Boolean(event.promotion);
  const priceLabel =
    event.ticketing?.priceCents != null
      ? event.ticketing.soldOut
        ? t("tickets.soldOut")
        : formatMoneyCents(event.ticketing.priceCents, event.ticketing.currency ?? "BRL", locale)
      : null;
  const secondaryReason = event.matchReasons?.find(
    (r) => r !== "promoted" && r !== "friends_going",
  );
  const spotsLeft =
    event.capacity !== null ? Math.max(0, event.capacity - event.goingCount) : null;
  const dateTimeLabel = t("common.atTime", {
    date: formatShortDate(event.startsAt, locale),
    time: formatTime24(event.startsAt, locale),
  });
  const categoryLabel = t(`categories.${event.category}`);

  if (featured) {
    return (
      <Link
        to="/e/$slug"
        params={{ slug: event.slug }}
        onClick={() => onSelect?.(event)}
        onMouseEnter={() => onHover?.(event.id)}
        onMouseLeave={() => onHover?.(null)}
        className={cn(
          "group relative flex flex-col overflow-hidden rounded-[22px] bg-[#FFFDF9] text-[#0B1F1E] shadow-[0_20px_50px_rgba(0,0,0,0.28)] transition-shadow duration-150 sm:flex-row",
          isHighlighted && "ring-2 ring-[var(--primary)]",
        )}
      >
        {/* Left Ticket Poster Panel */}
        <div className="relative flex min-h-[246px] flex-1 flex-col justify-between overflow-hidden sm:min-h-[234px]">
          <div className="absolute inset-0">
            <EventPosterArt
              coverUrl={event.coverUrl}
              coverPreset={event.coverPreset}
              title={event.title}
              priority={featured}
            />
            <div className="pointer-events-none absolute inset-0 bg-gradient-to-t from-[#0B1F1E]/92 via-[#0B1F1E]/38 to-[#0B1F1E]/15" />
          </div>

          {/* Top Live & Promoted Indicator */}
          <div className="relative z-10 flex flex-wrap items-center gap-2 p-3.5">
            {tonight && (
              <span className="inline-flex items-center gap-1.5 rounded-full bg-[var(--going)] px-2.5 py-1 text-xs font-bold text-[var(--going-foreground)] shadow-xs">
                <span className="h-1.5 w-1.5 rounded-full bg-current" />
                {t("discover.liveTonight")}
              </span>
            )}
            {priceLabel && (
              <span className="tabular-nums inline-flex items-center gap-1 rounded-full bg-[#FFFDF9] px-2.5 py-1 text-xs font-extrabold text-[#0B1F1E] shadow-xs">
                <Ticket className="h-3 w-3" />
                {priceLabel}
              </span>
            )}
            {isPromoted && (
              <span className="inline-flex items-center gap-1 rounded-full bg-[#FFB800] px-2.5 py-1 text-xs font-extrabold text-[#0B1F1E] shadow-xs">
                <Megaphone className="h-3 w-3" />
                {t("discovery.promotedBadge")}
              </span>
            )}
          </div>

          {/* Bottom Poster Copy */}
          <div className="relative z-10 p-4 pt-6 text-white">
            <p className="tabular-nums text-xs font-semibold text-[#FFE082]">{dateTimeLabel}</p>
            <h2 className="mt-0.5 line-clamp-2 font-display text-xl font-extrabold leading-tight text-white sm:text-2xl">
              {event.title}
            </h2>
            {(event.promotion?.tagline || event.description) && (
              <p className="mt-1 line-clamp-2 max-w-xl text-xs leading-relaxed text-white/82">
                {event.promotion?.tagline || event.description}
              </p>
            )}
            {/* Reserved single line (pill height): the client-only DistancePill never wraps or grows the card. */}
            <div className="mt-2.5 flex min-h-[26px] flex-nowrap items-center justify-between gap-x-2.5 text-xs text-white/85">
              <span className="inline-flex min-w-0 items-center gap-1">
                <MapPin className="h-3.5 w-3.5 shrink-0 text-[#FFB800]" />
                <span className="min-w-0 truncate">
                  {event.venueName}, {event.neighborhood}
                </span>
              </span>
              {distanceLabel && (
                <DistancePill label={distanceLabel} tone="poster" className="shrink-0" />
              )}
            </div>
            {event.isApproximateLocation && (
              <p className="mt-1 inline-flex items-center gap-1 text-xs text-white/80">
                <Lock className="h-3 w-3 shrink-0" />
                {t("discover.addressUnlocksShort")}
              </p>
            )}
          </div>
        </div>

        {/* Die-cut Perforated Ticket Stub */}
        <div className="relative flex flex-row items-center justify-between gap-3 border-t border-dashed border-[#D8D1C3] bg-[#FFFDF9] px-4 py-3.5 sm:w-[184px] sm:flex-col sm:justify-between sm:border-l sm:border-t-0 sm:px-4 sm:py-4">
          <span
            aria-hidden="true"
            className={cn(
              "hidden h-5 w-5 rounded-full sm:block sm:absolute sm:-left-2.5 sm:-top-2.5",
              onDarkStage ? "bg-[var(--stage)]" : "bg-[var(--background)]",
            )}
          />
          <span
            aria-hidden="true"
            className={cn(
              "hidden h-5 w-5 rounded-full sm:block sm:absolute sm:-left-2.5 sm:-bottom-2.5",
              onDarkStage ? "bg-[var(--stage)]" : "bg-[var(--background)]",
            )}
          />

          <div className="flex flex-row items-center gap-3 sm:w-full sm:flex-col sm:gap-0 sm:text-center">
            <span className="hidden items-center gap-1 rounded-full bg-[#0B1F1E] px-2.5 py-1 text-[11px] font-bold text-[#F8F6F1] sm:inline-flex">
              <Sparkles className="h-3 w-3 text-[#FFB800]" />
              {t("discover.featured")}
            </span>
            <p className="hidden text-xs font-semibold text-[#556461] sm:mt-2 sm:block">
              {categoryLabel}
            </p>
            {event.goingPreview.length > 0 && (
              <div className="sm:mt-2">
                <AvatarStack
                  users={event.goingPreview}
                  totalCount={event.goingCount}
                  max={4}
                  size="sm"
                  ringClassName="ring-2 ring-[#FFFDF9]"
                />
              </div>
            )}
            <div className="sm:mt-1.5">
              <p className="tabular-nums text-sm font-bold text-[#0B1F1E]">
                {t("common.goingCount", { count: event.goingCount })}
              </p>
              {spotsLeft !== null && (
                <p className="tabular-nums text-[11px] font-medium text-[#556461]">
                  {spotsLeft === 0
                    ? t("common.waitlistOpen")
                    : t("common.spotsLeft", { count: spotsLeft })}
                </p>
              )}
            </div>
          </div>

          <span
            className={cn(
              "inline-flex h-9 shrink-0 items-center justify-center rounded-full px-5 text-xs font-bold shadow-xs transition-colors sm:w-full sm:px-4",
              event.myRsvpStatus === "going"
                ? "bg-[var(--going)] text-[var(--going-foreground)]"
                : "bg-[var(--primary)] text-[var(--primary-foreground)] group-hover:bg-[var(--fiesta-deep)]",
            )}
          >
            {event.myRsvpStatus === "going" ? t("attendance.going") : t("attendance.join")}
          </span>
        </div>
      </Link>
    );
  }

  return (
    <Link
      to="/e/$slug"
      params={{ slug: event.slug }}
      onClick={() => onSelect?.(event)}
      onMouseEnter={() => onHover?.(event.id)}
      onMouseLeave={() => onHover?.(null)}
      className={cn(
        "group relative flex flex-col overflow-hidden rounded-[var(--radius-poster)] border bg-[var(--card)] shadow-[var(--shadow-card)] transition-colors duration-150 sm:flex-row",
        isHighlighted
          ? "border-[var(--primary)] ring-2 ring-[var(--primary)]/20"
          : isPromoted
            ? "border-[#FFB800]/70 bg-gradient-to-r from-[var(--marigold-tint)]/60 to-[var(--card)] hover:border-[#FFB800]"
            : "border-[var(--border)] hover:border-[var(--border-strong)]",
      )}
    >
      <div className="relative h-44 w-full shrink-0 overflow-hidden sm:h-auto sm:w-44">
        <EventPosterArt
          coverUrl={event.coverUrl}
          coverPreset={event.coverPreset}
          title={event.title}
          priority={featured}
        />
        {priceLabel && (
          <span className="tabular-nums absolute left-2.5 top-2.5 inline-flex items-center gap-1 rounded-full bg-[#FFFDF9] px-2.5 py-0.5 text-[11px] font-extrabold text-[#0B1F1E] shadow-xs">
            <Ticket className="h-3 w-3" />
            {priceLabel}
          </span>
        )}
        {tonight && (
          <span className="absolute bottom-2.5 left-2.5 inline-flex items-center gap-1 rounded-full bg-[var(--going)] px-2.5 py-0.5 text-[11px] font-bold text-[var(--going-foreground)] shadow-xs">
            <span className="h-1.5 w-1.5 rounded-full bg-current" />
            {t("discover.tonight")}
          </span>
        )}
      </div>

      <div className="flex min-w-0 flex-1 flex-col justify-between p-4">
        <div>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="tabular-nums inline-flex items-center gap-1.5 text-xs font-bold text-[var(--primary)]">
              <Calendar className="h-3.5 w-3.5" />
              {dateTimeLabel}
            </span>
            <div className="flex flex-wrap items-center gap-1.5">
              {isPromoted && (
                <Badge variant="marigoldTint" size="sm">
                  <Megaphone className="h-3 w-3 shrink-0" />
                  {t("discovery.promotedBadge")}
                </Badge>
              )}
              {!isPromoted && secondaryReason && (
                <Badge variant="default" size="sm">
                  <Sparkles className="h-3 w-3 shrink-0 text-[var(--primary)]" />
                  {t(MATCH_REASON_KEYS[secondaryReason] as never)}
                </Badge>
              )}
              <Badge variant="default" size="sm">
                {categoryLabel}
              </Badge>
              {onDismiss && (
                <button
                  type="button"
                  title={t("discovery.notInterested")}
                  aria-label={t("discovery.notInterested")}
                  onClick={(e) => {
                    e.preventDefault();
                    e.stopPropagation();
                    onDismiss(event);
                  }}
                  className="inline-flex h-6 w-6 items-center justify-center rounded-full text-[var(--muted-foreground)] hover:bg-[var(--secondary)] hover:text-[var(--foreground)] cursor-pointer"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              )}
            </div>
          </div>

          <h3 className="mt-1.5 line-clamp-2 font-display text-lg font-bold leading-snug text-[var(--foreground)] group-hover:text-[var(--primary)]">
            {event.title}
          </h3>

          {(event.promotion?.tagline || event.description) && (
            <p className="mt-1 line-clamp-2 text-xs leading-relaxed text-[var(--muted-foreground)]">
              {event.promotion?.tagline || event.description}
            </p>
          )}

          {/* Reserved single line (pill height): the client-only DistancePill never wraps or grows the card. */}
          <div className="mt-2 flex min-h-[26px] flex-nowrap items-center justify-between gap-x-2.5">
            <p className="flex min-w-0 items-center gap-1.5 text-xs text-[var(--muted-foreground)]">
              <MapPin className="h-3.5 w-3.5 shrink-0" />
              <span className="min-w-0 truncate">
                {event.venueName}, {event.neighborhood}
              </span>
            </p>
            {distanceLabel && <DistancePill label={distanceLabel} className="shrink-0" />}
          </div>
        </div>

        <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-[var(--border)] pt-3">
          <div className="flex flex-wrap items-center gap-2">
            <AvatarStack
              users={event.goingPreview}
              totalCount={event.goingCount}
              max={3}
              size="sm"
            />
            <span className="tabular-nums text-xs font-semibold text-[var(--foreground)]">
              {t("common.goingCount", { count: event.goingCount })}
            </span>
            {event.friendsGoing.length > 0 && (
              <Badge variant="marigoldTint" size="sm">
                {t("common.friendCount", { count: event.friendsGoing.length })}
              </Badge>
            )}
            {event.myRsvpStatus === "going" && (
              <Badge variant="going" size="sm">
                {t("attendance.goingBadge")}
              </Badge>
            )}
          </div>

          <div className="flex items-center gap-2">
            <span
              className={cn(
                "inline-flex items-center rounded-full border px-3 py-1 text-xs font-semibold transition-colors",
                event.myRsvpStatus === "going"
                  ? "border-[var(--going)]/30 bg-[var(--going-tint)] text-[var(--going)]"
                  : "border-[var(--border)] bg-[var(--secondary)] text-[var(--foreground)] group-hover:border-[var(--primary)] group-hover:bg-[var(--primary)] group-hover:text-[var(--primary-foreground)]",
              )}
            >
              {event.myRsvpStatus === "going" ? t("attendance.going") : t("attendance.join")}
            </span>
          </div>
        </div>
      </div>
    </Link>
  );
}
