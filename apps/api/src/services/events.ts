import { and, asc, desc, eq, inArray, or } from "drizzle-orm";
import {
  boundingBoxFromCenter,
  haversineKm,
  isPointInBounds,
  roundApproximateCoords,
  type BringItemDto,
  type BroadcastDto,
  type DiscoveryQuery,
  type EventCardDto,
  type EventCategory,
  type EventCommentDto,
  type EventDetailDto,
  type EventStatus,
  type EventVisibility,
  type PollDto,
  type RsvpAttendeeDto,
  type RsvpStatus,
  type UserSummary,
} from "@festita/shared";
import type { AppDb } from "../db/client.js";
import {
  eventBringItems,
  eventBroadcasts,
  eventCohosts,
  eventComments,
  eventInvites,
  eventPollOptions,
  eventPolls,
  eventPollVotes,
  events,
  friendships,
  rsvps,
  users,
} from "../db/schema.js";

export function toUserSummary(row: typeof users.$inferSelect): UserSummary {
  return {
    id: row.id,
    handle: row.handle,
    displayName: row.displayName,
    avatarUrl: row.avatarUrl,
    bio: row.bio,
    homeCity: row.homeCity,
  };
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

function matchesTimeFilter(startsAt: Date, filter: DiscoveryQuery["time"], now = new Date()): boolean {
  if (filter === "all") return true;
  const startMs = startsAt.getTime();
  const nowMs = now.getTime();
  // Keep events that started within the last 3 hours (currently live)
  if (startMs < nowMs - 3 * 60 * 60 * 1000) return false;

  if (filter === "tonight") {
    const endOfTonight = new Date(now);
    endOfTonight.setHours(23, 59, 59, 999);
    // Include up to 28h window if evening is near midnight
    const maxTonight = Math.max(endOfTonight.getTime(), nowMs + 14 * 60 * 60 * 1000);
    return startMs <= maxTonight;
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
    return startMs >= friday.getTime() && startMs <= sundayEnd.getTime();
  }

  if (filter === "week") {
    return startMs <= nowMs + 7 * 24 * 60 * 60 * 1000;
  }

  return true;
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

  const [rsvpRows, cohostRows] = await Promise.all([
    db.select().from(rsvps).where(inArray(rsvps.eventId, eventIds)),
    db.select().from(eventCohosts).where(inArray(eventCohosts.eventId, eventIds)),
  ]);

  const userIdsNeeded = new Set<string>(hostIds);
  for (const r of rsvpRows) {
    if (r.userId) userIdsNeeded.add(r.userId);
  }
  const userRows =
    userIdsNeeded.size > 0
      ? await db.select().from(users).where(inArray(users.id, [...userIdsNeeded]))
      : [];
  const userMap = new Map(userRows.map((u) => [u.id, toUserSummary(u)]));

  const rsvpsByEvent = new Map<string, (typeof rsvps.$inferSelect)[]>();
  for (const r of rsvpRows) {
    const list = rsvpsByEvent.get(r.eventId) ?? [];
    list.push(r);
    rsvpsByEvent.set(r.eventId, list);
  }

  const cohostsByEvent = new Map<string, Set<string>>();
  for (const c of cohostRows) {
    const set = cohostsByEvent.get(c.eventId) ?? new Set<string>();
    set.add(c.userId);
    cohostsByEvent.set(c.eventId, set);
  }

  return eventRows.map((evt) => {
    const evtRsvps = rsvpsByEvent.get(evt.id) ?? [];
    let goingCount = 0;
    let maybeCount = 0;
    let waitlistCount = 0;
    let myRsvpStatus: RsvpStatus | null = null;
    const friendsGoing: UserSummary[] = [];
    const otherGoing: UserSummary[] = [];

    for (const r of evtRsvps) {
      if (r.status === "going") {
        goingCount += 1 + r.plusOnes;
        if (r.userId) {
          const u = userMap.get(r.userId);
          if (u) {
            if (friendIds.has(r.userId)) {
              friendsGoing.push(u);
            } else {
              otherGoing.push(u);
            }
          }
        }
      } else if (r.status === "maybe") {
        maybeCount += 1;
      } else if (r.status === "waitlisted") {
        waitlistCount += 1;
      }
      if (viewerUserId && r.userId === viewerUserId) {
        myRsvpStatus = r.status as RsvpStatus;
      }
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
      (evt.hostId === viewerUserId || (cohostsByEvent.get(evt.id)?.has(viewerUserId) ?? false));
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
      friendsGoing,
      goingPreview,
      myRsvpStatus,
      distanceKm,
    };
  });
}

export async function discoverEventsList(
  db: AppDb,
  query: DiscoveryQuery,
  viewerUserId: string | null,
): Promise<EventCardDto[]> {
  const friendIds = await getAcceptedFriendIds(db, viewerUserId);

  const allPublished = await db
    .select()
    .from(events)
    .where(eq(events.status, "published"))
    .orderBy(asc(events.startsAt));

  // Filter visibility: NEVER leak invite_only onto public discovery unless viewer is host/cohost/invited/rsvped
  let viewerInvitedEventIds = new Set<string>();
  let viewerCohostEventIds = new Set<string>();
  if (viewerUserId) {
    const [invRows, coRows] = await Promise.all([
      db.select().from(eventInvites).where(eq(eventInvites.inviteeUserId, viewerUserId)),
      db.select().from(eventCohosts).where(eq(eventCohosts.userId, viewerUserId)),
    ]);
    viewerInvitedEventIds = new Set(invRows.map((i) => i.eventId));
    viewerCohostEventIds = new Set(coRows.map((c) => c.eventId));
  }

  const bounds =
    query.north !== undefined &&
    query.south !== undefined &&
    query.east !== undefined &&
    query.west !== undefined
      ? { north: query.north, south: query.south, east: query.east, west: query.west }
      : query.lat !== undefined && query.lng !== undefined && query.radiusKm !== undefined
        ? boundingBoxFromCenter(query.lat, query.lng, query.radiusKm)
        : null;

  const qLower = query.q?.toLowerCase();
  const now = new Date();

  const filtered = allPublished.filter((evt) => {
    if (evt.visibility === "invite_only") {
      if (!viewerUserId) return false;
      const allowed =
        evt.hostId === viewerUserId ||
        viewerCohostEventIds.has(evt.id) ||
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

    if (query.category && evt.category !== query.category) return false;
    if (!matchesTimeFilter(evt.startsAt, query.time, now)) return false;

    if (qLower) {
      const hay = `${evt.title} ${evt.description} ${evt.neighborhood} ${evt.venueName}`.toLowerCase();
      if (!hay.includes(qLower)) return false;
    }

    if (bounds) {
      if (!isPointInBounds(evt.latitude, evt.longitude, bounds)) return false;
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

  const cards = await buildEventCards(db, filtered, viewerUserId, friendIds, center);

  if (center) {
    cards.sort((a, b) => (a.distanceKm ?? 99999) - (b.distanceKm ?? 99999));
  }

  return cards.slice(0, query.limit);
}

export async function getEventDetailBySlug(
  db: AppDb,
  slug: string,
  viewerUserId: string | null,
  guestEmail?: string | null,
): Promise<EventDetailDto | null> {
  const [evt] = await db.select().from(events).where(eq(events.slug, slug)).limit(1);
  if (!evt) return null;

  const friendIds = await getAcceptedFriendIds(db, viewerUserId);
  const [cohostRows, rsvpRows, broadcastRows, pollRows, bringRows, commentRows] = await Promise.all([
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
    db
      .select()
      .from(eventComments)
      .where(eq(eventComments.eventId, evt.id))
      .orderBy(desc(eventComments.createdAt)),
  ]);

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
  for (const cm of commentRows) if (cm.authorId) userIds.add(cm.authorId);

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
  const canManage = viewerUserId !== null && (evt.hostId === viewerUserId || cohostIds.has(viewerUserId));
  const canSeeExactAddress =
    !evt.revealAddressOnRsvp || canManage || myRsvpRow?.status === "going";

  const coords = canSeeExactAddress
    ? { latitude: evt.latitude, longitude: evt.longitude }
    : roundApproximateCoords(evt.latitude, evt.longitude);

  let goingCount = 0;
  let maybeCount = 0;
  let waitlistCount = 0;
  const friendsGoing: UserSummary[] = [];
  const otherGoing: UserSummary[] = [];
  const attendees: RsvpAttendeeDto[] = [];

  for (const r of rsvpRows) {
    const user = r.userId ? userMap.get(r.userId) : null;
    if (r.status === "going") {
      goingCount += 1 + r.plusOnes;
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

  const comments: EventCommentDto[] = commentRows.map((cm) => ({
    id: cm.id,
    author: cm.authorId ? (userMap.get(cm.authorId) ?? null) : null,
    guestName: cm.guestName,
    body: cm.body,
    createdAt: cm.createdAt.toISOString(),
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
    venueName: canSeeExactAddress ? evt.venueName : evt.neighborhood,
    neighborhood: evt.neighborhood,
    address: canSeeExactAddress ? evt.address : null,
    accessInstructions: canSeeExactAddress ? evt.accessInstructions : null,
    revealAddressOnRsvp: evt.revealAddressOnRsvp,
    addressHidden: !canSeeExactAddress,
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
    cohosts,
    friendsGoing,
    goingPreview,
    canManage,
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
    comments,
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
