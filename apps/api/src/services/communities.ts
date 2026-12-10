import { and, asc, desc, eq, gt, gte, inArray, isNull, like, lte, ne, or, sql, type SQL } from "drizzle-orm";
import {
  CHAT_REACTIONS,
  COMMUNITY_MAX_OWNED,
  buildCommunitySearchText,
  buildPostgresPrefixTsQuery,
  canAdminCommunity,
  canManageCommunityEvents,
  canModerateCommunity,
  canPostInCommunity,
  extractMentions,
  normalizeSearchText,
  scoreCommunitySearchMatch,
  tokenizeSearchQuery,
  type ChatReaction,
  type ChatReactionDto,
  type CommunityAccentKey,
  type CommunityBadgeDto,
  type CommunityBanDto,
  type CommunityCardDto,
  type CommunityDetailDto,
  type CommunityDirectInviteDto,
  type CommunityDirectoryQuery,
  type CommunityInviteLinkDto,
  type CommunityJoinRequestDto,
  type CommunityLinkDto,
  type CommunityMemberDto,
  type CommunityNextEventDto,
  type CommunityPollDto,
  type CommunityPostDto,
  type CommunityPostType,
  type CommunityPostingMode,
  type CommunityReplyDto,
  type CommunityReportDto,
  type CommunityRole,
  type CommunityStaffDto,
  type CommunityVisibility,
  type CreateCommunityInput,
  type CreateCommunityInviteLinkInput,
  type CreateCommunityPostInput,
  type CreateCommunityReplyInput,
  type EventCategory,
  type ReportCommunityPostInput,
  type SendCommunityDirectInviteInput,
  type UpdateCommunityInput,
  type UpdateCommunityPostModerationInput,
  type UserSummary,
} from "@festita/shared";
import type { AppDb } from "../db/client.js";
import {
  communities,
  communityBans,
  communityInviteLinks,
  communityInvites,
  communityJoinRequests,
  communityMembers,
  communityPollOptions,
  communityPollVotes,
  communityPostReactions,
  communityPostReplies,
  communityPosts,
  communityReports,
  communitySlugRedirects,
  events,
  rsvps,
  ticketOrders,
  users,
} from "../db/schema.js";
import { generateOpaqueToken, newId } from "../lib/auth.js";
import type { EventRealtimeHub } from "../lib/sse.js";
import type { TicketingService } from "./ticketing.js";
import { buildEventCards, getAcceptedFriendIds, toUserSummary } from "./events.js";
import { getBlockedPeerIds, notBlockedByViewer } from "./safety.js";
import { createNotification, createNotificationsForUsers } from "./notifications.js";

export type CommunityRow = typeof communities.$inferSelect;
export type CommunityMemberRow = typeof communityMembers.$inferSelect;

export class CommunityError extends Error {
  constructor(
    message: string,
    public readonly code: string,
    public readonly status: 400 | 401 | 403 | 404 | 409 = 400,
  ) {
    super(message);
    this.name = "CommunityError";
  }
}

const ROLE_ORDER: Record<CommunityRole, number> = {
  owner: 0,
  admin: 1,
  moderator: 2,
  member: 3,
};

function parseLinksJson(raw: string): CommunityLinkDto[] {
  try {
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (item): item is CommunityLinkDto =>
        Boolean(item && typeof item === "object" && typeof item.label === "string" && typeof item.url === "string"),
    );
  } catch {
    return [];
  }
}

function parseImagesJson(raw: string): string[] {
  try {
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    return parsed.filter((x): x is string => typeof x === "string" && x.length > 0);
  } catch {
    return [];
  }
}

export function toCommunityBadge(row: CommunityRow): CommunityBadgeDto {
  return {
    id: row.id,
    slug: row.slug,
    name: row.name,
    accent: row.accent as CommunityAccentKey,
    avatarUrl: row.avatarUrl,
    visibility: row.visibility as CommunityVisibility,
  };
}

export async function resolveCommunityBySlug(
  db: AppDb,
  rawSlug: string,
): Promise<{ community: CommunityRow; redirectedFromSlug: string | null } | null> {
  const slug = rawSlug.trim().toLowerCase();
  if (!slug) return null;

  // Communities taken down by a platform admin resolve nowhere.
  const [direct] = await db
    .select()
    .from(communities)
    .where(and(eq(communities.slug, slug), isNull(communities.removedAt)))
    .limit(1);
  if (direct) return { community: direct, redirectedFromSlug: null };

  const [redir] = await db
    .select()
    .from(communitySlugRedirects)
    .where(eq(communitySlugRedirects.oldSlug, slug))
    .limit(1);
  if (!redir) return null;

  const [target] = await db
    .select()
    .from(communities)
    .where(and(eq(communities.id, redir.communityId), isNull(communities.removedAt)))
    .limit(1);
  if (!target) return null;
  return { community: target, redirectedFromSlug: slug };
}

export async function getCommunityMembership(
  db: AppDb,
  communityId: string,
  userId: string | null,
): Promise<CommunityMemberRow | null> {
  if (!userId) return null;
  const [row] = await db
    .select()
    .from(communityMembers)
    .where(and(eq(communityMembers.communityId, communityId), eq(communityMembers.userId, userId)))
    .limit(1);
  return row ?? null;
}

export async function isUserBannedFromCommunity(
  db: AppDb,
  communityId: string,
  userId: string | null,
): Promise<boolean> {
  if (!userId) return false;
  const [row] = await db
    .select({ userId: communityBans.userId })
    .from(communityBans)
    .where(and(eq(communityBans.communityId, communityId), eq(communityBans.userId, userId)))
    .limit(1);
  return Boolean(row);
}

async function getCommunityStaffUserIds(db: AppDb, communityId: string): Promise<string[]> {
  const rows = await db
    .select({ userId: communityMembers.userId })
    .from(communityMembers)
    .where(
      and(
        eq(communityMembers.communityId, communityId),
        inArray(communityMembers.role, ["owner", "admin", "moderator"]),
      ),
    );
  return rows.map((r) => r.userId);
}

async function getCommunityMemberUserIds(db: AppDb, communityId: string): Promise<string[]> {
  const rows = await db
    .select({ userId: communityMembers.userId })
    .from(communityMembers)
    .where(eq(communityMembers.communityId, communityId));
  return rows.map((r) => r.userId);
}

async function hydrateCommunityCards(
  db: AppDb,
  rows: CommunityRow[],
  viewerUserId: string | null,
): Promise<CommunityCardDto[]> {
  if (rows.length === 0) return [];
  const ids = rows.map((r) => r.id);
  const now = new Date();
  const liveFloor = new Date(now.getTime() - 3 * 60 * 60 * 1000);

  const [memberCounts, upcomingEventRows, viewerMemberships, latestPostRows] = await Promise.all([
    db
      .select({
        communityId: communityMembers.communityId,
        count: sql<number>`count(*)::int`,
      })
      .from(communityMembers)
      .where(inArray(communityMembers.communityId, ids))
      .groupBy(communityMembers.communityId),
    db
      .select({
        id: events.id,
        slug: events.slug,
        communityId: events.communityId,
        title: events.title,
        startsAt: events.startsAt,
        venueName: events.venueName,
        neighborhood: events.neighborhood,
        visibility: events.visibility,
        revealAddressOnRsvp: events.revealAddressOnRsvp,
      })
      .from(events)
      .where(
        and(
          inArray(events.communityId, ids),
          eq(events.status, "published"),
          isNull(events.removedAt),
          gte(events.startsAt, liveFloor),
        ),
      )
      .orderBy(asc(events.startsAt)),
    viewerUserId
      ? db
          .select()
          .from(communityMembers)
          .where(and(eq(communityMembers.userId, viewerUserId), inArray(communityMembers.communityId, ids)))
      : Promise.resolve([]),
    db
      .select({
        communityId: communityPosts.communityId,
        latestAt: sql<string>`max(${communityPosts.lastActivityAt})`,
      })
      .from(communityPosts)
      .where(and(inArray(communityPosts.communityId, ids), isNull(communityPosts.deletedAt)))
      .groupBy(communityPosts.communityId),
  ]);

  const memberCountMap = new Map(memberCounts.map((r) => [r.communityId, Number(r.count)]));
  const viewerMembershipMap = new Map(viewerMemberships.map((m) => [m.communityId, m]));
  const latestPostAtMap = new Map<string, number>();
  for (const r of latestPostRows) {
    if (r.latestAt) {
      const ts = new Date(r.latestAt).getTime();
      if (Number.isFinite(ts)) latestPostAtMap.set(r.communityId, ts);
    }
  }

  const upcomingCountMap = new Map<string, number>();
  const nextEventMap = new Map<string, CommunityNextEventDto>();
  for (const evt of upcomingEventRows) {
    if (!evt.communityId) continue;
    const isMember = viewerMembershipMap.has(evt.communityId);
    if (evt.visibility !== "public" && !isMember) continue;
    upcomingCountMap.set(evt.communityId, (upcomingCountMap.get(evt.communityId) ?? 0) + 1);
    if (!nextEventMap.has(evt.communityId)) {
      nextEventMap.set(evt.communityId, {
        id: evt.id,
        slug: evt.slug,
        title: evt.title,
        startsAt: evt.startsAt.toISOString(),
        venueName: evt.revealAddressOnRsvp ? evt.neighborhood : evt.venueName,
        neighborhood: evt.neighborhood,
      });
    }
  }

  return rows.map((c) => {
    const membership = viewerMembershipMap.get(c.id) ?? null;
    const latestTs = latestPostAtMap.get(c.id) ?? 0;
    const hasUnread =
      membership !== null && !membership.muted && latestTs > membership.lastSeenAt.getTime();
    return {
      id: c.id,
      slug: c.slug,
      name: c.name,
      tagline: c.tagline,
      category: c.category as EventCategory,
      homeCity: c.homeCity,
      visibility: c.visibility as CommunityVisibility,
      accent: c.accent as CommunityAccentKey,
      coverUrl: c.coverUrl,
      coverPreset: c.coverPreset,
      avatarUrl: c.avatarUrl,
      memberCount: memberCountMap.get(c.id) ?? 0,
      upcomingEventCount: upcomingCountMap.get(c.id) ?? 0,
      nextEvent: nextEventMap.get(c.id) ?? null,
      myRole: membership ? (membership.role as CommunityRole) : null,
      hasUnread,
      muted: membership?.muted ?? false,
      archivedAt: c.archivedAt ? c.archivedAt.toISOString() : null,
    };
  });
}

// --- Directory & My Communities ----------------------------------------------

export async function listCommunitiesDirectory(
  db: AppDb,
  query: CommunityDirectoryQuery,
  viewerUserId: string | null,
): Promise<{ communities: CommunityCardDto[]; cities: string[] }> {
  const baseWhere: SQL[] = [
    isNull(communities.archivedAt),
    inArray(communities.visibility, ["public", "approval"]),
  ];

  // Collect available cities for filter pills before city/query narrowing.
  const allCitiesRows = await db
    .select({ homeCity: communities.homeCity })
    .from(communities)
    .where(and(...baseWhere));
  const citySet = new Set<string>();
  for (const row of allCitiesRows) {
    const trimmed = row.homeCity.trim();
    if (trimmed) citySet.add(trimmed);
  }
  const cities = [...citySet].sort((a, b) => a.localeCompare(b));

  const filterWhere = [...baseWhere];
  if (query.category) {
    filterWhere.push(eq(communities.category, query.category));
  }

  const qTrimmed = query.q?.trim() ?? "";
  const searchTokens = qTrimmed ? tokenizeSearchQuery(qTrimmed) : [];
  const tsQuery = qTrimmed ? buildPostgresPrefixTsQuery(qTrimmed) : null;

  const primaryWhere = [...filterWhere];
  if (tsQuery) {
    primaryWhere.push(
      sql`to_tsvector('simple', ${communities.searchText}) @@ to_tsquery('simple', ${tsQuery})`,
    );
  }

  let rows = await db
    .select()
    .from(communities)
    .where(and(...primaryWhere))
    .orderBy(desc(communities.updatedAt))
    .limit(200);

  if (searchTokens.length > 0 && rows.length < query.limit) {
    const likeConditions = searchTokens.map((tok) => like(communities.searchText, `%${tok}%`));
    const fallbackRows = await db
      .select()
      .from(communities)
      .where(and(...filterWhere, ...likeConditions))
      .limit(120);
    if (fallbackRows.length > 0) {
      const seen = new Set(rows.map((r) => r.id));
      rows = [...rows, ...fallbackRows.filter((r) => !seen.has(r.id))];
    }
  }

  if (query.city && query.city.trim().length > 0) {
    const cityNorm = normalizeSearchText(query.city);
    rows = rows.filter((r) => normalizeSearchText(r.homeCity).includes(cityNorm));
  }

  if (qTrimmed) {
    const scored = rows
      .map((r) => ({
        row: r,
        score: scoreCommunitySearchMatch(qTrimmed, {
          name: r.name,
          slug: r.slug,
          tagline: r.tagline,
          description: r.description,
          category: r.category as EventCategory,
          homeCity: r.homeCity,
        }),
      }))
      .filter((x) => x.score > 0)
      .sort((a, b) => b.score - a.score);
    rows = scored.map((x) => x.row);
  }

  const cards = await hydrateCommunityCards(db, rows, viewerUserId);

  if (!qTrimmed) {
    cards.sort((a, b) => {
      // Communities with upcoming events and more members float to the top
      if (Boolean(a.nextEvent) !== Boolean(b.nextEvent)) return a.nextEvent ? -1 : 1;
      if (b.memberCount !== a.memberCount) return b.memberCount - a.memberCount;
      return a.name.localeCompare(b.name);
    });
  }

  return { communities: cards.slice(0, query.limit), cities };
}

export async function listMyCommunities(
  db: AppDb,
  userId: string,
): Promise<{ communities: CommunityCardDto[]; pendingInvites: CommunityDirectInviteDto[] }> {
  const [membershipRows, inviteRows] = await Promise.all([
    db
      .select({ communityId: communityMembers.communityId, joinedAt: communityMembers.joinedAt })
      .from(communityMembers)
      .where(eq(communityMembers.userId, userId))
      .orderBy(desc(communityMembers.joinedAt)),
    db
      .select()
      .from(communityInvites)
      .where(and(eq(communityInvites.inviteeUserId, userId), eq(communityInvites.status, "pending")))
      .orderBy(desc(communityInvites.createdAt)),
  ]);

  const commIds = membershipRows.map((m) => m.communityId);
  const commRows =
    commIds.length > 0
      ? await db
          .select()
          .from(communities)
          .where(and(inArray(communities.id, commIds), isNull(communities.archivedAt)))
      : [];
  const cards = await hydrateCommunityCards(db, commRows, userId);
  cards.sort((a, b) => {
    if (a.hasUnread !== b.hasUnread) return a.hasUnread ? -1 : 1;
    const aRole = a.myRole ? ROLE_ORDER[a.myRole] : 9;
    const bRole = b.myRole ? ROLE_ORDER[b.myRole] : 9;
    if (aRole !== bRole) return aRole - bRole;
    return a.name.localeCompare(b.name);
  });

  // Hydrate pending direct invites
  const pendingInvites: CommunityDirectInviteDto[] = [];
  if (inviteRows.length > 0) {
    const inviteCommIds = [...new Set(inviteRows.map((i) => i.communityId))];
    const inviterIds = [...new Set(inviteRows.map((i) => i.inviterId))];
    const [invComms, invUsers] = await Promise.all([
      db
        .select()
        .from(communities)
        .where(and(inArray(communities.id, inviteCommIds), isNull(communities.archivedAt))),
      db.select().from(users).where(inArray(users.id, [...inviterIds, userId])),
    ]);
    const commMap = new Map(invComms.map((c) => [c.id, toCommunityBadge(c)]));
    const userMap = new Map(invUsers.map((u) => [u.id, toUserSummary(u)]));
    const meSummary = userMap.get(userId);
    for (const inv of inviteRows) {
      const comm = commMap.get(inv.communityId);
      const inviter = userMap.get(inv.inviterId);
      if (!comm || !inviter || !meSummary) continue;
      pendingInvites.push({
        id: inv.id,
        community: comm,
        inviter,
        invitee: meSummary,
        status: inv.status as CommunityDirectInviteDto["status"],
        createdAt: inv.createdAt.toISOString(),
      });
    }
  }

  return { communities: cards, pendingInvites };
}

// --- Community Detail --------------------------------------------------------

export async function getCommunityDetailBySlug(
  db: AppDb,
  rawSlug: string,
  viewerUserId: string | null,
): Promise<CommunityDetailDto | null> {
  const resolved = await resolveCommunityBySlug(db, rawSlug);
  if (!resolved) return null;
  const { community, redirectedFromSlug } = resolved;

  const [membership, banned, friendIds] = await Promise.all([
    getCommunityMembership(db, community.id, viewerUserId),
    isUserBannedFromCommunity(db, community.id, viewerUserId),
    getAcceptedFriendIds(db, viewerUserId),
  ]);

  // Archived communities are hidden from non-members (only past members can view read-only)
  if (community.archivedAt && !membership) {
    return null;
  }

  const [pendingInviteRow, joinReqRow] = viewerUserId
    ? await Promise.all([
        db
          .select()
          .from(communityInvites)
          .where(
            and(
              eq(communityInvites.communityId, community.id),
              eq(communityInvites.inviteeUserId, viewerUserId),
              eq(communityInvites.status, "pending"),
            ),
          )
          .limit(1)
          .then((r) => r[0] ?? null),
        db
          .select()
          .from(communityJoinRequests)
          .where(
            and(
              eq(communityJoinRequests.communityId, community.id),
              eq(communityJoinRequests.userId, viewerUserId),
            ),
          )
          .limit(1)
          .then((r) => r[0] ?? null),
      ])
    : [null, null];

  // Friends of the viewer who are members (useful for both invite-only gate and normal view)
  let friendsInCommunity: UserSummary[] = [];
  if (friendIds.size > 0) {
    const friendMembers = await db
      .select({ userId: communityMembers.userId })
      .from(communityMembers)
      .where(
        and(
          eq(communityMembers.communityId, community.id),
          inArray(communityMembers.userId, [...friendIds]),
        ),
      )
      .limit(6);
    if (friendMembers.length > 0) {
      const friendUsers = await db
        .select()
        .from(users)
        .where(inArray(users.id, friendMembers.map((f) => f.userId)));
      friendsInCommunity = friendUsers.map(toUserSummary);
    }
  }

  // Invite-only gate: withhold profile details, events, member counts, staff, and feed for non-members
  if (community.visibility === "invite_only" && !membership) {
    return {
      id: community.id,
      slug: community.slug,
      name: community.name,
      tagline: "",
      description: "",
      rules: "",
      links: [],
      category: community.category as EventCategory,
      homeCity: "",
      homeLatitude: null,
      homeLongitude: null,
      visibility: "invite_only",
      postingMode: community.postingMode as CommunityPostingMode,
      accent: community.accent as CommunityAccentKey,
      coverUrl: null,
      coverPreset: community.coverPreset,
      avatarUrl: community.avatarUrl,
      ownerId: community.ownerId,
      memberCount: 0,
      upcomingEventCount: 0,
      nextEvent: null,
      myRole: null,
      hasUnread: false,
      muted: false,
      archivedAt: community.archivedAt ? community.archivedAt.toISOString() : null,
      createdAt: community.createdAt.toISOString(),
      updatedAt: community.updatedAt.toISOString(),
      canReadFeed: false,
      canCreatePost: false,
      canManageEvents: false,
      canModerate: false,
      canAdmin: false,
      myJoinRequestStatus: null,
      isBanned: banned,
      hasPendingInvite: Boolean(pendingInviteRow) && !banned,
      pendingInviteId: !banned ? (pendingInviteRow?.id ?? null) : null,
      pendingRequestCount: 0,
      openReportCount: 0,
      friendsInCommunity,
      staff: [],
      upcomingEvents: [],
      pastEvents: [],
      inviteOnlyGate: true,
      redirectedFromSlug,
    };
  }

  const [card] = await hydrateCommunityCards(db, [community], viewerUserId);
  const role = membership ? (membership.role as CommunityRole) : null;
  const isStaff = canModerateCommunity(role);
  const now = new Date();
  const liveFloor = new Date(now.getTime() - 3 * 60 * 60 * 1000);

  const [staffRows, allCommunityEvents, pendingCountRows, openReportRows] = await Promise.all([
    db
      .select()
      .from(communityMembers)
      .where(
        and(
          eq(communityMembers.communityId, community.id),
          inArray(communityMembers.role, ["owner", "admin", "moderator"]),
        ),
      ),
    db
      .select()
      .from(events)
      .where(and(eq(events.communityId, community.id), eq(events.status, "published"), isNull(events.removedAt)))
      .orderBy(asc(events.startsAt)),
    isStaff
      ? db
          .select({ n: sql<number>`count(*)::int` })
          .from(communityJoinRequests)
          .where(
            and(
              eq(communityJoinRequests.communityId, community.id),
              eq(communityJoinRequests.status, "pending"),
            ),
          )
      : Promise.resolve([{ n: 0 }]),
    isStaff
      ? db
          .select({ n: sql<number>`count(*)::int` })
          .from(communityReports)
          .where(and(eq(communityReports.communityId, community.id), eq(communityReports.status, "open")))
      : Promise.resolve([{ n: 0 }]),
  ]);

  const staffUserIds = staffRows.map((s) => s.userId);
  const staffUsers =
    staffUserIds.length > 0 ? await db.select().from(users).where(inArray(users.id, staffUserIds)) : [];
  const staffUserMap = new Map(staffUsers.map((u) => [u.id, toUserSummary(u)]));
  const staff: CommunityStaffDto[] = staffRows
    .map((s) => {
      const user = staffUserMap.get(s.userId);
      if (!user) return null;
      return { user, role: s.role as CommunityRole };
    })
    .filter((x): x is CommunityStaffDto => x !== null)
    .sort((a, b) => ROLE_ORDER[a.role] - ROLE_ORDER[b.role]);

  // Filter events by visibility for non-members (public events only for visitors on approval/public communities)
  const visibleEventRows = allCommunityEvents.filter((evt) => {
    if (evt.visibility === "public") return true;
    if (evt.visibility === "members_only") return Boolean(membership);
    // invite_only events visible to community admins/owners or attendees/invitees
    if (canManageCommunityEvents(role)) return true;
    return false;
  });

  const upcomingRows = visibleEventRows.filter((e) => e.startsAt >= liveFloor);
  const pastRows = visibleEventRows.filter((e) => e.startsAt < liveFloor).reverse().slice(0, 20);
  const hydratedAll = await buildEventCards(
    db,
    [...upcomingRows, ...pastRows],
    viewerUserId,
    friendIds,
  );
  const upcomingIds = new Set(upcomingRows.map((e) => e.id));
  const upcomingEvents = hydratedAll.filter((e) => upcomingIds.has(e.id));
  const pastEvents = hydratedAll.filter((e) => !upcomingIds.has(e.id));

  const archived = Boolean(community.archivedAt);
  const canReadFeed = community.visibility === "public" || Boolean(membership);

  return {
    ...card!,
    description: community.description,
    rules: community.rules,
    links: parseLinksJson(community.linksJson),
    homeLatitude: community.homeLatitude ?? null,
    homeLongitude: community.homeLongitude ?? null,
    postingMode: community.postingMode as CommunityPostingMode,
    ownerId: community.ownerId,
    createdAt: community.createdAt.toISOString(),
    updatedAt: community.updatedAt.toISOString(),
    canReadFeed,
    canCreatePost:
      !archived &&
      canPostInCommunity(role, community.postingMode as CommunityPostingMode),
    canManageEvents: !archived && canManageCommunityEvents(role),
    canModerate: !archived && canModerateCommunity(role),
    canAdmin: !archived && canAdminCommunity(role),
    myJoinRequestStatus:
      !membership && joinReqRow && (joinReqRow.status === "pending" || joinReqRow.status === "declined")
        ? (joinReqRow.status as "pending" | "declined")
        : null,
    isBanned: banned,
    hasPendingInvite: Boolean(pendingInviteRow) && !membership && !banned,
    pendingInviteId: !membership && !banned ? (pendingInviteRow?.id ?? null) : null,
    pendingRequestCount: Number(pendingCountRows[0]?.n ?? 0),
    openReportCount: Number(openReportRows[0]?.n ?? 0),
    friendsInCommunity,
    staff,
    upcomingEvents,
    pastEvents,
    inviteOnlyGate: false,
    redirectedFromSlug,
  };
}

// --- Create, Update, Slug Rename, Archive ------------------------------------

async function assertSlugAvailable(db: AppDb, slug: string, ownCommunityId?: string): Promise<void> {
  const [existing] = await db
    .select({ id: communities.id })
    .from(communities)
    .where(eq(communities.slug, slug))
    .limit(1);
  if (existing && existing.id !== ownCommunityId) {
    throw new CommunityError("That community address is already taken.", "slug_taken", 409);
  }
  const [redir] = await db
    .select({ communityId: communitySlugRedirects.communityId })
    .from(communitySlugRedirects)
    .where(eq(communitySlugRedirects.oldSlug, slug))
    .limit(1);
  if (redir && redir.communityId !== ownCommunityId) {
    throw new CommunityError("That community address is already reserved.", "slug_taken", 409);
  }
}

export async function createCommunity(
  db: AppDb,
  ownerUserId: string,
  input: CreateCommunityInput,
): Promise<CommunityDetailDto> {
  const [ownedRow] = await db
    .select({ n: sql<number>`count(*)::int` })
    .from(communities)
    .where(and(eq(communities.ownerId, ownerUserId), isNull(communities.archivedAt)));
  if (Number(ownedRow?.n ?? 0) >= COMMUNITY_MAX_OWNED) {
    throw new CommunityError(
      `You can own up to ${COMMUNITY_MAX_OWNED} active communities.`,
      "community_limit_reached",
      409,
    );
  }

  await assertSlugAvailable(db, input.slug);

  const communityId = newId("com");
  const searchText = buildCommunitySearchText({
    name: input.name,
    slug: input.slug,
    tagline: input.tagline,
    description: input.description,
    category: input.category,
    homeCity: input.homeCity,
  });

  await db.insert(communities).values({
    id: communityId,
    slug: input.slug,
    name: input.name,
    tagline: input.tagline,
    description: input.description,
    rules: input.rules,
    linksJson: JSON.stringify(input.links),
    category: input.category,
    homeCity: input.homeCity,
    homeLatitude: input.homeLatitude ?? null,
    homeLongitude: input.homeLongitude ?? null,
    visibility: input.visibility,
    postingMode: input.postingMode,
    accent: input.accent,
    coverUrl: input.coverUrl ?? null,
    coverPreset: input.coverPreset,
    avatarUrl: input.avatarUrl ?? null,
    ownerId: ownerUserId,
    searchText,
  });

  await db.insert(communityMembers).values({
    communityId,
    userId: ownerUserId,
    role: "owner",
  });

  const detail = await getCommunityDetailBySlug(db, input.slug, ownerUserId);
  return detail!;
}

export async function updateCommunity(
  db: AppDb,
  rawSlug: string,
  actorUserId: string,
  input: UpdateCommunityInput,
  sseHub: EventRealtimeHub,
): Promise<CommunityDetailDto> {
  const resolved = await resolveCommunityBySlug(db, rawSlug);
  if (!resolved) throw new CommunityError("Community not found.", "not_found", 404);
  const { community } = resolved;
  if (community.archivedAt) {
    throw new CommunityError("Archived communities are read-only.", "archived", 409);
  }

  const membership = await getCommunityMembership(db, community.id, actorUserId);
  if (!canAdminCommunity(membership?.role as CommunityRole | undefined)) {
    throw new CommunityError("Only owners and admins can edit community settings.", "forbidden", 403);
  }

  let nextSlug = community.slug;
  if (input.slug && input.slug !== community.slug) {
    await assertSlugAvailable(db, input.slug, community.id);
    // Remove redirect if reclaiming a previous slug of the same community
    await db
      .delete(communitySlugRedirects)
      .where(
        and(
          eq(communitySlugRedirects.oldSlug, input.slug),
          eq(communitySlugRedirects.communityId, community.id),
        ),
      );
    // Save old slug as a redirect to this community
    await db
      .insert(communitySlugRedirects)
      .values({ oldSlug: community.slug, communityId: community.id })
      .onConflictDoNothing();
    nextSlug = input.slug;
  }

  const nextName = input.name ?? community.name;
  const nextTagline = input.tagline ?? community.tagline;
  const nextDescription = input.description ?? community.description;
  const nextCategory = (input.category ?? community.category) as EventCategory;
  const nextHomeCity = input.homeCity ?? community.homeCity;

  const updates: Partial<typeof communities.$inferInsert> = {
    slug: nextSlug,
    name: nextName,
    tagline: nextTagline,
    description: nextDescription,
    rules: input.rules ?? community.rules,
    linksJson: input.links !== undefined ? JSON.stringify(input.links) : community.linksJson,
    category: nextCategory,
    homeCity: nextHomeCity,
    homeLatitude: input.homeLatitude !== undefined ? input.homeLatitude : community.homeLatitude,
    homeLongitude: input.homeLongitude !== undefined ? input.homeLongitude : community.homeLongitude,
    visibility: input.visibility ?? community.visibility,
    postingMode: input.postingMode ?? community.postingMode,
    accent: input.accent ?? community.accent,
    coverUrl: input.coverUrl !== undefined ? input.coverUrl : community.coverUrl,
    coverPreset: input.coverPreset ?? community.coverPreset,
    avatarUrl: input.avatarUrl !== undefined ? input.avatarUrl : community.avatarUrl,
    searchText: buildCommunitySearchText({
      name: nextName,
      slug: nextSlug,
      tagline: nextTagline,
      description: nextDescription,
      category: nextCategory,
      homeCity: nextHomeCity,
    }),
    updatedAt: new Date(),
  };

  await db.update(communities).set(updates).where(eq(communities.id, community.id));
  sseHub.publishCommunity(nextSlug, "community_updated");
  if (nextSlug !== community.slug) {
    sseHub.publishCommunity(community.slug, "community_updated");
  }

  const detail = await getCommunityDetailBySlug(db, nextSlug, actorUserId);
  return detail!;
}

export async function archiveCommunity(
  db: AppDb,
  rawSlug: string,
  actorUserId: string,
  ticketing: TicketingService,
  sseHub: EventRealtimeHub,
): Promise<{ archived: boolean; cancelledEvents: number }> {
  const resolved = await resolveCommunityBySlug(db, rawSlug);
  if (!resolved) throw new CommunityError("Community not found.", "not_found", 404);
  const { community } = resolved;
  if (community.archivedAt) {
    return { archived: true, cancelledEvents: 0 };
  }

  const membership = await getCommunityMembership(db, community.id, actorUserId);
  if (membership?.role !== "owner") {
    throw new CommunityError("Only the community owner can archive this community.", "forbidden", 403);
  }

  const now = new Date();
  const upcomingEvents = await db
    .select()
    .from(events)
    .where(
      and(
        eq(events.communityId, community.id),
        eq(events.status, "published"),
        gt(events.startsAt, now),
      ),
    );

  // Rule: Deletion is blocked while upcoming events have paid tickets sold.
  if (upcomingEvents.length > 0) {
    const upcomingIds = upcomingEvents.map((e) => e.id);
    const paidOrders = await db
      .select({ id: ticketOrders.id })
      .from(ticketOrders)
      .where(
        and(
          inArray(ticketOrders.eventId, upcomingIds),
          inArray(ticketOrders.status, ["paid", "refund_pending"]),
        ),
      )
      .limit(1);
    if (paidOrders.length > 0) {
      throw new CommunityError(
        "Cannot archive while upcoming events have paid tickets sold. Cancel or refund those events first.",
        "active_paid_events",
        409,
      );
    }
  }

  await db
    .update(communities)
    .set({ archivedAt: now, updatedAt: now })
    .where(eq(communities.id, community.id));

  let cancelledEvents = 0;
  for (const evt of upcomingEvents) {
    await ticketing.refundAllForEvent(evt, "event_cancelled", actorUserId);
    await db
      .update(events)
      .set({ status: "cancelled", updatedAt: now })
      .where(eq(events.id, evt.id));
    cancelledEvents += 1;
    sseHub.publish(evt.slug, "event_updated");

    // Notify attendees of the cancelled event
    const attendeeRows = await db
      .select({ userId: rsvps.userId })
      .from(rsvps)
      .where(
        and(
          eq(rsvps.eventId, evt.id),
          inArray(rsvps.status, ["going", "maybe", "waitlisted"]),
        ),
      );
    const attendeeIds = attendeeRows
      .map((r) => r.userId)
      .filter((id): id is string => Boolean(id));
    if (attendeeIds.length > 0) {
      await createNotificationsForUsers(db, attendeeIds, {
        type: "community_event_cancelled",
        title: `${evt.title} foi cancelado`,
        body: `A comunidade ${community.name} foi arquivada e este evento foi cancelado.`,
        actorId: actorUserId,
        communityId: community.id,
        eventId: evt.id,
        linkPath: `/e/${evt.slug}`,
        excludeUserId: actorUserId,
      });
    }
  }

  sseHub.publishCommunity(community.slug, "community_updated");
  return { archived: true, cancelledEvents };
}

// --- Membership, Join Requests, Roles, Bans, Ownership Transfer --------------

export async function joinCommunity(
  db: AppDb,
  rawSlug: string,
  userId: string,
  sseHub: EventRealtimeHub,
  /** Called once when this call made the user a member. */
  onJoined?: () => Promise<void>,
): Promise<{ status: "joined" | "requested"; community: CommunityDetailDto }> {
  const resolved = await resolveCommunityBySlug(db, rawSlug);
  if (!resolved) throw new CommunityError("Community not found.", "not_found", 404);
  const { community } = resolved;
  if (community.archivedAt) {
    throw new CommunityError("This community has been archived.", "archived", 409);
  }
  if (await isUserBannedFromCommunity(db, community.id, userId)) {
    throw new CommunityError("You cannot join or request to join this community.", "banned", 403);
  }

  const existing = await getCommunityMembership(db, community.id, userId);
  if (existing) {
    const detail = await getCommunityDetailBySlug(db, community.slug, userId);
    return { status: "joined", community: detail! };
  }

  if (community.visibility === "invite_only") {
    throw new CommunityError("This community is invite-only.", "invite_required", 403);
  }

  if (community.visibility === "public") {
    const inserted = await db
      .insert(communityMembers)
      .values({ communityId: community.id, userId, role: "member" })
      .onConflictDoNothing()
      .returning();
    if (inserted.length > 0) await onJoined?.();
    await db
      .delete(communityJoinRequests)
      .where(and(eq(communityJoinRequests.communityId, community.id), eq(communityJoinRequests.userId, userId)));
    sseHub.publishCommunity(community.slug, "member_updated");
    const detail = await getCommunityDetailBySlug(db, community.slug, userId);
    return { status: "joined", community: detail! };
  }

  // visibility === "approval"
  const [existingReq] = await db
    .select()
    .from(communityJoinRequests)
    .where(and(eq(communityJoinRequests.communityId, community.id), eq(communityJoinRequests.userId, userId)))
    .limit(1);

  if (!existingReq) {
    await db.insert(communityJoinRequests).values({
      id: newId("cjr"),
      communityId: community.id,
      userId,
      status: "pending",
    });
  } else if (existingReq.status !== "pending") {
    await db
      .update(communityJoinRequests)
      .set({ status: "pending", reviewedBy: null, reviewedAt: null, createdAt: new Date() })
      .where(eq(communityJoinRequests.id, existingReq.id));
  }

  const [requester] = await db.select().from(users).where(eq(users.id, userId)).limit(1);
  const staffIds = await getCommunityStaffUserIds(db, community.id);
  await createNotificationsForUsers(db, staffIds, {
    type: "community_join_request",
    title: `Novo pedido em ${community.name}`,
    body: `${requester?.displayName ?? "Alguém"} pediu para participar da comunidade.`,
    actorId: userId,
    communityId: community.id,
    linkPath: `/c/${community.slug}?tab=members`,
    excludeUserId: userId,
    respectCommunityMute: true,
  });

  sseHub.publishCommunity(community.slug, "member_updated");
  const detail = await getCommunityDetailBySlug(db, community.slug, userId);
  return { status: "requested", community: detail! };
}

export async function leaveCommunity(
  db: AppDb,
  rawSlug: string,
  userId: string,
  sseHub: EventRealtimeHub,
): Promise<void> {
  const resolved = await resolveCommunityBySlug(db, rawSlug);
  if (!resolved) throw new CommunityError("Community not found.", "not_found", 404);
  const { community } = resolved;

  const membership = await getCommunityMembership(db, community.id, userId);
  if (!membership) return;

  if (membership.role === "owner") {
    throw new CommunityError(
      "Transfer ownership to another member before leaving the community.",
      "transfer_ownership_required",
      409,
    );
  }

  await db
    .delete(communityMembers)
    .where(and(eq(communityMembers.communityId, community.id), eq(communityMembers.userId, userId)));
  sseHub.publishCommunity(community.slug, "member_updated");
}

export async function markCommunitySeen(db: AppDb, rawSlug: string, userId: string): Promise<void> {
  const resolved = await resolveCommunityBySlug(db, rawSlug);
  if (!resolved) return;
  await db
    .update(communityMembers)
    .set({ lastSeenAt: new Date() })
    .where(
      and(eq(communityMembers.communityId, resolved.community.id), eq(communityMembers.userId, userId)),
    );
}

export async function updateMembershipPreferences(
  db: AppDb,
  rawSlug: string,
  userId: string,
  muted: boolean,
): Promise<{ muted: boolean }> {
  const resolved = await resolveCommunityBySlug(db, rawSlug);
  if (!resolved) throw new CommunityError("Community not found.", "not_found", 404);
  const membership = await getCommunityMembership(db, resolved.community.id, userId);
  if (!membership) throw new CommunityError("You are not a member of this community.", "forbidden", 403);

  await db
    .update(communityMembers)
    .set({ muted })
    .where(
      and(eq(communityMembers.communityId, resolved.community.id), eq(communityMembers.userId, userId)),
    );
  return { muted };
}

export async function listCommunityMembersData(
  db: AppDb,
  rawSlug: string,
  viewerUserId: string | null,
): Promise<{
  members: CommunityMemberDto[];
  pendingRequests: CommunityJoinRequestDto[];
  bans: CommunityBanDto[];
}> {
  const resolved = await resolveCommunityBySlug(db, rawSlug);
  if (!resolved) throw new CommunityError("Community not found.", "not_found", 404);
  const { community } = resolved;

  const viewerMembership = await getCommunityMembership(db, community.id, viewerUserId);
  if (community.visibility === "invite_only" && !viewerMembership) {
    throw new CommunityError("Join this community to see members.", "forbidden", 403);
  }
  if (community.visibility === "approval" && !viewerMembership) {
    throw new CommunityError("Members list is visible to members only.", "forbidden", 403);
  }

  const isStaff = canModerateCommunity(viewerMembership?.role as CommunityRole | undefined);

  const [memberRows, requestRows, banRows] = await Promise.all([
    db
      .select()
      .from(communityMembers)
      .where(eq(communityMembers.communityId, community.id))
      .orderBy(asc(communityMembers.joinedAt)),
    isStaff
      ? db
          .select()
          .from(communityJoinRequests)
          .where(
            and(
              eq(communityJoinRequests.communityId, community.id),
              eq(communityJoinRequests.status, "pending"),
            ),
          )
          .orderBy(asc(communityJoinRequests.createdAt))
      : Promise.resolve([]),
    isStaff
      ? db
          .select()
          .from(communityBans)
          .where(eq(communityBans.communityId, community.id))
          .orderBy(desc(communityBans.createdAt))
      : Promise.resolve([]),
  ]);

  const userIds = new Set<string>();
  for (const m of memberRows) userIds.add(m.userId);
  for (const r of requestRows) userIds.add(r.userId);
  for (const b of banRows) {
    userIds.add(b.userId);
    if (b.bannedBy) userIds.add(b.bannedBy);
  }

  const userRows =
    userIds.size > 0 ? await db.select().from(users).where(inArray(users.id, [...userIds])) : [];
  const userMap = new Map(userRows.map((u) => [u.id, toUserSummary(u)]));

  const members: CommunityMemberDto[] = memberRows
    .map((m) => {
      const user = userMap.get(m.userId);
      if (!user) return null;
      return { user, role: m.role as CommunityRole, joinedAt: m.joinedAt.toISOString() };
    })
    .filter((x): x is CommunityMemberDto => x !== null)
    .sort((a, b) => ROLE_ORDER[a.role] - ROLE_ORDER[b.role]);

  const pendingRequests: CommunityJoinRequestDto[] = requestRows
    .map((r) => {
      const user = userMap.get(r.userId);
      if (!user) return null;
      return {
        id: r.id,
        user,
        status: r.status as CommunityJoinRequestDto["status"],
        createdAt: r.createdAt.toISOString(),
      };
    })
    .filter((x): x is CommunityJoinRequestDto => x !== null);

  const bans: CommunityBanDto[] = banRows
    .map((b) => {
      const user = userMap.get(b.userId);
      if (!user) return null;
      return {
        user,
        reason: b.reason,
        bannedBy: b.bannedBy ? (userMap.get(b.bannedBy) ?? null) : null,
        createdAt: b.createdAt.toISOString(),
      };
    })
    .filter((x): x is CommunityBanDto => x !== null);

  return { members, pendingRequests, bans };
}

export async function respondToJoinRequest(
  db: AppDb,
  rawSlug: string,
  requestId: string,
  actorUserId: string,
  action: "approve" | "decline",
  sseHub: EventRealtimeHub,
  /** Called once when an approval made the requester a member. */
  onJoined?: () => Promise<void>,
): Promise<void> {
  const resolved = await resolveCommunityBySlug(db, rawSlug);
  if (!resolved) throw new CommunityError("Community not found.", "not_found", 404);
  const { community } = resolved;
  if (community.archivedAt) throw new CommunityError("Archived communities are read-only.", "archived", 409);

  const actor = await getCommunityMembership(db, community.id, actorUserId);
  if (!canModerateCommunity(actor?.role as CommunityRole | undefined)) {
    throw new CommunityError("Only moderators and admins can review join requests.", "forbidden", 403);
  }

  const [reqRow] = await db
    .select()
    .from(communityJoinRequests)
    .where(and(eq(communityJoinRequests.id, requestId), eq(communityJoinRequests.communityId, community.id)))
    .limit(1);
  if (!reqRow || reqRow.status !== "pending") {
    throw new CommunityError("Join request not found.", "not_found", 404);
  }

  if (action === "approve") {
    if (await isUserBannedFromCommunity(db, community.id, reqRow.userId)) {
      throw new CommunityError("User is banned from this community.", "banned", 409);
    }
    await db
      .update(communityJoinRequests)
      .set({ status: "approved", reviewedBy: actorUserId, reviewedAt: new Date() })
      .where(eq(communityJoinRequests.id, reqRow.id));
    const inserted = await db
      .insert(communityMembers)
      .values({ communityId: community.id, userId: reqRow.userId, role: "member" })
      .onConflictDoNothing()
      .returning();
    if (inserted.length > 0) await onJoined?.();
    await createNotification(db, {
      userId: reqRow.userId,
      type: "community_join_approved",
      title: `Pedido aprovado em ${community.name}`,
      body: `Você agora faz parte de ${community.name}.`,
      actorId: actorUserId,
      communityId: community.id,
      linkPath: `/c/${community.slug}`,
    });
  } else {
    await db
      .update(communityJoinRequests)
      .set({ status: "declined", reviewedBy: actorUserId, reviewedAt: new Date() })
      .where(eq(communityJoinRequests.id, reqRow.id));
    await createNotification(db, {
      userId: reqRow.userId,
      type: "community_join_declined",
      title: `Pedido recusado em ${community.name}`,
      body: `Seu pedido para participar de ${community.name} não foi aprovado.`,
      actorId: actorUserId,
      communityId: community.id,
      linkPath: `/c/${community.slug}`,
    });
  }

  sseHub.publishCommunity(community.slug, "member_updated");
}

export async function updateMemberRole(
  db: AppDb,
  rawSlug: string,
  targetUserId: string,
  newRole: Exclude<CommunityRole, "owner">,
  actorUserId: string,
  sseHub: EventRealtimeHub,
): Promise<void> {
  const resolved = await resolveCommunityBySlug(db, rawSlug);
  if (!resolved) throw new CommunityError("Community not found.", "not_found", 404);
  const { community } = resolved;
  if (community.archivedAt) throw new CommunityError("Archived communities are read-only.", "archived", 409);

  const actor = await getCommunityMembership(db, community.id, actorUserId);
  if (!canAdminCommunity(actor?.role as CommunityRole | undefined)) {
    throw new CommunityError("Only owners and admins can change member roles.", "forbidden", 403);
  }

  const target = await getCommunityMembership(db, community.id, targetUserId);
  if (!target) throw new CommunityError("Member not found.", "not_found", 404);
  if (target.role === "owner") {
    throw new CommunityError("Use ownership transfer to change the owner.", "forbidden", 403);
  }
  if (actor!.role === "admin" && (target.role === "admin" || newRole === "admin")) {
    throw new CommunityError("Only the owner can promote or demote admins.", "forbidden", 403);
  }

  await db
    .update(communityMembers)
    .set({ role: newRole })
    .where(and(eq(communityMembers.communityId, community.id), eq(communityMembers.userId, targetUserId)));

  sseHub.publishCommunity(community.slug, "member_updated");
}

export async function removeCommunityMember(
  db: AppDb,
  rawSlug: string,
  targetUserId: string,
  actorUserId: string,
  sseHub: EventRealtimeHub,
): Promise<void> {
  const resolved = await resolveCommunityBySlug(db, rawSlug);
  if (!resolved) throw new CommunityError("Community not found.", "not_found", 404);
  const { community } = resolved;
  if (community.archivedAt) throw new CommunityError("Archived communities are read-only.", "archived", 409);

  const actor = await getCommunityMembership(db, community.id, actorUserId);
  if (!canModerateCommunity(actor?.role as CommunityRole | undefined)) {
    throw new CommunityError("Only moderators and admins can remove members.", "forbidden", 403);
  }

  const target = await getCommunityMembership(db, community.id, targetUserId);
  if (!target) throw new CommunityError("Member not found.", "not_found", 404);

  if (ROLE_ORDER[target.role as CommunityRole] <= ROLE_ORDER[actor!.role as CommunityRole]) {
    throw new CommunityError("You cannot remove a member with an equal or higher role.", "forbidden", 403);
  }

  await db
    .delete(communityMembers)
    .where(and(eq(communityMembers.communityId, community.id), eq(communityMembers.userId, targetUserId)));
  sseHub.publishCommunity(community.slug, "member_updated");
}

export async function banCommunityMember(
  db: AppDb,
  rawSlug: string,
  targetUserId: string,
  reason: string | null | undefined,
  actorUserId: string,
  sseHub: EventRealtimeHub,
): Promise<void> {
  const resolved = await resolveCommunityBySlug(db, rawSlug);
  if (!resolved) throw new CommunityError("Community not found.", "not_found", 404);
  const { community } = resolved;
  if (community.archivedAt) throw new CommunityError("Archived communities are read-only.", "archived", 409);

  const actor = await getCommunityMembership(db, community.id, actorUserId);
  if (!canModerateCommunity(actor?.role as CommunityRole | undefined)) {
    throw new CommunityError("Only moderators and admins can ban members.", "forbidden", 403);
  }
  if (targetUserId === actorUserId) {
    throw new CommunityError("You cannot ban yourself.", "invalid_target", 400);
  }

  const target = await getCommunityMembership(db, community.id, targetUserId);
  if (target && ROLE_ORDER[target.role as CommunityRole] <= ROLE_ORDER[actor!.role as CommunityRole]) {
    throw new CommunityError("You cannot ban a member with an equal or higher role.", "forbidden", 403);
  }

  await db
    .insert(communityBans)
    .values({
      communityId: community.id,
      userId: targetUserId,
      bannedBy: actorUserId,
      reason: reason ?? null,
    })
    .onConflictDoNothing();

  await Promise.all([
    db
      .delete(communityMembers)
      .where(and(eq(communityMembers.communityId, community.id), eq(communityMembers.userId, targetUserId))),
    db
      .delete(communityJoinRequests)
      .where(
        and(eq(communityJoinRequests.communityId, community.id), eq(communityJoinRequests.userId, targetUserId)),
      ),
    db
      .update(communityInvites)
      .set({ status: "revoked", respondedAt: new Date() })
      .where(
        and(
          eq(communityInvites.communityId, community.id),
          eq(communityInvites.inviteeUserId, targetUserId),
          eq(communityInvites.status, "pending"),
        ),
      ),
  ]);

  sseHub.publishCommunity(community.slug, "member_updated");
}

export async function unbanCommunityMember(
  db: AppDb,
  rawSlug: string,
  targetUserId: string,
  actorUserId: string,
  sseHub: EventRealtimeHub,
): Promise<void> {
  const resolved = await resolveCommunityBySlug(db, rawSlug);
  if (!resolved) throw new CommunityError("Community not found.", "not_found", 404);
  const { community } = resolved;

  const actor = await getCommunityMembership(db, community.id, actorUserId);
  if (!canModerateCommunity(actor?.role as CommunityRole | undefined)) {
    throw new CommunityError("Only moderators and admins can unban users.", "forbidden", 403);
  }

  await db
    .delete(communityBans)
    .where(and(eq(communityBans.communityId, community.id), eq(communityBans.userId, targetUserId)));
  sseHub.publishCommunity(community.slug, "member_updated");
}

export async function transferCommunityOwnership(
  db: AppDb,
  rawSlug: string,
  targetUserId: string,
  actorUserId: string,
  sseHub: EventRealtimeHub,
): Promise<CommunityDetailDto> {
  const resolved = await resolveCommunityBySlug(db, rawSlug);
  if (!resolved) throw new CommunityError("Community not found.", "not_found", 404);
  const { community } = resolved;
  if (community.archivedAt) throw new CommunityError("Archived communities are read-only.", "archived", 409);

  const actor = await getCommunityMembership(db, community.id, actorUserId);
  if (actor?.role !== "owner") {
    throw new CommunityError("Only the owner can transfer ownership.", "forbidden", 403);
  }
  if (targetUserId === actorUserId) {
    throw new CommunityError("You are already the owner.", "invalid_target", 400);
  }

  const target = await getCommunityMembership(db, community.id, targetUserId);
  if (!target) {
    throw new CommunityError("Target user must be a member of the community.", "not_found", 404);
  }

  const [ownedRow] = await db
    .select({ n: sql<number>`count(*)::int` })
    .from(communities)
    .where(and(eq(communities.ownerId, targetUserId), isNull(communities.archivedAt)));
  if (Number(ownedRow?.n ?? 0) >= COMMUNITY_MAX_OWNED) {
    throw new CommunityError(
      `That member already owns the maximum of ${COMMUNITY_MAX_OWNED} communities.`,
      "community_limit_reached",
      409,
    );
  }

  await db
    .update(communities)
    .set({ ownerId: targetUserId, updatedAt: new Date() })
    .where(eq(communities.id, community.id));
  await db
    .update(communityMembers)
    .set({ role: "admin" })
    .where(and(eq(communityMembers.communityId, community.id), eq(communityMembers.userId, actorUserId)));
  await db
    .update(communityMembers)
    .set({ role: "owner" })
    .where(and(eq(communityMembers.communityId, community.id), eq(communityMembers.userId, targetUserId)));

  sseHub.publishCommunity(community.slug, "member_updated");
  const detail = await getCommunityDetailBySlug(db, community.slug, actorUserId);
  return detail!;
}

// --- Invite Links & Direct Invites -------------------------------------------

export async function listCommunityInviteLinks(
  db: AppDb,
  rawSlug: string,
  actorUserId: string,
): Promise<CommunityInviteLinkDto[]> {
  const resolved = await resolveCommunityBySlug(db, rawSlug);
  if (!resolved) throw new CommunityError("Community not found.", "not_found", 404);
  const { community } = resolved;

  const actor = await getCommunityMembership(db, community.id, actorUserId);
  if (!canModerateCommunity(actor?.role as CommunityRole | undefined)) {
    throw new CommunityError("Only moderators and admins can manage invite links.", "forbidden", 403);
  }

  const rows = await db
    .select()
    .from(communityInviteLinks)
    .where(eq(communityInviteLinks.communityId, community.id))
    .orderBy(desc(communityInviteLinks.createdAt));

  const creatorIds = [...new Set(rows.map((r) => r.createdBy))];
  const creatorUsers =
    creatorIds.length > 0 ? await db.select().from(users).where(inArray(users.id, creatorIds)) : [];
  const creatorMap = new Map(creatorUsers.map((u) => [u.id, toUserSummary(u)]));

  return rows.map((r) => ({
    id: r.id,
    token: r.token,
    expiresAt: r.expiresAt ? r.expiresAt.toISOString() : null,
    maxUses: r.maxUses,
    useCount: r.useCount,
    revokedAt: r.revokedAt ? r.revokedAt.toISOString() : null,
    createdBy: creatorMap.get(r.createdBy) ?? null,
    createdAt: r.createdAt.toISOString(),
  }));
}

export async function createCommunityInviteLink(
  db: AppDb,
  rawSlug: string,
  actorUserId: string,
  input: CreateCommunityInviteLinkInput,
): Promise<CommunityInviteLinkDto> {
  const resolved = await resolveCommunityBySlug(db, rawSlug);
  if (!resolved) throw new CommunityError("Community not found.", "not_found", 404);
  const { community } = resolved;
  if (community.archivedAt) throw new CommunityError("Archived communities are read-only.", "archived", 409);

  const actor = await getCommunityMembership(db, community.id, actorUserId);
  if (!canModerateCommunity(actor?.role as CommunityRole | undefined)) {
    throw new CommunityError("Only moderators and admins can create invite links.", "forbidden", 403);
  }

  const [created] = await db
    .insert(communityInviteLinks)
    .values({
      id: newId("cil"),
      communityId: community.id,
      token: generateOpaqueToken(16),
      createdBy: actorUserId,
      expiresAt: input.expiresAt ? new Date(input.expiresAt) : null,
      maxUses: input.maxUses ?? null,
    })
    .returning();

  const [creator] = await db.select().from(users).where(eq(users.id, actorUserId)).limit(1);
  return {
    id: created!.id,
    token: created!.token,
    expiresAt: created!.expiresAt ? created!.expiresAt.toISOString() : null,
    maxUses: created!.maxUses,
    useCount: created!.useCount,
    revokedAt: null,
    createdBy: creator ? toUserSummary(creator) : null,
    createdAt: created!.createdAt.toISOString(),
  };
}

export async function revokeCommunityInviteLink(
  db: AppDb,
  rawSlug: string,
  linkId: string,
  actorUserId: string,
): Promise<void> {
  const resolved = await resolveCommunityBySlug(db, rawSlug);
  if (!resolved) throw new CommunityError("Community not found.", "not_found", 404);
  const { community } = resolved;

  const actor = await getCommunityMembership(db, community.id, actorUserId);
  if (!canModerateCommunity(actor?.role as CommunityRole | undefined)) {
    throw new CommunityError("Only moderators and admins can revoke invite links.", "forbidden", 403);
  }

  const updated = await db
    .update(communityInviteLinks)
    .set({ revokedAt: new Date() })
    .where(and(eq(communityInviteLinks.id, linkId), eq(communityInviteLinks.communityId, community.id)))
    .returning();
  if (updated.length === 0) {
    throw new CommunityError("Invite link not found.", "not_found", 404);
  }
}

export async function previewCommunityInviteLink(db: AppDb, token: string) {
  const [link] = await db
    .select()
    .from(communityInviteLinks)
    .where(eq(communityInviteLinks.token, token.trim()))
    .limit(1);
  if (!link) return { valid: false, community: null, reason: "not_found" };
  if (link.revokedAt) return { valid: false, community: null, reason: "revoked" };
  if (link.expiresAt && link.expiresAt.getTime() <= Date.now()) {
    return { valid: false, community: null, reason: "expired" };
  }
  if (link.maxUses !== null && link.useCount >= link.maxUses) {
    return { valid: false, community: null, reason: "max_uses_reached" };
  }

  const [comm] = await db
    .select()
    .from(communities)
    .where(and(eq(communities.id, link.communityId), isNull(communities.archivedAt)))
    .limit(1);
  if (!comm) return { valid: false, community: null, reason: "archived" };

  const [countRow] = await db
    .select({ n: sql<number>`count(*)::int` })
    .from(communityMembers)
    .where(eq(communityMembers.communityId, comm.id));

  return {
    valid: true,
    community: {
      id: comm.id,
      slug: comm.slug,
      name: comm.name,
      accent: comm.accent,
      avatarUrl: comm.avatarUrl,
      memberCount: Number(countRow?.n ?? 0),
    },
  };
}

export async function redeemCommunityInviteLink(
  db: AppDb,
  token: string,
  userId: string,
  sseHub: EventRealtimeHub,
  /** Called once when this call made the user a member. */
  onJoined?: () => Promise<void>,
): Promise<CommunityDetailDto> {
  const [link] = await db
    .select()
    .from(communityInviteLinks)
    .where(eq(communityInviteLinks.token, token.trim()))
    .limit(1);
  if (!link) throw new CommunityError("Invite link is invalid.", "invalid_invite", 404);
  if (link.revokedAt) throw new CommunityError("This invite link has been revoked.", "invite_revoked", 409);
  if (link.expiresAt && link.expiresAt.getTime() <= Date.now()) {
    throw new CommunityError("This invite link has expired.", "invite_expired", 409);
  }
  if (link.maxUses !== null && link.useCount >= link.maxUses) {
    throw new CommunityError("This invite link has reached its maximum uses.", "invite_exhausted", 409);
  }

  const [community] = await db
    .select()
    .from(communities)
    .where(eq(communities.id, link.communityId))
    .limit(1);
  if (!community || community.archivedAt) {
    throw new CommunityError("This community is no longer active.", "archived", 404);
  }
  if (await isUserBannedFromCommunity(db, community.id, userId)) {
    throw new CommunityError("You cannot join this community.", "banned", 403);
  }

  const existing = await getCommunityMembership(db, community.id, userId);
  if (!existing) {
    await db.insert(communityMembers).values({
      communityId: community.id,
      userId,
      role: "member",
    });
    await db
      .update(communityInviteLinks)
      .set({ useCount: sql`${communityInviteLinks.useCount} + 1` })
      .where(eq(communityInviteLinks.id, link.id));
    await db
      .delete(communityJoinRequests)
      .where(and(eq(communityJoinRequests.communityId, community.id), eq(communityJoinRequests.userId, userId)));
    await db
      .update(communityInvites)
      .set({ status: "accepted", respondedAt: new Date() })
      .where(
        and(
          eq(communityInvites.communityId, community.id),
          eq(communityInvites.inviteeUserId, userId),
          eq(communityInvites.status, "pending"),
        ),
      );
    sseHub.publishCommunity(community.slug, "member_updated");
    await onJoined?.();
  }

  const detail = await getCommunityDetailBySlug(db, community.slug, userId);
  return detail!;
}

export async function sendCommunityDirectInvites(
  db: AppDb,
  rawSlug: string,
  actorUserId: string,
  input: SendCommunityDirectInviteInput,
): Promise<{ sentCount: number }> {
  const resolved = await resolveCommunityBySlug(db, rawSlug);
  if (!resolved) throw new CommunityError("Community not found.", "not_found", 404);
  const { community } = resolved;
  if (community.archivedAt) throw new CommunityError("Archived communities are read-only.", "archived", 409);

  const actor = await getCommunityMembership(db, community.id, actorUserId);
  if (!canModerateCommunity(actor?.role as CommunityRole | undefined)) {
    throw new CommunityError("Only moderators and admins can send direct invites.", "forbidden", 403);
  }

  const targetIds = new Set<string>(input.userIds);
  const cleanHandles = input.handles.map((h) => h.replace(/^@+/, "").toLowerCase()).filter(Boolean);
  if (cleanHandles.length > 0) {
    const matched = await db
      .select({ id: users.id })
      .from(users)
      .where(inArray(users.handle, cleanHandles));
    for (const u of matched) targetIds.add(u.id);
  }
  targetIds.delete(actorUserId);
  // No direct invites to or from people with a block between them.
  for (const id of await getBlockedPeerIds(db, actorUserId)) targetIds.delete(id);
  if (targetIds.size === 0) return { sentCount: 0 };

  const targetList = [...targetIds];
  const [existingMembers, existingBans, existingPending] = await Promise.all([
    db
      .select({ userId: communityMembers.userId })
      .from(communityMembers)
      .where(and(eq(communityMembers.communityId, community.id), inArray(communityMembers.userId, targetList))),
    db
      .select({ userId: communityBans.userId })
      .from(communityBans)
      .where(and(eq(communityBans.communityId, community.id), inArray(communityBans.userId, targetList))),
    db
      .select({ userId: communityInvites.inviteeUserId })
      .from(communityInvites)
      .where(
        and(
          eq(communityInvites.communityId, community.id),
          eq(communityInvites.status, "pending"),
          inArray(communityInvites.inviteeUserId, targetList),
        ),
      ),
  ]);

  const skip = new Set<string>([
    ...existingMembers.map((r) => r.userId),
    ...existingBans.map((r) => r.userId),
    ...existingPending.map((r) => r.userId),
  ]);
  const toInvite = targetList.filter((id) => !skip.has(id));
  if (toInvite.length === 0) return { sentCount: 0 };

  const [inviter] = await db.select().from(users).where(eq(users.id, actorUserId)).limit(1);
  for (const inviteeUserId of toInvite) {
    const inviteId = newId("cinv");
    await db.insert(communityInvites).values({
      id: inviteId,
      communityId: community.id,
      inviterId: actorUserId,
      inviteeUserId,
      status: "pending",
    });
    await createNotification(db, {
      userId: inviteeUserId,
      type: "community_invite",
      title: `Convite para ${community.name}`,
      body: `${inviter?.displayName ?? "Alguém"} convidou você para participar de ${community.name}.`,
      actorId: actorUserId,
      communityId: community.id,
      linkPath: `/c/${community.slug}`,
      metadata: { inviteId },
    });
  }

  return { sentCount: toInvite.length };
}

export async function respondToCommunityDirectInvite(
  db: AppDb,
  inviteId: string,
  userId: string,
  action: "accept" | "decline",
  sseHub: EventRealtimeHub,
  /** Called once when accepting made the user a member. */
  onJoined?: () => Promise<void>,
): Promise<{ ok: boolean; communitySlug: string }> {
  const [invite] = await db
    .select()
    .from(communityInvites)
    .where(and(eq(communityInvites.id, inviteId), eq(communityInvites.inviteeUserId, userId)))
    .limit(1);
  if (!invite || invite.status !== "pending") {
    throw new CommunityError("Invite not found.", "not_found", 404);
  }

  const [community] = await db
    .select()
    .from(communities)
    .where(eq(communities.id, invite.communityId))
    .limit(1);
  if (!community || community.archivedAt) {
    throw new CommunityError("Community is no longer active.", "archived", 404);
  }

  if (action === "decline") {
    await db
      .update(communityInvites)
      .set({ status: "declined", respondedAt: new Date() })
      .where(eq(communityInvites.id, invite.id));
    return { ok: true, communitySlug: community.slug };
  }

  if (await isUserBannedFromCommunity(db, community.id, userId)) {
    throw new CommunityError("You cannot join this community.", "banned", 403);
  }

  await db
    .update(communityInvites)
    .set({ status: "accepted", respondedAt: new Date() })
    .where(eq(communityInvites.id, invite.id));
  const inserted = await db
    .insert(communityMembers)
    .values({ communityId: community.id, userId, role: "member" })
    .onConflictDoNothing()
    .returning();
  await db
    .delete(communityJoinRequests)
    .where(and(eq(communityJoinRequests.communityId, community.id), eq(communityJoinRequests.userId, userId)));

  sseHub.publishCommunity(community.slug, "member_updated");
  if (inserted.length > 0) await onJoined?.();
  return { ok: true, communitySlug: community.slug };
}

// --- Feed: Posts, Polls, Announcements, Replies, Reactions, Reports ----------

async function hydratePosts(
  db: AppDb,
  community: CommunityRow,
  postRows: (typeof communityPosts.$inferSelect)[],
  viewerUserId: string | null,
  viewerMembership: CommunityMemberRow | null,
): Promise<CommunityPostDto[]> {
  if (postRows.length === 0) return [];
  const postIds = postRows.map((p) => p.id);
  const pollPostIds = postRows.filter((p) => p.type === "poll").map((p) => p.id);

  const [reactionRows, replyRows, pollOptions, pollVotes, memberRows] = await Promise.all([
    db
      .select()
      .from(communityPostReactions)
      .where(inArray(communityPostReactions.postId, postIds))
      .orderBy(asc(communityPostReactions.createdAt)),
    db
      .select({
        id: communityPostReplies.id,
        postId: communityPostReplies.postId,
        authorId: communityPostReplies.authorId,
        createdAt: communityPostReplies.createdAt,
      })
      .from(communityPostReplies)
      .where(
        and(
          inArray(communityPostReplies.postId, postIds),
          isNull(communityPostReplies.deletedAt),
          notBlockedByViewer(viewerUserId, communityPostReplies.authorId),
        ),
      )
      .orderBy(desc(communityPostReplies.createdAt)),
    pollPostIds.length > 0
      ? db
          .select()
          .from(communityPollOptions)
          .where(inArray(communityPollOptions.postId, pollPostIds))
          .orderBy(asc(communityPollOptions.sortOrder))
      : Promise.resolve([]),
    pollPostIds.length > 0
      ? db.select().from(communityPollVotes).where(inArray(communityPollVotes.postId, pollPostIds))
      : Promise.resolve([]),
    db
      .select({ userId: communityMembers.userId, role: communityMembers.role })
      .from(communityMembers)
      .where(eq(communityMembers.communityId, community.id)),
  ]);

  const roleMap = new Map<string, CommunityRole>(
    memberRows.map((m) => [m.userId, m.role as CommunityRole]),
  );

  const userIds = new Set<string>(postRows.map((p) => p.authorId));
  const repliesByPost = new Map<string, typeof replyRows>();
  for (const r of replyRows) {
    const list = repliesByPost.get(r.postId) ?? [];
    list.push(r);
    repliesByPost.set(r.postId, list);
    if (list.length <= 3) userIds.add(r.authorId);
  }

  const userRows =
    userIds.size > 0 ? await db.select().from(users).where(inArray(users.id, [...userIds])) : [];
  const userMap = new Map(userRows.map((u) => [u.id, toUserSummary(u)]));

  const reactionsByPost = new Map<string, Map<ChatReaction, ChatReactionDto>>();
  for (const r of reactionRows) {
    const emoji = r.emoji as ChatReaction;
    if (!CHAT_REACTIONS.includes(emoji)) continue;
    const map = reactionsByPost.get(r.postId) ?? new Map<ChatReaction, ChatReactionDto>();
    const entry = map.get(emoji) ?? { emoji, count: 0, reactedByMe: false };
    entry.count += 1;
    if (viewerUserId && r.userId === viewerUserId) entry.reactedByMe = true;
    map.set(emoji, entry);
    reactionsByPost.set(r.postId, map);
  }

  const viewerCanModerate =
    !community.archivedAt &&
    canModerateCommunity(viewerMembership?.role as CommunityRole | undefined);
  const viewerLastSeenMs = viewerMembership?.lastSeenAt.getTime() ?? null;
  const nowMs = Date.now();

  return postRows.map((p) => {
    const author = userMap.get(p.authorId) ?? {
      id: p.authorId,
      handle: "member",
      displayName: "Festita Member",
      avatarUrl: null,
      bio: null,
      homeCity: null,
    };

    const postReplies = repliesByPost.get(p.id) ?? [];
    const previewAuthorIds = new Set<string>();
    const replyPreviewAuthors: UserSummary[] = [];
    for (const r of postReplies) {
      if (previewAuthorIds.has(r.authorId)) continue;
      const u = userMap.get(r.authorId);
      if (u) {
        previewAuthorIds.add(r.authorId);
        replyPreviewAuthors.push(u);
        if (replyPreviewAuthors.length >= 3) break;
      }
    }

    let poll: CommunityPollDto | null = null;
    if (p.type === "poll") {
      const opts = pollOptions.filter((o) => o.postId === p.id);
      const votes = pollVotes.filter((v) => v.postId === p.id);
      const uniqueVoters = new Set(votes.map((v) => v.userId));
      const viewerVoted = viewerUserId !== null && uniqueVoters.has(viewerUserId);
      const closed = p.pollClosesAt !== null && p.pollClosesAt.getTime() <= nowMs;
      const resultsHidden = p.pollHideResults && !viewerVoted && !closed;

      poll = {
        allowMultiple: p.pollAllowMultiple,
        closesAt: p.pollClosesAt ? p.pollClosesAt.toISOString() : null,
        closed,
        hideResultsUntilVote: p.pollHideResults,
        resultsHidden,
        totalVotes: resultsHidden ? 0 : votes.length,
        totalVoters: uniqueVoters.size,
        options: opts.map((o) => {
          const optVotes = votes.filter((v) => v.optionId === o.id);
          return {
            id: o.id,
            label: o.label,
            voteCount: resultsHidden ? 0 : optVotes.length,
            votedByMe: viewerUserId !== null && optVotes.some((v) => v.userId === viewerUserId),
          };
        }),
      };
    }

    return {
      id: p.id,
      communityId: p.communityId,
      type: p.type as CommunityPostType,
      title: p.title,
      body: p.body,
      images: parseImagesJson(p.imagesJson),
      pinned: p.pinned,
      locked: p.locked,
      author,
      authorRole: roleMap.get(p.authorId) ?? null,
      poll,
      reactions: [...(reactionsByPost.get(p.id)?.values() ?? [])],
      replyCount: postReplies.length,
      lastReplyAt: postReplies[0] ? postReplies[0].createdAt.toISOString() : null,
      replyPreviewAuthors,
      lastActivityAt: p.lastActivityAt.toISOString(),
      createdAt: p.createdAt.toISOString(),
      isUnread:
        viewerLastSeenMs !== null &&
        p.authorId !== viewerUserId &&
        p.lastActivityAt.getTime() > viewerLastSeenMs,
      canDelete: !community.archivedAt && (viewerCanModerate || p.authorId === viewerUserId),
      canModerate: viewerCanModerate,
    };
  });
}

async function assertCanReadFeed(
  db: AppDb,
  rawSlug: string,
  viewerUserId: string | null,
): Promise<{ community: CommunityRow; membership: CommunityMemberRow | null }> {
  const resolved = await resolveCommunityBySlug(db, rawSlug);
  if (!resolved) throw new CommunityError("Community not found.", "not_found", 404);
  const { community } = resolved;

  const membership = await getCommunityMembership(db, community.id, viewerUserId);
  if (community.archivedAt && !membership) {
    throw new CommunityError("Community not found.", "not_found", 404);
  }
  if (community.visibility !== "public" && !membership) {
    throw new CommunityError("Join this community to view discussions and polls.", "members_only", 403);
  }
  return { community, membership };
}

export async function listCommunityPosts(
  db: AppDb,
  rawSlug: string,
  viewerUserId: string | null,
  limit = 40,
): Promise<CommunityPostDto[]> {
  const { community, membership } = await assertCanReadFeed(db, rawSlug, viewerUserId);
  const rows = await db
    .select()
    .from(communityPosts)
    .where(
      and(
        eq(communityPosts.communityId, community.id),
        isNull(communityPosts.deletedAt),
        notBlockedByViewer(viewerUserId, communityPosts.authorId),
      ),
    )
    .orderBy(desc(communityPosts.pinned), desc(communityPosts.lastActivityAt))
    .limit(Math.min(Math.max(limit, 1), 100));

  return hydratePosts(db, community, rows, viewerUserId, membership);
}

export async function getCommunityPostDetail(
  db: AppDb,
  rawSlug: string,
  postId: string,
  viewerUserId: string | null,
): Promise<{ post: CommunityPostDto; replies: CommunityReplyDto[] }> {
  const { community, membership } = await assertCanReadFeed(db, rawSlug, viewerUserId);
  const [postRow] = await db
    .select()
    .from(communityPosts)
    .where(
      and(
        eq(communityPosts.id, postId),
        eq(communityPosts.communityId, community.id),
        isNull(communityPosts.deletedAt),
        notBlockedByViewer(viewerUserId, communityPosts.authorId),
      ),
    )
    .limit(1);
  if (!postRow) throw new CommunityError("Post not found.", "not_found", 404);

  const [post] = await hydratePosts(db, community, [postRow], viewerUserId, membership);
  const replyRows = await db
    .select()
    .from(communityPostReplies)
    .where(
      and(
        eq(communityPostReplies.postId, postRow.id),
        isNull(communityPostReplies.deletedAt),
        notBlockedByViewer(viewerUserId, communityPostReplies.authorId),
      ),
    )
    .orderBy(asc(communityPostReplies.createdAt));

  const replyAuthorIds = [...new Set(replyRows.map((r) => r.authorId))];
  const [authorRows, memberRows] = await Promise.all([
    replyAuthorIds.length > 0
      ? db.select().from(users).where(inArray(users.id, replyAuthorIds))
      : Promise.resolve([]),
    replyAuthorIds.length > 0
      ? db
          .select({ userId: communityMembers.userId, role: communityMembers.role })
          .from(communityMembers)
          .where(
            and(
              eq(communityMembers.communityId, community.id),
              inArray(communityMembers.userId, replyAuthorIds),
            ),
          )
      : Promise.resolve([]),
  ]);
  const authorMap = new Map(authorRows.map((u) => [u.id, toUserSummary(u)]));
  const roleMap = new Map(memberRows.map((m) => [m.userId, m.role as CommunityRole]));
  const viewerCanModerate =
    !community.archivedAt && canModerateCommunity(membership?.role as CommunityRole | undefined);

  const replies: CommunityReplyDto[] = replyRows.map((r) => ({
    id: r.id,
    postId: r.postId,
    author: authorMap.get(r.authorId) ?? {
      id: r.authorId,
      handle: "member",
      displayName: "Festita Member",
      avatarUrl: null,
      bio: null,
      homeCity: null,
    },
    authorRole: roleMap.get(r.authorId) ?? null,
    body: r.body,
    imageUrl: r.imageUrl,
    createdAt: r.createdAt.toISOString(),
    canDelete: !community.archivedAt && (viewerCanModerate || r.authorId === viewerUserId),
  }));

  return { post: post!, replies };
}

async function notifyMentionedCommunityMembers(
  db: AppDb,
  community: CommunityRow,
  postId: string,
  actorUserId: string,
  text: string,
  alreadyNotifiedUserIds: Set<string>,
): Promise<void> {
  const handles = extractMentions(text);
  if (handles.length === 0) return;

  const matchedUsers = await db
    .select({ id: users.id })
    .from(users)
    .where(inArray(users.handle, handles));
  if (matchedUsers.length === 0) return;

  const candidateIds = matchedUsers
    .map((u) => u.id)
    .filter((id) => id !== actorUserId && !alreadyNotifiedUserIds.has(id));
  if (candidateIds.length === 0) return;

  const memberMatches = await db
    .select({ userId: communityMembers.userId })
    .from(communityMembers)
    .where(
      and(
        eq(communityMembers.communityId, community.id),
        inArray(communityMembers.userId, candidateIds),
      ),
    );
  if (memberMatches.length === 0) return;

  const [actor] = await db.select().from(users).where(eq(users.id, actorUserId)).limit(1);
  await createNotificationsForUsers(
    db,
    memberMatches.map((m) => m.userId),
    {
      type: "community_mention",
      title: `${actor?.displayName ?? "Alguém"} mencionou você em ${community.name}`,
      body: text.slice(0, 140),
      actorId: actorUserId,
      communityId: community.id,
      postId,
      linkPath: `/c/${community.slug}?post=${postId}`,
      excludeUserId: actorUserId,
      respectCommunityMute: true,
    },
  );
}

export async function createCommunityPost(
  db: AppDb,
  rawSlug: string,
  authorUserId: string,
  input: CreateCommunityPostInput,
  sseHub: EventRealtimeHub,
): Promise<CommunityPostDto> {
  const resolved = await resolveCommunityBySlug(db, rawSlug);
  if (!resolved) throw new CommunityError("Community not found.", "not_found", 404);
  const { community } = resolved;
  if (community.archivedAt) {
    throw new CommunityError("Archived communities are read-only.", "archived", 409);
  }

  const membership = await getCommunityMembership(db, community.id, authorUserId);
  if (!membership) {
    throw new CommunityError("Join this community before posting.", "forbidden", 403);
  }
  const role = membership.role as CommunityRole;

  if (input.type === "announcement") {
    if (!canAdminCommunity(role)) {
      throw new CommunityError("Only owners and admins can publish announcements.", "forbidden", 403);
    }
  } else if (!canPostInCommunity(role, community.postingMode as CommunityPostingMode)) {
    throw new CommunityError("Only moderators and admins can start new posts here.", "forbidden", 403);
  }

  const postId = newId("cpost");
  const now = new Date();
  const isAnnouncement = input.type === "announcement";

  const [inserted] = await db
    .insert(communityPosts)
    .values({
      id: postId,
      communityId: community.id,
      authorId: authorUserId,
      type: input.type,
      title: input.title,
      body: input.body,
      imagesJson: JSON.stringify(input.images),
      pinned: isAnnouncement,
      locked: false,
      pollAllowMultiple: input.poll?.allowMultiple ?? false,
      pollClosesAt: input.poll?.closesAt ? new Date(input.poll.closesAt) : null,
      pollHideResults: input.poll?.hideResultsUntilVote ?? false,
      lastActivityAt: now,
    })
    .returning();

  if (input.type === "poll" && input.poll) {
    await db.insert(communityPollOptions).values(
      input.poll.options.map((label, idx) => ({
        id: newId("cpopt"),
        postId,
        label,
        sortOrder: idx,
      })),
    );
  }

  // Update author's last_seen_at so their own post doesn't mark unread
  await db
    .update(communityMembers)
    .set({ lastSeenAt: now })
    .where(and(eq(communityMembers.communityId, community.id), eq(communityMembers.userId, authorUserId)));

  const alreadyNotified = new Set<string>();
  if (isAnnouncement) {
    const memberIds = await getCommunityMemberUserIds(db, community.id);
    await createNotificationsForUsers(db, memberIds, {
      type: "community_announcement",
      title: `Novo aviso em ${community.name}`,
      body: input.title,
      actorId: authorUserId,
      communityId: community.id,
      postId,
      linkPath: `/c/${community.slug}?post=${postId}`,
      excludeUserId: authorUserId,
      respectCommunityMute: true,
    });
    for (const id of memberIds) alreadyNotified.add(id);
  }

  await notifyMentionedCommunityMembers(
    db,
    community,
    postId,
    authorUserId,
    `${input.title} ${input.body}`,
    alreadyNotified,
  );

  sseHub.publishCommunity(community.slug, "post_created");
  const [hydrated] = await hydratePosts(db, community, [inserted!], authorUserId, membership);
  return hydrated!;
}

export async function moderateCommunityPost(
  db: AppDb,
  rawSlug: string,
  postId: string,
  actorUserId: string,
  input: UpdateCommunityPostModerationInput,
  sseHub: EventRealtimeHub,
): Promise<CommunityPostDto> {
  const resolved = await resolveCommunityBySlug(db, rawSlug);
  if (!resolved) throw new CommunityError("Community not found.", "not_found", 404);
  const { community } = resolved;
  if (community.archivedAt) throw new CommunityError("Archived communities are read-only.", "archived", 409);

  const membership = await getCommunityMembership(db, community.id, actorUserId);
  if (!canModerateCommunity(membership?.role as CommunityRole | undefined)) {
    throw new CommunityError("Only moderators and admins can pin or lock posts.", "forbidden", 403);
  }

  const [existing] = await db
    .select()
    .from(communityPosts)
    .where(
      and(
        eq(communityPosts.id, postId),
        eq(communityPosts.communityId, community.id),
        isNull(communityPosts.deletedAt),
      ),
    )
    .limit(1);
  if (!existing) throw new CommunityError("Post not found.", "not_found", 404);

  const [updated] = await db
    .update(communityPosts)
    .set({
      pinned: input.pinned !== undefined ? input.pinned : existing.pinned,
      locked: input.locked !== undefined ? input.locked : existing.locked,
      updatedAt: new Date(),
    })
    .where(eq(communityPosts.id, existing.id))
    .returning();

  sseHub.publishCommunity(community.slug, "post_updated");
  const [hydrated] = await hydratePosts(db, community, [updated!], actorUserId, membership);
  return hydrated!;
}

export async function deleteCommunityPost(
  db: AppDb,
  rawSlug: string,
  postId: string,
  actorUserId: string,
  sseHub: EventRealtimeHub,
): Promise<void> {
  const resolved = await resolveCommunityBySlug(db, rawSlug);
  if (!resolved) throw new CommunityError("Community not found.", "not_found", 404);
  const { community } = resolved;
  if (community.archivedAt) throw new CommunityError("Archived communities are read-only.", "archived", 409);

  const membership = await getCommunityMembership(db, community.id, actorUserId);
  const [post] = await db
    .select()
    .from(communityPosts)
    .where(
      and(
        eq(communityPosts.id, postId),
        eq(communityPosts.communityId, community.id),
        isNull(communityPosts.deletedAt),
      ),
    )
    .limit(1);
  if (!post) throw new CommunityError("Post not found.", "not_found", 404);

  const canDelete =
    post.authorId === actorUserId || canModerateCommunity(membership?.role as CommunityRole | undefined);
  if (!canDelete) {
    throw new CommunityError("Only moderators or the author can remove this post.", "forbidden", 403);
  }

  await db
    .update(communityPosts)
    .set({ deletedAt: new Date(), deletedBy: actorUserId, updatedAt: new Date() })
    .where(eq(communityPosts.id, post.id));

  sseHub.publishCommunity(community.slug, "post_deleted");
}

export async function createCommunityReply(
  db: AppDb,
  rawSlug: string,
  postId: string,
  authorUserId: string,
  input: CreateCommunityReplyInput,
  sseHub: EventRealtimeHub,
): Promise<CommunityReplyDto> {
  const resolved = await resolveCommunityBySlug(db, rawSlug);
  if (!resolved) throw new CommunityError("Community not found.", "not_found", 404);
  const { community } = resolved;
  if (community.archivedAt) throw new CommunityError("Archived communities are read-only.", "archived", 409);

  const membership = await getCommunityMembership(db, community.id, authorUserId);
  if (!membership) throw new CommunityError("Join this community to reply.", "forbidden", 403);

  const [post] = await db
    .select()
    .from(communityPosts)
    .where(
      and(
        eq(communityPosts.id, postId),
        eq(communityPosts.communityId, community.id),
        isNull(communityPosts.deletedAt),
      ),
    )
    .limit(1);
  if (!post) throw new CommunityError("Post not found.", "not_found", 404);
  if (post.locked) throw new CommunityError("This thread is locked.", "post_locked", 409);

  const now = new Date();
  const [inserted] = await db
    .insert(communityPostReplies)
    .values({
      id: newId("crep"),
      postId: post.id,
      communityId: community.id,
      authorId: authorUserId,
      body: input.body,
      imageUrl: input.imageUrl ?? null,
    })
    .returning();

  await db
    .update(communityPosts)
    .set({ lastActivityAt: now, updatedAt: now })
    .where(eq(communityPosts.id, post.id));

  await db
    .update(communityMembers)
    .set({ lastSeenAt: now })
    .where(and(eq(communityMembers.communityId, community.id), eq(communityMembers.userId, authorUserId)));

  const [author] = await db.select().from(users).where(eq(users.id, authorUserId)).limit(1);
  const alreadyNotified = new Set<string>();
  if (post.authorId !== authorUserId) {
    await createNotificationsForUsers(db, [post.authorId], {
      type: "community_post_reply",
      title: `${author?.displayName ?? "Alguém"} respondeu em ${community.name}`,
      body: `${post.title}: ${input.body.slice(0, 120)}`,
      actorId: authorUserId,
      communityId: community.id,
      postId: post.id,
      linkPath: `/c/${community.slug}?post=${post.id}`,
      excludeUserId: authorUserId,
      respectCommunityMute: true,
    });
    alreadyNotified.add(post.authorId);
  }

  await notifyMentionedCommunityMembers(db, community, post.id, authorUserId, input.body, alreadyNotified);
  sseHub.publishCommunity(community.slug, "reply_created");

  return {
    id: inserted!.id,
    postId: inserted!.postId,
    author: author ? toUserSummary(author) : {
      id: authorUserId,
      handle: "member",
      displayName: "Festita Member",
      avatarUrl: null,
      bio: null,
      homeCity: null,
    },
    authorRole: membership.role as CommunityRole,
    body: inserted!.body,
    imageUrl: inserted!.imageUrl,
    createdAt: inserted!.createdAt.toISOString(),
    canDelete: true,
  };
}

export async function deleteCommunityReply(
  db: AppDb,
  rawSlug: string,
  postId: string,
  replyId: string,
  actorUserId: string,
  sseHub: EventRealtimeHub,
): Promise<void> {
  const resolved = await resolveCommunityBySlug(db, rawSlug);
  if (!resolved) throw new CommunityError("Community not found.", "not_found", 404);
  const { community } = resolved;
  if (community.archivedAt) throw new CommunityError("Archived communities are read-only.", "archived", 409);

  const membership = await getCommunityMembership(db, community.id, actorUserId);
  const [reply] = await db
    .select()
    .from(communityPostReplies)
    .where(
      and(
        eq(communityPostReplies.id, replyId),
        eq(communityPostReplies.postId, postId),
        eq(communityPostReplies.communityId, community.id),
        isNull(communityPostReplies.deletedAt),
      ),
    )
    .limit(1);
  if (!reply) throw new CommunityError("Reply not found.", "not_found", 404);

  const canDelete =
    reply.authorId === actorUserId || canModerateCommunity(membership?.role as CommunityRole | undefined);
  if (!canDelete) {
    throw new CommunityError("Only moderators or the author can remove this reply.", "forbidden", 403);
  }

  await db
    .update(communityPostReplies)
    .set({ deletedAt: new Date(), deletedBy: actorUserId })
    .where(eq(communityPostReplies.id, reply.id));
  sseHub.publishCommunity(community.slug, "reply_deleted");
}

export async function toggleCommunityPostReaction(
  db: AppDb,
  rawSlug: string,
  postId: string,
  userId: string,
  emoji: ChatReaction,
  sseHub: EventRealtimeHub,
): Promise<ChatReactionDto[]> {
  const resolved = await resolveCommunityBySlug(db, rawSlug);
  if (!resolved) throw new CommunityError("Community not found.", "not_found", 404);
  const { community } = resolved;
  if (community.archivedAt) throw new CommunityError("Archived communities are read-only.", "archived", 409);

  const membership = await getCommunityMembership(db, community.id, userId);
  if (!membership) throw new CommunityError("Join this community to react.", "forbidden", 403);

  const [post] = await db
    .select({ id: communityPosts.id })
    .from(communityPosts)
    .where(
      and(
        eq(communityPosts.id, postId),
        eq(communityPosts.communityId, community.id),
        isNull(communityPosts.deletedAt),
      ),
    )
    .limit(1);
  if (!post) throw new CommunityError("Post not found.", "not_found", 404);

  const mine = and(
    eq(communityPostReactions.postId, post.id),
    eq(communityPostReactions.userId, userId),
    eq(communityPostReactions.emoji, emoji),
  );
  const [existing] = await db.select().from(communityPostReactions).where(mine).limit(1);
  if (existing) {
    await db.delete(communityPostReactions).where(mine);
  } else {
    await db.insert(communityPostReactions).values({ postId: post.id, userId, emoji });
  }

  sseHub.publishCommunity(community.slug, "reaction_updated");
  const rows = await db
    .select()
    .from(communityPostReactions)
    .where(eq(communityPostReactions.postId, post.id))
    .orderBy(asc(communityPostReactions.createdAt));

  const map = new Map<ChatReaction, ChatReactionDto>();
  for (const r of rows) {
    const e = r.emoji as ChatReaction;
    const entry = map.get(e) ?? { emoji: e, count: 0, reactedByMe: false };
    entry.count += 1;
    if (r.userId === userId) entry.reactedByMe = true;
    map.set(e, entry);
  }
  return [...map.values()];
}

export async function voteCommunityPoll(
  db: AppDb,
  rawSlug: string,
  postId: string,
  optionId: string,
  userId: string,
  sseHub: EventRealtimeHub,
): Promise<CommunityPostDto> {
  const resolved = await resolveCommunityBySlug(db, rawSlug);
  if (!resolved) throw new CommunityError("Community not found.", "not_found", 404);
  const { community } = resolved;
  if (community.archivedAt) throw new CommunityError("Archived communities are read-only.", "archived", 409);

  const membership = await getCommunityMembership(db, community.id, userId);
  if (!membership) throw new CommunityError("Join this community to vote.", "forbidden", 403);

  const [post] = await db
    .select()
    .from(communityPosts)
    .where(
      and(
        eq(communityPosts.id, postId),
        eq(communityPosts.communityId, community.id),
        eq(communityPosts.type, "poll"),
        isNull(communityPosts.deletedAt),
      ),
    )
    .limit(1);
  if (!post) throw new CommunityError("Poll not found.", "not_found", 404);
  if (post.pollClosesAt && post.pollClosesAt.getTime() <= Date.now()) {
    throw new CommunityError("This poll has closed.", "poll_closed", 409);
  }

  const [opt] = await db
    .select()
    .from(communityPollOptions)
    .where(and(eq(communityPollOptions.id, optionId), eq(communityPollOptions.postId, post.id)))
    .limit(1);
  if (!opt) throw new CommunityError("Poll option not found.", "not_found", 404);

  const existing = await db
    .select()
    .from(communityPollVotes)
    .where(
      and(
        eq(communityPollVotes.postId, post.id),
        eq(communityPollVotes.optionId, opt.id),
        eq(communityPollVotes.userId, userId),
      ),
    )
    .limit(1);

  if (existing.length > 0) {
    await db
      .delete(communityPollVotes)
      .where(
        and(
          eq(communityPollVotes.postId, post.id),
          eq(communityPollVotes.optionId, opt.id),
          eq(communityPollVotes.userId, userId),
        ),
      );
  } else {
    if (!post.pollAllowMultiple) {
      await db
        .delete(communityPollVotes)
        .where(and(eq(communityPollVotes.postId, post.id), eq(communityPollVotes.userId, userId)));
    }
    await db.insert(communityPollVotes).values({
      postId: post.id,
      optionId: opt.id,
      userId,
    });
  }

  sseHub.publishCommunity(community.slug, "poll_voted");
  const [hydrated] = await hydratePosts(db, community, [post], userId, membership);
  return hydrated!;
}

export async function reportCommunityPost(
  db: AppDb,
  rawSlug: string,
  postId: string,
  reporterUserId: string,
  input: ReportCommunityPostInput,
): Promise<{ reportId: string }> {
  const resolved = await resolveCommunityBySlug(db, rawSlug);
  if (!resolved) throw new CommunityError("Community not found.", "not_found", 404);
  const { community } = resolved;

  const membership = await getCommunityMembership(db, community.id, reporterUserId);
  if (!membership) throw new CommunityError("Join this community to report posts.", "forbidden", 403);

  const [post] = await db
    .select()
    .from(communityPosts)
    .where(and(eq(communityPosts.id, postId), eq(communityPosts.communityId, community.id)))
    .limit(1);
  if (!post) throw new CommunityError("Post not found.", "not_found", 404);

  const reportId = newId("crep_rpt");
  await db.insert(communityReports).values({
    id: reportId,
    communityId: community.id,
    postId: post.id,
    replyId: input.replyId ?? null,
    reporterId: reporterUserId,
    reason: input.reason,
    status: "open",
  });

  const [reporter] = await db.select().from(users).where(eq(users.id, reporterUserId)).limit(1);
  const staffIds = await getCommunityStaffUserIds(db, community.id);
  await createNotificationsForUsers(db, staffIds, {
    type: "community_report",
    title: `Denúncia em ${community.name}`,
    body: `${reporter?.displayName ?? "Um membro"} denunciou "${post.title}": ${input.reason.slice(0, 100)}`,
    actorId: reporterUserId,
    communityId: community.id,
    postId: post.id,
    linkPath: `/c/${community.slug}?tab=members&section=reports`,
    excludeUserId: reporterUserId,
    respectCommunityMute: true,
  });

  return { reportId };
}

export async function listCommunityReports(
  db: AppDb,
  rawSlug: string,
  actorUserId: string,
): Promise<CommunityReportDto[]> {
  const resolved = await resolveCommunityBySlug(db, rawSlug);
  if (!resolved) throw new CommunityError("Community not found.", "not_found", 404);
  const { community } = resolved;

  const membership = await getCommunityMembership(db, community.id, actorUserId);
  if (!canModerateCommunity(membership?.role as CommunityRole | undefined)) {
    throw new CommunityError("Only moderators and admins can view reports.", "forbidden", 403);
  }

  const rows = await db
    .select()
    .from(communityReports)
    .where(eq(communityReports.communityId, community.id))
    .orderBy(desc(communityReports.createdAt))
    .limit(100);

  const reporterIds = [...new Set(rows.map((r) => r.reporterId))];
  const postIds = [...new Set(rows.map((r) => r.postId).filter((id): id is string => Boolean(id)))];
  const replyIds = [...new Set(rows.map((r) => r.replyId).filter((id): id is string => Boolean(id)))];

  const [reporterRows, postRows, replyRows] = await Promise.all([
    reporterIds.length > 0 ? db.select().from(users).where(inArray(users.id, reporterIds)) : Promise.resolve([]),
    postIds.length > 0
      ? db.select({ id: communityPosts.id, title: communityPosts.title }).from(communityPosts).where(inArray(communityPosts.id, postIds))
      : Promise.resolve([]),
    replyIds.length > 0
      ? db.select({ id: communityPostReplies.id, body: communityPostReplies.body }).from(communityPostReplies).where(inArray(communityPostReplies.id, replyIds))
      : Promise.resolve([]),
  ]);

  const reporterMap = new Map(reporterRows.map((u) => [u.id, toUserSummary(u)]));
  const postMap = new Map(postRows.map((p) => [p.id, p.title]));
  const replyMap = new Map(replyRows.map((r) => [r.id, r.body.slice(0, 120)]));

  return rows
    .map((r) => {
      const reporter = reporterMap.get(r.reporterId);
      if (!reporter) return null;
      return {
        id: r.id,
        postId: r.postId,
        postTitle: r.postId ? (postMap.get(r.postId) ?? null) : null,
        replyId: r.replyId,
        replyExcerpt: r.replyId ? (replyMap.get(r.replyId) ?? null) : null,
        reporter,
        reason: r.reason,
        status: r.status as CommunityReportDto["status"],
        createdAt: r.createdAt.toISOString(),
      };
    })
    .filter((x): x is CommunityReportDto => x !== null);
}

export async function resolveCommunityReport(
  db: AppDb,
  rawSlug: string,
  reportId: string,
  actorUserId: string,
  status: "resolved" | "dismissed",
): Promise<void> {
  const resolved = await resolveCommunityBySlug(db, rawSlug);
  if (!resolved) throw new CommunityError("Community not found.", "not_found", 404);
  const { community } = resolved;

  const membership = await getCommunityMembership(db, community.id, actorUserId);
  if (!canModerateCommunity(membership?.role as CommunityRole | undefined)) {
    throw new CommunityError("Only moderators and admins can resolve reports.", "forbidden", 403);
  }

  const updated = await db
    .update(communityReports)
    .set({ status, resolvedBy: actorUserId, resolvedAt: new Date() })
    .where(and(eq(communityReports.id, reportId), eq(communityReports.communityId, community.id)))
    .returning();
  if (updated.length === 0) throw new CommunityError("Report not found.", "not_found", 404);
}
