import { and, asc, desc, eq, gte, inArray, isNotNull, isNull, like, lte, or, sql, type SQL } from "drizzle-orm";
import {
  boundingBoxFromCenter,
  buildEventSearchText,
  buildPostgresPrefixTsQuery,
  canManageCommunityEvents,
  haversineKm,
  isPointInBounds,
  matchCategoriesForQuery,
  roundApproximateCoords,
  scoreEventSearchMatch,
  tokenizeSearchQuery,
  type BringItemDto,
  type BroadcastDto,
  type CommunityAccentKey,
  type CommunityBadgeDto,
  type CommunityRole,
  type CommunityVisibility,
  type DiscoveryMetaDto,
  type DiscoveryQuery,
  type EventCardDto,
  type EventCategory,
  type EventDetailDto,
  type EventStatus,
  type EventTicketingSummaryDto,
  type EventSuggestQuery,
  type EventSuggestResponseDto,
  type EventSuggestionDto,
  type EventVisibility,
  type PollDto,
  type RsvpAttendeeDto,
  type RsvpStatus,
  type UserSummary,
  type VenueSuggestionDto,
} from "@festita/shared";
import type { AppDb } from "../db/client.js";
import {
  communities,
  communityMembers,
  eventBringItems,
  eventBroadcasts,
  eventCohosts,
  eventTicketTypes,
  eventInvites,
  eventPollOptions,
  eventPolls,
  eventPollVotes,
  events,
  friendships,
  rsvps,
  users,
} from "../db/schema.js";
import { listChatMessages } from "./chat.js";
import { rankAndBlendDiscoveryEvents } from "./recommendations.js";

type UserSummaryRow = Pick<
  typeof users.$inferSelect,
  "id" | "handle" | "displayName" | "avatarUrl" | "bio" | "homeCity" | "homeLatitude" | "homeLongitude"
>;

export function toUserSummary(row: UserSummaryRow): UserSummary {
  return {
    id: row.id,
    handle: row.handle,
    displayName: row.displayName,
    avatarUrl: row.avatarUrl,
    bio: row.bio,
    homeCity: row.homeCity,
    homeLatitude: row.homeLatitude ?? null,
    homeLongitude: row.homeLongitude ?? null,
  };
}

export async function canUserManageEvent(
  db: AppDb,
  evt: Pick<typeof events.$inferSelect, "id" | "hostId" | "communityId">,
  userId: string | null,
): Promise<boolean> {
  if (!userId) return false;
  if (evt.communityId) {
    const [member] = await db
      .select({ role: communityMembers.role })
      .from(communityMembers)
      .where(and(eq(communityMembers.communityId, evt.communityId), eq(communityMembers.userId, userId)))
      .limit(1);
    return canManageCommunityEvents(member?.role as CommunityRole | undefined);
  }
  if (evt.hostId === userId) return true;
  const [cohost] = await db
    .select({ userId: eventCohosts.userId })
    .from(eventCohosts)
    .where(and(eq(eventCohosts.eventId, evt.id), eq(eventCohosts.userId, userId)))
    .limit(1);
  return Boolean(cohost);
}

export async function getUserCommunityMembershipIds(
  db: AppDb,
  userId: string | null,
): Promise<Set<string>> {
  if (!userId) return new Set();
  const rows = await db
    .select({ communityId: communityMembers.communityId })
    .from(communityMembers)
    .where(eq(communityMembers.userId, userId));
  return new Set(rows.map((r) => r.communityId));
}

export async function computeEventSearchTextForHost(
  db: AppDb,
  hostId: string,
  fields: {
    title: string;
    venueName: string;
    neighborhood: string;
    description: string;
    category: EventCategory;
    communityId?: string | null;
  },
): Promise<string> {
  const [host] = await db
    .select({ displayName: users.displayName, handle: users.handle })
    .from(users)
    .where(eq(users.id, hostId))
    .limit(1);
  let communityName: string | null = null;
  if (fields.communityId) {
    const [comm] = await db
      .select({ name: communities.name })
      .from(communities)
      .where(eq(communities.id, fields.communityId))
      .limit(1);
    communityName = comm?.name ?? null;
  }
  return buildEventSearchText({
    ...fields,
    hostDisplayName: host?.displayName ?? null,
    hostHandle: host?.handle ?? null,
    communityName,
  });
}

export async function syncHostEventsSearchText(db: AppDb, hostId: string): Promise<void> {
  const [host] = await db
    .select({ displayName: users.displayName, handle: users.handle })
    .from(users)
    .where(eq(users.id, hostId))
    .limit(1);
  if (!host) return;
  const hostEvents = await db
    .select({
      id: events.id,
      title: events.title,
      venueName: events.venueName,
      neighborhood: events.neighborhood,
      description: events.description,
      category: events.category,
      communityName: communities.name,
    })
    .from(events)
    .leftJoin(communities, eq(communities.id, events.communityId))
    .where(eq(events.hostId, hostId));
  for (const evt of hostEvents) {
    const searchText = buildEventSearchText({
      title: evt.title,
      venueName: evt.venueName,
      neighborhood: evt.neighborhood,
      description: evt.description,
      category: evt.category as EventCategory,
      hostDisplayName: host.displayName,
      hostHandle: host.handle,
      communityName: evt.communityName ?? null,
    });
    await db.update(events).set({ searchText }).where(eq(events.id, evt.id));
  }
}

export async function getAcceptedFriendIds(db: AppDb, userId: string | null): Promise<Set<string>> {
  if (!userId) return new Set();
  const rows = await db
    .select()
    .from(friendships)
    .where(
      and(
        eq(friendships.status, "accepted"),
        or(eq(friendships.requesterId, userId), eq(friendships.addresseeId, userId)),
      ),
    );
  const set = new Set<string>();
  for (const row of rows) {
    set.add(row.requesterId === userId ? row.addresseeId : row.requesterId);
  }
  return set;
}

function parseFlexibleDateBoundary(raw: string | undefined, boundary: "start" | "end"): Date | null {
  if (!raw) return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  const dateOnly = /^(\d{4})-(\d{2})-(\d{2})$/.exec(trimmed);
  if (dateOnly) {
    const y = Number(dateOnly[1]);
    const m = Number(dateOnly[2]) - 1;
    const d = Number(dateOnly[3]);
    return boundary === "start"
      ? new Date(Date.UTC(y, m, d, 0, 0, 0, 0))
      : new Date(Date.UTC(y, m, d, 23, 59, 59, 999));
  }
  const parsed = new Date(trimmed);
  return Number.isNaN(parsed.getTime()) ? null : parsed;
}

function getTimeFilterWindow(
  filter: DiscoveryQuery["time"],
  now = new Date(),
  dateFromRaw?: string,
  dateToRaw?: string,
): { min: Date; max: Date } | null {
  const customStart = parseFlexibleDateBoundary(dateFromRaw, "start");
  const customEnd = parseFlexibleDateBoundary(dateToRaw, "end");
  if (customStart || customEnd) {
    const min = customStart ?? new Date(now.getTime() - 3 * 60 * 60 * 1000);
    const max =
      customEnd ??
      new Date(
        min.getFullYear(),
        min.getMonth(),
        min.getDate(),
        23,
        59,
        59,
        999,
      );
    return min.getTime() <= max.getTime() ? { min, max } : { min: max, max: min };
  }

  if (filter === "all") return null;
  const nowMs = now.getTime();
  // Keep events that started within the last 3 hours (currently live)
  const liveFloorMs = nowMs - 3 * 60 * 60 * 1000;

  if (filter === "tonight") {
    const endOfTonight = new Date(now);
    endOfTonight.setHours(23, 59, 59, 999);
    // Include up to 14h window if evening is near midnight
    const maxTonight = Math.max(endOfTonight.getTime(), nowMs + 14 * 60 * 60 * 1000);
    return { min: new Date(liveFloorMs), max: new Date(maxTonight) };
  }

  if (filter === "tomorrow") {
    const start = new Date(now);
    start.setDate(start.getDate() + 1);
    start.setHours(0, 0, 0, 0);
    const end = new Date(start);
    end.setHours(23, 59, 59, 999);
    return { min: start, max: end };
  }

  if (filter === "weekend") {
    const day = now.getDay(); // 0=Sun, 5=Fri, 6=Sat
    const daysUntilFri = day <= 5 ? 5 - day : 6;
    const friday = new Date(now);
    if (day === 5 || day === 6 || day === 0) {
      friday.setHours(0, 0, 0, 0);
    } else {
      friday.setDate(friday.getDate() + daysUntilFri);
      friday.setHours(0, 0, 0, 0);
    }
    const sundayEnd = new Date(friday);
    const daysToSun = day === 0 ? 0 : day === 6 ? 1 : 7 - friday.getDay();
    sundayEnd.setDate(friday.getDate() + (day === 6 ? 1 : day === 0 ? 0 : daysToSun));
    sundayEnd.setHours(23, 59, 59, 999);
    return {
      min: new Date(Math.max(liveFloorMs, friday.getTime())),
      max: sundayEnd,
    };
  }

  if (filter === "week") {
    return {
      min: new Date(liveFloorMs),
      max: new Date(nowMs + 7 * 24 * 60 * 60 * 1000),
    };
  }

  if (filter === "month") {
    return {
      min: new Date(liveFloorMs),
      max: new Date(nowMs + 30 * 24 * 60 * 60 * 1000),
    };
  }

  return null;
}

export async function buildEventCards(
  db: AppDb,
  eventRows: (typeof events.$inferSelect)[],
  viewerUserId: string | null,
  friendIds: Set<string>,
  center?: { lat: number; lng: number },
): Promise<EventCardDto[]> {
  if (eventRows.length === 0) return [];
  const eventIds = eventRows.map((e) => e.id);
  const hostIds = [...new Set(eventRows.map((e) => e.hostId))];

  const eventIdSet = new Set(eventIds);
  const friendIdList = [...friendIds];
  const goingWithUser = and(
    inArray(rsvps.eventId, eventIds),
    eq(rsvps.status, "going"),
    isNotNull(rsvps.userId),
  );

  // Earliest 4 going members per event, ranked in SQL so we never load every RSVP row.
  const rankedGoing = db
    .select({
      eventId: rsvps.eventId,
      userId: rsvps.userId,
      rank: sql<number>`row_number() over (partition by ${rsvps.eventId} order by ${rsvps.createdAt} asc, ${rsvps.id} asc)`.as(
        "preview_rank",
      ),
    })
    .from(rsvps)
    .where(goingWithUser)
    .as("ranked_going");

  const [countRows, viewerRows, friendGoingRows, previewRows, cohostRows] = await Promise.all([
    db
      .select({
        eventId: rsvps.eventId,
        goingCount: sql<number>`coalesce(sum(case when ${rsvps.status} = 'going' then 1 + ${rsvps.plusOnes} else 0 end), 0)`.mapWith(
          Number,
        ),
        maybeCount: sql<number>`coalesce(sum(case when ${rsvps.status} = 'maybe' then 1 else 0 end), 0)`.mapWith(
          Number,
        ),
        // The host's own going RSVP, which doesn't use up a ticket on paid events.
        hostGoing: sql<number>`coalesce(sum(case when ${rsvps.status} = 'going' and ${rsvps.userId} = (select ${events.hostId} from ${events} where ${events.id} = ${rsvps.eventId}) then 1 + ${rsvps.plusOnes} else 0 end), 0)`.mapWith(
          Number,
        ),
        waitlistCount: sql<number>`coalesce(sum(case when ${rsvps.status} = 'waitlisted' then 1 else 0 end), 0)`.mapWith(
          Number,
        ),
      })
      .from(rsvps)
      .where(inArray(rsvps.eventId, eventIds))
      .groupBy(rsvps.eventId),
    viewerUserId !== null
      ? db
          .select({ eventId: rsvps.eventId, status: rsvps.status })
          .from(rsvps)
          .where(and(inArray(rsvps.eventId, eventIds), eq(rsvps.userId, viewerUserId)))
      : Promise.resolve([] as { eventId: string; status: string }[]),
    friendIdList.length > 0
      ? db
          .select({ eventId: rsvps.eventId, userId: rsvps.userId })
          .from(rsvps)
          .where(and(goingWithUser, inArray(rsvps.userId, friendIdList)))
          .orderBy(asc(rsvps.createdAt), asc(rsvps.id))
      : Promise.resolve([] as { eventId: string; userId: string | null }[]),
    db
      .select({ eventId: rankedGoing.eventId, userId: rankedGoing.userId, rank: rankedGoing.rank })
      .from(rankedGoing)
      .where(lte(rankedGoing.rank, 4))
      .orderBy(asc(rankedGoing.eventId), asc(rankedGoing.rank)),
    db.select().from(eventCohosts).where(inArray(eventCohosts.eventId, eventIds)),
  ]);

  const paidEventIds = eventRows.filter((e) => e.ticketingMode === "paid").map((e) => e.id);
  const communityIds = [
    ...new Set(eventRows.map((e) => e.communityId).filter((id): id is string => Boolean(id))),
  ];
  const [ticketTypeRows, communityRows, viewerCommunityRoles] = await Promise.all([
    paidEventIds.length > 0
      ? db
          .select()
          .from(eventTicketTypes)
          .where(and(inArray(eventTicketTypes.eventId, paidEventIds), eq(eventTicketTypes.isActive, true)))
          .orderBy(asc(eventTicketTypes.sortOrder), asc(eventTicketTypes.priceCents))
      : Promise.resolve([]),
    communityIds.length > 0
      ? db.select().from(communities).where(inArray(communities.id, communityIds))
      : Promise.resolve([]),
    viewerUserId && communityIds.length > 0
      ? db
          .select({ communityId: communityMembers.communityId, role: communityMembers.role })
          .from(communityMembers)
          .where(and(eq(communityMembers.userId, viewerUserId), inArray(communityMembers.communityId, communityIds)))
      : Promise.resolve([]),
  ]);
  const communityMap = new Map<string, CommunityBadgeDto>(
    communityRows.map((c) => [
      c.id,
      {
        id: c.id,
        slug: c.slug,
        name: c.name,
        accent: c.accent as CommunityAccentKey,
        avatarUrl: c.avatarUrl,
        visibility: c.visibility as CommunityVisibility,
      },
    ]),
  );
  const viewerRoleByCommunity = new Map<string, CommunityRole>(
    viewerCommunityRoles.map((r) => [r.communityId, r.role as CommunityRole]),
  );
  const cheapestTicketByEvent = new Map<string, typeof eventTicketTypes.$inferSelect>();
  for (const t of ticketTypeRows) {
    const prev = cheapestTicketByEvent.get(t.eventId);
    if (!prev || t.priceCents < prev.priceCents) cheapestTicketByEvent.set(t.eventId, t);
  }

  const userIdsNeeded = new Set<string>(hostIds);
  for (const r of friendGoingRows) if (r.userId) userIdsNeeded.add(r.userId);
  for (const r of previewRows) if (r.userId) userIdsNeeded.add(r.userId);
  const userRows =
    userIdsNeeded.size > 0
      ? await db
          .select({
            id: users.id,
            handle: users.handle,
            displayName: users.displayName,
            avatarUrl: users.avatarUrl,
            bio: users.bio,
            homeCity: users.homeCity,
            homeLatitude: users.homeLatitude,
            homeLongitude: users.homeLongitude,
          })
          .from(users)
          .where(inArray(users.id, [...userIdsNeeded]))
      : [];
  const userMap = new Map(userRows.map((u) => [u.id, toUserSummary(u)]));

  const countsByEvent = new Map(countRows.map((r) => [r.eventId, r]));
  const myStatusByEvent = new Map<string, RsvpStatus>();
  for (const r of viewerRows) myStatusByEvent.set(r.eventId, r.status as RsvpStatus);

  const groupUserIds = (rows: { eventId: string; userId: string | null }[]) => {
    const grouped = new Map<string, string[]>();
    for (const r of rows) {
      if (!r.userId || !eventIdSet.has(r.eventId)) continue;
      const list = grouped.get(r.eventId) ?? [];
      list.push(r.userId);
      grouped.set(r.eventId, list);
    }
    return grouped;
  };
  const friendIdsByEvent = groupUserIds(friendGoingRows);
  const previewIdsByEvent = groupUserIds(previewRows);

  const cohostsByEvent = new Map<string, Set<string>>();
  for (const c of cohostRows) {
    const set = cohostsByEvent.get(c.eventId) ?? new Set<string>();
    set.add(c.userId);
    cohostsByEvent.set(c.eventId, set);
  }

  return eventRows.map((evt) => {
    const counts = countsByEvent.get(evt.id);
    const goingCount = counts?.goingCount ?? 0;
    const maybeCount = counts?.maybeCount ?? 0;
    const waitlistCount = counts?.waitlistCount ?? 0;
    const myRsvpStatus: RsvpStatus | null = myStatusByEvent.get(evt.id) ?? null;

    const friendsGoing: UserSummary[] = [];
    for (const userId of friendIdsByEvent.get(evt.id) ?? []) {
      const u = userMap.get(userId);
      if (u) friendsGoing.push(u);
    }
    const otherGoing: UserSummary[] = [];
    for (const userId of previewIdsByEvent.get(evt.id) ?? []) {
      if (friendIds.has(userId)) continue;
      const u = userMap.get(userId);
      if (u) otherGoing.push(u);
    }

    const seenPreview = new Set<string>();
    const goingPreview: UserSummary[] = [];
    for (const candidate of [...friendsGoing, ...otherGoing]) {
      if (!seenPreview.has(candidate.id)) {
        seenPreview.add(candidate.id);
        goingPreview.push(candidate);
        if (goingPreview.length >= 4) break;
      }
    }
    const hostSummary = userMap.get(evt.hostId) ?? {
      id: evt.hostId,
      handle: "host",
      displayName: "Festita Host",
      avatarUrl: null,
      bio: null,
      homeCity: null,
    };
    if (goingPreview.length === 0) {
      goingPreview.push(hostSummary);
    }

    const isHostOrCohost =
      viewerUserId !== null &&
      (evt.communityId
        ? canManageCommunityEvents(viewerRoleByCommunity.get(evt.communityId))
        : evt.hostId === viewerUserId || (cohostsByEvent.get(evt.id)?.has(viewerUserId) ?? false));
    const canSeeExact = !evt.revealAddressOnRsvp || isHostOrCohost || myRsvpStatus === "going";
    const coords = canSeeExact
      ? { latitude: evt.latitude, longitude: evt.longitude }
      : roundApproximateCoords(evt.latitude, evt.longitude);

    const distanceKm = center ? haversineKm(center.lat, center.lng, coords.latitude, coords.longitude) : null;

    return {
      id: evt.id,
      slug: evt.slug,
      title: evt.title,
      description: evt.description,
      category: evt.category as EventCategory,
      coverUrl: evt.coverUrl,
      coverPreset: evt.coverPreset,
      startsAt: evt.startsAt.toISOString(),
      endsAt: evt.endsAt ? evt.endsAt.toISOString() : null,
      timezone: evt.timezone,
      venueName: canSeeExact ? evt.venueName : evt.neighborhood,
      neighborhood: evt.neighborhood,
      latitude: coords.latitude,
      longitude: coords.longitude,
      isApproximateLocation: !canSeeExact,
      visibility: evt.visibility as EventVisibility,
      status: evt.status as EventStatus,
      capacity: evt.capacity,
      goingCount,
      maybeCount,
      waitlistCount,
      host: hostSummary,
      community: evt.communityId ? (communityMap.get(evt.communityId) ?? null) : null,
      friendsGoing,
      goingPreview,
      myRsvpStatus,
      distanceKm,
      ticketing: toTicketingSummary(evt, cheapestTicketByEvent.get(evt.id), goingCount - (counts?.hostGoing ?? 0)),
    };
  });
}

export function toTicketingSummary(
  evt: typeof events.$inferSelect,
  ticketType: typeof eventTicketTypes.$inferSelect | undefined,
  /** Going seats excluding the host's own RSVP. */
  ticketedCount: number,
): EventTicketingSummaryDto | null {
  if (evt.ticketingMode !== "paid") return null;
  return {
    mode: "paid",
    priceCents: ticketType?.priceCents ?? null,
    currency: ticketType?.currency ?? null,
    soldOut: evt.capacity !== null && ticketedCount >= evt.capacity,
  };
}

export async function discoverEventsList(
  db: AppDb,
  query: DiscoveryQuery,
  viewerUserId: string | null,
  anonId: string | null = null,
): Promise<{ events: EventCardDto[]; meta: DiscoveryMetaDto }> {
  const bounds =
    query.north !== undefined &&
    query.south !== undefined &&
    query.east !== undefined &&
    query.west !== undefined
      ? { north: query.north, south: query.south, east: query.east, west: query.west }
      : query.lat !== undefined && query.lng !== undefined && query.radiusKm !== undefined
        ? boundingBoxFromCenter(query.lat, query.lng, query.radiusKm)
        : null;

  const now = new Date();
  const timeWindow = getTimeFilterWindow(query.time, now, query.dateFrom, query.dateTo);

  // Push status, visibility (for anonymous callers), category, time window, and geo bounding box
  // directly into Postgres so idx_events_geo and idx_events_starts_at prune rows at the DB layer.
  const whereConditions: SQL[] = [eq(events.status, "published"), isNull(events.removedAt)];
  if (!viewerUserId) {
    whereConditions.push(eq(events.visibility, "public"));
  }
  if (query.category) {
    whereConditions.push(eq(events.category, query.category));
  }
  if (timeWindow) {
    whereConditions.push(gte(events.startsAt, timeWindow.min), lte(events.startsAt, timeWindow.max));
  } else if (!query.includePast) {
    // Keep events that started within the last 3 hours (currently live), drop expired past events
    const liveFloor = new Date(now.getTime() - 3 * 60 * 60 * 1000);
    whereConditions.push(gte(events.startsAt, liveFloor));
  }
  if (bounds) {
    // Small ~660m pad on SQL bbox so events whose rounded approximate coordinates fall inside
    // the viewport are never clipped before privacy rounding is evaluated.
    const sqlPad = 0.006;
    whereConditions.push(
      gte(events.latitude, Math.max(-90, bounds.south - sqlPad)),
      lte(events.latitude, Math.min(90, bounds.north + sqlPad)),
    );
    if (bounds.west <= bounds.east) {
      whereConditions.push(
        gte(events.longitude, Math.max(-180, bounds.west - sqlPad)),
        lte(events.longitude, Math.min(180, bounds.east + sqlPad)),
      );
    } else {
      const antiMeridian = or(
        gte(events.longitude, Math.max(-180, bounds.west - sqlPad)),
        lte(events.longitude, Math.min(180, bounds.east + sqlPad)),
      );
      if (antiMeridian) whereConditions.push(antiMeridian);
    }
  }

  const qTrimmed = query.q?.trim() ?? "";
  const searchTokens = qTrimmed ? tokenizeSearchQuery(qTrimmed) : [];
  const tsQuery = qTrimmed ? buildPostgresPrefixTsQuery(qTrimmed) : null;

  const primaryWhere = [...whereConditions];
  if (tsQuery) {
    // Push full-text prefix match directly into Postgres GIN index (`idx_events_search_tsv`)
    primaryWhere.push(
      sql`to_tsvector('simple', ${events.searchText}) @@ to_tsquery('simple', ${tsQuery})`,
    );
  }

  const [friendIds, primaryCandidates, viewerInvites, viewerCohosts, viewerCommunityIds] = await Promise.all([
    getAcceptedFriendIds(db, viewerUserId),
    db
      .select()
      .from(events)
      .where(and(...primaryWhere))
      .orderBy(asc(events.startsAt))
      .limit(250),
    viewerUserId
      ? db.select().from(eventInvites).where(eq(eventInvites.inviteeUserId, viewerUserId))
      : Promise.resolve([]),
    viewerUserId
      ? db.select().from(eventCohosts).where(eq(eventCohosts.userId, viewerUserId))
      : Promise.resolve([]),
    getUserCommunityMembershipIds(db, viewerUserId),
  ]);

  let candidateEvents = primaryCandidates;
  // Mid-word substring fallback (e.g., "fest" inside "afrofest") only when the GIN prefix query
  // returned fewer candidates than requested.
  if (searchTokens.length > 0 && candidateEvents.length < query.limit) {
    const likeConditions = searchTokens.map((tok) => like(events.searchText, `%${tok}%`));
    const fallbackRows = await db
      .select()
      .from(events)
      .where(and(...whereConditions, ...likeConditions))
      .orderBy(asc(events.startsAt))
      .limit(120);
    if (fallbackRows.length > 0) {
      const seenIds = new Set(candidateEvents.map((e) => e.id));
      const merged = [...candidateEvents];
      for (const row of fallbackRows) {
        if (!seenIds.has(row.id)) {
          seenIds.add(row.id);
          merged.push(row);
        }
      }
      candidateEvents = merged;
    }
  }

  // Filter visibility: NEVER leak invite_only onto public discovery unless viewer is host/cohost/invited
  const viewerInvitedEventIds = new Set(viewerInvites.map((i) => i.eventId));
  const viewerCohostEventIds = new Set(viewerCohosts.map((c) => c.eventId));

  const visibleCandidates = candidateEvents.filter((evt) => {
    if (evt.visibility === "invite_only") {
      if (!viewerUserId) return false;
      const allowed =
        evt.hostId === viewerUserId ||
        viewerCohostEventIds.has(evt.id) ||
        viewerInvitedEventIds.has(evt.id);
      if (!allowed) return false;
    } else if (evt.visibility === "members_only") {
      if (!viewerUserId) return false;
      const allowed =
        (evt.communityId !== null && viewerCommunityIds.has(evt.communityId)) ||
        viewerInvitedEventIds.has(evt.id);
      if (!allowed) return false;
    } else if (evt.visibility === "friends") {
      if (!viewerUserId) return false;
      const allowed =
        evt.hostId === viewerUserId ||
        friendIds.has(evt.hostId) ||
        viewerCohostEventIds.has(evt.id) ||
        viewerInvitedEventIds.has(evt.id);
      if (!allowed) return false;
    }

    if (bounds) {
      // Match against exact coords or (for reveal-on-RSVP events) rounded approximate coords
      const exactMatch = isPointInBounds(evt.latitude, evt.longitude, bounds);
      if (!exactMatch) {
        if (!evt.revealAddressOnRsvp) return false;
        const approx = roundApproximateCoords(evt.latitude, evt.longitude);
        if (!isPointInBounds(approx.latitude, approx.longitude, bounds)) return false;
      }
    }

    if (query.lat !== undefined && query.lng !== undefined && query.radiusKm !== undefined) {
      if (haversineKm(query.lat, query.lng, evt.latitude, evt.longitude) > query.radiusKm) {
        return false;
      }
    }

    return true;
  });

  const center =
    query.lat !== undefined && query.lng !== undefined
      ? { lat: query.lat, lng: query.lng }
      : bounds
        ? { lat: (bounds.north + bounds.south) / 2, lng: (bounds.east + bounds.west) / 2 }
        : undefined;

  // Hydrate candidate pool (up to 160) BEFORE ranking so friendsGoing, goingCount,
  // privacy-safe venueName, host displayName/handle, and active campaigns participate accurately.
  const candidatePool = visibleCandidates.slice(0, Math.max(query.limit * 3, 120));
  let hydratedCards = await buildEventCards(db, candidatePool, viewerUserId, friendIds, center);

  // When a text query is active, score against privacy-safe visible card fields
  // (so hidden reveal-on-RSVP venues are never leaked via search) and drop non-matches.
  let searchScoreById: Map<string, number> | null = null;
  if (searchTokens.length > 0) {
    searchScoreById = new Map<string, number>();
    hydratedCards = hydratedCards.filter((card) => {
      const score = scoreEventSearchMatch(qTrimmed, {
        title: card.title,
        venueName: card.venueName,
        neighborhood: card.neighborhood,
        description: card.description,
        category: card.category,
        hostDisplayName: card.host.displayName,
        hostHandle: card.host.handle,
        communityName: card.community?.name ?? null,
      });
      if (score <= 0) return false;
      searchScoreById!.set(card.id, score);
      return true;
    });
  }

  const ranked = await rankAndBlendDiscoveryEvents(db, {
    cards: hydratedCards,
    viewerUserId,
    anonId,
    friendIds,
    sort: query.sort,
    surface: query.surface,
    center,
    limit: query.limit,
    now,
  });

  if (searchScoreById && query.sort === "recommended") {
    const orderIndex = new Map(ranked.events.map((e, i) => [e.id, i]));
    const sortedByRelevance = [...ranked.events].sort((a, b) => {
      const diff = (searchScoreById!.get(b.id) ?? 0) - (searchScoreById!.get(a.id) ?? 0);
      if (diff !== 0) return diff;
      return (orderIndex.get(a.id) ?? 0) - (orderIndex.get(b.id) ?? 0);
    });
    return { events: sortedByRelevance, meta: ranked.meta };
  }

  return ranked;
}

/**
 * Ultra-lightweight, GIN-indexed autocomplete endpoint for the Discovery "What" search bar.
 * Projects only compact columns and skips heavy RSVP/avatar/campaign/poll hydration.
 * Always searches globally across visible upcoming events, then partitions results into
 * `inArea` (matching active map bounds) and `otherPlaces` so users can jump straight to events anywhere.
 */
export async function suggestDiscoveryEvents(
  db: AppDb,
  query: EventSuggestQuery,
  viewerUserId: string | null,
): Promise<EventSuggestResponseDto> {
  const qTrimmed = query.q.trim();
  const tokens = tokenizeSearchQuery(qTrimmed);
  const categories = matchCategoriesForQuery(qTrimmed).slice(0, 3);

  if (tokens.length === 0) {
    return { inArea: [], otherPlaces: [], categories, venues: [] };
  }

  const now = new Date();
  const timeWindow = getTimeFilterWindow(query.time, now, query.dateFrom, query.dateTo);
  const bounds =
    query.north !== undefined &&
    query.south !== undefined &&
    query.east !== undefined &&
    query.west !== undefined
      ? { north: query.north, south: query.south, east: query.east, west: query.west }
      : null;

  const baseWhere: SQL[] = [eq(events.status, "published"), isNull(events.removedAt)];
  if (!viewerUserId) {
    baseWhere.push(eq(events.visibility, "public"));
  }
  if (query.category) {
    baseWhere.push(eq(events.category, query.category));
  }
  if (timeWindow) {
    baseWhere.push(gte(events.startsAt, timeWindow.min), lte(events.startsAt, timeWindow.max));
  } else {
    const liveFloor = new Date(now.getTime() - 3 * 60 * 60 * 1000);
    baseWhere.push(gte(events.startsAt, liveFloor));
  }

  const tsQuery = buildPostgresPrefixTsQuery(qTrimmed);
  const selectCols = {
    id: events.id,
    slug: events.slug,
    hostId: events.hostId,
    communityId: events.communityId,
    title: events.title,
    description: events.description,
    category: events.category,
    coverUrl: events.coverUrl,
    coverPreset: events.coverPreset,
    startsAt: events.startsAt,
    venueName: events.venueName,
    neighborhood: events.neighborhood,
    revealAddressOnRsvp: events.revealAddressOnRsvp,
    latitude: events.latitude,
    longitude: events.longitude,
    visibility: events.visibility,
    hostDisplayName: users.displayName,
    hostHandle: users.handle,
  };

  const [friendIds, primaryRows, viewerInvites, viewerCohosts, viewerGoingRsvps, viewerCommunityIds] = await Promise.all([
    getAcceptedFriendIds(db, viewerUserId),
    tsQuery
      ? db
          .select(selectCols)
          .from(events)
          .leftJoin(users, eq(events.hostId, users.id))
          .where(
            and(
              ...baseWhere,
              sql`to_tsvector('simple', ${events.searchText}) @@ to_tsquery('simple', ${tsQuery})`,
            ),
          )
          .orderBy(asc(events.startsAt))
          .limit(60)
      : Promise.resolve([]),
    viewerUserId
      ? db.select({ eventId: eventInvites.eventId }).from(eventInvites).where(eq(eventInvites.inviteeUserId, viewerUserId))
      : Promise.resolve([]),
    viewerUserId
      ? db.select({ eventId: eventCohosts.eventId }).from(eventCohosts).where(eq(eventCohosts.userId, viewerUserId))
      : Promise.resolve([]),
    viewerUserId
      ? db
          .select({ eventId: rsvps.eventId })
          .from(rsvps)
          .where(and(eq(rsvps.userId, viewerUserId), eq(rsvps.status, "going")))
      : Promise.resolve([]),
    getUserCommunityMembershipIds(db, viewerUserId),
  ]);

  let rows = primaryRows;
  if (rows.length < query.limit * 2) {
    const likeConditions = tokens.map((tok) => like(events.searchText, `%${tok}%`));
    const fallbackRows = await db
      .select(selectCols)
      .from(events)
      .leftJoin(users, eq(events.hostId, users.id))
      .where(and(...baseWhere, ...likeConditions))
      .orderBy(asc(events.startsAt))
      .limit(40);
    if (fallbackRows.length > 0) {
      const seen = new Set(rows.map((r) => r.id));
      const merged = [...rows];
      for (const r of fallbackRows) {
        if (!seen.has(r.id)) {
          seen.add(r.id);
          merged.push(r);
        }
      }
      rows = merged;
    }
  }

  const viewerInvitedIds = new Set(viewerInvites.map((i) => i.eventId));
  const viewerCohostIds = new Set(viewerCohosts.map((c) => c.eventId));
  const viewerGoingIds = new Set(viewerGoingRsvps.map((r) => r.eventId));

  type ScoredCandidate = {
    row: (typeof rows)[number];
    score: number;
    inBounds: boolean;
    canSeeExact: boolean;
    coords: { latitude: number; longitude: number };
    venueName: string;
  };

  const scored: ScoredCandidate[] = [];
  for (const row of rows) {
    if (row.visibility === "invite_only") {
      if (!viewerUserId) continue;
      if (
        row.hostId !== viewerUserId &&
        !viewerCohostIds.has(row.id) &&
        !viewerInvitedIds.has(row.id)
      ) {
        continue;
      }
    } else if (row.visibility === "members_only") {
      if (!viewerUserId) continue;
      if ((!row.communityId || !viewerCommunityIds.has(row.communityId)) && !viewerInvitedIds.has(row.id)) {
        continue;
      }
    } else if (row.visibility === "friends") {
      if (!viewerUserId) continue;
      if (
        row.hostId !== viewerUserId &&
        !friendIds.has(row.hostId) &&
        !viewerCohostIds.has(row.id) &&
        !viewerInvitedIds.has(row.id)
      ) {
        continue;
      }
    }

    const canSeeExact =
      !row.revealAddressOnRsvp ||
      (viewerUserId !== null &&
        (row.hostId === viewerUserId ||
          viewerCohostIds.has(row.id) ||
          viewerGoingIds.has(row.id)));

    const visibleVenue = canSeeExact ? row.venueName : row.neighborhood;
    const score = scoreEventSearchMatch(qTrimmed, {
      title: row.title,
      venueName: visibleVenue,
      neighborhood: row.neighborhood,
      description: row.description,
      category: row.category as EventCategory,
      hostDisplayName: row.hostDisplayName,
      hostHandle: row.hostHandle,
    });
    if (score <= 0) continue;

    const coords = canSeeExact
      ? { latitude: row.latitude, longitude: row.longitude }
      : roundApproximateCoords(row.latitude, row.longitude);

    const inBounds = bounds ? isPointInBounds(coords.latitude, coords.longitude, bounds) : true;

    scored.push({
      row,
      score,
      inBounds,
      canSeeExact,
      coords,
      venueName: visibleVenue,
    });
  }

  scored.sort((a, b) => {
    if (b.score !== a.score) return b.score - a.score;
    return a.row.startsAt.getTime() - b.row.startsAt.getTime();
  });

  const inAreaRaw = scored.filter((c) => c.inBounds).slice(0, query.limit);
  const otherRaw = bounds
    ? scored.filter((c) => !c.inBounds).slice(0, Math.min(4, query.limit))
    : [];

  // Fetch compact going counts ONLY for the small handful of returned suggestion rows
  const returnedIds = [...inAreaRaw, ...otherRaw].map((c) => c.row.id);
  const goingCountByEvent = new Map<string, number>();
  if (returnedIds.length > 0) {
    const rsvpCounts = await db
      .select({
        eventId: rsvps.eventId,
        plusOnes: rsvps.plusOnes,
      })
      .from(rsvps)
      .where(and(inArray(rsvps.eventId, returnedIds), eq(rsvps.status, "going")));
    for (const r of rsvpCounts) {
      goingCountByEvent.set(r.eventId, (goingCountByEvent.get(r.eventId) ?? 0) + 1 + r.plusOnes);
    }
  }

  const toDto = (c: ScoredCandidate): EventSuggestionDto => ({
    id: c.row.id,
    slug: c.row.slug,
    title: c.row.title,
    category: c.row.category as EventCategory,
    startsAt: c.row.startsAt.toISOString(),
    venueName: c.venueName,
    neighborhood: c.row.neighborhood,
    latitude: c.coords.latitude,
    longitude: c.coords.longitude,
    isApproximateLocation: !c.canSeeExact,
    coverUrl: c.row.coverUrl,
    coverPreset: c.row.coverPreset,
    goingCount: goingCountByEvent.get(c.row.id) ?? 0,
    inBounds: c.inBounds,
  });

  // Extract up to 3 matching public venues from matched events
  const venueMap = new Map<string, VenueSuggestionDto>();
  for (const c of scored) {
    if (!c.canSeeExact) continue;
    const key = `${c.venueName.toLowerCase()}|${c.row.neighborhood.toLowerCase()}`;
    const existing = venueMap.get(key);
    if (existing) {
      existing.eventCount += 1;
    } else if (venueMap.size < 3) {
      venueMap.set(key, {
        label: c.venueName,
        neighborhood: c.row.neighborhood,
        latitude: c.coords.latitude,
        longitude: c.coords.longitude,
        eventCount: 1,
      });
    }
  }

  return {
    inArea: inAreaRaw.map(toDto),
    otherPlaces: otherRaw.map(toDto),
    categories,
    venues: [...venueMap.values()],
  };
}

/** How many chat messages the event page previews; the full timeline needs an account. */
export const RECENT_CHAT_PREVIEW = 3;

export async function getEventDetailBySlug(
  db: AppDb,
  slug: string,
  viewerUserId: string | null,
  guestEmail?: string | null,
): Promise<EventDetailDto | null> {
  const [evt] = await db.select().from(events).where(eq(events.slug, slug)).limit(1);
  // Events taken down by a platform admin are gone for everyone.
  if (!evt || evt.removedAt) return null;

  const friendIds = await getAcceptedFriendIds(db, viewerUserId);
  const [cohostRows, rsvpRows, broadcastRows, pollRows, bringRows, chat, communityRow, viewerMembership] =
    await Promise.all([
      db.select().from(eventCohosts).where(eq(eventCohosts.eventId, evt.id)),
      db.select().from(rsvps).where(eq(rsvps.eventId, evt.id)).orderBy(asc(rsvps.createdAt)),
      db
        .select()
        .from(eventBroadcasts)
        .where(eq(eventBroadcasts.eventId, evt.id))
        .orderBy(desc(eventBroadcasts.pinned), desc(eventBroadcasts.createdAt)),
      db
        .select()
        .from(eventPolls)
        .where(eq(eventPolls.eventId, evt.id))
        .orderBy(desc(eventPolls.createdAt)),
      db
        .select()
        .from(eventBringItems)
        .where(eq(eventBringItems.eventId, evt.id))
        .orderBy(asc(eventBringItems.createdAt)),
      listChatMessages(db, evt, viewerUserId, RECENT_CHAT_PREVIEW),
      evt.communityId
        ? db
            .select()
            .from(communities)
            .where(eq(communities.id, evt.communityId))
            .limit(1)
            .then((rows) => rows[0] ?? null)
        : Promise.resolve(null),
      evt.communityId && viewerUserId
        ? db
            .select({ role: communityMembers.role })
            .from(communityMembers)
            .where(and(eq(communityMembers.communityId, evt.communityId), eq(communityMembers.userId, viewerUserId)))
            .limit(1)
            .then((rows) => rows[0] ?? null)
        : Promise.resolve(null),
    ]);

  const [cheapestTicket] =
    evt.ticketingMode === "paid"
      ? await db
          .select()
          .from(eventTicketTypes)
          .where(and(eq(eventTicketTypes.eventId, evt.id), eq(eventTicketTypes.isActive, true)))
          .orderBy(asc(eventTicketTypes.priceCents))
          .limit(1)
      : [];

  const pollIds = pollRows.map((p) => p.id);
  const [pollOptionRows, pollVoteRows] =
    pollIds.length > 0
      ? await Promise.all([
          db
            .select()
            .from(eventPollOptions)
            .where(inArray(eventPollOptions.pollId, pollIds))
            .orderBy(asc(eventPollOptions.sortOrder)),
          db.select().from(eventPollVotes).where(inArray(eventPollVotes.pollId, pollIds)),
        ])
      : [[], []];

  const userIds = new Set<string>([evt.hostId]);
  for (const c of cohostRows) userIds.add(c.userId);
  for (const r of rsvpRows) if (r.userId) userIds.add(r.userId);
  for (const b of broadcastRows) userIds.add(b.authorId);

  const userRows =
    userIds.size > 0 ? await db.select().from(users).where(inArray(users.id, [...userIds])) : [];
  const userMap = new Map(userRows.map((u) => [u.id, toUserSummary(u)]));

  const normalizedGuestEmail = guestEmail?.trim().toLowerCase() || null;
  const myRsvpRow =
    rsvpRows.find((r) => (viewerUserId && r.userId === viewerUserId)) ??
    (normalizedGuestEmail
      ? rsvpRows.find((r) => r.guestEmail?.toLowerCase() === normalizedGuestEmail)
      : undefined) ??
    null;

  const cohostIds = new Set(cohostRows.map((c) => c.userId));
  const communityRole = (viewerMembership?.role as CommunityRole | undefined) ?? null;
  const canManage = evt.communityId
    ? canManageCommunityEvents(communityRole)
    : viewerUserId !== null && (evt.hostId === viewerUserId || cohostIds.has(viewerUserId));
  const canManagePayouts = evt.communityId
    ? communityRole === "owner"
    : viewerUserId !== null && evt.hostId === viewerUserId;
  const communityBadge: CommunityBadgeDto | null = communityRow
    ? {
        id: communityRow.id,
        slug: communityRow.slug,
        name: communityRow.name,
        accent: communityRow.accent as CommunityAccentKey,
        avatarUrl: communityRow.avatarUrl,
        visibility: communityRow.visibility as CommunityVisibility,
      }
    : null;
  const canSeeExactAddress =
    !evt.revealAddressOnRsvp || canManage || myRsvpRow?.status === "going";

  const coords = canSeeExactAddress
    ? { latitude: evt.latitude, longitude: evt.longitude }
    : roundApproximateCoords(evt.latitude, evt.longitude);

  let goingCount = 0;
  let hostGoingCount = 0;
  let maybeCount = 0;
  let waitlistCount = 0;
  const friendsGoing: UserSummary[] = [];
  const otherGoing: UserSummary[] = [];
  const attendees: RsvpAttendeeDto[] = [];

  for (const r of rsvpRows) {
    const user = r.userId ? userMap.get(r.userId) : null;
    if (r.status === "going") {
      goingCount += 1 + r.plusOnes;
      if (r.userId === evt.hostId) hostGoingCount += 1 + r.plusOnes;
      if (user) {
        if (r.userId && friendIds.has(r.userId)) {
          friendsGoing.push(user);
        } else {
          otherGoing.push(user);
        }
      }
    } else if (r.status === "maybe") {
      maybeCount += 1;
    } else if (r.status === "waitlisted") {
      waitlistCount += 1;
    }

    attendees.push({
      id: r.id,
      userId: r.userId,
      displayName: user?.displayName ?? r.guestName ?? "Guest",
      handle: user?.handle ?? null,
      avatarUrl: user?.avatarUrl ?? null,
      status: r.status as RsvpStatus,
      plusOnes: r.plusOnes,
      note: r.note,
      waitlistPosition: r.waitlistPosition,
      isFriend: r.userId ? friendIds.has(r.userId) : false,
      updatedAt: r.updatedAt.toISOString(),
    });
  }

  const broadcasts: BroadcastDto[] = broadcastRows.map((b) => ({
    id: b.id,
    message: b.message,
    pinned: b.pinned,
    author: userMap.get(b.authorId) ?? {
      id: b.authorId,
      handle: "host",
      displayName: "Host",
      avatarUrl: null,
      bio: null,
      homeCity: null,
    },
    createdAt: b.createdAt.toISOString(),
  }));

  const polls: PollDto[] = pollRows.map((p) => {
    const opts = pollOptionRows.filter((o) => o.pollId === p.id);
    const votes = pollVoteRows.filter((v) => v.pollId === p.id);
    return {
      id: p.id,
      question: p.question,
      allowMultiple: p.allowMultiple,
      totalVotes: votes.length,
      options: opts.map((o) => {
        const optVotes = votes.filter((v) => v.optionId === o.id);
        return {
          id: o.id,
          label: o.label,
          voteCount: optVotes.length,
          votedByMe: viewerUserId ? optVotes.some((v) => v.userId === viewerUserId) : false,
        };
      }),
      createdAt: p.createdAt.toISOString(),
    };
  });

  const bringItems: BringItemDto[] = bringRows.map((b) => ({
    id: b.id,
    label: b.label,
    quantity: b.quantity,
    claimedByUserId: b.claimedByUserId,
    claimedByName: b.claimedByName,
  }));

  const cohosts = cohostRows
    .map((c) => userMap.get(c.userId))
    .filter((u): u is UserSummary => Boolean(u));

  const hostSummary = userMap.get(evt.hostId) ?? {
    id: evt.hostId,
    handle: "host",
    displayName: "Festita Host",
    avatarUrl: null,
    bio: null,
    homeCity: null,
  };

  const seenPreview = new Set<string>();
  const goingPreview: UserSummary[] = [];
  for (const candidate of [...friendsGoing, ...otherGoing]) {
    if (!seenPreview.has(candidate.id)) {
      seenPreview.add(candidate.id);
      goingPreview.push(candidate);
      if (goingPreview.length >= 4) break;
    }
  }
  if (goingPreview.length === 0) {
    goingPreview.push(hostSummary);
  }

  return {
    id: evt.id,
    slug: evt.slug,
    title: evt.title,
    description: evt.description,
    category: evt.category as EventCategory,
    coverUrl: evt.coverUrl,
    coverPreset: evt.coverPreset,
    startsAt: evt.startsAt.toISOString(),
    endsAt: evt.endsAt ? evt.endsAt.toISOString() : null,
    timezone: evt.timezone,
    updatedAt: evt.updatedAt.toISOString(),
    venueName: canSeeExactAddress ? evt.venueName : evt.neighborhood,
    neighborhood: evt.neighborhood,
    address: canSeeExactAddress ? evt.address : null,
    accessInstructions: canSeeExactAddress ? evt.accessInstructions : null,
    revealAddressOnRsvp: evt.revealAddressOnRsvp,
    addressHidden: !canSeeExactAddress,
    discussionEnabled: evt.discussionEnabled,
    commentCount: chat.count,
    latitude: coords.latitude,
    longitude: coords.longitude,
    isApproximateLocation: !canSeeExactAddress,
    visibility: evt.visibility as EventVisibility,
    status: evt.status as EventStatus,
    capacity: evt.capacity,
    goingCount,
    maybeCount,
    waitlistCount,
    host: hostSummary,
    community: communityBadge,
    cohosts,
    friendsGoing,
    goingPreview,
    canManage,
    communityRole,
    canManagePayouts,
    myRsvpStatus: myRsvpRow ? (myRsvpRow.status as RsvpStatus) : null,
    myRsvp: myRsvpRow
      ? {
          id: myRsvpRow.id,
          status: myRsvpRow.status as RsvpStatus,
          plusOnes: myRsvpRow.plusOnes,
          note: myRsvpRow.note,
          waitlistPosition: myRsvpRow.waitlistPosition,
          checkInToken: myRsvpRow.checkInToken,
        }
      : null,
    distanceKm: null,
    attendees,
    broadcasts,
    polls,
    bringItems,
    recentMessages: chat.messages,
    ticketing: toTicketingSummary(evt, cheapestTicket, goingCount - hostGoingCount),
    // Filled in by the ticketing service (needs the payment provider for checkout state).
    ticketingDetail: null,
  };
}

/**
 * Recalculates waitlist positions and automatically promotes waitlisted RSVPs
 * in FIFO order whenever seats open up under the event's capacity.
 */
export async function reconcileWaitlist(db: AppDb, eventId: string, capacity: number | null): Promise<boolean> {
  if (capacity === null) return false;

  const allRsvps = await db
    .select()
    .from(rsvps)
    .where(eq(rsvps.eventId, eventId))
    .orderBy(asc(rsvps.waitlistPosition), asc(rsvps.createdAt));

  let seatsUsed = allRsvps
    .filter((r) => r.status === "going")
    .reduce((sum, r) => sum + 1 + r.plusOnes, 0);

  const waitlisted = allRsvps.filter((r) => r.status === "waitlisted");
  let promotedAny = false;
  let nextPos = 1;

  for (const candidate of waitlisted) {
    const needed = 1 + candidate.plusOnes;
    if (seatsUsed + needed <= capacity) {
      await db
        .update(rsvps)
        .set({ status: "going", waitlistPosition: null, updatedAt: new Date() })
        .where(eq(rsvps.id, candidate.id));
      seatsUsed += needed;
      promotedAny = true;
    } else {
      if (candidate.waitlistPosition !== nextPos) {
        await db
          .update(rsvps)
          .set({ waitlistPosition: nextPos })
          .where(eq(rsvps.id, candidate.id));
      }
      nextPos += 1;
    }
  }

  return promotedAny;
}

/**
 * Claims any pre-existing guest RSVPs and email invites when a user registers
 * with the same email, avoiding duplicate rows per event.
 */
export async function claimGuestRecordsForUser(db: AppDb, userId: string, email: string): Promise<void> {
  const normalized = email.trim().toLowerCase();

  const guestRsvps = await db
    .select()
    .from(rsvps)
    .where(eq(rsvps.guestEmail, normalized));

  const existingUserRsvps = await db
    .select()
    .from(rsvps)
    .where(eq(rsvps.userId, userId));
  const userEventIds = new Set(existingUserRsvps.map((r) => r.eventId));

  for (const gr of guestRsvps) {
    if (gr.userId) continue;
    if (userEventIds.has(gr.eventId)) {
      await db.delete(rsvps).where(eq(rsvps.id, gr.id));
    } else {
      await db
        .update(rsvps)
        .set({ userId, updatedAt: new Date() })
        .where(eq(rsvps.id, gr.id));
      userEventIds.add(gr.eventId);
    }
  }

  await db
    .update(eventInvites)
    .set({ inviteeUserId: userId })
    .where(eq(eventInvites.inviteeEmail, normalized));
}
