import { Link } from "@tanstack/react-router";
import { Check, Lock, MapPin, Megaphone, Navigation, Sparkles, Ticket } from "lucide-react";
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
import { EventPosterArt } from "./EventPosterArt";
import { AvatarStack } from "./UserAvatar";
import { CommunityPennant } from "./communities/CommunityPennant";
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
  const isPaid = event.ticketing?.priceCents != null;
  const isSoldOut = Boolean(event.ticketing?.soldOut);
  const isGoing = event.myRsvpStatus === "going";
  const formattedPrice =
    event.ticketing?.priceCents != null
      ? formatMoneyCents(event.ticketing.priceCents, event.ticketing.currency ?? "BRL", locale)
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
  const locationText =
    event.venueName && event.neighborhood && event.venueName !== event.neighborhood
      ? `${event.venueName}, ${event.neighborhood}`
      : event.venueName || event.neighborhood;

  if (featured) {
    return (
      <Link
        to="/e/$slug"
        params={{ slug: event.slug }}
        onClick={() => onSelect?.(event)}
        onMouseEnter={() => onHover?.(event.id)}
        onMouseLeave={() => onHover?.(null)}
        className={cn(
          "group relative flex flex-col overflow-hidden rounded-[22px] bg-[#FFFDF9] text-[#0B1F1E] shadow-[0_20px_50px_rgba(0,0,0,0.28)] transition-shadow duration-150 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--ring)] sm:flex-row",
          isHighlighted && "ring-2 ring-[var(--primary)]",
        )}
      >
        {/* Left Ticket Poster Panel */}
        <div className="relative flex min-h-[246px] flex-1 flex-col justify-between overflow-hidden sm:min-h-[240px]">
          <div className="absolute inset-0">
            <EventPosterArt
              coverUrl={event.coverUrl}
              coverPreset={event.coverPreset}
              title={event.title}
              priority={featured}
            />
            <div className="pointer-events-none absolute inset-0 bg-gradient-to-t from-[#0B1F1E]/94 via-[#0B1F1E]/40 to-[#0B1F1E]/18" />
          </div>

          {/* Quiet Top Poster Context (no pill clutter) */}
          <div className="relative z-10 flex items-center justify-between gap-3 px-4 pt-3.5 text-xs">
            <div className="flex items-center gap-3">
              {tonight && (
                <span className="inline-flex items-center gap-1.5 font-bold text-[#63F0C3] drop-shadow-xs">
                  <span className="h-1.5 w-1.5 rounded-full bg-[#25D39F]" aria-hidden="true" />
                  {t("discover.liveTonight")}
                </span>
              )}
              {isPromoted && (
                <span className="inline-flex items-center gap-1 font-bold text-[#FFE082] drop-shadow-xs">
                  <Megaphone className="h-3 w-3" aria-hidden="true" />
                  {t("discovery.promotedBadge")}
                </span>
              )}
            </div>
            <span className="font-semibold text-white/85 drop-shadow-xs">{categoryLabel}</span>
          </div>

          {/* Bottom Poster Copy */}
          <div className="relative z-10 p-4 pt-8 text-white sm:p-5">
            <p className="tabular-nums text-xs font-semibold text-[#FFE082]">{dateTimeLabel}</p>
            {event.community && (
              <p className="mt-1 inline-flex items-center gap-1.5 text-xs font-bold text-white/90">
                <CommunityPennant
                  name={event.community.name}
                  accent={event.community.accent}
                  avatarUrl={event.community.avatarUrl}
                  size="xs"
                />
                <span className="truncate">{event.community.name}</span>
              </p>
            )}
            <h2 className="mt-0.5 line-clamp-2 font-display text-xl font-extrabold leading-tight tracking-[-0.025em] text-white sm:text-2xl">
              {event.title}
            </h2>
            {(event.promotion?.tagline || event.description) && (
              <p className="mt-1 line-clamp-2 max-w-xl text-xs leading-relaxed text-white/82">
                {event.promotion?.tagline || event.description}
              </p>
            )}
            {/* Reserved single line so client-side distance arrival never shifts layout. */}
            <div className="mt-2.5 flex min-h-[20px] flex-nowrap items-center justify-between gap-x-3 text-xs text-white/85">
              <span className="inline-flex min-w-0 items-center gap-1">
                <MapPin className="h-3.5 w-3.5 shrink-0 text-[#FFB800]" aria-hidden="true" />
                <span className="min-w-0 truncate">{locationText}</span>
              </span>
              {distanceLabel && (
                <span className="inline-flex shrink-0 items-center gap-1 whitespace-nowrap tabular-nums text-xs font-medium text-white/85">
                  <Navigation className="h-3 w-3 shrink-0 text-[#FFB800]" aria-hidden="true" />
                  {distanceLabel}
                </span>
              )}
            </div>
            {event.isApproximateLocation && (
              <p className="mt-1 inline-flex items-center gap-1 text-xs text-white/75">
                <Lock className="h-3 w-3 shrink-0" aria-hidden="true" />
                {t("discover.addressUnlocksShort")}
              </p>
            )}
          </div>
        </div>

        {/* Die-cut Perforated Ticket Stub */}
        <div className="relative flex flex-row items-center justify-between gap-3 border-t border-dashed border-[#D8D1C3] bg-[#FFFDF9] px-4 py-3.5 sm:w-[196px] sm:flex-col sm:items-stretch sm:justify-between sm:border-l sm:border-t-0 sm:px-4 sm:py-4">
          <span
            aria-hidden="true"
            className={cn(
              "hidden h-5 w-5 rounded-full sm:absolute sm:-left-2.5 sm:-top-2.5 sm:block",
              onDarkStage ? "bg-[var(--stage)]" : "bg-[var(--background)]",
            )}
          />
          <span
            aria-hidden="true"
            className={cn(
              "hidden h-5 w-5 rounded-full sm:absolute sm:-bottom-2.5 sm:-left-2.5 sm:block",
              onDarkStage ? "bg-[var(--stage)]" : "bg-[var(--background)]",
            )}
          />

          <div className="flex min-w-0 flex-row items-center gap-3 sm:flex-col sm:items-start sm:gap-2.5">
            {isPaid && formattedPrice ? (
              <div className="sm:w-full sm:border-b sm:border-[#E5E0D5] sm:pb-2.5">
                <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#556461]">
                  <Ticket className="h-3 w-3 shrink-0 text-[#D41948]" aria-hidden="true" />
                  {isSoldOut ? t("tickets.soldOut") : t("tickets.ticketLabel")}
                </span>
                <p
                  className={cn(
                    "mt-0.5 whitespace-nowrap tabular-nums font-display text-2xl font-extrabold leading-none tracking-[-0.03em]",
                    isSoldOut ? "text-[#556461] line-through" : "text-[#0B1F1E]",
                  )}
                >
                  {formattedPrice}
                </p>
              </div>
            ) : (
              <span className="hidden items-center gap-1.5 text-[11px] font-bold text-[#0B1F1E] sm:inline-flex">
                <Sparkles className="h-3.5 w-3.5 text-[#FFB800]" aria-hidden="true" />
                {t("discover.featured")}
              </span>
            )}

            <div className="flex items-center gap-2 sm:flex-col sm:items-start sm:gap-1.5">
              {event.goingPreview.length > 0 && (
                <AvatarStack
                  users={event.goingPreview}
                  totalCount={event.goingCount}
                  max={4}
                  size="sm"
                  ringClassName="ring-2 ring-[#FFFDF9]"
                />
              )}
              <div>
                <p className="tabular-nums text-[13px] font-bold text-[#0B1F1E]">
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
          </div>

          <span
            className={cn(
              "inline-flex h-9 shrink-0 items-center justify-center rounded-[var(--radius-control)] px-4 text-xs font-extrabold transition-colors sm:w-full",
              isGoing
                ? "bg-[var(--going)] text-[var(--going-foreground)]"
                : isPaid && isSoldOut
                  ? "border border-[#C8C0B0] bg-transparent text-[#0B1F1E]"
                  : "bg-[var(--primary)] text-[var(--primary-foreground)] group-hover:bg-[var(--fiesta-deep)]",
            )}
          >
            {isGoing
              ? isPaid
                ? t("tickets.checkout.viewTicket")
                : t("attendance.going")
              : isPaid
                ? isSoldOut
                  ? t("common.waitlistOpen")
                  : t("tickets.getTicket")
                : t("attendance.join")}
          </span>
        </div>
      </Link>
    );
  }

  const notchBorderClass = isHighlighted
    ? "border-[var(--primary)]"
    : isPromoted
      ? "border-[var(--accent)]/70 group-hover:border-[var(--accent)]"
      : "border-[var(--border)] group-hover:border-[var(--border-strong)]";

  return (
    <Link
      to="/e/$slug"
      params={{ slug: event.slug }}
      onClick={() => onSelect?.(event)}
      onMouseEnter={() => onHover?.(event.id)}
      onMouseLeave={() => onHover?.(null)}
      className="group @container block h-full rounded-[var(--radius-ticket)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--ring)]"
    >
      <article
        className={cn(
          "relative flex h-full flex-col rounded-[var(--radius-ticket)] border shadow-[var(--shadow-card)] transition-colors duration-150 @lg:flex-row",
          isPaid ? "bg-[var(--stage)]" : "bg-[var(--card)]",
          isHighlighted
            ? "border-[var(--primary)] ring-2 ring-[var(--primary)]/20"
            : isPromoted
              ? "border-[var(--accent)]/70 hover:border-[var(--accent)]"
              : "border-[var(--border)] hover:border-[var(--border-strong)]",
        )}
      >
        {/* Clean, unobstructed poster art */}
        <div
          className={cn(
            "relative h-[172px] w-full shrink-0 overflow-hidden rounded-t-[calc(var(--radius-ticket)-1px)] @lg:h-auto @lg:min-h-[164px] @lg:w-[172px] @lg:rounded-l-[calc(var(--radius-ticket)-1px)] @lg:rounded-tr-none",
          )}
        >
          <EventPosterArt
            coverUrl={event.coverUrl}
            coverPreset={event.coverPreset}
            title={event.title}
            priority={featured}
          />
        </div>

        {/* Ticket Paper Body — crisp editorial typography, zero pill soup */}
        <div
          className={cn(
            "flex min-w-0 flex-1 flex-col justify-between bg-[var(--card)] px-4 py-3.5 @lg:px-4.5 @lg:py-4",
            !isPaid && "rounded-b-[calc(var(--radius-ticket)-1px)] @lg:rounded-r-[calc(var(--radius-ticket)-1px)] @lg:rounded-bl-none",
          )}
        >
          <div>
            {/* Row 1: Date/live status + quiet category (no pills) */}
            <div className="flex items-center justify-between gap-2">
              <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-0.5">
                {tonight && (
                  <span className="inline-flex shrink-0 items-center gap-1 text-[12px] font-bold text-[var(--going)]">
                    <span className="h-1.5 w-1.5 rounded-full bg-[var(--going)]" aria-hidden="true" />
                    {t("discover.tonight")}
                  </span>
                )}
                <span className="tabular-nums text-[12.5px] font-bold text-[var(--primary)]">
                  {dateTimeLabel}
                </span>
              </div>

              <div className="flex shrink-0 items-center gap-2">
                {isPromoted && (
                  <span className="inline-flex items-center gap-1 text-[11.5px] font-bold text-[var(--marigold-ink)]">
                    <Megaphone className="h-3 w-3 shrink-0" aria-hidden="true" />
                    {t("discovery.promotedBadge")}
                  </span>
                )}
                <span className="text-[12px] font-medium text-[var(--muted-foreground)]">
                  {categoryLabel}
                </span>
              </div>
            </div>

            {/* Row 2: Community host chip (if community-hosted) + Event title */}
            {event.community && (
              <div className="mt-1.5 inline-flex max-w-full items-center gap-1.5 text-[11.5px] font-bold text-[var(--muted-foreground)]">
                <CommunityPennant
                  name={event.community.name}
                  accent={event.community.accent}
                  avatarUrl={event.community.avatarUrl}
                  size="xs"
                />
                <span className="truncate">{event.community.name}</span>
              </div>
            )}
            <h3 className="mt-1 line-clamp-2 font-display text-[19px] font-extrabold leading-[1.22] tracking-[-0.025em] text-[var(--foreground)] transition-colors group-hover:text-[var(--primary)]">
              {event.title}
            </h3>

            {/* Optional description / promo tagline */}
            {(event.promotion?.tagline || event.description) && (
              <p className="mt-1 line-clamp-2 text-[13px] leading-[1.45] text-[var(--muted-foreground)]">
                {event.promotion?.tagline || event.description}
              </p>
            )}

            {/* Row 3: Venue & plain inline distance (reserved height prevents hydration CLS) */}
            <div className="mt-2.5 flex min-h-[20px] flex-nowrap items-center justify-between gap-3 text-[12.5px] text-[var(--muted-foreground)]">
              <span className="inline-flex min-w-0 items-center gap-1.5">
                <MapPin className="h-3.5 w-3.5 shrink-0 opacity-70" aria-hidden="true" />
                <span className="min-w-0 truncate">{locationText}</span>
              </span>
              {distanceLabel && (
                <span className="inline-flex shrink-0 items-center gap-1 whitespace-nowrap tabular-nums text-[12px] font-medium text-[var(--muted-foreground)]">
                  <Navigation
                    className="h-3 w-3 shrink-0 text-[var(--primary)]/80"
                    aria-hidden="true"
                  />
                  {distanceLabel}
                </span>
              )}
            </div>
          </div>

          {/* Row 4: Social proof (and clean action cue for free events) */}
          {isPaid ? (
            <div className="mt-3 flex flex-wrap items-center gap-x-2.5 gap-y-1">
              <AvatarStack
                users={event.goingPreview}
                totalCount={event.goingCount}
                max={3}
                size="sm"
              />
              <span className="tabular-nums text-[12.5px] font-semibold text-[var(--foreground)]">
                {t("common.goingCount", { count: event.goingCount })}
              </span>
              {event.friendsGoing.length > 0 && (
                <span className="tabular-nums text-[12px] font-semibold text-[var(--marigold-ink)]">
                  {t("common.friendCount", { count: event.friendsGoing.length })}
                </span>
              )}
              {!isSoldOut && spotsLeft !== null && spotsLeft > 0 && spotsLeft <= 10 && (
                <span className="tabular-nums text-[12px] font-semibold text-[var(--fiesta-deep)]">
                  {t("common.spotsLeft", { count: spotsLeft })}
                </span>
              )}
            </div>
          ) : (
            <div className="mt-3.5 flex items-center justify-between gap-3 border-t border-[var(--border)]/80 pt-3">
              <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1">
                <AvatarStack
                  users={event.goingPreview}
                  totalCount={event.goingCount}
                  max={3}
                  size="sm"
                />
                <span className="tabular-nums text-[12.5px] font-semibold text-[var(--foreground)]">
                  {t("common.goingCount", { count: event.goingCount })}
                </span>
                {event.friendsGoing.length > 0 && (
                  <span className="tabular-nums text-[12px] font-semibold text-[var(--marigold-ink)]">
                    {t("common.friendCount", { count: event.friendsGoing.length })}
                  </span>
                )}
                {!isPromoted && secondaryReason && event.friendsGoing.length === 0 && (
                  <span className="hidden items-center gap-1 text-[11.5px] font-medium text-[var(--muted-foreground)] @sm:inline-flex">
                    <Sparkles
                      className="h-3 w-3 shrink-0 text-[var(--primary)]/75"
                      aria-hidden="true"
                    />
                    {t(MATCH_REASON_KEYS[secondaryReason] as never)}
                  </span>
                )}
              </div>

              {isGoing ? (
                <span className="inline-flex shrink-0 items-center gap-1 text-[12.5px] font-bold text-[var(--going)]">
                  <Check className="h-3.5 w-3.5 stroke-[2.5]" aria-hidden="true" />
                  {t("attendance.goingBadge")}
                </span>
              ) : (
                <span className="inline-flex shrink-0 items-center text-[12.5px] font-bold text-[var(--primary)] underline-offset-4 group-hover:underline">
                  {t("attendance.join")}
                </span>
              )}
            </div>
          )}
        </div>

        {/* Paid events carry Festita's perforated Nocturnal Pine-Teal velvet ticket stub */}
        {isPaid && formattedPrice && (
          <>
            <div
              className="relative h-0 w-full shrink-0 @lg:h-auto @lg:w-0"
              aria-hidden="true"
            >
              <span className="pointer-events-none absolute inset-x-3.5 top-0 z-10 border-t border-dashed border-[var(--stage-foreground)]/25 @lg:inset-x-auto @lg:inset-y-3.5 @lg:left-0 @lg:border-l @lg:border-t-0" />
              <span
                className={cn(
                  "pointer-events-none absolute -left-[1px] -top-2 z-20 h-4 w-2 rounded-tr-full rounded-br-full border-t border-b border-r bg-[var(--background)] transition-colors",
                  "@lg:-left-2 @lg:-top-[1px] @lg:h-2 @lg:w-4 @lg:rounded-tr-none @lg:rounded-bl-full @lg:border-t-0 @lg:border-l",
                  notchBorderClass,
                )}
              />
              <span
                className={cn(
                  "pointer-events-none absolute -right-[1px] -top-2 z-20 h-4 w-2 rounded-tl-full rounded-bl-full border-t border-b border-l bg-[var(--background)] transition-colors",
                  "@lg:-bottom-[1px] @lg:-left-2 @lg:right-auto @lg:top-auto @lg:h-2 @lg:w-4 @lg:rounded-bl-none @lg:rounded-tr-full @lg:border-b-0 @lg:border-r",
                  notchBorderClass,
                )}
              />
            </div>

            <div className="flex items-center justify-between gap-3 rounded-b-[calc(var(--radius-ticket)-1px)] bg-[var(--stage)] px-4 py-3 text-[var(--stage-foreground)] @lg:w-[158px] @lg:shrink-0 @lg:flex-col @lg:items-stretch @lg:justify-between @lg:rounded-r-[calc(var(--radius-ticket)-1px)] @lg:rounded-bl-none @lg:px-4 @lg:py-4">
              <div className="min-w-0">
                {isGoing ? (
                  <span className="inline-flex items-center gap-1 text-[11px] font-bold text-[#25D39F]">
                    <Check className="h-3 w-3 stroke-[2.75]" aria-hidden="true" />
                    {t("attendance.goingBadge")}
                  </span>
                ) : isSoldOut ? (
                  <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-[var(--stage-muted)]">
                    <Ticket className="h-3 w-3 shrink-0 opacity-75" aria-hidden="true" />
                    <span>{t("tickets.ticketLabel")}</span>
                    <span className="tabular-nums line-through opacity-80">{formattedPrice}</span>
                  </span>
                ) : (
                  <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-[var(--stage-muted)]">
                    <Ticket className="h-3 w-3 shrink-0 text-[var(--accent)]" aria-hidden="true" />
                    {t("tickets.ticketLabel")}
                  </span>
                )}

                {isSoldOut ? (
                  <p className="mt-0.5 font-display text-[19px] font-extrabold leading-tight tracking-[-0.02em] text-[var(--stage-foreground)]">
                    {t("tickets.soldOut")}
                  </p>
                ) : (
                  <p className="mt-0.5 whitespace-nowrap tabular-nums font-display text-[22px] font-extrabold leading-none tracking-[-0.03em] text-[var(--accent)]">
                    {formattedPrice}
                  </p>
                )}
              </div>

              <span
                className={cn(
                  "inline-flex shrink-0 items-center justify-center whitespace-nowrap rounded-[var(--radius-control)] px-3.5 py-2 text-[12px] font-extrabold transition-colors @lg:w-full @lg:px-2.5",
                  isGoing
                    ? "border border-[#25D39F]/35 bg-[#12B886]/16 text-[#25D39F]"
                    : isSoldOut
                      ? "border border-white/20 bg-white/6 text-[var(--stage-foreground)] group-hover:border-white/35"
                      : "bg-[var(--stage-foreground)] text-[#0B1F1E] group-hover:bg-[var(--accent)]",
                )}
              >
                {isGoing
                  ? t("tickets.checkout.viewTicket")
                  : isSoldOut
                    ? t("common.waitlistOpen")
                    : t("tickets.getTicket")}
              </span>
            </div>
          </>
        )}
      </article>
    </Link>
  );
}
