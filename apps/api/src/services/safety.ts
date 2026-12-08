import { and, asc, desc, eq, inArray, isNull, or, sql, type SQL } from "drizzle-orm";
import type { AnyPgColumn } from "drizzle-orm/pg-core";
import {
  canonicalReportTargetType,
  type AdminReportDto,
  type AdminReportsQuery,
  type AdminReportsResponse,
  type BlockedUserDto,
  type CreateReportInput,
  type CreateReportResponse,
  type RemoveContentInput,
  type ReportReason,
  type ReportResolution,
  type ReportStatus,
  type ReportTargetPreviewDto,
  type ReportTargetType,
  type SuspendUserInput,
  type UpdateReportInput,
  type UserSummary,
} from "@festita/shared";
import type { AppDb } from "../db/client.js";
import {
  communities,
  communityInvites,
  communityMembers,
  communityPostReplies,
  communityPosts,
  eventCommentReactions,
  eventComments,
  events,
  friendCircleMembers,
  friendCircles,
  friendships,
  reports,
  sessions,
  userBlocks,
  users,
} from "../db/schema.js";
import { newId } from "../lib/auth.js";
import { isPlatformAdmin, type PlatformAdminPolicy } from "../lib/platform-admin.js";
import type { EventRealtimeHub } from "../lib/sse.js";
import { toUserSummary } from "./events.js";
import { createNotificationsForUsers } from "./notifications.js";

export class SafetyError extends Error {
  constructor(
    message: string,
    public readonly code: string,
    public readonly status: 400 | 403 | 404 | 409,
  ) {
    super(message);
  }
}

type CanonicalTargetType = Exclude<ReportTargetType, "event_comment">;
type UserRow = typeof users.$inferSelect;

function log(event: string, data: Record<string, unknown>) {
  console.info(`[safety] ${event} ${JSON.stringify(data)}`);
}

// --- Blocking: SQL filters ---------------------------------------------------
//
// Filters are correlated NOT EXISTS subqueries on the user_blocks primary key, so a list
// endpoint applies them in the same query it already runs: no extra round trip, nothing per row.

/** Hides rows written by people the viewer blocked. Rows with no author (guests) stay. */
export function notBlockedByViewer(viewerUserId: string | null | undefined, authorColumn: AnyPgColumn): SQL | undefined {
  if (!viewerUserId) return undefined;
  return sql`NOT EXISTS (SELECT 1 FROM user_blocks ub WHERE ub.blocker_id = ${viewerUserId} AND ub.blocked_id = ${authorColumn})`;
}

/** Hides people who blocked the viewer or whom the viewer blocked. */
export function noBlockBetween(viewerUserId: string, userIdColumn: AnyPgColumn): SQL {
  return sql`NOT EXISTS (SELECT 1 FROM user_blocks ub WHERE (ub.blocker_id = ${viewerUserId} AND ub.blocked_id = ${userIdColumn}) OR (ub.blocker_id = ${userIdColumn} AND ub.blocked_id = ${viewerUserId}))`;
}

/** Everyone with a block in either direction with this person, in one query. */
export async function getBlockedPeerIds(db: AppDb, userId: string): Promise<Set<string>> {
  const rows = await db
    .select({ blockerId: userBlocks.blockerId, blockedId: userBlocks.blockedId })
    .from(userBlocks)
    .where(or(eq(userBlocks.blockerId, userId), eq(userBlocks.blockedId, userId)));
  return new Set(rows.map((r) => (r.blockerId === userId ? r.blockedId : r.blockerId)));
}

export async function isBlockedEitherWay(db: AppDb, a: string, b: string): Promise<boolean> {
  const [row] = await db
    .select({ blockerId: userBlocks.blockerId })
    .from(userBlocks)
    .where(
      or(
        and(eq(userBlocks.blockerId, a), eq(userBlocks.blockedId, b)),
        and(eq(userBlocks.blockerId, b), eq(userBlocks.blockedId, a)),
      ),
    )
    .limit(1);
  return Boolean(row);
}

// --- Blocking: actions -------------------------------------------------------

export async function blockUser(
  db: AppDb,
  blockerId: string,
  targetUserId: string,
): Promise<{ created: boolean; block: BlockedUserDto }> {
  if (blockerId === targetUserId) throw new SafetyError("You can't block yourself.", "invalid_target", 400);
  const [target] = await db.select().from(users).where(eq(users.id, targetUserId)).limit(1);
  if (!target) throw new SafetyError("Person not found.", "not_found", 404);

  const inserted = await db
    .insert(userBlocks)
    .values({ blockerId, blockedId: target.id })
    .onConflictDoNothing()
    .returning();
  const [row] =
    inserted.length > 0
      ? inserted
      : await db
          .select()
          .from(userBlocks)
          .where(and(eq(userBlocks.blockerId, blockerId), eq(userBlocks.blockedId, target.id)))
          .limit(1);

  if (inserted.length > 0) {
    const pair = (aCol: AnyPgColumn, bCol: AnyPgColumn) =>
      or(and(eq(aCol, blockerId), eq(bCol, target.id)), and(eq(aCol, target.id), eq(bCol, blockerId)));
    // Friendship and pending requests end; each leaves the other's circles; pending direct
    // community invites between them are withdrawn.
    const [blockerCircles, targetCircles] = await Promise.all([
      db.select({ id: friendCircles.id }).from(friendCircles).where(eq(friendCircles.ownerId, blockerId)),
      db.select({ id: friendCircles.id }).from(friendCircles).where(eq(friendCircles.ownerId, target.id)),
    ]);
    await Promise.all([
      db.delete(friendships).where(pair(friendships.requesterId, friendships.addresseeId)),
      blockerCircles.length > 0
        ? db
            .delete(friendCircleMembers)
            .where(
              and(
                inArray(friendCircleMembers.circleId, blockerCircles.map((c) => c.id)),
                eq(friendCircleMembers.memberUserId, target.id),
              ),
            )
        : Promise.resolve(),
      targetCircles.length > 0
        ? db
            .delete(friendCircleMembers)
            .where(
              and(
                inArray(friendCircleMembers.circleId, targetCircles.map((c) => c.id)),
                eq(friendCircleMembers.memberUserId, blockerId),
              ),
            )
        : Promise.resolve(),
      db
        .delete(communityInvites)
        .where(
          and(eq(communityInvites.status, "pending"), pair(communityInvites.inviterId, communityInvites.inviteeUserId)),
        ),
    ]);
    log("user.blocked", { blockerId, blockedId: target.id });
  }

  return {
    created: inserted.length > 0,
    block: { user: toUserSummary(target), createdAt: row!.createdAt.toISOString() },
  };
}

export async function unblockUser(db: AppDb, blockerId: string, targetUserId: string): Promise<void> {
  await db.delete(userBlocks).where(and(eq(userBlocks.blockerId, blockerId), eq(userBlocks.blockedId, targetUserId)));
}

export async function listBlockedUsers(db: AppDb, blockerId: string): Promise<BlockedUserDto[]> {
  const rows = await db
    .select({ user: users, createdAt: userBlocks.createdAt })
    .from(userBlocks)
    .innerJoin(users, eq(users.id, userBlocks.blockedId))
    .where(eq(userBlocks.blockerId, blockerId))
    .orderBy(desc(userBlocks.createdAt));
  return rows.map((r) => ({ user: toUserSummary(r.user), createdAt: r.createdAt.toISOString() }));
}

// --- Reports: what the reporter can see --------------------------------------

interface VisibleTarget {
  /** Whose content it is (null for guest chat messages). */
  ownerId: string | null;
  label: string;
}

async function communityVisibleTo(
  db: AppDb,
  community: typeof communities.$inferSelect,
  viewerUserId: string,
  scope: "community" | "feed",
): Promise<boolean> {
  if (community.removedAt) return false;
  const [membership] = await db
    .select({ role: communityMembers.role })
    .from(communityMembers)
    .where(and(eq(communityMembers.communityId, community.id), eq(communityMembers.userId, viewerUserId)))
    .limit(1);
  if (membership) return true;
  if (community.archivedAt) return false;
  // Discussions are readable by non-members only in public communities.
  if (scope === "feed") return community.visibility === "public";
  if (community.visibility !== "invite_only") return true;
  const [invite] = await db
    .select({ id: communityInvites.id })
    .from(communityInvites)
    .where(
      and(
        eq(communityInvites.communityId, community.id),
        eq(communityInvites.inviteeUserId, viewerUserId),
        eq(communityInvites.status, "pending"),
      ),
    )
    .limit(1);
  return Boolean(invite);
}

async function loadCommunity(db: AppDb, id: string) {
  const [row] = await db.select().from(communities).where(eq(communities.id, id)).limit(1);
  return row ?? null;
}

/** The reported content if it exists, is live, and the viewer could see it; otherwise null. */
async function resolveVisibleTarget(
  db: AppDb,
  type: CanonicalTargetType,
  targetId: string,
  viewerUserId: string,
): Promise<VisibleTarget | null> {
  switch (type) {
    case "user": {
      const [u] = await db.select().from(users).where(eq(users.id, targetId)).limit(1);
      return u ? { ownerId: u.id, label: u.displayName } : null;
    }
    case "event": {
      const [e] = await db.select().from(events).where(and(eq(events.id, targetId), isNull(events.removedAt))).limit(1);
      return e ? { ownerId: e.hostId, label: e.title } : null;
    }
    case "event_chat_message": {
      const [row] = await db
        .select({ authorId: eventComments.authorId, body: eventComments.body })
        .from(eventComments)
        .innerJoin(events, eq(events.id, eventComments.eventId))
        .where(and(eq(eventComments.id, targetId), isNull(eventComments.deletedAt), isNull(events.removedAt)))
        .limit(1);
      return row ? { ownerId: row.authorId, label: row.body.slice(0, 80) } : null;
    }
    case "community": {
      const community = await loadCommunity(db, targetId);
      if (!community || !(await communityVisibleTo(db, community, viewerUserId, "community"))) return null;
      return { ownerId: community.ownerId, label: community.name };
    }
    case "community_post": {
      const [post] = await db
        .select()
        .from(communityPosts)
        .where(and(eq(communityPosts.id, targetId), isNull(communityPosts.deletedAt)))
        .limit(1);
      if (!post) return null;
      const community = await loadCommunity(db, post.communityId);
      if (!community || !(await communityVisibleTo(db, community, viewerUserId, "feed"))) return null;
      return { ownerId: post.authorId, label: post.title };
    }
    case "community_reply": {
      const [row] = await db
        .select({ reply: communityPostReplies })
        .from(communityPostReplies)
        .innerJoin(communityPosts, eq(communityPosts.id, communityPostReplies.postId))
        .where(
          and(
            eq(communityPostReplies.id, targetId),
            isNull(communityPostReplies.deletedAt),
            isNull(communityPosts.deletedAt),
          ),
        )
        .limit(1);
      if (!row) return null;
      const community = await loadCommunity(db, row.reply.communityId);
      if (!community || !(await communityVisibleTo(db, community, viewerUserId, "feed"))) return null;
      return { ownerId: row.reply.authorId, label: row.reply.body.slice(0, 80) };
    }
  }
}

// --- Reports: creation -------------------------------------------------------

const TARGET_LABEL_PT: Record<CanonicalTargetType, string> = {
  user: "Perfil",
  event: "Evento",
  event_chat_message: "Mensagem no chat",
  community: "Comunidade",
  community_post: "Post em comunidade",
  community_reply: "Resposta em comunidade",
};

const REASON_LABEL_PT: Record<ReportReason, string> = {
  spam: "spam",
  harassment: "assédio",
  hate: "discurso de ódio",
  sexual: "conteúdo sexual",
  violence: "violência",
  illegal: "atividade ilegal",
  impersonation: "falsidade ideológica",
  other: "outro motivo",
};

export async function getPlatformAdminUserIds(db: AppDb, policy: PlatformAdminPolicy): Promise<string[]> {
  if (policy.emails.size === 0) return [];
  const rows = await db
    .select()
    .from(users)
    .where(inArray(sql`lower(${users.email})`, [...policy.emails]));
  return rows.filter((u) => isPlatformAdmin(policy, u)).map((u) => u.id);
}

function isUniqueViolation(err: unknown): boolean {
  const code = (err as { code?: string; cause?: { code?: string } })?.code ?? (err as { cause?: { code?: string } })?.cause?.code;
  return code === "23505";
}

export async function createReport(
  db: AppDb,
  policy: PlatformAdminPolicy,
  reporterId: string,
  input: CreateReportInput & { reason: ReportReason },
): Promise<{ status: 200 | 201; body: CreateReportResponse }> {
  const targetType = canonicalReportTargetType(input.targetType);
  const target = await resolveVisibleTarget(db, targetType, input.targetId, reporterId);
  // Not found and not visible look the same, so reports can't probe for hidden content.
  if (!target) throw new SafetyError("We couldn't find that content.", "not_found", 404);
  if (target.ownerId === reporterId) {
    throw new SafetyError("You can't report yourself or your own content.", "invalid_target", 400);
  }

  const findOpen = async () => {
    const [row] = await db
      .select()
      .from(reports)
      .where(
        and(
          eq(reports.reporterId, reporterId),
          eq(reports.targetType, targetType),
          eq(reports.targetId, input.targetId),
          eq(reports.status, "open"),
        ),
      )
      .limit(1);
    return row ?? null;
  };
  const receipt = (row: typeof reports.$inferSelect) => ({
    id: row.id,
    status: row.status as ReportStatus,
    createdAt: row.createdAt.toISOString(),
  });

  const existing = await findOpen();
  if (existing) return { status: 200, body: { report: receipt(existing), deduped: true } };

  let inserted: typeof reports.$inferSelect;
  try {
    [inserted] = (await db
      .insert(reports)
      .values({
        id: newId("rpt"),
        reporterId,
        targetType,
        targetId: input.targetId,
        targetUserId: target.ownerId,
        reason: input.reason,
        details: input.details ?? null,
        status: "open",
      })
      .returning()) as [typeof reports.$inferSelect];
  } catch (err) {
    // Two taps at once: the partial unique index keeps one open report per reporter and target.
    if (!isUniqueViolation(err)) throw err;
    const raced = await findOpen();
    if (!raced) throw err;
    return { status: 200, body: { report: receipt(raced), deduped: true } };
  }

  log("report.created", {
    reportId: inserted.id,
    targetType,
    targetId: input.targetId,
    targetUserId: target.ownerId,
    reason: input.reason,
    reporterId,
  });

  const adminIds = await getPlatformAdminUserIds(db, policy);
  if (adminIds.length === 0) {
    console.warn("[safety] report.created with no platform admins configured (PLATFORM_ADMIN_EMAILS)");
  }
  await createNotificationsForUsers(db, adminIds, {
    type: "platform_report",
    title: `Nova denúncia: ${REASON_LABEL_PT[input.reason]}`,
    body: `${TARGET_LABEL_PT[targetType]}: ${target.label}`.slice(0, 200),
    linkPath: "/admin/denuncias",
    metadata: { reportId: inserted.id, targetType, targetId: input.targetId },
    excludeUserId: reporterId,
  });

  return { status: 201, body: { report: receipt(inserted), deduped: false } };
}

// --- Admin: report queue -----------------------------------------------------

type ReportRow = typeof reports.$inferSelect;

async function buildTargetPreviews(
  db: AppDb,
  rows: ReportRow[],
): Promise<Map<string, ReportTargetPreviewDto>> {
  const idsOf = (type: CanonicalTargetType) => [
    ...new Set(rows.filter((r) => r.targetType === type).map((r) => r.targetId)),
  ];
  const userIds = idsOf("user");
  const eventIds = idsOf("event");
  const messageIds = idsOf("event_chat_message");
  const communityIds = idsOf("community");
  const postIds = idsOf("community_post");
  const replyIds = idsOf("community_reply");

  const [eventRows, messageRows, communityRows, postRows, replyRows] = await Promise.all([
    eventIds.length ? db.select().from(events).where(inArray(events.id, eventIds)) : Promise.resolve([]),
    messageIds.length
      ? db
          .select({ message: eventComments, event: events })
          .from(eventComments)
          .innerJoin(events, eq(events.id, eventComments.eventId))
          .where(inArray(eventComments.id, messageIds))
      : Promise.resolve([]),
    communityIds.length ? db.select().from(communities).where(inArray(communities.id, communityIds)) : Promise.resolve([]),
    postIds.length
      ? db
          .select({ post: communityPosts, community: communities })
          .from(communityPosts)
          .innerJoin(communities, eq(communities.id, communityPosts.communityId))
          .where(inArray(communityPosts.id, postIds))
      : Promise.resolve([]),
    replyIds.length
      ? db
          .select({ reply: communityPostReplies, post: communityPosts, community: communities })
          .from(communityPostReplies)
          .innerJoin(communityPosts, eq(communityPosts.id, communityPostReplies.postId))
          .innerJoin(communities, eq(communities.id, communityPostReplies.communityId))
          .where(inArray(communityPostReplies.id, replyIds))
      : Promise.resolve([]),
  ]);

  const authorIds = new Set<string>(userIds);
  for (const e of eventRows) authorIds.add(e.hostId);
  for (const m of messageRows) if (m.message.authorId) authorIds.add(m.message.authorId);
  for (const c of communityRows) authorIds.add(c.ownerId);
  for (const p of postRows) authorIds.add(p.post.authorId);
  for (const r of replyRows) authorIds.add(r.reply.authorId);
  const authorRows = authorIds.size ? await db.select().from(users).where(inArray(users.id, [...authorIds])) : [];
  const authorMap = new Map<string, UserRow>(authorRows.map((u) => [u.id, u]));
  const author = (id: string | null) => {
    const u = id ? authorMap.get(id) : undefined;
    return u ? { ...toUserSummary(u), suspended: Boolean(u.suspendedAt) } : null;
  };

  const previews = new Map<string, ReportTargetPreviewDto>();
  const key = (type: string, id: string) => `${type}:${id}`;
  for (const u of authorRows) {
    if (!userIds.includes(u.id)) continue;
    previews.set(key("user", u.id), {
      type: "user",
      id: u.id,
      exists: true,
      removed: Boolean(u.suspendedAt),
      title: `${u.displayName} (@${u.handle})`,
      excerpt: u.bio,
      context: null,
      author: author(u.id),
      linkPath: null,
    });
  }
  for (const e of eventRows) {
    previews.set(key("event", e.id), {
      type: "event",
      id: e.id,
      exists: true,
      removed: Boolean(e.removedAt),
      title: e.title,
      excerpt: e.description.slice(0, 500) || null,
      context: e.neighborhood,
      author: author(e.hostId),
      linkPath: `/e/${e.slug}`,
    });
  }
  for (const { message, event } of messageRows) {
    previews.set(key("event_chat_message", message.id), {
      type: "event_chat_message",
      id: message.id,
      exists: true,
      removed: Boolean(message.deletedAt),
      title: null,
      excerpt: message.body,
      context: event.title,
      author: author(message.authorId),
      linkPath: `/e/${event.slug}/chat`,
    });
  }
  for (const c of communityRows) {
    previews.set(key("community", c.id), {
      type: "community",
      id: c.id,
      exists: true,
      removed: Boolean(c.removedAt || c.archivedAt),
      title: c.name,
      excerpt: [c.tagline, c.description].filter(Boolean).join(" — ").slice(0, 500) || null,
      context: null,
      author: author(c.ownerId),
      linkPath: `/c/${c.slug}`,
    });
  }
  for (const { post, community } of postRows) {
    previews.set(key("community_post", post.id), {
      type: "community_post",
      id: post.id,
      exists: true,
      removed: Boolean(post.deletedAt),
      title: post.title,
      excerpt: post.body.slice(0, 500) || null,
      context: community.name,
      author: author(post.authorId),
      linkPath: `/c/${community.slug}`,
    });
  }
  for (const { reply, post, community } of replyRows) {
    previews.set(key("community_reply", reply.id), {
      type: "community_reply",
      id: reply.id,
      exists: true,
      removed: Boolean(reply.deletedAt),
      title: post.title,
      excerpt: reply.body.slice(0, 500),
      context: community.name,
      author: author(reply.authorId),
      linkPath: `/c/${community.slug}`,
    });
  }
  // Content deleted for good (hard delete or cascade) still gets a row in the queue.
  for (const r of rows) {
    if (previews.has(key(r.targetType, r.targetId))) continue;
    previews.set(key(r.targetType, r.targetId), {
      type: r.targetType as CanonicalTargetType,
      id: r.targetId,
      exists: false,
      removed: true,
      title: null,
      excerpt: null,
      context: null,
      author: author(r.targetUserId),
      linkPath: null,
    });
  }
  return previews;
}

async function hydrateReports(db: AppDb, rows: ReportRow[]): Promise<AdminReportDto[]> {
  if (rows.length === 0) return [];
  const peopleIds = [
    ...new Set(rows.flatMap((r) => [r.reporterId, r.resolvedBy]).filter((id): id is string => Boolean(id))),
  ];
  const targetIds = [...new Set(rows.map((r) => r.targetId))];
  const [people, previews, openCounts] = await Promise.all([
    peopleIds.length ? db.select().from(users).where(inArray(users.id, peopleIds)) : Promise.resolve([]),
    buildTargetPreviews(db, rows),
    db
      .select({ targetType: reports.targetType, targetId: reports.targetId, n: sql<number>`count(*)::int` })
      .from(reports)
      .where(and(eq(reports.status, "open"), inArray(reports.targetId, targetIds)))
      .groupBy(reports.targetType, reports.targetId),
  ]);
  const peopleMap = new Map<string, UserSummary>(people.map((u) => [u.id, toUserSummary(u)]));
  const openMap = new Map(openCounts.map((c) => [`${c.targetType}:${c.targetId}`, Number(c.n)]));

  return rows.map((r) => ({
    id: r.id,
    targetType: r.targetType as CanonicalTargetType,
    targetId: r.targetId,
    reason: r.reason as ReportReason,
    details: r.details,
    status: r.status as ReportStatus,
    resolution: (r.resolution as ReportResolution | null) ?? null,
    moderatorNote: r.moderatorNote,
    reporter: r.reporterId ? (peopleMap.get(r.reporterId) ?? null) : null,
    resolvedBy: r.resolvedBy ? (peopleMap.get(r.resolvedBy) ?? null) : null,
    resolvedAt: r.resolvedAt ? r.resolvedAt.toISOString() : null,
    createdAt: r.createdAt.toISOString(),
    updatedAt: r.updatedAt.toISOString(),
    target: previews.get(`${r.targetType}:${r.targetId}`)!,
    openReportsOnTarget: openMap.get(`${r.targetType}:${r.targetId}`) ?? 0,
  }));
}

export async function listReportsForAdmin(
  db: AppDb,
  query: Required<Pick<AdminReportsQuery, "status" | "limit">> & { targetType?: ReportTargetType },
): Promise<AdminReportsResponse> {
  const conditions: SQL[] = [];
  if (query.status !== "all") conditions.push(eq(reports.status, query.status));
  if (query.targetType) conditions.push(eq(reports.targetType, canonicalReportTargetType(query.targetType)));
  // The open queue is worked oldest first (reports are answered within 24h); history is newest first.
  const order = query.status === "open" ? asc(reports.createdAt) : desc(reports.createdAt);

  const [rows, countRows] = await Promise.all([
    db
      .select()
      .from(reports)
      .where(conditions.length ? and(...conditions) : undefined)
      .orderBy(order)
      .limit(Number(query.limit)),
    db.select({ status: reports.status, n: sql<number>`count(*)::int` }).from(reports).groupBy(reports.status),
  ]);
  const counts: Record<ReportStatus, number> = { open: 0, resolved: 0, dismissed: 0 };
  for (const c of countRows) {
    if (c.status in counts) counts[c.status as ReportStatus] = Number(c.n);
  }
  return { reports: await hydrateReports(db, rows), counts };
}

async function getReportForAdmin(db: AppDb, reportId: string): Promise<AdminReportDto> {
  const [row] = await db.select().from(reports).where(eq(reports.id, reportId)).limit(1);
  if (!row) throw new SafetyError("Report not found.", "not_found", 404);
  const [dto] = await hydrateReports(db, [row]);
  return dto!;
}

export async function updateReportStatus(
  db: AppDb,
  adminId: string,
  reportId: string,
  input: UpdateReportInput,
): Promise<AdminReportDto> {
  const now = new Date();
  const updated = await db
    .update(reports)
    .set({
      status: input.status,
      resolution: input.resolution ?? (input.status === "dismissed" ? "no_violation" : "other"),
      moderatorNote: input.moderatorNote ?? null,
      resolvedBy: adminId,
      resolvedAt: now,
      updatedAt: now,
    })
    // Only open reports: a stale second action must not overwrite an earlier outcome.
    .where(and(eq(reports.id, reportId), eq(reports.status, "open")))
    .returning();
  if (updated.length === 0) {
    const [existing] = await db.select({ id: reports.id }).from(reports).where(eq(reports.id, reportId)).limit(1);
    if (!existing) throw new SafetyError("Report not found.", "not_found", 404);
    throw new SafetyError("This report was already closed.", "already_closed", 409);
  }
  log("report.updated", { reportId, adminId, status: input.status, resolution: input.resolution ?? null });
  return getReportForAdmin(db, reportId);
}

/** Closes every open report on one target (plus a specific report, if given). */
async function resolveReportsOn(
  db: AppDb,
  adminId: string,
  match: { targetType: CanonicalTargetType; targetId: string; reportId?: string },
  resolution: ReportResolution,
  moderatorNote: string | undefined,
): Promise<number> {
  const now = new Date();
  const onTarget = and(
    eq(reports.status, "open"),
    eq(reports.targetType, match.targetType),
    eq(reports.targetId, match.targetId),
  );
  const updated = await db
    .update(reports)
    .set({ status: "resolved", resolution, moderatorNote: moderatorNote ?? null, resolvedBy: adminId, resolvedAt: now, updatedAt: now })
    .where(match.reportId ? or(onTarget, and(eq(reports.id, match.reportId), eq(reports.status, "open"))) : onTarget)
    .returning();
  return updated.length;
}

// --- Admin: takedowns --------------------------------------------------------

export interface TakedownHooks {
  /**
   * Runs after events are taken down (directly, or because their community was), so the
   * caller can refund tickets and tell attendees. Only receives events newly removed by this call.
   */
  onEventsRemoved?: (rows: Array<typeof events.$inferSelect>, adminId: string) => Promise<void>;
}

export async function removeReportedContent(
  db: AppDb,
  adminId: string,
  input: RemoveContentInput,
  sseHub: EventRealtimeHub,
  hooks: TakedownHooks = {},
): Promise<{ resolvedReports: number }> {
  const targetType = canonicalReportTargetType(input.targetType) as Exclude<CanonicalTargetType, "user">;
  const now = new Date();

  switch (targetType) {
    case "event_chat_message": {
      const [row] = await db
        .select({ id: eventComments.id, slug: events.slug })
        .from(eventComments)
        .innerJoin(events, eq(events.id, eventComments.eventId))
        .where(eq(eventComments.id, input.targetId))
        .limit(1);
      if (!row) throw new SafetyError("Message not found.", "not_found", 404);
      await db
        .update(eventComments)
        .set({ deletedAt: now })
        .where(and(eq(eventComments.id, row.id), isNull(eventComments.deletedAt)));
      await db.delete(eventCommentReactions).where(eq(eventCommentReactions.commentId, row.id));
      sseHub.publish(row.slug, "comment_added");
      break;
    }
    case "community_post": {
      const [row] = await db
        .select({ id: communityPosts.id, slug: communities.slug })
        .from(communityPosts)
        .innerJoin(communities, eq(communities.id, communityPosts.communityId))
        .where(eq(communityPosts.id, input.targetId))
        .limit(1);
      if (!row) throw new SafetyError("Post not found.", "not_found", 404);
      await db
        .update(communityPosts)
        .set({ deletedAt: now, deletedBy: adminId })
        .where(and(eq(communityPosts.id, row.id), isNull(communityPosts.deletedAt)));
      sseHub.publishCommunity(row.slug, "post_deleted");
      break;
    }
    case "community_reply": {
      const [row] = await db
        .select({ id: communityPostReplies.id, slug: communities.slug })
        .from(communityPostReplies)
        .innerJoin(communities, eq(communities.id, communityPostReplies.communityId))
        .where(eq(communityPostReplies.id, input.targetId))
        .limit(1);
      if (!row) throw new SafetyError("Reply not found.", "not_found", 404);
      await db
        .update(communityPostReplies)
        .set({ deletedAt: now, deletedBy: adminId })
        .where(and(eq(communityPostReplies.id, row.id), isNull(communityPostReplies.deletedAt)));
      sseHub.publishCommunity(row.slug, "reply_deleted");
      break;
    }
    case "event": {
      const [row] = await db.select().from(events).where(eq(events.id, input.targetId)).limit(1);
      if (!row) throw new SafetyError("Event not found.", "not_found", 404);
      if (!row.removedAt) {
        await db.update(events).set({ removedAt: now, updatedAt: now }).where(eq(events.id, row.id));
        await hooks.onEventsRemoved?.([row], adminId);
      }
      sseHub.publish(row.slug, "event_updated");
      break;
    }
    case "community": {
      const [row] = await db.select().from(communities).where(eq(communities.id, input.targetId)).limit(1);
      if (!row) throw new SafetyError("Community not found.", "not_found", 404);
      if (!row.removedAt) {
        await db
          .update(communities)
          .set({ removedAt: now, archivedAt: row.archivedAt ?? now, updatedAt: now })
          .where(eq(communities.id, row.id));
      }
      // The community's events go with it: otherwise they stay discoverable and open for RSVP.
      const communityEvents = await db
        .select()
        .from(events)
        .where(and(eq(events.communityId, row.id), isNull(events.removedAt)));
      if (communityEvents.length > 0) {
        await db
          .update(events)
          .set({ removedAt: now, updatedAt: now })
          .where(inArray(events.id, communityEvents.map((e) => e.id)));
        await hooks.onEventsRemoved?.(communityEvents, adminId);
        for (const evt of communityEvents) sseHub.publish(evt.slug, "event_updated");
      }
      sseHub.publishCommunity(row.slug, "community_updated");
      break;
    }
  }

  const resolvedReports = await resolveReportsOn(
    db,
    adminId,
    { targetType, targetId: input.targetId, reportId: input.reportId },
    "content_removed",
    input.moderatorNote,
  );
  log("content.removed", { adminId, targetType, targetId: input.targetId, resolvedReports });
  return { resolvedReports };
}

// --- Admin: suspension -------------------------------------------------------

export async function suspendUser(
  db: AppDb,
  policy: PlatformAdminPolicy,
  adminId: string,
  userId: string,
  input: SuspendUserInput,
): Promise<{ userId: string; suspendedAt: string; resolvedReports: number }> {
  if (userId === adminId) throw new SafetyError("You can't suspend yourself.", "invalid_target", 400);
  const [target] = await db.select().from(users).where(eq(users.id, userId)).limit(1);
  if (!target) throw new SafetyError("Person not found.", "not_found", 404);
  if (isPlatformAdmin(policy, target)) {
    throw new SafetyError("Remove this person from PLATFORM_ADMIN_EMAILS before suspending them.", "invalid_target", 400);
  }

  const suspendedAt = target.suspendedAt ?? new Date();
  await db
    .update(users)
    .set({ suspendedAt, suspensionReason: input.reason ?? target.suspensionReason ?? null, updatedAt: new Date() })
    .where(eq(users.id, target.id));
  // Signs them out everywhere; new sign-ins are refused by the Better Auth session hook.
  await db.delete(sessions).where(eq(sessions.userId, target.id));

  const resolvedReports = await resolveReportsOn(
    db,
    adminId,
    { targetType: "user", targetId: target.id, reportId: input.reportId },
    "user_suspended",
    input.reason,
  );
  log("user.suspended", { adminId, userId: target.id, resolvedReports });
  return { userId: target.id, suspendedAt: suspendedAt.toISOString(), resolvedReports };
}

export async function unsuspendUser(db: AppDb, adminId: string, userId: string): Promise<{ userId: string }> {
  const updated = await db
    .update(users)
    .set({ suspendedAt: null, suspensionReason: null, updatedAt: new Date() })
    .where(eq(users.id, userId))
    .returning();
  if (updated.length === 0) throw new SafetyError("Person not found.", "not_found", 404);
  log("user.unsuspended", { adminId, userId });
  return { userId };
}

export async function isUserSuspended(db: AppDb, userId: string): Promise<boolean> {
  const [row] = await db.select({ suspendedAt: users.suspendedAt }).from(users).where(eq(users.id, userId)).limit(1);
  return Boolean(row?.suspendedAt);
}
