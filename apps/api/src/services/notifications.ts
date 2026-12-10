import { and, desc, eq, inArray, isNull, sql } from "drizzle-orm";
import type {
  CommunityAccentKey,
  CommunityBadgeDto,
  CommunityVisibility,
  NotificationDto,
  NotificationType,
} from "@festita/shared";
import type { AppDb } from "../db/client.js";
import { communities, communityMembers, notifications, users } from "../db/schema.js";
import { newId } from "../lib/auth.js";
import { toUserSummary } from "./events.js";
import { notBlockedByViewer } from "./safety.js";

export interface CreateNotificationInput {
  userId: string;
  type: NotificationType;
  title: string;
  body?: string;
  actorId?: string | null;
  communityId?: string | null;
  eventId?: string | null;
  postId?: string | null;
  linkPath: string;
  metadata?: Record<string, unknown> | null;
}

export async function createNotification(db: AppDb, input: CreateNotificationInput): Promise<void> {
  await db.insert(notifications).values({
    id: newId("ntf"),
    userId: input.userId,
    type: input.type,
    title: input.title,
    body: input.body ?? "",
    actorId: input.actorId ?? null,
    communityId: input.communityId ?? null,
    eventId: input.eventId ?? null,
    postId: input.postId ?? null,
    linkPath: input.linkPath,
    metadataJson: input.metadata ? JSON.stringify(input.metadata) : null,
  });
}

export async function createNotificationsForUsers(
  db: AppDb,
  userIds: Iterable<string>,
  template: Omit<CreateNotificationInput, "userId"> & {
    excludeUserId?: string | null;
    respectCommunityMute?: boolean;
  },
): Promise<number> {
  const uniqueIds = new Set<string>();
  for (const id of userIds) {
    if (!id || id === template.excludeUserId) continue;
    uniqueIds.add(id);
  }
  if (uniqueIds.size === 0) return 0;

  let targetIds = [...uniqueIds];
  if (template.respectCommunityMute && template.communityId) {
    const mutedRows = await db
      .select({ userId: communityMembers.userId })
      .from(communityMembers)
      .where(
        and(
          eq(communityMembers.communityId, template.communityId),
          eq(communityMembers.muted, true),
          inArray(communityMembers.userId, targetIds),
        ),
      );
    if (mutedRows.length > 0) {
      const mutedSet = new Set(mutedRows.map((r) => r.userId));
      targetIds = targetIds.filter((id) => !mutedSet.has(id));
    }
  }
  if (targetIds.length === 0) return 0;

  const metadataJson = template.metadata ? JSON.stringify(template.metadata) : null;
  await db.insert(notifications).values(
    targetIds.map((userId) => ({
      id: newId("ntf"),
      userId,
      type: template.type,
      title: template.title,
      body: template.body ?? "",
      actorId: template.actorId ?? null,
      communityId: template.communityId ?? null,
      eventId: template.eventId ?? null,
      postId: template.postId ?? null,
      linkPath: template.linkPath,
      metadataJson,
    })),
  );
  return targetIds.length;
}

export async function getUnreadNotificationCount(db: AppDb, userId: string): Promise<number> {
  const [row] = await db
    .select({ n: sql<number>`count(*)::int` })
    .from(notifications)
    .where(
      and(
        eq(notifications.userId, userId),
        isNull(notifications.readAt),
        notBlockedByViewer(userId, notifications.actorId),
      ),
    );
  return Number(row?.n ?? 0);
}

export async function listUserNotifications(
  db: AppDb,
  userId: string,
  limit = 40,
): Promise<{ notifications: NotificationDto[]; unreadCount: number }> {
  const [rows, unreadCount] = await Promise.all([
    db
      .select()
      .from(notifications)
      // Nothing from people this person blocked.
      .where(and(eq(notifications.userId, userId), notBlockedByViewer(userId, notifications.actorId)))
      .orderBy(desc(notifications.createdAt))
      .limit(Math.min(Math.max(limit, 1), 100)),
    getUnreadNotificationCount(db, userId),
  ]);

  const actorIds = [...new Set(rows.map((r) => r.actorId).filter((id): id is string => Boolean(id)))];
  const communityIds = [
    ...new Set(rows.map((r) => r.communityId).filter((id): id is string => Boolean(id))),
  ];

  const [actorRows, communityRows] = await Promise.all([
    actorIds.length > 0 ? db.select().from(users).where(inArray(users.id, actorIds)) : Promise.resolve([]),
    communityIds.length > 0
      ? db.select().from(communities).where(inArray(communities.id, communityIds))
      : Promise.resolve([]),
  ]);

  const actorMap = new Map(actorRows.map((u) => [u.id, toUserSummary(u)]));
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

  const dtos: NotificationDto[] = rows.map((r) => {
    let metadata: Record<string, unknown> | null = null;
    if (r.metadataJson) {
      try {
        metadata = JSON.parse(r.metadataJson) as Record<string, unknown>;
      } catch {
        metadata = null;
      }
    }
    return {
      id: r.id,
      type: r.type as NotificationType,
      title: r.title,
      body: r.body,
      actor: r.actorId ? (actorMap.get(r.actorId) ?? null) : null,
      community: r.communityId ? (communityMap.get(r.communityId) ?? null) : null,
      linkPath: r.linkPath,
      readAt: r.readAt ? r.readAt.toISOString() : null,
      createdAt: r.createdAt.toISOString(),
      metadata,
    };
  });

  return { notifications: dtos, unreadCount };
}

export async function markNotificationRead(
  db: AppDb,
  userId: string,
  notificationId: string,
): Promise<number> {
  await db
    .update(notifications)
    .set({ readAt: new Date() })
    .where(and(eq(notifications.id, notificationId), eq(notifications.userId, userId), isNull(notifications.readAt)));
  return getUnreadNotificationCount(db, userId);
}

export async function markAllNotificationsRead(db: AppDb, userId: string): Promise<number> {
  await db
    .update(notifications)
    .set({ readAt: new Date() })
    .where(and(eq(notifications.userId, userId), isNull(notifications.readAt)));
  return 0;
}
